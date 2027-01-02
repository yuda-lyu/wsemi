import assert from 'assert/strict'
import { spawn } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import fsPathAbs, { platformPath, rawPathOf, canPathAbs, absOf } from '../src/_fsPathAbs.mjs'
import { rePipe } from '../src/_fsLink.mjs'
import mergeInject from '../src/_mergeInject.mjs'
import fsGetAbsPath from '../src/fsGetAbsPath.mjs'
import fsGetFileHash from '../src/fsGetFileHash.mjs'
import fsGetFileBasicHash from '../src/fsGetFileBasicHash.mjs'
import fsGetFileXxHash from '../src/fsGetFileXxHash.mjs'
import fsMergeFiles from '../src/fsMergeFiles.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsReadTextCore from '../src/fsReadTextCore.mjs'
import fsReadJsonCore from '../src/fsReadJsonCore.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import execCliSession from '../src/execCliSession.mjs'


//路徑於呼叫當時定案(規則R-FS-CWD-01): 收檔案或資料夾路徑而有等待、串流、計時器、事件或子行程之函數, 於檢測之後、任何等待之前轉為絕對路徑, 呼叫端其後切換工作目錄不影響結果
//切換工作目錄只在子行程內為之(mocha之--parallel以執行緒執行者不得呼叫process.chdir, 且會影響同行程之其他案例)


let runner = fileURLToPath(new URL('./tools/fsCwdFixRunner.mjs', import.meta.url))
let fdt = fileURLToPath(new URL('./_tmp/fsCwdFix', import.meta.url))
let isWin = process.platform === 'win32'


