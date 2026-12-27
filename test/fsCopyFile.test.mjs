import fs from 'fs'
import assert from 'assert'
import fsIsFile from '../src/fsIsFile.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsCopyFile from '../src/fsCopyFile.mjs'
import { runFsFail, ev, ev0, itOptUnreadable } from './tools/fsFailRun.mjs'


describe(`fsCopyFile`, function() {

    let testSync = async () => {
        let ms = []

        let fpSrc = './_test_fsCopyFile_src'
        let fpTar = './_test_fsCopyFile_tar'
        fsCreateFolder(fpSrc)
        fsCreateFolder(fpTar)

        fs.writeFileSync(`${fpSrc}/t1.txt`, 'content', 'utf8')

        let rc = fsCopyFile(`${fpSrc}/t1.txt`, `${fpTar}/abc/_t1.txt`)
        ms.push({ 'sync-copy-file': rc })

        let b1 = fsIsFile(`${fpTar}/_t1.txt`)
        ms.push({ 'sync-is-file': b1 })

        fsDeleteFolder(fpSrc)
        fsDeleteFolder(fpTar)

        // console.log('ms', ms)
        return ms
    }

    let testAsync = async () => {
        let ms = []

        let fpSrc = './_test_fsCopyFile_src'
        let fpTar = './_test_fsCopyFile_tar'
        fsCreateFolder(fpSrc)
        fsCreateFolder(fpTar)

        fs.writeFileSync(`${fpSrc}/t1.txt`, 'content', 'utf8')

        await fsCopyFile(`${fpSrc}/t1.txt`, `${fpTar}/abc/_t1.txt`, { useSync: false })
            .then((res) => {
                // console.log('res', res)
                ms.push({ 'async-copy-folder': res })
            })
            .catch(() => {
                // console.log('err', err)
            })

        let b1 = fsIsFile(`${fpTar}/_t1.txt`)
        ms.push({ 'async-is-file': b1 })

        fsDeleteFolder(fpSrc)
        fsDeleteFolder(fpTar)

        // console.log('ms', ms)
        return ms
    }

    let test = async () => {
        let ms = []
        let msSync = await testSync()
        ms = [...ms, ...msSync]
        let msAsync = await testAsync()
        ms = [...ms, ...msAsync]
        // console.log('ms', ms)
        return ms
    }
    // await test()
    //     .catch((err) => {
    //         console.log(err)
    //     })
    let ms = [
        {
            'sync-copy-file': { success: 'done: ./_test_fsCopyFile_tar/abc/_t1.txt' }
        },
        { 'sync-is-file': false },
        {
            'async-copy-folder': { success: 'done: ./_test_fsCopyFile_tar/abc/_t1.txt' }
        },
        { 'async-is-file': false }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


//fsCopyFile之失敗案例: 每案於獨立子行程執行(test/tools/fsFailRunner.mjs之CF*), 夾具建於test/_tmp/fsFail-<案名>/並於案例結束刪除(先解除ACL拒絕、銷毀攔得之串流)
//  結果值經執行器之dv描述: { s: 'resolve'|'return'|'reject'|'syncThrow'|'pending', k }, 結果物件為{ k: 'result', keys, error: { k, v } }; 故可分辨回傳結果物件、reject與同步拋出, 及error為null/undefined
//  串流之釋放以opt.fs代理攔得之實例判定(destroyed、fd已關閉): 開啟中之fd不是active resource, process.getActiveResourcesInfo()分辨不出(探測於修前修後皆為[]), 僅附帶斷言無殘留之FSReqCallback
//  串流狀態於各串流'close'後才取(執行器之closedState; 已關閉者即成立, 永不close者於防懸置上限後標closeTimeout而斷言失敗), 不以結果回傳後固定sleep猜fd何時關閉(R-TRACE-01 規則5: 以事件同步, 不以固定等待後檢查)
//  ev(r)、ev0: 子行程之未處理rejection與未捕捉例外及其期望(皆空); Windows專屬之真實觸發(ACL拒讀)於他平台skip
describe(`fsCopyFile 失敗回報(R-FS-REJECT-01)`, function() {

    this.timeout(60000)

    let closed = { destroyed: true, fdClosed: true }

    it(`CF02 should destroy the read stream too (release its fd) when opening the write stream fails (EISDIR)`, function() {
        let { r } = runFsFail('CF02')
        let res = r.out.res
        //R-FS-REJECT-01 規則6: 以pipe複製時讀取流或寫入流任一端出錯即destroy兩端(釋放檔案控制代碼)
        //R-FS-RESULT-01 規則1: 失敗回{ error }(Error物件)
        //R-FS-ERRMSG-01(W-23): 原生錯誤(EISDIR)之結果物件error為新建之Error, message為固定詞彙'operation failed (code EISDIR)'(String(err)即'Error: operation failed (code EISDIR)'), 不帶路徑
        //R-PM-SETTLE-01 規則2: 不得產生unhandledRejection或uncaughtException(以下各案同)
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, msg: res.error && res.error.v, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], msg: 'Error: operation failed (code EISDIR)', streams: [{ t: 'read', ...closed }, { t: 'write', ...closed }], active: [], ...ev0 })
    })

    it(`CF02P should return { error } with the code EISDIR and open no stream when the target is an existing folder`, function() {
        let { r } = runFsFail('CF02P')
        let res = r.out.res
        //R-FS-STATEERR-01: 目標為既有資料夾者回帶EISDIR之Error, 事前核對即回報而不開串流
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, error: res.error, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], error: { k: 'Error', v: 'Error: operation failed (code EISDIR)', code: 'EISDIR' }, streams: [], active: [], ...ev0 })
    })

    it(`CF11 should destroy the read stream (release its fd) when creating the write stream throws synchronously (the injected createWriteStream throws)`, function() {
        let { r } = runFsFail('CF11')
        let res = r.out.res
        //R-FS-REJECT-01 規則6: 讀取流或寫入流任一端出錯即destroy兩端(釋放檔案控制代碼); 寫入流建構子同步拋錯時, 已建立之讀取流亦須銷毀
        //R-FS-RESULT-01 規則1: 失敗回{ error }(Error物件), 不觸發reject
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, ek: res.error && res.error.k, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], ek: 'Error', streams: [{ t: 'read', ...closed }], active: [], ...ev0 })
    })

    it(`CF08 should destroy the write stream too (release its fd) when reading the source is denied (read stream EPERM)`, function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let { r } = runFsFail('CF08')
        let res = r.out.res
        //R-FS-REJECT-01 規則6: 讀取流出錯即destroy兩端(釋放寫入流之檔案控制代碼); 目標空檔不刪除為已知限制, 不斷言
        //R-FS-ERRMSG-01(W-23): 原生錯誤(EPERM)之結果物件error為新建之Error, message為固定詞彙'operation failed (code EPERM)', 不帶路徑
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, msg: res.error && res.error.v, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], msg: 'Error: operation failed (code EPERM)', streams: [{ t: 'read', ...closed }, { t: 'write', ...closed }], active: [], ...ev0 })
    })

    it(`CF05 should resolve { error } (not reject) with useSync:false when opt.fs.lstatSync throws in the pre-check`, function() {
        let { r } = runFsFail('CF05')
        //R-FS-REJECT-01 規則2: 前置檢查不得拋出, 回傳結果物件者為{ error }, 不觸發reject
        //R-FS-STATE-01: 讀不到來源之狀態者回該錯誤(無code之Error原樣), 不當成不存在
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'resolve', k: 'result', keys: ['error'], error: { k: 'Error', v: 'Error: lstat boom' } }, ...ev0 })
    })

    it(`CF06 should return { error } (not throw synchronously) with useSync:true when opt.fs.lstatSync throws in the pre-check`, function() {
        let { r } = runFsFail('CF06')
        //R-FS-REJECT-01 規則2: 不得同步拋出, 回傳結果物件者為{ error }; 錯誤同CF05(R-FS-STATE-01)
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'return', k: 'result', keys: ['error'], error: { k: 'Error', v: 'Error: lstat boom' } }, ...ev0 })
    })

})


