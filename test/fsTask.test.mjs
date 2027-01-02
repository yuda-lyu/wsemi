import fs from 'fs'
import crypto from 'crypto'
import assert from 'assert'
import fsDeleteFile from '../src/fsDeleteFile.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import fsTask from '../src/fsTask.mjs'
import getFileName from '../src/getFileName.mjs'
import { traceRec } from './tools/timeKit.mjs'
import { nativeErr, faultRealFs } from './tools/fsFaultKit.mjs'
import { holdLocked } from './tools/fsSafeKit.mjs'
import { sleep, waitUntil } from './tools/fsWatchKit.mjs'
import { makeLink } from './tools/linkSandbox.mjs'

let __dirname = dirname(fileURLToPath(import.meta.url))


describe(`fsTask 檔案來源之紀錄須為一般物件(R-OBJ-ITER-01 候選9)`, function() {

    //fpHash.json、fpResult.json 讀自檔案(可能被竄改或損毀), 須視為一般物件之字典: length 為一般鍵; 非一般物件者為異常紀錄而回報(R-FS-RECORD-01, ws725b 起; 原視為無紀錄)
    let root = join(__dirname, '_tmp', 'fsTaskRecord')
    let wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    let item = (p) => [{ type: 'file', path: p }]

    //測試自建自刪(只刪本案資料夾, 不刪 test/_tmp 根目錄)
    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
        assert.strict.strictEqual(fs.existsSync(root), false)
    })

    //breakHash, 使本行程之crypto.createHash拋錯(模擬雜湊計算失敗, 使掃描失敗); 傳回還原函數(須於finally呼叫)
    //  原以無效之typeHash('nosuchalg')誘發掃描失敗, 但雜湊演算法屬安全相關opt(R-HASH-TYPE-01): 無效之typeHash現於建構時同步拋錯, 不再能誘發掃描失敗
    //  mocha以檔為單位分行程並行, 此處只影響本檔所在之行程; 同檔之測試依序執行
    let breakHash = () => {
        let orig = crypto.createHash
        crypto.createHash = () => {
            throw new Error('hash is broken')
        }
        return () => {
            crypto.createHash = orig
        }
    }

    //mk, 建立案例資料夾: watch 為監看夾(可預放檔案), _tkfs 為儲存夾(可預寫紀錄檔原文)
    let mk = (name, { hash = null, result = null, files = {} } = {}) => {
        let base = join(root, name)
        fs.rmSync(base, { recursive: true, force: true })
        let fd = join(base, 'watch')
        let st = join(base, '_tkfs')
        fs.mkdirSync(fd, { recursive: true })
        fs.mkdirSync(st, { recursive: true })
        for (let [fn, c] of Object.entries(files)) {
            fs.writeFileSync(join(fd, fn), c, 'utf8')
        }
        if (hash !== null) {
            fs.writeFileSync(join(st, 'fpHash.json'), hash, 'utf8')
        }
        if (result !== null) {
            fs.writeFileSync(join(st, 'fpResult.json'), result, 'utf8')
        }
        return { fd, st }
    }

    //watch, 以 40 ms 輪詢 ms 毫秒, 收集 change 事件並立即 resolve 其 pm
    let watch = async (c, ms = 400) => {
        let events = []
        let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 40 })
        ev.on('change', (msg) => {
            events.push({ type: msg.type, fp: msg.fp, fn: msg.fn, hash: msg.hash })
            msg.pm.resolve()
        })
        try {
            await wait(ms)
        }
        finally {
            ev.clear()
        }
        return events
    }

    let readJson = (c, fn) => JSON.parse(fs.readFileSync(join(c.st, fn), 'utf8'))
    let sortBy = (arr) => [...arr].sort((a, b) => (a.fp < b.fp ? -1 : 1))

    //以下為以觀察回調(opt.onTrace)同步之版本(R-TRACE-01): 原以固定時窗(300~500ms)等待首輪(含2輪)掃描、派發並更新紀錄檔後斷言, 掃描慢於時窗時events少一筆或紀錄檔尚未更新
    //isIdle, 一輪比對結果無任何變更(即先前所有變更皆已派發並記入紀錄檔)
    let isIdle = (e) => e.type === 'compare' && e.add + e.del + e.diff === 0

    //watchUntil, 以 40 ms 輪詢, 收集 change 事件並立即 resolve 其 pm, 等到出現「無任何變更」之比對才停止並回傳事件與觀察紀錄器; 若比對已超過 maxRounds 輪仍未收斂(如重複派發同一變更)亦停止, 交由斷言判定, 以免缺陷版懸置
    let watchUntil = async (c, maxRounds) => {
        let tr = traceRec()
        let events = []
        let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 40, onTrace: tr.on })
        ev.on('change', (msg) => {
            events.push({ type: msg.type, fp: msg.fp, fn: msg.fn, hash: msg.hash })
            msg.pm.resolve()
        })
        try {
            await tr.wait((e) => isIdle(e) || (e.type === 'compare' && tr.events.filter((x) => x.type === 'compare').length > maxRounds))
        }
        finally {
            ev.clear()
        }
        return { events, tr }
    }

    //seq, 觀察事件轉為簡式字串序列; 略去tick與skip(其有無與次數取決於計時器相對於掃描之時差, 非規格), 路徑類欄位不列入(由change事件斷言)
    let seq = (tr) => tr.events.filter((e) => e.type !== 'tick' && e.type !== 'skip').map((e) => {
        if (e.type === 'scan') {
            return e.phase === 'start' ? 'scan:start' : `scan:end files=${e.files} records=${e.records}`
        }
        if (e.type === 'compare') {
            return `compare +${e.add} -${e.del} ~${e.diff} =${e.same}`
        }
        if (e.type === 'emit' || e.type === 'record') {
            return `${e.type} ${e.kind}`
        }
        if (e.type === 'settle') {
            return `settle ${e.kind} ${e.ok ? 'ok' : 'fail'}`
        }
        return e.type
    })

    it(`should treat a length key of fpHash.json as an ordinary path: one del event per recorded key and none repeated`, async function() {
        //修前: 整個字典依 length 當類陣列迭代, 每個輪詢週期重複派發 { type: 'del', fp: '0', fn: '0', hash: '' }
        let c = mk('hash-length', { hash: '{"length":1,"a":"h"}' })
        let { events, tr } = await watchUntil(c, 4)
        //每鍵恰一個del事件且不重複(修前之缺陷版重複派發而不收斂, 比對超過4輪即停止並使此斷言失敗)
        assert.strict.deepStrictEqual(sortBy(events), [
            { type: 'del', fp: 'a', fn: 'a', hash: 'h' },
            { type: 'del', fp: 'length', fn: 'length', hash: 1 },
        ])
        assert.strict.deepStrictEqual(readJson(c, 'fpHash.json'), {})
        //恰2輪掃描各派發1個del並於派發後更新紀錄檔(紀錄筆數2→1→0), 第3輪為無變更之比對, 隨後clear
        assert.strict.deepStrictEqual(seq(tr), [
            'scan:start', 'scan:end files=0 records=2', 'compare +0 -2 ~0 =0', 'emit del', 'settle del ok', 'record del',
            'scan:start', 'scan:end files=0 records=1', 'compare +0 -1 ~0 =0', 'emit del', 'settle del ok', 'record del',
            'scan:start', 'scan:end files=0 records=0', 'compare +0 -0 ~0 =0', 'clear',
        ])
    })

    it(`should dispatch one del event for a recorded path and update the record (control without length)`, async function() {
        let c = mk('hash-control', { hash: '{"a":"h"}' })
        let { events, tr } = await watchUntil(c, 3)
        assert.strict.deepStrictEqual(events, [{ type: 'del', fp: 'a', fn: 'a', hash: 'h' }])
        assert.strict.deepStrictEqual(readJson(c, 'fpHash.json'), {})
        assert.strict.deepStrictEqual(seq(tr), [
            'scan:start', 'scan:end files=0 records=1', 'compare +0 -1 ~0 =0', 'emit del', 'settle del ok', 'record del',
            'scan:start', 'scan:end files=0 records=0', 'compare +0 -0 ~0 =0', 'clear',
        ])
    })

    it(`should dispatch add once for a watched file named length`, async function() {
        let c = mk('hash-file-length', { files: { length: 'abc' } })
        let { events, tr } = await watchUntil(c, 3)
        assert.strict.deepStrictEqual(events.map((v) => [v.type, v.fn]), [['add', 'length']])
        assert.strict.deepStrictEqual(Object.keys(readJson(c, 'fpHash.json')), [events[0].fp])
        assert.strict.deepStrictEqual(seq(tr), [
            'scan:start', 'scan:end files=1 records=0', 'compare +1 -0 ~0 =0', 'emit add', 'settle add ok', 'record add',
            'scan:start', 'scan:end files=1 records=1', 'compare +0 -0 ~0 =1', 'clear',
        ])
    })

    //紀錄檔內容不是JSON物件(含空檔、無法解析)者為異常紀錄而回報(R-FS-RECORD-01, 同fsTaskCp; 原視為無紀錄, ws725b改), 本輪不比對不派發, 紀錄檔不被覆寫
    let notObjs = ['["a","b"]', '"abc"', '123', 'null', 'true', '{bad', '']
    for (let content of notObjs) {
        it(`should not dispatch when fpHash.json is not a plain object (${JSON.stringify(content)}): no event for an empty folder`, async function() {
            let c = mk('hash-notobj', { hash: content })
            let events = await watch(c, 300)
            assert.strict.deepStrictEqual(events, [])
        })

        it(`should report error { fun: 'readHash' } with 'invalid task record: must be a JSON object', dispatch nothing and keep the record when fpHash.json is not a plain object (${JSON.stringify(content)})`, async function() {
            let c = mk('hash-notobj-file', { hash: content, files: { 'f.txt': 'abc' } })
            let tr = traceRec()
            let errs = []
            let events = []
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 40, onTrace: tr.on })
            ev.on('error', (m) => errs.push(m))
            ev.on('change', (msg) => {
                events.push(msg.type)
                msg.pm.resolve()
            })
            try {
                await tr.wait((e) => e.type === 'fail')
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(events, [])
            assert.ok(errs.length >= 1)
            assert.strict.strictEqual(errs[0].fun, 'readHash')
            assert.ok(errs[0].msg instanceof Error)
            assert.strict.strictEqual(errs[0].msg.message, 'invalid task record: must be a JSON object')
            assert.ok(tr.events.some((e) => e.type === 'fail' && e.fun === 'readHash'))
            assert.ok(!tr.events.some((e) => e.type === 'compare' || e.type === 'emit'))
            assert.strict.strictEqual(fs.readFileSync(join(c.st, 'fpHash.json'), 'utf8'), content)
        })
    }

    it(`should keep other results and the length key when fpResult.json has a length key and a result is taken`, function() {
        //修前: each 依 length 當類陣列迭代, 其他結果全被清空, 檔案寫成 {}
        let c = mk('result-length', { result: JSON.stringify({ 'length': 0, 'a|h': item('x'), 'b|h': item('y') }) })
        let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 100000 })
        try {
            assert.strict.deepStrictEqual(ev.getAndEliminateResult('a', 'h'), item('x'))
        }
        finally {
            ev.clear()
        }
        assert.strict.deepStrictEqual(readJson(c, 'fpResult.json'), { 'length': 0, 'b|h': item('y') })
    })

    it(`should keep other results when a result is taken (control without length)`, function() {
        let c = mk('result-control', { result: JSON.stringify({ 'a|h': item('x'), 'b|h': item('y') }) })
        let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 100000 })
        try {
            assert.strict.deepStrictEqual(ev.getAndEliminateResult('a', 'h'), item('x'))
        }
        finally {
            ev.clear()
        }
        assert.strict.deepStrictEqual(readJson(c, 'fpResult.json'), { 'b|h': item('y') })
    })

    for (let content of notObjs) {
        it(`should throw 'invalid task result record: must be a JSON object' from getResult, setResult and getAndEliminateResult and keep the record when fpResult.json is not a plain object (${JSON.stringify(content)})`, function() {
            //R-FS-RECORD-01(ws725b): 原視為無紀錄(其前之修前: 字串/數字/null/布林使 setResult 拋 TypeError); 現為異常紀錄而同步拋固定訊息
            let c = mk('result-notobj', { result: content })
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 100000 })
            try {
                for (let fn of [() => ev.getResult('x', 'y'), () => ev.getAndEliminateResult('x', 'y'), () => ev.setResult('f', 'h', item('p'))]) {
                    assert.throws(fn, (err) => err instanceof Error && err.message === 'invalid task result record: must be a JSON object')
                }
                assert.strict.strictEqual(fs.readFileSync(join(c.st, 'fpResult.json'), 'utf8'), content)
            }
            finally {
                ev.clear()
            }
        })
    }

    it(`should skip exactly one BOM at the start of fpResult.json and write it back without BOM`, function() {
        let bom = String.fromCharCode(0xfeff)
        let c = mk('result-bom', { result: bom + JSON.stringify({ 'a|h': item('x'), 'b|h': item('y') }) })
        let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 100000 })
        try {
            assert.strict.deepStrictEqual(ev.getAndEliminateResult('a', 'h'), item('x'))
        }
        finally {
            ev.clear()
        }
        assert.strict.strictEqual(fs.readFileSync(join(c.st, 'fpResult.json'), 'utf8'), JSON.stringify({ 'b|h': item('y') }))
    })

    it(`should document in the JSDoc the options it actually reads: opt.typeHash (not opt.type) and opt.fdStorage, and use opt.typeHash as the hash method`, async function() {
        //wsemi-run09: JSDoc原寫opt.type而程式讀opt.typeHash(給opt.type無作用), 且opt.fdStorage未列入JSDoc; 以程式與語意為準(typeHash不與事件之type混淆), 改JSDoc
        let src = fs.readFileSync(join(__dirname, '..', 'src', 'fsTask.mjs'), 'utf8')
        let params = [...src.matchAll(/@param\s+\{[^}]*\}\s+\[?opt\.(\w+)/g)].map((m) => m[1])
        assert.strict.deepStrictEqual({ typeHash: params.includes('typeHash'), fdStorage: params.includes('fdStorage'), type: params.includes('type') }, { typeHash: true, fdStorage: true, type: false })
        //程式確實讀typeHash(sha1為40碼十六進位)而不讀type(預設md5為32碼)
        let firstHash = (name, extra) => new Promise((resolve, reject) => {
            let c = mk(name, { files: { 'a.txt': 'abc' } })
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 40, ...extra })
            let tGuard = setTimeout(() => {
                ev.clear()
                reject(new Error('firstHash: no change event'))
            }, 20000)
            ev.on('change', (msg) => {
                clearTimeout(tGuard)
                ev.clear()
                msg.pm.resolve()
                resolve(msg.hash)
            })
        })
        let hs = []
        hs.push(await firstHash('opt-md5', {}))
        hs.push(await firstHash('opt-sha1', { typeHash: 'sha1' }))
        hs.push(await firstHash('opt-type-ignored', { type: 'sha1' }))
        assert.strict.deepStrictEqual(hs, ['900150983cd24fb0d6963f7d28e17f72', 'a9993e364706816aba3e25717850c26c9cd0d89d', '900150983cd24fb0d6963f7d28e17f72'])
    })

    describe(`fsTask 之change無監聽器時不上鎖(排程第1030項)`, function() {

        //修前: 無change監聽器時照樣上鎖並建msg.pm, 無人能settle它, 鎖永不解, 之後之變更(含監聽器晚掛者)皆不派發
        let md5 = (s) => crypto.createHash('md5').update(s).digest('hex')

        //fmt, 觀察事件轉為簡式字串(略去tick, 其次數取決於計時器時差)
        let fmt = (tr, from = 0) => tr.events.slice(from).filter((e) => e.type !== 'tick').map((e) => {
            if (e.type === 'scan') {
                return `scan:${e.phase}`
            }
            if (e.type === 'compare') {
                return `compare +${e.add} -${e.del} ~${e.diff} =${e.same}`
            }
            if (e.type === 'skip') {
                return `skip ${e.reason}`
            }
            if (e.type === 'emit' || e.type === 'record') {
                return `${e.type} ${e.kind}`
            }
            if (e.type === 'settle') {
                return `settle ${e.kind} ${e.ok ? 'ok' : 'fail'}`
            }
            return e.type
        })

        it(`should not lock while change has no listener: it rescans every round without dispatching or updating the record, then dispatches the changes in order once a listener is attached`, async function() {
            //JSDoc @returns: 派發前change無監聽器則不上鎖、不建msg.pm、不更新紀錄, 下一輪再判
            let c = mk('nolistener-late', { hash: '{"gone":"h0"}', files: { 'a.txt': 'abc' } })
            let tr = traceRec()
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, onTrace: tr.on })
            let events = []
            try {
                await tr.wait((e) => e.type === 'skip', 0, 2) //缺陷版之skip為lock, 亦會到達, 由下列斷言判定
                assert.strict.deepStrictEqual(fmt(tr).slice(0, 8), [
                    'scan:start', 'scan:end', 'compare +1 -1 ~0 =0', 'skip no listener',
                    'scan:start', 'scan:end', 'compare +1 -1 ~0 =0', 'skip no listener',
                ])
                assert.strict.strictEqual(fs.readFileSync(join(c.st, 'fpHash.json'), 'utf8'), '{"gone":"h0"}')
                let k = tr.mark()
                ev.on('change', (msg) => {
                    events.push([msg.type, msg.fn, msg.hash])
                    msg.pm.resolve()
                })
                await tr.wait((e) => e.type === 'record' && e.kind === 'add', k)
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(events, [['del', 'gone', 'h0'], ['add', 'a.txt', md5('abc')]])
            let rec = readJson(c, 'fpHash.json')
            assert.strict.deepStrictEqual(Object.entries(rec).map(([k, v]) => [getFileName(k), v]), [['a.txt', md5('abc')]])
        })

        it(`should dispatch the latest state to a listener attached after the first detection, and again after a once listener is used up`, async function() {
            //監聽器晚於首次偵測才掛(含once用完後listenerCount回到0): 未派發之變更不寫紀錄, 掛上後以當下之內容派發
            let c = mk('nolistener-after-first')
            let fp = join(c.fd, 'f.txt')
            let tr = traceRec()
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, onTrace: tr.on })
            let events = []
            let take = (msg) => {
                events.push([msg.type, msg.fn, msg.hash])
                msg.pm.resolve()
            }
            //nextJudged, 自k起等到一輪「寫檔之後才開始」之掃描被判定(skip), 使該輪必讀到寫後之內容
            let nextJudged = async (k) => {
                await tr.wait((e) => e.type === 'scan' && e.phase === 'start', k)
                let i = tr.events.findIndex((e, j) => j >= k && e.type === 'scan' && e.phase === 'start')
                return tr.wait((e) => e.type === 'skip', i)
            }
            try {
                await tr.wait(isIdle) //首次偵測: 無變更
                assert.strict.deepStrictEqual(fmt(tr).some((s) => s.startsWith('skip')), false) //無變更之輪次不通知skip

                let k = tr.mark()
                fs.writeFileSync(fp, 'v1', 'utf8')
                assert.strict.strictEqual((await nextJudged(k)).reason, 'no listener')
                k = tr.mark()
                fs.writeFileSync(fp, 'v2', 'utf8')
                assert.strict.strictEqual((await nextJudged(k)).reason, 'no listener')
                assert.strict.strictEqual(fs.existsSync(join(c.st, 'fpHash.json')), false)

                k = tr.mark()
                ev.once('change', take)
                await tr.wait((e) => e.type === 'record', k)
                assert.strict.deepStrictEqual(events, [['add', 'f.txt', md5('v2')]])
                assert.strict.strictEqual(ev.listenerCount('change'), 0)

                k = tr.mark()
                fs.writeFileSync(fp, 'v3', 'utf8')
                assert.strict.strictEqual((await nextJudged(k)).reason, 'no listener')
                k = tr.mark()
                ev.on('change', take)
                await tr.wait((e) => e.type === 'record', k)
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(events, [['add', 'f.txt', md5('v2')], ['diff', 'f.txt', md5('v3')]])
        })

        it(`should keep the failure handling for a listener attached late: a throwing or rejecting listener rejects msg.pm, releases the lock and gets the same change again`, async function() {
            //JSDoc @returns: 監聽器同步拋錯或回傳之原生Promise被reject時先reject該次msg.pm(不更新紀錄、解鎖), 下輪重試
            let c = mk('nolistener-late-fail', { files: { 'a.txt': 'abc' } })
            let tr = traceRec()
            let errs = []
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, onTrace: tr.on })
            ev.on('error', (e) => errs.push([e.fun, e.msg.message]))
            let n = 0
            let k = 0
            try {
                await tr.wait((e) => e.type === 'skip')
                assert.strict.strictEqual(tr.events.filter((e) => e.type === 'skip')[0].reason, 'no listener')
                k = tr.mark()
                ev.on('change', (msg) => {
                    n++
                    if (n === 1) {
                        throw new Error('sync boom')
                    }
                    if (n === 2) {
                        return Promise.reject(new Error('async boom'))
                    }
                    msg.pm.resolve()
                })
                await tr.wait((e) => e.type === 'record', k)
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(fmt(tr, k).filter((s) => /^(emit|settle|record)/.test(s)), [
                'emit add', 'settle add fail', 'emit add', 'settle add fail', 'emit add', 'settle add ok', 'record add',
            ])
            assert.strict.deepStrictEqual(errs, [['listener', 'sync boom'], ['listener', 'async boom']])
        })

        it(`should not lock when the onTrace callback removes the last change listener right before the dispatch`, async function() {
            //JSDoc @returns與onTrace: 'emit'回呼內移除監聽器者其後接skip 'no listener', 該次不派發、不上鎖、不更新紀錄
            let c = mk('nolistener-off-in-trace', { files: { 'a.txt': 'abc', 'b.txt': 'xyz' } })
            let tr = traceRec()
            let events = []
            let take = (msg) => {
                events.push([msg.type, msg.fn, msg.hash])
                msg.pm.resolve()
            }
            let off = true
            let ev = fsTask(c.fd, {
                fdStorage: c.st,
                timeInterval: 20,
                onTrace: (e) => {
                    if (e.type === 'emit' && off) {
                        off = false
                        ev.off('change', take)
                    }
                    tr.on(e)
                },
            })
            ev.on('change', take)
            try {
                //缺陷版: 首個skip為lock(鎖永不解)
                assert.strict.strictEqual((await tr.wait((e) => e.type === 'skip')).reason, 'no listener')
                await tr.wait((e) => e.type === 'skip', 0, 2)
                assert.strict.deepStrictEqual(fmt(tr).slice(0, 9), [
                    'scan:start', 'scan:end', 'compare +2 -0 ~0 =0', 'emit add', 'skip no listener', //該輪到此為止, 不再逐檔判定其餘變更
                    'scan:start', 'scan:end', 'compare +2 -0 ~0 =0', 'skip no listener',
                ])
                assert.strict.deepStrictEqual(events, [])
                assert.strict.strictEqual(fs.existsSync(join(c.st, 'fpHash.json')), false)
                let k = tr.mark()
                ev.on('change', take)
                await tr.wait((e) => e.type === 'record', k, 2)
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(events, [['add', 'a.txt', md5('abc')], ['add', 'b.txt', md5('xyz')]])
        })

        it(`should behave the same without onTrace: keep scanning while change has no listener and dispatch to a listener attached later`, async function() {
            //未傳onTrace之行為同(R-TRACE-01規則3); 同步點: 掃描每輪對各檔呼叫一次crypto.createHash, 上鎖後即不再掃描
            let c = mk('nolistener-no-trace', { files: { 'a.txt': 'abc' } })
            let hash = md5('abc')
            let until = async (pred, msg) => {
                let t0 = Date.now()
                while (!pred()) {
                    if (Date.now() - t0 > 20000) { //只防懸置
                        throw new Error(msg)
                    }
                    await new Promise((resolve) => setTimeout(resolve, 5))
                }
            }
            let orig = crypto.createHash
            let n = 0
            let events = []
            let ev = null
            try {
                crypto.createHash = (...args) => {
                    n++
                    return orig.apply(crypto, args)
                }
                ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20 })
                await until(() => n >= 3, 'scanning stopped while change had no listener') //第3次掃描開始即代表前2輪已判定完畢
                assert.strict.strictEqual(fs.existsSync(join(c.st, 'fpHash.json')), false)
                ev.on('change', (msg) => {
                    events.push([msg.type, msg.fn, msg.hash])
                    msg.pm.resolve()
                })
                await until(() => fs.existsSync(join(c.st, 'fpHash.json')), 'the late listener did not get the change')
            }
            finally {
                crypto.createHash = orig
                if (ev) {
                    ev.clear()
                }
            }
            assert.strict.deepStrictEqual(events, [['add', 'a.txt', hash]])
        })

    })

    describe(`fsTask 觀察回調(onTrace, R-TRACE-01)`, function() {

        //runOnce, 同一情境(紀錄檔含已不存在之gone、資料夾新增a.txt: 依序派發del gone、add a.txt)以指定之onTrace執行, 兩個change皆settle且紀錄檔更新後回傳結果
        //  同步點為第2個change之pm.resolve後讓出一輪(setImmediate): 其前之microtask已完成紀錄檔寫入; 不依賴onTrace, 故未傳或無效之onTrace亦可同步; 防懸置用真實計時器
        let runOnce = (onTrace) => new Promise((resolve, reject) => {
            let c = mk('trace-p3', { hash: '{"gone":"h0"}', files: { 'a.txt': 'abc' } })
            let opt = { fdStorage: c.st, timeInterval: 40 }
            if (onTrace !== undefined) {
                opt.onTrace = onTrace
            }
            let ev = fsTask(c.fd, opt)
            let events = []
            let tGuard = setTimeout(() => {
                ev.clear()
                reject(new Error('runOnce: not finished'))
            }, 20000)
            ev.on('change', (msg) => {
                events.push({ type: msg.type, fn: msg.fn, hash: msg.hash })
                msg.pm.resolve()
                if (events.length === 2) {
                    setImmediate(() => {
                        clearTimeout(tGuard)
                        ev.clear()
                        resolve({ events, record: readJson(c, 'fpHash.json') })
                    })
                }
            })
        })

        it(`should behave the same without onTrace, with a recording onTrace, and with a throwing, rejecting or invalid onTrace`, async function() {
            //R-TRACE-01 P3: 未傳觀察回調時行為不變; P4: 回調之拋錯與回傳值不影響偵測、不產生未處理之rejection
            let un = []
            let onUn = (v) => un.push(String(v))
            process.on('unhandledRejection', onUn)
            let rec = traceRec()
            let rs = []
            try {
                for (let onTrace of [undefined, rec.on, () => {
                    throw new Error('trace boom')
                }, () => Promise.reject(new Error('trace reject')), 'abc']) {
                    rs.push(await runOnce(onTrace))
                }
                await new Promise((resolve) => setImmediate(resolve)) //讓回調回傳之rejection有機會成為unhandledRejection
            }
            finally {
                process.removeListener('unhandledRejection', onUn)
            }
            //五種結果完全相同: 先del gone後add a.txt, 紀錄檔只剩a.txt
            for (let r of rs) {
                assert.strict.deepStrictEqual(r, rs[0])
            }
            assert.strict.deepStrictEqual(rs[0].events.map((v) => [v.type, v.fn]), [['del', 'gone'], ['add', 'a.txt']])
            assert.strict.deepStrictEqual(Object.keys(rs[0].record).map(getFileName), ['a.txt'])
            assert.strict.deepStrictEqual(un, [])
            //紀錄器確有收到事件(兩輪變更皆已記入紀錄檔)
            assert.strict.deepStrictEqual(rec.events.filter((e) => e.type === 'record').map((e) => e.kind), ['del', 'add'])
        })

        it(`should notify tick, skip, scan, compare, emit, settle, record, fail and clear through onTrace with frozen events of primitive fields and no receiver`, async function() {
            //JSDoc opt.onTrace: 事件為凍結物件{ type, ... }, 欄位依type列舉且皆為原始值; 回調不帶接收者呼叫(R-TRACE-01 P4)
            let meta = []
            let tr = traceRec()
            let onTrace = function(e) {
                meta.push([this, Object.isFrozen(e)])
                tr.on(e)
            }

            //情境A: add, 該change之pm待輪詢被lock擋下(skip)後才settle, 至紀錄檔更新(tick、skip、scan、compare、emit、settle ok、record)
            let k = tr.mark()
            let cA = mk('trace-fields-a', { files: { 'a.txt': 'abc' } })
            let evA = fsTask(cA.fd, { fdStorage: cA.st, timeInterval: 20, onTrace })
            evA.on('change', (msg) => {
                tr.wait((e) => e.type === 'skip', tr.mark()).then(() => msg.pm.resolve(), () => {})
            })
            try {
                await tr.wait((e) => e.type === 'record', k)
            }
            finally {
                evA.clear() //clear
            }

            //情境B: 監聽器同步拋錯, 該change之pm被reject(settle ok為false)
            k = tr.mark()
            let cB = mk('trace-fields-b', { files: { 'a.txt': 'abc' } })
            let evB = fsTask(cB.fd, { fdStorage: cB.st, timeInterval: 20, onTrace })
            evB.on('error', () => {})
            evB.on('change', () => {
                throw new Error('boom')
            })
            try {
                await tr.wait((e) => e.type === 'settle' && !e.ok, k)
            }
            finally {
                evB.clear()
            }

            //情境C: 計算雜湊失敗(crypto.createHash拋錯), 該輪掃描中止(fail)
            k = tr.mark()
            let cC = mk('trace-fields-c', { files: { 'a.txt': 'abc' } })
            let restoreC = breakHash()
            let evC = null
            try {
                evC = fsTask(cC.fd, { fdStorage: cC.st, timeInterval: 20, onTrace })
                await tr.wait((e) => e.type === 'fail', k)
            }
            finally {
                if (evC !== null) {
                    evC.clear()
                }
                restoreC()
            }

            //各type之欄位固定(排序後); scan依phase分列
            let keys = {}
            for (let e of tr.events) {
                keys[e.type === 'scan' ? `scan:${e.phase}` : e.type] = Object.keys(e).sort().join(',')
            }
            assert.strict.deepStrictEqual(keys, {
                'tick': 'busy,type',
                'skip': 'reason,type',
                'scan:start': 'phase,type',
                'scan:end': 'files,phase,records,type',
                'compare': 'add,del,diff,same,type',
                'emit': 'fp,kind,type',
                'settle': 'fp,kind,ok,type',
                'record': 'fp,kind,type',
                'fail': 'fun,type',
                'clear': 'type',
            })
            //欄位皆為原始值(數字、字串、布林或null)
            assert.strict.deepStrictEqual(tr.events.every((e) => Object.values(e).every((v) => v === null || ['number', 'string', 'boolean'].includes(typeof v))), true)
            //事件為凍結物件, 回調不帶接收者(this為undefined)
            assert.strict.deepStrictEqual(meta.length > 0 && meta.every(([self, frozen]) => self === undefined && frozen), true)
            //欄位值: skip之reason為lock; emit、settle、record之kind為add、fp為字串; 拋錯之監聽器使settle之ok為false
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'skip').every((e) => e.reason === 'lock'), true)
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'emit').every((e) => e.kind === 'add' && getFileName(e.fp) === 'a.txt'), true)
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'settle').map((e) => e.ok), [true, false])
        })

        it(`should hold the next dispatch while a change is unsettled: polling goes on (skip) without scanning, and the next change is dispatched after the record`, async function() {
            //JSDoc: 每輪偵測只派發一個變更檔並等待其msg.pm settle後才進行下一個(嚴格順序)
            let c = mk('trace-lock', { files: { 'a.txt': 'A', 'b.txt': 'B' } })
            let tr = traceRec()
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, onTrace: tr.on })
            let fns = []
            ev.on('change', (msg) => {
                fns.push(msg.fn)
                if (fns.length === 1) {
                    //待輪詢在pm未settle期間持續進行(被lock擋下之skip, 或缺陷版之scan)後才settle
                    tr.wait((e) => e.type === 'skip' || e.type === 'scan', tr.mark()).then(() => msg.pm.resolve(), () => {})
                }
                else {
                    msg.pm.resolve()
                }
            })
            try {
                await tr.wait((e) => e.type === 'record', 0, 2)
            }
            finally {
                ev.clear()
            }
            let types = tr.events.map((e) => e.type)
            let iEmit1 = types.indexOf('emit')
            let iSettle1 = types.indexOf('settle')
            let iRecord1 = types.indexOf('record')
            let iEmit2 = types.indexOf('emit', iEmit1 + 1)
            //第1個change之emit至settle之間僅有tick與skip(不掃描、不比對、不再派發), 且至少有一個skip, 其reason為lock
            let between = tr.events.slice(iEmit1 + 1, iSettle1)
            assert.strict.deepStrictEqual(between.every((e) => e.type === 'tick' || e.type === 'skip'), true)
            assert.strict.deepStrictEqual(between.filter((e) => e.type === 'skip').length >= 1, true)
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'skip').every((e) => e.reason === 'lock'), true)
            //第2個change於第1個change之紀錄檔更新之後才派發, 且為另一個檔案
            assert.strict.deepStrictEqual(iSettle1 < iRecord1 && iRecord1 < iEmit2, true)
            assert.strict.deepStrictEqual([...fns].sort(), ['a.txt', 'b.txt'])
            assert.strict.deepStrictEqual(types.filter((t) => t === 'emit').length, 2)
        })

        it(`should settle a change as failed when its listener throws, keep the record, and dispatch the same change again in the next round`, async function() {
            //JSDoc: 任務失敗(pm被reject)不更新紀錄故下輪會重試同一檔; change監聽器同步拋錯時先reject該次msg.pm再以error事件回報
            let c = mk('trace-fail-listener', { files: { 'a.txt': 'abc' } })
            let tr = traceRec()
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 40, onTrace: tr.on })
            let errs = []
            ev.on('error', (e) => errs.push(e.fun))
            let n = 0
            ev.on('change', (msg) => {
                n++
                if (n === 1) {
                    throw new Error('boom')
                }
                msg.pm.resolve()
            })
            try {
                await tr.wait((e) => e.type === 'record')
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(seq(tr), [
                'scan:start', 'scan:end files=1 records=0', 'compare +1 -0 ~0 =0', 'emit add', 'settle add fail',
                'scan:start', 'scan:end files=1 records=0', 'compare +1 -0 ~0 =0', 'emit add', 'settle add ok', 'record add',
                'clear',
            ])
            assert.strict.deepStrictEqual(errs, ['listener'])
            assert.strict.deepStrictEqual(Object.keys(readJson(c, 'fpHash.json')).map(getFileName), ['a.txt'])
        })

        it(`should report fail and keep scanning when a scan fails (hash computation fails)`, async function() {
            let c = mk('trace-fail-scan', { files: { 'a.txt': 'abc' } })
            let tr = traceRec()
            let restore = breakHash()
            let ev = null
            let changes = 0
            try {
                ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, onTrace: tr.on })
                ev.on('change', () => {
                    changes++
                })
                await tr.wait((e) => e.type === 'fail', 0, 2)
            }
            finally {
                if (ev !== null) {
                    ev.clear()
                }
                restore()
            }
            //每輪皆開始掃描後失敗, 不比對、不派發; 失敗後下一輪仍會掃描(定時器不中止)
            assert.strict.deepStrictEqual(seq(tr), ['scan:start', 'fail', 'scan:start', 'fail', 'clear'])
            assert.strict.deepStrictEqual(changes, 0)
            assert.strict.deepStrictEqual(fs.existsSync(join(c.st, 'fpHash.json')), false)
        })

        it(`should dispatch add, diff and del for one file in turn, each recorded before the next operation`, async function() {
            let c = mk('trace-kinds')
            let fp = join(c.fd, 'f.txt')
            let tr = traceRec()
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 40, onTrace: tr.on })
            let events = []
            ev.on('change', (msg) => {
                events.push({ type: msg.type, fn: msg.fn, hash: msg.hash })
                msg.pm.resolve()
            })
            try {
                //每個操作於上一個變更之紀錄檔更新事件之後進行(此時無掃描進行中, 也尚未有下一輪掃描)
                let k = tr.mark()
                fs.writeFileSync(fp, 'v1', 'utf8')
                await tr.wait((e) => e.type === 'record' && e.kind === 'add', k)
                k = tr.mark()
                fs.writeFileSync(fp, 'v2', 'utf8')
                await tr.wait((e) => e.type === 'record' && e.kind === 'diff', k)
                k = tr.mark()
                fs.rmSync(fp)
                await tr.wait((e) => e.type === 'record' && e.kind === 'del', k)
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(events.map((v) => [v.type, v.fn]), [['add', 'f.txt'], ['diff', 'f.txt'], ['del', 'f.txt']])
            //add與diff之hash為新內容之雜湊而不同, del之hash為刪除前最後記錄者(同diff)
            assert.strict.deepStrictEqual(events[0].hash !== events[1].hash, true)
            assert.strict.deepStrictEqual(events[2].hash, events[1].hash)
            //每個emit事件之kind與fp同其change事件之type與fp; 各次比對之件數對應該種變更
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'emit').map((e) => [e.kind, getFileName(e.fp)]), [['add', 'f.txt'], ['diff', 'f.txt'], ['del', 'f.txt']])
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'compare' && !isIdle(e)).map((e) => `+${e.add} -${e.del} ~${e.diff}`), ['+1 -0 ~0', '+0 -0 ~1', '+0 -1 ~0'])
            assert.strict.deepStrictEqual(readJson(c, 'fpHash.json'), {})
        })

        it(`should notify clear once and nothing after clear`, async function() {
            let c = mk('trace-clear')
            let tr = traceRec()
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, onTrace: tr.on })
            await tr.wait(isIdle) //至少已有一輪完整偵測(此時無掃描進行中)
            ev.clear()
            ev.clear() //重複呼叫不重複通知
            let n = tr.events.length
            assert.strict.deepStrictEqual(tr.events[n - 1].type, 'clear')
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'clear').length, 1)
            //否定斷言之觀察窗(clear後不再有事件): 短暫真實等待, 窗內事件變少只會漏抓不會誤判; 停止本身已由上列clear事件斷言
            await new Promise((resolve) => setTimeout(resolve, 150))
            assert.strict.deepStrictEqual(tr.events.length, n)
        })

        it(`should not notify the settle and record of a change that is settled after clear`, async function() {
            //JSDoc opt.onTrace: clear後不再通知; clear: 已派發而pm未settle者於clear後才成功亦不更新紀錄檔(已移除之紀錄資料夾不重建), 下次啟動再派發
            let c = mk('trace-clear-pending', { files: { 'a.txt': 'abc' } })
            let tr = traceRec()
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, onTrace: tr.on })
            let held = null
            ev.on('change', (msg) => {
                held = msg //刻意不settle
            })
            await tr.wait((e) => e.type === 'emit')
            ev.clear()
            let n = tr.events.length
            assert.strict.deepStrictEqual(tr.events[n - 1].type, 'clear')
            fs.rmSync(c.st, { recursive: true })
            held.pm.resolve()
            await new Promise((resolve) => setImmediate(resolve)) //pm.resolve之後續為microtask, 讓出一輪即已全數執行
            assert.strict.deepStrictEqual(tr.events.length, n)
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'settle' || e.type === 'record').length, 0)
            assert.strict.deepStrictEqual(fs.existsSync(c.st), false)
        })

        it(`should not start a scan while the previous scan is running: scans never overlap and a pending change is dispatched once`, async function() {
            //busy守門(見src註解): lock於await calcHash之後才取得, 掃描慢於timeInterval時多輪會同時通過lock檢查而對同一檔重複派工
            let c = mk('trace-busy')
            for (let i = 0; i < 40; i++) {
                fs.writeFileSync(join(c.fd, `f${i}.txt`), 'x'.repeat(20000), 'utf8')
            }
            let tr = traceRec()
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 2, onTrace: tr.on }) //掃描40個檔需數十次非同步讀取, 遠長於2ms
            let fns = []
            ev.on('change', (msg) => {
                fns.push(msg.fn) //刻意不settle pm
            })
            try {
                await tr.wait((e) => e.type === 'emit')
                await tr.wait((e) => e.type === 'skip' || e.type === 'emit', tr.mark(), 10) //派發後輪詢持續進行(被lock擋下之skip)10次; 缺陷版之重複派發(emit)亦計入, 免懸置
            }
            finally {
                ev.clear()
            }
            //掃描開始與結束嚴格交替(上一輪未結束不再開始新的一輪)
            let phases = tr.events.filter((e) => e.type === 'scan').map((e) => e.phase)
            assert.strict.deepStrictEqual(phases.every((p, i) => p === (i % 2 === 0 ? 'start' : 'end')), true)
            //pm未settle期間只派發1次
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'emit').length, 1)
            assert.strict.deepStrictEqual(fns.length, 1)
            //掃描進行中到期之定時器被略過(busy為true)
            assert.strict.deepStrictEqual(tr.events.some((e) => e.type === 'tick' && e.busy === true), true)
        })

    })

    describe(`fsTask 被監看之資料夾讀不到或不是資料夾(失敗輪, R-FS-LIST-01)`, function() {

        //規格: 失敗輪不比對、不寫紀錄、不發change; 以error事件通報{ fun: 'readFolder', msg }, 連續而代碼相同者只通報第一次, 成功一輪後才重新計; onTrace之fail每一失敗輪一則
        let isStart = (e) => e.type === 'scan' && e.phase === 'start'
        let isFail = (e) => e.type === 'fail'

        //start, 啟動監看並收集change([type, fn])、error([fun, 訊息, 代碼])與觀察事件; onTrace另交各事件給hook(同步, 供依輪次改變故障)
        let start = (c, { hook = null, listenError = true, ...o } = {}) => {
            let tr = traceRec()
            let changes = []
            let errs = []
            let onTrace = (e) => {
                if (hook) {
                    hook(e)
                }
                tr.on(e)
            }
            let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, ...o, onTrace })
            ev.on('change', (m) => {
                changes.push([m.type, m.fn])
                m.pm.resolve()
            })
            if (typeof listenError === 'function') {
                ev.on('error', listenError)
            }
            else if (listenError) {
                ev.on('error', (m) => {
                    assert.strict.strictEqual(m.msg instanceof Error, true)
                    errs.push([m.fun, m.msg.message, m.msg.code])
                })
            }
            return { ev, tr, changes, errs }
        }

        //ready, 建立案例資料夾並使其現有檔案皆已記入紀錄檔(其後無變更可派發)
        let ready = async (name, files, o = {}) => {
            let c = mk(name)
            for (let [rel, s] of Object.entries(files)) {
                fs.mkdirSync(dirname(join(c.fd, rel)), { recursive: true })
                fs.writeFileSync(join(c.fd, rel), s, 'utf8')
            }
            let w = start(c, o)
            try {
                await w.tr.wait(isIdle)
            }
            finally {
                w.ev.clear()
            }
            assert.strict.deepStrictEqual([w.changes.length, w.errs], [Object.keys(files).length, []]) //前提
            return c
        }

        //runPlan, 各輪之狀況依plan: 'ok'為正常、'record'為讀不到紀錄檔、'nocode'為計算雜湊拋出沒有代碼之錯誤, 其餘為取at所列路徑(相對於被監看之資料夾)之狀態或列舉時所拋之代碼
        //  於每輪開始之事件內切換, 跑完plan全部輪次後停止; hits為故障命中之次數
        let runPlan = async (c, plan, { at = '', methods = ['lstatSync'], ...o } = {}) => {
            let bad = join(c.fd, at)
            let i = -1
            let hits = 0
            let now = () => plan[Math.min(i, plan.length - 1)]
            let restoreFs = faultRealFs([...methods, 'readFileSync'], (name, p) => {
                let s = now()
                let code = null
                if (name === 'readFileSync') {
                    code = s === 'record' && p === join(c.st, 'fpHash.json') ? 'EIO' : null
                }
                else if (!['ok', 'record', 'nocode', undefined].includes(s) && p === bad) {
                    code = s
                }
                if (code === null) {
                    return null
                }
                hits++
                return nativeErr(code, p)
            })
            let createHash = crypto.createHash
            crypto.createHash = (...a) => {
                if (now() === 'nocode') {
                    hits++
                    throw new Error('hash is broken')
                }
                return createHash.apply(crypto, a)
            }
            let hook = (e) => {
                if (isStart(e)) {
                    i++
                }
            }
            let w = null
            try {
                w = start(c, { ...o, hook })
                await w.tr.wait(isStart, 0, plan.length + 1)
            }
            finally {
                if (w !== null) {
                    w.ev.clear()
                }
                crypto.createHash = createHash
                restoreFs()
            }
            return { ...w, hits, fails: w.tr.events.filter(isFail).map((e) => e.fun) }
        }
        let eperm = ['readFolder', 'operation failed (code EPERM)', 'EPERM']
        let ebusy = ['readFolder', 'operation failed (code EBUSY)', 'EBUSY']

        for (let [title, at, methods] of [
            ['its state', '', ['lstatSync']],
            ['its content', '', ['readdirSync']],
            ['a subfolder that has to be entered', 's', ['lstatSync', 'statSync']],
        ]) {
            it(`should dispatch no change and report 'readFolder' once when ${title} can not be read for 3 rounds, and dispatch no change after it is readable again`, async function() {
                let o = { levelLimit: 2 }
                let c = await ready('fail-3', { 'a.txt': 'A', 's/b.txt': 'B' }, o)
                let record = fs.readFileSync(join(c.st, 'fpHash.json'), 'utf8')
                let r = await runPlan(c, ['EPERM', 'EPERM', 'EPERM', 'ok'], { at, methods, ...o })
                assert.strict.ok(r.hits >= 3, `hits=${r.hits}`) //故障確有命中
                assert.strict.deepStrictEqual(r.changes, [])
                assert.strict.deepStrictEqual(r.errs, [eperm])
                assert.strict.deepStrictEqual(seq(r.tr), [
                    'scan:start', 'fail', 'scan:start', 'fail', 'scan:start', 'fail', //失敗輪不比對
                    'scan:start', 'scan:end files=2 records=2', 'compare +0 -0 ~0 =2',
                    'scan:start', 'clear',
                ])
                assert.strict.deepStrictEqual(r.fails, ['readFolder', 'readFolder', 'readFolder']) //每一失敗輪一則
                assert.strict.strictEqual(fs.readFileSync(join(c.st, 'fpHash.json'), 'utf8'), record)
            })
        }

        for (let [plan, errs, fails] of [
            [['EPERM', 'EPERM', 'EBUSY', 'ok', 'EBUSY'], [eperm, ebusy, ebusy], ['readFolder', 'readFolder', 'readFolder', 'readFolder']], //代碼改變者再通報, 成功一輪後同代碼者再通報
            [['EPERM', 'EBUSY', 'EPERM'], [eperm, ebusy, eperm], ['readFolder', 'readFolder', 'readFolder']], //只與前一失敗輪比對
            [['EPERM', 'record', 'EPERM'], [eperm, ['readHash', 'failed to read task record', 'EIO']], ['readFolder', 'readHash', 'readFolder']], //讀紀錄檔失敗之一輪不清除已通報之代碼
            [['EPERM', 'ok', 'EPERM'], [eperm, eperm], ['readFolder', 'readFolder']], //對照: 中間為成功之一輪者再通報
            [['nocode', 'nocode', 'EPERM', 'nocode'], [['readFolder', 'hash is broken', undefined], eperm, ['readFolder', 'hash is broken', undefined]], ['readFolder', 'readFolder', 'readFolder', 'readFolder']], //沒有代碼者彼此視為同一代碼, 第一次仍通報
        ]) {
            it(`should report a failed round again only when the code changes or after a successful round: ${plan.join(', ')}`, async function() {
                let c = await ready('fail-codes', { 'a.txt': 'A' })
                let r = await runPlan(c, plan)
                assert.strict.deepStrictEqual(r.errs, errs)
                assert.strict.deepStrictEqual(r.fails, fails)
                assert.strict.deepStrictEqual(r.changes, [])
            })
        }

        it(`should give the failure to console.error once (fixed label and safe summary) when there is no error listener`, async function() {
            let c = await ready('fail-console', { 'a.txt': 'A' })
            let logs = []
            let orig = console.error
            console.error = (...a) => logs.push(a)
            let r = null
            try {
                r = await runPlan(c, ['EPERM', 'EPERM', 'ok'], { listenError: false })
            }
            finally {
                console.error = orig
            }
            assert.strict.deepStrictEqual(logs, [['[wsemi fsTask] can not read the watched folder', { errType: 'Error', errCode: 'EPERM' }]])
            assert.strict.deepStrictEqual(r.fails, ['readFolder', 'readFolder'])
        })

        //診斷出口(R-DIAG-01規則14): 無error監聽者時之輸出經opt.funLog、opt.logDetail, 同監聽器拋錯之通報
        for (let [title, diagOf, nConsole, nLog, hasDetail] of [
            ['only to opt.funLog, with the details', (calls) => ({ funLog: (...a) => calls.push(a) }), 0, 1, true],
            ['to console.error with the details when opt.logDetail is true', () => ({ logDetail: true }), 1, 0, true],
            ['to console.error without the details when opt.logDetail is not true and opt.funLog is not a function', () => ({ logDetail: 'true', funLog: 'x' }), 1, 0, false],
        ]) {
            it(`should give the failure ${title} when there is no error listener`, async function() {
                let c = await ready('fail-diag', { 'a.txt': 'A' })
                let logs = []
                let calls = []
                let orig = console.error
                console.error = (...a) => logs.push(a)
                let r = null
                try {
                    r = await runPlan(c, ['EPERM', 'EPERM', 'ok'], { listenError: false, ...diagOf(calls) })
                }
                finally {
                    console.error = orig
                }
                assert.strict.deepStrictEqual([logs.length, calls.length], [nConsole, nLog])
                let out = [...logs, ...calls][0]
                assert.strict.deepStrictEqual(out[0], '[wsemi fsTask] can not read the watched folder')
                //細節為遮罩後之錯誤: 有細節者可見原錯誤之訊息, 沒有者只有類別與代碼
                let err = out.map((x) => x.err).find((x) => x instanceof Error)
                assert.strict.deepStrictEqual([err !== undefined, err?.code, typeof err?.message], hasDetail ? [true, 'EPERM', 'string'] : [false, undefined, 'undefined'])
                if (nLog === 1 || !hasDetail) {
                    assert.strict.deepStrictEqual(out[1], { errType: 'Error', errCode: 'EPERM' })
                }
                assert.strict.deepStrictEqual(r.fails, ['readFolder', 'readFolder'])
            })
        }

        it(`should give what an error listener throws to opt.funLog under the name of this function`, async function() {
            //spec: 監聽器拋錯之通報以'fsTask'為名, 經opt.funLog交出而不寫console
            let c = await ready('fail-listener', { 'a.txt': 'A' })
            let calls = []
            let logs = []
            let orig = console.error
            console.error = (...a) => logs.push(a)
            try {
                await runPlan(c, ['EPERM', 'ok'], {
                    listenError: () => {
                        throw Object.assign(new Error('listener boom'), { code: 'EBUSY' })
                    },
                    funLog: (...a) => calls.push(a),
                })
            }
            finally {
                console.error = orig
            }
            assert.strict.deepStrictEqual(logs, [])
            assert.strict.deepStrictEqual(calls.map((v) => v.slice(0, 2)), [['[wsemi fsTask] listener threw', { errType: 'Error', errCode: 'EBUSY' }]])
        })

        it(`should dispatch del when the watched folder is removed, also when it is removed right before it is listed, and add when it is back; no error is reported`, async function() {
            let c = await ready('fail-removed', { 'a.txt': 'A' })
            let w = start(c)
            let restore = () => {}
            try {
                //各操作於無掃描進行中時進行(紀錄檔更新之事件之後)
                await w.tr.wait(isIdle)
                let k = w.tr.mark()
                fs.rmSync(c.fd, { recursive: true })
                await w.tr.wait((e) => e.type === 'record' && e.kind === 'del', k)
                k = w.tr.mark()
                fs.mkdirSync(c.fd)
                fs.writeFileSync(join(c.fd, 'a.txt'), 'A', 'utf8')
                await w.tr.wait((e) => e.type === 'record' && e.kind === 'add', k)
                //判定其為資料夾之後、列舉之前被移除
                k = w.tr.mark()
                let n = 0
                restore = faultRealFs(['readdirSync'], (name, p) => {
                    if (p === c.fd && n === 0) {
                        n++
                        fs.rmSync(c.fd, { recursive: true })
                    }
                    return null
                })
                await w.tr.wait((e) => e.type === 'record' && e.kind === 'del', k)
                assert.strict.strictEqual(n, 1)
            }
            finally {
                w.ev.clear()
                restore()
            }
            assert.strict.deepStrictEqual(w.changes, [['del', 'a.txt'], ['add', 'a.txt'], ['del', 'a.txt']])
            assert.strict.deepStrictEqual(w.errs, [])
            assert.strict.deepStrictEqual(w.tr.events.filter(isFail), [])
        })

        it(`should dispatch no change and report ENOTDIR once while the watched folder is replaced by a file and then by a link to a folder`, async function() {
            let c = await ready('fail-replaced', { 'a.txt': 'A' })
            let fdOther = join(root, 'fail-replaced', 'other')
            fs.mkdirSync(fdOther)
            fs.writeFileSync(join(fdOther, 'x.txt'), 'X', 'utf8')
            let w = start(c)
            try {
                await w.tr.wait(isIdle)
                let k = w.tr.mark()
                fs.rmSync(c.fd, { recursive: true })
                fs.writeFileSync(c.fd, 'file', 'utf8')
                await w.tr.wait((e) => isFail(e) || e.type === 'record', k, 2)
                k = w.tr.mark()
                fs.rmSync(c.fd)
                makeLink(fdOther, c.fd)
                await w.tr.wait((e) => isFail(e) || e.type === 'record', k, 2)
                k = w.tr.mark()
                fs.unlinkSync(c.fd)
                fs.mkdirSync(c.fd)
                fs.writeFileSync(join(c.fd, 'a.txt'), 'A', 'utf8')
                await w.tr.wait(isIdle, k)
            }
            finally {
                w.ev.clear()
            }
            assert.strict.deepStrictEqual(w.changes, [])
            assert.strict.deepStrictEqual(w.errs, [['readFolder', 'invalid fd: must be an existing folder', 'ENOTDIR']])
            assert.strict.strictEqual(fs.readFileSync(join(fdOther, 'x.txt'), 'utf8'), 'X')
        })

        it(`should dispatch the pending change only after a file held by another process is released, and report EBUSY once`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //獨占開檔為Windows之行為
            }
            let c = await ready('fail-locked', { 'a.txt': 'A', 'b.txt': 'B' })
            let hold = await holdLocked(join(c.fd, 'b.txt'), join(root, 'fail-locked')) //先於開始監看: 掃描正在讀該檔時不能獨占開檔
            let w = start(c)
            try {
                await w.tr.wait(isFail)
                let k = w.tr.mark()
                fs.writeFileSync(join(c.fd, 'a.txt'), 'A2', 'utf8')
                await w.tr.wait((e) => isFail(e) || e.type === 'emit', k, 2)
                assert.strict.deepStrictEqual(w.changes, [])
                k = w.tr.mark()
                assert.strict.strictEqual(hold.release(), true)
                await w.tr.wait((e) => e.type === 'record', k)
            }
            finally {
                w.ev.clear()
                hold.release()
                await hold.exited
            }
            assert.strict.deepStrictEqual(w.changes, [['diff', 'a.txt']])
            assert.strict.deepStrictEqual(w.errs, [ebusy])
        })

        //cmps, 各輪比對之差異
        let cmps = (tr) => tr.events.filter((e) => e.type === 'compare').map((e) => `+${e.add} -${e.del} ~${e.diff}`)

        for (let [title, name, at, move, o] of [
            ['a file is away while it is hashed', 'createReadStream', 'b.txt', 'b.txt', {}],
            ['a subfolder is away while it is read', 'readdirSync', 's', 's', { levelLimit: 2 }],
            ['a subfolder is away while its first file is hashed', 'createReadStream', join('s', 'c.txt'), 's', { levelLimit: 2 }],
            ['the watched folder is away right before it is read', 'readdirSync', '', '', { levelLimit: 2 }],
            ['the watched folder is away while a subfolder is read', 'readdirSync', 's', '', { levelLimit: 2 }],
            ['the watched folder is away while its first file is hashed', 'createReadStream', 'a.txt', '', { levelLimit: 2 }],
        ]) {
            it(`should dispatch no change and report no error when ${title} and is back before the next round`, async function() {
                //R-FS-LIST-01規則9: 途中消失而略去之項目及其下者沿用前次紀錄之雜湊, 該輪不視為刪除; 被監看之資料夾本身於途中消失者全部沿用
                let c = await ready('gone-back', { 'a.txt': 'A', 'b.txt': 'B', 's/c.txt': 'C', 's/d.txt': 'D' }, { levelLimit: 2 })
                if (o.levelLimit === undefined) { //只看第1層者: 使紀錄只含第1層之檔
                    let kp = readJson(c, 'fpHash.json')
                    fs.writeFileSync(join(c.st, 'fpHash.json'), JSON.stringify(Object.fromEntries(Object.entries(kp).filter(([fp]) => dirname(fp) === c.fd))), 'utf8')
                }
                let away = join(root, 'gone-back', 'away')
                let st = 0 //0未移開, 1移開中, 2已放回
                let restore = faultRealFs([name], (k, p) => {
                    if (st === 0 && p === join(c.fd, at)) {
                        st = 1
                        fs.renameSync(join(c.fd, move), away)
                    }
                    return null
                })
                let w = null
                try {
                    w = start(c, {
                        ...o,
                        hook: (e) => {
                            if (isStart(e) && st === 1) {
                                st = 2
                                fs.renameSync(away, join(c.fd, move))
                            }
                        },
                    })
                    await w.tr.wait((e) => e.type === 'compare', 0, 3)
                }
                finally {
                    w.ev.clear()
                    restore()
                }
                assert.strict.deepStrictEqual([st, w.changes, w.errs, cmps(w.tr).slice(0, 3)], [2, [], [], ['+0 -0 ~0', '+0 -0 ~0', '+0 -0 ~0']])
                assert.strict.deepStrictEqual(w.tr.events.filter(isFail), [])
            })
        }

        //relist, 紀錄已含a.txt、b.txt、s/c.txt、s/d.txt者, 監看至wait所等之事件; 第n次讀取(readdirSync)被監看之資料夾之前呼叫at[n](c), 其回傳之錯誤由該次讀取拋出; ns為各輪比對時之累計次數
        let relist = async (at, { wait, hook = null, onRead = null }) => {
            let c = await ready('relist', { 'a.txt': 'A', 'b.txt': 'B', 's/c.txt': 'C', 's/d.txt': 'D' }, { levelLimit: 2 })
            let n = 0
            let ns = []
            let restore = faultRealFs(['readdirSync'], (k, p) => {
                if (p === c.fd) {
                    n++
                    return (at[n] && at[n](c)) || null
                }
                if (onRead) {
                    onRead(c, p, n)
                }
                return null
            })
            let w = null
            try {
                w = start(c, {
                    levelLimit: 2,
                    hook: (e) => {
                        if (e.type === 'compare') {
                            ns.push(n)
                        }
                        if (hook) {
                            hook(c, e)
                        }
                    },
                })
                await wait(w)
            }
            finally {
                w.ev.clear()
                restore()
            }
            return { ...w, ns, fails: w.tr.events.filter(isFail).length }
        }
        let away = (c) => join(root, 'relist', 'away')
        let move = (rel) => (c) => fs.renameSync(join(c.fd, rel), away(c))
        let back = (rel) => (c) => fs.renameSync(away(c), join(c.fd, rel))
        let two = (w) => w.tr.wait((e) => e.type === 'compare', 0, 2)

        for (let rel of ['b.txt', 's']) {
            it(`should dispatch no change when ${rel} is missing in the listing of a round and is there when the folder is listed again before del is dispatched`, async function() {
                //R-FS-LIST-01規則9: 將發刪除之一輪於發出前再列舉一次, 又在者沿用前次紀錄; 沒有將發刪除者每輪只列舉一次
                let r = await relist({ 1: move(rel), 2: back(rel) }, { wait: two })
                assert.strict.deepStrictEqual([r.changes, r.errs, r.fails, cmps(r.tr).slice(0, 2), r.ns.slice(0, 2)], [[], [], 0, ['+0 -0 ~0', '+0 -0 ~0'], [2, 3]])
            })
        }

        it(`should dispatch no change for a subfolder that another program renames within the watched folder and renames back, neither for its own name nor for the other one`, async function() {
            //同上: 首次列舉見到s2而不見s, 再列舉時已改回; 不在前次紀錄而再列舉時已不在者亦不列
            let r = await relist({ 1: (c) => fs.renameSync(join(c.fd, 's'), join(c.fd, 's2')), 2: (c) => fs.renameSync(join(c.fd, 's2'), join(c.fd, 's')) }, { wait: two })
            assert.strict.deepStrictEqual([r.changes, r.errs, r.fails, cmps(r.tr).slice(0, 2), r.ns.slice(0, 2)], [[], [], 0, ['+0 -0 ~0', '+0 -0 ~0'], [2, 3]])
        })

        it(`should dispatch no change for the files of a subfolder that is missing in the listing of a round and disappears while the folder is listed again`, async function() {
            //同上: 於第二次列舉途中消失者亦沿用前次紀錄, 由下一輪決定
            let st = 0
            let r = await relist({ 1: move('s'), 2: back('s') }, {
                wait: two,
                onRead: (c, p, n) => {
                    if (st === 0 && n === 2 && p === join(c.fd, 's')) {
                        st = 1
                        move('s')(c)
                    }
                },
                hook: (c, e) => {
                    if (isStart(e) && st === 1) {
                        st = 2
                        back('s')(c)
                    }
                },
            })
            assert.strict.deepStrictEqual([st, r.changes, r.errs, r.fails, cmps(r.tr).slice(0, 2)], [2, [], [], 0, ['+0 -0 ~0', '+0 -0 ~0']])
        })

        it(`should treat the round as failed when the folder can not be listed again, and dispatch del in the next round`, async function() {
            let r = await relist({ 1: (c) => fs.unlinkSync(join(c.fd, 'b.txt')), 2: (c) => nativeErr('EPERM', c.fd) }, { wait: (w) => w.tr.wait((e) => e.type === 'record') })
            assert.strict.deepStrictEqual([r.changes, r.errs, r.fails, cmps(r.tr).slice(0, 1), r.ns.slice(0, 1)], [[['del', 'b.txt']], [eperm], 1, ['+0 -1 ~0'], [4]])
        })

        it(`should dispatch del in the same round for a file that both listings do not have`, async function() {
            let r = await relist({ 1: (c) => fs.unlinkSync(join(c.fd, 'b.txt')) }, { wait: (w) => w.tr.wait((e) => e.type === 'record') })
            assert.strict.deepStrictEqual([r.changes, r.errs, r.fails, cmps(r.tr).slice(0, 1), r.ns.slice(0, 1)], [[['del', 'b.txt']], [], 0, ['+0 -1 ~0'], [2]])
        })

        it(`should dispatch del only in the next round when the watched folder is moved away in the middle of a round and stays away`, async function() {
            //同上: 途中消失之一輪不下判斷, 下一輪開始時即不存在者為空清單
            let r = await relist({ 1: move('') }, { wait: (w) => w.tr.wait((e) => e.type === 'record') })
            assert.strict.deepStrictEqual([r.changes, r.errs, r.fails, cmps(r.tr).slice(0, 2)], [[['del', 'a.txt']], [], 0, ['+0 -0 ~0', '+0 -4 ~0']])
        })

        it(`should dispatch no change in a round in which a file is missing and the watched folder is moved away while it is listed again, and del in the next round`, async function() {
            //同上: 將發刪除之一輪於再列舉途中根消失者亦全部沿用
            let r = await relist({ 1: (c) => fs.unlinkSync(join(c.fd, 'b.txt')), 2: move('') }, {
                wait: (w) => w.tr.wait((e) => e.type === 'record'),
                hook: (c, e) => {
                    if (e.type === 'compare' && fs.existsSync(away(c))) {
                        back('')(c)
                    }
                },
            })
            assert.strict.deepStrictEqual([r.changes, r.errs, r.fails, cmps(r.tr).slice(0, 2)], [[['del', 'b.txt']], [], 0, ['+0 -0 ~0', '+0 -1 ~0']])
        })

        it(`should dispatch no change in a round in which a file is missing and the watched folder can not be found any more when it is to be listed again, and del in the next round`, async function() {
            //同上: 首次列舉時仍在而再列舉之入口即不在者, 亦為途中消失
            let n = NaN //該輪已開始讀取之檔案數(監看開始後才計); 首次列舉無略去者, 其餘3檔皆已讀取後取被監看之資料夾之狀態即為再列舉之入口
            let hits = 0
            let restore = faultRealFs(['createReadStream', 'lstatSync'], (k, p) => {
                if (k === 'createReadStream') {
                    n++
                }
                else if (n === 3 && hits === 0 && p === join(root, 'relist', 'watch')) {
                    hits++
                    return nativeErr('ENOENT', p)
                }
                return null
            })
            let r = null
            try {
                r = await relist({ 1: (c) => fs.unlinkSync(join(c.fd, 'b.txt')) }, {
                    wait: (w) => w.tr.wait((e) => e.type === 'record'),
                    hook: (c, e) => {
                        if (isStart(e)) {
                            n = 0
                        }
                    },
                })
            }
            finally {
                restore()
            }
            assert.strict.deepStrictEqual([hits, r.changes, r.errs, r.fails, cmps(r.tr).slice(0, 2)], [1, [['del', 'b.txt']], [], 0, ['+0 -0 ~0', '+0 -1 ~0']])
        })

        it(`should dispatch no change when the watched folder can not be found at first and is there when it is listed again`, async function() {
            let c = await ready('relist-root', { 'a.txt': 'A', 'b.txt': 'B' })
            let n = -1 //監看開始後第一輪起計
            let restore = faultRealFs(['lstatSync'], (k, p) => (n >= 0 && p === c.fd && ++n === 1 ? nativeErr('ENOENT', p) : null))
            let w = null
            try {
                w = start(c, {
                    hook: (e) => {
                        if (isStart(e) && n < 0) {
                            n = 0
                        }
                    },
                })
                await two(w)
            }
            finally {
                w.ev.clear()
                restore()
            }
            assert.strict.deepStrictEqual([n > 1, w.changes, w.errs, cmps(w.tr).slice(0, 2)], [true, [], [], ['+0 -0 ~0', '+0 -0 ~0']])
        })

        it(`should dispatch del in the next round for a file that is deleted while it is hashed, and nothing for one that is not in the record`, async function() {
            //R-FS-LIST-01規則9: 下一輪列舉已無者才發刪除; 不在前次紀錄者不列
            let c = await ready('gone-deleted', { 'a.txt': 'A', 'b.txt': 'B' })
            fs.writeFileSync(join(c.fd, 'c.txt'), 'C', 'utf8') //未曾記錄
            let n = 0
            let restore = faultRealFs(['createReadStream'], (k, p) => {
                if ([join(c.fd, 'b.txt'), join(c.fd, 'c.txt')].includes(p)) {
                    n++
                    fs.unlinkSync(p)
                }
                return null
            })
            let w = null
            try {
                w = start(c)
                await w.tr.wait((e) => e.type === 'record')
            }
            finally {
                w.ev.clear()
                restore()
            }
            assert.strict.deepStrictEqual([n, w.changes, w.errs, cmps(w.tr).slice(0, 2)], [2, [['del', 'b.txt']], [], ['+0 -0 ~0', '+0 -1 ~0']])
        })

        it(`should keep dispatching the changes of other files while temporary files appear and disappear in every round`, async function() {
            //R-FS-LIST-01規則9: 只對略去之項目不下判斷, 其他檔照常比對
            let c = await ready('gone-temp', { 'a.txt': 'A', 'z.txt': 'Z' })
            let n = 0
            let rounds = 0
            let restore = faultRealFs(['readdirSync', 'createReadStream'], (k, p) => {
                if (k === 'readdirSync' && p === c.fd) { //列舉之前出現
                    rounds++
                    fs.writeFileSync(join(c.fd, `m${rounds}.tmp`), 'T', 'utf8')
                }
                if (k === 'createReadStream' && p.endsWith('.tmp')) { //計算雜湊之前消失
                    n++
                    fs.unlinkSync(p)
                }
                return null
            })
            let w = null
            try {
                w = start(c)
                await w.tr.wait(isIdle)
                let k = w.tr.mark()
                fs.writeFileSync(join(c.fd, 'a.txt'), 'A2', 'utf8')
                await w.tr.wait((e) => e.type === 'record' && e.kind === 'diff', k)
                k = w.tr.mark()
                fs.unlinkSync(join(c.fd, 'z.txt'))
                await w.tr.wait((e) => e.type === 'record' && e.kind === 'del', k)
            }
            finally {
                w.ev.clear()
                restore()
            }
            assert.strict.deepStrictEqual([w.changes, w.errs], [[['diff', 'a.txt'], ['del', 'z.txt']], []])
            assert.strict.ok(n >= 3 && rounds - n <= 1, `${n}/${rounds}`) //每輪皆有
        })

        it(`should dispatch the changes of the other files when the folder has a file whose name can not be restored from a string; that file is not reported`, async function() {
            //R-FS-LIST-01規則11之已知限制: 該檔取不到狀態, 不派發change亦不通報; 其他檔不受影響
            let c = mk('bad-name', { files: { 'a.txt': 'A' } })
            let fpBad = Buffer.concat([Buffer.from(join(c.fd, 'n')), Buffer.from(process.platform === 'win32' ? [0xed, 0xa0, 0x80] : [0xff])])
            try {
                fs.writeFileSync(fpBad, 'bad')
            }
            catch (err) {
                this.skip() //檔案系統不接受此種名稱
            }
            let w = start(c)
            try {
                await w.tr.wait(isIdle)
                let k = w.tr.mark()
                fs.writeFileSync(join(c.fd, 'a.txt'), 'A2', 'utf8')
                await w.tr.wait((e) => e.type === 'record' && e.kind === 'diff', k)
                k = w.tr.mark()
                fs.unlinkSync(join(c.fd, 'a.txt')) //將發刪除之一輪另再列舉一次
                await w.tr.wait((e) => e.type === 'record' && e.kind === 'del', k)
            }
            finally {
                w.ev.clear()
                fs.unlinkSync(fpBad)
            }
            assert.strict.deepStrictEqual([w.changes, w.errs], [[['add', 'a.txt'], ['diff', 'a.txt'], ['del', 'a.txt']], []])
        })

        it(`should neither dispatch, report nor create the record folder after clear is called while a round is running`, async function() {
            //JSDoc clear: 進行中之一輪不再派發變更、通報錯誤與更新紀錄檔
            for (let [what, act, code] of [
                ['the watched folder and the record folder are removed', (c) => [c.fd, c.st].forEach((p) => fs.rmSync(p, { recursive: true })), null],
                ['the file is deleted', (c) => fs.unlinkSync(join(c.fd, 'b.txt')), null],
                ['the file can not be read', () => {}, 'EPERM'],
                ['another file has changed', (c) => fs.writeFileSync(join(c.fd, 'z.txt'), 'Z2', 'utf8'), null],
            ]) {
                let c = await ready('clear-running', { 'b.txt': 'B', 'z.txt': 'Z' })
                let n = 0
                let w = null
                let restore = faultRealFs(['createReadStream'], (k, p) => {
                    if (n > 0 || p !== join(c.fd, 'b.txt')) {
                        return null
                    }
                    n++
                    w.ev.clear()
                    act(c)
                    return code === null ? null : nativeErr(code, p)
                })
                let stKept = null
                try {
                    w = start(c)
                    await waitUntil(() => n === 1)
                    await sleep(80) //否定斷言之觀察窗: 該輪其餘之計算
                    stKept = fs.existsSync(c.st)
                }
                finally {
                    w.ev.clear()
                    restore()
                }
                assert.strict.deepStrictEqual([n, w.changes, w.errs, stKept], [1, [], [], !what.includes('removed')], what)
            }
        })

        it(`should dispatch neither change nor error when clear is called within the onTrace callback`, async function() {
            //JSDoc clear: 觀察回調為同步呼叫, 於其內clear者自該次起即停止
            for (let at of ['emit', 'fail', 'compare']) {
                let c = await ready('clear-trace', { 'a.txt': 'A' })
                fs.writeFileSync(join(c.fd, 'b.txt'), 'B', 'utf8')
                let restore = faultRealFs(['readdirSync'], (k, p) => (at === 'fail' && p === c.fd ? nativeErr('EPERM', p) : null))
                let w = null
                try {
                    w = start(c, {
                        hook: (e) => {
                            if (e.type === at) {
                                w.ev.clear()
                            }
                        },
                    })
                    await w.tr.wait((e) => e.type === at)
                    await sleep(60) //否定斷言之觀察窗
                }
                finally {
                    w.ev.clear()
                    restore()
                }
                assert.strict.deepStrictEqual([w.changes, w.errs], [[], []], at)
            }
        })

    })

})

