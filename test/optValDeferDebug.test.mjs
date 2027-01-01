import assert from 'assert'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import parseNumOpt from '../src/_numOpt.mjs'
import fsEvem from '../src/fsEvem.mjs'
import execProcess from '../src/execProcess.mjs'
import fsDownloadFileVerifyCore from '../src/fsDownloadFileVerifyCore.mjs'
import alive from '../src/alive.mjs'
import cacheSt from '../src/cacheSt.mjs'
import delay from '../src/delay.mjs'
import getErrorMessage from '../src/getErrorMessage.mjs'
import isUserPw from '../src/isUserPw.mjs'
import queue from '../src/queue.mjs'
import execProcessPortPids from '../src/execProcessPortPids.mjs'
import { ok, NS, fakeExec, fakeExecAsync } from './tools/portPidsKit.mjs'


//排程第437項①(ws835): opt.debug之讀取時機(R-OPT-VAL-01規則4、主控dspec〈輸入參數之檢測機制〉V11「每個鍵只讀一次」與K3「opt.debug」)
//規格: ①opt類數值參數遇非預期之輸入時, debug警告經optVal.defer: 判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug; ②故多個非預期之鍵時debug仍只讀一次, 且晚於全部業務鍵之讀取;
//  ③各非預期之鍵各警告一次(固定詞彙, 不含值, 出口為opt.funLog); ④無非預期之鍵時不讀debug
//驗法: opt之每個鍵皆以存取器記錄讀取順序(order), 斷言debug恰讀一次且在其他業務鍵(funLog除外: 由警告出口讀)全部讀取之後; 修前optVal於第一個非預期鍵當下即讀debug, 多鍵即重讀
describe(`optVal.defer debug timing(排程第437項①)`, function() {

    //recOpt, 依序定義各鍵為可列舉之存取器並記錄讀取; 末尾附debug(true)與funLog(收集警告)
    let recOpt = (pairs) => {
        let order = []
        let warns = []
        let o = {}
        let all = [...pairs, ['debug', true], ['funLog', (msg) => warns.push(msg)]]
        for (let [k, v] of all) {
            Object.defineProperty(o, k, {
                enumerable: true,
                configurable: true,
                get() {
                    order.push(k)
                    return v
                },
            })
        }
        return { o, order, warns }
    }

    //check, 規格①②③: debug恰讀一次、晚於全部業務鍵; 每個業務鍵只讀一次(V11); 警告數等於非預期之鍵數、每個非預期之鍵恰警告一次(以鍵名辨識)且不含值
    //  nBad為非預期之鍵數, 或為其鍵名陣列(如['opt.timeAlive', ...]; 位置參數之鍵名依rule.name)
    let check = (lab, order, warns, nBad) => {
        let iDbg = order.indexOf('debug')
        let biz = order.map((k, i) => [k, i]).filter(([k]) => k !== 'debug' && k !== 'funLog')
        assert.strict.deepStrictEqual(order.filter((k) => k === 'debug').length, 1, `${lab}: debug read count, order=${order.join(',')}`)
        assert.strict.deepStrictEqual(biz.every(([, i]) => i < iDbg), true, `${lab}: business keys after debug, order=${order.join(',')}`)
        let names = [...new Set(biz.map(([k]) => k))]
        assert.strict.deepStrictEqual(names.map((k) => biz.filter(([x]) => x === k).length), names.map(() => 1), `${lab}: each business key read once, order=${order.join(',')}`)
        let keys = Array.isArray(nBad) ? nBad : null
        assert.strict.deepStrictEqual(warns.length, keys ? keys.length : nBad, `${lab}: warns=${JSON.stringify(warns)}`)
        if (keys) {
            for (let k of keys) {
                assert.strict.deepStrictEqual(warns.filter((m) => m.includes(`invalid ${k}:`)).length, 1, `${lab}: warning of ${k}, warns=${JSON.stringify(warns)}`)
            }
        }
        assert.strict.deepStrictEqual(warns.every((m) => typeof m === 'string' && !m.includes('SECRET')), true, lab)
    }

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    it(`alive: two unexpected numeric keys read debug once after onTrace`, function() {
        let { o, order, warns } = recOpt([['timeAlive', 'SECRET-a'], ['timeDetect', 'SECRET-b'], ['onTrace', null]])
        let ev = alive(o)
        try {
            check('alive', order, warns, ['opt.timeAlive', 'opt.timeDetect'])
        }
        finally {
            ev.clear()
        }
    })

    it(`cacheSt: two unexpected numeric keys read debug once after onTrace`, function() {
        let { o, order, warns } = recOpt([['timeExpire', 'SECRET-a'], ['timeDetect', 'SECRET-b'], ['onTrace', null]])
        let c = cacheSt(o)
        try {
            check('cacheSt', order, warns, ['opt.timeExpire', 'opt.timeDetect'])
        }
        finally {
            c.clear()
        }
    })

    it(`getErrorMessage: three unexpected numeric keys read debug once after the last one`, function() {
        let { o, order, warns } = recOpt([['levelCauseMax', 'SECRET-a'], ['levelJsonMax', 'SECRET-b'], ['lengthMessageMax', 'SECRET-c']])
        let m = getErrorMessage(new Error('x'), o)
        assert.strict.deepStrictEqual(m, 'x')
        check('getErrorMessage', order, warns, ['opt.levelCauseMax', 'opt.levelJsonMax', 'opt.lengthMessageMax'])
    })

    it(`isUserPw: three unexpected numeric keys read debug once`, function() {
        let { o, order, warns } = recOpt([['numLenMin', 'SECRET-a'], ['numLenMax', 'SECRET-b'], ['consecutiveCharsMinMatch', 'SECRET-c']])
        isUserPw('Abcdefg1234!', o)
        check('isUserPw', order, warns, ['opt.numLenMin', 'opt.numLenMax', 'opt.consecutiveCharsMinMatch'])
    })

    it(`execProcessPortPids (both modes): unexpected timeout reads debug once after the other keys`, async function() {
        for (let [lab, run] of [
            ['async', (o) => execProcessPortPids(8080, o)],
            ['sync', (o) => execProcessPortPids(8080, Object.defineProperty(o, 'useSync', { value: true, enumerable: true }))],
        ]) {
            parseNumOpt.resetWarned()
            let exec = lab === 'async' ? fakeExecAsync({ netstat: ok(NS.v4) }, []) : fakeExec({ netstat: ok(NS.v4) }, [])
            let { o, order, warns } = recOpt([['timeout', 'SECRET-a'], ['useBoth', false], ['returnDetail', false], ['platform', 'win32'], ['exec', exec], ['onTrace', null]])
            let r = await run(o)
            assert.strict.deepStrictEqual(r, [1111], lab)
            check(`execProcessPortPids ${lab}`, order, warns, ['opt.timeout'])
        }
    })

    it(`queue and delay (positional numeric parameter): debug read once after the opt keys`, async function() {
        let a = recOpt([['onTrace', null]])
        queue('SECRET-a', a.o)
        check('queue', a.order, a.warns, ['takeLimit'])
        parseNumOpt.resetWarned()
        let a2 = recOpt([['onTrace', null], ['useSnapshot', 'SECRET-c']]) //同時給了非布林之useSnapshot: debug仍只讀一次, 各警告一次
        queue('SECRET-a', a2.o)
        check('queue useSnapshot', a2.order, a2.warns, ['takeLimit', 'opt.useSnapshot'])
        let a3 = recOpt([['onTrace', null], ['useSnapshot', false]]) //無非預期之鍵: 不讀debug(funLog為監聽器拋錯時通報用之快照, R-DIAG-01規則14, 與debug無關)
        queue(1, a3.o)
        assert.strict.deepStrictEqual([a3.order, a3.warns], [['onTrace', 'useSnapshot', 'funLog'], []])
        parseNumOpt.resetWarned()
        let b = recOpt([['onTrace', null]])
        await delay('SECRET-b', b.o)
        check('delay', b.order, b.warns, ['ms'])
    })

    it(`isUserPw: should keep the original point of consecutiveCharsMinMatch (no warning when an earlier check throws), as before`, function() {
        //規格③之界線: 修前consecutiveCharsMinMatch於後段才判定, 前段之numLenMin > numLenMax拋錯時不到達, 不警告亦不讀debug
        let { o, order, warns } = recOpt([['numLenMin', 50], ['numLenMax', 10], ['consecutiveCharsMinMatch', 'SECRET-c']])
        assert.throws(() => isUserPw('Abcdefg1234!', o), { message: '設定密碼最小長度大於最大長度' })
        assert.strict.deepStrictEqual([order.includes('debug'), warns.length], [false, 0], `order=${order.join(',')} warns=${JSON.stringify(warns)}`)
    })

    it(`fsEvem: should read debug once in total (taken from its getOptReader) when a numeric key is unexpected`, function() {
        //getOptReader於入口已讀debug一次(其既有設計), 數值鍵之警告沿用該值, 不再讀opt
        let fd = path.resolve('test/_tmp/optValDeferDebug/evem')
        fs.rmSync(fd, { recursive: true, force: true })
        let { o, order, warns } = recOpt([['fd', fd], ['timeInterval', 'SECRET-a']])
        let ev = fsEvem(o)
        try {
            assert.strict.deepStrictEqual(order.filter((k) => k === 'debug').length, 1, `order=${order.join(',')}`)
            assert.strict.deepStrictEqual(warns.filter((m) => m.includes('invalid opt.timeInterval:')).length, 1, JSON.stringify(warns))
        }
        finally {
            ev.clear()
            fs.rmSync(path.resolve('test/_tmp/optValDeferDebug'), { recursive: true, force: true })
        }
    })

    it(`should still warn before reporting an unreadable opt when a later key throws (functions that catch the read error)`, async function() {
        //規則5之二(外審sol #07、oc-deepseek #1): 自行攔截讀取錯誤而以失敗通道回報者(execProcessPortPids兩種模式、execProcess、fsDownloadFileVerify), 於回報前輸出已收集之警告(同修前)
        let mk = () => {
            let { o, order, warns } = recOpt([['timeout', 'SECRET-a']])
            Object.defineProperty(o, 'useBoth', {
                enumerable: true,
                get() {
                    throw new Error('useBoth getter boom')
                },
            })
            return { o, order, warns }
        }
        let a = mk()
        let ra = await execProcessPortPids(8080, a.o).then(() => 'resolved', (e) => e)
        assert.strict.deepStrictEqual(ra, 'invalid opt: must be a readable object')
        assert.strict.deepStrictEqual(a.warns.filter((m) => m.includes('invalid opt.timeout:')).length, 1, JSON.stringify(a.warns))
        parseNumOpt.resetWarned()
        let s = mk()
        Object.defineProperty(s.o, 'useSync', { value: true, enumerable: true })
        assert.strict.throws(() => execProcessPortPids(8080, s.o), { message: 'invalid opt: must be a readable object' })
        assert.strict.deepStrictEqual(s.warns.filter((m) => m.includes('invalid opt.timeout:')).length, 1, JSON.stringify(s.warns))
        //execProcess: timeout非預期後cwd之getter拋錯 -> reject固定訊息, 之前已警告(不起子行程: opt之讀取先於prog之檢查與啟動)
        parseNumOpt.resetWarned()
        let e = recOpt([['timeout', 'SECRET-b']])
        Object.defineProperty(e.o, 'cwd', {
            enumerable: true,
            get() {
                throw new Error('cwd getter boom')
            },
        })
        let re = await execProcess('wsemi-no-such-command-ws835', [], e.o).then(() => 'resolved', (x) => x)
        assert.strict.deepStrictEqual(re, 'invalid opt: must be a readable object')
        assert.strict.deepStrictEqual(e.warns.filter((m) => m.includes('invalid opt.timeout:')).length, 1, JSON.stringify(e.warns))
        //fsDownloadFileVerifyCore: maxAttempts非預期後retryOnMismatch之getter拋錯 -> 參數錯誤, 之前已警告(未發出任何請求: fetch替身記錄呼叫)
        parseNumOpt.resetWarned()
        let calls = 0
        let d = recOpt([['fs', fs], ['crypto', crypto], ['Readable', Readable], ['pipeline', pipeline], ['fetch', async () => {
            calls++
            throw new Error('no network in test')
        }], ['maxAttempts', 'SECRET-c']])
        Object.defineProperty(d.o, 'retryOnMismatch', {
            enumerable: true,
            get() {
                throw new Error('retryOnMismatch getter boom')
            },
        })
        let fpOut = path.resolve('test/_tmp/optValDeferDebug/dl/out.bin')
        let rd = await fsDownloadFileVerifyCore('http://127.0.0.1:9/x.bin', fpOut, { sha256: 'a'.repeat(64), size: 1 }, d.o).then(() => 'resolved', (x) => x)
        fs.rmSync(path.resolve('test/_tmp/optValDeferDebug'), { recursive: true, force: true })
        assert.strict.deepStrictEqual([rd instanceof Error, String(rd && rd.message).startsWith('invalid opt: must be a readable object'), calls], [true, true, 0], String(rd && rd.message))
        assert.strict.deepStrictEqual(d.warns.filter((m) => m.includes('invalid opt.maxAttempts:')).length, 1, JSON.stringify(d.warns))
    })

    it(`should not read debug at all when every numeric key is valid or not given`, function() {
        //規格④
        let { o, order, warns } = recOpt([['levelCauseMax', 3], ['levelJsonMax', undefined], ['lengthMessageMax', null]])
        getErrorMessage(new Error('x'), o)
        assert.strict.deepStrictEqual([order.includes('debug'), warns.length], [false, 0])
    })

})
