import fs from 'fs'
import assert from 'assert'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsIsFile from '../src/fsIsFile.mjs'
import fsIsFolder from '../src/fsIsFolder.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import { runFsFail, ev, ev0, itOptUnreadable } from './tools/fsFailRun.mjs'
import path from 'path'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


describe(`fsCopyFolder`, function() {

    let testSyncEmpty = async () => {
        let ms = []

        let fpSrc = './_test_fsCopyFolder_src'
        let fpTar = './_test_fsCopyFolder_tar'
        fsCreateFolder(fpSrc)
        fsDeleteFolder(fpTar)

        fsCreateFolder(`${fpSrc}/lay1/lay2`)
        fsCreateFolder(`${fpSrc}/lay1/lay2/lay3/lay4`)

        // fs.writeFileSync(`${fpSrc}/lay1/t1.txt`, 'abc', 'utf8')
        // fs.writeFileSync(`${fpSrc}/lay1/lay2/t2.txt`, 'def', 'utf8')
        // fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/t3.txt`, '中文', 'utf8')
        // fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/lay4/t4.txt`, '測 試', 'utf8')

        let rc = fsCopyFolder(fpSrc, fpTar)
        ms.push({ 'sync-empty-copy-folder': rc })

        let b1 = fsIsFolder(`${fpTar}/lay1/lay2/lay3`)
        ms.push({ 'sync-empty-is-folder-1': b1 })
        let b2 = fsIsFolder(`${fpTar}/lay1/lay2/lay3/lay4`)
        ms.push({ 'sync-empty-is-folder-2': b2 })
        let b3 = fsIsFile(`${fpTar}/lay1/lay2/lay3/t3.txt`)
        ms.push({ 'sync-empty-is-file-1': b3 })
        let b4 = fsIsFile(`${fpTar}/lay1/lay2/lay3/lay4/t4.txt`)
        ms.push({ 'sync-empty-is-file-2': b4 })

        fsDeleteFolder(fpSrc)
        fsDeleteFolder(fpTar)

        // console.log('ms', ms)
        return ms
    }

    let testSync = async () => {
        let ms = []

        let fpSrc = './_test_fsCopyFolder_src'
        let fpTar = './_test_fsCopyFolder_tar'
        fsCreateFolder(fpSrc)

        fsCreateFolder(`${fpSrc}/lay1/lay2`)
        fsCreateFolder(`${fpSrc}/lay1/lay2/lay3/lay4`)

        fs.writeFileSync(`${fpSrc}/lay1/t1.txt`, 'abc', 'utf8')
        fs.writeFileSync(`${fpSrc}/lay1/lay2/t2.txt`, 'def', 'utf8')
        fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/t3.txt`, '中文', 'utf8')
        fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/lay4/t4.txt`, '測 試', 'utf8')

        let rc = fsCopyFolder(fpSrc, fpTar)
        ms.push({ 'sync-copy-folder': rc })

        let b1 = fsIsFolder(`${fpTar}/lay1/lay2/lay3`)
        ms.push({ 'sync-is-folder-1': b1 })
        let b2 = fsIsFolder(`${fpTar}/lay1/lay2/lay3/lay4`)
        ms.push({ 'sync-is-folder-2': b2 })
        let b3 = fsIsFile(`${fpTar}/lay1/lay2/lay3/t3.txt`)
        ms.push({ 'sync-is-file-1': b3 })
        let b4 = fsIsFile(`${fpTar}/lay1/lay2/lay3/lay4/t4.txt`)
        ms.push({ 'sync-is-file-2': b4 })

        fsDeleteFolder(fpSrc)
        fsDeleteFolder(fpTar)

        // console.log('ms', ms)
        return ms
    }

    let testAsyncEmpty = async () => {
        let ms = []

        let fpSrc = './_test_fsCopyFolder_src'
        let fpTar = './_test_fsCopyFolder_tar'
        fsCreateFolder(fpSrc)

        fsCreateFolder(`${fpSrc}/lay1/lay2`)
        fsCreateFolder(`${fpSrc}/lay1/lay2/lay3/lay4`)

        // fs.writeFileSync(`${fpSrc}/lay1/t1.txt`, 'abc', 'utf8')
        // fs.writeFileSync(`${fpSrc}/lay1/lay2/t2.txt`, 'def', 'utf8')
        // fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/t3.txt`, '中文', 'utf8')
        // fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/lay4/t4.txt`, '測 試', 'utf8')

        await fsCopyFolder(fpSrc, fpTar, { useSync: false })
            .then((res) => {
                // console.log('res', res)
                ms.push({ 'async-empty-copy-folder': res })
            })
            .catch(() => {
                // console.log('err', err)
            })

        let b1 = fsIsFolder(`${fpTar}/lay1/lay2/lay3`)
        ms.push({ 'async-empty-is-folder-1': b1 })
        let b2 = fsIsFolder(`${fpTar}/lay1/lay2/lay3/lay4`)
        ms.push({ 'async-empty-is-folder-2': b2 })
        let b3 = fsIsFile(`${fpTar}/lay1/lay2/lay3/t3.txt`)
        ms.push({ 'async-empty-is-file-1': b3 })
        let b4 = fsIsFile(`${fpTar}/lay1/lay2/lay3/lay4/t4.txt`)
        ms.push({ 'async-empty-is-file-2': b4 })

        fsDeleteFolder(fpSrc)
        fsDeleteFolder(fpTar)

        // console.log('ms', ms)
        return ms
    }

    let testAsync = async () => {
        let ms = []

        let fpSrc = './_test_fsCopyFolder_src'
        let fpTar = './_test_fsCopyFolder_tar'
        fsCreateFolder(fpSrc)

        fsCreateFolder(`${fpSrc}/lay1/lay2`)
        fsCreateFolder(`${fpSrc}/lay1/lay2/lay3/lay4`)

        fs.writeFileSync(`${fpSrc}/lay1/t1.txt`, 'abc', 'utf8')
        fs.writeFileSync(`${fpSrc}/lay1/lay2/t2.txt`, 'def', 'utf8')
        fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/t3.txt`, '中文', 'utf8')
        fs.writeFileSync(`${fpSrc}/lay1/lay2/lay3/lay4/t4.txt`, '測 試', 'utf8')

        await fsCopyFolder(fpSrc, fpTar, { useSync: false })
            .then((res) => {
                // console.log('res', res)
                ms.push({ 'async-copy-folder': res })
            })
            .catch(() => {
                // console.log('err', err)
            })

        let b1 = fsIsFolder(`${fpTar}/lay1/lay2/lay3`)
        ms.push({ 'async-is-folder-1': b1 })
        let b2 = fsIsFolder(`${fpTar}/lay1/lay2/lay3/lay4`)
        ms.push({ 'async-is-folder-2': b2 })
        let b3 = fsIsFile(`${fpTar}/lay1/lay2/lay3/t3.txt`)
        ms.push({ 'async-is-file-1': b3 })
        let b4 = fsIsFile(`${fpTar}/lay1/lay2/lay3/lay4/t4.txt`)
        ms.push({ 'async-is-file-2': b4 })

        fsDeleteFolder(fpSrc)
        fsDeleteFolder(fpTar)

        // console.log('ms', ms)
        return ms
    }

    let test = async () => {
        let ms = []
        ms = [...ms, ...await testSyncEmpty()]
        ms = [...ms, ...await testSync()]
        ms = [...ms, ...await testAsyncEmpty()]
        ms = [...ms, ...await testAsync()]
        // console.log('ms', ms)
        return ms
    }
    // await test()
    //     .catch((err) => {
    //         console.log(err)
    //     })
    let ms = [
        {
            'sync-empty-copy-folder': { success: 'done: ./_test_fsCopyFolder_tar' }
        },
        { 'sync-empty-is-folder-1': true },
        { 'sync-empty-is-folder-2': true },
        { 'sync-empty-is-file-1': false },
        { 'sync-empty-is-file-2': false },
        { 'sync-copy-folder': { success: 'done: ./_test_fsCopyFolder_tar' } },
        { 'sync-is-folder-1': true },
        { 'sync-is-folder-2': true },
        { 'sync-is-file-1': true },
        { 'sync-is-file-2': true },
        {
            'async-empty-copy-folder': { success: 'done: ./_test_fsCopyFolder_tar' }
        },
        { 'async-empty-is-folder-1': true },
        { 'async-empty-is-folder-2': true },
        { 'async-empty-is-file-1': false },
        { 'async-empty-is-file-2': false },
        {
            'async-copy-folder': { success: 'done: ./_test_fsCopyFolder_tar' }
        },
        { 'async-is-folder-1': true },
        { 'async-is-folder-2': true },
        { 'async-is-file-1': true },
        { 'async-is-file-2': true }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


//fsCopyFolder之失敗案例: 每案於獨立子行程執行(test/tools/fsFailRunner.mjs之CD*), 夾具建於test/_tmp/fsFail-<案名>/並於案例結束刪除(先解除ACL拒絕、銷毀攔得之串流)
//  結果值經執行器之dv描述: { s: 'resolve'|'return'|'reject'|'syncThrow'|'pending', k }, 結果物件為{ k: 'result', keys, error: { k, v } }; 故可分辨回傳結果物件、reject與同步拋出, 及error為null/undefined
//  串流之釋放以opt.fs代理攔得之實例判定(destroyed、fd已關閉): 開啟中之fd不是active resource, process.getActiveResourcesInfo()分辨不出, 僅附帶斷言無殘留之FSReqCallback
//  串流狀態於各串流'close'後才取(執行器之closedState; 已關閉者即成立, 永不close者於防懸置上限後標closeTimeout而斷言失敗), 不以結果回傳後固定sleep猜fd何時關閉(R-TRACE-01 規則5: 以事件同步, 不以固定等待後檢查)
//  ev(r)、ev0: 子行程之未處理rejection與未捕捉例外及其期望(皆空); Windows專屬之真實觸發(ACL拒讀、拒列)於他平台skip
describe(`fsCopyFolder 失敗回報(R-FS-REJECT-01)`, function() {

    this.timeout(60000)

    let closed = { destroyed: true, fdClosed: true }

    it(`CD02 should destroy the read stream too (release its fd) when opening the write stream of a file fails (EISDIR)`, function() {
        let { r } = runFsFail('CD02')
        let res = r.out.res
        //R-FS-REJECT-01 規則6: 以pipe複製時讀取流或寫入流任一端出錯即destroy兩端(釋放檔案控制代碼)
        //R-FS-RESULT-01 規則1: 失敗回{ error }(Error物件)
        //R-PM-SETTLE-01 規則2: 不得產生unhandledRejection或uncaughtException(以下各案同)
        //目標之上層為檔案者於建立目標資料夾即失敗(CD02P, R-FS-MKDIR-CHK-01), 目標檔名為既有資料夾者於開串流前即回報(CD02Q, R-FS-STATEERR-01), 故以寫入流改開既有資料夾使其於兩端皆建立後失敗
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, ek: res.error && res.error.k, ev: res.error && res.error.v, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], ek: 'Error', ev: 'Error: operation failed (code EISDIR)', streams: [{ t: 'read', ...closed }, { t: 'write', ...closed }], active: [], ...ev0 })
    })

    it(`CD02P should return { error } with the code of creating the target folder (ENOTDIR) and open no stream when the parent of the target is a file`, function() {
        let { r } = runFsFail('CD02P')
        let res = r.out.res
        //R-FS-MKDIR-CHK-01: 目標資料夾建立失敗即回其原生錯誤之碼(原: 建立失敗被吞, 開串流後由寫入流報ENOENT), 不開任何串流
        //R-FS-ERRMSG-01: 原生錯誤改固定詞彙加錯誤碼
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, ek: res.error && res.error.k, ev: res.error && res.error.v, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], ek: 'Error', ev: 'Error: operation failed (code ENOTDIR)', streams: [], active: [], ...ev0 })
    })

    it(`CD02Q should return { error } with the code EISDIR and open no stream when the target file name is an existing folder`, function() {
        let { r } = runFsFail('CD02Q')
        let res = r.out.res
        //R-FS-STATEERR-01: 目標內同名者為資料夾時回帶EISDIR之Error, 開啟寫入流之前即回報
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, error: res.error, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], error: { k: 'Error', v: 'Error: operation failed (code EISDIR)', code: 'EISDIR' }, streams: [], active: [], ...ev0 })
    })

    it(`CD10 should destroy the read stream (release its fd) when creating the write stream throws synchronously (the injected createWriteStream throws)`, function() {
        let { r } = runFsFail('CD10')
        let res = r.out.res
        //R-FS-REJECT-01 規則6: 讀取流或寫入流任一端出錯即destroy兩端(釋放檔案控制代碼); 寫入流建構子同步拋錯時, 已建立之讀取流亦須銷毀
        //R-FS-RESULT-01 規則1: 失敗回{ error }(Error物件), 不觸發reject
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, ek: res.error && res.error.k, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], ek: 'Error', streams: [{ t: 'read', ...closed }], active: [], ...ev0 })
    })

    it(`CD07 should destroy the write stream too (release its fd) when reading a file in the source folder is denied`, function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let { r } = runFsFail('CD07')
        let res = r.out.res
        //R-FS-REJECT-01 規則6: 讀取流出錯即destroy兩端(釋放寫入流之檔案控制代碼)
        //R-FS-ERRMSG-01(W-23): 原生錯誤(EPERM)之結果物件error為新建之Error, message為固定詞彙'operation failed (code EPERM)'(String(err)即'Error: operation failed (code EPERM)'), 不帶路徑
        assert.strict.deepStrictEqual({ s: res.s, keys: res.keys, msg: res.error && res.error.v, streams: r.out.streams, active: r.out.active, ...ev(r) },
            { s: 'resolve', keys: ['error'], msg: 'Error: operation failed (code EPERM)', streams: [{ t: 'read', ...closed }, { t: 'write', ...closed }], active: [], ...ev0 })
    })

    it(`CD04 should resolve { error } (not reject) with useSync:false when opt.fs.lstatSync throws in the pre-check`, function() {
        let { r } = runFsFail('CD04')
        //R-FS-REJECT-01 規則2: 前置檢查不得拋出, 回傳結果物件者為{ error }, 不觸發reject
        //R-FS-STATE-01: 讀不到來源之狀態者回該錯誤(無code之Error原樣), 不當成不存在
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'resolve', k: 'result', keys: ['error'], error: { k: 'Error', v: 'Error: lstat boom' } }, ...ev0 })
    })

    it(`CD06 should return { error } (not throw synchronously) with useSync:true when opt.fs.lstatSync throws in the pre-check`, function() {
        let { r } = runFsFail('CD06')
        //R-FS-REJECT-01 規則2: 不得同步拋出, 回傳結果物件者為{ error }; 錯誤同CD04(R-FS-STATE-01)
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'return', k: 'result', keys: ['error'], error: { k: 'Error', v: 'Error: lstat boom' } }, ...ev0 })
    })

})


describe(`fsCopyFolder 結果物件(R-FS-RESULT-01)`, function() {

    this.timeout(60000)

    it(`CD01 (守門) should resolve { error: <Error with the code ENOENT> } with useSync:false when the source does not exist`, function() {
        let { r } = runFsFail('CD01')
        //R-FS-RESULT-01 規則1、6: 所有出口回{ success }或{ error }, error為說明字串或Error物件
        //R-FS-STATEERR-01: 來源不存在為帶ENOENT之Error, 訊息為固定之'invalid fpSrc: must be an existing folder'(以invalid起頭, 不帶路徑與輸入值)
        assert.strict.deepStrictEqual({ res: r.out.res, noPath: !r.out.res.error.v.includes(r.out.p), ...ev(r) }, { res: { s: 'resolve', k: 'result', keys: ['error'], error: { k: 'Error', v: 'Error: invalid fpSrc: must be an existing folder', code: 'ENOENT' } }, noPath: true, ...ev0 })
    })

    it(`CD03 (守門) should return { error: <Error> } with useSync:true when the parent of the target is a file`, function() {
        let { r } = runFsFail('CD03')
        let res = r.out.res
        //R-FS-RESULT-01 規則1、6: error為說明字串或Error物件(捕捉之Error原樣, 規則5)
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, keys: res.keys, ek: res.error && res.error.k, ...ev(r) }, { s: 'return', k: 'result', keys: ['error'], ek: 'Error', ...ev0 })
    })

    it(`CD05 (守門) should resolve { error: <Error> } with useSync:false when listing the source folder is denied`, function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let { r } = runFsFail('CD05')
        let res = r.out.res
        //R-FS-RESULT-01 規則1、6: error為說明字串或Error物件; R-FS-ERRMSG-01(W-23): 捕捉之原生錯誤(EPERM)為新建之Error, message為固定詞彙'operation failed (code EPERM)'(String(err)即'Error: operation failed (code EPERM)'), 不帶路徑
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, keys: res.keys, msg: res.error && res.error.v, ...ev(r) }, { s: 'resolve', k: 'result', keys: ['error'], msg: 'Error: operation failed (code EPERM)', ...ev0 })
    })

    it(`CD08 should resolve { error: 'null' } (truthy) and destroy the write stream when the injected read stream errors with null`, function() {
        let { r } = runFsFail('CD08')
        //R-FS-RESULT-01 規則5: error恆為truthy, 捕捉之null經_errToStr得'null'(原{ error: null })
        //R-FS-REJECT-01 規則6: 讀取流出錯即destroy兩端
        assert.strict.deepStrictEqual({ res: r.out.res, streams: r.out.streams, ...ev(r) },
            { res: { s: 'resolve', k: 'result', keys: ['error'], error: { k: 'string', v: 'null' } }, streams: [{ t: 'write', destroyed: true, fdClosed: true }], ...ev0 })
    })

    it(`CD09 should return a truthy string error with useSync:true when the injected fs.readdirSync throws null or undefined`, function() {
        let { r } = runFsFail('CD09')
        //R-FS-RESULT-01 規則5: error恆為truthy, null、undefined等非Error非字串之值經_errToStr轉字串
        assert.strict.deepStrictEqual({ null: r.out.null, undefined: r.out.undefined, ...ev(r) }, {
            null: { s: 'return', k: 'result', keys: ['error'], error: { k: 'string', v: 'null' } },
            undefined: { s: 'return', k: 'result', keys: ['error'], error: { k: 'string', v: 'undefined' } },
            ...ev0,
        })
    })

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy, 另useSync:false之getter形), 對外與Core各一案(外審 opus F02; 斷言與規則句見itOptUnreadable: R-FS-RESULT-01 規則7)
    itOptUnreadable('fsCopyFolder', 'resultAsync')
    itOptUnreadable('fsCopyFolderCore', 'resultAsync')

})


describe(`fsCopyFolder opt.funSkip (排程第895項B8)`, function() {

    let fd = './test/_tmp/fsCopyFolderSkip'
    let src = `${fd}/src`

    let list = (d) => {
        let out = []
        let walk = (p, rel) => {
            for (let n of fs.readdirSync(p).sort()) {
                let fp = `${p}/${n}`
                let r = rel === '' ? n : `${rel}/${n}`
                if (fs.statSync(fp).isDirectory()) {
                    out.push(`${r}/`)
                    walk(fp, r)
                }
                else {
                    out.push(r)
                }
            }
        }
        walk(d, '')
        return out
    }

    beforeEach(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        for (let f of ['a.txt', 'keep/b.txt', 'node_modules/m/x.js', '.git/HEAD', 'keep/node_modules/y.js']) {
            fs.mkdirSync(path.dirname(`${src}/${f}`), { recursive: true })
            fs.writeFileSync(`${src}/${f}`, f)
        }
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    let skipNames = (rel) => rel.split('/').some((s) => s === 'node_modules' || s === '.git')
    let want = ['a.txt', 'keep/', 'keep/b.txt']

    for (let useSync of [true, false]) {

        it(`should not copy or enter skipped entries, calling once per entry (useSync=${useSync})`, async function() {
            let calls = []
            let r = await fsCopyFolder(src, `${fd}/tar`, {
                useSync,
                funSkip: (rel, fpSrc, info) => {
                    calls.push([rel, path.resolve(fpSrc) === path.resolve(src, rel), info.isFolder])
                    return skipNames(rel)
                }
            })
            assert.strict.deepStrictEqual(r, { success: `done: ${fd}/tar` })
            assert.strict.deepStrictEqual(list(`${fd}/tar`), want)
            let rels = calls.map((c) => c[0]).sort()
            assert.strict.deepStrictEqual(rels, ['.git', 'a.txt', 'keep', 'keep/b.txt', 'keep/node_modules', 'node_modules'])
            assert.strict.ok(calls.every((c) => c[1]))
            assert.strict.deepStrictEqual(calls.find((c) => c[0] === 'keep')[2], true)
            assert.strict.deepStrictEqual(calls.find((c) => c[0] === 'a.txt')[2], false)
        })

        it(`should copy a link-containing subtree only when it is skipped (useSync=${useSync})`, async function() {
            let jt = path.resolve(`${fd}/outside`)
            fs.mkdirSync(jt, { recursive: true })
            fs.writeFileSync(`${jt}/z.txt`, 'z')
            fs.symlinkSync(jt, path.resolve(`${src}/node_modules/lk`), 'junction')
            let r = await fsCopyFolder(src, `${fd}/tar`, { useSync })
            assert.strict.deepStrictEqual(r, { error: stateErr('invalid fpSrc: must not contain a link', 'EINVAL') })
            assert.strict.deepStrictEqual(fs.existsSync(`${fd}/tar`), false)
            let r2 = await fsCopyFolder(src, `${fd}/tar`, { useSync, funSkip: skipNames })
            assert.strict.deepStrictEqual(r2, { success: `done: ${fd}/tar` })
            assert.strict.deepStrictEqual(list(`${fd}/tar`), want)
        })

        it(`should allow a target inside a skipped subtree of the source, without recursing into itself (useSync=${useSync})`, async function() {
            let tar = `${src}/tmp/inst/p0`
            let noSkip = await fsCopyFolder(src, tar, { useSync })
            assert.strict.deepStrictEqual(noSkip, { error: stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL') })
            assert.strict.deepStrictEqual(fs.existsSync(`${src}/tmp`), false)
            let funSkip = (rel) => skipNames(rel) || rel === 'tmp/inst' || rel.startsWith('tmp/inst/')
            let r = await fsCopyFolder(src, tar, { useSync, funSkip })
            assert.strict.deepStrictEqual(r, { success: `done: ${tar}` })
            assert.strict.deepStrictEqual(list(tar), ['a.txt', 'keep/', 'keep/b.txt', 'tmp/'])
            //目標已存在(再次複製)亦同
            let r2 = await fsCopyFolder(src, tar, { useSync, funSkip })
            assert.strict.deepStrictEqual(r2, { success: `done: ${tar}` })
            assert.strict.deepStrictEqual(list(tar), ['a.txt', 'keep/', 'keep/b.txt', 'tmp/'])
        })

        it(`should keep rejecting overlap that funSkip does not cover (useSync=${useSync})`, async function() {
            let MSG = { error: stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL') }
            assert.strict.deepStrictEqual(await fsCopyFolder(src, `${src}/x/y`, { useSync, funSkip: skipNames }), MSG)
            assert.strict.deepStrictEqual(await fsCopyFolder(src, src, { useSync, funSkip: () => true }), MSG)
            assert.strict.deepStrictEqual(await fsCopyFolder(src, fd, { useSync, funSkip: () => true }), MSG)
            assert.strict.deepStrictEqual(fs.existsSync(`${src}/x`), false)
        })

        it(`should fail closed when funSkip is invalid, throws or returns a non-boolean (useSync=${useSync})`, async function() {
            for (let funSkip of ['x', 1, {}]) {
                assert.strict.deepStrictEqual(await fsCopyFolder(src, `${fd}/tar`, { useSync, funSkip }), { error: 'invalid opt.funSkip: must be a function' })
            }
            for (let funSkip of [async () => true, () => 'yes', () => 1, function*() {}]) {
                assert.strict.deepStrictEqual(await fsCopyFolder(src, `${fd}/tar`, { useSync, funSkip }), { error: 'invalid opt.funSkip: must return a boolean' })
            }
            let e = new Error('boom')
            let r = await fsCopyFolder(src, `${fd}/tar`, {
                useSync,
                funSkip: () => {
                    throw e
                }
            })
            assert.strict.ok(r.error === e)
            assert.strict.deepStrictEqual(fs.existsSync(`${fd}/tar`), false) //事前走訪即失敗, 未寫入
            let r2 = await fsCopyFolder(src, `${fd}/tar`, { useSync, funSkip: () => undefined })
            assert.strict.ok(r2.success)
        })

    }

    //走訪中以檔案識別碼認出目標本身: 注入之fs無realpathSync.native而保留呼叫端寫法, 目標之寫法與實際名稱大小寫不同時, 前綴比對認不出, 仍不得複製進自己(Windows大小寫不分之檔案系統)
    it(`should never descend into the target itself even when the prefix spelling differs`, function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        fs.mkdirSync(`${src}/work`, { recursive: true })
        let rp = (p) => {
            fs.statSync(p)
            return path.resolve(p)
        }
        let cfs = { ...fs, statSync: fs.statSync, lstatSync: fs.lstatSync, realpathSync: rp }
        let calls = 0
        let funSkip = (rel) => {
            if (++calls > 100) {
                throw new Error('recursion into the target') //防線失效時以此中止, 免長路徑遞迴
            }
            return skipNames(rel) || rel === 'WORK/inst'
        }
        let r = fsCopyFolderCore(src, `${src}/WORK/inst`, { fs: cfs, path, funSkip })
        assert.strict.deepStrictEqual(r, { success: `done: ${src}/WORK/inst` })
        assert.strict.deepStrictEqual(list(`${src}/work/inst`), ['a.txt', 'keep/', 'keep/b.txt', 'work/'])
    })

    it(`should keep the previous behaviour without funSkip`, function() {
        for (let funSkip of [undefined, null]) {
            fs.rmSync(`${fd}/tar`, { recursive: true, force: true })
            assert.strict.deepStrictEqual(fsCopyFolder(src, `${fd}/tar`, { funSkip }), { success: `done: ${fd}/tar` })
            assert.strict.ok(fs.existsSync(`${fd}/tar/node_modules/m/x.js`))
        }
    })

})


describe(`fsCopyFolder opt.funSkip目標在來源之內之防線 (排程第895項外審)`, function() {

    let fd = './test/_tmp/fsCopyFolderSkipGuard'
    let src = `${fd}/src`
    let MSG = { error: stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL') }
    let unlink = () => {
        try {
            if (fs.lstatSync(`${src}/work`).isSymbolicLink()) {
                fs.unlinkSync(`${src}/work`)
            }
        }
        catch (err) {}
    }

    beforeEach(function() {
        unlink()
        fs.rmSync(fd, { recursive: true, force: true })
        for (let f of ['a.txt', 'keep/b.txt', 'out']) {
            fs.mkdirSync(path.dirname(`${src}/${f}`), { recursive: true })
            fs.writeFileSync(`${src}/${f}`, f)
        }
    })

    after(function() {
        unlink()
        fs.rmSync(fd, { recursive: true, force: true })
    })

    for (let useSync of [true, false]) {

        it(`should reject a target that is an ordinary source file before walking the source, with or without opt.funSkip skipping it (useSync=${useSync})`, async function() {
            let MSG_KIND = { error: stateErr('invalid fpTar: must be a folder or not exist', 'ENOTDIR') }
            let seen = []
            let r = await fsCopyFolder(src, `${src}/out`, {
                useSync,
                funSkip: (rel, fp, { isFolder }) => {
                    seen.push([rel, isFolder])
                    return rel === 'out' && isFolder
                }
            })
            assert.strict.deepStrictEqual(r, MSG_KIND) //目標為既存之一般檔: 走訪來源之前即回報目標之種類(R-FS-STATEERR-01), 不呼叫opt.funSkip
            assert.strict.deepStrictEqual(seen, [])
            let r2 = await fsCopyFolder(src, `${src}/out`, { useSync, funSkip: (rel) => rel === 'out' })
            assert.strict.deepStrictEqual(r2, MSG_KIND) //排除該檔者亦不放行
            assert.strict.deepStrictEqual(fs.readFileSync(`${src}/out`, 'utf8'), 'out')
        })

        it(`should stop when the target root is swapped for a link during the copy (useSync=${useSync})`, async function() {
            let swapped = false
            let swap = () => {
                if (swapped) {
                    return
                }
                swapped = true
                fs.renameSync(`${src}/work`, `${fd}/moved`)
                fs.symlinkSync(path.resolve(`${src}/keep`), path.resolve(`${src}/work`), 'junction')
            }
            let made = 0
            let cfs = {
                ...fs,
                statSync: fs.statSync,
                lstatSync: fs.lstatSync,
                realpathSync: fs.realpathSync,
                mkdirSync: (...a) => {
                    if (++made > 20) {
                        throw new Error('recursion into the source') //防線失效時以此中止
                    }
                    return fs.mkdirSync(...a)
                },
                copyFileSync: (...a) => {
                    fs.copyFileSync(...a)
                    swap()
                },
                createReadStream: (...a) => {
                    swap()
                    return fs.createReadStream(...a)
                },
            }
            let r = await fsCopyFolderCore(src, `${src}/work`, { fs: cfs, path, useSync, funSkip: (rel) => rel === 'work' || rel === 'out' })
            assert.strict.deepStrictEqual([swapped, r], [true, MSG])
            assert.strict.deepStrictEqual(fs.existsSync(`${src}/keep/keep`), false)
        })

        //補案(ws1043b mutcheck M060): 換成連結發生於寫某檔之前、而其前一步不是建資料夾者, 檔案之步驟亦須核對目標根仍為同一資料夾(上一案於建資料夾之步驟即被擋)
        it(`should stop before writing a file when the target root is swapped for a link right before it (useSync=${useSync})`, async function() {
            let armed = false
            let swapped = false
            let made = 0
            let cfs = {
                ...fs,
                statSync: fs.statSync,
                realpathSync: fs.realpathSync,
                mkdirSync: (p, ...a) => {
                    if (++made > 20) {
                        throw new Error('recursion into the source') //防線失效時以此中止
                    }
                    let r = fs.mkdirSync(p, ...a)
                    if (path.resolve(String(p)) === path.resolve(`${src}/work/keep`)) {
                        armed = true //目標之keep已建立(走訪中): 其後走訪之來源項目為keep/b.txt、out
                    }
                    return r
                },
                lstatSync: (p, ...a) => {
                    if (armed && !swapped && path.resolve(String(p)) === path.resolve(`${src}/out`)) {
                        //他行程之改動(真實檔案操作): 走訪到來源之out(檔案)時, 目標根換成指向keep之連結
                        swapped = true
                        fs.renameSync(`${src}/work`, `${fd}/moved`)
                        fs.symlinkSync(path.resolve(`${src}/keep`), path.resolve(`${src}/work`), 'junction')
                    }
                    return fs.lstatSync(p, ...a)
                },
            }
            let r = await fsCopyFolderCore(src, `${src}/work`, { fs: cfs, path, useSync, funSkip: (rel) => rel === 'work' })
            assert.strict.deepStrictEqual([swapped, r], [true, MSG])
            assert.strict.deepStrictEqual(fs.existsSync(`${src}/keep/out`), false)
        })

        it(`should create the target with the same normalised path the overlap check used (useSync=${useSync})`, async function() {
            let tar = `${src}/work/x/../inst`
            fs.mkdirSync(`${src}/work/x`, { recursive: true }) //'..'之前之各段須存在: 非Windows之系統到達不了者拒收(R-FS-OVERLAP-01規則6, 案見fsUpSeg.test.mjs)
            let made = []
            let cfs = {
                ...fs,
                statSync: fs.statSync,
                lstatSync: fs.lstatSync,
                realpathSync: fs.realpathSync,
                mkdirSync: (p, o) => {
                    made.push(p)
                    return fs.mkdirSync(p, o)
                },
            }
            let r = await fsCopyFolderCore(src, tar, { fs: cfs, path, useSync, funSkip: (rel) => rel === 'work' })
            assert.strict.deepStrictEqual(r, { success: `done: ${tar}` })
            assert.strict.deepStrictEqual(made[0], path.resolve(tar))
            assert.strict.deepStrictEqual(made.some((p) => String(p).includes('..')), false)
        })

    }

})
