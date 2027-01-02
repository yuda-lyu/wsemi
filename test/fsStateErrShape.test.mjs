import assert from 'assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { makeLink, rmLink, removeSandbox, snapshot } from './tools/linkSandbox.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'
import { nativeErr, faultFs } from './tools/fsFaultKit.mjs'
import { scanSource, scanDir } from './tools/fsStateMsgScan.mjs'


//檔案函數之失敗以error.code分辨原因(規則R-FS-STATEERR-01、R-FS-MKDIR-CHK-01), 以實體檔案系統驗; 狀態不合為帶code之Error, 引數無效為說明字串
//  夾具在test/_tmp/fsStateErrShape之下, 每案重建, after清除(linkSandbox.removeSandbox); 不連網(globalThis.fetch換替身並計次)
let fdBase = path.resolve('./test/_tmp/fsStateErrShape')
let J = (...a) => path.join(fdBase, ...a)


//build, 重建夾具: 來源檔src.txt、非空來源夾src、空來源夾empty、檔案f.txt、資料夾d(內有x.txt)、指向d之連結ld、懸空連結dg、互相指向之連結m1與m2
let build = () => {
    removeSandbox(fdBase)
    fs.mkdirSync(J('src'), { recursive: true })
    fs.writeFileSync(J('src', 'a.txt'), 'a')
    fs.writeFileSync(J('src.txt'), 's')
    fs.mkdirSync(J('empty'))
    fs.writeFileSync(J('f.txt'), 'f')
    fs.mkdirSync(J('d'))
    fs.writeFileSync(J('d', 'x.txt'), 'x')
    makeLink(J('d'), J('ld'))
    fs.mkdirSync(J('gone'))
    makeLink(J('gone'), J('dg'))
    fs.rmdirSync(J('gone'))
    makeLink(J('m2'), J('m1'))
    makeLink(J('m1'), J('m2'))
}


//outcome, 執行並取其失敗: 結果物件型回{ code, shape, cause }, reject型回{ code, shape }(reject值為Error者取code, 為說明字串者取其'(code X)'), 成功回{ code: null }
let outcome = async (run) => {
    let r = null
    try {
        r = await run()
    }
    catch (err) {
        let m = /\(code ([A-Za-z0-9_]+)\)/.exec(err instanceof Error ? err.message : String(err))
        return { code: err instanceof Error && err.code !== undefined ? err.code : (m ? m[1] : `no code: ${String(err)}`), shape: errShape(err) }
    }
    if (!r || r.error === undefined) {
        return { code: null }
    }
    return { code: r.error instanceof Error ? r.error.code : `no code: ${String(r.error)}`, shape: errShape(r.error), cause: r.cause }
}


//FUNS, 會自動建立上層資料夾之對外函數: [函數名, 新項目之名稱, 引數(新項目之路徑t), 其他]
//  own為true者以新項目本身為須建立之資料夾, 其餘以其上層; reject為true者以Promise reject回報; sync為true者另驗opt.useSync之兩種模式; overlap為true者先做重疊判定(取實際位置)
//  noOpt為true者其對外函數沒有opt
let FUNS = [
    ['fsWriteText', 'n.txt', (t) => [t, 'x'], {}],
    ['fsWriteJson', 'n.json', (t) => [t, { a: 1 }], {}],
    ['fsWriteTextAtomic', 'n.txt', (t) => [t, 'x'], {}],
    ['fsWriteBufferAtomic', 'n.bin', (t) => [t, new Uint8Array([1])], {}],
    ['fsCreateFile', 'n.txt', (t) => [t, 'x'], {}],
    ['fsAppendLine', 'n.txt', (t) => [t, 'x'], {}],
    ['fsCopyFile', 'n.txt', (t) => [J('src.txt'), t], { sync: true }],
    ['fsCopyFileSafe', 'n.txt', (t) => [J('src.txt'), t], {}],
    ['fsMergeFiles', 'n.bin', (t) => [[J('src.txt')], t], { reject: true }],
    ['fsDownloadFile', 'n.bin', (t) => ['http://127.0.0.1:9/x', t], { reject: true, noOpt: true }],
    ['fsRenameFile', 'n.txt', (t) => [J('src.txt'), t], {}],
    ['fsRenameFileSafe', 'n.txt', (t) => [J('src.txt'), t], {}],
    ['fsRenameFolder', 'n', (t) => [J('src'), t], {}],
    ['fsRenameFolderSafe', 'n', (t) => [J('src'), t], { overlap: true }],
    ['fsCreateFolder', 'n', (t) => [t], { own: true }],
    ['fsCleanFolder', 'n', (t) => [t], { own: true }],
    ['fsCopyFolder', 'n', (t) => [J('src'), t], { own: true, sync: true, overlap: true }],
    ['fsCopyFolderSafe', 'n', (t) => [J('src'), t], { overlap: true }],
    ['fsSyncFolder', 'n', (t) => [J('src'), t], { own: true, reject: true, overlap: true }],
]


//w, 上列各函數與其Core(依名稱載入src之同名檔), 另含不建立上層資料夾之刪除類
let w = {}
for (let name of [...FUNS.map((v) => v[0]), 'fsDeleteFile', 'fsDeleteFolder', 'fsDeleteFileSafe', 'fsDeleteFolderSafe']) {
    for (let k of [name, `${name}Core`]) {
        w[k] = (await import(`../src/${k}.mjs`)).default
    }
}


//waysOf, 一個函數之全部呼叫方式: 對外函數與Core, 有opt.useSync者(o.sync)各兩種模式; 回傳[說明, (引數陣列, opt) => 執行]
let waysOf = (name, o = {}) => {
    let rs = []
    let deps = { fs, path, crypto, Readable, pipeline }
    for (let useSync of o.sync ? [true, false] : [undefined]) {
        let more = useSync === undefined ? {} : { useSync }
        let tail = useSync === undefined ? '' : ` useSync ${useSync}`
        rs.push([name + tail, (args, opt) => (o.noOpt ? w[name](...args) : w[name](...args, { ...more, ...opt }))])
        rs.push([`${name}Core` + tail, (args, opt) => w[`${name}Core`](...args, { ...deps, ...more, ...opt })])
    }
    return rs
}


//callsOf, FUNS之一列之全部呼叫方式; 回傳[說明, (新項目之路徑t, opt) => 執行]
let callsOf = ([name, , args, o]) => waysOf(name, o).map(([title, call]) => [title, (t, opt) => call(args(t), opt)])


//checkFail, 以全部呼叫方式執行而失敗: 各方式之error形狀皆為want, 診斷出口nLog次(狀態不合為0次而沒有cause, 系統錯誤為1次而有cause), 夾具未變
let checkFail = async (name, args, want, { nLog = 0, opt = {}, ...o } = {}) => {
    let old = snapshot(fdBase)
    for (let [title, call] of waysOf(name, o)) {
        let logs = []
        let r = await outcome(() => call(args, { ...opt, funLog: (label, safe) => logs.push(safe.errCode) }))
        assert.deepEqual([r.shape, logs.length, r.cause !== undefined], [want, nLog, nLog > 0], title)
        assert.deepEqual(snapshot(fdBase), old, title)
    }
}


