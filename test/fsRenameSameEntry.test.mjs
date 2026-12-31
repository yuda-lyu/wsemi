import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import fsRenameFile from '../src/fsRenameFile.mjs'
import fsRenameFileCore from '../src/fsRenameFileCore.mjs'
import fsRenameFileSafe from '../src/fsRenameFileSafe.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFolder from '../src/fsRenameFolder.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import fsRenameFolderSafe from '../src/fsRenameFolderSafe.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import { makeLink } from './tools/linkSandbox.mjs'
import { mkRoot, rmRoot, put, mkErr, evOf } from './tools/fsSafeKit.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規格: 四個改名函數之JSDoc「fpNew(fdNew)為fpOld(fdOld)同一目錄項之另一寫法者(如Windows之只差大小寫)直接改名」; 規則帳本R-FS-SAFE-01規則18(sgud/rule/rulebook_fssafe_name.md)
//  判定四項皆成立: 最末段字面不同、種類相同(連結不算)、lstatSync({ bigint: true })之dev與非0之ino相同、檔案之nlink為1
let NAME = 'renameSameEntry'
let M_FILE_EXISTS = stateErr('invalid fpNew: must not already exist', 'EEXIST')
let M_FILE_SAME = stateErr('invalid fpNew: must not be the same file as fpOld', 'EINVAL')
let M_DIR_EXISTS = stateErr('invalid fdNew: must not already exist', 'EEXIST')
let M_DIR_OVERLAP = stateErr('invalid fdNew: must not be the same as, inside, or contain fdOld', 'EINVAL')

//fns, 四函數之對外版與Core; rej為「不屬同一目錄項之另一寫法」時既有之拒收訊息(依overwrite)
let fns = [
    { name: 'fsRenameFile', dir: false, safe: false, fn: fsRenameFile, core: fsRenameFileCore, rej: () => M_FILE_EXISTS },
    { name: 'fsRenameFileSafe', dir: false, safe: true, fn: fsRenameFileSafe, core: fsRenameFileSafeCore, rej: (ow) => (ow ? M_FILE_SAME : M_FILE_EXISTS) },
    { name: 'fsRenameFolder', dir: true, safe: false, fn: fsRenameFolder, core: fsRenameFolderCore, rej: () => M_DIR_EXISTS },
    { name: 'fsRenameFolderSafe', dir: true, safe: true, fn: fsRenameFolderSafe, core: fsRenameFolderSafeCore, rej: () => M_DIR_OVERLAP },
]


//memFs, 記憶體內之fs替身(posix語意, 各平台結果相同): es為[{ name, kind, ino, nlink, text }], 皆位於/w之下; ci為true者名稱不分大小寫(同NTFS)
//  num為true者忽略{ bigint: true }而一律回數字; failBig為true者以{ bigint: true }取狀態即拋EIO; busy為renameSync前n次拋EBUSY; onRename於每次renameSync之前呼叫
function memFs(es, { ci = true, num = false, failBig = false, busy = 0, onRename = null } = {}) {
    let calls = []
    let find = (p) => {
        let n = p.replace(/\/+$/, '').slice('/w/'.length)
        return es.find((e) => (ci ? e.name.toLowerCase() === n.toLowerCase() : e.name === n))
    }
    let lstat = (p, o) => {
        if (p === '/w' || p === '/w/' || p === '/') {
            return { dev: 1n, ino: 99n, nlink: 1n, isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false }
        }
        let e = find(p)
        if (!e) {
            throw mkErr('ENOENT')
        }
        let big = o && o.bigint
        if (big && failBig) {
            throw mkErr('EIO')
        }
        let v = (x) => (big && !num ? BigInt(x) : Number(x))
        return { dev: v(e.dev || 1), ino: v(e.ino), nlink: v(e.nlink || 1), isFile: () => e.kind === 'file', isDirectory: () => e.kind === 'dir', isSymbolicLink: () => e.kind === 'link' }
    }
    let nRename = 0
    let mfs = {
        lstatSync: lstat,
        statSync: lstat,
        existsSync: (p) => find(p) !== undefined,
        realpathSync: (p) => {
            lstat(p)
            let e = p === '/' || p.replace(/\/+$/, '') === '/w' ? null : find(p)
            return e ? '/w/' + e.name : p
        },
        readdirSync: () => es.map((e) => ({ name: e.name, isSymbolicLink: () => e.kind === 'link' })),
        mkdirSync: (p) => {
            calls.push(['mkdir', p])
        },
        renameSync: (a, b) => {
            calls.push(['rename', a, b])
            nRename++
            if (onRename) {
                onRename(nRename, es)
            }
            if (nRename <= busy) {
                throw mkErr('EBUSY')
            }
            let e = find(a)
            if (!e) {
                throw mkErr('ENOENT')
            }
            let t = find(b)
            if (t && t !== e) {
                es.splice(es.indexOf(t), 1)
            }
            e.name = b.replace(/\/+$/, '').slice('/w/'.length)
        },
        unlinkSync: (p) => {
            calls.push(['unlink', p])
            es.splice(es.indexOf(find(p)), 1)
        },
        rmSync: (p) => {
            calls.push(['rm', p])
            es.splice(es.indexOf(find(p)), 1)
        },
    }
    return { fs: mfs, calls, es }
}


