import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { Writable } from 'stream'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsBuildWriteStreamText from '../src/fsBuildWriteStreamText.mjs'
import { runFsFail, ev, ev0 } from './tools/fsFailRun.mjs'


describe(`fsBuildWriteStreamText`, function() {

    let test = async() => {

        let ms = []

        let fdt = './_test_fsBuildWriteStreamText'

        fsCreateFolder(fdt) //創建臨時任務資料夾

        let fn = 't1.txt'
        let fp = `${fdt}/${fn}`

        let bdw = fsBuildWriteStreamText()

        let pm = bdw.create(fp)
        ms.push({ 'create': '' })

        bdw.write('abc')
        ms.push({ 'write': 'abc' })
        bdw.write('中文')
        ms.push({ 'write': '中文' })
        bdw.end()

        await pm

        let c = fs.readFileSync(fp, 'utf8')
        ms.push({ 'readFileSync': c })

        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // await test()
    // ms [
    //   { create: '' },
    //   { write: 'abc' },
    //   { write: '中文' },
    //   { readFileSync: 'abc\n中文\n' }
    // ]
    let ms = [
        { create: '' },
        { write: 'abc' },
        { write: '中文' },
        { readFileSync: 'abc\n中文\n' }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsBuildWriteStreamText write之回傳值與drain(R-FS-WRITE-DRAIN-01)`, function() {

    let fdt = path.resolve('./test/_tmp/fsBuildWriteStreamTextDrain')
    beforeEach(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
    })
    afterEach(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    //soon, Promise是否於下一個微任務即落定
    let soon = async (pm) => {
        let b = false
        pm.then(() => {
            b = true
        })
        await Promise.resolve()
        return b
    }

    //withStream, 執行期間以mk()之回傳值取代fs.createWriteStream之結果(mk收到真實之方法與引數)
    let withStream = async (mk, fn) => {
        let org = fs.createWriteStream
        fs.createWriteStream = (...args) => mk(org, ...args)
        try {
            return await fn()
        }
        finally {
            fs.createWriteStream = org
        }
    }

    //held, 寫入由案例放行之可寫流: next()完成目前之寫入
    let held = (opt = {}) => {
        let cbs = []
        let s = new Writable({ highWaterMark: 10, write: (c, e, cb) => cbs.push(cb), ...opt })
        return { s, next: (err) => cbs.shift()(err) }
    }

    it(`write returns true below the limit and false at the limit; drain settles after the content is written to the file`, async function() {
        let fp = path.join(fdt, 'a.txt')
        let w = fsBuildWriteStreamText()
        let pm = w.create(fp)
        assert.strictEqual(w.write('abc'), true)
        assert.strictEqual(await soon(w.drain()), true)
        let big = 'x'.repeat(300000)
        assert.strictEqual(w.write(big), false)
        assert.strictEqual(await soon(w.drain()), false)
        assert.strictEqual(await w.drain(), undefined)
        assert.strictEqual(fs.statSync(fp).size, 300005)
        assert.strictEqual(w.write('def'), true)
        await w.end()
        await pm
        assert.strictEqual(fs.readFileSync(fp, 'utf8') === `abc\n${big}\ndef\n`, true)
    })

    it(`writing 3000 lines with 'if (!w.write(line)) { await w.drain() }' keeps the pending content below the limit plus one line; without waiting it grows`, async function() {
        let line = 'y'.repeat(999)
        let run = async (fp, wait) => {
            let max = 0
            let s = null
            await withStream((org, ...args) => {
                s = org(...args)
                return s
            }, async () => {
                let w = fsBuildWriteStreamText()
                let pm = w.create(fp)
                for (let i = 0; i < 3000; i++) {
                    if (!w.write(line) && wait) {
                        await w.drain()
                    }
                    max = Math.max(max, s.writableLength)
                }
                w.end()
                await pm
            })
            assert.strictEqual(fs.statSync(fp).size, 3000 * 1000)
            return { max, limit: s.writableHighWaterMark + 1000 }
        }
        let r = await run(path.join(fdt, 'wait.txt'), true)
        assert.ok(r.max <= r.limit, JSON.stringify(r))
        let r2 = await run(path.join(fdt, 'nowait.txt'), false)
        assert.ok(r2.max > r2.limit * 10, JSON.stringify(r2)) //前提: 不等候者確會累積
    })

    it(`a write directly after end is a mistake of the caller and is not silent: it returns true, nothing waits, and create rejects with ERR_STREAM_WRITE_AFTER_END`, async function() {
        let w = fsBuildWriteStreamText()
        let pm = w.create(path.join(fdt, 'late.txt'))
        w.write('a')
        let pmEnd = w.end()
        assert.deepStrictEqual([w.write('x'.repeat(300000)), await soon(w.drain())], [true, true])
        await assert.rejects(pm, { code: 'ERR_STREAM_WRITE_AFTER_END' })
        await pmEnd
        assert.strictEqual(fs.readFileSync(path.join(fdt, 'late.txt'), 'utf8').includes('x'), false)
    })

    it(`before create, after end, and after a failure: write returns true (after create) and drain settles at once`, async function() {
        let w = fsBuildWriteStreamText()
        assert.strictEqual(await soon(w.drain()), true)
        let pm = w.create(fdt) //既有資料夾: EISDIR
        await assert.rejects(pm, { code: 'EISDIR' })
        assert.deepStrictEqual([w.write('x'.repeat(300000)), await soon(w.drain())], [true, true])
        let w2 = fsBuildWriteStreamText()
        let pm2 = w2.create('')
        assert.deepStrictEqual([w2.write('x'.repeat(300000)), await soon(w2.drain())], [true, true])
        await assert.rejects(pm2, { code: 'EINVAL' })
        let w3 = fsBuildWriteStreamText()
        let pm3 = w3.create(path.join(fdt, 'c.txt'))
        pm3.catch(() => {})
        w3.write('x'.repeat(300000))
        let pmEnd = w3.end()
        assert.strictEqual(await soon(w3.drain()), true) //已end者不再等候
        await pmEnd
        assert.strictEqual(w3.write('late'), true)
    })

    it(`a waiting drain settles (never rejects, never hangs) when: the file can not be opened, the write fails, the stream is closed, end() is called`, async function() {
        let w = fsBuildWriteStreamText()
        let pm = w.create(path.join(fdt, 'none', 'a.txt')) //上層不存在, 開檔為非同步故先等候
        assert.strictEqual(w.write('x'.repeat(300000)), false)
        assert.strictEqual(await w.drain(), undefined)
        await assert.rejects(pm, { code: 'ENOENT' })
        for (let [how, act, isOk] of [
            ['write', (h) => h.next(Object.assign(new Error('x'), { code: 'ENOSPC' })), false],
            ['close', (h) => h.s.destroy(), null],
            ['end', (h, b) => {
                b.end()
                h.next()
            }, true],
        ]) {
            let h = held()
            await withStream(() => h.s, async () => {
                let b = fsBuildWriteStreamText()
                let pmb = b.create(path.join(fdt, 'b.txt'))
                assert.strictEqual(b.write('x'.repeat(20)), false, how)
                let ds = [b.drain(), b.drain()]
                assert.strictEqual(await soon(ds[0]), false, how)
                act(h, b)
                assert.deepStrictEqual(await Promise.all(ds), [undefined, undefined], how)
                if (isOk !== null) {
                    let r = await pmb.then(() => 'ok', (err) => err.code)
                    assert.strictEqual(r, isOk ? 'ok' : 'ENOSPC', how)
                }
            })
        }
    })

    it(`many callers waiting at the same time: all settle by one event, no listener is added for each of them`, async function() {
        let h = held()
        await withStream(() => h.s, async () => {
            let b = fsBuildWriteStreamText()
            b.create(path.join(fdt, 'b.txt'))
            b.write('x'.repeat(20))
            let n = h.s.listenerCount('drain')
            let ds = Array.from({ length: 50 }, () => b.drain())
            assert.strictEqual(h.s.listenerCount('drain'), n)
            h.next()
            assert.strictEqual((await Promise.all(ds)).length, 50)
            b.write('y'.repeat(20)) //落定後可再等候
            let d = b.drain()
            assert.strictEqual(await soon(d), false)
            h.next()
            await d
            b.end()
        })
    })

    it(`create again while the first stream is still open: an event of the first one does not settle a drain of the second one`, async function() {
        let hs = [held(), held()]
        let i = 0
        await withStream(() => hs[i++].s, async () => {
            let b = fsBuildWriteStreamText()
            b.create(path.join(fdt, 'a.txt'))
            b.write('x'.repeat(20))
            let d1 = b.drain()
            b.create(path.join(fdt, 'b.txt'))
            b.write('x'.repeat(20))
            let d2 = b.drain()
            hs[0].next()
            await d1
            assert.strictEqual(await soon(d2), false)
            hs[1].next()
            await d2
        })
    })

    it(`the Promise of create settles before the Promise of end, with or without content`, async function() {
        for (let lines of [[], ['a'], ['a', 'b'.repeat(70000)]]) {
            let w = fsBuildWriteStreamText()
            let ms = []
            let pmCreate = w.create(path.join(fdt, 'o.txt')).then(() => ms.push('create'))
            lines.forEach((l) => w.write(l))
            let pmEnd = w.end().then(() => ms.push('end'))
            await Promise.all([pmCreate, pmEnd])
            assert.strict.deepStrictEqual(ms, ['create', 'end'])
        }
    })

    it(`createWriteStream that throws at once: create rejects an Error with its code (a thrown text too), write returns true and does not throw, drain and end settle`, async function() {
        for (let [thrown, exp] of [[Object.assign(new Error('EMFILE: too many open files'), { code: 'EMFILE' }), 'operation failed (code EMFILE)'], ['no stream', null]]) {
            await withStream(() => {
                throw thrown
            }, async () => {
                let w = fsBuildWriteStreamText()
                let pm = w.create(path.join(fdt, 'x.txt'))
                assert.deepStrictEqual([w.write('a'), await soon(w.drain())], [true, true])
                let e = await pm.then(() => 'resolved', (err) => err)
                assert.ok(e instanceof Error)
                if (exp !== null) {
                    assert.deepStrictEqual([e.message, e.code], [exp, 'EMFILE'])
                }
                assert.strictEqual(await w.end(), undefined)
            })
        }
        assert.deepStrictEqual(fs.readdirSync(fdt), [])
    })

    it(`create rejects an Error for whatever the stream gives as its error`, async function() {
        for (let [v, msg] of [['boom', 'boom'], [new Error('plain'), 'plain'], [Object.assign(new Error('x'), { code: 'EIO' }), 'operation failed (code EIO)']]) {
            let h = held()
            await withStream(() => h.s, async () => {
                let pm = fsBuildWriteStreamText().create(path.join(fdt, 'b.txt'))
                h.s.destroy(v)
                let err = await pm.then(() => null, (e) => e)
                assert.deepStrictEqual([err instanceof Error, err.message, err.code], [true, msg, v.code])
            })
        }
    })

})


describe(`fsBuildWriteStreamText 失敗回報(R-FS-REJECT-01)`, function() {

    //每案於獨立子行程執行(test/tools/fsFailRunner.mjs之WS*), 夾具建於test/_tmp/fsFail-<案名>/並於案例結束刪除
    //結果值經執行器之dv描述: { s: 'resolve'|'reject'|'syncThrow'|'pending', k: 值之類別('string'、'Error'、'undefined'等), v }; end()之settle逾時1.5秒即為'pending'(懸置)
    //ev(r)、ev0: 子行程之未處理rejection與未捕捉例外及其期望(皆空)
    this.timeout(60000)

    it(`WS01 should reject an Error 'operation failed (code EISDIR)' with its code (without the path) from create() when the path is an existing folder`, function() {
        let { r } = runFsFail('WS01')
        let res = r.out.res
        //R-FS-STATEERR-01: 系統錯誤之拒絕值為帶code之Error; R-FS-ERRMSG-01(W-23): 捕捉之Node原生錯誤(串流'error', EISDIR)改固定詞彙加錯誤碼, 不帶路徑
        //R-PM-SETTLE-01 規則2: 不得產生unhandledRejection或uncaughtException(以下各案同)
        assert.strict.deepStrictEqual({ res, ...ev(r) }, { res: { s: 'reject', k: 'Error', v: 'Error: operation failed (code EISDIR)', code: 'EISDIR' }, ...ev0 })
    })

    it(`WS02 should reject an Error 'operation failed (code ENOENT|ENOTDIR)' with its code (without the path) from create() when the parent of the path is a file`, function() {
        let { r } = runFsFail('WS02')
        let res = r.out.res
        //R-FS-STATEERR-01: 系統錯誤之拒絕值為帶code之Error; R-FS-ERRMSG-01(W-23): 捕捉之Node原生錯誤(ENOENT或ENOTDIR, 依平台)改固定詞彙加錯誤碼, 不帶路徑
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, code: ['ENOENT', 'ENOTDIR'].includes(res.code), v: res.v, ...ev(r) }, { s: 'reject', k: 'Error', code: true, v: `Error: operation failed (code ${res.code})`, ...ev0 })
    })

    it(`WS03 should return a Promise that rejects an Error with the code EINVAL (not throw synchronously) from create() when the path is undefined`, function() {
        let { r } = runFsFail('WS03')
        let res = r.out.res
        //R-FS-REJECT-01 規則2: 不得同步拋出; 規則5: create回傳Promise; 拒絕值恆為Error
        //R-FS-INVALID-PATH-01 規則2、3: 無效路徑(此為undefined)之訊息為固定說明字串(不帶輸入值)
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, v: res.v, code: res.code, ...ev(r) }, { s: 'reject', k: 'Error', v: 'Error: invalid fp: must be a non-empty string', code: 'EINVAL', ...ev0 })
    })

    it(`WS05 should settle end() (resolve) after create() failed`, function() {
        let { r } = runFsFail('WS05')
        //R-FS-REJECT-01 規則5: create失敗後呼叫end()須settle(無開啟中之串流時resolve), 不得懸置
        assert.strict.deepStrictEqual({ create: r.out.create, end: r.out.end, ...ev(r) }, { create: 'reject', end: { s: 'resolve', k: 'undefined' }, ...ev0 })
    })

    it(`WS06 should settle end() (resolve) when create() was never called`, function() {
        let { r } = runFsFail('WS06')
        //R-FS-REJECT-01 規則5: 未create即呼叫end()須settle(無開啟中之串流時resolve), 不得同步拋出(規則2)
        assert.strict.deepStrictEqual({ end: r.out.end, ...ev(r) }, { end: { s: 'resolve', k: 'undefined' }, ...ev0 })
    })

    it(`WS07 (守門) should resolve the Promise of create() at finish and the Promise of end() at close on a normal write`, function() {
        let { r } = runFsFail('WS07')
        //R-FS-REJECT-01 規則5與規則9: create回傳Promise(寫入完成resolve), end回傳Promise(串流關閉後resolve)
        assert.strict.deepStrictEqual({ create: r.out.create, end: r.out.end, content: r.out.content, ...ev(r) }, { create: { s: 'resolve', k: 'undefined' }, end: { s: 'resolve', k: 'undefined' }, content: 'abc\n', ...ev0 })
    })

    //WS08~WS10(外審 opus F14): 依JSDoc範例之流程(create→write→write→end→await pm)整段包try呼叫, 任一步同步拋出即跳至catch而不再await pm(呼叫端之寫法)
    it(`WS08 should not throw synchronously and let 'await pm' reject an Error with the code EINVAL when the doc example flow is given an undefined fp`, function() {
        let { r } = runFsFail('WS08')
        let o = r.out
        //R-FS-REJECT-01 規則2: 不得同步拋出(create同步失敗後write、end不動作不拋錯, 流程走到await pm); 規則5: end須settle(resolve)
        assert.strict.deepStrictEqual({ stage: o.stage, end: o.end }, { stage: 'awaitPm', end: { s: 'resolve', k: 'undefined' } })
        //await pm者收到帶code之Error; R-FS-INVALID-PATH-01: 訊息為固定說明字串
        assert.strict.deepStrictEqual(o.caught, { k: 'Error', v: 'Error: invalid fp: must be a non-empty string', code: 'EINVAL' })
        //R-FS-REJECT-01 規則7之精神: create之Promise不得成unhandledRejection
        assert.strict.deepStrictEqual(ev(r), ev0)
    })

    it(`WS08 should not crash a process without handlers (exit code 0) in the doc example flow with an undefined fp`, function() {
        let rc = runFsFail('WS08', { exitMode: 'nohandler', allowNoResult: true })
        //R-FS-REJECT-01 規則7之精神: 不得成unhandledRejection致無處理器時行程以離開碼1結束
        assert.strict.deepStrictEqual({ status: rc.status, hasResult: rc.r !== null }, { status: 0, hasResult: true })
    })

    it(`WS09 should not throw synchronously nor cause an unhandledRejection when the Promise of create() with an undefined fp is not handled by the caller`, function() {
        let { r } = runFsFail('WS09')
        //R-FS-REJECT-01 規則2: create不得同步拋出; 規則7之精神: create回傳之Promise先標記已處理(await者仍收到rejection, 見WS08), 呼叫端未接時不得成unhandledRejection
        assert.strict.deepStrictEqual({ syncThrow: r.out.syncThrow, ...ev(r) }, { syncThrow: null, ...ev0 })
    })

    it(`WS09 should not crash a process without handlers (exit code 0) when the Promise of create() is not handled`, function() {
        let rc = runFsFail('WS09', { exitMode: 'nohandler', allowNoResult: true })
        //R-FS-REJECT-01 規則7之精神: 不得成unhandledRejection致無處理器時行程以離開碼1結束
        assert.strict.deepStrictEqual({ status: rc.status, hasResult: rc.r !== null }, { status: 0, hasResult: true })
    })

    it(`WS10 (守門) should not throw synchronously (also on a write after the stream errored) and let 'await pm' reject an Error with its code when the doc example flow is given an existing folder`, function() {
        let { r } = runFsFail('WS10')
        let o = r.out
        //R-FS-REJECT-01 規則2: 不得同步拋出(串流'error'後之write不動作不拋錯); 規則5: end須settle(resolve)
        assert.strict.deepStrictEqual({ stage: o.stage, end: o.end }, { stage: 'awaitPm', end: { s: 'resolve', k: 'undefined' } })
        //R-FS-STATEERR-01、R-FS-ERRMSG-01: await pm者收到開檔錯誤之Error(固定詞彙'operation failed (code EISDIR)', 不帶路徑, code為EISDIR)
        assert.strict.deepStrictEqual({ caught: o.caught, ...ev(r) }, { caught: { k: 'Error', v: 'Error: operation failed (code EISDIR)', code: 'EISDIR' }, ...ev0 })
    })

    it(`WS11 (守門) should throw a TypeError synchronously from write() when create() was never called`, function() {
        let { r } = runFsFail('WS11')
        let res = r.out.res
        //R-FS-REJECT-01 站點全集之刻意不套: 未呼叫create即write維持同步拋TypeError(JSDoc載須於create後呼叫; 外審 opus F14之裁定只及已呼叫create而失敗者)
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, typeError: /^TypeError: /.test(res.v), ...ev(r) }, { s: 'syncThrow', k: 'Error', typeError: true, ...ev0 })
    })

})
