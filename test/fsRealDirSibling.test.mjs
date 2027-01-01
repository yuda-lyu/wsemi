import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import { fileURLToPath } from 'url'
import fsIsFolder from '../src/fsIsFolder.mjs'
import fsIsFolderCore from '../src/fsIsFolderCore.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsCleanFolder from '../src/fsCleanFolder.mjs'
import fsCleanFolderCore from '../src/fsCleanFolderCore.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import fsCopyFolderSafe from '../src/fsCopyFolderSafe.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsRenameFolderSafe from '../src/fsRenameFolderSafe.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import { isListedLink } from '../src/_fsLink.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, makeMountLink, snapshot, removeSandbox } from './tools/linkSandbox.mjs'
import { errShape, stateShape } from './tools/fsErrExpect.mjs'

let __dirname = path.dirname(fileURLToPath(import.meta.url))

let MSG_FD = 'invalid fd: must be a folder or not exist'
let MSG_COPY_TAR = 'invalid copy target: must not be or cross a link inside fpTar'
let MSG_COPY_SRC = 'invalid fpSrc: must not contain a link'
let MSG_COPY_SRC_FOLDER = 'invalid fpSrc: must be an existing folder'
let MSG_SYNC_TAR = 'invalid sync target: must not be or cross a link inside fdTar'
let MSG_SYNC_SRC = 'invalid fdSrc: must not contain a link'
let MSG_SYNC_SRC_FOLDER = 'invalid fdSrc: must be an existing folder'
let MSG_SAFE_COPY_TAR = 'invalid fpTar: must be a folder or not exist'
let MSG_SAFE_RENAME_TAR = 'invalid fdNew: must be a folder or not exist'


//countFs, 注入用之fs: 記錄readdirSync之呼叫次數(全部、以withFileTypes呼叫者); 其餘方法同原fs
function countFs(base) {
    let n = { all: 0, wft: 0 }
    let f = {
        ...base,
        readdirSync: (fd, opt) => {
            n.all++
            if (opt && opt.withFileTypes === true) {
                n.wft++
            }
            return base.readdirSync(fd, opt)
        },
    }
    return { f, n }
}


//aliasFs, 注入用之fs: 把map之鍵(其他寫法之路徑, 如大小寫不同、8.3短名、尾端點)換成值(實際之路徑)後交給原fs(模擬Windows之路徑解析); realpathSync回實際路徑
function aliasFs(base, map) {
    let a = (fp) => (Object.prototype.hasOwnProperty.call(map, fp) ? map[fp] : fp)
    return {
        ...base,
        statSync: (fp, ...r) => base.statSync(a(fp), ...r),
        lstatSync: (fp, ...r) => base.lstatSync(a(fp), ...r),
        realpathSync: (fp) => base.realpathSync(a(fp)),
    }
}