describe(`改名類之同一目錄項之另一寫法(只差大小寫等, R-FS-SAFE-01規則18)`, function() {

    this.timeout(60000)
    let root = ''
    let nCase = 0
    let isCi = false //夾具所在之檔案系統是否不分大小寫

    let mk = () => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }

    before(function() {
        root = mkRoot(NAME)
        put(root, { 'probe.txt': '' })
        isCi = fs.existsSync(path.join(root, 'PROBE.TXT'))
        fs.unlinkSync(path.join(root, 'probe.txt'))
        if (process.platform === 'win32') {
            assert.equal(isCi, true, 'Windows之夾具須位於不分大小寫之檔案系統(否則實檔案皆被略過)')
        }
    })

    after(function() {
        rmRoot(NAME)
    })

    //putOne, 於d建立待改名之檔案或資料夾, 回傳其路徑; textOf取其內容
    let putOne = (d, isDir, name) => {
        put(d, isDir ? { [`${name}/in.txt`]: 'T' } : { [name]: 'T' })
        return path.join(d, name)
    }
    let textOf = (d, isDir, name) => fs.readFileSync(isDir ? path.join(d, name, 'in.txt') : path.join(d, name), 'utf8')

    describe(`實際檔案系統(不分大小寫者)`, function() {

        for (let { name, dir, safe, fn, rej } of fns) {

            for (let ow of [undefined, true]) {

                it(`${name}: 只差大小寫, opt.overwrite=${ow}: 直接改名, 實際名稱即新路徑之寫法, 內容不變, 不移開舊目標`, function() {
                    if (!isCi) {
                        this.skip()
                    }
                    let d = mk()
                    let a = putOne(d, dir, 'Abc.x')
                    let ev = []
                    let r = fn(a, path.join(d, 'aBC.X'), { overwrite: ow, onTrace: (e) => ev.push(evOf(e)) })
                    assert.deepEqual(r, { success: 'done: ' + path.join(d, 'aBC.X') })
                    assert.deepEqual(fs.readdirSync(d), ['aBC.X'])
                    assert.equal(textOf(d, dir, 'aBC.X'), 'T')
                    assert.deepEqual(ev, safe ? ['attempt:commit:1', 'done:true:renamed'] : [])
                })

                it(`${name}: 新舊路徑為同一字串, opt.overwrite=${ow}: 維持拒收`, function() {
                    let d = mk()
                    let a = putOne(d, dir, 'Abc.x')
                    assert.deepEqual(fn(a, a, { overwrite: ow }), { error: rej(ow) })
                    assert.deepEqual(fs.readdirSync(d), ['Abc.x'])
                })

            }

            it(`${name}: 經目錄連結到達之另一寫法(最末段只差大小寫)亦直接改名; 最末段相同者(同一路徑)維持拒收`, function() {
                if (!isCi) {
                    this.skip()
                }
                let d = mk()
                put(d, { 'real/x.txt': '' })
                fs.unlinkSync(path.join(d, 'real', 'x.txt'))
                let a = putOne(path.join(d, 'real'), dir, 'Abc.x')
                makeLink(path.join(d, 'real'), path.join(d, 'j'))
                assert.deepEqual(fn(a, path.join(d, 'j', 'Abc.x')), { error: dir && safe ? M_DIR_OVERLAP : (dir ? M_DIR_EXISTS : M_FILE_EXISTS) })
                assert.deepEqual(fn(a, path.join(d, 'j', 'abc.x')), { success: 'done: ' + path.join(d, 'j', 'abc.x') })
                assert.deepEqual(fs.readdirSync(path.join(d, 'real')), ['abc.x'])
            })

        }

        for (let { name, fn, rej } of fns.filter((f) => !f.dir)) {

            it(`${name}: 新路徑為原檔之硬連結(名稱不同或只差大小寫, nlink為2): 維持拒收而兩名稱俱在`, function() {
                for (let ow of [undefined, true]) {
                    let d = mk()
                    let a = putOne(d, false, 'Abc.x')
                    fs.linkSync(a, path.join(d, 'h.x'))
                    for (let t of isCi ? ['h.x', 'abc.x'] : ['h.x']) {
                        assert.deepEqual(fn(a, path.join(d, t), { overwrite: ow }), { error: rej(ow) }, `${t} overwrite=${ow}`)
                    }
                    assert.deepEqual(fs.readdirSync(d).sort(), ['Abc.x', 'h.x'])
                }
            })

        }

        for (let { name, dir, fn, safe } of fns) {

            it(`${name}: 新路徑為另一個既存項目: 不受影響(未同意取代者拒收; Safe版opt.overwrite為true者取代)`, function() {
                let d = mk()
                let a = putOne(d, dir, 'Abc.x')
                put(d, dir ? { 'other/o.txt': 'O' } : { 'other': 'O' })
                assert.deepEqual(fn(a, path.join(d, 'other')), { error: dir ? M_DIR_EXISTS : M_FILE_EXISTS })
                assert.deepEqual(fs.readdirSync(d).sort(), ['Abc.x', 'other'])
                if (safe) {
                    assert.deepEqual(fn(a, path.join(d, 'other'), { overwrite: true }), { success: 'done: ' + path.join(d, 'other') })
                    assert.deepEqual(fs.readdirSync(d), ['other'])
                    assert.equal(textOf(d, dir, 'other'), 'T')
                }
            })

        }

        for (let { name, fn, safe } of fns.filter((f) => f.dir)) {

            it(`${name}: 尾端之分隔字元不屬名稱: 只差大小寫而帶尾端分隔字元者直接改名, 只多尾端分隔字元者為同一路徑而拒收`, function() {
                if (!isCi) {
                    this.skip()
                }
                let d = mk()
                let a = putOne(d, true, 'Abc')
                assert.deepEqual(fn(a, a + path.sep), { error: safe ? M_DIR_OVERLAP : M_DIR_EXISTS })
                assert.deepEqual(fn(a + path.sep, a), { error: safe ? M_DIR_OVERLAP : M_DIR_EXISTS })
                assert.deepEqual(fn(a, a + '/.'), { error: safe ? M_DIR_OVERLAP : 'invalid fdNew: must not already exist' }) //最末段為'.'者不是名稱; fsRenameFolder以受保護路徑拒收, 為說明字串(R-FS-STATEERR-01)
                assert.deepEqual(fs.readdirSync(d), ['Abc'])
                let t = path.join(d, 'abc') + path.sep
                assert.deepEqual(fn(a, t), { success: 'done: ' + t })
                assert.deepEqual(fs.readdirSync(d), ['abc'])
                assert.equal(textOf(d, true, 'abc'), 'T')
            })

        }

    })

    describe(`判定之各項與改名失敗(記憶體fs, 各平台相同)`, function() {

        let ent = (dir, o = {}) => ({ name: 'Abc', kind: dir ? 'dir' : 'file', ino: 5, nlink: 1, ...o })
        let names = (m) => m.es.map((e) => e.name).sort()

        for (let { name, dir, safe, core } of fns) {

            let run = (m, o = {}, t = '/w/aBC') => core('/w/Abc', t, { fs: m.fs, path: path.posix, retries: 2, ...o })

            it(`${name}: 四項皆成立: 恰一次renameSync(原路徑, 新路徑), 不建上層資料夾, 不移開`, function() {
                for (let ow of [undefined, true]) {
                    let m = memFs([ent(dir)])
                    assert.deepEqual(run(m, { overwrite: ow }), { success: 'done: /w/aBC' })
                    assert.deepEqual(m.calls, [['rename', '/w/Abc', '/w/aBC']])
                    assert.deepEqual(names(m), ['aBC'])
                }
            })

            it(`${name}: ino為0、不支援bigint(狀態為數字)、以bigint取狀態即拋錯、新路徑為連結: 皆不放行, 結果同既有而名稱不變`, function() {
                //ino為0或取不到: 識別不明; 數字之nlink(1)不等於1n(只影響檔案: 資料夾不看nlink, 數字之dev與ino仍可比對)
                for (let [what, es, o] of [
                    ['ino為0', [ent(dir, { ino: 0 })], {}],
                    ['bigint拋錯', [ent(dir)], { failBig: true }],
                    ['dev不同', [ent(dir, { dev: 1 }), ent(dir, { name: 'aBC', dev: 2 })], { ci: false }],
                    ['新路徑為連結', [ent(dir), ent(dir, { name: 'aBC', kind: 'link' })], { ci: false }],
                ].concat(dir ? [] : [['狀態為數字', [ent(dir)], { num: true }]])) {
                    let m = memFs(es, o)
                    let before = names(m)
                    let r = run(m)
                    assert.equal(r.success, undefined, what)
                    assert.ok(r.error, what)
                    if (what === 'bigint拋錯' && dir && safe) {
                        assert.equal(r.error.code, 'EIO', what) //原流程於判重疊之前即取識別而回報該錯誤(同既有)
                    }
                    else if (what === 'ino為0' || what === '狀態為數字' || what === 'bigint拋錯') {
                        //取狀態拋錯者視為判不出, 不外拋其錯誤; 資料夾Safe版以實際路徑判重疊: 實際路徑相同即拒收
                        assert.deepEqual(r, { error: dir ? (safe ? M_DIR_OVERLAP : M_DIR_EXISTS) : M_FILE_EXISTS }, what)
                    }
                    assert.deepEqual(names(m), before, what)
                    assert.deepEqual(m.calls.filter((c) => c[0] === 'rename'), [], what)
                }
            })

            it(`${name}: 區分大小寫之檔案系統(兩名稱之ino不同)走一般路徑: 未同意取代者拒收`, function() {
                let mkM = () => memFs([ent(dir, { ino: 5 }), ent(dir, { name: 'aBC', ino: 6 })], { ci: false })
                let m = mkM()
                assert.deepEqual(run(m), { error: dir ? M_DIR_EXISTS : M_FILE_EXISTS })
                assert.deepEqual(names(m), ['Abc', 'aBC'])
                if (safe) {
                    let m2 = mkM()
                    assert.deepEqual(run(m2, { overwrite: true }), { success: 'done: /w/aBC' })
                    assert.deepEqual(m2.es.map((e) => [e.name, e.ino]), [['aBC', 5]])
                }
            })

            it(`${name}: 改名失敗: ${safe ? '占用類重試後成功; 重試用盡即回{ error }' : '即回{ error }(不重試)'}`, function() {
                let m = memFs([ent(dir)], { busy: 1 })
                let ev = []
                let r = run(m, { onTrace: (e) => ev.push(evOf(e)) })
                if (safe) {
                    assert.deepEqual(r, { success: 'done: /w/aBC' })
                    assert.deepEqual(ev, ['attempt:commit:1', 'retry:commit:2:50:EBUSY', 'attempt:commit:2', 'done:true:renamed'])
                    assert.deepEqual(names(m), ['aBC'])
                }
                else {
                    assert.equal(r.error.message, 'operation failed (code EBUSY)')
                    assert.deepEqual(names(m), ['Abc'])
                }
            })

        }

        for (let { name, dir, core } of fns.filter((f) => f.safe)) {

            it(`${name}: 持續占用而overwrite、useBackupFallback皆為true: 不走覆蓋退路(來源未被移走)、不呼叫opt.backupName, 重試用盡即回{ error }`, function() {
                let m = memFs([ent(dir)], { busy: 99 })
                let nBak = 0
                let ev = []
                let r = core('/w/Abc', '/w/aBC', {
                    fs: m.fs,
                    path: path.posix,
                    retries: 1,
                    overwrite: true,
                    useBackupFallback: true,
                    backupFallbackCodes: ['EBUSY'],
                    backupName: () => {
                        nBak++
                        return 'bak'
                    },
                    onTrace: (e) => ev.push(evOf(e)),
                })
                assert.ok(r.error instanceof Error)
                assert.equal(r.error.message, 'operation failed (code EBUSY)')
                assert.equal(r.error.code, 'EBUSY')
                assert.equal(r.leftovers, undefined)
                assert.equal(nBak, 0)
                assert.deepEqual(m.calls, [['rename', '/w/Abc', '/w/aBC'], ['rename', '/w/Abc', '/w/aBC']]) //只有原路徑→新路徑, 沒有移開
                assert.deepEqual(names(m), ['Abc'])
                assert.deepEqual(ev, ['attempt:commit:1', 'retry:commit:2:50:EBUSY', 'attempt:commit:2', 'done:false:rename'])
            })

            it(`${name}: 重試期間該項目被他方換成另一項目(ino不同): 不改名而回「not committed」之訊息`, function() {
                let m = memFs([ent(dir)], {
                    busy: 1,
                    onRename: (n, es) => {
                        es[0].ino = 77
                    },
                })
                assert.deepEqual(core('/w/Abc', '/w/aBC', { fs: m.fs, path: path.posix, retries: 2 }), { error: stateErr(`not committed: the ${dir ? 'folder' : 'file'} was replaced by another entry`, 'E_REPLACED') })
                assert.deepEqual(m.calls.length, 1)
                assert.deepEqual(names(m), ['Abc'])
            })

            for (let [i, what] of [[0, '原路徑'], [1, '新路徑']]) {

                it(`${name}: 重試期間只有${what}所指之項目被換掉: 同樣不改名(兩路徑各自比對)`, function() {
                    //兩名稱可各自變動之替身: 判定當下識別相同, 第1次改名失敗後只有其一之ino改變
                    let m = memFs([ent(dir), ent(dir, { name: 'aBC' })], {
                        ci: false,
                        busy: 1,
                        onRename: (n, es) => {
                            es[i].ino = 77
                        },
                    })
                    let fsx = { ...m.fs, realpathSync: () => '/w/Abc' } //資料夾Safe版以實際路徑判重疊
                    assert.deepEqual(core('/w/Abc', '/w/aBC', { fs: fsx, path: path.posix, retries: 2 }), { error: stateErr(`not committed: the ${dir ? 'folder' : 'file'} was replaced by another entry`, 'E_REPLACED') })
                    assert.deepEqual(m.calls.length, 1)
                    assert.deepEqual(names(m), ['Abc', 'aBC'])
                })

            }

        }

        it(`fsRenameFileSafe: opt.overwrite為true者, 同一目錄項之判定沿用已取得之狀態(改名前兩路徑之{ bigint: true }各只取一次)`, function() {
            let m = memFs([ent(false, { ino: 5 }), ent(false, { name: 'aBC', ino: 6 })], { ci: false })
            let bigs = []
            let fsx = {
                ...m.fs,
                lstatSync: (p, o) => {
                    if (o && o.bigint && m.calls.length === 0) {
                        bigs.push(p)
                    }
                    return m.fs.lstatSync(p, o)
                },
            }
            assert.deepEqual(fsRenameFileSafeCore('/w/Abc', '/w/aBC', { fs: fsx, path: path.posix, overwrite: true }), { success: 'done: /w/aBC' })
            assert.deepEqual(bigs.sort(), ['/w/Abc', '/w/aBC'])
        })

        for (let { name, core, rej } of fns.filter((f) => !f.dir)) {

            it(`${name}: 檔案之nlink為2: 不放行; 資料夾不看nlink`, function() {
                for (let ow of [undefined, true]) {
                    let m = memFs([ent(false, { nlink: 2 })])
                    assert.deepEqual(core('/w/Abc', '/w/aBC', { fs: m.fs, path: path.posix, overwrite: ow }), { error: rej(ow) })
                    assert.deepEqual(names(m), ['Abc'])
                }
                let m2 = memFs([ent(true, { nlink: 3 })])
                assert.deepEqual(fsRenameFolderCore('/w/Abc', '/w/aBC', { fs: m2.fs, path: path.posix }), { success: 'done: /w/aBC' })
            })

        }

        it(`最末段依opt.path之平台切分: posix之反斜線為名稱之一部分, Windows者為分隔字元`, function() {
            //posix: 'D\\Abc'與'E\\Abc'為兩個名稱(字面不同); 同一ino、nlink為1之替身即視為同一目錄項
            let one = { name: 'D\\Abc', kind: 'file', ino: 5, nlink: 1 }
            let st = { dev: 1n, ino: 5n, nlink: 1n, isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false }
            let mkF = (calls) => ({ lstatSync: () => st, statSync: () => st, renameSync: (a, b) => calls.push([a, b]) })
            let c1 = []
            assert.deepEqual(fsRenameFileCore('/w/' + one.name, '/w/E\\Abc', { fs: mkF(c1), path: path.posix }), { success: 'done: /w/E\\Abc' })
            assert.equal(c1.length, 1)
            let c2 = []
            assert.deepEqual(fsRenameFileCore('C:\\w\\D\\Abc', 'C:\\w\\E\\Abc', { fs: mkF(c2), path: path.win32 }), { error: M_FILE_EXISTS }) //最末段皆為Abc
            assert.deepEqual(fsRenameFileCore('C:Abc', 'D:Abc', { fs: mkF(c2), path: path.win32 }), { error: M_FILE_EXISTS }) //磁碟代號不屬名稱
            assert.deepEqual(c2, [])
        })

    })

})
