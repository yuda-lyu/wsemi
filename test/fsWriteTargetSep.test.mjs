import fs from 'fs'
import net from 'net'
import http from 'http'
import path from 'path'
import assert from 'assert'
import { Readable, Writable } from 'stream'
import { pipeline } from 'stream/promises'
import fsWriteText from '../src/fsWriteText.mjs'
import fsAppendLine from '../src/fsAppendLine.mjs'
import fsAppendLineCore from '../src/fsAppendLineCore.mjs'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import fsWriteJson from '../src/fsWriteJson.mjs'
import fsBuildWriteStreamText from '../src/fsBuildWriteStreamText.mjs'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsRenameFile from '../src/fsRenameFile.mjs'
import fsRenameFileCore from '../src/fsRenameFileCore.mjs'
import fsRenameFileSafe from '../src/fsRenameFileSafe.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsCreateFile from '../src/fsCreateFile.mjs'
import fsCreateFileCore from '../src/fsCreateFileCore.mjs'
import downloadExcelFileFromData from '../src/downloadExcelFileFromData.mjs'
import fsCopyFileSafe from '../src/fsCopyFileSafe.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import fsDownloadFile from '../src/fsDownloadFile.mjs'
import fsDownloadFileCore from '../src/fsDownloadFileCore.mjs'
import fsDownloadFileVerify from '../src/fsDownloadFileVerify.mjs'
import fsDownloadFileVerifyCore from '../src/fsDownloadFileVerifyCore.mjs'
import execCliJsonFile from '../src/execCliJsonFile.mjs'
import { PROTECTED, NOT_PROTECTED_WRITE as NOT_PROTECTED } from './tools/fsDelSafeKit.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { errShape, stateShape, stateErr } from './tools/fsErrExpect.mjs'


//規格: 第769項其餘(c774; 規則帳本R-FS-PROTECTED-01; 各函數之JSDoc): 以檔案路徑為輸入之寫入類函數, 於全部路徑參數之有效性檢查之後、任何副作用(讀取opt後之查詢、建立資料夾、下載、轉換、序列化、開檔、起子程序)之前,
//  以_fsLink之isProtectedFilePath(受保護路徑或以'/'、'\'結尾者; 只依字面, 兩種分隔字元之解讀取聯集)拒收, 訊息一律'invalid <參數名>: must be a file path'(不依存在與否、不依opt), 失敗通道沿各函數原通道
//  本機之Windows具名管道(\\.\pipe\、\\?\pipe\起首, 管道名稱非空、不以分隔字元結尾、各段不為'.'或'..')為例外, 只限fsWriteTextCore與fsWriteJson、fsBuildWriteStreamText、fsCopyFileCore之目標(主控裁示D11), 照常寫入
//  另: fsCreateFile以排他方式建立(flag 'wx', EEXIST回'invalid fp: must not already exist'); fsDownloadFile之暫存檔名每次唯一, 失敗時只清除本次建立者
//測試作法: 受保護路徑與尾端分隔字元之全部寫法一律對只記錄之替身(stub)或注入之計數器, 斷言0次fs呼叫、下載、轉換、序列化、子程序; 真實fs只用於test/_tmp夾具內之路徑(Windows實體: 夾具內之檔以'/'、'\'結尾)
let MSG = (name) => `invalid ${name}: must be a file path`
let TAIL = ['a.txt/', 'a.txt\\', 'C:\\w\\a.txt\\', 'C:/w/a.txt/', 'd/a.txt//', 'nope/', '\\\\localhost\\C$\\w\\a.txt\\'] //尾端分隔字元之7種寫法(同fsMergeFiles.test)
let BAD = [...PROTECTED, ...TAIL]
let LOCAL_PIPES = ['\\\\.\\pipe\\x', '\\\\?\\pipe\\x', '//./PIPE/x', '\\\\.\\pipe\\a\\b'] //合法之本機具名管道
let NOT_PIPE = ['\\\\.\\pipe\\..\\PhysicalDrive0', '\\\\.\\pipe\\a\\..\\..\\C:\\x', '//./pipe/./x', '\\\\?\\pipe\\..\\x', '\\\\.\\pipe\\x\\', '\\\\.\\pipe\\x/', '\\\\.\\pipe\\', '\\\\.\\NUL', '\\\\.\\COM1'] //管道前綴相符而不得豁免者與其他裝置
let SRC = 'C:\\w\\src.txt' //替身中唯一既存之一般檔案
let TAR = 'C:\\w\\tar.txt' //替身中不存在之目標