describe(`fsTask`, function() {

    //test, 步進式(R-TRACE-01): 做一個檔案操作 → 等被測函數以觀察事件回報該操作已處理完(紀錄檔已更新) → 才做下一個操作
    //  原於3/6/9/12s排定操作、15s結算, 偵測為500ms輪詢加2000ms模擬計算: 負載下偵測延遲使'del def.txt'晚於15s而少一筆, 或掃描中途讀到abc=mnop而def尚未出現使diff先於add def
    //  操作皆於「無掃描進行中」之時點做(上一個變更之紀錄檔更新事件之後: lock尚未釋放, 下一輪定時器尚未到期), 故一次掃描必看到完整的操作結果
    let trLast = null //最近一次test之觀察事件, 供it斷言
    let test = async () => {
        return new Promise((resolve, reject) => {
            let ms = []

            let fpc = './_tkfs'
            fsDeleteFolder(fpc) //預先清除fsTask持久化數據資料夾

            let fpt = './_test_fsTask'
            fsDeleteFolder(fpt) //預先清除任務資料夾

            let fpr = './_test_fsTask_result'
            fsCreateFolder(fpr) //創建結果資料夾

            let tr = traceRec() //等事件之防懸置上限為預設20秒, 遠大於各步正常耗時
            trLast = tr
            let ev = fsTask(fpt, { timeInterval: 500, onTrace: tr.on })
            ev.on('change', (msg) => {
                // console.log(msg.type, msg.fn)

                //content
                let c = ''
                try {
                    c = fs.readFileSync(msg.fp, 'utf8')
                }
                catch (err) {}

                if (msg.fn === 'abc.txt') {
                    //僅針對abc.txt任務

                    if (msg.type === 'add' || msg.type === 'diff') {
                        //針對新增或變更任務

                        // console.log(`task[${msg.fn}]`, `content[${c}]`, 'calculating')
                        ms.push({ type: msg.type, fp: msg.fn, content: c, mode: 'calculating' })

                        //模擬計算延遲: 原為2000ms計時器, 其用意是計算比輪詢(500ms)慢, 即計算期間輪詢持續進行但不得再派發(嚴格順序), 時長本身非規格; 改為等觀察到輪詢在計算期間被lock擋下(skip事件)才算完成
                        tr.wait((e) => e.type === 'skip', tr.mark()).then(() => {

                            //模擬計算完儲存結果
                            fs.writeFileSync(`${fpr}/res1.json`, 'res1', 'utf8')
                            fs.writeFileSync(`${fpr}/res2.json`, 'res2', 'utf8')

                            //使用setResult紀錄完成分析後之關聯結果檔
                            ev.setResult(msg.fp, msg.hash, [
                                {
                                    type: 'file',
                                    path: `${fpr}/res1.json`,
                                },
                                {
                                    type: 'file',
                                    path: `${fpr}/res2.json`,
                                },
                            ])

                            // console.log(`task[${msg.fn}]`, `content[${c}]`, 'save-result')
                            ms.push({ type: msg.type, fp: msg.fn, content: c, mode: 'save-result' })

                            msg.pm.resolve()
                        }, () => {}) //逾防懸置上限(整案已因等待事件逾時而失敗)則不再處理

                    }
                    else { //msg.type === 'del'
                        //針對任務刪除

                        // console.log(`task[${msg.fn}]`, 'remove-task')
                        ms.push({ type: msg.type, fp: msg.fn, mode: 'remove-task' })

                        //刪除任務時, 自動刪除關聯結果檔
                        let rrs = ev.getAndEliminateResult(msg.fp, msg.hash)
                        // console.log('rrs', rrs)
                        for (let k = 0; k < rrs.length; k++) {
                            fsDeleteFile(rrs[k].path)
                        }

                        // console.log(`task[${msg.fn}]`, 'remove-result')
                        ms.push({ type: msg.type, fp: msg.fn, mode: 'remove-result' })

                        msg.pm.resolve()
                    }

                }
                else {
                    //針對其他任務

                    // console.log(`task[${msg.fn}]`, `content[${c}]`, 'skip')
                    ms.push({ type: msg.type, fp: msg.fn, content: c, mode: 'skip' })
                    msg.pm.resolve()
                }

            })

            let isRecord = (kind, fn) => (e) => e.type === 'record' && e.kind === kind && getFileName(e.fp) === fn

            let steps = async () => {

                //第0步: 建立任務資料夾(原於1ms後建立), 先有一輪偵測(任務資料夾為空)
                fsCreateFolder(fpt)
                await tr.wait((e) => e.type === 'compare' && e.add + e.del + e.diff === 0)

                //第1步: 新增abc.txt, 等其add處理完(含模擬計算與紀錄檔更新)
                let k = tr.mark()
                fs.writeFileSync(`${fpt}/abc.txt`, 'abc', 'utf8')
                await tr.wait(isRecord('add', 'abc.txt'), k)

                //第2步: abc.txt改為mnop並新增def.txt(同步連寫), 等add def.txt與diff abc.txt處理完
                k = tr.mark()
                fs.writeFileSync(`${fpt}/abc.txt`, 'mnop', 'utf8')
                fs.writeFileSync(`${fpt}/def.txt`, 'def', 'utf8')
                await tr.wait(isRecord('add', 'def.txt'), k)
                await tr.wait(isRecord('diff', 'abc.txt'), k)

                //第3步: 刪除abc.txt, 等del abc.txt處理完
                k = tr.mark()
                fsDeleteFile(`${fpt}/abc.txt`)
                await tr.wait(isRecord('del', 'abc.txt'), k)

                //第4步: 最終階段清除任務資料夾(def.txt隨之消失), 等del def.txt處理完
                k = tr.mark()
                fsDeleteFolder(fpt)
                await tr.wait(isRecord('del', 'def.txt'), k)

            }

            steps()
                .then(() => {
                    ev.clear() //結束後中止ev
                    fsDeleteFolder(fpc) //結束後清除fsTask持久化數據資料夾
                    fsDeleteFolder(fpr) //結束後清除結果資料夾
                    fsDeleteFolder(fpt)
                    // console.log('ms', ms)
                    resolve(ms)
                })
                .catch((err) => {
                    ev.clear()
                    fsDeleteFolder(fpc)
                    fsDeleteFolder(fpr)
                    fsDeleteFolder(fpt)
                    reject(err)
                })

        })
    }
    // await test()
    //     .catch((err) => {
    //         console.log(err)
    //     })
    // add abc.txt
    // task[abc.txt] content[abc] calculating
    // task[abc.txt] content[abc] save-result
    // add def.txt
    // task[def.txt] content[def] skip
    // diff abc.txt
    // task[abc.txt] content[mnop] calculating
    // task[abc.txt] content[mnop] save-result
    // del abc.txt
    // task[abc.txt] remove-task
    // task[abc.txt] remove-result
    // del def.txt
    // task[def.txt] content[] skip
    let ms = [
        { type: 'add', fp: 'abc.txt', content: 'abc', mode: 'calculating' },
        { type: 'add', fp: 'abc.txt', content: 'abc', mode: 'save-result' },
        { type: 'add', fp: 'def.txt', content: 'def', mode: 'skip' },
        { type: 'diff', fp: 'abc.txt', content: 'mnop', mode: 'calculating' },
        { type: 'diff', fp: 'abc.txt', content: 'mnop', mode: 'save-result' },
        { type: 'del', fp: 'abc.txt', mode: 'remove-task' },
        { type: 'del', fp: 'abc.txt', mode: 'remove-result' },
        { type: 'del', fp: 'def.txt', content: '', mode: 'skip' }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)

        //觀察事件: 變更依序派發(add abc、add def、diff abc、del abc、del def; 同次比對add先於diff)
        let evs = trLast.events
        assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'emit').map((e) => `${e.kind} ${getFileName(e.fp)}`), ['add abc.txt', 'add def.txt', 'diff abc.txt', 'del abc.txt', 'del def.txt'])
        //每個變更皆於派發後settle成功並更新紀錄檔, 嚴格順序: 其emit至settle之間僅有tick與skip(輪詢持續進行但不掃描、不再派發)
        let types = evs.map((e) => e.type)
        let idxs = types.map((t, i) => (t === 'emit' ? i : -1)).filter((i) => i >= 0)
        assert.strict.deepStrictEqual(idxs.length, 5)
        for (let i of idxs) {
            let j = types.indexOf('settle', i)
            assert.strict.deepStrictEqual(evs[j].ok, true)
            assert.strict.deepStrictEqual(types[j + 1], 'record')
            assert.strict.deepStrictEqual(evs.slice(i + 1, j).every((e) => e.type === 'tick' || e.type === 'skip'), true)
        }
        //模擬計算(add abc、diff abc)期間輪詢持續進行: 其emit至settle之間必有skip(被lock擋下)
        for (let i of [idxs[0], idxs[2]]) {
            let j = types.indexOf('settle', i)
            assert.strict.deepStrictEqual(evs.slice(i + 1, j).some((e) => e.type === 'skip'), true)
        }
    })

})
