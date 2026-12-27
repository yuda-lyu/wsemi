import assert from 'assert'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import fsTreeFolderCore from '../src/fsTreeFolderCore.mjs'
import fsTreeFolderWithHashCore from '../src/fsTreeFolderWithHashCore.mjs'
import fsGetFilesInFolderCore from '../src/fsGetFilesInFolderCore.mjs'
import fsGetFoldersInFolderCore from '../src/fsGetFoldersInFolderCore.mjs'
import fsGetFilesWithHashInFolderCore from '../src/fsGetFilesWithHashInFolderCore.mjs'
import fsGetFolderBasicHashCore from '../src/fsGetFolderBasicHashCore.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsTreeFolderWithHash from '../src/fsTreeFolderWithHash.mjs'
import fsGetFilesWithHashInFolder from '../src/fsGetFilesWithHashInFolder.mjs'
import fsGetFolderBasicHash from '../src/fsGetFolderBasicHash.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'


//排程第982項: 列舉函數於入口檢查後、列舉根資料夾前, 根資料夾被移除或替換(競態)時, 不得回傳空陣列偽裝成空資料夾
//規格: 根資料夾之第二道檢查失敗即同步拋出Error: 已不存在者與入口檢查同訊息'invalid fd: must be an existing folder'而code為ENOENT, 讀不到狀態者為'operation failed (code X)'而帶該code(R-FS-STATE-01), 皆不帶路徑; Promise族以同一Error reject
//規格: 子資料夾於列舉期間消失者略過(該子資料夾仍列出, 其內容不列, 不拋錯); 讀不到其狀態者拋出, 不當成空資料夾(R-FS-LIST-01)
//規格: fsSyncFolderCore列舉來源或目標失敗時不刪除、不寫入任何項目(含子資料夾之取狀態失敗而非不存在者)


let fdRoot = path.resolve('./test/_tmp/fsRootRecheck')
let fdSrc = path.join(fdRoot, 'src')
let fdTar = path.join(fdRoot, 'tar')
let fdS2 = path.join(fdRoot, 's2')
let fdT2 = path.join(fdRoot, 't2')


//mkFs, 以真實fs為底之替身: 計數對指定根路徑之lstatSync、statSync, 自第failFrom次起拋rootCode(預設EPERM: 讀不到; ENOENT: 根資料夾於檢查之間消失); 記錄對根路徑之第一次readdirSync發生於第幾次stat之後; 刪除與寫入類方法只記錄並拋錯, 不實際執行
//failSub: 對該子資料夾之lstatSync拋subCode(預設EPERM: 無權限; ENOENT、ENOTDIR: 已消失, 其後對上層之readdirSync亦不再列有該名); subOnce為true時只第一次拋(暫時性之失敗: 其後之取狀態皆成功, 修前即走到刪除寫入)
function mkFs(root, failFrom, failSub = null, once = false, subCode = 'EPERM', subOnce = false, rootCode = 'EPERM') {
    let rootR = path.resolve(root)
    let st = { n: 0, nAtRead: null, dels: [], writes: [], nSub: 0 }
    let isPath = (p, q) => typeof p === 'string' && path.resolve(p) === q
    let fail = (p, code = 'EPERM') => {
        let e = new Error(`${code}: operation failed, lstat '${p}'`)
        e.code = code
        throw e
    }
    let o = { ...fs }
    let hit = () => failFrom !== null && (once ? st.n === failFrom : st.n >= failFrom)
    o.lstatSync = (p, ...a) => {
        if (isPath(p, rootR)) {
            st.n++
            if (hit()) {
                fail(p, rootCode)
            }
        }
        if (failSub !== null && isPath(p, failSub)) {
            st.nSub++
            if (!subOnce || st.nSub === 1) {
                fail(p, subCode)
            }
        }
        return fs.lstatSync(p, ...a)
    }
    o.statSync = (p, ...a) => {
        if (isPath(p, rootR)) {
            st.n++
            if (hit()) {
                fail(p, rootCode)
            }
        }
        return fs.statSync(p, ...a)
    }
    o.readdirSync = (p, ...a) => {
        if (isPath(p, rootR) && st.nAtRead === null) {
            st.nAtRead = st.n
        }
        let vs = fs.readdirSync(p, ...a)
        if (failSub !== null && subCode !== 'EPERM' && st.nSub > 0 && isPath(p, path.dirname(failSub))) {
            vs = vs.filter((v) => (typeof v === 'string' ? v : v.name) !== path.basename(failSub))
        }
        return vs
    }
    let block = (kind, name) => (...a) => {
        st[kind].push(name)
        throw new Error(`blocked by test: ${name}`)
    }
    for (let k of ['unlinkSync', 'rmSync', 'rmdirSync', 'unlink', 'rm', 'rmdir', 'renameSync', 'rename', 'truncateSync']) {
        o[k] = block('dels', k)
    }
    for (let k of ['writeFileSync', 'writeFile', 'appendFileSync', 'createWriteStream', 'copyFileSync', 'copyFile', 'mkdirSync', 'mkdir', 'symlinkSync', 'linkSync', 'cpSync']) {
        o[k] = block('writes', k)
    }
    o.promises = undefined
    return { fs: o, st }
}


