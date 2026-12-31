import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { Writable, Readable } from 'stream'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsMergeFiles from '../src/fsMergeFiles.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'
import { thrower, revoked } from './tools/codecThrown.mjs'
import { settleShown } from './tools/caseKit.mjs'
import { runFsFail, ev, ev0, itOptUnreadable } from './tools/fsFailRun.mjs'
import { recFs, PROTECTED, NOT_PROTECTED, NOT_PROTECTED_WRITE } from './tools/fsDelSafeKit.mjs'
import { mkRoot, rmRoot, put, tree, holdLocked } from './tools/fsSafeKit.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'


describe(`fsMergeFiles`, function() {

    let test = async () => {
        let ms = []

        let fdt = './_test_fsMergeFiles'
        fsCreateFolder(fdt) //創建任務資料夾

        fs.writeFileSync(`${fdt}/t1.txt`, 'abc', 'utf8')
        fs.writeFileSync(`${fdt}/t2.txt`, 'def', 'utf8')
        fs.writeFileSync(`${fdt}/t3.txt`, '中文', 'utf8')
        fs.writeFileSync(`${fdt}/t4.txt`, '測 試', 'utf8')
        fs.writeFileSync(`${fdt}/t5.txt`, '&*#$%', 'utf8')

        let fnOut = '合併檔案.txt'
        let fpsIn = [
            `${fdt}/t1.txt`,
            `${fdt}/t2.txt`,
            `${fdt}/t3.txt`,
            `${fdt}/t4.txt`,
            `${fdt}/t5.txt`,
        ]
        let fpOut = `${fdt}/m.txt`
        await fsMergeFiles(fpsIn, fpOut, { fnOut })
            .then((res) => {
                // console.log('res', res)
                ms.push(res)
            })
            .catch(() => {
                // console.log('err', err)
            })

        let c = fs.readFileSync(fpOut, 'utf8')
        // console.log('c', c)
        ms.push({ content: c })

        fsDeleteFolder(fdt) //最終階段清除任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // await test()
    //     .catch((err) => {
    //         console.log(err)
    //     })
    let ms = [
        { filename: '合併檔案.txt', path: './_test_fsMergeFiles/m.txt' },
        { content: 'abcdef中文測 試&*#$%' }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsMergeFiles error paths`, function() {

    //失敗路徑涉及stream事件與樹殺等待, 放寬逾時
    this.timeout(15000)

    let fdt = './_test_fsMergeFiles_err'

    //計數: 任何失敗路徑皆不得產生uncaughtException或unhandledRejection(寫入流之error若無監聽者即為uncaughtException, 於worker內即崩潰)
    let nUncaught = 0
    let nUnhandled = 0
    let onUncaught = () => {
        nUncaught += 1
    }
    let onUnhandled = () => {
        nUnhandled += 1
    }

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
        process.on('uncaughtException', onUncaught)
        process.on('unhandledRejection', onUnhandled)
    })

    after(function() {
        process.off('uncaughtException', onUncaught)
        process.off('unhandledRejection', onUnhandled)
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    //settle: 5秒內須settle, 否則視為懸置(hang)
    let settle = (pm) => Promise.race([
        pm
            .then((v) => ({ state: 'resolve', v }))
            .catch((e) => ({ state: 'reject', e })),
        new Promise((resolve) => setTimeout(() => resolve({ state: 'hang' }), 5000)),
    ])

    let delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

    //streamClosed: 等串流關閉('close'事件, 已關閉者即成立); fd之關閉為threadpool非同步, 不以固定時間猜; 永遠不會close者(被測函數未destroy而fd殘留)於ms毫秒(真實計時器, 防懸置上限)後reject
    let streamClosed = (s, ms = 8000) => new Promise((resolve, reject) => {
        if (s.closed === true) {
            resolve()
            return
        }
        let t = setTimeout(() => reject(new Error(`stream not closed within ${ms}ms (fd=${s.fd}, destroyed=${s.destroyed})`)), ms)
        s.once('close', () => {
            clearTimeout(t)
            resolve()
        })
    })

    //mkProxy: 以fs代理攔截createWriteStream取得寫入流實例, 供斷言失敗後是否destroy(fd是否釋放)
    //failOnWriteIndex為第N次_write時模擬ENOSPC, 且以setImmediate非同步回呼仿真實fs(此時序會讓「read end即刪切片」之舊作法誤刪資料未寫成功之切片)
    //highWaterMark可縮小寫入流緩衝以逼出背壓(drain)路徑
    let mkProxy = (failOnWriteIndex = null, highWaterMark = undefined) => {
        let st = { ws: null, nWrite: 0 }
        let fsProxy = { ...fs }
        fsProxy.createWriteStream = (p) => {
            let ws = (highWaterMark === undefined) ? fs.createWriteStream(p) : fs.createWriteStream(p, { highWaterMark })
            st.ws = ws
            let _write = ws._write.bind(ws)
            ws._write = (chunk, enc, cb) => {
                st.nWrite += 1
                if (failOnWriteIndex !== null && st.nWrite === failOnWriteIndex) {
                    return setImmediate(() => {
                        let e = new Error('ENOSPC: no space left on device, write')
                        e.code = 'ENOSPC'
                        cb(e)
                    })
                }
                return _write(chunk, enc, cb)
            }
            return ws
        }
        return { fsProxy, st }
    }

    it(`should reject (not hang) without uncaughtException when output path is a directory, and keep the slice`, async function() {
        fs.writeFileSync(`${fdt}/b_0`, 'AAA')
        fs.mkdirSync(`${fdt}/b.out`)
        let before = nUncaught
        let r = await settle(fsMergeFiles([`${fdt}/b_0`], `${fdt}/b.out`))
        await delay(200)
        // console.log('dir r', r)
        assert.strict.deepStrictEqual(r.state, 'reject')
        assert.strict.deepStrictEqual(errShape(r.e), sysShape('EISDIR')) //系統錯誤為帶code之Error(R-FS-STATEERR-01), 訊息為固定詞彙加錯誤碼(R-FS-ERRMSG-01), 不帶路徑與系統訊息
        assert.strict.deepStrictEqual(nUncaught - before, 0)
        assert.strict.deepStrictEqual(fs.existsSync(`${fdt}/b_0`), true) //失敗時不得誤刪切片
    })

    it(`should reject when a slice is missing without opening the output, keeping every slice (R-FS-MERGE-CHK-01)`, async function() {
        let { fsProxy, st } = mkProxy()
        fs.writeFileSync(`${fdt}/m_0`, 'AAA')
        let r = await settle(fsMergeFilesCore([`${fdt}/m_0`, `${fdt}/m_1`], `${fdt}/m.out`, { fs: fsProxy }))
        assert.strict.deepStrictEqual([r.state, errShape(r.e)], ['reject', stateShape('invalid fpsIn[1]: must be an existing file', 'ENOENT')]) //缺少之切片為第2片(索引1), 訊息只帶索引不帶路徑(V19、V20), 帶code(R-FS-STATEERR-01)
        assert.strict.deepStrictEqual({ ws: st.ws, out: fs.existsSync(`${fdt}/m.out`), slice: fs.readFileSync(`${fdt}/m_0`, 'utf8') }, { ws: null, out: false, slice: 'AAA' })
    })

    it(`should reject when a slice is deleted by others after the check and destroy the write stream (release fd)`, async function() {
        let { fsProxy, st } = mkProxy()
        fs.writeFileSync(`${fdt}/c_0`, 'AAA')
        fs.writeFileSync(`${fdt}/c_1`, 'BBB')
        //事前核對之後、併入前切片才消失: 於開啟輸出時刪除第2片
        let open = fsProxy.createWriteStream
        fsProxy.createWriteStream = (p) => {
            fs.unlinkSync(`${fdt}/c_1`)
            return open(p)
        }
        let r = await settle(fsMergeFilesCore([`${fdt}/c_0`, `${fdt}/c_1`], `${fdt}/c.out`, { fs: fsProxy }))
        // console.log('missing r', r, st.ws.destroyed, st.ws.fd)
        assert.strict.deepStrictEqual(r.state, 'reject')
        assert.strict.deepStrictEqual(errShape(r.e), stateShape('invalid fpsIn[1]: must be an existing file', 'ENOENT')) //逐片讀取前再判
        assert.strict.deepStrictEqual(fs.existsSync(`${fdt}/c_0`), false) //已併入者已刪除(JSDoc載明)
        //throw路徑之寫入流已成功開檔, 若未destroy則fd殘留: 等寫入流close(open完成後隨destroy關閉fd; 已關閉者即成立), 取代原固定delay(300)等open完成; 未destroy者永不close, 防懸置上限後reject
        await streamClosed(st.ws)
        assert.strict.deepStrictEqual(st.ws.destroyed, true)
        assert.strict.deepStrictEqual(st.ws.fd, null)
    })

    it(`should reject (not hang) when output file is read-only`, async function() {
        //root不受檔案權限位元限制, 此案於root下無法成立
        if (typeof process.getuid === 'function' && process.getuid() === 0) {
            this.skip()
        }
        fs.writeFileSync(`${fdt}/d_0`, 'AAA')
        fs.writeFileSync(`${fdt}/d.out`, 'OLD')
        fs.chmodSync(`${fdt}/d.out`, 0o444)
        let before = nUncaught
        let r = await settle(fsMergeFiles([`${fdt}/d_0`], `${fdt}/d.out`))
        await delay(200)
        fs.chmodSync(`${fdt}/d.out`, 0o666)
        // console.log('readonly r', r)
        assert.strict.deepStrictEqual(r.state, 'reject')
        assert.strict.deepStrictEqual([['EPERM', 'EACCES'].includes(r.e.code), errShape(r.e)], [true, sysShape(r.e.code)]) //系統錯誤為帶code之Error, 訊息為固定詞彙加錯誤碼(R-FS-ERRMSG-01), 不帶路徑與系統訊息
        assert.strict.deepStrictEqual(nUncaught - before, 0)
        assert.strict.deepStrictEqual(fs.readFileSync(`${fdt}/d.out`, 'utf8'), 'OLD')
        assert.strict.deepStrictEqual(fs.existsSync(`${fdt}/d_0`), true)
    })

    it(`should reject (not hang) when write fails mid-stream (ENOSPC on 2nd slice), destroy write stream, keep unmerged slices`, async function() {
        let { fsProxy, st } = mkProxy(2)
        fs.writeFileSync(`${fdt}/e_0`, 'AAA')
        fs.writeFileSync(`${fdt}/e_1`, 'BBB')
        fs.writeFileSync(`${fdt}/e_2`, 'CCC')
        let before = nUncaught
        let r = await settle(fsMergeFilesCore([`${fdt}/e_0`, `${fdt}/e_1`, `${fdt}/e_2`], `${fdt}/e.out`, { fs: fsProxy }))
        await delay(300)
        // console.log('enospc r', r, st.ws.destroyed)
        assert.strict.deepStrictEqual(r.state, 'reject')
        assert.strict.deepStrictEqual(errShape(r.e), sysShape('ENOSPC')) //注入之Error帶原生code(ENOSPC), 訊息為固定詞彙加錯誤碼(R-FS-ERRMSG-01), 不再帶系統訊息'ENOSPC: no space left on device, write'
        assert.strict.deepStrictEqual(nUncaught - before, 0)
        assert.strict.deepStrictEqual(st.ws.destroyed, true)
        //已合併之切片刪除, 出錯與其後之切片保留
        assert.strict.deepStrictEqual(fs.existsSync(`${fdt}/e_0`), false)
        assert.strict.deepStrictEqual(fs.existsSync(`${fdt}/e_1`), true)
        assert.strict.deepStrictEqual(fs.existsSync(`${fdt}/e_2`), true)
    })

    it(`should merge large slices correctly under backpressure (small highWaterMark forces drain waits)`, async function() {
        let { fsProxy, st } = mkProxy(null, 1024)
        let a = 'A'.repeat(300 * 1024)
        let b = '中'.repeat(100 * 1024)
        let c = 'C'.repeat(300 * 1024)
        fs.writeFileSync(`${fdt}/g_0`, a)
        fs.writeFileSync(`${fdt}/g_1`, b)
        fs.writeFileSync(`${fdt}/g_2`, c)
        let r = await settle(fsMergeFilesCore([`${fdt}/g_0`, `${fdt}/g_1`, `${fdt}/g_2`], `${fdt}/g.out`, { fs: fsProxy }))
        await delay(200)
        assert.strict.deepStrictEqual(r.state, 'resolve')
        assert.strict.deepStrictEqual(st.nWrite > 3, true) //確有多次_write(多chunk), 背壓路徑被走到
        assert.strict.deepStrictEqual(fs.readFileSync(`${fdt}/g.out`, 'utf8'), a + b + c)
        assert.strict.deepStrictEqual([0, 1, 2].map((i) => fs.existsSync(`${fdt}/g_${i}`)), [false, false, false])
        assert.strict.deepStrictEqual(st.ws.destroyed, true)
    })

    it(`should reject (not hang) when write fails while waiting for drain under backpressure, keeping the failing slice`, async function() {
        //highWaterMark 1024 + 64KB chunk → 每次write皆回傳false而等drain; 第7次_write(落在第2片)失敗, 驗證drain競速不懸置
        let { fsProxy, st } = mkProxy(7, 1024)
        let a = 'A'.repeat(300 * 1024)
        let b = 'B'.repeat(300 * 1024)
        let c = 'C'.repeat(300 * 1024)
        fs.writeFileSync(`${fdt}/h_0`, a)
        fs.writeFileSync(`${fdt}/h_1`, b)
        fs.writeFileSync(`${fdt}/h_2`, c)
        let before = nUncaught
        let r = await settle(fsMergeFilesCore([`${fdt}/h_0`, `${fdt}/h_1`, `${fdt}/h_2`], `${fdt}/h.out`, { fs: fsProxy }))
        await delay(300)
        // console.log('drain-fail r', r, st.nWrite)
        assert.strict.deepStrictEqual(r.state, 'reject')
        assert.strict.deepStrictEqual(errShape(r.e), sysShape('ENOSPC')) //注入之Error帶原生code(ENOSPC), 訊息為固定詞彙加錯誤碼(R-FS-ERRMSG-01), 不再帶系統訊息'ENOSPC: no space left on device, write'
        assert.strict.deepStrictEqual(nUncaught - before, 0)
        assert.strict.deepStrictEqual(st.ws.destroyed, true)
        assert.strict.deepStrictEqual([0, 1, 2].map((i) => fs.existsSync(`${fdt}/h_${i}`)), [false, true, true])
    })

    it(`should still resolve on a normal merge through the same code path (regression)`, async function() {
        let { fsProxy, st } = mkProxy()
        fs.writeFileSync(`${fdt}/f_0`, 'AAA')
        fs.writeFileSync(`${fdt}/f_1`, 'BBB')
        let r = await settle(fsMergeFilesCore([`${fdt}/f_0`, `${fdt}/f_1`], `${fdt}/f.out`, { fs: fsProxy, fnOut: 'f.out' }))
        await delay(200)
        assert.strict.deepStrictEqual(r.state, 'resolve')
        assert.strict.deepStrictEqual(r.v, { filename: 'f.out', path: `${fdt}/f.out` })
        assert.strict.deepStrictEqual(fs.readFileSync(`${fdt}/f.out`, 'utf8'), 'AAABBB')
        assert.strict.deepStrictEqual(fs.existsSync(`${fdt}/f_0`), false)
        assert.strict.deepStrictEqual(fs.existsSync(`${fdt}/f_1`), false)
        assert.strict.deepStrictEqual(st.ws.destroyed, true) //正常結束亦關閉
    })

    it(`should not produce any uncaughtException or unhandledRejection across all error paths`, async function() {
        await delay(300)
        assert.strict.deepStrictEqual([nUncaught, nUnhandled], [0, 0])
    })

})


describe(`fsMergeFilesCore 非Error拋出值(R-CODEC-ERR-01之2)`, function() {

    //settle逾時判定, 放寬逾時
    this.timeout(15000)

    //reject值規則(R-FS-STATEERR-01): 沒有錯誤碼之Error原樣交出(settleShown描述為'<object> Error: boom'); 非Error之值為說明字串(_errToStr: 先String(err), 拋錯則讀字串message, 再無則'unknown error'), 帶message之一般物件同此, 得'[object Object]'
    //修正前catch內以get(err, 'message', String(err))求值, 預設值引數先求String(err): 無原型物件、已撤銷之Proxy使其拋TypeError, async函數改以該TypeError reject, 且跳過其後寫入流之destroy
    //same為true者修正前後結果相同(守門: 防止不防null、undefined之直接讀message); sameL為寫入流error監聽之注入點(注入點3)之同義旗標
    let mergeCases = [
        { name: 'an Error', mk: () => new Error('boom'), msg: '<object> Error: boom', same: false, sameL: false },
        { name: 'a plain object with a string message', mk: () => ({ message: 'plain-msg' }), msg: '[object Object]', same: false, sameL: false },
        { name: 'null', mk: () => null, msg: 'null', same: true, sameL: false },
        { name: 'undefined', mk: () => undefined, msg: 'undefined', same: true, sameL: false },
        { name: 'an object without prototype', mk: () => Object.create(null), msg: 'unknown error', same: false, sameL: false },
        { name: 'a revoked Proxy', mk: () => revoked(), msg: 'unknown error', same: false, sameL: false },
        { name: 'an object without prototype but with a string message', mk: () => Object.assign(Object.create(null), { message: 'np-msg' }), msg: 'np-msg', same: false, sameL: false },
        //外審 opus F15: message非字串之一般物件, 原以message原值(數字42、null)reject; 非Error之值一律為說明字串(一般物件得'[object Object]', R-CODEC-ERR-01 已知限制)
        { name: 'a plain object whose message is a number', mk: () => ({ message: 42 }), msg: '[object Object]', same: false, sameL: false },
        { name: 'a plain object whose message is null', mk: () => ({ message: null }), msg: '[object Object]', same: false, sameL: false },
    ]

    //fs替身(不觸及實體檔案): 輸出資料夾視為已存在(statSync、lstatSync), 寫入流(createWriteStream)與切片檢查(lstatSync)由各案注入
    let fpIn = 'fake/in.bin'
    let fpOut = 'fake/out.bin'
    let statFolder = { isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false }
    let statFileP = { isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false }
    let mkFs = ({ createWriteStream, lstatSync = () => statFolder }) => ({
        statSync: () => ({}),
        lstatSync,
        openSync: () => 3, //切片皆可開啟(核對能否讀取, R-FS-MERGE-CHK-01)
        closeSync: () => {},
        createWriteStream,
        createReadStream: () => {
            throw new Error('unused: 本案之注入點先於切片讀取') //第492項第2批: 合併須於開啟輸出檔前齊備createReadStream與unlinkSync(R-FS-DEPS-01), 替身補齊但本組案例未走到
        },
        unlinkSync: () => {},
    })

    //settleShown(test/tools/caseKit.mjs): 5秒內須settle, 結果值經showValue(非字串帶型別前綴, 已撤銷之Proxy等不進入assert之實際值)

    //注入點1: fs.createWriteStream拋出(寫入流尚未建立)
    for (let c of mergeCases) {
        it(`${c.same ? '(守門) ' : ''}should reject with '${c.msg}' when fs.createWriteStream throws ${c.name} [R-CODEC-ERR-01之2]`, async function() {
            let fsFake = mkFs({ createWriteStream: thrower(c.mk()), lstatSync: (p) => (p === fpIn ? statFileP : statFolder) }) //切片須為既存檔案才走到開啟輸出(R-FS-MERGE-CHK-01)
            let r = await settleShown(fsMergeFilesCore([fpIn], fpOut, { fs: fsFake }))
            assert.strict.deepStrictEqual(r, { s: 'reject', v: c.msg })
        })
    }

    //注入點2: 寫入流已建立後, 開啟切片之讀取流(fs.createReadStream)拋出: reject同上, 且寫入流須destroy(釋放fd)
    //  排程第917項第3項: 原注入於切片檢查(fsIsFileCore內fs.lstatSync), 判定函數改為lstatSync任何錯誤皆回false而不再拋出(破壞性變更第114項①), 該處已無拋出值可轉換, 改注入於其後同一try內之讀取流
    for (let c of mergeCases) {
        it(`${c.same ? '(守門) ' : ''}should reject with '${c.msg}' and destroy the write stream when fs.createReadStream throws ${c.name} for the slice after the write stream was created [R-CODEC-ERR-01之2]`, async function() {
            let ws = new Writable({
                write(chunk, enc, cb) {
                    cb()
                },
            })
            let fsFake = mkFs({
                createWriteStream: () => ws,
                lstatSync: (p) => (p === fpIn ? statFileP : statFolder),
            })
            fsFake.createReadStream = thrower(c.mk())
            let r = await settleShown(fsMergeFilesCore([fpIn], fpOut, { fs: fsFake }))
            assert.strict.deepStrictEqual(r, { s: 'reject', v: c.msg })
            assert.strict.deepStrictEqual(ws.destroyed, true)
        })
    }

    //R-FS-MERGE-CHK-01: 事前核對時切片之狀態讀取拋出(任何值), 不開啟輸出、不刪除任何切片: lstatSync(種類之核對)所拋而沒有錯誤碼者為固定訊息(只帶索引不帶路徑); 跟進連結之statSync(同一檔之核對)所拋者同其他出口之拒絕值
    for (let c of mergeCases) {
        for (let key of ['lstatSync', 'statSync']) {
            let want = key === 'lstatSync' ? 'invalid fpsIn[0]: must be an existing file' : c.msg
            it(`should reject '${want}' without opening the output when fs.${key} throws ${c.name} for the slice during the check`, async function() {
                let thrown = thrower(c.mk())
                let calls = []
                let fsFake = mkFs({
                    createWriteStream: (p) => {
                        calls.push(['open', p])
                        return new Writable({ write: (chunk, enc, cb) => cb() })
                    },
                    lstatSync: (p) => (p === fpIn ? statFileP : statFolder),
                })
                fsFake.unlinkSync = (p) => calls.push(['unlink', p])
                fsFake.mkdirSync = (p) => calls.push(['mkdir', p])
                let org = fsFake[key]
                let nSlice = 0
                fsFake[key] = (p, o) => {
                    if (p === fpIn) {
                        nSlice++
                        //statSync之第1次為輸出與切片同一檔之判定(其錯誤照原通道回報), 只使其後之核對拋出
                        if (key === 'lstatSync' || nSlice > 1) {
                            thrown()
                        }
                    }
                    return org(p, o)
                }
                let r = await settleShown(fsMergeFilesCore([fpIn], fpOut, { fs: fsFake }))
                assert.strict.deepStrictEqual({ r, calls }, { r: { s: 'reject', v: want }, calls: [] })
            })
        }
    }

    //排程第917項第3項(ds916回饋#10, 破壞性變更第114項①): 寫入流已建立後, 切片檢查之fs.lstatSync拋出(任何值), 判定函數回false而不拋出, 以固定訊息reject(只帶索引不帶路徑), 寫入流須destroy, 不刪除任何切片
    for (let c of mergeCases) {
        it(`should reject 'invalid fpsIn[0]: must be an existing file' and destroy the write stream when fs.lstatSync throws ${c.name} for the slice after the write stream was created (排程第917項第3項)`, async function() {
            let ws = new Writable({
                write(chunk, enc, cb) {
                    cb()
                },
            })
            let thrown = thrower(c.mk())
            let opened = false
            let fsFake = mkFs({
                createWriteStream: () => {
                    opened = true
                    return ws
                },
                lstatSync: (p) => {
                    if (p === fpIn && opened) {
                        thrown()
                    }
                    return p === fpIn ? statFileP : statFolder
                },
            })
            let unlinked = []
            fsFake.unlinkSync = (p) => {
                unlinked.push(p)
            }
            let r = await settleShown(fsMergeFilesCore([fpIn], fpOut, { fs: fsFake }))
            assert.strict.deepStrictEqual({ r, unlinked, destroyed: ws.destroyed }, { r: { s: 'reject', v: 'invalid fpsIn[0]: must be an existing file' }, unlinked: [], destroyed: true })
        })
    }

    //注入點3: 寫入流建立後(監聽器已掛上)以值v發出'error'(注入之fs所產寫入流可以非Error之值出錯), 早於切片之寫入完成
    //  監聽器內不得拋錯(修正前讀err.message: null、undefined、已撤銷之Proxy即拋TypeError成未捕捉例外, pm不reject), 不得以null判定寫入流未出錯(修正前errWrite為null時續寫並刪除切片、以成功resolve)
    //  reject同上, 切片不得被刪除, 寫入流須destroy
    let statFile = { isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false }
    for (let c of mergeCases) {
        it(`${c.sameL ? '(守門) ' : ''}should reject with '${c.msg}' without deleting the slice when the write stream emits an 'error' event whose value is ${c.name} [R-CODEC-ERR-01之2]`, async function() {
            let ws = new Writable({
                write(chunk, enc, cb) {
                    cb()
                },
            })
            let v = c.mk()
            let fsFake = mkFs({
                createWriteStream: () => {
                    process.nextTick(() => ws.emit('error', v))
                    return ws
                },
                lstatSync: (p) => (p === fpIn ? statFile : statFolder),
            })
            fsFake.createReadStream = () => Readable.from([Buffer.from('abc')])
            let unlinked = []
            fsFake.unlinkSync = (p) => {
                unlinked.push(p)
            }
            let r = await settleShown(fsMergeFilesCore([fpIn], fpOut, { fs: fsFake }))
            assert.strict.deepStrictEqual({ r, unlinked, destroyed: ws.destroyed }, { r: { s: 'reject', v: c.msg }, unlinked: [], destroyed: true })
        })
    }

})


describe(`fsMergeFiles 失敗回報(R-FS-REJECT-01)`, function() {

    //每案於獨立子行程執行(test/tools/fsFailRunner.mjs之MG*), 夾具建於test/_tmp/fsFail-<案名>/並於案例結束刪除
    //結果值經執行器之dv描述: { s: 'resolve'|'reject'|'syncThrow'|'pending', k: 值之類別('string'、'Error'等), v, code(以Error拒絕者) }, 故可分辨以字串或以Error物件reject
    //ev(r)、ev0: 子行程之未處理rejection與未捕捉例外及其期望(皆空)
    this.timeout(60000)

    it(`MG01 should reject the description string (not an Error) when fpsIn is not an array`, function() {
        let { r } = runFsFail('MG01')
        //R-FS-REJECT-01 規則1: 拒絕值一律為字串, 前置檢查為說明字串
        //R-PM-SETTLE-01 規則2: 不得產生unhandledRejection或uncaughtException(以下各案同)
        //訊息固定(V19: 以'invalid '起頭; 舊為'fpsIn in not an effective array')
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'reject', k: 'string', v: 'invalid fpsIn: must be a non-empty array' }, ...ev0 })
    })

    it(`MG02 should reject the description string (not an Error) when fpsIn is an empty array`, function() {
        let { r } = runFsFail('MG02')
        //R-FS-REJECT-01 規則1: 拒絕值一律為字串, 前置檢查為說明字串
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'reject', k: 'string', v: 'invalid fpsIn: must be a non-empty array' }, ...ev0 })
    })

    it(`MG03 (守門) should reject an Error with the code ENOENT when a slice does not exist`, function() {
        let { r } = runFsFail('MG03')
        //R-FS-STATEERR-01: 狀態不合之拒絕值為帶code之Error
        //訊息固定且只帶索引不帶路徑(V19、V20; 舊為`fpIn[<路徑>] is not a file`), noPath為拒絕值不含該切片路徑(r.out.p)
        let res = r.out.res
        assert.strict.deepStrictEqual({ res, noPath: !String(res.v).includes(r.out.p), ...ev(r) }, { res: { s: 'reject', k: 'Error', v: 'Error: invalid fpsIn[0]: must be an existing file', code: 'ENOENT' }, noPath: true, ...ev0 })
    })

    it(`MG04 (守門) should reject an Error with the code EISDIR and keep the slice when the output path is a folder`, function() {
        let { r } = runFsFail('MG04')
        let res = r.out.res
        //R-FS-STATEERR-01: 系統錯誤之拒絕值為帶code之Error; 訊息為'operation failed (code EISDIR)'(R-FS-ERRMSG-01; 舊為以'EISDIR: '起頭之系統訊息, 帶出輸出路徑), 不帶路徑
        assert.strict.deepStrictEqual({ res, sliceKept: r.out.sliceKept, ...ev(r) }, { res: { s: 'reject', k: 'Error', v: 'Error: operation failed (code EISDIR)', code: 'EISDIR' }, sliceKept: true, ...ev0 })
    })

    it(`MG05 should reject the thrown Error when opt.fs.lstatSync throws an Error without a code while checking the output folder`, function() {
        let { r } = runFsFail('MG05')
        //R-FS-REJECT-01 規則2: 前置檢查(呼叫端opt.fs經{ fs, ...opt }覆蓋內建fs後之lstatSync拋錯)一律在try內; R-FS-STATEERR-01: 沒有錯誤碼之Error原樣拒絕
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'reject', k: 'Error', v: 'Error: lstat boom', code: null }, ...ev0 })
    })

    it(`MG06 should reject a string (not the non-string message) when opt.fs.lstatSync throws { message: 42 } or { message: null }`, function() {
        let { r } = runFsFail('MG06')
        //R-FS-STATEERR-01: 注入之相依拋出非Error之值者, 拒絕值為說明字串(typeof v === 'string'), 一般物件得'[object Object]'
        let want = { s: 'reject', k: 'string', v: '[object Object]' }
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { message42: want, messageNull: want }, ...ev0 })
    })

    it(`MG07 should reject the spread error from fsMergeFiles and the missing-dependency message from fsMergeFilesCore when the getter of opt.fs throws`, function() {
        let { r } = runFsFail('MG07')
        let res = r.out.res
        let rj = (v) => ({ s: 'reject', k: 'string', v })
        //R-FS-DEPS-01 規則7: Core之相依讀取拋錯(任何值)同相依缺漏, 固定說明字串
        let miss = rj('invalid opt.fs: must be an object providing statSync, lstatSync, openSync, closeSync, createReadStream, createWriteStream, unlinkSync')
        assert.strict.deepStrictEqual(Object.keys(res).filter((k) => JSON.stringify(res[k].core) !== JSON.stringify(miss)), [])
        //R-FS-STATEERR-01: 對外之展開失敗, 沒有錯誤碼之Error原樣拒絕, 非Error之值為說明字串(null得'null'、字串原樣、一般物件不論message得'[object Object]'、無原型物件讀字串message)
        assert.strict.deepStrictEqual(Object.fromEntries(Object.entries(res).map(([k, o]) => [k, o.outer])), {
            Error: { s: 'reject', k: 'Error', v: 'Error: getter boom', code: null },
            null: rj('null'),
            string: rj('str'),
            message42: rj('[object Object]'),
            plainMsg: rj('[object Object]'),
            noProtoMsg: rj('np'),
        })
        //R-PM-SETTLE-01 規則2: 不得產生unhandledRejection或uncaughtException
        assert.strict.deepStrictEqual(ev(r), ev0)
    })

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy), 對外與Core各一案(外審 opus F02; 斷言與規則句見itOptUnreadable: R-FS-REJECT-01 規則2)
    //  對外之展開失敗不經Core, 該Error沒有錯誤碼而原樣reject; Core之不可讀同相依缺漏(R-FS-DEPS-01 規則7)
    itOptUnreadable('fsMergeFiles', 'reject')
    itOptUnreadable('fsMergeFilesCore', 'reject')

})


describe(`fsMergeFilesCore 受保護路徑與以分隔字元結尾之切片與輸出(R-FS-PROTECTED-01, ws765d)`, function() {

    //JSDoc @returns: 受保護路徑與以分隔字元('/'或'\')結尾之路徑, 切片者reject 'invalid fpsIn[i]: must be a file path'、輸出者reject 'invalid fpOut: must be a file path'(c774起, 原為種類句),
    //  於路徑之有效性檢查之後、不查狀態即拒收, 先於讀取opt、建立資料夾、開啟輸出與刪除任何切片(同fsDeleteFileCore之判定; Windows之開檔、讀取與刪除把'a.txt/'當成a.txt)
    //受保護與尾端分隔字元之案一律以只記錄之替身(mergeRec), 不以真實fs對根、UNC、'.'、'..'呼叫; 真實fs只在test/_tmp之夾具內
    let MSG_OUT = 'invalid fpOut: must be a file path'
    let msgPart = (i) => `invalid fpsIn[${i}]: must be a file path`
    let TAIL = ['a.txt/', 'a.txt\\', 'C:\\w\\a.txt\\', 'C:/w/a.txt/', 'd/a.txt//', 'nope/', '\\\\localhost\\C$\\w\\a.txt\\']
    let OUT = 'C:\\w\\out.bin'
    let OK = 'C:\\w\\ok.bin'

    //settleOf, 統一結果: { s: 'resolve'|'reject', v }
    let settleOf = (p) => p.then((v) => ({ s: 'resolve', v }), (v) => ({ s: 'reject', v }))

    //mergeRec, 只記錄之替身(fsDelSafeKit之recFs: statSync、lstatSync皆回報為檔案, 不刪除任何東西)加開關與串流: openSync回代號3, createReadStream回單一chunk('x')之可讀流, createWriteStream回不寫任何檔之可寫流(onOpen於其被呼叫時執行), 皆記入calls
    let mergeRec = (onOpen = null) => {
        let rec = recFs('file')
        let f = {
            ...rec.fs,
            openSync: (p) => {
                rec.calls.push(['openSync', p])
                return 3
            },
            closeSync: (h) => {
                rec.calls.push(['closeSync', h])
            },
            createReadStream: (p) => {
                rec.calls.push(['createReadStream', p])
                return Readable.from([Buffer.from('x')])
            },
            createWriteStream: (p) => {
                rec.calls.push(['createWriteStream', p])
                if (onOpen) {
                    onOpen()
                }
                return new Writable({ write: (c, e, cb) => cb() })
            },
        }
        return { fs: f, calls: rec.calls }
    }

    it(`should reject every protected or separator-ending slice path (first or later slice) with 'invalid fpsIn[i]: must be a file path' without any fs call`, async function() {
        for (let p of [...PROTECTED, ...TAIL]) {
            for (let [arr, i] of [[[p], 0], [[OK, p], 1], [[OK, OK + '2', p], 2]]) {
                let rec = mergeRec()
                let r = await settleOf(fsMergeFilesCore(arr, OUT, { fs: rec.fs }))
                assert.strict.deepStrictEqual({ p, i, r, calls: rec.calls }, { p, i, r: { s: 'reject', v: msgPart(i) }, calls: [] })
            }
        }
    })

    it(`should reject every protected or separator-ending output path with 'invalid fpOut: must be a file path' without any fs call, except a local named pipe`, async function() {
        //JSDoc: 輸出為本機之Windows具名管道(\\.\pipe\、\\?\pipe\起首, 其後之管道名稱非空、不以分隔字元結尾且各段不為'.'或'..')者不在此限(R-FS-SAMEFILE-01規則3: 照常寫入); 遠端具名管道、其他裝置照拒
        let reLocalPipe = /^[\\/]{2}[.?][\\/]pipe[\\/]/i
        assert.strict.deepStrictEqual(PROTECTED.filter((v) => reLocalPipe.test(v)), ['\\\\.\\pipe\\x']) //前提: 共用之PROTECTED只有此一項為合法之本機管道(該組增減本機管道寫法時須重審本案)
        //管道前綴相符而不得豁免者: 含'..'或'.'段(\\.\之路徑經Windows正規化, 可跳出管道命名空間而指向其他裝置)、以分隔字元結尾、名稱為空; 其他裝置
        let notPipe = ['\\\\.\\pipe\\..\\PhysicalDrive0', '\\\\.\\pipe\\a\\..\\..\\C:\\x', '//./pipe/./x', '\\\\?\\pipe\\..\\x', '\\\\.\\pipe\\x\\', '\\\\.\\pipe\\x/', '\\\\.\\pipe\\', '\\\\.\\NUL', '\\\\.\\COM1']
        for (let p of [...PROTECTED, ...TAIL, ...notPipe].filter((v) => !(reLocalPipe.test(v) && !notPipe.includes(v)))) {
            let rec = mergeRec()
            let r = await settleOf(fsMergeFilesCore([OK], p, { fs: rec.fs }))
            assert.strict.deepStrictEqual({ p, r, calls: rec.calls }, { p, r: { s: 'reject', v: MSG_OUT }, calls: [] })
        }
        //對照(修前亦綠): 合法之本機管道照常寫入
        for (let p of ['\\\\.\\pipe\\x', '\\\\?\\pipe\\x', '//./PIPE/x', '\\\\.\\pipe\\a\\b']) {
            let rec = mergeRec()
            let r = await settleOf(fsMergeFilesCore([OK], p, { fs: rec.fs }))
            let onPipe = rec.calls.filter((c) => c[1] === p).map((c) => c[0])
            assert.strict.deepStrictEqual({ p, s: r.s, onPipe }, { p, s: 'resolve', onPipe: ['createWriteStream'] }) //不取管道之狀態, 只開啟一次
        }
    })

    it(`should check the validity of every path first (messages of already-invalid input unchanged), then the output, then the slices in order`, async function() {
        let cases = [
            //前2案為對照(修前亦得同一訊息: 已無效之輸入沿原訊息), 其後為本規則之順序
            [['a.txt/', 123], OUT, 'invalid fpsIn[1]: must be a non-empty string'],
            [['a.txt/'], '', 'invalid fpOut: must be a non-empty string'],
            [['a.txt/'], 'out/', MSG_OUT],
            [[OK, 'b/', 'c/'], OUT, msgPart(1)],
            [[OK, 'b.txt'], '.', MSG_OUT],
        ]
        for (let [arr, out, want] of cases) {
            let rec = mergeRec()
            let r = await settleOf(fsMergeFilesCore(arr, out, { fs: rec.fs }))
            assert.strict.deepStrictEqual({ arr, out, r, calls: rec.calls }, { arr, out, r: { s: 'reject', v: want }, calls: [] })
        }
    })

    it(`control: ordinary slice and output paths (NOT_PROTECTED) still merge, reading and deleting the slice and opening the output`, async function() {
        //對照(修前亦綠): 字面判定不得誤擋一般路徑(與fsDeleteFileCore同一組NOT_PROTECTED)
        for (let [i, p] of NOT_PROTECTED.entries()) {
            let rec = mergeRec()
            let r = await settleOf(fsMergeFilesCore([p], OUT, { fs: rec.fs }))
            let has = (m, v) => rec.calls.some((c) => c[0] === m && c[1] === v)
            assert.strict.deepStrictEqual({ p, s: r.s, read: has('createReadStream', p), unlink: has('unlinkSync', p), open: has('createWriteStream', OUT) }, { p, s: 'resolve', read: true, unlink: true, open: true })
            let rec2 = mergeRec()
            let fpOut = NOT_PROTECTED_WRITE[i] //輸出屬寫入, 不含以點結尾者
            let r2 = await settleOf(fsMergeFilesCore([OK], fpOut, { fs: rec2.fs }))
            assert.strict.deepStrictEqual({ p: fpOut, s: r2.s, open: rec2.calls.some((c) => c[0] === 'createWriteStream' && c[1] === fpOut) }, { p: fpOut, s: 'resolve', open: true })
        }
    })

    it(`should reject a slice whose value read at use ends with a separator although the value checked at entry did not (getter element), without reading or deleting any slice`, async function() {
        //以本片實際使用之值再判一次(檢查之值即使用之值): 開啟輸出後改回帶分隔字元之值
        let bad = false
        let arr = [null]
        Object.defineProperty(arr, 0, { get: () => (bad ? OK + '/' : OK), enumerable: true, configurable: true })
        let rec = mergeRec(() => {
            bad = true
        })
        let r = await settleOf(fsMergeFilesCore(arr, OUT, { fs: rec.fs }))
        assert.strict.deepStrictEqual({ r, open: rec.calls.filter((c) => c[0] === 'createWriteStream').length, read: rec.calls.filter((c) => c[0] === 'createReadStream'), unlink: rec.calls.filter((c) => c[0] === 'unlinkSync') }, { r: { s: 'reject', v: msgPart(0) }, open: 1, read: [], unlink: [] })
    })

    describe(`真實fs(test/_tmp夾具)`, function() {

        let fdTmp = path.resolve('./test/_tmp/fsMergeFilesTailSep') //夾具, 測完即刪
        let p1 = path.join(fdTmp, 'p1.txt')
        let p2 = path.join(fdTmp, 'p2.txt')
        let out = path.join(fdTmp, 'out.txt')

        //state, 夾具內各檔之內容(依名稱排序)
        let state = () => Object.fromEntries(fs.readdirSync(fdTmp).sort().map((n) => [n, fs.readFileSync(path.join(fdTmp, n), 'utf8')]))

        before(function() {
            fs.rmSync(fdTmp, { recursive: true, force: true })
            fs.mkdirSync(fdTmp, { recursive: true })
        })

        after(function() {
            fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        })

        it(`should leave every file unchanged when fsMergeFiles or fsMergeFilesCore is given a slice or the output with a trailing '/' or '\\', and merge by the plain paths`, async function() {
            //修前: Windows之切片'p1.txt/'被合併而留下(輸出被改寫)、輸出'out.txt/'即寫入out.txt; posix之切片於開啟(截空)輸出後才判不存在
            fs.writeFileSync(p1, 'A')
            fs.writeFileSync(p2, 'B')
            fs.writeFileSync(out, 'OLD')
            let fns = [['fsMergeFiles', (a, b) => fsMergeFiles(a, b)], ['fsMergeFilesCore', (a, b) => fsMergeFilesCore(a, b, { fs })]]
            for (let tail of ['/', '\\']) {
                for (let [name, fn] of fns) {
                    let r1 = await settleOf(fn([p1 + tail, p2], out))
                    let r2 = await settleOf(fn([p1, p2], out + tail))
                    assert.strict.deepStrictEqual({ tail, name, r1, r2, st: state() }, { tail, name, r1: { s: 'reject', v: msgPart(0) }, r2: { s: 'reject', v: MSG_OUT }, st: { 'out.txt': 'OLD', 'p1.txt': 'A', 'p2.txt': 'B' } })
                }
            }
            let r = await settleOf(fsMergeFiles([p1, p2], out))
            assert.strict.deepStrictEqual({ r, st: state() }, { r: { s: 'resolve', v: { filename: 'out.txt', path: out } }, st: { 'out.txt': 'AB' } })
        })

    })

})


describe(`fsMergeFiles 核對各切片能否讀取(R-FS-MERGE-CHK-01)`, function() {

    //MSG, 第i片不能讀取之拒絕值: 有錯誤碼者為帶code之Error, 訊息後附該碼(R-FS-STATEERR-01); 沒有錯誤碼者(注入之相依所拋)為固定訊息之字串
    let MSG = (i, code) => (code ? stateShape(`invalid fpsIn[${i}]: must be an existing file (code ${code})`, code) : ['string', `invalid fpsIn[${i}]: must be an existing file`])
    //NONE, 第i片不存在之拒絕值
    let NONE = (i) => stateShape(`invalid fpsIn[${i}]: must be an existing file`, 'ENOENT')
    let settleOf = (p) => p.then((v) => ({ s: 'resolve', v }), (v) => ({ s: 'reject', v: errShape(v) }))
    let mkErr = (code) => Object.assign(new Error(`${code}: resource busy or locked, open '/w/p1'`), { code })

    //mk, 記憶體fs(三片與既有輸出); openSync、closeSync改為記錄並可注入失敗, 輸出、上層資料夾與刪除之操作由m.ops得知
    let mk = ({ onOpen = () => {}, onClose = () => {} } = {}) => {
        let m = makeMemFs(path.posix, { files: { '/w/p0': 'A', '/w/p1': 'B', '/w/p2': 'C', '/w/out': 'OLD' } })
        let calls = []
        let h = 100
        let fsx = {
            ...m.fs,
            openSync: (...a) => {
                calls.push(['open', ...a])
                onOpen(a[0])
                h++
                return h
            },
            closeSync: (...a) => {
                calls.push(['close', ...a])
                onClose(a[0])
            },
        }
        return { m, calls, merge: (out = '/w/out') => settleOf(fsMergeFilesCore(['/w/p0', '/w/p1', '/w/p2'], out, { fs: fsx, path: path.posix })) }
    }

    it(`should open every slice for reading and close what was opened, in order, before the output folder is created or the output is opened`, async function() {
        let k = mk({ onOpen: () => assert.strict.deepStrictEqual(k.m.ops, []) })
        let r = await k.merge('/w/up/out')
        assert.strict.deepStrictEqual(r, { s: 'resolve', v: { filename: 'out', path: '/w/up/out' } })
        assert.strict.deepStrictEqual(k.calls, [['open', '/w/p0', 'r'], ['close', 101], ['open', '/w/p1', 'r'], ['close', 102], ['open', '/w/p2', 'r'], ['close', 103]])
        assert.strict.deepStrictEqual(k.m.read('/w/up/out'), 'ABC')
    })

    for (let i of [0, 1, 2]) {
        for (let code of ['EBUSY', 'EACCES', 'EPERM', 'ENOENT']) {
            it(`should reject with the index and the code ${code} when slice ${i} can not be opened, without creating the folder, opening the output or deleting any slice`, async function() {
                for (let out of ['/w/out', '/w/up/out']) {
                    let { m, calls, merge } = mk({
                        onOpen: (p) => {
                            if (p === `/w/p${i}`) {
                                throw mkErr(code)
                            }
                        },
                    })
                    let b0 = m.snapshot()
                    assert.strict.deepStrictEqual(await merge(out), { s: 'reject', v: MSG(i, code) })
                    assert.strict.deepStrictEqual({ ops: m.ops, all: m.snapshot() }, { ops: [], all: b0 })
                    assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'open').length, i + 1) //只報第一個不合者, 其後不再核對
                    assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'close').length, i) //已開啟者皆已關閉
                }
            })
        }
    }

    it(`should reject without a code when the value thrown by the injected openSync carries no system code`, async function() {
        for (let v of [new Error('boom'), 'boom', null, undefined, { code: 'EBUSY' }, Object.create(null), revoked(), Object.assign(new Error('x'), { code: 5 })]) {
            let { m, merge } = mk({ onOpen: thrower(v) })
            assert.strict.deepStrictEqual(await merge(), { s: 'reject', v: MSG(0) })
            assert.strict.deepStrictEqual(m.ops, [])
        }
    })

    it(`should reject when the opened slice can not be closed`, async function() {
        let { m, merge } = mk({ onClose: thrower(mkErr('EIO')) })
        assert.strict.deepStrictEqual(await merge(), { s: 'reject', v: MSG(0, 'EIO') })
        assert.strict.deepStrictEqual(m.ops, [])
    })

    it(`should check that every slice is an existing file first, then one by one not repeated and readable; only the first bad one is reported`, async function() {
        for (let [fps, want, opened] of [
            [['/w/none', '/w/p1'], NONE(0), []],
            [['/w/p1', '/w/none'], NONE(1), []],
            [['/w/p0', '/w/p0', '/w/none'], NONE(2), []],
            [['/w/p1', '/w/p0', '/w/p0'], MSG(0, 'EBUSY'), ['/w/p1']],
            [['/w/p0', '/w/p0', '/w/p1'], stateShape('invalid fpsIn[1]: must not repeat another item', 'EINVAL'), ['/w/p0']],
            [['/w/p0', '/w/p1', '/w/p0'], MSG(1, 'EBUSY'), ['/w/p0', '/w/p1']],
        ]) {
            let { m } = mk()
            let calls = []
            let openSync = (p) => {
                calls.push(p)
                if (p === '/w/p1') {
                    throw mkErr('EBUSY')
                }
                return 3
            }
            let fsx = { ...m.fs, openSync }
            let r = await settleOf(fsMergeFilesCore(fps, '/w/out', { fs: fsx, path: path.posix }))
            assert.strict.deepStrictEqual({ r, calls, ops: m.ops }, { r: { s: 'reject', v: want }, calls: opened, ops: [] })
        }
    })

    describe(`真實fs: 被他程式獨占之切片(Windows)`, function() {
        this.timeout(60000)

        let NAME = 'mergeLocked'
        let root = null

        before(function() {
            if (process.platform !== 'win32') {
                this.skip() //其他平台之開啟不受他程式占用影響
            }
            root = mkRoot(NAME)
        })

        after(function() {
            if (root !== null) {
                rmRoot(NAME)
            }
        })

        let nBox = 0
        let box = () => {
            nBox++
            put(root, { [`b${nBox}/p0`]: 'A', [`b${nBox}/p1`]: 'B', [`b${nBox}/p2`]: 'C', [`s${nBox}`]: null })
            let fd = path.join(root, `b${nBox}`)
            return { fd, sig: path.join(root, `s${nBox}`), J: (n) => path.join(fd, n) }
        }

        for (let [name, merge] of [['fsMergeFiles', (a, b) => settleOf(fsMergeFiles(a, b))], ['fsMergeFilesCore', (a, b) => settleOf(fsMergeFilesCore(a, b, { fs }))]]) {
            it(`${name} should keep every slice and the existing output when a later slice is held by another process, and merge the same paths once it is released`, async function() {
                let { fd, sig, J } = box()
                fs.writeFileSync(J('out'), 'OLD')
                let b0 = tree(fd)
                let fps = [J('p0'), J('p1'), J('p2')]
                let hold = await holdLocked(J('p1'), sig)
                try {
                    assert.strict.throws(() => fs.openSync(J('p1'), 'r'), { code: 'EBUSY' }) //前提: 此切片確實不能開啟
                    for (let out of [J('out'), path.join(fd, 'up', 'out')]) {
                        assert.strict.deepStrictEqual(await merge(fps, out), { s: 'reject', v: MSG(1, 'EBUSY') })
                    }
                }
                finally {
                    assert.strict.deepStrictEqual(hold.release(), true)
                    await hold.exited
                }
                assert.strict.deepStrictEqual(tree(fd), b0) //切片俱在、輸出不變、未建上層資料夾
                assert.strict.deepStrictEqual(await merge(fps, J('out')), { s: 'resolve', v: { filename: 'out', path: J('out') } })
                assert.strict.deepStrictEqual(tree(fd), ['f out=ABC'])
            })
        }

        it(`fsMergeFilesCore may still fail halfway when a slice is held only after the check (stated in the JSDoc): merged slices are gone, the others are kept`, async function() {
            let { fd, J } = box()
            //核對完成後、逐片併入前才占用第2片: 於開啟輸出時以不共用存取之旗標(同holdLocked)同步開啟
            let h = null
            let createWriteStream = (p) => {
                h = fs.openSync(J('p1'), fs.constants.O_RDONLY | 0x10000000)
                return fs.createWriteStream(p)
            }
            let fsx = { ...fs, createWriteStream }
            try {
                let r = await settleOf(fsMergeFilesCore([J('p0'), J('p1'), J('p2')], J('out'), { fs: fsx }))
                assert.strict.deepStrictEqual(r, { s: 'reject', v: sysShape('EBUSY') })
                assert.strict.deepStrictEqual([fs.existsSync(J('p0')), fs.existsSync(J('p1')), fs.existsSync(J('p2'))], [false, true, true])
                assert.strict.deepStrictEqual(fs.readFileSync(J('out'), 'utf8'), 'A')
            }
            finally {
                if (h !== null) {
                    fs.closeSync(h)
                }
            }
            assert.strict.deepStrictEqual(tree(fd), ['f out=A', 'f p1=B', 'f p2=C'])
        })

    })

})


describe(`fsMergeFiles 輸出為某檔之資料流(R-FS-MERGE-CHK-01規則7)`, function() {

    let MSG = 'invalid fpOut: must be a file path'
    let settleOf = (p) => p.then((v) => ({ s: 'resolve', v }), (v) => ({ s: 'reject', v }))

    //rec, 只記錄之替身: 任何fs呼叫皆記入calls(狀態一律回報為檔案), 開檔之路徑另記入
    let rec = () => {
        let r = recFs('file')
        let log = (m, v) => (p) => {
            r.calls.push([m, p])
            return v()
        }
        let f = {
            ...r.fs,
            openSync: log('openSync', () => 3),
            closeSync: log('closeSync', () => undefined),
            createReadStream: log('createReadStream', () => Readable.from([Buffer.from('x')])),
            createWriteStream: log('createWriteStream', () => new Writable({ write: (c, e, cb) => cb() })),
        }
        return { fs: f, calls: r.calls }
    }
    let IN = 'C:\\w\\a'
    //Windows語意而最末段(磁碟代號不計)含冒號者
    let STREAMS = ['C:\\w\\a:o', 'C:/w/a:o', 'C:\\w\\a::$DATA', 'C:\\w\\a:o:$DATA', 'C:\\w\\a:', 'C:\\w\\.:o', 'aa:o', 'a.txt:o', '.\\a:o', 'C:a:o', '\\\\?\\C:\\w\\a:o', '\\\\.\\C:\\w\\a:o', '\\\\srv\\share\\a:o', 'C:\\w\\notslice:o', 'C:\\w\\:o']
    //不為資料流: 磁碟相對路徑(含單字母起首之'a:o')、只在上層段含冒號者、裝置路徑寫法之磁碟檔案、名稱含冒號之本機管道
    let NOT = ['C:\\w\\out', 'C:out', 'a:o', '\\\\.\\C:\\w', '\\\\?\\C:\\w\\out', '\\\\.\\pipe\\x', '\\\\.\\pipe\\a:b', '\\\\?\\pipe\\a:b:c']

    it(`should reject every output that names a stream of a file under Windows rules, without any fs call`, async function() {
        for (let out of STREAMS) {
            let k = rec()
            let r = await settleOf(fsMergeFilesCore([IN], out, { fs: k.fs, path: path.win32 }))
            assert.strict.deepStrictEqual({ out, r, calls: k.calls }, { out, r: { s: 'reject', v: MSG }, calls: [] })
        }
    })

    it(`control: other outputs under Windows rules (drive relative paths, device spelling of a drive, local named pipes whose name has a colon) are still opened`, async function() {
        for (let out of NOT) {
            let k = rec()
            let r = await settleOf(fsMergeFilesCore([IN], out, { fs: k.fs, path: path.win32 }))
            let opened = /^[A-Za-z]:[^\\/]/.test(out) ? path.win32.resolve(out) : out //磁碟相對路徑於呼叫當時定案(R-FS-CWD-01)
            assert.strict.deepStrictEqual({ out, s: r.s, open: k.calls.filter((c) => c[0] === 'createWriteStream') }, { out, s: 'resolve', open: [['createWriteStream', opened]] })
        }
    })

    it(`control: a colon is an ordinary character of a name under other rules`, async function() {
        let m = makeMemFs(path.posix, { files: { '/w/a': 'A', '/w/b': 'B' } })
        assert.strict.deepStrictEqual(await settleOf(fsMergeFilesCore(['/w/a', '/w/b'], '/w/a:o', { fs: m.fs, path: path.posix })), { s: 'resolve', v: { filename: 'a:o', path: '/w/a:o' } })
        assert.strict.deepStrictEqual(m.read('/w/a:o'), 'AB')
    })

    it(`should follow the platform when opt.path is not given`, async function() {
        let k = rec()
        let r = await settleOf(fsMergeFilesCore(['w/a'], 'w/aa:o', { fs: k.fs }))
        let want = process.platform === 'win32' ? { s: 'reject', opened: 0 } : { s: 'resolve', opened: 1 }
        assert.strict.deepStrictEqual({ s: r.s, opened: k.calls.filter((c) => c[0] === 'createWriteStream').length }, want)
    })

    it(`should report an invalid opt.fs, a protected path and an invalid slice path before the stream`, async function() {
        let k = rec()
        for (let [fps, out, o, want] of [
            [[IN], 'C:\\w\\a:o', {}, 'invalid opt.fs: must be an object providing statSync, lstatSync, openSync, closeSync, createReadStream, createWriteStream, unlinkSync'],
            [[IN], 'C:\\w\\a:o\\', { fs: k.fs }, 'invalid fpOut: must be a file path'],
            [[IN, ''], 'C:\\w\\a:o', { fs: k.fs }, 'invalid fpsIn[1]: must be a non-empty string'],
        ]) {
            assert.strict.deepStrictEqual(await settleOf(fsMergeFilesCore(fps, out, { path: path.win32, ...o })), { s: 'reject', v: want })
        }
        assert.strict.deepStrictEqual(k.calls, [])
    })

    it(`真實fs(Windows): fsMergeFiles should keep the slice when the output is a stream of it`, async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let root = mkRoot('mergeStream')
        try {
            put(root, { a: 'A', b: 'B' })
            let [a, b] = [path.join(root, 'a'), path.join(root, 'b')]
            for (let [fps, out] of [[[a, b], `${a}:o`], [[a, b], `${b}:o`], [[a], `${a}:o`], [[a, b], `${a}::$DATA`]]) {
                assert.strict.deepStrictEqual(await settleOf(fsMergeFiles(fps, out)), { s: 'reject', v: MSG }, out)
                assert.strict.deepStrictEqual(tree(root), ['f a=A', 'f b=B'], out)
                assert.strict.deepStrictEqual(fs.existsSync(`${a}:o`) || fs.existsSync(`${b}:o`), false, out) //未建立資料流
            }
        }
        finally {
            rmRoot('mergeStream')
        }
    })

})