//stub, 只記錄、不動作之fs替身: SRC為一般檔案, 'C:\\w'與'C:\\'為資料夾, 其餘路徑皆不存在(stat、lstat拋ENOENT); 寫入類方法只記錄; 串流為不寫任何檔之可寫流與單一chunk之可讀流
function stub() {
    let calls = []
    let enoent = () => Object.assign(new Error('stub ENOENT'), { code: 'ENOENT' })
    let base = { isFile: () => false, isDirectory: () => false, isSymbolicLink: () => false, isFIFO: () => false, isSocket: () => false, isBlockDevice: () => false, isCharacterDevice: () => false, nlink: 1, dev: 1, size: 1 }
    let fileStat = { ...base, isFile: () => true, ino: 7 }
    let dirStat = { ...base, isDirectory: () => true, ino: 8 }
    let f = {}
    for (let m of ['statSync', 'lstatSync']) {
        f[m] = (p) => {
            calls.push([m, p])
            if (p === SRC) {
                return fileStat
            }
            if (p === 'C:\\w' || p === 'C:\\') {
                return dirStat
            }
            throw enoent()
        }
    }
    for (let m of ['writeFileSync', 'copyFileSync', 'renameSync', 'mkdirSync', 'unlinkSync', 'rmSync', 'rmdirSync']) {
        f[m] = (...a) => {
            calls.push([m, ...a.slice(0, 2).filter((v) => typeof v === 'string')]) //路徑引數(copyFileSync、renameSync含第2個)
        }
    }
    f.existsSync = (p) => {
        calls.push(['existsSync', p])
        return p === SRC
    }
    f.realpathSync = (p) => {
        calls.push(['realpathSync', p])
        return p
    }
    f.readdirSync = (p) => {
        calls.push(['readdirSync', p])
        return []
    }
    f.openSync = (p) => {
        calls.push(['openSync', p])
        return 3
    }
    f.fstatSync = () => fileStat
    f.readSync = () => 1
    f.writeSync = (fd, buf, off, n) => {
        calls.push(['writeSync'])
        return n
    }
    f.closeSync = () => {}
    f.createReadStream = (p) => {
        calls.push(['createReadStream', p])
        return Readable.from([Buffer.from('x')])
    }
    f.createWriteStream = (p) => {
        calls.push(['createWriteStream', p])
        return new Writable({ write: (c, e, cb) => cb() })
    }
    return { fs: f, calls }
}


//settle, 統一結果: 回{ error }者、reject或拋錯者為{ err }(Error取message, 另帶code), 其餘為{ ok: true }
async function settle(fn) {
    try {
        let r = await fn()
        if (r && typeof r === 'object' && 'error' in r) {
            return { err: r.error }
        }
        return { ok: true }
    }
    catch (e) {
        if (e instanceof Error) {
            return e.code ? { err: e.message, code: e.code } : { err: e.message }
        }
        return { err: e }
    }
}


let root = path.resolve('./test/_tmp/fsWriteTargetSep') //夾具, 測完即刪
let server = null
let hits = 0
let urlOf = (p) => `http://127.0.0.1:${server.address().port}${p}`


//gates, 扣住回應之閘門(並行下載案): afterEach一律放行(冪等)
let gates = []