//runCase, 先以不失敗之替身量出「根資料夾第一次被readdirSync前」已stat根幾次(最後一次即列舉內之第二道檢查), 再自該次起失敗(once為true時只該次失敗, 模擬一次性之失敗: 其後之取狀態皆成功, 修前即走到刪除寫入)
async function runCase(root, fun, once = false, rootCode = 'EPERM') {
    let dry = mkFs(root, null)
    try {
        await fun(dry.fs)
    }
    catch (err) {} //同步之量測輪於第一個刪除或寫入即被替身擋下而reject, 只取nAtRead
    let failFrom = dry.st.nAtRead
    assert.ok(Number.isInteger(failFrom) && failFrom >= 2, `failFrom=${failFrom}: 須有入口檢查與第二道檢查`)
    let wet = mkFs(root, failFrom, null, once, undefined, undefined, rootCode)
    let out = null
    try {
        let r = await fun(wet.fs)
        out = { ok: true, r }
    }
    catch (err) {
        out = { ok: false, err }
    }
    return { out, st: wet.st, failFrom }
}


//ROOT_FAIL, 第二道檢查失敗之兩種情形: [代碼, (參數名) => 應得之錯誤之形狀]
let ROOT_FAIL = [
    ['ENOENT', (name) => stateShape(`invalid ${name}: must be an existing folder`, 'ENOENT')],
    ['EPERM', () => sysShape('EPERM')],
]