//run, 以專用之空資料夾為工作目錄, 於一子行程內依序執行全部案例之一模式, resolve各案例之結果; 沒有結果行者(崩潰、逾時)reject其輸出
let run = (mode) => new Promise((resolve, reject) => {
    let cwd = path.join(fdt, mode)
    fs.mkdirSync(cwd, { recursive: true })
    let out = ''
    let cp = spawn(process.execPath, [runner, 'all', mode], { cwd, timeout: 150000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    cp.stdout.on('data', (s) => {
        out += s
    })
    cp.stderr.on('data', (s) => {
        out += s
    })
    cp.on('close', (code, signal) => {
        let line = out.split(/\r?\n/).find((l) => l.startsWith('@@R@@'))
        if (line === undefined) {
            reject(new Error(`${mode}: no result line, code=${code}, signal=${signal}: ${out.slice(-600)}`))
            return
        }
        resolve(JSON.parse(line.slice(5)))
    })
})


describe(`fsCwdFix`, function() {
    this.timeout(180000)

    //rs, 三種模式各一子行程同時執行
    let rs = {}
    before(async function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(fdt, { recursive: true })
        let ms = ['stay', 'move', 'abs']
        let vs = await Promise.all(ms.map(run))
        ms.forEach((m, i) => {
            rs[m] = vs[i]
        })
    })
    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    let merged = 'A:p1.txtA:p2.txt'

    //各案: v為回傳值(rel為相對路徑、abs為絕對路徑時; 兩者相同者只給v), a為A內之改變; B一律不得有改變
    let cases = {
        fsMergeFiles: {
            v: { filename: 'out.txt', path: 'o/out.txt' },
            abs: { filename: 'out.txt', path: '<A>/o/out.txt' },
            a: { 'o/out.txt': merged, 'p1.txt': null, 'p2.txt': null },
        },
        fsMergeFilesNewFolder: {
            v: { filename: 'out.txt', path: 'n/out.txt' },
            abs: { filename: 'out.txt', path: '<A>/n/out.txt' },
            a: { 'n': '<dir>', 'n/out.txt': merged, 'p1.txt': null, 'p2.txt': null },
        },
        fsDownloadFile: { v: 'd/x.txt', abs: '<A>/d/x.txt', a: { 'd/x.txt': 'downloaded' } },
        fsDownloadFileVerify: { v: { size: 10 }, a: { 'd/x.txt': 'downloaded' } },
        fsCopyFile: { v: { success: 'done: d/t.txt' }, abs: { success: 'done: <A>/d/t.txt' }, a: { 'd/t.txt': 'A:s.txt' } },
        fsCopyFolder: {
            //funSkip之第2引數為絕對路徑(同同步模式)
            v: { success: 'done: t', fps: ['<A>/s/a.txt', '<A>/s/k', '<A>/s/k/b.txt'] },
            abs: { success: 'done: <A>/t', fps: ['<A>/s/a.txt', '<A>/s/k', '<A>/s/k/b.txt'] },
            a: { 't/a.txt': 'A:s/a.txt', 't/k': '<dir>', 't/k/b.txt': 'A:s/k/b.txt' },
        },
        fsSyncFolder: { v: true, a: { 't/a.txt': 'A:s/a.txt', 't/d.txt': null, 't/k': '<dir>', 't/k/b.txt': 'A:s/k/b.txt', 't/old': null, 't/old/c.txt': null } },
        fsSyncFolderNew: { v: true, a: { 't': '<dir>', 't/a.txt': 'A:s/a.txt', 't/k': '<dir>', 't/k/b.txt': 'A:s/k/b.txt' } },
        fsBuildWriteStreamText: { v: null, a: { 'w.txt': 'line\n' } },
        fsBuildReadStreamText: { v: ['A:r.txt'], a: {} },
        fsGetBinManifestEntry: { v: { name: 'x.bin', size: 7 }, a: {} },
        fsGetFileHash: { v: 'hash of A', a: {} },
        fsGetFileHashXx: { v: 'hash of A', a: {} },
        fsGetFileBasicHash: { v: 'hash of A', a: {} },
        fsGetFileXxHash: { v: 'hash of A', a: {} },
        fsGetFilesWithHashInFolder: { v: [['<A>/w/a.txt', true]], a: { 'w/b.txt': null } },
        fsTreeFolderWithHash: { v: [['<A>/w/a.txt', true]], a: { 'w/b.txt': null } },
        fsGetFolderBasicHash: { v: true, a: { 'w/b.txt': null } },
        fsReadTextCore: { v: { success: 'A:r.txt' }, a: {} },
        fsReadJsonCore: { v: { success: 'A' }, a: {} },
        fsTask: { v: [['add', '<A>/w/a.txt']], a: null },
        fsTaskCp: { v: [{ fp: 'k.txt', hash: 'h1' }], a: { 'cs/fpHash.json': '{"k.txt":"h1"}', 'ct/fpHash.json': '{"k.txt":"h1"}' } },
        fsEvem: { v: { r: { n: 1 }, fpsA: ['hi'], fpsB: [] }, a: {} },
        fsWatchFile: { v: ['add', '<A>/w.txt'], a: {} },
        fsWatchFolder: { v: ['add', '<A>/w/a.txt'], a: {} },
        downloadExcelFileFromData: { v: { r: 'undefined', inA: true, inB: false }, a: {} },
        fsSrlog: { v: ['hello\n\n', null], a: null },
        execCli: { v: { cwds: ['<A>/c', '<A>/c'] }, a: {} },
        execCliNoProg: { v: { code: 'ENOENT', atCwd: false }, a: {} },
        execCliSessionNoProg: { v: { atCwd: false, hasError: true }, a: {} },
        execProcess: { v: '<A>/c', a: {} },
        execProcessNoProg: { v: { atCwd: false }, a: {} },
    }
    //連結後接'..': Windows先依字面消去而與連結無關, posix為連結所指處之上層
    cases.linkUpHash = { v: isWin ? 'hash of A' : 'hash of A/x', a: {} }
    cases.linkUpWrite = { v: { success: 'done: l/../w.txt' }, abs: { success: 'done: <A>/l/../w.txt' }, a: { [isWin ? 'w.txt' : 'x/w.txt']: 'A:x/y/z.txt' } }
    for (let [name, c] of Object.entries(cases)) {
        for (let [mode, desc] of [['stay', 'relative path, folder not changed'], ['move', 'relative path, folder changed right after the call'], ['abs', 'absolute path, folder changed right after the call']]) {
            it(`${name}: ${desc}`, function() {
                let r = rs[mode][name]
                assert.deepEqual(r.v, mode === 'abs' && c.abs ? c.abs : c.v)
                if (c.a !== null) {
                    assert.deepEqual(r.a, c.a)
                }
                assert.deepEqual(r.b, {}) //另一資料夾之同名項目逐位不變
            })
        }
    }

    it(`every case of the runner is checked`, function() {
        assert.deepEqual(Object.keys(rs.move).sort(), Object.keys(cases).sort())
    })

})


describe(`fsPathAbs`, function() {

    //fakePath, 指定平台與工作目錄之path: resolve於相對路徑接上cwd
    let fakePath = (pm, cwd) => ({ ...pm, resolve: (...ps) => pm.resolve(cwd, ...ps) })
    let win = fakePath(path.win32, 'C:\\w')
    let pos = fakePath(path.posix, '/w')

    it(`Windows: a relative path is resolved, a trailing separator is kept`, function() {
        let ts = [
            ['a.txt', 'C:\\w\\a.txt'],
            ['./a/b', 'C:\\w\\a\\b'],
            ['..\\a', 'C:\\a'],
            ['a/', 'C:\\w\\a\\'],
            ['a\\', 'C:\\w\\a\\'],
            ['.', 'C:\\w'],
            ['./', 'C:\\w\\'],
            ['..\\', 'C:\\'],
            ['a. ', 'C:\\w\\a. '],
            ['C:a', 'C:\\w\\a'],
            ['\\a', 'C:\\a'],
            ['/a/', 'C:\\a\\'],
            //兩個分隔字元起首而沒有分享名者不是完整路徑, 依目前磁碟(同Node之fs實際所用)
            ['//a', 'C:\\a'],
            ['\\\\a', 'C:\\a'],
            ['//a/', 'C:\\a\\'],
            ['\\\\a\\\\', 'C:\\a\\'],
            ['//', 'C:\\'],
            ['///a/b', 'C:\\a\\b'],
        ]
        for (let [i, o] of ts) {
            assert.equal(fsPathAbs(i, win), o, i)
        }
    })

    it(`Windows: a full path is returned as given`, function() {
        for (let v of ['C:\\a', 'c:/a/../b/', 'C:/', '\\\\s\\d\\f', '//s/d/f', '\\\\?\\C:\\a.', '\\\\.\\pipe\\x', '//./pipe/x', '//s/d', '\\\\s\\\\d']) {
            assert.equal(fsPathAbs(v, win), v)
        }
    })

    it(`the same paths as fsGetAbsPath on Windows, for every mix of separators and names`, function() {
        if (!isWin) { //fsGetAbsPath只依執行平台
            this.skip()
        }
        let parts = ['/', '\\', 'a', '.', '?', 'C:', 'pipe']
        let n = 0
        for (let i = 0; i < parts.length ** 5; i++) {
            let s = ''
            for (let k = i, j = 0; j < 5; j++, k = Math.floor(k / parts.length)) {
                s += parts[k % parts.length]
            }
            n++
            assert.equal(fsPathAbs(s, path), fsGetAbsPath(s), s)
        }
        assert.equal(n, 16807)
    })

    it(`posix: the named pipes of Windows written with a leading backslash are returned as given, like _fsLink tells them`, function() {
        let vs = [
            '\\\\.\\pipe\\x',
            '\\\\?\\pipe\\x',
            '\\\\.\\PIPE\\x\\y',
            '\\/./pipe/x',
            '\\\\srv\\pipe\\x',
            '\\\\?\\UNC\\srv\\pipe\\x',
            '\\\\.\\unc\\srv\\\\pipe\\x',
        ]
        for (let v of vs) {
            assert.deepEqual([fsPathAbs(v, pos), rePipe.test(v)], [v, true])
        }
        let ns = ['\\\\.\\pipe', '\\\\.\\pipex\\a', '\\.\\pipe\\x', '\\\\.\\C:\\a', '\\\\srv\\share\\x', '\\\\?\\UNC\\?\\pipe\\x', '\\\\?\\UNC\\.\\pipe\\x', 'a\\pipe\\x', 'pipe\\x']
        for (let v of ns) {
            assert.deepEqual([fsPathAbs(v, pos), rePipe.test(v)], [`/w/${v}`, false])
        }
    })

    it(`posix: a name with a leading backslash is a pipe exactly when _fsLink says so`, function() {
        let parts = ['\\', '/', 'pipe', 'UNC', '.', '?', 's']
        let n = 0
        for (let i = 0; i < parts.length ** 6; i++) {
            let s = '\\'
            for (let k = i, j = 0; j < 6; j++, k = Math.floor(k / parts.length)) {
                s += parts[k % parts.length]
            }
            let b = rePipe.test(s)
            n += b ? 1 : 0
            if ((fsPathAbs(s, pos) === s) !== b) {
                assert.fail(s)
            }
        }
        assert.ok(n > 100, String(n))
    })

    it(`posix: '..' and a trailing '/' or '/.' are not removed, a backslash is part of a name`, function() {
        let ts = [
            ['a.txt', '/w/a.txt'],
            ['./a/b', '/w/a/b'],
            ['.//a', '/w/a'],
            ['a//b', '/w/a/b'],
            ['l/../a', '/w/l/../a'],
            ['../a', '/w/../a'],
            ['./../a', '/w/./../a'],
            ['..', '/w/..'],
            ['a/.', '/w/a/.'],
            ['a/', '/w/a/'],
            ['./', '/w/./'],
            ['a..b', '/w/a..b'],
            ['.a', '/w/.a'],
            ['a\\', '/w/a\\'],
            ['C:\\a', '/w/C:\\a'],
        ]
        for (let [i, o] of ts) {
            assert.equal(fsPathAbs(i, pos), o, i)
        }
        for (let v of ['/a', '/a/../b/', '//a', '/']) {
            assert.equal(fsPathAbs(v, pos), v)
        }
        let root = fakePath(path.posix, '/')
        assert.equal(fsPathAbs('../a', root), '/../a')
        assert.equal(fsPathAbs('a/', root), '/a/')
    })

    it(`a path object that can not resolve leaves the path as given and never throws`, function() {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        let thrower = {
            sep: '/',
            resolve: () => {
                throw new Error('no folder')
            }
        }
        let getter = {
            get resolve() {
                throw new Error('x')
            }
        }
        for (let pm of [undefined, null, {}, { dirname: () => '' }, { resolve: 'x' }, proxy, thrower, getter, { sep: '\\', resolve: () => null }, { sep: '\\', resolve: () => '' }]) {
            assert.equal(fsPathAbs('a/b', pm), 'a/b')
        }
        assert.equal(fsPathAbs('../b', thrower), '../b')
        for (let pm of [undefined, null, {}, proxy, getter]) {
            assert.equal(canPathAbs(pm), false)
        }
        assert.equal(canPathAbs(path), true)

        //沒有sep(或不是'/'、反斜線)者不知其平台語意: 連結之後之'..'不可以字面消去, 故不轉換
        for (let sep of [undefined, null, '', ':', 1]) {
            let pm = { resolve: path.resolve, join: path.join, sep }
            assert.equal(canPathAbs(pm), false)
            for (let v of ['a/b', 'l/../a', 'a/', '.']) {
                assert.equal(fsPathAbs(v, pm), v)
            }
        }
        assert.deepEqual([canPathAbs({ resolve: path.resolve, sep: '/' }), canPathAbs({ resolve: path.resolve, sep: '\\' })], [true, true])
        for (let v of [null, undefined, 1, Object('a')]) {
            assert.ok(fsPathAbs(v, path) === v)
        }
    })

    it(`rawPathOf: the same functions, but paths are not changed`, function() {
        let raw = rawPathOf(path)
        assert.ok(raw === rawPathOf(path))
        assert.ok(raw !== path)
        assert.equal(raw.sep, path.sep)
        assert.equal(raw.resolve('a'), path.resolve('a'))
        assert.equal(canPathAbs(raw), false)
        assert.equal(fsPathAbs('a', raw), 'a')
        assert.equal(fsPathAbs('a', path), path.resolve('a'))
    })

    it(`platformPath: the path module of the platform, null where there is none`, function() {
        assert.ok(platformPath() === path)
        let f = process.getBuiltinModule
        try {
            process.getBuiltinModule = undefined
            assert.equal(platformPath(), null)
        }
        finally {
            process.getBuiltinModule = f
        }
        assert.ok(platformPath() === path)
    })

    it(`absOf: '..' is left to the file system on posix only`, function() {
        assert.equal(absOf('l/../a', '/', pos), '/w/l/../a')
        assert.equal(absOf('/a/..', '/', pos), '/a/..')
        assert.equal(absOf('l/../a', '\\', win), 'C:\\w\\a')
    })

    it(`mergeInject: opt.path is the raw one only when opt.fs is given without opt.path`, function() {
        let vfs = { ...fs }
        assert.ok(mergeInject({ path, fs }, {}).path === path)
        assert.ok(mergeInject({ path, fs }, { fs: undefined }).path === path)
        assert.ok(mergeInject({ path, fs }, { fs }).path === path)
        assert.ok(mergeInject({ path, fs }, { fs: vfs, path }).path === path)
        assert.ok(mergeInject({ path, fs }, { fs: vfs }).path === rawPathOf(path))
        assert.ok(mergeInject({ path, fs }, { fs: vfs, path: undefined }).path === rawPathOf(path))
        assert.ok(mergeInject({ path, fs }, { path: null }).path === null)
        assert.ok(!('path' in mergeInject({ fs }, { fs: vfs })))
    })

})


describe(`fsCwdFix: injected fs and path`, function() {

    let fdi = path.join(fdt, 'inject')
    let rel = (fp) => path.relative(process.cwd(), fp)

    beforeEach(function() {
        fs.mkdirSync(fdi, { recursive: true })
        fs.writeFileSync(path.join(fdi, 'a.txt'), 'a')
        fs.writeFileSync(path.join(fdi, 'b.txt'), 'b')
        fs.mkdirSync(path.join(fdi, 's/k'), { recursive: true })
        fs.writeFileSync(path.join(fdi, 's/k/c.txt'), 'c')
    })
    afterEach(function() {
        fs.rmSync(fdi, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })
    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    //recFs, 記錄開檔與刪除所收路徑之fs
    let recFs = () => {
        let fps = []
        let vfs = { ...fs }
        for (let k of ['createReadStream', 'createWriteStream', 'unlinkSync']) {
            vfs[k] = (fp, ...a) => {
                fps.push(fp)
                return fs[k](fp, ...a)
            }
        }
        vfs.promises = {
            ...fs.promises,
            readFile: (fp, ...a) => {
                fps.push(fp)
                return fs.promises.readFile(fp, ...a)
            }
        }
        return { vfs, fps }
    }

    let calls = {
        fsGetFileHash: (o) => fsGetFileHash(rel(path.join(fdi, 'a.txt')), o),
        fsGetFileBasicHash: (o) => fsGetFileBasicHash(rel(path.join(fdi, 'a.txt')), o),
        fsGetFileXxHash: (o) => fsGetFileXxHash(rel(path.join(fdi, 'a.txt')), o),
        fsCopyFile: (o) => fsCopyFile(rel(path.join(fdi, 'a.txt')), rel(path.join(fdi, 'n.txt')), { ...o, useSync: false }),
        fsCopyFolder: (o) => fsCopyFolder(rel(path.join(fdi, 's')), rel(path.join(fdi, 't')), { ...o, useSync: false }),
        fsMergeFiles: (o) => fsMergeFiles([rel(path.join(fdi, 'a.txt')), rel(path.join(fdi, 'b.txt'))], rel(path.join(fdi, 'n.txt')), o),
    }
    for (let [name, f] of Object.entries(calls)) {

        it(`${name}: an own opt.fs without opt.path receives the relative path as given (a virtual file system has no working folder)`, async function() {
            let { vfs, fps } = recFs()
            await f({ fs: vfs })
            assert.ok(fps.length > 0)
            assert.deepEqual(fps.filter((fp) => path.isAbsolute(fp)), [])
        })

        it(`${name}: an own opt.fs with opt.path receives absolute paths`, async function() {
            let { vfs, fps } = recFs()
            await f({ fs: vfs, path })
            assert.ok(fps.length > 0)
            assert.deepEqual(fps.filter((fp) => !path.isAbsolute(fp)), [])
        })

    }

    it(`Core functions use the injected path.resolve, and leave the path as given without it`, async function() {
        let pm = { ...path, resolve: (...ps) => path.resolve(fdi, ...ps) }
        assert.deepEqual(await fsReadTextCore('a.txt', { fs, path: pm, useSync: false }), { success: 'a' })
        assert.equal((await fsReadTextCore('a.txt', { fs, useSync: false })).error.code, 'ENOENT')
        fs.writeFileSync(path.join(fdi, 'j.json'), '{"a":1}')
        assert.deepEqual(await fsReadJsonCore('j.json', { fs, path: pm, useSync: false }), { success: { a: 1 } })
        assert.equal((await fsReadJsonCore('j.json', { fs, useSync: false })).error.code, 'ENOENT')
        assert.deepEqual(await fsCopyFileCore(path.join(fdi, 'a.txt'), path.join(fdi, 'q.txt'), { fs, path: { dirname: path.dirname }, useSync: false }), { success: `done: ${path.join(fdi, 'q.txt')}` })
    })

    it(`fsRenameFileSafeCore and fsRenameFolderSafeCore: opt.backupName receives the target as it was given, in both modes`, async function() {
        let pm = { ...path, resolve: (...ps) => path.resolve(fdi, ...ps) }
        for (let useSync of [false, true]) {
            let gots = []
            let given = (fp) => (useSync ? path.join(fdi, fp) : fp) //同步模式不轉換相對路徑, 故給絕對路徑
            let opt = {
                fs,
                path: pm,
                useSync,
                overwrite: true,
                useBackupFallback: true,
                backupName: (fp) => {
                    gots.push(fp)
                    return 'old.bak'
                }
            }
            fs.writeFileSync(path.join(fdi, 'a.txt'), 'a')
            fs.writeFileSync(path.join(fdi, 'b.txt'), 'b')
            assert.deepEqual(await fsRenameFileSafeCore(given('a.txt'), given('b.txt'), opt), { success: `done: ${given('b.txt')}` })
            fs.mkdirSync(path.join(fdi, 's'), { recursive: true })
            fs.mkdirSync(path.join(fdi, 't'), { recursive: true })
            assert.deepEqual(await fsRenameFolderSafeCore(given('s'), given('t'), opt), { success: `done: ${given('t')}` })
            assert.deepEqual(gots, [given('b.txt'), given('t')])
            assert.deepEqual([fs.readFileSync(path.join(fdi, 'b.txt'), 'utf8'), fs.existsSync(path.join(fdi, 'a.txt')), fs.existsSync(path.join(fdi, 's'))], ['a', false, false])
        }
    })

    it(`fsMergeFilesCore: with opt.path each part is read once at the call, a value that changes later is not used`, async function() {
        let n = 0
        let fps = [path.join(fdi, 'a.txt')]
        Object.defineProperty(fps, 1, {
            enumerable: true,
            get: () => {
                n++
                return n > 2 ? path.join(fdi, 's/k/c.txt') : path.join(fdi, 'b.txt')
            }
        })
        await fsMergeFilesCore(fps, path.join(fdi, 'n.txt'), { fs, path })
        assert.equal(fs.readFileSync(path.join(fdi, 'n.txt'), 'utf8'), 'ab')
        assert.equal(fs.existsSync(path.join(fdi, 's/k/c.txt')), true)
    })

    it(`execCliSession: opt.cwd given as a relative path is the working folder of the child, without it the current one is used`, async function() {
        let cwdOf = async (opt) => {
            let out = ''
            let r = await new Promise((resolve) => {
                execCliSession(process.execPath, ['-e', 'process.stdout.write(process.cwd())'], {
                    ...opt,
                    onStdout: (s) => {
                        out += s
                    },
                    onExit: resolve,
                })
            })
            assert.equal(r.code, 0)
            return fs.realpathSync(out.trim())
        }
        assert.equal(await cwdOf({ cwd: rel(path.join(fdi, 's')) }), fs.realpathSync(path.join(fdi, 's')))
        assert.equal(await cwdOf({}), fs.realpathSync(process.cwd()))
        assert.equal(await cwdOf({ cwd: '' }), fs.realpathSync(process.cwd()))
    })

    it(`the hash of a relative path is the hash of its content`, async function() {
        let e = crypto.createHash('sha512').update('a').digest('hex')
        assert.equal(await fsGetFileHash(rel(path.join(fdi, 'a.txt'))), e)
        assert.equal(await fsGetFileHash(path.join(fdi, 'a.txt')), e)
    })

})