describe(`fsStateErrShape`, function() {

    let fetchOld = null
    let nFetch = 0

    before(function() {
        fetchOld = globalThis.fetch
        globalThis.fetch = () => {
            nFetch++
            return Promise.reject(new Error('fetch is not allowed in this test'))
        }
    })

    beforeEach(function() {
        build()
    })

    after(function() {
        globalThis.fetch = fetchOld
        removeSandbox(fdBase)
    })

    describe(`上層路徑中有一段是檔案: 一律ENOTDIR(EEXIST只表示新路徑本身之名稱已被占用)`, function() {

        for (let row of FUNS) {
            let [name, leaf, , o] = row
            for (let [where, fd] of [['the parent is a file', 'f.txt'], ['the parent of the parent is a file', 'f.txt/x']]) {
                it(`${name}, ${where}: ENOTDIR in every way of calling; nothing changed${o.reject ? '' : '; the cause and the diagnostics keep the system code'}`, async function() {
                    let t = J(...fd.split('/'), leaf)

                    //sys, 系統對「須建立之資料夾」之錯誤碼(直接以node:fs取得)
                    let sys = null
                    try {
                        fs.mkdirSync(o.own ? t : path.dirname(t), { recursive: true })
                    }
                    catch (err) {
                        sys = err.code
                    }
                    assert.ok(['EEXIST', 'ENOTDIR'].includes(sys), `system code ${sys}`)

                    let old = snapshot(fdBase)
                    for (let [title, call] of callsOf(row)) {
                        let logs = []
                        let r = await outcome(() => call(t, { funLog: (label, safe) => logs.push(safe.errCode) }))
                        assert.equal(r.code, 'ENOTDIR', title)
                        if (!o.reject) {
                            assert.deepEqual([r.shape, r.cause && r.cause.code, logs], [sysShape('ENOTDIR'), sys, [sys]], title)
                        }
                        assert.deepEqual(snapshot(fdBase), old, title)
                    }
                    assert.equal(nFetch, 0)
                })
            }
        }

        it(`the table has both the direct case where the system code is EEXIST and ${FUNS.length} functions`, function() {
            //鑑別前提: 以檔案本身為須建立之資料夾時系統回EEXIST(改碼之對象)
            assert.throws(() => fs.mkdirSync(J('f.txt'), { recursive: true }), { code: 'EEXIST' })
            assert.equal(FUNS.length, 19)
        })

        it(`a caller that takes another name while the code is EEXIST stops at the first try`, function() {
            for (let run of [
                (i) => w.fsRenameFile(J('src.txt'), J('f.txt', `n-${i}.txt`)),
                (i) => w.fsWriteText(J('f.txt', `n-${i}.txt`), 'x'),
                (i) => w.fsCopyFileSafe(J('src.txt'), J('f.txt', `n-${i}.txt`)),
            ]) {
                let n = 0
                for (let i = 0; i < 5; i++) {
                    n++
                    let r = run(i)
                    if (!r.error || r.error.code !== 'EEXIST') {
                        break
                    }
                }
                assert.equal(n, 1)
            }
        })

        it(`fsCopyFolder and fsSyncFolder with an empty source and a missing target create nothing and succeed, also below a file`, async function() {
            let old = snapshot(fdBase)
            let t = J('f.txt', 'n')
            for (let useSync of [true, false]) {
                assert.equal((await w.fsCopyFolder(J('empty'), t, { useSync })).error, undefined)
            }
            await w.fsSyncFolder(J('empty'), t)
            assert.deepEqual(snapshot(fdBase), old)
        })

    })

    describe(`上層為懸空或互相指向之連結: 不自行判定, 代碼即系統結果`, function() {

        //PARENTS, [說明, 上層, 期望代碼(依函數)]
        let PARENTS = [
            ['a broken link', 'dg', () => 'ENOENT'],
            ['a folder below a broken link', 'dg/x', () => 'ENOENT'],
            ['one of two links pointing at each other', 'm1', (name) => (['fsCreateFolder', 'fsCleanFolder'].includes(name) ? 'ENOENT' : 'ELOOP')],
            ['a folder below such a link', 'm1/x', (name, o) => (o.overlap ? 'ELOOP' : 'ENOENT')],
        ]

        for (let row of FUNS) {
            let [name, leaf, , o] = row
            it(`${name}: ${PARENTS.map(([what, , code]) => `${what} ${code(name, o)}`).join(', ')}; nothing changed`, async function() {
                if (process.platform !== 'win32') {
                    this.skip() //代碼為Windows之目錄連結之系統結果
                }
                //鑑別前提: 夾具確為懸空與互相指向之連結
                assert.equal(fs.lstatSync(J('dg')).isSymbolicLink(), true)
                assert.throws(() => fs.statSync(J('dg')), { code: 'ENOENT' })
                assert.throws(() => fs.statSync(J('m1')), { code: 'ELOOP' })
                let old = snapshot(fdBase)
                for (let [what, fd, code] of PARENTS) {
                    for (let [title, call] of callsOf(row)) {
                        let r = await outcome(() => call(J(...fd.split('/'), leaf), {}))
                        assert.equal(r.code, code(name, o), `${title}, ${what}`)
                        assert.deepEqual(snapshot(fdBase), old, `${title}, ${what}`)
                    }
                }
                assert.equal(nFetch, 0)
            })
        }

    })

    describe(`fsCopyFolder之目標在來源之內而被opt.funSkip排除: 複製前先建立目標, 建不成者依原因回報(R-FS-STATEERR-01)`, function() {

        for (let useSync of [true, false]) {

            it(`the target can not be created (useSync ${useSync}): a system error keeps its code, an injected Error without a code is returned as is, a file at the target gives the fixed message of the overlap; nothing is copied`, async function() {
                let t = J('src', 'out')
                let e = new Error('injected')
                let run = (err) => {
                    let mkdirSync = (fd, ...a) => {
                        if (err !== null && path.resolve(fd) === t) {
                            throw err
                        }
                        return fs.mkdirSync(fd, ...a)
                    }
                    return outcome(() => w.fsCopyFolderCore(J('src'), t, { fs: { ...fs, mkdirSync }, path, useSync, funSkip: (rel) => rel === 'out' }))
                }
                let old = snapshot(fdBase)
                let r1 = await run(Object.assign(new Error('EPERM: x'), { code: 'EPERM' }))
                assert.deepEqual([r1.shape, r1.cause.code], [sysShape('EPERM'), 'EPERM'])
                let r2 = await run(e)
                assert.deepEqual(r2.shape, ['Error', 'injected', null])
                assert.deepEqual(snapshot(fdBase), old)

                //對照: 不拋錯者成功
                assert.deepEqual(await run(null), { code: null })
                assert.deepEqual(snapshot(t), ['f a.txt=a'])

                //目標為檔案: 不是資料夾
                fs.rmSync(t, { recursive: true })
                fs.writeFileSync(t, 'o')
                assert.deepEqual((await run(null)).shape, stateShape('invalid fpTar: must be a folder or not exist', 'ENOTDIR'))
                assert.equal(fs.readFileSync(t, 'utf8'), 'o')

                //目標未被排除: 重疊
                fs.rmSync(t)
                let r4 = await outcome(() => w.fsCopyFolderCore(J('src'), t, { fs, path, useSync, funSkip: () => false }))
                assert.deepEqual(r4.shape, stateShape('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL'))
            })

            it(`the target becomes a file just before it is created (useSync ${useSync}): the fixed message of the overlap with EINVAL; an injected TypeError is returned as is`, async function() {
                let t = J('src', 'out')
                let run = (mkdirSync) => outcome(() => w.fsCopyFolderCore(J('src'), t, { fs: { ...fs, mkdirSync }, path, useSync, funSkip: (rel) => rel === 'out' }))
                let r1 = await run((fd, ...a) => {
                    fs.writeFileSync(t, 'o')
                    return fs.mkdirSync(fd, ...a)
                })
                assert.deepEqual([r1.shape, r1.cause], [stateShape('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL'), undefined])
                assert.equal(fs.readFileSync(t, 'utf8'), 'o')
                fs.rmSync(t)
                let e = new TypeError('injected')
                let r2 = await w.fsCopyFolderCore(J('src'), t, {
                    fs: {
                        ...fs,
                        mkdirSync: () => {
                            throw e
                        }
                    },
                    path,
                    useSync,
                    funSkip: (rel) => rel === 'out'
                })
                assert.equal(r2.error, e)
            })

            it(`the created target has no file id (useSync ${useSync}): it can not be recognized while the source is walked, so nothing is copied and the overlap is reported with EINVAL`, async function() {
                let t = J('src', 'out')
                let run = (ino) => outcome(() => w.fsCopyFolderCore(J('src'), t, {
                    fs: {
                        ...fs,
                        statSync: (fp, ...a) => {
                            let s = fs.statSync(fp, ...a)
                            return path.resolve(String(fp)) === path.resolve(t) && ino !== null ? Object.assign(Object.create(s), { ino }) : s
                        }
                    },
                    path,
                    useSync,
                    funSkip: (rel) => rel === 'out'
                }))
                let r = await run(0n)
                assert.deepEqual([r.shape, r.cause, snapshot(t)], [stateShape('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL'), undefined, []])
                fs.rmSync(t, { recursive: true })
                assert.deepEqual([await run(null), snapshot(t)], [{ code: null }, ['f a.txt=a']]) //對照: 取得到檔案識別碼者成功
            })

        }

    })

    //mFile、mFolder、mHas, 目標之固定訊息(n為參數名)
    let mFile = (n) => `invalid ${n}: must be a file or not exist`
    let mFolder = (n) => `invalid ${n}: must be a folder or not exist`
    let mHas = (n) => `invalid ${n}: must not already exist`

    describe(`來源與刪除之對象之種類(R-FS-STATEERR-01): 固定訊息之Error帶代碼, 不出診斷、沒有cause; 四種呼叫同形`, function() {

        //KINDS_FILE、KINDS_FOLDER, 需檔案者與需資料夾者各種不合之路徑: [說明, 路徑, 代碼]
        let KINDS_FILE = [
            ['a folder', 'd', 'EISDIR'],
            ['a link to a folder', 'ld', 'EINVAL'],
            ['a broken link', 'dg', 'EINVAL'],
            ['one of two links pointing at each other', 'm1', 'EINVAL'],
        ]
        let KINDS_FOLDER = [
            ['a file', 'f.txt', 'ENOTDIR'],
            ['a link to a folder', 'ld', 'ENOTDIR'],
            ['a broken link', 'dg', 'ENOTDIR'],
            ['one of two links pointing at each other', 'm1', 'ENOTDIR'],
        ]
        let MISSING = [
            ['a missing path', 'none', 'ENOENT'],
            ['a path below a file', 'f.txt/x', 'ENOENT'],
        ]
        for (let [name, p, want, args, o = {}] of [
            ['fsRenameFile', 'fpOld', 'file', (s) => [s, J('n')]],
            ['fsRenameFileSafe', 'fpOld', 'file', (s) => [s, J('n')]],
            ['fsCopyFile', 'fpSrc', 'file', (s) => [s, J('n')], { sync: true }],
            ['fsCopyFileSafe', 'fpSrc', 'file', (s) => [s, J('n')]],
            ['fsRenameFolder', 'fdOld', 'folder', (s) => [s, J('n')]],
            ['fsRenameFolderSafe', 'fdOld', 'folder', (s) => [s, J('n')]],
            ['fsCopyFolder', 'fpSrc', 'folder', (s) => [s, J('n')], { sync: true }],
            ['fsCopyFolderSafe', 'fpSrc', 'folder', (s) => [s, J('n')]],
            ['fsSyncFolder', 'fdSrc', 'folder', (s) => [s, J('n')]],
        ]) {
            let kinds = [...MISSING, ...(want === 'file' ? KINDS_FILE : KINDS_FOLDER)]
            it(`${name}, the source is ${kinds.map(([what, , code]) => `${what} (${code})`).join(', ')}`, async function() {
                for (let [, rel, code] of kinds) {
                    await checkFail(name, args(J(...rel.split('/'))), stateShape(`invalid ${p}: must be an existing ${want}`, code), o)
                }
            })
        }

        for (let [name, p, want] of [
            ['fsDeleteFile', 'fp', 'file'],
            ['fsDeleteFileSafe', 'fp', 'file'],
            ['fsDeleteFolder', 'fd', 'folder'],
            ['fsDeleteFolderSafe', 'fd', 'folder'],
            ['fsCleanFolder', 'fd', 'folder'],
        ]) {
            let kinds = want === 'file' ? KINDS_FILE : KINDS_FOLDER
            it(`${name}, the path is ${kinds.map(([what, , code]) => `${what} (${code})`).join(', ')}`, async function() {
                for (let [, rel, code] of kinds) {
                    await checkFail(name, [J(rel)], stateShape(want === 'file' ? mFile(p) : mFolder(p), code))
                }
            })
        }

    })

    describe(`目標之種類(R-FS-STATEERR-01、R-FS-STATE-01): 每一種目標之代碼`, function() {

        //st, 狀態不合(固定訊息, 不出診斷); op, 寫入前即知系統必拒絕者(訊息同系統錯誤, 不出診斷); sys, 系統錯誤(出一則診斷); OK, 成功
        let st = (msg, code) => ({ want: stateShape(msg, code), nLog: 0 })
        let op = (code) => ({ want: sysShape(code), nLog: 0 })
        let sys = (code) => ({ want: sysShape(code), nLog: 1 })
        let OK = { want: null, nLog: 0 }

        //PLACES, 目標之種類: [鍵, 說明, 路徑]
        let PLACES = [
            ['file', 'a file', 'f.txt'],
            ['folder', 'a folder', 'd'],
            ['link', 'a link to a folder', 'ld'],
            ['broken', 'a broken link', 'dg'],
            ['loop', 'one of two links pointing at each other', 'm1'],
        ]

        //TARGETS, 目標為各種既存項目之結果: [函數, (目標t) => 引數, 其他(呼叫方式與opt), 各種類之結果]; 三種連結之值即公開文件〈目標為連結〉之表
        let same = (v, keys) => Object.fromEntries(keys.map((k) => [k, v]))
        let LINKS = ['link', 'broken', 'loop']
        let write = { folder: sys('EISDIR'), link: sys('EISDIR'), broken: sys('ENOENT'), loop: sys('ELOOP') }
        let taken = (n) => same(st(mHas(n), 'EEXIST'), ['file', 'folder', ...LINKS])
        let kindFile = (n) => ({ folder: st(mFile(n), 'EISDIR'), ...same(st(mFile(n), 'EINVAL'), LINKS) })
        let kindFolder = (n) => same(st(mFolder(n), 'ENOTDIR'), ['file', ...LINKS])
        let TARGETS = [
            ['fsWriteText', (t) => [t, 'x'], {}, write],
            ['fsWriteJson', (t) => [t, { a: 1 }], {}, write],
            ['fsAppendLine', (t) => [t, 'x'], {}, { folder: op('EISDIR'), link: op('EISDIR'), broken: op('ENOENT'), loop: sys('ELOOP') }],
            ['fsCopyFile', (t) => [J('src.txt'), t], { sync: true }, { folder: op('EISDIR'), link: op('EISDIR'), broken: sys('ENOENT'), loop: sys('ELOOP') }],
            ['fsWriteTextAtomic', (t) => [t, 'x'], {}, kindFile('fp')],
            ['fsWriteBufferAtomic', (t) => [t, new Uint8Array([1])], {}, kindFile('fp')],
            ['fsRenameFileSafe', (t) => [J('src.txt'), t], { opt: { overwrite: true } }, kindFile('fpNew')],
            ['fsDeleteFile', (t) => [t], {}, kindFile('fp')],
            ['fsDeleteFileSafe', (t) => [t], {}, kindFile('fp')],
            ['fsCopyFileSafe', (t) => [J('src.txt'), t], {}, { ...kindFile('fpTar'), loop: sys('ELOOP') }],
            ['fsCreateFile', (t) => [t, 'x'], {}, taken('fp')],
            ['fsRenameFile', (t) => [J('src.txt'), t], {}, taken('fpNew')],
            ['fsRenameFileSafe', (t) => [J('src.txt'), t], {}, taken('fpNew')],
            ['fsRenameFolder', (t) => [J('src'), t], {}, taken('fdNew')],
            ['fsRenameFolderSafe', (t) => [J('src'), t], {}, { ...taken('fdNew'), loop: sys('ELOOP') }],
            ['fsCopyFolderSafe', (t) => [J('src'), t], {}, { ...taken('fpTar'), loop: sys('ELOOP') }],
            ['fsRenameFolderSafe', (t) => [J('src'), t], { opt: { overwrite: true } }, { ...kindFolder('fdNew'), loop: sys('ELOOP') }],
            ['fsCopyFolderSafe', (t) => [J('src'), t], { opt: { overwrite: true } }, { ...kindFolder('fpTar'), loop: sys('ELOOP') }],
            ['fsCopyFolder', (t) => [J('src'), t], { sync: true }, { ...kindFolder('fpTar'), link: OK }],
            ['fsSyncFolder', (t) => [J('src'), t], {}, { ...kindFolder('fdTar'), link: OK }],
            ['fsCreateFolder', (t) => [t], { opt: { followLink: true } }, { ...kindFolder('fd'), link: OK }],
            ['fsCreateFolder', (t) => [t], {}, kindFolder('fd')],
            ['fsCleanFolder', (t) => [t], {}, kindFolder('fd')],
            ['fsDeleteFolder', (t) => [t], {}, kindFolder('fd')],
            ['fsDeleteFolderSafe', (t) => [t], {}, kindFolder('fd')],
        ]

        for (let [name, args, o, cells] of TARGETS) {
            let places = PLACES.filter(([key]) => cells[key])
            let title = places.map(([key, what]) => `${what} ${cells[key].want === null ? 'success' : cells[key].want[2]}`).join(', ')
            it(`${name}${o.opt ? ` ${JSON.stringify(o.opt)}` : ''}: ${title}; the target is unchanged`, async function() {
                if (process.platform !== 'win32') {
                    this.skip() //代碼為Windows之目錄連結之結果
                }
                for (let [key, , rel] of places) {
                    let { want, nLog } = cells[key]
                    if (want !== null) {
                        await checkFail(name, args(J(rel)), want, { ...o, nLog })
                        continue
                    }
                    for (let [how, call] of waysOf(name, o)) {
                        build()
                        assert.deepEqual(await outcome(() => call(args(J(rel)), o.opt)), { code: null }, how)
                        assert.equal(fs.lstatSync(J(rel)).isSymbolicLink(), true)
                    }
                }
            })
        }

        //目標內之連結於複製前已拒收; 其後才出現懸空連結者, 同步複製所得之EPERM與非同步相同而為ENOENT(以替身於複製該檔之前放入連結並拋出EPERM)
        it(`fsCopyFolder with useSync true: a broken link that appears at the path of a file before the file is copied gives ENOENT (the system code of copyFileSync is EPERM); without the link EPERM`, async function() {
            for (let withLink of [true, false]) {
                build()
                let e = Object.assign(new Error('EPERM: some text'), { code: 'EPERM' })
                let copyFileSync = (s, t) => {
                    if (withLink) {
                        fs.mkdirSync(J('gone'))
                        makeLink(J('gone'), t)
                        fs.rmdirSync(J('gone'))
                    }
                    throw e
                }
                let r = await outcome(() => w.fsCopyFolderCore(J('src'), J('n'), { fs: { ...fs, copyFileSync }, path, useSync: true }))
                assert.deepEqual([r.shape, r.cause === e], [sysShape(withLink ? 'ENOENT' : 'EPERM'), true], `withLink ${withLink}`)
            }
        })

        for (let [title, name, p, more] of [
            ['fsCopyFolder with useSync true', 'fsCopyFolderCore', 'fpTar', { useSync: true }],
            ['fsCopyFolder with useSync false', 'fsCopyFolderCore', 'fpTar', { useSync: false }],
            ['fsSyncFolder', 'fsSyncFolderCore', 'fdTar', { crypto }],
        ]) {
            it(`${title} refuses such a target before it reads the source, also when the source folder is empty; a missing target and a link to a folder are accepted`, async function() {
                for (let from of ['src', 'empty']) {
                    for (let [t, want] of [
                        [J('f.txt'), 'ENOTDIR'],
                        [J('dg'), 'ENOTDIR'],
                        [J('m1'), 'ENOTDIR'],
                        ['\\\\.\\pipe\\wsemi-state-none', 'ENOTDIR'],
                        [J('ld'), null],
                        [J('n'), null],
                    ]) {
                        build()
                        let old = snapshot(fdBase)
                        let n = 0
                        let readdirSync = (...a) => {
                            n++
                            return fs.readdirSync(...a)
                        }
                        let r = await outcome(() => w[name](J(from), t, { fs: { ...fs, readdirSync }, path, ...more }))
                        if (want === null) {
                            assert.deepEqual([r.code, n > 0], [null, true], `${from} ${t}`)
                            assert.equal(fs.readFileSync(J('d', 'x.txt'), 'utf8'), 'x') //連結所指之資料夾內原有之檔不刪除
                            continue
                        }
                        assert.deepEqual([r.shape, n], [stateShape(mFolder(p), want), 0], `${from} ${t}`)
                        assert.deepEqual(snapshot(fdBase), old)
                    }
                }
            })
        }

        it(`fsSyncFolder: a target whose state can not be read gives the system code before the source is read; the target is unchanged`, async function() {
            for (let [t, methods] of [[J('d'), ['lstatSync']], [J('ld'), ['statSync']]]) {
                for (let code of ['EPERM', 'EBUSY']) {
                    for (let once of [false, true]) { //只失敗一次者亦同: 不得當成不是資料夾而改為整份複製(不刪除多出之項目)
                        let n = 0
                        let old = snapshot(fdBase)
                        let { fs: f, rec } = faultFs(t, methods, () => (++n === 1 || !once ? nativeErr(code, t) : null))
                        let r = await outcome(() => w.fsSyncFolderCore(J('src'), t, { fs: f, path, crypto }))
                        assert.deepEqual([r.shape, rec.hits > 0, rec.writes], [sysShape(code), true, 0], `${t} once ${once}`)
                        assert.deepEqual(snapshot(fdBase), old)
                    }
                }
            }
        })

        it(`fsSyncFolder: a source or a missing target that is replaced after the check and before the copy is reported with the names of its own arguments and the code of the new state`, async function() {
            let src = J('src')
            let del = () => fs.rmSync(src, { recursive: true })
            let swap = () => {
                del()
                fs.writeFileSync(src, 'x')
            }
            for (let [p, act, want] of [
                [src, del, stateShape('invalid fdSrc: must be an existing folder', 'ENOENT')],
                [src, swap, stateShape('invalid fdSrc: must be an existing folder', 'ENOTDIR')],
                [J('n'), () => fs.writeFileSync(J('n'), 'x'), stateShape(mFolder('fdTar'), 'ENOTDIR')],
            ]) {
                build()
                let n = 0
                let lstatSync = (v, ...a) => {
                    if (path.resolve(String(v)) === p && ++n === 2) { //第2次為複製端之判定
                        act()
                    }
                    return fs.lstatSync(v, ...a)
                }
                let r = await outcome(() => w.fsSyncFolderCore(src, J('n'), { fs: { ...fs, lstatSync }, path, crypto }))
                assert.deepEqual([r.shape, n > 1], [want, true], p)
            }
        })

        it(`fsCopyFolder: an entry in the target that is a folder where a file is needed gives EISDIR without diagnostics, and a file where a folder is needed gives ENOTDIR`, async function() {
            fs.mkdirSync(J('d', 'a.txt'))
            await checkFail('fsCopyFolder', [J('src'), J('d')], sysShape('EISDIR'), { sync: true })
            fs.mkdirSync(J('src', 'x.txt'))
            fs.rmdirSync(J('d', 'a.txt'))
            fs.rmSync(J('src', 'a.txt'))
            await checkFail('fsCopyFolder', [J('src'), J('d')], sysShape('ENOTDIR'), { sync: true, nLog: 1 })
        })

    })

    describe(`其他狀態不合之代碼(R-FS-STATEERR-01)`, function() {

        it(`source and target are the same or contain each other: EINVAL`, async function() {
            let o = { sync: true }
            for (let t of [J('src'), J('src', 'in'), J('src', 'in', 'n')]) {
                await checkFail('fsCopyFolder', [J('src'), t], stateShape('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL'), o)
                await checkFail('fsCopyFolderSafe', [J('src'), t], stateShape('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL'))
                await checkFail('fsRenameFolderSafe', [J('src'), t], stateShape('invalid fdNew: must not be the same as, inside, or contain fdOld', 'EINVAL'))
                await checkFail('fsSyncFolder', [J('src'), t], stateShape('invalid fdTar: must not be the same as, inside, or contain fdSrc', 'EINVAL'))
            }
        })

        it(`a link in the source or in the target: EINVAL`, async function() {
            makeLink(J('d'), J('src', 'in'))
            await checkFail('fsCopyFolder', [J('src'), J('n')], stateShape('invalid fpSrc: must not contain a link', 'EINVAL'), { sync: true })
            await checkFail('fsCopyFolderSafe', [J('src'), J('n')], stateShape('invalid fpSrc: must not contain a link', 'EINVAL'))
            for (let t of [J('n'), J('empty')]) { //整份複製與差異同步
                await checkFail('fsSyncFolder', [J('src'), t], stateShape('invalid fdSrc: must not contain a link', 'EINVAL'))
            }
            rmLink(J('src', 'in'))
            fs.mkdirSync(J('src', 'in'))
            fs.mkdirSync(J('n'))
            makeLink(J('d'), J('n', 'in'))
            await checkFail('fsCopyFolder', [J('src'), J('n')], stateShape('invalid copy target: must not be or cross a link inside fpTar', 'EINVAL'), { sync: true })
            fs.writeFileSync(J('src', 'in', 'x.txt'), 'new')
            await checkFail('fsSyncFolder', [J('src'), J('n')], stateShape('invalid sync target: must not be or cross a link inside fdTar', 'EINVAL'))
        })

        it(`fsCopyFolderSafe: a link that another process puts at the place of the temporary folder is reported with EINVAL before anything is created`, function() {
            let n = 0
            let lstatSync = (fp, ...a) => {
                if (/\.tmp[\\/]a\.txt$/.test(String(fp))) {
                    n++
                    return { isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false }
                }
                return fs.lstatSync(fp, ...a)
            }
            let old = snapshot(fdBase)
            let logs = []
            let r = w.fsCopyFolderSafeCore(J('src'), J('n'), { fs: { ...fs, lstatSync }, path, funLog: (...a) => logs.push(a) })
            assert.deepEqual([errShape(r.error), r.cause, r.leftovers, logs, n], [stateShape('invalid copy target: must not be or cross a link inside fpTar', 'EINVAL'), undefined, undefined, [], 1])
            assert.deepEqual(snapshot(fdBase), old)
        })

        it(`fsRenameFileSafe with opt.overwrite and two names of the same file: EINVAL`, async function() {
            fs.linkSync(J('src.txt'), J('hard.txt'))
            await checkFail('fsRenameFileSafe', [J('src.txt'), J('hard.txt')], stateShape('invalid fpNew: must not be the same file as fpOld', 'EINVAL'), { opt: { overwrite: true } })
        })

        it(`fsCopyFileSafe with opt.expected: E_SIZE_MISMATCH and E_HASH_MISMATCH, also when source and target are the same file`, async function() {
            for (let t of [J('n'), J('f.txt'), J('src.txt')]) {
                await checkFail('fsCopyFileSafe', [J('src.txt'), t], stateShape('verification failed: size differs from opt.expected.size', 'E_SIZE_MISMATCH'), { opt: { expected: { size: 9 } } })
                await checkFail('fsCopyFileSafe', [J('src.txt'), t], stateShape('verification failed: sha256 differs from opt.expected.sha256', 'E_HASH_MISMATCH'), { opt: { expected: { size: 1, sha256: '0'.repeat(64) } } })
            }
        })

        it(`opt.backupName gives a name that is taken: EEXIST`, async function() {
            let opt = { overwrite: true, useBackupFallback: true, backupName: () => 'd' }
            let want = stateShape('invalid opt.backupName: must return the name of a non-existing entry', 'EEXIST')
            await checkFail('fsRenameFileSafe', [J('src.txt'), J('f.txt')], want, { opt })
            await checkFail('fsRenameFolderSafe', [J('src'), J('empty')], want, { opt })
        })

        it(`opt.createParent false: a missing parent, also below a file or behind a broken link, is ENOENT; a parent that is a file is ENOTDIR; behind links pointing at each other it is the system code`, async function() {
            for (let [name, c] of [['fsWriteTextAtomic', 'x'], ['fsWriteBufferAtomic', new Uint8Array([1])]]) {
                for (let [rel, code] of [['none/n', 'ENOENT'], ['f.txt/x/n', 'ENOENT'], ['dg/n', 'ENOENT'], ['f.txt/n', 'ENOTDIR']]) {
                    await checkFail(name, [J(...rel.split('/')), c], stateShape('invalid fp: must be in an existing folder', code), { opt: { createParent: false } })
                }
                if (process.platform === 'win32') {
                    await checkFail(name, [J('m1', 'n'), c], sysShape('ELOOP'), { opt: { createParent: false }, nLog: 1 })
                }
                for (let [, call] of waysOf(name)) {
                    assert.equal((await call([J('ld', 'n'), c], { createParent: false })).error, undefined) //指向資料夾之連結視為資料夾
                }
            }
        })

        it(`fsCreateFile: the file is made by another process between the check and the write: EEXIST, and that file is unchanged`, function() {
            let writeFileSync = (fp, ...a) => {
                fs.writeFileSync(fp, 'theirs')
                return fs.writeFileSync(fp, ...a)
            }
            let logs = []
            let r = w.fsCreateFileCore(J('n'), 'x', { fs: { ...fs, writeFileSync }, funLog: (...a) => logs.push(a) })
            assert.deepEqual([errShape(r.error), r.cause, logs], [stateShape(mHas('fp'), 'EEXIST'), undefined, []])
            assert.equal(fs.readFileSync(J('n'), 'utf8'), 'theirs')
        })

    })

    describe(`暫存項目於其間被換掉(E_REPLACED)、取不到識別(E_NO_ID)、位置被占(EEXIST)`, function() {

        let busy = () => Object.assign(new Error('EBUSY: x'), { code: 'EBUSY' })

        //run, 以替身fs執行並收集leftovers、診斷與事件之code
        let run = (name, args, o, more = {}) => {
            let logs = []
            let codes = []
            let r = w[`${name}Core`](...args, {
                fs: { ...fs, ...o },
                path,
                retries: 0,
                funLog: (label, safe) => logs.push(safe.errCode),
                onTrace: (e) => (e.code !== undefined ? codes.push(`${e.type} ${e.code}`) : null),
                ...more,
            })
            return { error: errShape(r.error), left: (r.leftovers || []).map((v) => errShape(v.error)), logs, codes }
        }

        //swap, 把暫存檔換成他方之檔(先建後換名, 識別必不同)
        let swap = (fp) => {
            fs.writeFileSync(J('theirs'), 'theirs')
            fs.renameSync(J('theirs'), fp)
        }

        it(`a temporary file that was replaced is neither renamed to the target nor deleted: E_REPLACED for the result and for the leftover`, function() {
            for (let [name, args] of [['fsWriteTextAtomic', [J('f.txt'), 'n']], ['fsWriteBufferAtomic', [J('f.txt'), new Uint8Array([1])]], ['fsCopyFileSafe', [J('src.txt'), J('f.txt')]]]) {
                build()
                let n = 0
                let renameSync = (a, b) => {
                    n++
                    swap(a)
                    throw busy()
                }
                let r = run(name, args, { renameSync }, { retries: 1 })
                assert.deepEqual(r, {
                    error: stateShape('not committed: the temporary file was replaced by another entry', 'E_REPLACED'),
                    left: [stateShape('not removed: the temporary file was replaced by another entry', 'E_REPLACED')],
                    logs: [],
                    codes: ['retry EBUSY', 'leftover E_REPLACED'],
                }, name)
                assert.deepEqual([n, fs.readFileSync(J('f.txt'), 'utf8')], [1, 'f'], name)
            }
        })

        it(`a temporary file whose identity can not be read is left in place: E_NO_ID`, function() {
            let lstatSync = (fp, ...a) => {
                let s = fs.lstatSync(fp, ...a)
                if (/\.tmp$/.test(String(fp))) {
                    s.ino = a.length > 0 ? BigInt(0) : 0
                }
                return s
            }
            let r = run('fsWriteTextAtomic', [J('f.txt'), 'n'], {
                lstatSync,
                renameSync: () => {
                    throw busy()
                }
            })
            assert.deepEqual(r, { error: sysShape('EBUSY'), left: [stateShape('not removed: the temporary file identity is unavailable', 'E_NO_ID')], logs: ['EBUSY'], codes: ['leftover E_NO_ID'] })
        })

        it(`a folder that was replaced before the rename is not moved: E_REPLACED`, function() {
            let renameSync = () => {
                fs.renameSync(J('src'), J('moved'))
                fs.mkdirSync(J('src'))
                throw busy()
            }
            let r = run('fsRenameFolderSafe', [J('src'), J('n')], { renameSync }, { retries: 1 })
            assert.deepEqual(r, { error: stateShape('not committed: the folder was replaced by another entry', 'E_REPLACED'), left: [], logs: [], codes: ['retry EBUSY'] })
            assert.equal(fs.existsSync(J('n')), false)
        })

        it(`an entry that appears at the target while the old folder is moved away: EEXIST or ENOTDIR for the result, EEXIST for the old folder that can not be moved back`, function() {
            for (let [what, make, want] of [
                ['a folder', () => fs.mkdirSync(J('empty')), stateShape(mHas('fdNew'), 'EEXIST')],
                ['a file', () => fs.writeFileSync(J('empty'), 'theirs'), stateShape(mFolder('fdNew'), 'ENOTDIR')],
            ]) {
                build()
                let n = 0
                let renameSync = (a, b) => {
                    fs.renameSync(a, b)
                    if (++n === 1) {
                        make()
                    }
                }
                let r = run('fsRenameFolderSafe', [J('src'), J('empty')], { renameSync }, { overwrite: true })
                assert.deepEqual(r, { error: want, left: [stateShape('not restored: the target already exists', 'EEXIST')], logs: [], codes: ['leftover EEXIST'] }, what)
                assert.equal(fs.existsSync(J('src', 'a.txt')), true)
            }
        })

    })

    describe(`fsRenameFolder: 新路徑位於或包含原路徑(R-FS-OVERLAP-01), 於建立任何資料夾之前判定`, function() {

        let MSG = 'invalid fdNew: must not be the same as, inside, or contain fdOld'

        it(`inside the folder, also through a link and below a missing folder: EINVAL and no folder is made; an existing path is EEXIST; another case of the same name is renamed`, async function() {
            makeLink(J('src'), J('ls'))
            fs.mkdirSync(J('src', 'in'))
            for (let t of [J('src', 'n'), J('src', 'n', 'm'), J('ls', 'n')]) {
                await checkFail('fsRenameFolder', [J('src'), t], stateShape(MSG, 'EINVAL'))
                let n = 0
                w.fsRenameFolderCore(J('src'), t, { fs: { ...fs, mkdirSync: () => n++ }, path })
                assert.equal(n, 0)
            }
            await checkFail('fsRenameFolder', [J('src'), J('src')], stateShape(mHas('fdNew'), 'EEXIST'))
            await checkFail('fsRenameFolder', [J('src', 'in'), J('src')], stateShape(mHas('fdNew'), 'EEXIST'))
            if (process.platform === 'win32') {
                assert.equal(w.fsRenameFolder(J('src'), J('SRC')).error, undefined)
                assert.equal(fs.readdirSync(fdBase).includes('SRC'), true)
            }
        })

        it(`without path.resolve, path.dirname or fs.realpathSync the check is left out and the system decides: a system error, no exception`, async function() {
            let t = J('src', 'n')
            let run = (o) => outcome(() => w.fsRenameFolderCore(J('src'), t, o))
            assert.deepEqual((await run({ fs, path })).shape, stateShape(MSG, 'EINVAL'))
            for (let [what, o] of [
                ['path', { fs }],
                ['path.resolve', { fs, path: { ...path, resolve: undefined } }],
                ['path.dirname', { fs, path: { ...path, dirname: undefined } }],
                ['fs.realpathSync', { fs: { ...fs, realpathSync: undefined }, path }],
            ]) {
                let r = await run(o)
                assert.deepEqual(r.shape, sysShape(r.code), what)
                assert.notEqual(r.cause, undefined, what)
            }
            assert.equal(fs.existsSync(J('src', 'a.txt')), true)
        })

    })

    describe(`fsAppendLine之目標為懸空連結: Windows於建立上層與開檔之前回ENOENT, 其他平台照系統行為`, function() {

        it(`Windows: nothing is made, neither the folder to which the link points nor a missing parent`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            await checkFail('fsAppendLine', [J('dg'), 'x'], sysShape('ENOENT'))
            assert.equal(fs.existsSync(J('gone')), false)
        })

        it(`the platform is taken from opt.path: with Windows rules the file is not opened, with POSIX rules it is`, function() {
            for (let [p, n] of [[path.win32, 0], [path.posix, 1]]) {
                let calls = { mkdirSync: 0, openSync: 0 }
                let e = Object.assign(new Error('EPERM: x'), { code: 'EPERM' })
                let gone = () => {
                    throw Object.assign(new Error('ENOENT: x'), { code: 'ENOENT' })
                }
                let f = {
                    ...fs,
                    statSync: gone,
                    lstatSync: () => ({ isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false }),
                    mkdirSync: () => {
                        calls.mkdirSync++
                    },
                    openSync: () => {
                        calls.openSync++
                        throw e
                    },
                }
                let r = w.fsAppendLineCore('fd/ln', 'x', { fs: f, path: p })
                assert.deepEqual([errShape(r.error), calls], [sysShape(n === 0 ? 'ENOENT' : 'EPERM'), { mkdirSync: n, openSync: n }])
            }
        })

    })

    describe(`引數無效與受保護路徑: 說明字串, 不取狀態`, function() {

        //ARGS, [函數, 引數之組法(以v代換受驗之路徑), 其他, 路徑須為檔案路徑者為true]
        let ARGS = [
            ['fsDeleteFile', [(v) => [v]], {}, true],
            ['fsDeleteFileSafe', [(v) => [v]], {}, true],
            ['fsDeleteFolder', [(v) => [v]], {}, false],
            ['fsDeleteFolderSafe', [(v) => [v]], {}, false],
            ['fsCleanFolder', [(v) => [v]], {}, false],
            ['fsCreateFolder', [(v) => [v]], {}, null],
            ['fsCreateFile', [(v) => [v, 'x']], {}, true],
            ['fsWriteText', [(v) => [v, 'x']], {}, true],
            ['fsWriteJson', [(v) => [v, { a: 1 }]], {}, true],
            ['fsWriteTextAtomic', [(v) => [v, 'x']], {}, true],
            ['fsWriteBufferAtomic', [(v) => [v, new Uint8Array([1])]], {}, true],
            ['fsAppendLine', [(v) => [v, 'x']], {}, true],
            ['fsRenameFile', [(v) => [v, J('n')], (v) => [J('src.txt'), v]], {}, true],
            ['fsRenameFileSafe', [(v) => [v, J('n')], (v) => [J('src.txt'), v]], {}, true],
            ['fsCopyFile', [(v) => [v, J('n')], (v) => [J('src.txt'), v]], { sync: true }, true],
            ['fsCopyFileSafe', [(v) => [v, J('n')], (v) => [J('src.txt'), v]], {}, true],
            ['fsRenameFolder', [(v) => [v, J('n')], (v) => [J('src'), v]], {}, null],
            ['fsRenameFolderSafe', [(v) => [v, J('n')], (v) => [J('src'), v]], {}, null],
            ['fsCopyFolder', [(v) => [v, J('n')], (v) => [J('src'), v]], { sync: true }, null],
            ['fsCopyFolderSafe', [(v) => [v, J('n')], (v) => [J('src'), v]], {}, null],
        ]

        for (let [name, forms, o, isFile] of ARGS) {
            it(`${name}: a value that is not a path${isFile === true ? ', a protected path and a path that ends with a separator' : (isFile === false ? ' and a protected path' : '')}`, async function() {
                let vs = [{}, '', 'a\0b', undefined, null, 5]
                if (isFile !== null) {
                    vs.push(`${J('d')}${path.sep}.`)
                }
                if (isFile === true) {
                    vs.push(J('f.txt') + '/')
                }
                let old = snapshot(fdBase)
                for (let args of forms) {
                    for (let v of vs) {
                        for (let [title, call] of waysOf(name, o)) {
                            let r = await call(args(v), {})
                            assert.equal(typeof r.error, 'string', `${title} ${String(v)}`)
                            assert.match(r.error, /^invalid (fp|fd)/)
                        }
                    }
                }
                assert.deepEqual(snapshot(fdBase), old)
            })
        }

        it(`a protected path as the target of a folder (it ends with '.'): the string for each value of opt.overwrite, lstat is not called for it; fsRenameFolder gives the string when it exists`, async function() {
            let t = `${J('d')}${path.sep}.`
            let n = 0
            let lstatSync = (fp, ...a) => {
                n += fp === t ? 1 : 0
                return fs.lstatSync(fp, ...a)
            }
            for (let [name, p] of [['fsRenameFolderSafe', 'fdNew'], ['fsCopyFolderSafe', 'fpTar']]) {
                for (let overwrite of [false, true]) {
                    let want = ['string', overwrite ? mFolder(p) : mHas(p)]
                    assert.deepEqual(errShape(w[name](J('src'), t, { overwrite }).error), want)
                    assert.deepEqual(errShape(w[`${name}Core`](J('src'), t, { overwrite, fs: { ...fs, lstatSync }, path }).error), want)
                }
            }
            assert.equal(n, 0)
            for (let [, call] of waysOf('fsRenameFolder')) {
                assert.deepEqual(errShape((await call([J('src'), t], {})).error), ['string', mHas('fdNew')])
            }
            assert.deepEqual([fs.existsSync(J('src', 'a.txt')), fs.existsSync(J('d', 'x.txt'))], [true, true])
        })

    })

    describe(`原始碼: 狀態不合之訊息不以字串直接交出`, function() {

        //規則: 狀態不合之訊息只經fsStateErr或wantErr交出(R-FS-STATEERR-01); 以字面拒收者(受保護路徑、具名管道、資料流路徑)為說明字串, 站點逐檔釘住; 新增站點者須先確認其為字面判定

        it(`every fixed message of a state in the src of the file functions is given to fsStateErr or wantErr; the messages for a refusal by the text of the path are the only strings`, function() {
            let r = scanDir('./src')
            assert.ok(r.files >= 116, `${r.files} files`) //前提: 確有掃到檔案類函數(1.9.127為116檔)
            assert.deepEqual(r.count, {
                //直接交出字串者: 皆以字面拒收
                'fsCleanFolderCore.mjs': { error: 2 }, //受保護路徑: 原路徑, 及展開連結後之'..'所得之路徑
                'fsDeleteFolderCore.mjs': { error: 2 }, //同上
                'fsDeleteByRule.mjs': { assign: 1, error: 1 }, //同上
                'fsMergeFilesCore.mjs': { 'arg fsPlainErr': 1 }, //注入之fs所拋而沒有錯誤碼者
                'fsRenameFolderCore.mjs': { error: 1, throw: 1 }, //具名管道; 既存之受保護路徑(同一式之另一支經fsStateErr)
                'fsChkFileTargetCore.mjs': { return: 1 }, //判定類函數, 其契約即回傳說明字串
                //先存於變數者: 具名管道與受保護路徑之訊息, 經查狀態者改以wantErr建立
                'fsCopyFolderSafeCore.mjs': { assign: 2 },
                'fsRenameFolderSafeCore.mjs': { assign: 2 },
                '_fsSafe.mjs': { assign: 2 },
                //交給commitTmp、其步驟commitTmpSteps或commitTmpAsync(以wantErr建立)
                'fsCopyFileSafeCore.mjs': { 'arg commitTmpSteps': 1 },
                'fsBuildWriteStreamText.mjs': { 'arg commitTmpAsync': 1 },
                '_fsWriteAtomic.mjs': { 'arg commitTmp': 1 },
                //對照表(由copyErrToSync以fsStateErr建立)
                'fsSyncFolderCore.mjs': { table: 11 },
            })
        })

        it(`the scan finds each way to give the message out, through a constant, a small function and an import, and does not count comments, comparisons and declarations`, function() {
            let how = (code, imported) => scanSource(code, imported).map((v) => v.how)
            let M = 'invalid fp: must be an existing file'
            for (let [code, want] of [
                //1.9.127之各種寫法
                [`let f = () => ({ error: '${M}' })`, ['error']],
                [`function f() { return { error: 'invalid fd: must not already exist' } }`, ['error']],
                [`pm.reject('${M}')`, ['reject']],
                [`Promise.reject(\`invalid fpsIn[\${i}]: must not repeat another item\`)`, ['reject']],
                [`function f() { throw new Error('invalid fdSrc: must be an existing folder') }`, ['throw']],
                [`function f() { throw b ? '${M}' : e }`, ['throw']],
                [`function f() { return b || 'invalid fdTar: must be a folder or not exist' }`, ['return']],
                [`msg = '${M}'`, ['assign']],
                [`f({ msg: '${M}' })`, ['prop msg']],
                [`g('${M}')`, ['arg g']],
                [`let T = [['${M}', 1]]`, ['table']],
                //常數、單行函數、匯入
                [`let MSG = '${M}'\nfunction f() { return { error: MSG } }`, ['error']],
                [`export let MSG = '${M}'\npm.reject(MSG)`, ['reject']],
                [`let msg = (i) => \`invalid fps[\${i}]: must be an existing file\`\nfunction f() { throw msg(1) }`, ['throw']],
                //合規與不計
                [`function f() { throw fsStateErr('${M}', 'ENOENT') }`, []],
                [`let MSG = '${M}'\nfunction f() { return { error: wantErr(e, 'file', MSG) } }`, []],
                [`let MSG = '${M}'\nlet b = (e) => e.message === MSG`, []],
                [`//return { error: '${M}' }\nlet a = 1`, []],
                [`f({ error: 'invalid fp: must be a non-empty string' })`, []],
            ]) {
                assert.deepEqual(how(code), want, code)
            }
            assert.deepEqual(how(`import { MSG_X } from './_fsLink.mjs'\nfunction f() { return { error: MSG_X } }`, ['MSG_X']), ['error'])
            assert.deepEqual(how(`import { MSG_X } from './_fsLink.mjs'\nfunction f() { return { error: MSG_X } }`), []) //對照: 非存放狀態訊息之匯入不計
        })

    })

})
