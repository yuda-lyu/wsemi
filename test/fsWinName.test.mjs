import assert from 'assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { isBuiltin } from 'module'
import { spawn } from 'child_process'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import importClosure, { sourcesOf } from './tools/importClosure.mjs'
import { READS, WRITES, faultRealFs } from './tools/fsFaultKit.mjs'
import { ARGV_SCALE, scaleOk } from './tools/workScale.mjs'
import { runChildCase } from './tools/runChildCase.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import chkPath from '../src/chkPath.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { isProtectedFilePath } from '../src/_fsProtected.mjs'


//將建立之檔案或資料夾之路徑是否含Windows上其他程式無法開啟或刪除之名稱(規則R-FS-WINNAME-01), 字面判定之單一實作為src/_winNameRule.mjs, 寫檔函數經src/_chkFsWinName.mjs(加上平台), chkPath之opt.winName經src/_chkPathMsg.mjs
//  只看字面, 不碰檔案系統; 平台語意以注入之path.win32、path.posix指定, 與執行測試之平台無關
//  各函數之接線: 以實體檔案系統(只在Windows)與記憶體檔案系統(posix語意)驗; 夾具在test/_tmp/fsWinName之下, 以'\\?\'起首之絕對路徑列出與清除(一般寫法刪不到'a.'、'a '等名稱); 不連網(fetch換替身)
let MSG = (name) => `invalid ${name}: must not contain a name that is reserved on Windows or ends with a dot or space`
let win = { path: path.win32 }
let posix = { path: path.posix }


//規則8之訊息: 孤立之代理碼元(各平台), Windows不允許於名稱之字元(最末段為檔案者MSG_FILE, 其餘MSG_PARENT)
let MSG_LONE = (name) => `invalid ${name}: must not contain a lone surrogate`
let MSG_FILE = (name) => `invalid ${name}: must be a file path`
let MSG_PARENT = (name) => `invalid ${name}: must not contain a parent folder name with control characters or <>:"|?*`


//CHARS, 含Windows不允許之字元之名稱(冒號起為資料流); LONES, 含孤立之代理碼元之名稱(以碼元組出, 原始碼內不直接寫)
let CHARS = ['xx:s', 'xx:', ':s', 'xx:s:$DATA', 'x?y', 'x*', 'x|y', '<x', 'x>', 'x"y', 'x\ty', `x${String.fromCharCode(1)}`, `${String.fromCharCode(31)}x`]
let HI = String.fromCharCode(0xd83d)
let LO = String.fromCharCode(0xde00)
let LONES = [`x${HI}`, `${LO}x`, `${LO}${HI}`, `x${HI}y.txt`]


//BAD, 拒絕之名稱: 不含副檔名之保留裝置名、以點或半形空白結尾、整段為空白、NTFS資料流寫法之前段
let BAD = ['NUL', 'con', 'COM1', 'LPT\xB9', 'CONIN$', 'a.', 'a ', ' ', '...', 'a.:s', 'a :s', 'a.::$DATA', 'NUL:s']


//FORMS, 路徑之寫法
let FORMS = {
    'relative': (...a) => a.join('\\'),
    'relative with ./': (...a) => `./${a.join('/')}`,
    'drive relative': (...a) => `C:${a.join('\\')}`,
    'absolute': (...a) => `C:\\w\\${a.join('\\')}`,
    'absolute with /': (...a) => `C:/w/${a.join('/')}`,
    'root of the current drive': (...a) => `\\${a.join('\\')}`,
    'UNC': (...a) => `\\\\srv\\share\\${a.join('\\')}`,
    '\\\\?\\ drive': (...a) => `\\\\?\\C:\\w\\${a.join('\\')}`,
    '\\\\?\\UNC': (...a) => `\\\\?\\UNC\\srv\\share\\${a.join('\\')}`,
    '\\\\.\\ drive': (...a) => `\\\\.\\C:\\w\\${a.join('\\')}`,
}


//夾具位置: fdBase為本檔專用夾, long將絕對路徑轉為'\\?\'寫法(各段名稱照字面交給系統)
let fdBase = path.resolve('./test/_tmp/fsWinName')
let J = (...a) => path.join(fdBase, ...a)
let long = (...a) => ['\\\\?\\' + fdBase, ...a].join('\\')


//wipe, 遞迴刪除(只供本檔之夾具, 其內沒有連結): 逐項以lstat分辨, 不經path.join之正規化
let wipe = (p) => {
    let st = null
    try {
        st = fs.lstatSync(p)
    }
    catch (err) {
        return
    }
    if (!st.isDirectory()) {
        fs.unlinkSync(p)
        return
    }
    for (let n of fs.readdirSync(p)) {
        wipe(`${p}\\${n}`)
    }
    fs.rmdirSync(p)
}


//tree, 夾具內全部項目之相對路徑
let tree = (p = long(), rel = '') => {
    let rs = []
    for (let n of fs.readdirSync(p).sort()) {
        rs.push(`${rel}${n}`)
        if (fs.lstatSync(`${p}\\${n}`).isDirectory()) {
            rs.push(...tree(`${p}\\${n}`, `${rel}${n}/`))
        }
    }
    return rs
}


//build, 重建夾具: 來源檔s.txt、來源夾src(內有a.txt)、放目標之空夾d; 夾具之根保留(可能為現行工作目錄)
let build = () => {
    fs.mkdirSync(fdBase, { recursive: true })
    for (let n of fs.readdirSync(long())) {
        wipe(long(n))
    }
    fs.mkdirSync(J('src'))
    fs.writeFileSync(J('src', 'a.txt'), 'a')
    fs.writeFileSync(J('s.txt'), 's')
    fs.mkdirSync(J('d'))
}


//下載與執行檔安裝之輸入: fetch為替身並計次
let U = 'https://example.invalid/a.bin'
let body = Buffer.from('body')
let sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
let nFetch = 0
let fetchFake = async () => {
    nFetch++
    return new Response(body, { headers: { 'content-length': String(body.length) } })
}
let MF = { schema: 1, pkg: 'w-t', mode: 'pinned', repo: 'o/w-t', commit: '0123456789abcdef0123456789abcdef01234567', files: [{ name: 'tool.exe', path: 'bin/tool.exe', sha256: sha(body), size: body.length }] }


//clearOf, 停止函數所回之物件之計時器與監看
let clearOf = (r) => {
    if (r !== null && r !== undefined && typeof r.clear === 'function') {
        r.clear()
    }
}


