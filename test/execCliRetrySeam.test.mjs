import assert from 'assert'
import fs from 'fs'
import path from 'path'
import execCli from '../src/execCli.mjs'


//排程第487項②(ws835): execCli之重試接縫 opt.stopRetryIf、opt.beforeRetry
//規格(JSDoc):
//  S1 stopRetryIf於某次嘗試失敗而依規則將重試(非不可重試之錯誤且尚有次數)時, 在retry事件與等待之前呼叫並等待其結果, 傳入(該次結果之凍結淺複本〔attempts為至今次數〕, 凍結info{ n, maxRetries, delayMs, timeoutMs })
//  S2 結果恰為true時不再重試, 以該次結果為最終結果(attempts為n), done事件reason為'stopped'
//  S3 其他值、拋錯或reject皆繼續重試(不外拋、不使execCli reject); 不帶接收者呼叫
//  S4 maxRetries為0、嘗試成功、遇不可重試之錯誤(ENOENT、離開碼2)者不呼叫
//  S5 回傳Promise者等待其結果(resolve為true即中止)
//  B1 beforeRetry於每次重試等待之後、attempt事件與啟動之前呼叫並等待其結果, info{ n(由2起算), maxRetries, timeoutMs(opt.timeoutMs之採用值) }; 結果物件之有效timeoutMs即為該次重試之逾時
//  B2 結果之timeoutMs非預期、結果非物件、讀取其鍵拋錯、拋錯或reject者皆以opt.timeoutMs啟動
//  B3 結果之stop恰為true即不啟動該次重試, 以上次之結果為最終結果(attempts不變), done之reason為'stopped'
//  N1 兩者非函數視為未給(行為同修前)
describe(`execCli retry seam(排程第487項②)`, function() {

    let node = process.execPath
    let fail1 = ['-e', 'process.exit(1)'] //可重試之失敗(離開碼1), 立即結束
    let fd = path.resolve('test/_tmp/execCliRetrySeam')

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true }) //前次中斷留下之標記檔會使B1首次嘗試直接長眠(外審oc-deepseek #2)
        fs.mkdirSync(fd, { recursive: true })
    })
    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    //recTrace, 記錄觀察事件之type與欄位
    let recTrace = () => {
        let evs = []
        return { evs, onTrace: (e) => evs.push({ ...e }) }
    }
    let seq = (evs) => evs.filter((e) => ['attempt', 'retry', 'done'].includes(e.type)).map((e) => `${e.type}:${e.n}${e.reason ? ':' + e.reason : ''}`)

    //thenGetterThrows, 讀取then即拋錯之物件(驗回傳值之then不使execCli reject)
    let thenGetterThrows = () => {
        let o = {}
        Object.defineProperty(o, 'then', {
            get() {
                throw new Error('then getter boom')
            },
        })
        return o
    }

    it(`S1 S2: should stop at the first call when stopRetryIf returns true, with frozen arguments and reason 'stopped'`, async function() {
        let calls = []
        let { evs, onTrace } = recTrace()
        let r = await execCli(node, fail1, {
            maxRetries: 3,
            retryDelayMs: 1,
            timeoutMs: 60000,
            onTrace,
            stopRetryIf: function(res, info) {
                calls.push({ thisIsUndef: this === undefined, frozen: [Object.isFrozen(res), Object.isFrozen(info)], res: { ok: res.ok, code: res.code, attempts: res.attempts }, info: { ...info } })
                return true
            },
        })
        assert.strict.deepStrictEqual([r.ok, r.code, r.attempts], [false, 1, 1])
        assert.strict.deepStrictEqual(calls, [{ thisIsUndef: true, frozen: [true, true], res: { ok: false, code: 1, attempts: 1 }, info: { n: 1, maxRetries: 3, delayMs: 1, timeoutMs: 60000 } }])
        //S1: 於retry事件之前判定 -> 無retry事件; S2: done之reason為'stopped'
        assert.strict.deepStrictEqual(seq(evs), ['attempt:1', 'done:1:stopped'])
        //回傳之結果物件不是傳入回調之凍結複本
        assert.strict.deepStrictEqual(Object.isFrozen(r), false)
    })

    it(`S1 S2: should stop at a later attempt and report the delay that would have been waited`, async function() {
        let infos = []
        let { evs, onTrace } = recTrace()
        let r = await execCli(node, fail1, {
            maxRetries: 3,
            retryDelayMs: 2,
            onTrace,
            stopRetryIf: (res, info) => {
                infos.push({ ...info, attempts: res.attempts })
                return info.n === 2
            },
        })
        assert.strict.deepStrictEqual(r.attempts, 2)
        //delayMs為retryDelayMs乘以已嘗試次數(上限15000), timeoutMs為未給時之預設120000
        assert.strict.deepStrictEqual(infos, [{ n: 1, maxRetries: 3, delayMs: 2, timeoutMs: 120000, attempts: 1 }, { n: 2, maxRetries: 3, delayMs: 4, timeoutMs: 120000, attempts: 2 }])
        assert.strict.deepStrictEqual(seq(evs), ['attempt:1', 'retry:2', 'attempt:2', 'done:2:stopped'])
    })

    it(`S3: should keep retrying for any result other than true, a throw, a rejection or a throwing then getter`, async function() {
        //回調內才建立Promise(避免於交給受測程式前即成為未處理之拒絕)
        let outs = [
            ['false', () => false],
            ['string true', () => 'true'],
            ['1', () => 1],
            ['null', () => null],
            ['undefined', () => undefined],
            ['object', () => ({})],
            ['Promise false', () => Promise.resolve(false)],
            ['Promise rejected', () => Promise.reject(new Error('x'))],
            ['throw', () => {
                throw new Error('boom')
            }],
            ['then getter throws', () => thenGetterThrows()],
        ]
        for (let [lab, make] of outs) {
            let n = 0
            let { evs, onTrace } = recTrace()
            let r = await execCli(node, fail1, {
                maxRetries: 2,
                retryDelayMs: 1,
                onTrace,
                stopRetryIf: () => {
                    n++
                    return make()
                },
            })
            assert.strict.deepStrictEqual([r.attempts, n], [3, 2], lab)
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'done').map((e) => e.reason), ['exhausted'], lab)
        }
    })

    it(`S4: should not call stopRetryIf or beforeRetry when maxRetries is 0, on success, or on errors that are not retried`, async function() {
        let n = 0
        let stopRetryIf = () => {
            n++
            return true
        }
        let beforeRetry = () => {
            n++
            return { stop: true }
        }
        let r0 = await execCli(node, fail1, { maxRetries: 0, stopRetryIf, beforeRetry })
        let r1 = await execCli(node, ['-e', 'process.stdout.write("ok")'], { maxRetries: 3, retryDelayMs: 1, stopRetryIf, beforeRetry })
        let r2 = await execCli(node, ['-e', 'process.exit(2)'], { maxRetries: 3, retryDelayMs: 1, stopRetryIf, beforeRetry })
        let r3 = await execCli('wsemi-no-such-command-ws835', [], { maxRetries: 3, retryDelayMs: 1, stopRetryIf, beforeRetry })
        assert.strict.deepStrictEqual([r0.attempts, r1.ok, r1.attempts, r2.code, r2.attempts, r3.attempts, n], [1, true, 1, 2, 1, 1, 0])
    })

    it(`S5: should wait for a Promise result and stop when it resolves to true`, async function() {
        let { evs, onTrace } = recTrace()
        let r = await execCli(node, fail1, {
            maxRetries: 3,
            retryDelayMs: 1,
            onTrace,
            stopRetryIf: (res, info) => new Promise((resolve) => {
                setTimeout(() => resolve(info.n === 2), 30)
            }),
        })
        assert.strict.deepStrictEqual(r.attempts, 2)
        assert.strict.deepStrictEqual(seq(evs), ['attempt:1', 'retry:2', 'attempt:2', 'done:2:stopped'])
    })

    it(`B1: should call beforeRetry after the delay has elapsed and apply its timeoutMs to that retry`, async function() {
        //首次嘗試: 標記檔不存在 -> 建立後離開碼1; 重試: 標記檔已存在 -> 長眠, 由beforeRetry給之800毫秒逾時樹殺
        let marker = path.join(fd, 'b1.marker')
        let script = `const fs=require('fs');const m=${JSON.stringify(marker)};if(!fs.existsSync(m)){fs.writeFileSync(m,'1');process.exit(1)}setTimeout(()=>{},30000)`
        let order = []
        let infos = []
        let tRetry = 0
        let tHook = 0
        let r = await execCli(node, ['-e', script], {
            maxRetries: 1,
            retryDelayMs: 300,
            timeoutMs: 60000,
            onTrace: (e) => {
                if (e.type === 'retry') {
                    tRetry = Date.now()
                }
                if (['retry', 'attempt', 'timeout'].includes(e.type)) {
                    order.push(`${e.type}:${e.n || e.ms}`)
                }
            },
            beforeRetry: (info) => {
                tHook = Date.now()
                infos.push({ ...info, frozen: Object.isFrozen(info) })
                order.push('beforeRetry')
                return { timeoutMs: 800 }
            },
        })
        assert.strict.deepStrictEqual(infos, [{ n: 2, maxRetries: 1, timeoutMs: 60000, frozen: true }])
        assert.strict.deepStrictEqual(order, ['attempt:1', 'retry:2', 'beforeRetry', 'attempt:2', 'timeout:800'])
        //於等待之後呼叫: retry事件(等待300毫秒之前)至回調之間隔不短於等待(setTimeout由事件迴圈該輪之起始時刻起算, 可早於事件通知之時刻數毫秒, 故容許50毫秒; 未等待者為0)
        assert.ok(tHook - tRetry >= 250, `beforeRetry called ${tHook - tRetry}ms after the retry event`)
        assert.strict.deepStrictEqual([r.ok, r.attempts, r.error.startsWith('TIMEOUT after 0.8s')], [false, 2, true])
    })

    it(`B1 B2: should use each valid timeoutMs and fall back to opt.timeoutMs otherwise`, async function() {
        //以stopRetryIf之info.timeoutMs觀察每次嘗試實際採用之逾時
        let getterThrows = () => {
            let o = {}
            Object.defineProperty(o, 'timeoutMs', {
                get() {
                    throw new Error('timeoutMs getter boom')
                },
            })
            return o
        }
        let plan = {
            2: () => ({ timeoutMs: 4321 }),
            3: () => ({ timeoutMs: 'bad' }),
            4: () => ({ timeoutMs: '2500' }),
            5: () => {
                throw new Error('boom')
            },
            6: () => Promise.resolve({ timeoutMs: 777 }),
            7: () => ({ timeoutMs: 0 }),
            8: () => ({ timeoutMs: 2147483648 }),
            9: () => ({ timeoutMs: 1.5 }),
            10: () => 4321, //非物件
            11: () => getterThrows(),
            12: () => Promise.reject(new Error('x')),
            13: () => thenGetterThrows(),
            14: () => ({ timeoutMs: 999 }), //最後一次嘗試(其後不再呼叫stopRetryIf, 以呼叫序號核對)
        }
        let used = []
        let ns = []
        let r = await execCli(node, fail1, {
            maxRetries: 13,
            retryDelayMs: 1,
            timeoutMs: 60000,
            beforeRetry: (info) => {
                ns.push(info.n)
                return plan[info.n]()
            },
            stopRetryIf: (res, info) => {
                used.push(info.timeoutMs)
                return false
            },
        })
        assert.strict.deepStrictEqual(r.attempts, 14)
        assert.strict.deepStrictEqual(ns, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
        assert.strict.deepStrictEqual(used, [60000, 4321, 60000, 2500, 60000, 777, 60000, 60000, 60000, 60000, 60000, 60000, 60000])
    })

    it(`B3: should not start the retry when beforeRetry returns { stop: true } (also from a Promise)`, async function() {
        //stop恰為true者不受timeoutMs之讀取拋錯影響(外審sol第2輪#04)
        let stopWithThrowingTimeout = () => {
            let o = { stop: true }
            Object.defineProperty(o, 'timeoutMs', {
                get() {
                    throw new Error('timeoutMs getter boom')
                },
            })
            return o
        }
        for (let [lab, make] of [['object', () => ({ stop: true })], ['Promise', () => Promise.resolve({ stop: true, timeoutMs: 500 })], ['stop with throwing timeoutMs getter', stopWithThrowingTimeout]]) {
            let n = 0
            let { evs, onTrace } = recTrace()
            let r = await execCli(node, fail1, {
                maxRetries: 3,
                retryDelayMs: 1,
                onTrace,
                beforeRetry: (info) => {
                    n++
                    return info.n === 3 ? make() : { stop: 'true' } //stop非恰為true者照常啟動
                },
            })
            assert.strict.deepStrictEqual([r.attempts, r.code, n], [2, 1, 2], lab)
            assert.strict.deepStrictEqual(seq(evs), ['attempt:1', 'retry:2', 'attempt:2', 'retry:3', 'done:2:stopped'], lab)
        }
    })

    it(`N1: should ignore non-function stopRetryIf and beforeRetry`, async function() {
        let { evs, onTrace } = recTrace()
        let r = await execCli(node, fail1, { maxRetries: 2, retryDelayMs: 1, onTrace, stopRetryIf: true, beforeRetry: { stop: true } })
        assert.strict.deepStrictEqual(r.attempts, 3)
        assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'done').map((e) => e.reason), ['exhausted'])
    })

})