describe(`fsRootRecheck`, function() {

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(path.join(fdSrc, 'a', 'b'), { recursive: true })
        fs.writeFileSync(path.join(fdSrc, 'z1.txt'), 'z1')
        fs.writeFileSync(path.join(fdSrc, 'a', 'z2.txt'), 'z2')
        fs.writeFileSync(path.join(fdSrc, 'a', 'b', 'z3.txt'), 'z3')
        fs.mkdirSync(path.join(fdTar, 'old'), { recursive: true })
        fs.writeFileSync(path.join(fdTar, 'z1.txt'), 'z1-old')
        fs.writeFileSync(path.join(fdTar, 'extra.txt'), 'extra')
        fs.writeFileSync(path.join(fdTar, 'old', 'z9.txt'), 'z9')
        //s2、t2: 內容相同之來源與目標(同步無須刪除或寫入), 供子資料夾取狀態失敗之案
        for (let fd of [fdS2, fdT2]) {
            fs.mkdirSync(path.join(fd, 'sub'), { recursive: true })
            fs.writeFileSync(path.join(fd, 'sub', 'a.txt'), 'A')
            fs.writeFileSync(path.join(fd, 'top.txt'), 'T')
        }
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    //同步拋出族: 第二道檢查失敗(第failFrom次stat根資料夾)須拋Error, 不帶路徑
    let syncCases = [
        ['fsTreeFolderCore', (f) => fsTreeFolderCore(fdSrc, { path, fs: f })],
        ['fsGetFilesInFolderCore', (f) => fsGetFilesInFolderCore(fdSrc, { path, fs: f })],
        ['fsGetFoldersInFolderCore', (f) => fsGetFoldersInFolderCore(fdSrc, { path, fs: f })],
    ]
    for (let [name, fun] of syncCases) {
        it(`${name}: 根資料夾於第二道檢查失敗即同步拋出Error(不回傳空陣列)`, async function() {
            for (let [code, want] of ROOT_FAIL) {
                let { out, st, failFrom } = await runCase(fdSrc, fun, false, code)
                assert.strictEqual(out.ok, false, `回傳${JSON.stringify(out.r)}, 應拋錯`)
                assert.deepStrictEqual(errShape(out.err), want('fd'))
                assert.strictEqual(st.n, failFrom, '失敗後不得再取根資料夾之狀態')
                assert.strictEqual(st.nAtRead, null, '失敗後不得列舉根資料夾')
            }
        })
    }

    //Promise族: 以同一Error reject
    let asyncCases = [
        ['fsTreeFolderWithHashCore', (f) => fsTreeFolderWithHashCore(fdSrc, { path, fs: f, crypto })],
        ['fsGetFilesWithHashInFolderCore', (f) => fsGetFilesWithHashInFolderCore(fdSrc, { path, fs: f, crypto })],
        ['fsGetFolderBasicHashCore', (f) => fsGetFolderBasicHashCore(fdSrc, { path, fs: f, crypto })],
        //對外函數(可注入opt.fs者; fsTreeFolder、fsGetFilesInFolder、fsGetFoldersInFolder固定用Node內建fs而無從注入, 其本體為return Core(…)直通)
        ['fsTreeFolderWithHash', (f) => fsTreeFolderWithHash(fdSrc, { fs: f })],
        ['fsGetFilesWithHashInFolder', (f) => fsGetFilesWithHashInFolder(fdSrc, { fs: f })],
        ['fsGetFolderBasicHash', (f) => fsGetFolderBasicHash(fdSrc, { fs: f })],
    ]
    for (let [name, fun] of asyncCases) {
        it(`${name}: 根資料夾於第二道檢查失敗即reject帶code之Error(不resolve空結果)`, async function() {
            for (let [code, want] of ROOT_FAIL) {
                let { out, st, failFrom } = await runCase(fdSrc, fun, false, code)
                assert.strictEqual(out.ok, false, `resolve${JSON.stringify(out.r)}, 應reject`)
                assert.deepStrictEqual(errShape(out.err), want('fd'))
                assert.strictEqual(st.n, failFrom)
                assert.strictEqual(st.nAtRead, null)
            }
        })
    }

    it(`fsSyncFolderCore: 列舉來源時根資料夾第二道檢查失敗即reject, 不刪除、不寫入目標任何項目`, async function() {
        for (let [code, want] of ROOT_FAIL) {
            let { out, st } = await runCase(fdSrc, (f) => fsSyncFolderCore(fdSrc, fdTar, { path, fs: f, crypto }), true, code)
            assert.deepStrictEqual(st.dels, [], `不得刪除: ${st.dels.join(',')}`)
            assert.deepStrictEqual(st.writes, [], `不得寫入: ${st.writes.join(',')}`)
            assert.strictEqual(out.ok, false)
            assert.deepStrictEqual(errShape(out.err), want('fdSrc'))
        }
        //目標內之檔案皆在
        assert.strictEqual(fs.readFileSync(path.join(fdTar, 'extra.txt'), 'utf8'), 'extra')
        assert.strictEqual(fs.readFileSync(path.join(fdTar, 'old', 'z9.txt'), 'utf8'), 'z9')
    })

    it(`fsSyncFolderCore: 列舉目標時根資料夾第二道檢查失敗即reject, 不刪除、不寫入目標任何項目`, async function() {
        for (let [code, want] of ROOT_FAIL) {
            let { out, st } = await runCase(fdTar, (f) => fsSyncFolderCore(fdSrc, fdTar, { path, fs: f, crypto }), true, code)
            assert.deepStrictEqual(st.dels, [], `不得刪除: ${st.dels.join(',')}`)
            assert.deepStrictEqual(st.writes, [], `不得寫入: ${st.writes.join(',')}`)
            assert.strictEqual(out.ok, false)
            assert.deepStrictEqual(errShape(out.err), want('fdTar'))
        }
        assert.strictEqual(fs.readFileSync(path.join(fdTar, 'z1.txt'), 'utf8'), 'z1-old')
    })

    it(`fsSyncFolder(對外函數, 注入opt.fs): 來源與目標之第二道檢查失敗皆reject, 不刪除、不寫入`, async function() {
        for (let [root, name] of [[fdSrc, 'fdSrc'], [fdTar, 'fdTar']]) {
            for (let [code, want] of ROOT_FAIL) {
                let { out, st } = await runCase(root, (f) => fsSyncFolder(fdSrc, fdTar, { fs: f }), true, code)
                assert.deepStrictEqual(st.dels, [], `不得刪除: ${st.dels.join(',')}`)
                assert.deepStrictEqual(st.writes, [], `不得寫入: ${st.writes.join(',')}`)
                assert.strictEqual(out.ok, false)
                assert.deepStrictEqual(errShape(out.err), want(name))
            }
        }
        assert.strictEqual(fs.readFileSync(path.join(fdTar, 'extra.txt'), 'utf8'), 'extra')
    })

    //子資料夾於列舉期間消失: 略過(不拋錯), 子資料夾本身仍列出, 其內容不列; 讀不到其狀態(無權限等)者拋出, 不當成空資料夾
    let rel = (r, fd) => r.map((v) => path.relative(fd, v.path).replaceAll('\\', '/')).sort()
    it(`fsTreeFolderCore: 子資料夾於列舉期間消失者(ENOENT、ENOTDIR)略過; 取狀態失敗(EPERM)即同步拋出固定詞彙加錯誤碼`, function() {
        let fdA = path.join(fdSrc, 'a')
        for (let code of ['ENOENT', 'ENOTDIR']) {
            let { fs: f } = mkFs(fdSrc, null, fdA, false, code)
            let r = fsTreeFolderCore(fdSrc, { path, fs: f })
            assert.deepStrictEqual(rel(r, fdSrc), ['a', 'z1.txt'], code)
            let ra = r.find((v) => v.name === 'a')
            assert.strictEqual(ra.isFolder, true)
        }
        //對照: 取狀態恆為不存在而上層仍列有該名者不是消失, 其內容讀不到, 不回傳少列之結果(R-FS-LIST-01規則11)
        for (let code of ['ENOENT', 'ENOTDIR']) {
            let { fs: f } = mkFs(fdSrc, null, fdA, false, code)
            f.readdirSync = fs.readdirSync
            assert.throws(() => fsTreeFolderCore(fdSrc, { path, fs: f }), (err) => {
                assert.deepStrictEqual(errShape(err), sysShape('ENOENT'))
                return true
            }, code)
        }
        let { fs: f1 } = mkFs(fdSrc, null, fdA, false, 'EPERM')
        assert.throws(() => fsTreeFolderCore(fdSrc, { path, fs: f1 }), (err) => err instanceof Error && err.message === 'operation failed (code EPERM)' && err.code === 'EPERM')
    })

    it(`fsTreeFolderWithHashCore: 子資料夾於列舉期間消失者略過(resolve); 取狀態失敗(EPERM)即reject`, async function() {
        let fdA = path.join(fdSrc, 'a')
        let { fs: f } = mkFs(fdSrc, null, fdA, false, 'ENOENT')
        assert.deepStrictEqual(rel(await fsTreeFolderWithHashCore(fdSrc, { path, fs: f, crypto }), fdSrc), ['a', 'z1.txt'])
        let { fs: f1 } = mkFs(fdSrc, null, fdA, false, 'EPERM')
        let out = await fsTreeFolderWithHashCore(fdSrc, { path, fs: f1, crypto }).then((r) => ({ ok: true, r }), (err) => ({ ok: false, err }))
        assert.deepStrictEqual([out.ok, errShape(out.err)], [false, sysShape('EPERM')])
    })

    it(`fsTreeFolderCore: 子資料夾取狀態為非資料夾(已換成檔案等)者, 其清單已不完整: 以ENOENT拋出, 不回傳少列之結果(R-FS-LIST-01規則7)`, function() {
        let fdA = path.join(fdSrc, 'a')
        let { fs: f } = mkFs(fdSrc, null)
        let lst = f.lstatSync
        f.lstatSync = (p, ...a) => (typeof p === 'string' && path.resolve(p) === fdA ? { isDirectory: () => false, isSymbolicLink: () => false, isFile: () => true } : lst(p, ...a))
        assert.throws(() => fsTreeFolderCore(fdSrc, { path, fs: f }), (err) => {
            assert.deepStrictEqual(errShape(err), sysShape('ENOENT'))
            return true
        })
    })

    it(`fsTreeFolderCore: 子資料夾實際位於他處(Windows之掛載點型目錄連結, 以注入fs之實際路徑判定)者略過其內容`, function() {
        if (process.platform !== 'win32') {
            this.skip() //只於實際路徑為Windows形式時核對(同isRedirectDir)
        }
        let fdA = path.join(fdSrc, 'a')
        let rp0 = fs.realpathSync
        let { fs: f } = mkFs(fdSrc, null)
        f.realpathSync = (p, ...a) => (typeof p === 'string' && path.resolve(p) === fdA ? path.join(path.parse(fdSrc).root, 'elsewhere-x', 'a') : rp0(p, ...a))
        assert.deepStrictEqual(rel(fsTreeFolderCore(fdSrc, { path, fs: f }), fdSrc), ['a', 'z1.txt'])
        //對照: 實際位置未改者照常列出其內容
        let { fs: g } = mkFs(fdSrc, null)
        g.realpathSync = (p, ...a) => rp0(p, ...a)
        assert.deepStrictEqual(rel(fsTreeFolderCore(fdSrc, { path, fs: g }), fdSrc), ['a', 'a/b', 'a/b/z3.txt', 'a/z2.txt', 'z1.txt'])
    })

    let syncS2 = async(f, opt = {}) => {
        return fsSyncFolderCore(fdS2, fdT2, { path, fs: f, crypto, ...opt }).then((r) => ({ ok: true, r }), (err) => ({ ok: false, err: errShape(err) }))
    }

    //subOnce: 列舉時之取狀態失敗一次(暫時性; 其後之連結核對取狀態成功, 修前即以不完整之清單刪除或寫入), 與持續失敗兩種
    for (let subOnce of [true, false]) {
        let tag = subOnce ? '暫時性' : '持續'
        it(`fsSyncFolderCore: 來源子資料夾取狀態失敗(EPERM, ${tag})即reject, 不刪除、不寫入目標任何項目`, async function() {
            let { fs: f, st } = mkFs(fdS2, null, path.join(fdS2, 'sub'), false, 'EPERM', subOnce)
            let out = await syncS2(f)
            assert.deepStrictEqual(st.dels, [], `不得刪除: ${st.dels.join(',')}`)
            assert.deepStrictEqual(st.writes, [], `不得寫入: ${st.writes.join(',')}`)
            assert.deepStrictEqual(out, { ok: false, err: sysShape('EPERM') })
            assert.strictEqual(fs.readFileSync(path.join(fdT2, 'sub', 'a.txt'), 'utf8'), 'A')
        })

        it(`fsSyncFolderCore: 目標子資料夾取狀態失敗(EPERM, ${tag})即reject, 不刪除、不寫入目標任何項目`, async function() {
            let { fs: f, st } = mkFs(fdT2, null, path.join(fdT2, 'sub'), false, 'EPERM', subOnce)
            let out = await syncS2(f)
            assert.deepStrictEqual(st.dels, [], `不得刪除: ${st.dels.join(',')}`)
            assert.deepStrictEqual(st.writes, [], `不得寫入: ${st.writes.join(',')}`)
            assert.deepStrictEqual(out, { ok: false, err: sysShape('EPERM') })
        })
    }

    it(`fsTreeFolderCore: 子資料夾之取狀態只失敗一次(暫時性)亦拋錯, 不當成空資料夾`, function() {
        let { fs: f } = mkFs(fdSrc, null, path.join(fdSrc, 'a'), false, 'EPERM', true)
        assert.throws(() => fsTreeFolderCore(fdSrc, { path, fs: f }), (err) => err instanceof Error && err.message === 'operation failed (code EPERM)')
    })

    it(`fsSyncFolderCore: 對照: 替身不失敗時內容相同者resolve, 不刪除、不寫入(含type為sha256)`, async function() {
        for (let opt of [{}, { type: 'sha256' }]) {
            let { fs: f, st } = mkFs(fdS2, null)
            let out = await syncS2(f, opt)
            assert.deepStrictEqual([st.dels, st.writes], [[], []], JSON.stringify(opt))
            assert.strictEqual(out.ok, true, JSON.stringify(out))
        }
    })

    //入口檢查先於讀取opt.levelLimit(與其警告): 不存在之fd不輸出警告
    it(`fsTreeFolderCore: 入口檢查先於讀取opt.levelLimit, 不存在之fd即拋錯而不警告`, function() {
        let calls = []
        let funLog = (msg, info) => {
            calls.push(info.key)
        }
        let fdNo = path.join(fdRoot, 'no-such')
        parseNumOpt.resetWarned()
        try {
            assert.throws(() => fsTreeFolderCore(fdNo, { path, fs, levelLimit: 0, debug: true, funLog }), (err) => err instanceof Error && err.message === 'invalid fd: must be an existing folder')
            assert.deepStrictEqual(calls, [])
            //對照: 存在之fd則警告一次(警告之路徑有效)
            fsTreeFolderCore(fdSrc, { path, fs, levelLimit: 0, debug: true, funLog })
            assert.deepStrictEqual(calls, ['opt.levelLimit'])
        }
        finally {
            parseNumOpt.resetWarned()
        }
    })

    //不失敗時之對照: 替身本身不影響結果(與真實fs相同)
    it(`對照: 替身不失敗時與真實fs之列舉相同`, function() {
        let { fs: f } = mkFs(fdSrc, null)
        let a = fsTreeFolderCore(fdSrc, { path, fs: f })
        let b = fsTreeFolderCore(fdSrc, { path, fs })
        assert.deepStrictEqual(a, b)
        assert.strictEqual(a.length, 5)
    })

})