//SITES, 規則之27個函數與參數: [函數名, 參數名, 呼叫(函數f, 目標t, 選項o), 其他]
//  how為回報方式: result(結果物件之error為說明字串)、reject(以說明字串reject)、throw(同步拋出沒有code之Error)、earg(reject code為E_ARG之Error)
//  core為true者另以Core驗; sync為true者另驗opt.useSync之兩種模式; mk為由目標推得實際建立之項目(預設為目標本身)
let SITES = [
    ['fsWriteText', 'fp', (f, t, o) => f(t, 'x', o), { how: 'result', core: true }],
    ['fsWriteJson', 'fp', (f, t, o) => f(t, { a: 1 }, o), { how: 'result', core: true }],
    ['fsWriteTextAtomic', 'fp', (f, t, o) => f(t, 'x', o), { how: 'result', core: true }],
    ['fsWriteBufferAtomic', 'fp', (f, t, o) => f(t, new Uint8Array([1]), o), { how: 'result', core: true }],
    ['fsCreateFile', 'fp', (f, t, o) => f(t, 'x', o), { how: 'result', core: true }],
    ['fsAppendLine', 'fp', (f, t, o) => f(t, 'x', o), { how: 'result', core: true }],
    ['fsBuildWriteStreamText', 'fp', async (f, t) => {
        let ws = f()
        let pm = ws.create(t)
        ws.write('x')
        await ws.end()
        return pm
    }, { how: 'einval', noParent: true }],
    ['fsCopyFile', 'fpTar', (f, t, o) => f(J('s.txt'), t, o), { how: 'result', core: true, sync: true }],
    ['fsCopyFileSafe', 'fpTar', (f, t, o) => f(J('s.txt'), t, o), { how: 'result', core: true }],
    ['fsMergeFiles', 'fpOut', (f, t, o) => f([J('s.txt')], t, o), { how: 'reject', core: true }],
    ['fsDownloadFile', 'fpOut', (f, t, o) => f(U, t, o), { how: 'reject', core: true }],
    ['fsDownloadFileVerify', 'fpOut', (f, t, o) => f(U, t, { sha256: sha(body) }, { ...o, fetch: fetchFake }), { how: 'earg', core: true, pre: '' }],
    ['fsEnsureBins', 'opt.cacheDir', (f, t, o) => f(MF, { ...o, pkgRoot: J('src'), cacheDir: t, env: {}, fetch: fetchFake }), { how: 'earg', core: true, pre: 'fsEnsureBins: ' }],
    ['fsEnsureBins', 'opt.pkgRoot', (f, t, o) => f(MF, { ...o, pkgRoot: t, env: {}, fetch: fetchFake }), { how: 'earg', core: true, pre: 'fsEnsureBins: ' }], //未給opt.cacheDir與W_BIN_CACHE: 快取夾為<opt.pkgRoot>/bin-cache
    ['fsRenameFile', 'fpNew', (f, t, o) => f(J('s.txt'), t, o), { how: 'result', core: true }],
    ['fsRenameFileSafe', 'fpNew', (f, t, o) => f(J('s.txt'), t, o), { how: 'result', core: true }],
    ['fsCreateFolder', 'fd', (f, t, o) => f(t, o), { how: 'result', core: true }],
    ['fsRenameFolder', 'fdNew', (f, t, o) => f(J('src'), t, o), { how: 'result', core: true }],
    ['fsRenameFolderSafe', 'fdNew', (f, t, o) => f(J('src'), t, o), { how: 'result', core: true }],
    ['fsCopyFolder', 'fpTar', (f, t, o) => f(J('src'), t, o), { how: 'result', core: true, sync: true }],
    ['fsCopyFolderSafe', 'fpTar', (f, t, o) => f(J('src'), t, o), { how: 'result', core: true }],
    ['fsSyncFolder', 'fdTar', (f, t, o) => f(J('src'), t, o), { how: 'reject', core: true }],
    ['fsTask', 'opt.fdStorage', (f, t) => clearOf(f(J('src'), { fdStorage: t })), { how: 'throw' }],
    ['fsTaskCp', 'fdSrc', (f, t) => clearOf(f(t, J('src'))), { how: 'throw' }],
    ['fsTaskCp', 'fdTar', (f, t) => clearOf(f(J('src'), t)), { how: 'throw' }],
    ['fsSrlog', 'opt.fdLog', (f, t) => clearOf(f({ fdLog: t })), { how: 'throw' }],
    ['fsEvem', 'opt.fd', (f, t) => clearOf(f({ fd: t })), { how: 'throw', gone: true }],
    ['downloadExcelFileFromData', 'fileName', (f, t) => f(t, 'data', [[1]]), { how: 'result', noParent: true }],
]


//w, 上列各函數、其Core, 與既有項目之讀取、刪除類
let w = {}
for (let name of [...new Set([...SITES.flatMap(([n, , , o]) => (o.core ? [n, `${n}Core`] : [n])), 'fsCleanFolder', 'fsCleanFolderCore', 'fsDeleteFile', 'fsDeleteFolder', 'fsDeleteFileSafe', 'fsDeleteFolderSafe', 'fsReadText', 'fsReadJson', 'fsGetFileHash', 'fsIsFile', 'fsIsFolder'])]) {
    w[name] = (await import(`../src/${name}.mjs`)).default
}


//waysOf, SITES之一列之全部呼叫方式: 對外函數與Core(注入deps), 有opt.useSync者各兩種模式; 回傳[說明, (目標t, 其他選項) => 執行]
let depsAll = { fs, path, crypto, Readable, pipeline, spawn }
let waysOf = ([name, param, run, o]) => {
    let rs = []
    for (let more of o.sync ? [{ useSync: true }, { useSync: false }] : [{}]) {
        let tail = `(${param})${o.sync ? ` useSync ${more.useSync}` : ''}`
        rs.push([name + tail, async (t, opt) => run(w[name], t, { ...more, ...opt })])
        if (o.core) {
            rs.push([`${name}Core` + tail, async (t, opt) => run(w[`${name}Core`], t, { ...depsAll, ...more, ...opt })])
        }
    }
    return rs
}


//failOf, 執行並描述其失敗: 結果物件為['result', 型別, 訊息], reject與同步拋出為['throw', 型別, 訊息, code]; 成功回null
let failOf = async (run) => {
    let kind = (v) => (v instanceof Error ? 'Error' : typeof v)
    let r = null
    try {
        r = await run()
    }
    catch (err) {
        return err instanceof Error ? ['throw', 'Error', err.message, err.code] : ['throw', kind(err), String(err)]
    }
    return r !== null && r !== undefined && r.error !== undefined ? ['result', kind(r.error), String(r.error.message || r.error)] : null
}


//wantOf, 檔名不合之期望值
let wantOf = ([, param, , o], msg = MSG(param)) => {
    if (o.how === 'result') {
        return ['result', 'string', msg]
    }
    if (o.how === 'reject') {
        return ['throw', 'string', msg]
    }
    return ['throw', 'Error', (o.pre || '') + msg, { earg: 'E_ARG', einval: 'EINVAL' }[o.how]]
}


//PLACES, 目標之寫法: 相對(以fdBase為工作目錄)、絕對、'\\\\?\\'起首; 引數為放目標之空夾d之下之各段
let PLACES = {
    'relative': (...a) => ['d', ...a].join('\\'),
    'absolute': (...a) => [fdBase, 'd', ...a].join('\\'),
    '\\\\?\\': (...a) => long('d', ...a),
}


//inBase, 以fdBase為工作目錄執行, 結束一律還原
let inBase = async (fn) => {
    let cwd = process.cwd()
    process.chdir(fdBase)
    try {
        return await fn()
    }
    finally {
        process.chdir(cwd)
    }
}


//counted, 執行期間計本行程之fs之讀取類與寫入類方法之呼叫次數(對外函數用內建之fs, Core注入同一物件)
let counted = async (fn) => {
    let n = { reads: [], writes: [] }
    let back = faultRealFs([...READS, ...WRITES, 'existsSync', 'appendFileSync', 'createReadStream'], (name) => {
        n[READS.includes(name) || name === 'existsSync' || name === 'createReadStream' ? 'reads' : 'writes'].push(name)
        return null
    })
    try {
        return [await fn(), n]
    }
    finally {
        back()
    }
}