describe(`fsCopyFile 結果物件(R-FS-RESULT-01)`, function() {

    this.timeout(60000)

    it(`CF01 (守門) should resolve { error: <Error with the code ENOENT> } with useSync:false when the source does not exist`, function() {
        let { r } = runFsFail('CF01')
        //R-FS-RESULT-01 規則1、6: 所有出口回{ success }或{ error }, error為說明字串或Error物件
        //R-FS-STATEERR-01: 來源不存在為帶ENOENT之Error, 訊息為固定之'invalid fpSrc: must be an existing file'(以invalid起頭, 不帶路徑與輸入值)
        assert.strict.deepStrictEqual({ res: r.out.res, noPath: !r.out.res.error.v.includes(r.out.p), ...ev(r) }, { res: { s: 'resolve', k: 'result', keys: ['error'], error: { k: 'Error', v: 'Error: invalid fpSrc: must be an existing file', code: 'ENOENT' } }, noPath: true, ...ev0 })
    })

    it(`CF03 (守門) should resolve { error: <Error> } with useSync:false when the parent of the target is a file`, function() {
        let { r } = runFsFail('CF03')
        let res = r.out.res
        //R-FS-RESULT-01 規則1、6: error為說明字串或Error物件(捕捉之Error原樣, 規則5)
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, keys: res.keys, ek: res.error && res.error.k, ...ev(r) }, { s: 'resolve', k: 'result', keys: ['error'], ek: 'Error', ...ev0 })
    })

    it(`CF04 (守門) should return { error: <Error> } with useSync:true when the parent of the target is a file`, function() {
        let { r } = runFsFail('CF04')
        let res = r.out.res
        //R-FS-RESULT-01 規則1、6: error為說明字串或Error物件(捕捉之Error原樣, 規則5)
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, keys: res.keys, ek: res.error && res.error.k, ...ev(r) }, { s: 'return', k: 'result', keys: ['error'], ek: 'Error', ...ev0 })
    })

    it(`CF09 (守門) should resolve { error: <string> } (not reject) with useSync:false when fpTar is undefined`, function() {
        let { r } = runFsFail('CF09')
        let res = r.out.res
        //R-FS-RESULT-01 規則1、6: error為說明字串或Error物件; R-FS-INVALID-PATH-01: 無效路徑為固定說明字串(原為Node之TypeError物件), 不觸發reject
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, keys: res.keys, ek: res.error && res.error.k, ev: res.error && res.error.v, ...ev(r) }, { s: 'resolve', k: 'result', keys: ['error'], ek: 'string', ev: 'invalid fpTar: must be a non-empty string', ...ev0 })
    })

    it(`CF07 should resolve { error: 'null' } (truthy) and destroy the write stream when the injected read stream errors with null`, function() {
        let { r } = runFsFail('CF07')
        //R-FS-RESULT-01 規則5: error恆為truthy, 捕捉之null經_errToStr得'null'(原{ error: null })
        //R-FS-REJECT-01 規則6: 讀取流出錯即destroy兩端
        assert.strict.deepStrictEqual({ res: r.out.res, streams: r.out.streams, ...ev(r) },
            { res: { s: 'resolve', k: 'result', keys: ['error'], error: { k: 'string', v: 'null' } }, streams: [{ t: 'write', destroyed: true, fdClosed: true }], ...ev0 })
    })

    it(`CF10 should return a truthy string error with useSync:true when the injected fs.copyFileSync throws null, undefined or ''`, function() {
        let { r } = runFsFail('CF10')
        let o = r.out
        let pick = (x) => ({ s: x.s, keys: x.keys, ek: x.error && x.error.k, truthy: !!(x.error && x.error.v) })
        //R-FS-RESULT-01 規則5: error恆為truthy, null、undefined等非Error非字串之值經_errToStr轉字串(得'null'、'undefined')
        assert.strict.deepStrictEqual({ null: o.null, undefined: o.undefined, ...ev(r) }, {
            null: { s: 'return', k: 'result', keys: ['error'], error: { k: 'string', v: 'null' } },
            undefined: { s: 'return', k: 'result', keys: ['error'], error: { k: 'string', v: 'undefined' } },
            ...ev0,
        })
        //R-FS-RESULT-01 規則5: error恆為truthy(空字串亦不得為error之值)
        assert.strict.deepStrictEqual(pick(o.empty), { s: 'return', keys: ['error'], ek: 'string', truthy: true })
    })

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy, 另useSync:false之getter形), 對外與Core各一案(外審 opus F02; 斷言與規則句見itOptUnreadable: R-FS-RESULT-01 規則7)
    itOptUnreadable('fsCopyFile', 'resultAsync')
    itOptUnreadable('fsCopyFileCore', 'resultAsync')

})