//規格: 規則帳本R-FS-REALDIR-01規則1、3(第745項): 掛載點型目錄連結指向同一上層資料夾內之他項者(lstat回報為資料夾、實際上層與字面上層相同), 實際路徑之最末段與名稱不同(只不分大小寫; 尾端點與空白照字面, 第745項收尾輪之更正)時列舉上層一次, 該名稱之Dirent為連結即視同連結; 一般資料夾不多任何列舉; 判定、清空、複製、同步與Safe系皆經同一判定(src/_fsLink.mjs之isRedirectDir). 規則1之兩側去尾端分隔字元: UNC分享根下一層之實體資料夾為資料夾
describe(`fs 指向同一上層資料夾內他項之掛載點型目錄連結、UNC分享根下一層(R-FS-REALDIR-01規則1、3)`, function() {

    describe(`實體檔案系統(Windows: junction之指向以磁碟區GUID路徑表示; 連結與指向處同在一個上層資料夾)`, function() {

        let root = path.join(__dirname, '_tmp', 'fsRealDirSibling')
        let n = 0

        before(function() {
            if (process.platform !== 'win32') {
                this.skip() //此類連結只在Windows; 其他平台以下方之記憶體fs驗
            }
            removeSandbox(root)
            fs.mkdirSync(root, { recursive: true })
        })
        after(function() {
            removeSandbox(root) //先逐一拆除連結並回驗指向處仍在, 再遞迴刪除
            assert.ok(!fs.existsSync(root))
        })

        //mk, 建立夾具: p之內有other(指向處, 含keep.txt與sub/s.txt)與m(掛載點型連結→p/other); 回傳路徑與指向處之快照
        let mk = () => {
            n++
            let d = path.join(root, `c${n}`)
            let p = path.join(d, 'p')
            let other = path.join(p, 'other')
            let m = path.join(p, 'm')
            fs.mkdirSync(path.join(other, 'sub'), { recursive: true })
            fs.writeFileSync(path.join(other, 'keep.txt'), 'K')
            fs.writeFileSync(path.join(other, 'sub', 's.txt'), 'S')
            assert.ok(makeMountLink(other, m), 'can not create a mount-type junction on this Windows machine') //本機實測可建立(不需系統管理員); 建不出即失敗, 不靜默略過
            let st = fs.lstatSync(m)
            assert.ok(st.isDirectory() && !st.isSymbolicLink(), 'precondition: lstat reports the link as a folder')
            assert.strict.strictEqual(path.dirname(fs.realpathSync.native(m)), fs.realpathSync.native(p), 'precondition: the real parent equals the literal parent')
            return { d, p, other, m, otherSnap: () => snapshot(other) }
        }
        let other0 = ['f keep.txt=K', 'd sub', 'f sub/s.txt=S']

        it(`as the target itself: fsIsFolder is false (any letter case, trailing separator); fsCreateFolder, fsDeleteFolder and fsCleanFolder return '${MSG_FD}' and the pointed sibling is unchanged`, function() {
            let { p, other, m, otherSnap } = mk()
            assert.strict.strictEqual(fsIsFolder(m), false)
            assert.strict.strictEqual(fsIsFolder(path.join(p, 'M')), false) //名稱大小寫不同: 列舉之比對不分大小寫
            assert.strict.strictEqual(fsIsFolder(m.toUpperCase()), false)
            assert.strict.strictEqual(fsIsFolder(m + '\\'), false)
            assert.strict.strictEqual(fsIsFolder(other), true) //對照
            assert.strict.strictEqual(fsIsFolder(p), true) //對照
            assert.strict.deepStrictEqual(errShape(fsCreateFolder(m).error), stateShape(MSG_FD, 'ENOTDIR')) //狀態不合(R-FS-STATEERR-01)
            assert.strict.deepStrictEqual(errShape(fsDeleteFolder(m).error), stateShape(MSG_FD, 'ENOTDIR'))
            assert.strict.deepStrictEqual(errShape(fsCleanFolder(m).error), stateShape(MSG_FD, 'ENOTDIR')) //修前: 清空其指向之other
            assert.ok(fs.existsSync(m))
            assert.strict.deepStrictEqual(otherSnap(), other0)
        })

        //規格(第745項收尾輪, 主控更正): 比較鍵只不分大小寫, 尾端點與空白照字面; 連結與其指向之同層他項名稱只差尾端點或空白者仍為連結
        for (let [ln, tg] of [['t', 't.'], ['t', 't '], ['t.', 't'], ['t ', 't']]) {
            it(`a mount ${JSON.stringify(ln)} pointing to the sibling ${JSON.stringify(tg)}: fsIsFolder is false, fsCleanFolder returns '${MSG_FD}', the sibling is unchanged`, function() {
                n++
                let d = path.join(root, `c${n}`)
                fs.mkdirSync(path.join(d, tg, 'sub'), { recursive: true })
                fs.writeFileSync(path.join(d, tg, 'keep.txt'), 'K')
                fs.writeFileSync(path.join(d, tg, 'sub', 's.txt'), 'S')
                assert.strict.deepStrictEqual(fs.readdirSync(d), [tg], 'precondition: Node creates the name literally')
                assert.ok(makeMountLink(path.join(d, tg), path.join(d, ln)), 'can not create a mount-type junction on this Windows machine')
                assert.strict.deepStrictEqual(fs.readdirSync(d).sort(), [ln, tg].sort(), 'precondition: the link and the sibling are two entries')
                assert.strict.strictEqual(fsIsFolder(path.join(d, ln)), false) //修前(去尾端點與空白): true
                assert.strict.strictEqual(fsIsFolder(path.join(d, tg)), true) //對照
                assert.strict.deepStrictEqual(errShape(fsCleanFolder(path.join(d, ln)).error), stateShape(MSG_FD, 'ENOTDIR')) //修前: 清空其指向之他項
                assert.ok(fs.existsSync(path.join(d, ln)))
                assert.strict.deepStrictEqual(snapshot(path.join(d, tg)), other0)
            })
        }

        it(`real folders named 'plain' and 'plain.' are both folders in any letter case without listing the parent, and cleaning one leaves the other`, function() {
            n++
            let d = path.join(root, `c${n}`)
            fs.mkdirSync(path.join(d, 'plain'), { recursive: true })
            fs.mkdirSync(path.join(d, 'plain.'))
            fs.writeFileSync(path.join(d, 'plain', 'a.txt'), 'A')
            fs.writeFileSync(path.join(d, 'plain.', 'b.txt'), 'B')
            assert.strict.deepStrictEqual(fs.readdirSync(d), ['plain', 'plain.'], 'precondition: Node creates both names literally')
            let { f, n: c } = countFs(fs)
            for (let x of ['plain', 'plain.', 'PLAIN.', 'Plain']) {
                assert.strict.strictEqual(fsIsFolderCore(path.join(d, x), { fs: f }), true, x)
            }
            assert.strict.deepStrictEqual(c, { all: 0, wft: 0 }) //實體資料夾之大小寫寫法: 相同鍵即止, 不列舉
            assert.ok(fsCleanFolder(path.join(d, 'plain.')).success)
            assert.strict.deepStrictEqual(fs.readdirSync(path.join(d, 'plain.')), [])
            assert.strict.deepStrictEqual(snapshot(path.join(d, 'plain')), ['f a.txt=A'])
        })

        it(`as the source: fsCopyFolder returns '${MSG_COPY_SRC_FOLDER}' and fsSyncFolder rejects '${MSG_SYNC_SRC_FOLDER}', writing nothing`, async function() {
            let { d, m, otherSnap } = mk()
            for (let useSync of [true, false]) {
                let r = await fsCopyFolder(m, path.join(d, 'to'), { useSync })
                assert.strict.deepStrictEqual(errShape(r.error), stateShape(MSG_COPY_SRC_FOLDER, 'ENOTDIR'))
            }
            let err = await fsSyncFolder(m, path.join(d, 'to2')).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(err), stateShape(MSG_SYNC_SRC_FOLDER, 'ENOTDIR'))
            assert.ok(!fs.existsSync(path.join(d, 'to')) && !fs.existsSync(path.join(d, 'to2')))
            assert.strict.deepStrictEqual(otherSnap(), other0)
        })

        it(`as the sync target itself: treated like a given link (whole copy written into it), nothing in the pointed sibling is deleted`, async function() {
            let { d, m, otherSnap } = mk()
            fs.mkdirSync(path.join(d, 'from'))
            fs.writeFileSync(path.join(d, 'from', 'a.txt'), 'A')
            let b = await fsSyncFolder(path.join(d, 'from'), m)
            assert.strict.strictEqual(b, true)
            assert.strict.deepStrictEqual(otherSnap(), ['f a.txt=A', ...other0]) //修前: 視為實體資料夾而差異同步, 刪除keep.txt與sub
        })

        it(`as an item inside: copying from or into the parent and syncing from or into it are rejected with the link messages, writing and deleting nothing`, async function() {
            let { d, p, otherSnap } = mk()
            for (let useSync of [true, false]) {
                let r1 = await fsCopyFolder(p, path.join(d, `to${useSync}`), { useSync })
                assert.strict.deepStrictEqual(errShape(r1.error), stateShape(MSG_COPY_SRC, 'EINVAL'), `copy from, useSync=${useSync}`)
                assert.ok(!fs.existsSync(path.join(d, `to${useSync}`, 'm')))
            }
            fs.mkdirSync(path.join(d, 'from', 'm'), { recursive: true })
            fs.writeFileSync(path.join(d, 'from', 'm', 'keep.txt'), 'COPIED')
            fs.writeFileSync(path.join(d, 'from', 'm', 'new.txt'), 'NEW')
            for (let useSync of [true, false]) {
                let r2 = await fsCopyFolder(path.join(d, 'from'), p, { useSync })
                assert.strict.deepStrictEqual(errShape(r2.error), stateShape(MSG_COPY_TAR, 'EINVAL'), `copy into, useSync=${useSync}`)
            }
            let e1 = await fsSyncFolder(path.join(d, 'from'), p).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(e1), stateShape(MSG_SYNC_TAR, 'EINVAL'))
            fs.mkdirSync(path.join(d, 'to3'))
            let e2 = await fsSyncFolder(p, path.join(d, 'to3')).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(e2), stateShape(MSG_SYNC_SRC, 'EINVAL'))
            assert.strict.deepStrictEqual(fs.readdirSync(path.join(d, 'to3')), [])
            assert.strict.deepStrictEqual(otherSnap(), other0)
        })

        it(`as an item inside: fsCleanFolderCore removes it with rmdirSync only (not rmSync recursion)`, function() {
            let { p } = mk()
            let calls = []
            let f = {
                ...fs,
                rmSync: (fp, o) => {
                    calls.push(`rm ${path.basename(fp)}`)
                    return fs.rmSync(fp, o)
                },
                rmdirSync: (fp) => {
                    calls.push(`rmdir ${path.basename(fp)}`)
                    return fs.rmdirSync(fp)
                },
            }
            let r = fsCleanFolderCore(p, { fs: f, path })
            assert.ok(r.success, String(r.error))
            assert.strict.deepStrictEqual(calls.sort(), ['rm other', 'rmdir m']) //修前: rm m
            assert.strict.deepStrictEqual(fs.readdirSync(p), [])
        })

        it(`Safe family as the target with overwrite: rejected through the same judgment, the pointed sibling unchanged`, function() {
            let { d, m, otherSnap } = mk()
            fs.mkdirSync(path.join(d, 'from'))
            fs.writeFileSync(path.join(d, 'from', 'a.txt'), 'A')
            assert.strict.deepStrictEqual(errShape(fsCopyFolderSafe(path.join(d, 'from'), m, { overwrite: true }).error), stateShape(MSG_SAFE_COPY_TAR, 'ENOTDIR'))
            assert.strict.deepStrictEqual(errShape(fsRenameFolderSafe(path.join(d, 'from'), m, { overwrite: true }).error), stateShape(MSG_SAFE_RENAME_TAR, 'ENOTDIR'))
            assert.ok(fs.existsSync(path.join(d, 'from', 'a.txt')))
            assert.strict.deepStrictEqual(otherSnap(), other0)
        })

        it(`the parent is listed once for such a link, and never for real folders, files, junctions and symbolic links (fsIsFolderCore)`, function() {
            let { d, p, other, m } = mk()
            let { f, n } = countFs(fs)
            assert.strict.strictEqual(fsIsFolderCore(m, { fs: f }), false)
            assert.strict.deepStrictEqual(n, { all: 1, wft: 1 })
            n.all = n.wft = 0
            let j = path.join(d, 'j')
            makeLink(other, j) //一般junction(lstat為連結)
            let fp = path.join(other, 'keep.txt')
            for (let x of [p, other, other.toUpperCase(), other + '\\', path.join(p, 'OTHER'), j, fp, path.join(d, 'none')]) {
                fsIsFolderCore(x, { fs: f })
            }
            assert.strict.deepStrictEqual(n, { all: 0, wft: 0 }) //一般資料夾(含大小寫不同、尾端分隔字元)不列舉
        })

        it(`clean, copy, sync and the Safe family list no parent for ordinary trees (folders, files)`, async function() {
            let { d } = mk()
            let src = path.join(d, 'src')
            fs.mkdirSync(path.join(src, 'a', 'b'), { recursive: true })
            fs.writeFileSync(path.join(src, 'x.txt'), 'X')
            fs.writeFileSync(path.join(src, 'a', 'y.txt'), 'Y')
            fs.writeFileSync(path.join(src, 'a', 'b', 'z.txt'), 'Z')
            let mkTar = (name) => {
                let t = path.join(d, name)
                fs.mkdirSync(path.join(t, 'old'), { recursive: true })
                fs.writeFileSync(path.join(t, 'old', 'o.txt'), 'O')
                return t
            }
            let { f, n } = countFs(fs)
            let r1 = fsCopyFolderCore(src, path.join(d, 'cp'), { fs: f, path, useSync: true })
            assert.ok(r1.success, String(r1.error))
            let r2 = await fsSyncFolderCore(src, mkTar('sy'), { fs: f, path, crypto })
            assert.strict.strictEqual(r2, true)
            let r3 = fsCopyFolderSafeCore(src, mkTar('cs'), { fs: f, path, overwrite: true })
            assert.ok(r3.success, String(r3.error))
            let r4 = fsRenameFolderSafeCore(path.join(d, 'cp'), mkTar('rs'), { fs: f, path, overwrite: true })
            assert.ok(r4.success, String(r4.error))
            let r5 = fsCleanFolderCore(path.join(d, 'sy'), { fs: f, path })
            assert.ok(r5.success, String(r5.error))
            assert.ok(n.all > 0, 'precondition: the walks list folders')
            assert.strict.strictEqual(n.wft, 0) //修前: Safe系取代既存目標時每次列舉上層一次
        })

    })

    describe(`實體檔案系統之UNC(Windows: 本機回送之系統管理分享, 唯讀)`, function() {

        let sysRoot = process.env.SystemRoot || 'C:\\Windows'
        let drive = sysRoot.slice(0, 1)
        let rest = sysRoot.slice(3)
        let unc = `\\\\localhost\\${drive}$\\${rest}`

        before(function() {
            if (process.platform !== 'win32') {
                this.skip() //UNC只在Windows
            }
            assert.ok(fs.statSync(unc).isDirectory(), 'precondition: the loopback administrative share is readable') //不可讀即失敗, 不靜默略過
        })

        it(`a real folder directly under the share root is a folder (fsIsFolder, any spelling), without listing the parent`, function() {
            assert.strict.strictEqual(fsIsFolder(unc), true) //修前: false
            assert.strict.strictEqual(fsIsFolder(unc + '\\'), true)
            assert.strict.strictEqual(fsIsFolder(unc.replace('localhost', 'LOCALHOST').toLowerCase()), true)
            assert.strict.strictEqual(fsIsFolder(unc.replaceAll('\\', '/')), true)
            assert.strict.strictEqual(fsIsFolder(path.join(unc, 'System32')), true) //對照: 更深之層修前即為true
            assert.strict.strictEqual(fsIsFolder(`\\\\localhost\\${drive}$`), true) //對照: 分享根本身
            let { f, n } = countFs(fs)
            assert.strict.strictEqual(fsIsFolderCore(unc, { fs: f }), true)
            assert.strict.deepStrictEqual(n, { all: 0, wft: 0 })
        })

    })

    describe(`記憶體fs(Windows語意path.win32; 與執行平台無關)`, function() {

        let p = path.win32
        let init = () => makeMemFs(p, {
            files: { 'C:\\w\\p\\other\\keep.txt': 'K', 'C:\\w\\from\\m\\new.txt': 'NEW', 'C:\\w\\to\\t.txt': 'T' },
            mounts: { 'C:\\w\\p\\m': 'C:\\w\\p\\other' },
        })
        let otherOf = (m) => m.snapshot().filter((s) => s.slice(2).startsWith('C:\\w\\p\\other'))
        let other0 = ['d C:\\w\\p\\other', 'f C:\\w\\p\\other\\keep.txt=K']

        it(`precondition: lstat reports the mount as a folder, its real parent equals its literal parent, and the listing reports it as a link`, function() {
            let m = init()
            let s = m.fs.lstatSync('C:\\w\\p\\m')
            assert.ok(s.isDirectory() && !s.isSymbolicLink())
            assert.strict.strictEqual(p.dirname(m.fs.realpathSync('C:\\w\\p\\m')), 'C:\\w\\p')
            let ent = m.fs.readdirSync('C:\\w\\p', { withFileTypes: true }).find((e) => e.name === 'm')
            assert.ok(ent.isSymbolicLink())
        })

        it(`fsIsFolderCore is false for the mount (listing once), true for real folders (no listing)`, function() {
            let m = init()
            let { f, n } = countFs(m.fs)
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p\\m', { fs: f }), false)
            assert.strict.deepStrictEqual(n, { all: 1, wft: 1 })
            n.all = n.wft = 0
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p\\other', { fs: f }), true)
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p', { fs: f }), true)
            assert.strict.deepStrictEqual(n, { all: 0, wft: 0 })
        })

        //規格(第745項收尾輪, 主控更正): 比較鍵只不分大小寫, 尾端點與空白照字面(Node之fs照字面處理, 't'與't.'為兩個目錄項)
        it(`the name is compared without letter case only; a real folder named otherwise (8.3 short name) is still a folder`, function() {
            let m = init()
            m.fs.mkdirSync('C:\\w\\p\\longfoldername')
            let a = aliasFs(m.fs, {
                'C:\\w\\p\\M': 'C:\\w\\p\\m', //大小寫不同之寫法(Windows之解析)
                'C:\\w\\p\\OTHER': 'C:\\w\\p\\other',
                'C:\\w\\p\\LONGFO~1': 'C:\\w\\p\\longfoldername', //8.3短名: 列舉中無此名
            })
            let { f, n } = countFs(a)
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p\\M', { fs: f }), false)
            assert.strict.strictEqual(n.wft, 1)
            n.all = n.wft = 0
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p\\OTHER', { fs: f }), true)
            assert.strict.strictEqual(n.wft, 0) //最末段只差大小寫: 不列舉
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p\\LONGFO~1', { fs: f }), true)
            assert.strict.strictEqual(n.wft, 1) //最末段不同: 列舉一次, 列舉中找不到而依實際路徑之判定
        })

        it(`isListedLink: a name that is not in the listing is not a link, whatever the other entries are; without an exact name the first one that differs only in case counts`, function() {
            let ls = (...es) => ({ readdirSync: () => es.map(([name, link]) => ({ name, isSymbolicLink: () => link })) })
            assert.strict.strictEqual(isListedLink('C:\\w\\p', 'LONGFO~1', { fs: ls(['a', true], ['longfoldername', false]) }), false)
            assert.strict.strictEqual(isListedLink('C:\\w\\p', 'AB', { fs: ls(['x', true], ['ab', false], ['aB', true]) }), false)
            assert.strict.strictEqual(isListedLink('C:\\w\\p', 'AB', { fs: ls(['x', false], ['ab', true], ['aB', false]) }), true)
        })

        //規格同上: 連結與其指向之同層他項名稱只差尾端點或空白者仍為連結(比較鍵為winNameKey); 列舉中依字面之名稱(不分大小寫)找目錄項, 不以去尾端字元後同名之他項判定
        //  整串轉大寫或foldFileName相同而磁碟上為兩個目錄項者(ı與I、ß與SS、k與U+212A)同此
        let dotCases = [['t', 't.'], ['t', 't '], ['t.', 't'], ['t ', 't'], ['t', 'T.'], ['\u0131', 'I'], ['\u00df', 'SS'], ['k', '\u212a'], ['\u00e5', '\u212b']]
        for (let [ln, tg] of dotCases) {
            it(`a mount ${JSON.stringify(ln)} pointing to the sibling ${JSON.stringify(tg)} is a link; fsCleanFolderCore rejects it and the sibling keeps its content`, function() {
                let m = makeMemFs(p, { files: { [`C:\\w\\q\\${tg}\\keep.txt`]: 'K' }, mounts: { [`C:\\w\\q\\${ln}`]: `C:\\w\\q\\${tg}` } })
                let { f, n } = countFs(m.fs)
                assert.strict.strictEqual(fsIsFolderCore(`C:\\w\\q\\${ln}`, { fs: f }), false)
                assert.strict.strictEqual(n.wft, 1)
                assert.strict.strictEqual(fsIsFolderCore(`C:\\w\\q\\${tg}`, { fs: f }), true) //他項本身為實體資料夾
                assert.strict.deepStrictEqual(errShape(fsCleanFolderCore(`C:\\w\\q\\${ln}`, { fs: m.fs, path: p }).error), stateShape(MSG_FD, 'ENOTDIR'))
                assert.strict.strictEqual(m.read(`C:\\w\\q\\${tg}\\keep.txt`), 'K')
            })
        }

        it(`the listing is searched by the literal name: a mount 'x.' is a link although a real folder 'x' sits next to it`, function() {
            let m = makeMemFs(p, { files: { 'C:\\w\\q\\y\\keep.txt': 'K', 'C:\\w\\q\\x\\own.txt': 'O' }, mounts: { 'C:\\w\\q\\x.': 'C:\\w\\q\\y' } })
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\q\\x.', { fs: m.fs }), false)
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\q\\x', { fs: m.fs }), true) //對照: 字面名稱之實體資料夾
        })

        it(`without readdirSync the listing check is not made (documented); a listing that throws makes it not a folder (fail closed)`, function() {
            let m = init()
            let noList = { statSync: m.fs.statSync, lstatSync: m.fs.lstatSync, realpathSync: m.fs.realpathSync }
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p\\m', { fs: noList }), true)
            let bad = {
                ...m.fs,
                readdirSync: () => {
                    throw Object.assign(new Error('x'), { code: 'EPERM' })
                },
            }
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p\\m', { fs: bad }), false)
            assert.strict.strictEqual(fsIsFolderCore('C:\\w\\p\\other', { fs: bad }), true) //一般資料夾不列舉, 列舉拋錯不影響
        })

        it(`fsCleanFolderCore: the mount as the target returns '${MSG_FD}'; inside the cleaned folder it is removed with rmdirSync`, function() {
            let m = init()
            assert.strict.deepStrictEqual(errShape(fsCleanFolderCore('C:\\w\\p\\m', { fs: m.fs, path: p }).error), stateShape(MSG_FD, 'ENOTDIR'))
            assert.strict.deepStrictEqual(otherOf(m), other0)
            let r = fsCleanFolderCore('C:\\w\\p', { fs: m.fs, path: p })
            assert.ok(r.success, String(r.error))
            assert.ok(m.ops.includes('rmdir C:\\w\\p\\m'))
            assert.ok(!m.ops.includes('rm C:\\w\\p\\m'))
        })

        for (let useSync of [true, false]) {
            it(`fsCopyFolderCore(useSync=${useSync}): from a folder containing the mount '${MSG_COPY_SRC}', into it '${MSG_COPY_TAR}', the mount as the source '${MSG_COPY_SRC_FOLDER}'`, async function() {
                let m = init()
                assert.strict.deepStrictEqual(errShape((await fsCopyFolderCore('C:\\w\\p', 'C:\\w\\cp', { fs: m.fs, path: p, useSync })).error), stateShape(MSG_COPY_SRC, 'EINVAL'))
                assert.strict.deepStrictEqual(errShape((await fsCopyFolderCore('C:\\w\\from', 'C:\\w\\p', { fs: m.fs, path: p, useSync })).error), stateShape(MSG_COPY_TAR, 'EINVAL'))
                assert.strict.deepStrictEqual(errShape((await fsCopyFolderCore('C:\\w\\p\\m', 'C:\\w\\cp', { fs: m.fs, path: p, useSync })).error), stateShape(MSG_COPY_SRC_FOLDER, 'ENOTDIR'))
                assert.strict.deepStrictEqual(m.ops, [])
            })
        }

        it(`fsSyncFolderCore: into a folder containing the mount '${MSG_SYNC_TAR}', from it '${MSG_SYNC_SRC}', nothing deleted or written`, async function() {
            let m = init()
            let e1 = await fsSyncFolderCore('C:\\w\\from', 'C:\\w\\p', { fs: m.fs, path: p, crypto }).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(e1), stateShape(MSG_SYNC_TAR, 'EINVAL'))
            let e2 = await fsSyncFolderCore('C:\\w\\p', 'C:\\w\\to', { fs: m.fs, path: p, crypto }).then(() => null, (e) => e)
            assert.strict.deepStrictEqual(errShape(e2), stateShape(MSG_SYNC_SRC, 'EINVAL'))
            assert.strict.deepStrictEqual(m.ops, [])
        })

        it(`UNC: realpathSync.native reports a share root without the trailing separator (emulated); a folder directly under it is a folder`, function() {
            let m = makeMemFs(p, { files: { '\\\\srv\\share\\x\\a.txt': 'A', '\\\\srv\\share\\x\\y\\b.txt': 'B' } })
            let real = (fp) => {
                let r = m.fs.realpathSync(fp)
                return /^\\\\[^\\]+\\[^\\]+\\$/.test(r) ? r.slice(0, -1) : r //同Node之realpathSync.native對分享根之回傳('\\srv\share')
            }
            let f = { ...m.fs, realpathSync: real }
            assert.strict.strictEqual(real('\\\\srv\\share\\'), '\\\\srv\\share')
            assert.strict.strictEqual(fsIsFolderCore('\\\\srv\\share\\x', { fs: f }), true) //修前: false
            assert.strict.strictEqual(fsIsFolderCore('\\\\srv\\share\\x\\', { fs: f }), true)
            assert.strict.strictEqual(fsIsFolderCore('\\\\srv\\share\\x\\y', { fs: f }), true) //對照
        })

    })

})