describe(`寫入類函數入口拒收受保護路徑與以分隔字元結尾之路徑(R-FS-PROTECTED-01, 第769項其餘, c774)`, function() {

    before(async function() {
        let rr = path.resolve(root)
        assert.ok(rr.endsWith(`${path.sep}test${path.sep}_tmp${path.sep}fsWriteTargetSep`))
        fs.rmSync(rr, { recursive: true, force: true })
        fs.mkdirSync(rr, { recursive: true })
        fs.writeFileSync(path.join(rr, 'spawn.mjs'), `import fs from 'fs'\nfs.appendFileSync(process.argv[2], 'x')\n`)
        server = http.createServer((req, res) => {
            hits++
            if (req.url === '/fail') {
                res.writeHead(500)
                res.end()
                return
            }
            if (req.url === '/drop') {
                res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '100' })
                res.write('PART')
                let release = null
                let pm = new Promise((resolve) => {
                    release = resolve
                })
                gates.push(release)
                pm.then(() => res.socket.destroy()) //放行時中途斷線
                return
            }
            if (req.url === '/slow') {
                res.writeHead(200, { 'content-type': 'application/octet-stream' })
                res.write('SLOW1')
                let release = null
                let pm = new Promise((resolve) => {
                    release = resolve
                })
                gates.push(release)
                pm.then(() => res.end('SLOW2'))
                return
            }
            res.writeHead(200, { 'content-type': 'application/octet-stream' })
            res.end('DL')
        })
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)) //作業系統配發埠, 不連外部服務
    })

    afterEach(function() {
        for (let g of gates) {
            g()
        }
    })

    after(async function() {
        server.closeAllConnections()
        await new Promise((resolve) => server.close(resolve))
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

    //rows, 報告§2.2之第1~8、10~13列(第9列原子寫入家族屬774b, 不在此列); 每列每個路徑參數一項: call(p, rec)以p為該參數呼叫(其他參數為有效值), pipe為是否適用本機具名管道之例外
    let spawnMarker = () => path.join(root, `spawned-${process.pid}.txt`)
    let countFetch = (rec) => (...a) => {
        rec.calls.push(['fetch']) //注入之fetch: 每次呼叫記入替身之紀錄
        return fetch(...a)
    }
    let rows = [
        { id: '#1 fsWriteTextCore', name: 'fp', pipe: true, call: (p, rec) => fsWriteTextCore(p, 'c', { fs: rec.fs, path: path.win32 }) },
        { id: '#14 fsAppendLineCore', name: 'fp', pipe: false, call: (p, rec) => fsAppendLineCore(p, 'c', { fs: rec.fs, path: path.win32 }) }, //R-FS-APPEND-LINE-01: 附寫須讀檔尾, 管道不在例外之列
        { id: '#3 fsCopyFileCore(useSync)', name: 'fpSrc', pipe: false, call: (p, rec) => fsCopyFileCore(p, TAR, { fs: rec.fs, path: path.win32 }) },
        { id: '#3 fsCopyFileCore(useSync)', name: 'fpTar', pipe: true, call: (p, rec) => fsCopyFileCore(SRC, p, { fs: rec.fs, path: path.win32 }) },
        { id: '#3 fsCopyFileCore(async)', name: 'fpSrc', pipe: false, async: true, call: (p, rec) => fsCopyFileCore(p, TAR, { fs: rec.fs, path: path.win32, useSync: false }) },
        { id: '#3 fsCopyFileCore(async)', name: 'fpTar', pipe: true, async: true, call: (p, rec) => fsCopyFileCore(SRC, p, { fs: rec.fs, path: path.win32, useSync: false }) },
        { id: '#4 fsRenameFileCore', name: 'fpOld', pipe: false, call: (p, rec) => fsRenameFileCore(p, TAR, { fs: rec.fs, path: path.win32 }) },
        { id: '#5 fsRenameFileCore', name: 'fpNew', pipe: false, call: (p, rec) => fsRenameFileCore(SRC, p, { fs: rec.fs, path: path.win32 }) },
        { id: '#6 fsRenameFileSafeCore', name: 'fpOld', pipe: false, call: (p, rec) => fsRenameFileSafeCore(p, TAR, { fs: rec.fs, path: path.win32 }) },
        { id: '#6 fsRenameFileSafeCore', name: 'fpNew', pipe: false, call: (p, rec) => fsRenameFileSafeCore(SRC, p, { fs: rec.fs, path: path.win32 }) },
        { id: '#6 fsRenameFileSafeCore(overwrite)', name: 'fpNew', pipe: false, call: (p, rec) => fsRenameFileSafeCore(SRC, p, { fs: rec.fs, path: path.win32, overwrite: true }) },
        { id: '#7 fsCreateFileCore', name: 'fp', pipe: false, call: (p, rec) => fsCreateFileCore(p, 'x', { fs: rec.fs, path: path.win32 }) },
        { id: '#10 fsCopyFileSafeCore', name: 'fpSrc', pipe: false, call: (p, rec) => fsCopyFileSafeCore(p, TAR, { fs: rec.fs, path: path.win32 }) },
        { id: '#10 fsCopyFileSafeCore', name: 'fpTar', pipe: false, call: (p, rec) => fsCopyFileSafeCore(SRC, p, { fs: rec.fs, path: path.win32 }) },
        { id: '#11 fsDownloadFileCore', name: 'fpOut', pipe: false, async: true, call: (p, rec) => fsDownloadFileCore(urlOf('/dl'), p, { fs: rec.fs, Readable, pipeline, path: path.win32 }) },
        { id: '#12 fsDownloadFileVerifyCore', name: 'fpOut', pipe: false, async: true, call: (p, rec) => fsDownloadFileVerifyCore(urlOf('/dl'), p, { sha256: 'a'.repeat(64) }, { fs: rec.fs, fetch: countFetch(rec) }) },
        { id: '#13 execCliJsonFile', name: 'opt.outputPath', pipe: false, async: true, call: (p) => execCliJsonFile({ exe: process.execPath, script: path.join(root, 'spawn.mjs'), args: [spawnMarker()], outputPath: p, timeoutMs: 20000 }) },
    ]

    //zero, 斷言之前提: 0次fs呼叫、0次下載(伺服器收到之請求數)、0次子程序(標記檔不存在)
    let runBad = async (row, p) => {
        let rec = stub()
        let h0 = hits
        let ret = row.call(p, rec)
        let isPm = ret !== null && typeof ret === 'object' && typeof ret.then === 'function'
        let r = await settle(() => ret)
        return { r, calls: rec.calls, hits: hits - h0, spawned: fs.existsSync(spawnMarker()), isPm }
    }

    for (let row of rows) {

        it(`${row.id} ${row.name}: should reject every protected path and every trailing-separator form with '${MSG(row.name)}' through its own channel, with 0 fs calls, downloads and child processes`, async function() {
            this.timeout(60000)
            //JSDoc: 於路徑之有效性檢查之後、任何副作用之前不查狀態即拒收; 失敗通道沿原通道(回傳Promise者仍為Promise)
            for (let p of BAD) {
                if (row.pipe && LOCAL_PIPES.includes(p)) {
                    continue //本機具名管道之例外, 另案驗之
                }
                let o = await runBad(row, p)
                let err = row.id.startsWith('#12') ? { err: MSG(row.name), code: 'E_ARG' } : { err: MSG(row.name) }
                assert.deepStrictEqual({ p, r: o.r, calls: o.calls, hits: o.hits, spawned: o.spawned, isPm: o.isPm }, { p, r: err, calls: [], hits: 0, spawned: false, isPm: row.async === true })
            }
        })

        it(`${row.id} ${row.name}: control: ordinary paths (NOT_PROTECTED) are not rejected by this rule`, async function() {
            this.timeout(60000)
            //對照(修前亦綠): 字面判定不得誤擋一般路徑
            for (let p of NOT_PROTECTED) {
                let o = await runBad(row, p)
                assert.notDeepStrictEqual(o.r, { err: MSG(row.name) }, p)
                assert.notDeepStrictEqual(o.r, { err: MSG(row.name), code: 'E_ARG' }, p)
                if (!row.id.startsWith('#12') && !row.id.startsWith('#13')) {
                    assert.ok(o.calls.length > 0, `${p}: must proceed to the file system`) //#12之替身不足其相依(先以相依無效回報)、#13不經注入之fs, 只斷言不得本規則之訊息
                }
            }
            if (fs.existsSync(spawnMarker())) {
                fs.unlinkSync(spawnMarker())
            }
        })

        it(`${row.id} ${row.name}: local named pipes are ${row.pipe ? 'still written (exception D11)' : 'rejected (no exception)'}, other pipe-like and device paths are rejected`, async function() {
            this.timeout(60000)
            for (let p of LOCAL_PIPES) {
                let o = await runBad(row, p)
                if (row.pipe) {
                    //JSDoc: 本機之Windows具名管道照常寫入: 寫入之呼叫恰以該路徑發生一次(本規則不擋)
                    let writes = o.calls.filter((c) => (c[0] === 'writeFileSync' || c[0] === 'createWriteStream') ? c[1] === p : (c[0] === 'copyFileSync' && c[2] === p))
                    assert.deepStrictEqual({ p, r: o.r, writes: writes.length }, { p, r: { ok: true }, writes: 1 })
                }
                else {
                    let err = row.id.startsWith('#12') ? { err: MSG(row.name), code: 'E_ARG' } : { err: MSG(row.name) }
                    assert.deepStrictEqual({ p, r: o.r, calls: o.calls, hits: o.hits, spawned: o.spawned }, { p, r: err, calls: [], hits: 0, spawned: false })
                }
            }
            for (let p of NOT_PIPE) {
                let o = await runBad(row, p)
                let err = row.id.startsWith('#12') ? { err: MSG(row.name), code: 'E_ARG' } : { err: MSG(row.name) }
                assert.deepStrictEqual({ p, r: o.r, calls: o.calls, hits: o.hits, spawned: o.spawned }, { p, r: err, calls: [], hits: 0, spawned: false })
            }
        })

    }

    it(`#2 fsBuildWriteStreamText: create should reject every protected path and trailing-separator form with 'invalid fp: must be a file path' without opening (local named pipes excepted)`, async function() {
        //fsBuildWriteStreamText固定使用內建fs: 以createWriteStream之呼叫紀錄(暫換fs.createWriteStream)斷言0次開檔; 被測函數不因替換而開啟真實檔案
        let opened = []
        let orig = fs.createWriteStream
        fs.createWriteStream = (p, o) => {
            opened.push(p)
            return new Writable({ write: (c, e, cb) => cb() })
        }
        try {
            for (let p of [...BAD, ...NOT_PIPE].filter((v) => !LOCAL_PIPES.includes(v))) {
                let w = fsBuildWriteStreamText()
                let pm = w.create(p)
                await w.end() //先end再等create之結果: 拿掉保護之版本開啟替身之可寫流, 須end才finish, 否則懸置而使finally之還原不執行
                let r = await settle(() => pm)
                assert.deepStrictEqual({ p, r, opened }, { p, r: { err: MSG('fp'), code: 'EINVAL' }, opened: [] }) //reject之值為Error(R-FS-WRITE-DRAIN-01)
            }
            for (let p of [...LOCAL_PIPES, ...NOT_PROTECTED]) {
                let w = fsBuildWriteStreamText()
                let pm = w.create(p)
                w.write('a')
                await w.end()
                let r = await settle(() => pm)
                assert.deepStrictEqual({ p, r, opened: opened.slice(-1) }, { p, r: { ok: true }, opened: [path.isAbsolute(p) || LOCAL_PIPES.includes(p) ? p : path.resolve(p)] }) //管道之例外(於各平台皆原樣)與一般路徑照常開啟, 相對路徑於呼叫當時定案(R-FS-CWD-01)
            }
        }
        finally {
            fs.createWriteStream = orig
        }
    })

    it(`#1 fsWriteJson: should reject every protected path and trailing-separator form with 'invalid fp: must be a file path' before serializing (toJSON not called), checking inp first`, function() {
        //fsWriteJson固定使用內建fs: 以暫換fs.writeFileSync、mkdirSync、unlinkSync之呼叫紀錄斷言0次寫入、建立與刪除(拿掉兩道保護之版本亦不會對根、UNC分享等真的建資料夾); 序列化以toJSON之呼叫次數斷言0次
        let n = 0
        let inp = {
            toJSON: () => {
                n++
                return { a: 1 }
            },
        }
        let wrote = []
        let other = []
        let orig = fs.writeFileSync
        let origMkdir = fs.mkdirSync
        let origUnlink = fs.unlinkSync
        fs.writeFileSync = (p) => {
            wrote.push(p)
        }
        fs.mkdirSync = (p) => {
            other.push(['mkdirSync', p])
        }
        fs.unlinkSync = (p) => {
            other.push(['unlinkSync', p])
        }
        try {
            for (let p of [...BAD, ...NOT_PIPE].filter((v) => !LOCAL_PIPES.includes(v))) {
                let r = fsWriteJson(p, inp)
                assert.deepStrictEqual({ p, r, n, wrote, other }, { p, r: { error: MSG('fp') }, n: 0, wrote: [], other: [] })
            }
            assert.deepStrictEqual(fsWriteJson('a.txt/', 5), { error: 'invalid inp: must be an object or array' }) //JSDoc: inp之型別檢查在路徑之前
            assert.deepStrictEqual([fsWriteJson(5, inp), n], [{ error: 'invalid fp: must be a non-empty string' }, 0]) //無效路徑亦先於序列化
            for (let p of LOCAL_PIPES) {
                let r = fsWriteJson(p, inp)
                assert.deepStrictEqual({ p, r, last: wrote.slice(-1) }, { p, r: { success: p }, last: [p] }) //管道之例外: 照常寫入
            }
        }
        finally {
            fs.writeFileSync = orig
            fs.mkdirSync = origMkdir
            fs.unlinkSync = origUnlink
        }
    })

    it(`#8 downloadExcelFileFromData: should resolve { error: 'invalid fileName: must be a file path' } in Node for every protected path and trailing-separator form, before converting the data (0 reads of data)`, async function() {
        //轉換以data之讀取次數(Proxy之get)斷言0次: 判型(Array.isArray)不經get, 轉換讀取data[0]
        let reads = 0
        let data = new Proxy([['a', 'b'], [1, 2]], {
            get: (t, k, r) => {
                reads++
                return Reflect.get(t, k, r)
            },
        })
        let wrote = []
        let orig = fs.writeFileSync
        fs.writeFileSync = (p) => {
            wrote.push(p)
        }
        try {
            for (let p of [...BAD, ...NOT_PIPE]) {
                let r = await downloadExcelFileFromData(p, 'data', data)
                assert.deepStrictEqual({ p, r, reads, wrote }, { p, r: { error: MSG('fileName') }, reads: 0, wrote: [] })
            }
        }
        finally {
            fs.writeFileSync = orig
        }
    })

    it(`should check the validity of every path parameter first (messages of already-invalid input unchanged), then the protected rule in parameter order`, async function() {
        let rec = stub()
        let cases = [
            //前數案為對照(修前亦得同一訊息: 已無效之輸入沿原訊息)
            [() => fsCopyFileCore('a.txt/', 123, { fs: rec.fs, path: path.win32 }), { error: 'invalid fpTar: must be a non-empty string' }],
            [() => fsRenameFileCore('a.txt/', '', { fs: rec.fs }), { error: 'invalid fpNew: must be a non-empty string' }],
            [() => fsCopyFileCore('a.txt/', 'b.txt/', { fs: rec.fs, path: path.win32 }), { error: MSG('fpSrc') }],
            [() => fsRenameFileCore('a.txt/', 'b.txt/', { fs: rec.fs }), { error: MSG('fpOld') }],
            [() => fsRenameFileSafeCore('a.txt/', 'b.txt/', { fs: rec.fs }), { error: MSG('fpOld') }],
            [() => fsCopyFileSafeCore('a.txt/', 'b.txt/', { fs: rec.fs }), { error: MSG('fpSrc') }],
            [() => fsWriteTextCore('a.txt/', 5, { fs: rec.fs }), { error: MSG('fp') }], //路徑先於c
            [() => fsCreateFileCore('a.txt/', 5, { fs: rec.fs }), { error: MSG('fp') }], //路徑先於data
            [() => fsAppendLineCore('a.txt/', 5, { fs: rec.fs }), { error: MSG('fp') }], //路徑先於text
        ]
        for (let [fn, want] of cases) {
            assert.deepStrictEqual(fn(), want)
        }
        assert.deepStrictEqual(rec.calls, [])
    })

    describe(`Windows實體(test/_tmp夾具): 既存之檔以'/'、'\\'結尾, 經對外函數與Core(真實fs)皆拒收且夾具不變`, function() {

        let fx = ''
        let n = 0

        //snap, 夾具內各項(含子資料夾)之名稱與內容
        let snap = (d) => {
            let out = {}
            let walk = (dd, pre) => {
                for (let e of fs.readdirSync(dd, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
                    let p = path.join(dd, e.name)
                    if (e.isDirectory()) {
                        out[pre + e.name + '/'] = 'D'
                        walk(p, pre + e.name + '/')
                    }
                    else {
                        out[pre + e.name] = fs.readFileSync(p, 'utf8')
                    }
                }
            }
            walk(d, '')
            return out
        }

        beforeEach(function() {
            n++
            fx = path.join(root, `real${n}`)
            fs.mkdirSync(fx, { recursive: true })
            fs.writeFileSync(path.join(fx, 'a.txt'), 'A')
            fs.writeFileSync(path.join(fx, 'b.txt'), 'B')
        })

        //forms, 夾具內之應拒收寫法: 既存之檔與不存在者各以'/'、'\'結尾, 最末段為'.'、'..'(以字串組出, 不經path.join之正規化)
        let forms = () => [`${fx}\\a.txt\\`, `${fx}/a.txt/`, `${fx}\\a.txt//`, `${fx}\\nope\\c.txt\\`, `${fx}/nope/`, `${fx}\\x\\..`, `${fx}\\.`]

        let realRows = () => {
            let A = path.join(fx, 'a.txt')
            let N = path.join(fx, 'n.txt')
            return [
                ['fsWriteText', 'fp', (p) => fsWriteText(p, 'c')],
                ['fsWriteTextCore', 'fp', (p) => fsWriteTextCore(p, 'c', { fs })],
                ['fsAppendLine', 'fp', (p) => fsAppendLine(p, 'c')],
                ['fsAppendLineCore', 'fp', (p) => fsAppendLineCore(p, 'c', { fs })],
                ['fsWriteJson', 'fp', (p) => fsWriteJson(p, { a: 1 })],
                ['fsBuildWriteStreamText', 'fp', async (p) => {
                    let w = fsBuildWriteStreamText()
                    let pm = w.create(p)
                    await w.end()
                    return pm
                }],
                ['fsCopyFile(fpSrc)', 'fpSrc', (p) => fsCopyFile(p, N)],
                ['fsCopyFile(fpTar)', 'fpTar', (p) => fsCopyFile(A, p)],
                ['fsCopyFile(fpTar, async)', 'fpTar', (p) => fsCopyFile(A, p, { useSync: false })],
                ['fsRenameFile(fpOld)', 'fpOld', (p) => fsRenameFile(p, N)],
                ['fsRenameFile(fpNew)', 'fpNew', (p) => fsRenameFile(A, p)],
                ['fsRenameFileSafe(fpOld)', 'fpOld', (p) => fsRenameFileSafe(p, N)],
                ['fsRenameFileSafe(fpNew, overwrite)', 'fpNew', (p) => fsRenameFileSafe(A, p, { overwrite: true })],
                ['fsCreateFile', 'fp', (p) => fsCreateFile(p, 'x')],
                ['fsCopyFileSafe(fpSrc)', 'fpSrc', (p) => fsCopyFileSafe(p, N)],
                ['fsCopyFileSafe(fpTar)', 'fpTar', (p) => fsCopyFileSafe(A, p)],
                ['fsDownloadFile', 'fpOut', (p) => fsDownloadFile(urlOf('/dl'), p)],
                ['fsDownloadFileVerify', 'fpOut', (p) => fsDownloadFileVerify(urlOf('/dl'), p, { sha256: 'a'.repeat(64) })],
                ['downloadExcelFileFromData', 'fileName', (p) => downloadExcelFileFromData(p, 'data', [['a'], [1]])],
                ['execCliJsonFile', 'opt.outputPath', (p) => execCliJsonFile({ exe: process.execPath, script: path.join(root, 'spawn.mjs'), args: [spawnMarker()], outputPath: p, timeoutMs: 20000 })],
            ]
        }

        it(`should reject each form for every function and leave the fixture (names and contents) unchanged, without downloading or spawning`, async function() {
            this.timeout(60000)
            let before = snap(fx)
            assert.deepStrictEqual(before, { 'a.txt': 'A', 'b.txt': 'B' })
            for (let [id, name, fn] of realRows()) {
                for (let p of forms()) {
                    let h0 = hits
                    let r = await settle(() => fn(p))
                    let want = { err: MSG(name) }
                    if (id === 'fsDownloadFileVerify') {
                        want.code = 'E_ARG'
                    }
                    if (id === 'fsBuildWriteStreamText') {
                        want.code = 'EINVAL' //create之reject值一律為Error(R-FS-WRITE-DRAIN-01)
                    }
                    assert.deepStrictEqual({ id, p, r, st: snap(fx), hits: hits - h0, spawned: fs.existsSync(spawnMarker()) }, { id, p, r: want, st: before, hits: 0, spawned: false })
                }
            }
        })

        it(`control: the same functions with the plain path of the existing file proceed (Windows treats 'a.txt/' as a.txt, so the rule above is what keeps a.txt)`, function() {
            //對照: 以不帶分隔字元之路徑, 寫入類照常覆寫a.txt
            let A = path.join(fx, 'a.txt')
            assert.deepStrictEqual(fsWriteText(A, 'W'), { success: A })
            assert.strictEqual(fs.readFileSync(A, 'utf8'), 'W')
            if (process.platform === 'win32') {
                //Windows實體: 開檔把'a.txt\'當成a.txt(本規則之前提; 不經被測函數)
                let fd = fs.openSync(`${A}\\`, 'r')
                fs.closeSync(fd)
            }
        })

    })

    describe(`本機具名管道之例外(D11)以真實管道驗證: fsWriteJson、fsBuildWriteStreamText、fsCopyFile寫入管道`, function() {

        let k = 0

        //withPipe, 起本機具名管道伺服器, 收集首個連線之資料至其結束
        let withPipe = async (fn) => {
            k++
            let p = `\\\\.\\pipe\\wsemi-fsWriteTargetSep-${process.pid}-${k}`
            let data = ''
            let conns = 0
            let done = null
            let pmEnd = new Promise((resolve) => {
                done = resolve
            })
            let srv = net.createServer((c) => {
                conns++
                c.on('data', (b) => {
                    data += b.toString()
                })
                c.on('end', () => {
                    if (data !== '') {
                        done()
                    }
                })
                c.on('error', () => {})
            })
            await new Promise((resolve) => srv.listen(p, resolve))
            try {
                let r = await fn(p)
                let guard = null
                await Promise.race([pmEnd, new Promise((resolve) => {
                    guard = setTimeout(resolve, 10000) //防懸置上限
                })])
                clearTimeout(guard)
                return { r, data, conns }
            }
            finally {
                await new Promise((resolve) => srv.close(resolve))
            }
        }

        before(function() {
            if (process.platform !== 'win32') {
                this.skip() //具名管道路徑只存在於Windows
            }
        })

        it(`fsWriteJson should write the JSON to a local named pipe (not rejected by the rule)`, async function() {
            let o = await withPipe((p) => fsWriteJson(p, { a: 1 }))
            assert.deepStrictEqual({ ok: 'success' in o.r, data: o.data }, { ok: true, data: '{"a":1}' })
        })

        it(`fsBuildWriteStreamText should open and write a local named pipe (not rejected by the rule)`, async function() {
            let o = await withPipe(async (p) => {
                let w = fsBuildWriteStreamText()
                let pm = w.create(p)
                w.write('L1')
                await w.end()
                return settle(() => pm)
            })
            assert.deepStrictEqual({ r: o.r, data: o.data }, { r: { ok: true }, data: 'L1\n' })
        })

        it(`fsCopyFile should copy into a local named pipe as the target (not rejected by the rule)`, async function() {
            let src = path.join(root, `pipe-src-${process.pid}.txt`)
            fs.writeFileSync(src, 'COPY')
            try {
                let o = await withPipe((p) => fsCopyFile(src, p, { useSync: false }))
                assert.deepStrictEqual({ ok: 'success' in o.r, data: o.data }, { ok: true, data: 'COPY' })
            }
            finally {
                fs.rmSync(src, { force: true })
            }
        })

    })

    describe(`#7 fsCreateFile以排他方式建立(flag 'wx')`, function() {

        it(`should create the file with flag 'wx' and its encoding (stand-in records the options)`, function() {
            let rec = stub()
            let opts = []
            rec.fs.writeFileSync = (p, d, o) => {
                opts.push([p, d, o])
            }
            assert.deepStrictEqual(fsCreateFileCore('C:\\w\\new.txt', 'x', { fs: rec.fs, path: path.win32, encoding: 'latin1' }), { success: 'done: C:\\w\\new.txt' })
            assert.deepStrictEqual(opts, [['C:\\w\\new.txt', 'x', { encoding: 'latin1', flag: 'wx' }]])
        })

        it(`should return 'invalid fp: must not already exist' when the entry appears between the check and the write (EEXIST), and pass other errors through`, function() {
            let rec = stub()
            rec.fs.writeFileSync = () => {
                throw Object.assign(new Error(`EEXIST: file already exists, open 'C:\\w\\new.txt'`), { code: 'EEXIST' })
            }
            assert.deepStrictEqual(fsCreateFileCore('C:\\w\\new.txt', 'x', { fs: rec.fs, path: path.win32 }), { error: stateErr('invalid fp: must not already exist', 'EEXIST') })
            rec.fs.writeFileSync = () => {
                throw Object.assign(new Error(`EACCES: permission denied, open 'C:\\w\\new.txt'`), { code: 'EACCES' })
            }
            let r = fsCreateFileCore('C:\\w\\new.txt', 'x', { fs: rec.fs, path: path.win32 })
            assert.deepStrictEqual([r.error instanceof Error, r.error.message, r.error.code], [true, 'operation failed (code EACCES)', 'EACCES'])
        })

        it(`(real fs) should not write through a hard link created by another party right after the existence check (victim unchanged)`, function() {
            let d = path.join(root, `wx-${process.pid}`)
            fs.mkdirSync(d, { recursive: true })
            let victim = path.join(d, 'victim.txt')
            let fp = path.join(d, 'new.txt')
            fs.writeFileSync(victim, 'VICTIM')
            let fsx = {
                ...fs,
                writeFileSync: (p, data, o) => {
                    fs.linkSync(victim, p) //不存在判定之後、建立之前被他方建為他檔之硬連結
                    return fs.writeFileSync(p, data, o)
                },
            }
            let r = fsCreateFileCore(fp, 'NEW', { fs: fsx })
            assert.deepStrictEqual({ r, victim: fs.readFileSync(victim, 'utf8'), nlink: fs.statSync(victim).nlink }, { r: { error: stateErr('invalid fp: must not already exist', 'EEXIST') }, victim: 'VICTIM', nlink: 2 })
        })

    })

    describe(`#11 fsDownloadFile之暫存檔: 唯一名, 失敗時只清除本次建立者`, function() {

        it(`should not remove the temp file of another download of the same fpOut when this one fails (HTTP 500), and the other completes`, async function() {
            this.timeout(30000)
            let d = path.join(root, `dlpar-${process.pid}`)
            fs.mkdirSync(d, { recursive: true })
            let fpOut = path.join(d, 'out.bin')
            //A: 寫入流開檔(open)後才發B; 伺服器扣住A之後半段回應至B結束
            let tempA = null
            let openedA = null
            let pmOpenA = new Promise((resolve) => {
                openedA = resolve
            })
            let fsA = {
                ...fs,
                createWriteStream: (p, o) => {
                    tempA = p
                    let s = fs.createWriteStream(p, o)
                    s.on('open', () => openedA())
                    return s
                },
            }
            let g0 = gates.length
            let pmA = fsDownloadFileCore(urlOf('/slow'), fpOut, { fs: fsA, Readable, pipeline })
            let guard = null
            await Promise.race([pmOpenA, new Promise((resolve, reject) => {
                guard = setTimeout(() => reject(new Error('A did not open its temp file')), 15000) //防懸置上限
            })])
            clearTimeout(guard)
            assert.ok(fs.existsSync(tempA), 'A temp exists')
            assert.notStrictEqual(tempA, `${fpOut}.download`) //暫存檔名非固定名
            let errB = await fsDownloadFile(urlOf('/fail'), fpOut).then(() => null, (e) => e)
            assert.deepStrictEqual(errShape(errB), stateShape('failed to download: status[500] Internal Server Error', 'E_HTTP'))
            assert.ok(fs.existsSync(tempA), 'B must not remove the temp file of A') //修前: B之失敗刪除固定名之暫存檔(即A之暫存檔)
            assert.strictEqual(gates.length, g0 + 1)
            gates[g0]() //放行A之後半段
            let rA = await pmA
            assert.deepStrictEqual({ rA, out: fs.readFileSync(fpOut, 'utf8'), rest: fs.readdirSync(d) }, { rA: fpOut, out: 'SLOW1SLOW2', rest: ['out.bin'] })
        })

        it(`should remove its own temp file when the connection drops mid-stream after the temp file was opened (created by the open event)`, async function() {
            this.timeout(30000)
            let d = path.join(root, `dldrop-${process.pid}`)
            fs.mkdirSync(d, { recursive: true })
            let fpOut = path.join(d, 'out.bin')
            let temp = null
            let opened = null
            let pmOpen = new Promise((resolve) => {
                opened = resolve
            })
            let fsx = {
                ...fs,
                createWriteStream: (p, o) => {
                    temp = p
                    let s = fs.createWriteStream(p, o)
                    s.on('open', () => opened())
                    return s
                },
            }
            let g0 = gates.length
            let pm = fsDownloadFileCore(urlOf('/drop'), fpOut, { fs: fsx, Readable, pipeline }).then(() => null, (e) => e)
            let guard = null
            await Promise.race([pmOpen, new Promise((resolve, reject) => {
                guard = setTimeout(() => reject(new Error('temp file not opened')), 15000) //防懸置上限
            })])
            clearTimeout(guard)
            assert.ok(fs.existsSync(temp), 'temp exists before the drop')
            assert.strictEqual(gates.length, g0 + 1)
            gates[g0]() //放行: 伺服器中途斷線
            let err = await pm
            assert.deepStrictEqual([err instanceof Error, err.code, err.message.startsWith('failed to download: ')], [true, 'E_NETWORK', true], String(err))
            assert.deepStrictEqual({ temp: fs.existsSync(temp), rest: fs.readdirSync(d) }, { temp: false, rest: [] }) //JSDoc: 只清除本次建立之暫存檔(已開檔者)
        })

        it(`(memory fs, no open event) should remove its own temp file when the rename fails after the download completed (created after pipeline)`, async function() {
            let m = makeMemFs(path.posix, { dirs: ['/w'] })
            let temps = []
            let fsx = {
                ...m.fs,
                createWriteStream: (p, o) => {
                    temps.push(p)
                    return m.fs.createWriteStream(p, o) //記憶體fs之可寫流不發open事件
                },
                renameSync: () => {
                    throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })
                },
            }
            let err = await fsDownloadFileCore(urlOf('/dl'), '/w/out.bin', { fs: fsx, Readable, pipeline, path: path.posix }).then(() => null, (e) => e)
            assert.deepStrictEqual(errShape(err), stateShape('failed to download: operation failed (code EPERM)', 'EPERM'))
            assert.strictEqual(temps.length, 1)
            assert.deepStrictEqual({ temp: m.has(temps[0]), out: m.has('/w/out.bin') }, { temp: false, out: false })
        })

        //規格(774b外審sol R01): 注入之createWriteStream所回之寫入流不提供on者(只交給注入之pipeline消費)照舊可用, 以pipeline完成判定已建立
        it(`(memory fs) should accept an injected write stream without on (consumed by an injected pipeline) and complete the download (774b)`, async function() {
            let m = makeMemFs(path.posix, { dirs: ['/w'] })
            let fsx = {
                ...m.fs,
                createWriteStream: (p, o) => {
                    let s = m.fs.createWriteStream(p, o)
                    return { write: (c) => s.write(c), end: (cb) => s.end(cb) } //無on之寫入端
                },
            }
            let pipe = async (rs, ws) => {
                for await (let c of rs) {
                    ws.write(c)
                }
                await new Promise((resolve) => ws.end(resolve))
            }
            let r = await fsDownloadFileCore(urlOf('/dl'), '/w/out.bin', { fs: fsx, Readable, pipeline: pipe, path: path.posix }).then((v) => ({ ok: v }), (e) => ({ err: e }))
            assert.deepStrictEqual(r, { ok: '/w/out.bin' })
            assert.ok(m.has('/w/out.bin'))
        })

        it(`should remove only its own temp file on a failure after creating it (the rename fails), keeping other entries`, async function() {
            let d = path.join(root, `dlown-${process.pid}`)
            fs.mkdirSync(d, { recursive: true })
            let fpOut = path.join(d, 'out.bin')
            fs.writeFileSync(fpOut, 'OLD')
            fs.writeFileSync(`${fpOut}.download`, 'OLD-FIXED-NAME') //原固定名之殘留(非本次建立者)
            let created = []
            let fsx = {
                ...fs,
                createWriteStream: (p, o) => {
                    created.push(p)
                    return fs.createWriteStream(p, o)
                },
                renameSync: () => {
                    throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })
                },
            }
            let err = await fsDownloadFileCore(urlOf('/dl'), fpOut, { fs: fsx, Readable, pipeline }).then(() => null, (e) => e)
            assert.deepStrictEqual(errShape(err), stateShape('failed to download: operation failed (code EPERM)', 'EPERM'))
            assert.strictEqual(created.length, 1)
            assert.deepStrictEqual({ rest: fs.readdirSync(d).sort(), out: fs.readFileSync(fpOut, 'utf8'), old: fs.readFileSync(`${fpOut}.download`, 'utf8') }, { rest: ['out.bin', 'out.bin.download'], out: 'OLD', old: 'OLD-FIXED-NAME' })
        })

        it(`should fail with EISDIR before the request when fpOut is a folder: no temp file is created and every entry is kept`, async function() {
            let d = path.join(root, `dldir-${process.pid}`)
            fs.mkdirSync(d, { recursive: true })
            let fpOut = path.join(d, 'out.bin')
            fs.mkdirSync(fpOut) //fpOut為資料夾: 送出請求之前即失敗(原下載完成後才於改名失敗)
            fs.writeFileSync(path.join(fpOut, 'keep.txt'), 'K')
            fs.writeFileSync(`${fpOut}.download`, 'OLD-FIXED-NAME') //原固定名之殘留(非本次建立者)
            let created = []
            let fsx = {
                ...fs,
                createWriteStream: (p, o) => {
                    created.push(p)
                    return fs.createWriteStream(p, o)
                },
            }
            let err = await fsDownloadFileCore(urlOf('/dl'), fpOut, { fs: fsx, Readable, pipeline }).then(() => null, (e) => e)
            assert.deepStrictEqual(errShape(err), stateShape('failed to download: operation failed (code EISDIR)', 'EISDIR'))
            assert.strictEqual(created.length, 0)
            assert.deepStrictEqual({ rest: fs.readdirSync(d).sort(), keep: fs.readFileSync(path.join(fpOut, 'keep.txt'), 'utf8'), old: fs.readFileSync(`${fpOut}.download`, 'utf8') }, { rest: ['out.bin', 'out.bin.download'], keep: 'K', old: 'OLD-FIXED-NAME' })
        })

    })

})