describe(`fsWinName`, function() {

    describe(`_chkFsWinName(R-FS-WINNAME-01)`, function() {

        let chk = null
        before(async function() {
            chk = (await import('../src/_chkFsWinName.mjs')).default
        })

        for (let [form, mk] of Object.entries(FORMS)) {
            it(`${form}: refuses each of the ${BAD.length} names as the last part, a middle part and the first part, with the parameter name in the message; the same path with an ordinary name is accepted`, function() {
                for (let name of BAD) {
                    assert.equal(chk(mk('d', name), 'fp', win), MSG('fp'), `last ${name}`)
                    assert.equal(chk(mk('d', name, 'b.txt'), 'fd', win), MSG('fd'), `middle ${name}`)
                    assert.equal(chk(mk(name, 'b.txt'), 'opt.fdLog', win), MSG('opt.fdLog'), `first ${name}`)
                    assert.equal(chk(mk('d', name) + '\\', 'fp', win), MSG('fp'), `with a trailing separator ${name}`)
                }
                for (let name of ['ok1', `${HI}${LO}`, 'x\x7f']) {
                    assert.equal(chk(mk('d', name), 'fp', win), null)
                    assert.equal(chk(mk('d', name, 'b.txt'), 'fp', win), null)
                    assert.equal(chk(mk(name, 'b.txt'), 'fp', win), null)
                }
            })
        }

        it(`accepts names that other programs can open: with an extension, names that only look alike, a full-width space, and the roots themselves`, function() {
            for (let p of [
                'con.txt', 'nul.tar.gz', 'NUL .txt', 'COM1.log', '.gitignore', '..a', 'a.b', 'COM10', 'CONSOLE', 'NULL', 'COM', '\u3000', 'a\u3000',
                '.', '..', './', '../', '..\\x', '.\\x', '..\\..\\x', './..', 'C:', 'C:\\', 'C:/', '/', '\\', 'C:..\\x', '\\\\srv\\share', '\\\\srv\\share\\', '\\\\srv.\\share \\x', '\\\\?\\UNC\\srv.\\share \\x', '//?/unc/srv./share /x', '\\\\?\\C:\\', '\\\\?\\C:', 'a//b', 'a:',
            ]) {
                assert.equal(chk(p, 'fp', win), null, JSON.stringify(p))
            }
        })

        it(`'.' and '..' are removed by the text alone first: a refused name removed by a following '..' is accepted, a '..' with no name before it (above the root, at the start of a relative path) removes nothing`, function() {
            for (let p of ['a./../b.txt', 'NUL/./../b.txt', 'NUL/../b.txt', 'a /x/../../b.txt', 'C:\\w\\a.\\..\\b.txt', 'C:\\..\\..\\b.txt', '\\\\srv\\share\\NUL\\..\\b.txt', './a./../b.txt']) {
                assert.equal(chk(p, 'fp', win), null, p)
            }
            for (let p of ['x/../a.', 'x/../NUL', 'a./x/..', 'a./.', 'a././b.txt', '../a.', '../../NUL/b.txt', 'C:\\..\\NUL', 'NUL/x/../b.txt', '../x/../../a./b.txt']) {
                assert.equal(chk(p, 'fp', win), MSG('fp'), p)
            }
            //其前沒有名稱之'..'不影響其後之名稱: 'a./..'消去後再接'..'
            assert.equal(chk('a./../../b.txt', 'fp', win), null)
            assert.equal(chk('../../a./b.txt', 'fp', win), MSG('fp'))
        })

        it(`a path that starts with \\\\?\\ keeps its '..': a refused name followed by '..' is still refused`, function() {
            assert.equal(chk('\\\\?\\C:\\w\\a.\\..\\b.txt', 'fp', win), MSG('fp'))
            assert.equal(chk('//?/C:/w/NUL/../b.txt', 'fp', win), MSG('fp'))
            assert.equal(chk('\\\\?\\C:\\w\\x\\..\\b.txt', 'fp', win), null)
            assert.equal(chk('\\\\.\\C:\\w\\a.\\..\\b.txt', 'fp', win), null) //'\\.\'起首者照消
        })

        it(`a name directly after the namespace prefix is a name, not a prefix; a local named pipe is not checked at all`, function() {
            for (let p of ['\\\\.\\NUL', '\\\\?\\CON', '//./aux', '\\\\?\\Volume{0}\\a.']) {
                assert.equal(chk(p, 'fp', win), MSG('fp'), p)
            }
            for (let p of ['\\\\.\\pipe\\x', '\\\\.\\pipe\\a.', '\\\\?\\pipe\\NUL', '//./pipe/a ', '\\\\?\\Volume{0}\\a']) {
                assert.equal(chk(p, 'fp', win), null, p)
            }
        })

        it(`on other platforms every name is accepted (opt.path with the separator '/')`, function() {
            for (let mk of Object.values(FORMS)) {
                for (let name of BAD) {
                    assert.equal(chk(mk('d', name, 'b.txt'), 'fp', posix), null)
                }
            }
        })

        it(`without a usable opt.path (dirname not a function, not given, unreadable) the running platform decides`, function() {
            let exp = process.platform === 'win32' ? MSG('fp') : null
            let p = Proxy.revocable({}, {})
            p.revoke()
            for (let opt of [undefined, null, {}, { path: null }, { path: {} }, { path: { sep: process.platform === 'win32' ? '/' : '\\' } }, { path: p.proxy }]) {
                assert.equal(chk('d/a.', 'fp', opt), exp)
            }
        })

        it(`names with a character that Windows does not allow: refused in every position and form; the message depends on whether the path itself is a file or a folder; a reserved name in the same path is reported first`, function() {
            for (let [form, mk] of Object.entries(FORMS)) {
                for (let name of CHARS) {
                    let info = `${form} ${JSON.stringify(name)}`
                    assert.equal(chk(mk('d', name), 'fp', win), MSG_FILE('fp'), info)
                    assert.equal(chk(mk('d', name), 'fd', win, true), MSG_PARENT('fd'), info)
                    for (let isFolder of [false, true]) {
                        assert.equal(chk(mk('d', name, 'b.txt'), 'fp', win, isFolder), MSG_PARENT('fp'), info)
                        assert.equal(chk(mk(name, 'b.txt'), 'fp', win, isFolder), MSG_PARENT('fp'), info)
                        assert.equal(chk(mk('d', name, 'a.'), 'fp', win, isFolder), MSG('fp'), info)
                        assert.equal(chk(mk('d', 'NUL', name), 'fp', win, isFolder), MSG('fp'), info)
                        assert.equal(chk(mk('d', name, '..', 'b.txt'), 'fp', win, isFolder), null, info) //與'..'相消之段不判定('\\\\?\\'寫法亦同: Node交給系統前即消去)
                        assert.equal(chk(mk('d', name), 'fp', posix, isFolder), null, info)
                    }
                    assert.equal(chk(mk(name, name), 'fp', win), MSG_FILE('fp'), info) //兩處皆有者先報最末段
                }
            }
            for (let p of ['\\\\s?v\\sh*re\\x', '//?/unc/s?v/sh*re/x', '\\\\.\\pipe\\a:b', '\\\\?\\pipe\\a?b\\c|d']) { //伺服器名、分享名與本機具名管道不在判定之列
                assert.equal(chk(p, 'fp', win), null, p)
            }
        })

        it(`half of a surrogate pair is refused on every platform, before the names; a whole pair is accepted`, function() {
            for (let mk of Object.values(FORMS)) {
                for (let name of LONES) {
                    for (let p of [mk('d', name), mk('d', name, 'b.txt'), mk(name, 'b.txt'), mk('NUL', name), mk('a?b', name)]) {
                        for (let isFolder of [false, true]) {
                            assert.deepEqual([chk(p, 'fp', win, isFolder), chk(p, 'fp', posix, isFolder)], [MSG_LONE('fp'), MSG_LONE('fp')])
                        }
                    }
                }
            }
            assert.equal(chk(`\\\\.\\pipe\\${HI}`, 'fp', win), MSG_LONE('fp')) //具名管道亦同
            assert.equal(chk(`d/${HI}${LO}`, 'fp', posix), null)
        })

        it(`a path refused here is refused by chkPath with { file: true }: random paths, with the same message for a half of a surrogate pair and for the last part`, function() {
            let seed = 1973
            let rnd = (n) => {
                seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
                return (seed >>> 8) % n
            }
            let segs = ['a', 'b.txt', '..', '.', '', ' a', 'C:', 'C:x', '\\\\?\\C:', '\\\\srv\\share', 'x\x7f', '\u4e2d', ...CHARS, ...LONES]
            let ns = { ok: 0, last: 0, parent: 0, lone: 0 }
            for (let i = 0; i < 20000; i++) {
                let ps = Array.from({ length: 1 + rnd(4) }, () => segs[rnd(segs.length)])
                let t = ps.join(rnd(2) === 0 ? '/' : '\\')
                if (t === '' || (chkPath(t, 'fp', { file: true, platform: 'win32' }) === MSG_FILE('fp') && /(^|[\\/])(\.{1,2})?$/.test(t))) {
                    continue //受保護路徑由寫檔函數先行拒收
                }
                for (let [o, platform] of [[win, 'win32'], [posix, 'linux']]) {
                    let a = chk(t, 'fp', o)
                    let b = chkPath(t, 'fp', { file: true, platform }) || null
                    let isProt = b === MSG_FILE('fp') && a !== MSG_FILE('fp') //根等受保護路徑, 與非Windows時最末段之字元(opt.file固定套Windows之檔名規則)
                    assert.ok(a === b || isProt, JSON.stringify([t, platform, a, b]))
                    ns[a === null ? 'ok' : a === MSG_FILE('fp') ? 'last' : a === MSG_LONE('fp') ? 'lone' : 'parent']++
                }
            }
            assert.ok(ns.last > 500 && ns.parent > 500 && ns.lone > 500, JSON.stringify(ns)) //前提: 各種結果皆有
        })

        it(`takes linear time: 160000 spaces, dots or separators against 20000 (CPU time of the process)`, function() {
            //R-TEST-PERF-01: 兩種規模之行程CPU時間比, 不以牆鐘門檻. 規模×8, 線性者約8倍, 平方之寫法(如/[. ]+$/)約64倍, 取24; 單次不足一格, 取累計之平均(avgCpuUs)
            //規則8: 於獨立子行程量, 不受同一行程先跑之測試檔換掉內建方法之影響
            let rs = runChildCase(path.resolve('./test/tools/winNameLenRunner.mjs'), 'all', { execArgv: ARGV_SCALE, timeout: 60000 }).r
            assert.equal(rs.length, 7)
            rs.forEach((v) => {
                let r = scaleOk(v.small, v.big, 24, 50)
                assert.ok(r.ok, `${v.form}: ${r.msg}`)
            })
        })

        it(`imports no Node built-in module (it is shared with functions used in browsers)`, function() {
            let names = [...importClosure(['./src/_chkFsWinName.mjs'])]
            for (let n of ['_fsParentDir.mjs', '_winDevName.mjs', '_winNameRule.mjs']) { //走訪範圍: 含已知之相依
                assert.ok(names.includes(n), n)
            }
            let outer = names.flatMap((n) => sourcesOf(fs.readFileSync(path.resolve('./src', n), 'utf8'))).filter((s) => !s.startsWith('.'))
            assert.ok(outer.length > 0) //走訪到套件名之匯入(lodash-es)
            assert.deepEqual(outer.filter((s) => isBuiltin(s)), [])
        })

        it(`an opt.path whose separator can not be read is treated as not given: nothing is thrown, the running platform decides`, function() {
            let bad = {
                dirname: path.dirname,
                get sep() {
                    throw new Error('can not read')
                },
            }
            assert.equal(chk('d/a.', 'fp', { path: bad }), process.platform === 'win32' ? MSG('fp') : null)
            assert.equal(chk('d/a', 'fp', { path: bad }), null)
        })

    })

    describe(`the functions that create a file or a folder, on Windows`, function() {

        let fetchOld = null
        before(function() {
            if (process.platform !== 'win32') {
                this.skip() //其他平台皆為合法之名稱, 見下一節
            }
            fetchOld = globalThis.fetch
            globalThis.fetch = fetchFake
        })

        beforeEach(function() {
            nFetch = 0
            build()
        })

        after(function() {
            if (fetchOld !== null) {
                globalThis.fetch = fetchOld
            }
            if (process.platform === 'win32') {
                wipe(long())
                assert.equal(fs.existsSync(fdBase), false)
            }
        })

        it(`the table has 27 functions, 26 of them with a parameter that is refused at once`, function() {
            let names = new Set(SITES.map((v) => v[0]))
            assert.equal(names.size, 26) //另一個為fsCleanFolder(見下)
            assert.equal(names.has('fsCleanFolder'), false)
        })

        for (let site of SITES) {
            let [name, param, , o] = site

            it(`${name}(${param}): refuses each of the ${BAD.length} names as the last and as a middle part, in the relative, absolute and \\\\?\\ form, before any state is read; nothing is created`, async function() {
                let old = tree()
                await inBase(async () => {
                    for (let [title, run] of waysOf(site)) {
                        for (let [form, at] of Object.entries(PLACES)) {
                            for (let bad of BAD) {
                                for (let [pos, t] of [['last', at(bad)], ['middle', at(bad, 'b.txt')]]) {
                                    let [r, n] = await counted(() => failOf(() => run(t)))
                                    //fsDownloadFileVerify之檔名含冒號者於此之前即拒收(沿用原訊息)
                                    let want = name === 'fsDownloadFileVerify' && pos === 'last' && bad.includes(':') ? wantOf(site, `invalid fpOut: must have a file name that does not contain ':'`) : wantOf(site)
                                    assert.deepEqual([r, n], [want, { reads: [], writes: [] }], `${title}, ${form}, ${pos}, ${JSON.stringify(bad)}`)
                                }
                            }
                        }
                    }
                })
                assert.deepEqual([tree(), nFetch], [old, 0])
            })

            it(`${name}(${param}): the same call with an ordinary name, a name with an extension after a device name, and a refused name that a following '..' removes creates the entry`, async function() {
                for (let [title, run] of waysOf(site)) {
                    for (let [form, at] of Object.entries(PLACES)) {
                        for (let segs of [['ok1'], ['con.txt'], ['ok1', 'b.txt'], ...(form === '\\\\?\\' ? [] : [['a.', '..', 'ok1']])]) {
                            build()
                            if (o.noParent && segs[0] === 'ok1' && segs.length > 1) {
                                fs.mkdirSync(J('d', 'ok1')) //不建立上層資料夾之函數
                            }
                            let r = await inBase(() => failOf(() => run(at(...segs))))
                            let made = segs.filter((v, i) => v !== '..' && segs[i + 1] !== '..')
                            let info = `${title}, ${form}, ${segs.join('/')}`
                            assert.deepEqual(r, null, info)
                            if (!o.gone) { //fsEvem於clear時移除其建立之空夾
                                assert.deepEqual(fs.existsSync(J('d', ...made)), true, info)
                            }
                            assert.deepEqual(fs.readdirSync(long('d')), o.gone ? made.slice(0, made.length - 1) : [made[0]], info)
                        }
                    }
                }
            })
        }

        //規則8: 孤立之代理碼元、Windows不允許於名稱之字元; 全部站點 × 名稱 × 末段與中間段 × 三種寫法
        let FOLDERS = ['fsEnsureBins', 'fsCreateFolder', 'fsRenameFolder', 'fsRenameFolderSafe', 'fsCopyFolder', 'fsCopyFolderSafe', 'fsSyncFolder', 'fsTask', 'fsTaskCp', 'fsSrlog', 'fsEvem'] //路徑本身為資料夾者
        for (let site of SITES) {
            let [name, param] = site
            it(`${name}(${param}): refuses each of the ${CHARS.length} names with a character that Windows does not allow and the ${LONES.length} names with half of a surrogate pair, before any state is read; nothing is created`, async function() {
                let old = tree()
                await inBase(async () => {
                    for (let [title, run] of waysOf(site)) {
                        for (let [form, at] of Object.entries(PLACES)) {
                            for (let bad of [...CHARS, ...LONES]) {
                                for (let [pos, t] of [['last', at(bad)], ['middle', at(bad, 'b.txt')]]) {
                                    let [r, n] = await counted(() => failOf(() => run(t)))
                                    let msg = MSG_PARENT(param)
                                    if (LONES.includes(bad)) {
                                        msg = MSG_LONE(param)
                                    }
                                    else if (pos === 'last' && !FOLDERS.includes(name)) {
                                        msg = name === 'fsDownloadFileVerify' && bad.includes(':') ? `invalid fpOut: must have a file name that does not contain ':'` : MSG_FILE(param)
                                    }
                                    assert.deepEqual([r, n], [wantOf(site, msg), { reads: [], writes: [] }], `${title}, ${form}, ${pos}, ${JSON.stringify(bad)}`)
                                }
                            }
                        }
                    }
                })
                assert.deepEqual([tree(), nFetch], [old, 0])
            })
        }

        it(`two different names with half of a surrogate pair no longer end in the same file, and a data stream name leaves no empty file`, async function() {
            let old = tree()
            for (let f of ['fsWriteText', 'fsWriteTextAtomic', 'fsCreateFile', 'fsAppendLine']) {
                let rs = [`k${HI}`, `k${LO}`, 'k:s'].map((n) => w[f](J('d', n), n))
                assert.deepEqual(rs.map((r) => r.error), [MSG_LONE('fp'), MSG_LONE('fp'), MSG_FILE('fp')], f)
                assert.deepEqual(tree(), old, f)
            }
            assert.equal(w.fsWriteText(J('d', `k${HI}${LO}`), 'x').error, undefined) //對照: 完整之代理對
            assert.deepEqual(fs.readdirSync(long('d')), [`k${HI}${LO}`])
        })

        it(`fsCleanFolder: a folder that does not exist and has such a name is refused after its state is read once and is not created`, async function() {
            for (let name of ['fsCleanFolder', 'fsCleanFolderCore']) {
                for (let bad of [...CHARS, ...LONES]) {
                    let [r, n] = await counted(() => failOf(async () => w[name](J('d') + `\\${bad}`, { fs, path })))
                    assert.deepEqual([r, n.writes], [['result', 'string', LONES.includes(bad) ? MSG_LONE('fd') : MSG_PARENT('fd')], []], `${name} ${JSON.stringify(bad)}`)
                }
            }
            assert.deepEqual(fs.readdirSync(long('d')), [])
        })

        it(`a path that starts with \\\\?\\ is refused also when '..' follows the name (the system does not remove '..' there)`, async function() {
            for (let site of SITES) {
                for (let [title, run] of waysOf(site)) {
                    let [r, n] = await counted(() => failOf(() => run(long('d', 'a.', '..', 'b.txt'))))
                    assert.deepEqual([r, n], [wantOf(site), { reads: [], writes: [] }], title)
                }
            }
        })

        //fsEnsureBins之快取夾來源: opt.cacheDir、環境變數W_BIN_CACHE、opt.pkgRoot依序取第一個有給者, 只判定實際採用者; 訊息指出來源之名稱, 環境變數不印其值
        it(`fsEnsureBins: a cache folder taken from W_BIN_CACHE is checked like opt.cacheDir; the message names the variable and does not show its value`, async function() {
            let old = tree()
            for (let [title, f] of [['fsEnsureBins', w.fsEnsureBins], ['fsEnsureBinsCore', (m, o) => w.fsEnsureBinsCore(m, { ...depsAll, ...o })]]) {
                let run = (o) => failOf(() => f(MF, { pkgRoot: J('src'), fetch: fetchFake, ...o }))
                for (let bad of BAD) {
                    for (let t of [J('d') + `\\${bad}\\cache`, ...(bad.endsWith(' ') ? [] : [J('d') + `\\${bad}`])]) { //變數之值去頭尾空白後取用, 以空白結尾者為另一名稱
                        let [r, n] = await counted(() => run({ env: { W_BIN_CACHE: t } }))
                        assert.deepEqual([r, n], [['throw', 'Error', 'fsEnsureBins: ' + MSG('W_BIN_CACHE'), 'E_ARG'], { reads: [], writes: [] }], `${title}, ${JSON.stringify(t)}`)
                    }
                }
                assert.deepEqual([tree(), nFetch], [old, 0], title)
            }
        })

        it(`fsEnsureBinsCore: the platform is taken from the injected path: such a name in W_BIN_CACHE is refused with path.win32 and passes this check with path.posix`, async function() {
            let old = tree()
            //opt.mirror於快取夾之判定之後才檢查: 得其訊息即表示名稱已通過
            let run = (P) => failOf(() => w.fsEnsureBinsCore(MF, { ...depsAll, path: P, pkgRoot: J('src'), env: { W_BIN_CACHE: '/x/a.' }, fetch: fetchFake, mirror: 5 }))
            assert.deepEqual(await run(path.win32), ['throw', 'Error', 'fsEnsureBins: ' + MSG('W_BIN_CACHE'), 'E_ARG'])
            assert.deepEqual(await run(path.posix), ['throw', 'Error', 'fsEnsureBins: invalid opt.mirror: must be a string', 'E_ARG'])
            assert.deepEqual([tree(), nFetch], [old, 0])
        })

        it(`fsEnsureBins: only the source that is used is checked: W_BIN_CACHE and opt.pkgRoot with opt.cacheDir given, opt.pkgRoot with W_BIN_CACHE given`, async function() {
            for (let [title, f] of [['fsEnsureBins', w.fsEnsureBins], ['fsEnsureBinsCore', (m, o) => w.fsEnsureBinsCore(m, { ...depsAll, ...o })]]) {
                for (let [o, made] of [
                    [{ pkgRoot: J('src'), cacheDir: J('d', 'c1'), env: { W_BIN_CACHE: J('d') + '\\a.' } }, ['c1']],
                    [{ pkgRoot: J('d') + '\\a.', cacheDir: J('d', 'c2'), env: {} }, ['c2']],
                    [{ pkgRoot: J('d') + '\\a.', env: { W_BIN_CACHE: J('d', 'c3') } }, ['c3']],
                ]) {
                    build()
                    assert.deepEqual([await failOf(() => f(MF, { fetch: fetchFake, ...o })), fs.readdirSync(long('d'))], [null, made], title)
                }
            }
        })

        it(`fsCleanFolder: a folder that does not exist is refused after its state is read once and is not created; an existing one is emptied`, async function() {
            for (let name of ['fsCleanFolder', 'fsCleanFolderCore']) {
                for (let [form, at] of Object.entries(PLACES)) {
                    for (let bad of BAD) {
                        build()
                        for (let t of [at(bad), at(bad, 'n')]) {
                            let [r, n] = await inBase(() => counted(() => failOf(async () => w[name](t, { fs, path }))))
                            assert.deepEqual([r, n], [['result', 'string', MSG('fd')], { reads: ['lstatSync'], writes: [] }], `${name}, ${form}, ${JSON.stringify(t)}`)
                        }
                        assert.deepEqual(fs.readdirSync(long('d')), [])

                        //既存者: 以node:fs建出(冒號起為資料流名稱, 不是資料夾之名稱, 略過)
                        if (!bad.includes(':')) {
                            fs.mkdirSync(long('d', bad))
                            fs.writeFileSync(long('d', bad, 'x.txt'), 'x')
                            fs.mkdirSync(long('d', bad, 'y'))
                            let r = await inBase(async () => w[name](at(bad), { fs, path }))
                            assert.deepEqual([r.error, fs.readdirSync(long('d')), fs.readdirSync(long('d', bad))], [undefined, [bad], []], `${name}, ${form}, existing ${JSON.stringify(bad)}`)
                        }
                    }
                }
            }
        })

        it(`fsCreateFolder refuses such a name also when the folder already exists`, async function() {
            for (let bad of ['a.', 'NUL']) {
                fs.mkdirSync(long('d', bad))
                assert.deepEqual([w.fsCreateFolder(J('d') + '\\' + bad), w.fsCreateFolderCore(J('d') + '\\' + bad, { fs })], [{ error: MSG('fd') }, { error: MSG('fd') }])
            }
        })

        it(`an existing entry with such a name can be read, renamed, copied as the source, emptied and deleted`, async function() {
            await inBase(async () => {
                for (let bad of ['a.', 'a ', 'NUL', 'CON', '...']) {
                    let f = `d\\${bad}`
                    let put = () => fs.writeFileSync(long('d', bad), '{"v":1}')
                    let dir = () => {
                        fs.mkdirSync(long('d', bad))
                        fs.writeFileSync(long('d', bad, 'x.txt'), 'x')
                    }

                    //檔案
                    put()
                    assert.deepEqual(w.fsReadText(f).success, '{"v":1}')
                    assert.deepEqual(w.fsReadJson(f).success, { v: 1 })
                    assert.equal(await w.fsGetFileHash(f, { type: 'md5' }), crypto.createHash('md5').update('{"v":1}').digest('hex'))
                    assert.equal(w.fsIsFile(f), true)
                    assert.equal(w.fsCopyFile(f, 'd\\ok').error, undefined)
                    assert.equal(w.fsCopyFileSafe(f, 'd\\ok').error, undefined)
                    assert.equal(w.fsRenameFile(f, 'd\\ok2').error, undefined)
                    put()
                    assert.equal(w.fsRenameFileSafe(f, 'd\\ok3').error, undefined)
                    put()
                    assert.equal(w.fsDeleteFile(f).error, undefined)
                    put()
                    assert.equal(w.fsDeleteFileSafe(f).error, undefined)
                    assert.deepEqual(fs.readdirSync(long('d')), ['ok', 'ok2', 'ok3'], bad)

                    //資料夾
                    build()
                    dir()
                    assert.equal(w.fsIsFolder(f), true)
                    assert.equal(w.fsCopyFolder(f, 'd\\ok').error, undefined)
                    assert.equal(w.fsRenameFolder(f, 'd\\ok2').error, undefined)
                    dir()
                    assert.equal(w.fsRenameFolderSafe(f, 'd\\ok3').error, undefined)
                    dir()
                    assert.equal(w.fsCleanFolder(f).error, undefined)
                    assert.equal(w.fsDeleteFolder(f).error, undefined)
                    dir()
                    assert.equal(w.fsDeleteFolderSafe(f).error, undefined)
                    assert.deepEqual(tree(long('d')), ['ok', 'ok/x.txt', 'ok2', 'ok2/x.txt', 'ok3', 'ok3/x.txt'], bad)
                    build()
                }
            })
        })

        it(`an item with such a name inside a copied or synchronized folder is not checked`, async function() {
            fs.writeFileSync(long('src', 'a.'), 'dot')
            fs.mkdirSync(long('src', 'NUL'))
            fs.writeFileSync(long('src', 'NUL', 'x.txt'), 'x')
            assert.equal(w.fsCopyFolder(J('src'), J('d', 'n1')).error, undefined)
            assert.equal(await w.fsSyncFolder(J('src'), J('d', 'n2')), true)
            for (let n of ['n1', 'n2']) {
                assert.deepEqual(tree(long('d', n)), ['NUL', 'NUL/x.txt', 'a.', 'a.txt'])
            }
        })

        it(`names that other programs can open are accepted, and a local named pipe is not checked`, async function() {
            for (let n of ['con.txt', '.gitignore', 'a.b', '\u3000', 'COM10', 'CONSOLE']) {
                assert.deepEqual([w.fsWriteText(J('d', n), 'x').error, fs.readdirSync(long('d'))], [undefined, [n]])
                fs.unlinkSync(long('d', n))
            }
            await inBase(async () => {
                for (let [t, made] of [['a./../b1.txt', 'b1.txt'], ['NUL/../b2.txt', 'b2.txt'], ['.\\b3.txt', 'b3.txt'], ['d\\..\\b4.txt', 'b4.txt']]) {
                    assert.equal(w.fsWriteText(t, 'x').error, undefined, t)
                    assert.equal(fs.existsSync(J(made)), true, t)
                }
                process.chdir(J('d'))
                assert.equal(w.fsWriteText('..\\b5.txt', 'x').error, undefined)
                process.chdir(fdBase)
            })
            assert.deepEqual(tree(), ['b1.txt', 'b2.txt', 'b3.txt', 'b4.txt', 'b5.txt', 'd', 's.txt', 'src', 'src/a.txt']) //'a.'、'NUL'未建立
            let r = w.fsWriteText('\\\\.\\pipe\\wsemi-no-such-pipe.', 'x')
            assert.deepEqual([r.error.message, r.error.code], ['operation failed (code ENOENT)', 'ENOENT'])
        })

        it(`the name is checked after the modules, so that a missing module is reported first`, async function() {
            for (let site of SITES.filter((v) => v[3].core && !['fsDownloadFileVerify'].includes(v[0]))) { //fsDownloadFileVerify之全部路徑檢查原即先於相依
                let r = await failOf(async () => site[2](w[`${site[0]}Core`], J('d') + '\\a.', { ...depsAll, fs: {} }))
                assert.ok(/invalid opt\.fs: must be an object providing /.test(r[2]), `${site[0]}: ${r[2]}`)
            }
        })

    })

    //第1627項: 使用端於工作開始前先檢查輸出路徑, 判定須恰同寫檔函數之拒收(不多拒、不少拒)
    //  最末段含Windows不允許之字元者(R-CHKPATH-01規則6): chkPath不知該路徑為檔案或資料夾, 用MSG_NAME; 寫檔函數為MSG_FILE, 建立資料夾之函數為MSG_PARENT. 其餘訊息逐字相同
    //  受保護路徑(R-FS-PROTECTED-01)由寫檔函數先行拒收而為另一訊息, 該類另以chkPath之opt.file比對; opt.file之最末段另套更嚴之檔名規則(如拒收'nul.txt'), 故與寫檔函數對拍者只給winName
    describe(`chkPath with { winName: true } gives the same answer as the functions that write`, function() {

        //asWriter, 把chkPath之訊息換成該函數之寫法
        let MSG_NAME = (name) => `invalid ${name}: must not contain a name with control characters or <>:"|?*`
        let asWriter = (msg, p, isFolder) => (msg === MSG_NAME(p) ? (isFolder ? MSG_PARENT(p) : MSG_FILE(p)) : msg)

        //NAMES, 名稱: 拒收者、相似而可用者
        let NAMES = [...BAD, ...CHARS, 'nul', 'PRN', 'aux', 'COM0', 'lpt9', 'CONOUT$', 'com\xB2', 'b. ', 'b .', 'nul.', 'nul ', 'x:', 'ok', 'ok:s', 'nul.txt', 'con.tar.gz', 'NUL .txt', 'COM10', 'NULL', '.a', '..a', ' a', '\u3000', 'a\u3000', '...a']
        //POS, 段位: 最末、中間、首段、結尾帶分隔字元、其後接'..'、其前接'.'
        let POS = {
            'last': (mk, n) => mk('d', n),
            'middle': (mk, n) => mk('d', n, 'b.txt'),
            'first': (mk, n) => mk(n, 'b.txt'),
            'alone': (mk, n) => mk(n),
            'trailing separator': (mk, n) => mk('d', n) + '\\',
            'followed by ..': (mk, n) => mk('d', n, '..', 'b.txt'),
            'after .. and .': (mk, n) => mk('x', '..', '.', n, 'b.txt'),
        }
        let FNS = [
            ['fsWriteTextAtomicCore', 'fp', (t, o) => w.fsWriteTextAtomicCore(t, 'x', o)],
            ['fsWriteTextCore', 'fp', (t, o) => w.fsWriteTextCore(t, 'x', o)],
            ['fsCreateFolderCore', 'fd', (t, o) => w.fsCreateFolderCore(t, o)],
        ]

        for (let [fn, p, run] of FNS) {
            for (let [plat, P] of [['win32', path.win32], ['linux', path.posix]]) {
                it(`${fn}, ${plat}: ${NAMES.length} names × ${Object.keys(POS).length} positions × ${Object.keys(FORMS).length} forms, 0 different (message included)`, function() {
                    let n = 0
                    let refused = 0
                    let prot = 0
                    let parent = 0
                    let last = 0
                    let diff = []
                    for (let [form, mk] of Object.entries(FORMS)) {
                        for (let [pos, at] of Object.entries(POS)) {
                            for (let name of NAMES) {
                                let t = at(mk, name)
                                let r = run(t, { fs: makeMemFs(P, {}).fs, path: P, crypto })
                                let got = typeof r.error === 'string' && r.error.startsWith('invalid f') ? r.error : '' //入口之拒收; 其餘(寫成或fs之錯誤)為放行
                                let isFolder = fn === 'fsCreateFolderCore'
                                let isProt = !isFolder && isProtectedFilePath(t) //以受保護路徑之判定本身分辨: 只看訊息會把最末段含不允許之字元者(訊息相同)也算入
                                let one = chkPath(t, p, { [isProt ? 'file' : 'winName']: true, platform: plat })
                                last += one === MSG_NAME(p) ? 1 : 0
                                let exp = asWriter(one, p, isFolder)
                                n++
                                prot += isProt ? 1 : 0
                                refused += got.includes('reserved on Windows') ? 1 : 0
                                parent += got === MSG_PARENT(p) ? 1 : 0
                                if (got !== exp) {
                                    diff.push([form, pos, name, got, exp])
                                }
                            }
                        }
                    }
                    assert.deepEqual(diff.slice(0, 5), [])
                    assert.equal(plat === 'win32' ? parent > 0 : parent === 0, true, String(parent))
                    assert.equal(plat === 'win32' ? last > 200 : last === 0, true, String(last))
                    assert.equal(n, NAMES.length * 7 * 10)
                    assert.equal(plat === 'win32' ? refused > 500 : refused === 0, true, String(refused)) //兩種結果皆有案例
                    assert.equal(fn === 'fsCreateFolderCore' ? prot === 0 : prot > 0 && prot < n / 4, true, String(prot)) //受保護路徑只占少數, 其餘皆以winName比對
                })
            }
        }

        it(`on Windows, the real fsWriteTextAtomic and fsCreateFolder refuse exactly the paths that chkPath refuses`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let n = 0
            let refused = 0
            try {
                build()
                await inBase(async () => {
                    for (let [form, at] of Object.entries(PLACES)) {
                        for (let name of NAMES) {
                            for (let segs of [[name], [name, 'b.txt'], ['x', name]]) {
                                for (let [f, p] of [['fsWriteTextAtomic', 'fp'], ['fsCreateFolder', 'fd']]) {
                                    wipe(long('d'))
                                    fs.mkdirSync(long('d'))
                                    let t = at(...segs)
                                    let exp = asWriter(chkPath(t, p, { winName: true }), p, f === 'fsCreateFolder')
                                    let r = f === 'fsCreateFolder' ? w[f](t) : w[f](t, 'x')
                                    assert.deepEqual([r.error || '', fs.readdirSync(long('d')).length > 0], [exp, exp === ''], `${f}, ${form}, ${JSON.stringify(segs)}`)
                                    n++
                                    refused += exp === '' ? 0 : 1
                                }
                            }
                        }
                    }
                })
            }
            finally {
                wipe(long())
            }
            assert.equal(fs.existsSync(fdBase), false)
            assert.equal(n > 400 && refused > 100 && refused < n, true, `${n} ${refused}`)
        })

        it(`rd.strictPath of getOptReader passes winName and platform on`, function() {
            let rd = getOptReader('t', { fpOut: 'nul/a.txt' })
            assert.throws(() => rd.strictPath('fpOut', '', { file: true, winName: true, platform: 'win32' }), { message: MSG('opt.fpOut') })
            assert.equal(rd.strictPath('fpOut', '', { file: true, winName: true, platform: 'linux' }), 'nul/a.txt')
            assert.equal(rd.strictPath('fpOut', '', { file: true }), 'nul/a.txt')
            let rd2 = getOptReader('t', { fpOut: 'C:/x/a:b.txt' })
            assert.throws(() => rd2.strictPath('fpOut', '', { winName: true, platform: 'win32' }), { message: 'invalid opt.fpOut: must not contain a name with control characters or <>:"|?*' })
            assert.equal(rd2.strictPath('fpOut', '', { winName: true, platform: 'linux' }), 'C:/x/a:b.txt')
        })
    })

    describe(`the Core functions with the semantics of another platform (opt.path)`, function() {

        let P = path.posix
        let W = path.win32

        //mem, 記憶體檔案系統: 來源檔、來源夾與放目標之夾
        let mem = (p) => {
            let r = p === P ? '/w' : 'C:\\w'
            let m = makeMemFs(p, { files: { [p.join(r, 's.txt')]: 's', [p.join(r, 'src', 'a.txt')]: 'a' }, dirs: [p.join(r, 'd')] })
            return { m, r, s: p.join(r, 's.txt'), src: p.join(r, 'src'), d: p.join(r, 'd'), o: { fs: m.fs, path: p, crypto, Readable, pipeline } }
        }

        //CORES, 收opt.path之Core: 呼叫(記憶體檔案系統k, 目標t)
        let CORES = [
            ['fsWriteTextCore', 'fp', (f, k, t) => f(t, 'x', k.o)],
            ['fsWriteJsonCore', 'fp', (f, k, t) => f(t, { a: 1 }, k.o)],
            ['fsWriteTextAtomicCore', 'fp', (f, k, t) => f(t, 'x', k.o)],
            ['fsWriteBufferAtomicCore', 'fp', (f, k, t) => f(t, new Uint8Array([1]), k.o)],
            ['fsCreateFileCore', 'fp', (f, k, t) => f(t, 'x', k.o)],
            ['fsAppendLineCore', 'fp', (f, k, t) => f(t, 'x', k.o)],
            ['fsCopyFileCore', 'fpTar', (f, k, t) => f(k.s, t, k.o)],
            ['fsCopyFileSafeCore', 'fpTar', (f, k, t) => f(k.s, t, k.o)],
            ['fsMergeFilesCore', 'fpOut', (f, k, t) => f([k.s], t, k.o)],
            ['fsDownloadFileCore', 'fpOut', (f, k, t) => f(U, t, k.o)],
            ['fsRenameFileCore', 'fpNew', (f, k, t) => f(k.s, t, k.o)],
            ['fsRenameFileSafeCore', 'fpNew', (f, k, t) => f(k.s, t, k.o)],
            ['fsCreateFolderCore', 'fd', (f, k, t) => f(t, k.o)],
            ['fsCleanFolderCore', 'fd', (f, k, t) => f(t, k.o)],
            ['fsRenameFolderCore', 'fdNew', (f, k, t) => f(k.src, t, k.o)],
            ['fsRenameFolderSafeCore', 'fdNew', (f, k, t) => f(k.src, t, k.o)],
            ['fsCopyFolderCore', 'fpTar', (f, k, t) => f(k.src, t, k.o)],
            ['fsCopyFolderSafeCore', 'fpTar', (f, k, t) => f(k.src, t, k.o)],
            ['fsSyncFolderCore', 'fdTar', (f, k, t) => f(k.src, t, k.o)],
        ]

        let fetchOld = null
        before(function() {
            fetchOld = globalThis.fetch
            globalThis.fetch = fetchFake
        })
        after(function() {
            globalThis.fetch = fetchOld
        })

        for (let [name, param, run] of CORES) {

            it(`${name}: with '/' as the separator every name is created as written; with '\\' the same names are refused on every platform`, async function() {
                for (let bad of BAD) {
                    for (let last of [true, false]) {
                        let k = mem(P)
                        let t = last ? P.join(k.d, bad) : P.join(k.d, bad, 'b')
                        assert.deepEqual([await failOf(async () => run(w[name], k, t)), k.m.has(t)], [null, true], `posix ${JSON.stringify(t)}`)

                        k = mem(W)
                        t = last ? W.join(k.d, 'x') + bad : W.join(k.d, 'x') + bad + '\\b' //名稱前加字元者不屬保留名, 另以原名稱驗
                        for (let [v, refused] of [[`${k.d}\\${bad}${last ? '' : '\\b'}`, true], [t, !/^(NUL|con|COM1|LPT\xB9|CONIN\$)/.test(bad)]]) {
                            let n = k.m.ops.length
                            let r = await failOf(async () => run(w[name], k, v))
                            assert.equal(r !== null && r[2] === MSG(param), refused, `win32 ${JSON.stringify(v)}: ${JSON.stringify(r)}`)
                            if (refused) {
                                assert.equal(k.m.ops.length, n)
                            }
                        }
                    }
                }
            })
        }

        it(`names with a character that Windows does not allow: created as written with '/' as the separator, refused with '\\'; half of a surrogate pair is refused with both; nothing is written`, async function() {
            for (let [name, param, run] of CORES) {
                for (let last of [true, false]) {
                    for (let bad of CHARS) {
                        let k = mem(P)
                        let t = last ? P.join(k.d, bad) : P.join(k.d, bad, 'b')
                        assert.deepEqual([await failOf(async () => run(w[name], k, t)), k.m.has(t)], [null, true], `${name} posix ${JSON.stringify(t)}`)

                        k = mem(W)
                        let n = k.m.ops.length
                        let r = await failOf(async () => run(w[name], k, `${k.d}\\${bad}${last ? '' : '\\b'}`))
                        assert.deepEqual([r[2], k.m.ops.length], [last && !/Folder/.test(name) ? MSG_FILE(param) : MSG_PARENT(param), n], `${name} win32 ${JSON.stringify(t)}`)
                    }
                    for (let bad of LONES) {
                        for (let p of [P, W]) {
                            let k = mem(p)
                            let n = k.m.ops.length
                            let r = await failOf(async () => run(w[name], k, last ? p.join(k.d, bad) : p.join(k.d, bad, 'b')))
                            assert.deepEqual([r[2], k.m.ops.length], [MSG_LONE(param), n], `${name} ${p.sep}`)
                        }
                    }
                }
            }
        })

        it(`fsWriteJsonCore checks the name before it serializes the value, so that toJSON of the value is not called for a name that is refused`, function() {
            let n = 0
            let inp = {
                toJSON: () => {
                    n++
                    return { a: 1 }
                }
            }
            let k = mem(W)
            assert.deepEqual([w.fsWriteJsonCore(W.join(k.d, 'x') + '.', inp, k.o), n], [{ error: MSG('fp') }, 0])
            assert.deepEqual([w.fsWriteJsonCore(W.join(k.d, 'x'), inp, k.o).error, n], [undefined, 1]) //對照: 名稱可用者有呼叫
        })

        it(`fsCopyFolderCore with a target inside the source (opt.funSkip): the platform of opt.path is used when the target is created`, function() {
            let k = mem(P)
            let t = P.join(k.src, 'NUL', 'a.')
            let r = w.fsCopyFolderCore(k.src, t, { ...k.o, funSkip: (rel) => rel === 'NUL' })
            assert.deepEqual([r.error, k.m.has(P.join(t, 'a.txt'))], [undefined, true])
        })

    })

})
