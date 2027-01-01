import fs from 'fs'
import crypto from 'crypto'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import path, { dirname, join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import fsDownloadFile from '../src/fsDownloadFile.mjs'
import fsDownloadFileCore from '../src/fsDownloadFileCore.mjs'
import fsDownloadFileVerify from '../src/fsDownloadFileVerify.mjs'
import { modeToKeep } from '../src/_fsKeepMode.mjs'
import { makeLink } from './tools/linkSandbox.mjs'


//下載就位取代既有檔時沿用其權限位元(R-FS-ATOMIC-05; 只於非Windows), 與fsDownloadFile之整體時限opt.totalMs
//  不連網: globalThis.fetch以替身取代; 真實權限之案只於非Windows執行, 分支另以注入之fs與平台替身於各平台驗


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'fsDownloadFileMode') //測試夾具, after刪除
let isWin = process.platform === 'win32'
let URL_IN = 'http://fake.invalid/x'
let BODY = 'new content'
let EXP = { sha256: crypto.createHash('sha256').update(BODY).digest('hex'), size: BODY.length }
let MSG_TOTAL = 'failed to download: the total time budget (opt.totalMs) is used up'

let nCase = 0
let newDir = () => {
    nCase++
    let d = join(fdFix, `c${nCase}`).replace(/\\/g, '/')
    fs.mkdirSync(d, { recursive: true })
    return d
}

let mkFile = (d, name, mode) => {
    let fp = `${d}/${name}`
    fs.writeFileSync(fp, 'old')
    if (mode !== undefined) {
        fs.chmodSync(fp, mode)
    }
    return fp
}

let oct = (v) => v.toString(8)
let modeOf = (fp) => oct(fs.statSync(fp).mode & 0o7777)
let codeErr = (code) => Object.assign(new Error(code), { code })

//asPosix, 執行期間使被測函數以為平台為linux(fsDownloadFileVerify之平台取自process.platform, 不收opt.path)
let asPosix = async (fun) => {
    let d = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { ...d, value: 'linux' })
    try {
        return await fun()
    }
    finally {
        Object.defineProperty(process, 'platform', d)
    }
}

//spyFs, 目標檔fpTar之statSync回報之mode改為modeTar(null者不帶mode), 記錄暫存檔建立與設定權限之呼叫; hooks可改寫方法
let spyFs = (fpTar, modeTar, hooks = {}) => {
    let calls = { create: [], chmod: [], statTar: 0 }
    let f = { ...fs }
    f.statSync = (p, ...a) => {
        if (path.resolve(p) !== path.resolve(fpTar)) {
            return fs.statSync(p, ...a)
        }
        calls.statTar++
        if (hooks.statTar) {
            hooks.statTar()
        }
        let s = fs.statSync(p, ...a)
        if (modeTar === null) {
            return { isFile: () => true, isDirectory: () => false, size: s.size }
        }
        s.mode = (s.mode & ~0o7777) | modeTar
        return s
    }
    f.createWriteStream = (p, o) => {
        calls.create.push(o)
        return fs.createWriteStream(p, o)
    }
    f.openSync = (p, ...a) => {
        if (a[0] === 'wx') {
            calls.create.push(a)
        }
        return fs.openSync(p, ...a)
    }
    f.fchmodSync = (fd, mode) => {
        calls.chmod.push([typeof fd, mode])
        if (hooks.fchmod) {
            hooks.fchmod()
        }
    }
    return { fs: f, calls }
}


describe(`fsDownloadFile mode and totalMs`, function() {

    let fetchOld = null
    let umask0 = null
    let unhandled = []
    let onUnhandled = (reason) => unhandled.push(reason)

    this.timeout(10000) //等不到落定或取消者以紅案現形

    before(function() {
        fs.rmSync(fdFix, { recursive: true, force: true })
        fs.mkdirSync(fdFix, { recursive: true })
        process.on('unhandledRejection', onUnhandled)
    })

    after(function() {
        process.off('unhandledRejection', onUnhandled)
        fs.rmSync(fdFix, { recursive: true, force: true })
    })

    beforeEach(function() {
        fetchOld = globalThis.fetch
        globalThis.fetch = async () => new Response(BODY)
        unhandled = []
    })

    afterEach(function() {
        globalThis.fetch = fetchOld
        if (umask0 !== null) {
            process.umask(umask0)
            umask0 = null
        }
    })

    describe(`真實檔案系統(非Windows): 取代既有檔時權限位元與原檔相同`, function() {

        before(function() {
            if (isWin) {
                this.skip()
            }
        })

        let CALLS = [
            ['fsDownloadFile', (fp) => fsDownloadFile(URL_IN, fp)],
            ['fsDownloadFileCore', (fp) => fsDownloadFileCore(URL_IN, fp, { fs, Readable, pipeline, path })],
            ['fsDownloadFileVerify', (fp) => fsDownloadFileVerify(URL_IN, fp, EXP, { maxAttempts: 1 })],
        ]

        for (let [fn, call] of CALLS) {

            for (let um of [0o077, 0o022, 0o000]) {
                for (let mode of [0o600, 0o640, 0o755, 0o444, 0o200, 0o000, 0o777]) {
                    it(`${fn}: should keep mode ${oct(mode)} of the replaced file under umask ${oct(um)}`, async function() {
                        let fp = mkFile(newDir(), 'a.bin', mode)
                        let ino = fs.statSync(fp).ino
                        umask0 = process.umask(um)
                        await call(fp)
                        assert.equal(modeOf(fp), oct(mode))
                        assert.notEqual(fs.statSync(fp).ino, ino) //確實以新檔取代
                        fs.chmodSync(fp, 0o600)
                        assert.equal(fs.readFileSync(fp, 'utf8'), BODY)
                    })
                }
            }

            it(`${fn}: should not keep setuid, setgid and sticky`, async function() {
                let fp = mkFile(newDir(), 'a.bin', 0o7755)
                await call(fp)
                assert.equal(modeOf(fp), '755')
            })

            it(`${fn}: should use the default mode for a new file and for a dangling link`, async function() {
                let d = newDir()
                umask0 = process.umask(0o027)
                await call(`${d}/n.bin`)
                assert.equal(modeOf(`${d}/n.bin`), '640')
                makeLink(`${d}/none`, `${d}/l.bin`, 'file')
                await call(`${d}/l.bin`)
                assert.equal(modeOf(`${d}/l.bin`), '640')
                assert.equal(fs.lstatSync(`${d}/l.bin`).isSymbolicLink(), false)
            })

            it(`${fn}: should use the mode of the linked file when the link is replaced, and leave the linked file unchanged`, async function() {
                let d = newDir()
                let fp = mkFile(d, 'real.bin', 0o600)
                makeLink(fp, `${d}/l.bin`, 'file')
                await call(`${d}/l.bin`)
                assert.equal(fs.lstatSync(`${d}/l.bin`).isSymbolicLink(), false)
                assert.equal(modeOf(`${d}/l.bin`), '600')
                assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
            })
        }

    })

    describe(`fsDownloadFileCore: 分支(注入之fs與path.sep)`, function() {

        let P = { sep: '/', dirname: path.dirname }
        let call = (fp, f, p = P) => fsDownloadFileCore(URL_IN, fp, { fs: f, Readable, pipeline, path: p })

        for (let [modeTar, mode] of [[0o600, 0o600], [0o000, 0o000], [0o4755, 0o755], [0o1777, 0o777]]) {
            it(`should create the temporary file with mode ${oct(mode)} and restore the bits by its descriptor when the replaced file has ${oct(modeTar)}`, async function() {
                let fp = mkFile(newDir(), 'a.bin')
                let s = spyFs(fp, modeTar)
                assert.equal(await call(fp, s.fs), fp)
                assert.deepEqual(s.calls.create, [{ flags: 'wx', mode }])
                assert.deepEqual(s.calls.chmod, [['number', mode]])
            })
        }

        it(`should not give a mode when the file does not exist, when its state has no mode, and when it is not a regular file`, async function() {
            let d = newDir()
            let s1 = spyFs(`${d}/n.bin`, 0o600)
            await call(`${d}/n.bin`, s1.fs)
            assert.deepEqual([s1.calls.create, s1.calls.chmod, s1.calls.statTar], [[{ flags: 'wx' }], [], 1])
            let fp = mkFile(d, 'a.bin')
            let s2 = spyFs(fp, null)
            await call(fp, s2.fs)
            assert.deepEqual([s2.calls.create, s2.calls.chmod, s2.calls.statTar], [[{ flags: 'wx' }], [], 1])
            let s3 = spyFs(fp, 0o600)
            let stat0 = s3.fs.statSync
            s3.fs.statSync = (p, ...a) => {
                let r = stat0(p, ...a)
                r.isFile = () => false
                return r
            }
            await call(fp, s3.fs)
            assert.deepEqual([s3.calls.create, s3.calls.chmod], [[{ flags: 'wx' }], []])
        })

        for (let code of ['ENOENT', 'ENOTDIR', 'ELOOP']) {
            it(`should use the default mode when the link can not be followed (${code})`, async function() {
                let fp = mkFile(newDir(), 'a.bin')
                let s = spyFs(fp, 0o600, {
                    statTar: () => {
                        throw codeErr(code)
                    }
                })
                await call(fp, s.fs)
                assert.deepEqual([s.calls.create, s.calls.chmod], [[{ flags: 'wx' }], []])
                assert.equal(fs.readFileSync(fp, 'utf8'), BODY)
            })
        }

        it(`should reject with the code and create nothing when the state of the replaced file can not be read`, async function() {
            for (let [v, code] of [[codeErr('EACCES'), 'EACCES'], [codeErr('EMFILE'), 'EMFILE'], [null, 'E_NETWORK'], [undefined, 'E_NETWORK']]) {
                let d = newDir()
                let fp = mkFile(d, 'a.bin')
                let s = spyFs(fp, 0o600, {
                    statTar: () => {
                        throw v
                    }
                })
                let err = await call(fp, s.fs).then(() => null, (e) => e)
                assert.ok(err instanceof Error)
                assert.equal(err.code, code)
                assert.deepEqual(s.calls.create, [])
                assert.deepEqual(fs.readdirSync(d), ['a.bin'])
                assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
            }
        })

        it(`should not read the mode on Windows semantics`, async function() {
            let fp = mkFile(newDir(), 'a.bin')
            let s = spyFs(fp, 0o600)
            await call(fp, s.fs, { sep: '\\', dirname: path.dirname })
            assert.deepEqual([s.calls.create, s.calls.chmod, s.calls.statTar], [[{ flags: 'wx' }], [], 0])
        })

        it(`should still download when the mode can not be set`, async function() {
            let fp = mkFile(newDir(), 'a.bin')
            let s = spyFs(fp, 0o640, {
                fchmod: () => {
                    throw codeErr('EPERM')
                }
            })
            assert.equal(await call(fp, s.fs), fp)
            assert.equal(s.calls.chmod.length, 1)
            assert.equal(fs.readFileSync(fp, 'utf8'), BODY)
            let fp2 = mkFile(newDir(), 'a.bin')
            let s2 = spyFs(fp2, 0o640)
            delete s2.fs.fchmodSync
            assert.equal(await call(fp2, s2.fs), fp2)
            assert.equal(fs.readFileSync(fp2, 'utf8'), BODY)
        })

    })

    describe(`fsDownloadFileVerify: 分支(平台替身與注入之fs)`, function() {

        let call = (fp, f) => fsDownloadFileVerify(URL_IN, fp, EXP, { fs: f, maxAttempts: 1 })

        for (let [modeTar, mode] of [[0o600, 0o600], [0o4755, 0o755], [0o444, 0o444]]) {
            it(`should create the temporary file with mode ${oct(mode)} when the replaced file has ${oct(modeTar)}`, async function() {
                let fp = mkFile(newDir(), 'a.bin')
                let s = spyFs(fp, modeTar)
                let r = await asPosix(() => call(fp, s.fs))
                assert.equal(r.fp, fp)
                assert.deepEqual(s.calls.create.filter((v) => Array.isArray(v)), [['wx', mode]])
                assert.deepEqual(s.calls.chmod, [['number', mode]])
                assert.equal(fs.readFileSync(fp, 'utf8'), BODY)
            })
        }

        for (let mode of [0o000, 0o200, 0o040, 0o001]) {
            it(`should keep the owner read bit until the content has been read back when the replaced file has ${oct(mode)}`, async function() {
                let fp = mkFile(newDir(), 'a.bin')
                let evs = []
                let s = spyFs(fp, mode)
                let { createReadStream, renameSync, fchmodSync, openSync } = { ...s.fs }
                s.fs.constants = { O_RDONLY: 0, O_WRONLY: 1, O_NOFOLLOW: 0 }
                s.fs.fstatSync = (fd, o) => {
                    let t = fs.fstatSync(fd, o)
                    t.mode = BigInt(mode | 0o400)
                    return t
                }
                s.fs.openSync = (p, ...a) => {
                    evs.push(['open', a[0]])
                    return openSync(p, ...a)
                }
                s.fs.createReadStream = (...a) => {
                    evs.push(['read'])
                    return createReadStream(...a)
                }
                s.fs.fchmodSync = (fd, m) => {
                    evs.push(['chmod', oct(m)])
                    return fchmodSync(fd, m)
                }
                s.fs.renameSync = (...a) => {
                    evs.push(['rename'])
                    return renameSync(...a)
                }
                await asPosix(() => call(fp, s.fs))
                let m4 = oct(mode | 0o400)
                assert.deepEqual(evs, [['open', 'wx'], ['chmod', m4], ['read'], ['open', 0], ['chmod', oct(mode)], ['rename']])
                assert.deepEqual(s.calls.create.filter((v) => Array.isArray(v)), [['wx', mode | 0o400]])
            })
        }

        it(`should not give a mode on Windows, for a new file, and when the state has no mode`, async function() {
            let d = newDir()
            let fp = mkFile(d, 'a.bin')
            let s1 = spyFs(fp, 0o600)
            let p0 = Object.getOwnPropertyDescriptor(process, 'platform')
            Object.defineProperty(process, 'platform', { ...p0, value: 'win32' })
            try {
                if (isWin) { //其他平台之路徑不能以Windows語意執行
                    await call(fp, s1.fs)
                    assert.deepEqual([s1.calls.create.filter((v) => Array.isArray(v)), s1.calls.chmod, s1.calls.statTar], [[['wx']], [], 0])
                }
            }
            finally {
                Object.defineProperty(process, 'platform', p0)
            }
            let s2 = spyFs(`${d}/n.bin`, 0o600)
            await asPosix(() => call(`${d}/n.bin`, s2.fs))
            assert.deepEqual([s2.calls.create.filter((v) => Array.isArray(v)), s2.calls.chmod, s2.calls.statTar], [[['wx']], [], 1])
            let fp3 = mkFile(d, 'b.bin')
            let s3 = spyFs(fp3, null)
            await asPosix(() => call(fp3, s3.fs))
            assert.deepEqual([s3.calls.create.filter((v) => Array.isArray(v)), s3.calls.chmod, s3.calls.statTar], [[['wx']], [], 1])
        })

        it(`should call fstatSync and fchmodSync on the given fs object`, async function() {
            let fp = mkFile(newDir(), 'a.bin')
            let s = spyFs(fp, 0o600)
            let seen = []
            for (let k of ['fstatSync', 'fchmodSync']) {
                let fun = s.fs[k]
                s.fs[k] = function(...a) {
                    seen.push([k, this === s.fs])
                    return fun(...a)
                }
            }
            await asPosix(() => call(fp, s.fs))
            assert.deepEqual(seen, [['fchmodSync', true], ['fstatSync', true]])
        })

        it(`should not share one download between two calls when fstatSync or fchmodSync of the same fs object was replaced in between`, async function() {
            for (let [k, n] of [[null, 1], ['fstatSync', 2], ['fchmodSync', 2]]) {
                let fp = `${newDir()}/a.bin`
                let f = { ...fs }
                let nFetch = 0
                globalThis.fetch = async () => {
                    nFetch++
                    return new Response(BODY)
                }
                let pm1 = call(fp, f)
                if (k !== null) {
                    f[k] = (...a) => fs[k](...a)
                }
                let pm2 = call(fp, f)
                await Promise.allSettled([pm1, pm2])
                assert.deepEqual([k, nFetch], [k, n])
            }
        })

        it(`should reject E_FS and create nothing when the state of the replaced file can not be read`, async function() {
            let d = newDir()
            let fp = mkFile(d, 'a.bin')
            let s = spyFs(fp, 0o600, {
                statTar: () => {
                    throw codeErr('EACCES')
                }
            })
            let err = await asPosix(() => call(fp, s.fs)).then(() => null, (e) => e)
            assert.deepEqual([err.code, err.step, err.cause.code, err.cause.cause.code], ['E_FS', 'download', 'E_FS', 'EACCES']) //cause為該次嘗試之錯誤, 其cause為檔案操作之錯誤
            assert.deepEqual(fs.readdirSync(d), ['a.bin'])
            assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
        })

        it(`should still download when fchmodSync and fstatSync are missing or unreadable, or when setting fails`, async function() {
            let KINDS = [
                (f) => {
                    delete f.fchmodSync
                    delete f.fstatSync
                    delete f.constants
                },
                (f) => {
                    for (let k of ['fchmodSync', 'fstatSync', 'constants']) {
                        Object.defineProperty(f, k, {
                            get: () => {
                                throw new Error('unreadable')
                            }
                        })
                    }
                },
                (f) => {
                    f.fchmodSync = () => {
                        throw codeErr('EPERM')
                    }
                    f.fstatSync = f.fchmodSync
                },
            ]
            for (let edit of KINDS) {
                for (let mode of [0o640, 0o000]) {
                    let fp = mkFile(newDir(), 'a.bin')
                    let s = spyFs(fp, mode)
                    edit(s.fs)
                    let r = await asPosix(() => call(fp, s.fs))
                    assert.equal(r.downloaded, true)
                    assert.equal(r.leftovers.length, 0)
                }
            }
        })

    })

    it(`modeToKeep: should follow the platform when no path is given, and path.sep when it is given`, async function() {
        let fp = mkFile(newDir(), 'a.bin')
        let get = (path) => modeToKeep(fp, { fs: spyFs(fp, 0o4640).fs, path, followLink: true })
        let setWin = (fun) => {
            let d = Object.getOwnPropertyDescriptor(process, 'platform')
            Object.defineProperty(process, 'platform', { ...d, value: 'win32' })
            try {
                return fun()
            }
            finally {
                Object.defineProperty(process, 'platform', d)
            }
        }
        assert.equal(await asPosix(() => get(undefined)), 0o640)
        assert.equal(await asPosix(() => get({ sep: 5 })), 0o640)
        assert.equal(await asPosix(() => get({ sep: '\\' })), null)
        assert.equal(setWin(() => get(undefined)), null)
        assert.equal(setWin(() => get({ sep: '/' })), 0o640)
    })

    describe(`opt.totalMs`, function() {

        let noTmp = (d) => assert.deepEqual(fs.readdirSync(d).filter((v) => v.endsWith('.tmp')), [])
        let CALLS = [
            ['fsDownloadFile', (fp, opt) => fsDownloadFile(URL_IN, fp, opt)],
            ['fsDownloadFileCore', (fp, opt) => fsDownloadFileCore(URL_IN, fp, { fs, Readable, pipeline, path, ...opt })],
        ]

        for (let [fn, call] of CALLS) {

            it(`${fn}: should reject E_TIMEOUT_TOTAL when the response never comes, even if fetch ignores the signal`, async function() {
                let d = newDir()
                let fp = mkFile(d, 'a.bin')
                let signal = null
                globalThis.fetch = (u, o) => {
                    signal = o.signal
                    return new Promise(() => {})
                }
                let err = await call(fp, { totalMs: 30 }).then(() => null, (e) => e)
                assert.ok(err instanceof Error)
                assert.deepEqual([err.code, err.message], ['E_TIMEOUT_TOTAL', MSG_TOTAL])
                assert.equal(signal.aborted, true)
                assert.equal(signal.reason.code, 'E_TIMEOUT_TOTAL')
                assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
                noTmp(d)
            })

            it(`${fn}: should reject E_TIMEOUT_TOTAL, cancel the body and remove the temporary file when the body stalls`, async function() {
                let d = newDir()
                let fp = mkFile(d, 'a.bin')
                let bCancel = false
                globalThis.fetch = async () => new Response(new ReadableStream({
                    start: (c) => c.enqueue(new TextEncoder().encode('part')),
                    cancel: () => {
                        bCancel = true
                    },
                }))
                let err = await call(fp, { totalMs: 100 }).then(() => null, (e) => e)
                assert.deepEqual([err.code, err.message], ['E_TIMEOUT_TOTAL', MSG_TOTAL])
                assert.equal(bCancel, true)
                assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
                noTmp(d)
            })

            it(`${fn}: should cancel the body of a response that comes after the time is used up`, async function() {
                let fp = `${newDir()}/a.bin`
                let give = null
                globalThis.fetch = () => new Promise((resolve) => {
                    give = resolve
                })
                let err = await call(fp, { totalMs: 20 }).then(() => null, (e) => e)
                assert.equal(err.code, 'E_TIMEOUT_TOTAL')
                let pmCancel = new Promise((resolve) => give({ ok: true, status: 200, headers: new Headers(), body: { cancel: resolve } }))
                await pmCancel
                assert.equal(fs.existsSync(fp), false)
            })

            it(`${fn}: should leave no unhandled rejection when a late fetch rejects after the time is used up`, async function() {
                let refuse = null
                globalThis.fetch = () => new Promise((resolve, reject) => {
                    refuse = reject
                })
                let err = await call(`${newDir()}/a.bin`, { totalMs: 20 }).then(() => null, (e) => e)
                assert.equal(err.code, 'E_TIMEOUT_TOTAL')
                refuse(new Error('late'))
                await new Promise((resolve) => setTimeout(resolve, 20))
                assert.equal(unhandled.length, 0)
            })

            it(`${fn}: should resolve, and leave no timer, when the download finishes or fails in time`, async function() {
                let count = () => process.getActiveResourcesInfo().filter((v) => v === 'Timeout').length
                let fp = mkFile(newDir(), 'a.bin')
                await null //mocha於本函數交出Promise後才啟動其逾時計時器, 須計入基準
                let n0 = count()
                assert.equal(await call(fp, { totalMs: 2147483647 }), fp)
                assert.equal(fs.readFileSync(fp, 'utf8'), BODY)
                assert.equal(count(), n0)
                globalThis.fetch = async () => new Response('x', { status: 500 })
                let e1 = await call(fp, { totalMs: 100000 }).then(() => null, (e) => e)
                assert.equal(e1.code, 'E_HTTP')
                assert.equal(count(), n0)
                globalThis.fetch = async () => {
                    throw new TypeError('fetch failed')
                }
                let e2 = await call(fp, { totalMs: 100000 }).then(() => null, (e) => e)
                assert.deepEqual([e2.code, e2.message], ['E_NETWORK', 'failed to download: TypeError: fetch failed'])
                assert.equal(count(), n0)
            })

            it(`${fn}: should take a number or a numeric string, and treat other values as not given`, async function() {
                let given = null
                globalThis.fetch = async (...a) => {
                    given = a
                    return new Response(BODY)
                }
                let d = newDir()
                for (let v of [5000, '5000', ' 5000 ', 5000.5, 2147483647]) {
                    await call(`${d}/a.bin`, { totalMs: v })
                    assert.equal(given.length, 2, String(v))
                    assert.ok(given[1].signal instanceof AbortSignal)
                }
                let BAD = [undefined, null, 0, -1, NaN, Infinity, 2147483648, '', ' ', 'abc', '0x10', true, [], [5], {}, new Number(5), () => 5] // eslint-disable-line no-new-wrappers
                for (let v of BAD) {
                    await call(`${d}/a.bin`, { totalMs: v })
                    assert.deepEqual(given, [URL_IN])
                }
            })
        }

        it(`fsDownloadFile: should treat an unreadable, inherited or non-object opt as not given, and ignore opt.fs, opt.Readable, opt.pipeline and opt.path`, async function() {
            let given = null
            globalThis.fetch = async (...a) => {
                given = a
                return new Response(BODY)
            }
            let d = newDir()
            let revoked = Proxy.revocable({}, {})
            revoked.revoke()
            let OPTS = [
                undefined, null, 5, 'x', [5], () => 5, revoked.proxy, Object.create({ totalMs: 5000 }),
                {
                    get totalMs() {
                        throw new Error('unreadable')
                    }
                },
            ]
            for (let opt of OPTS) {
                assert.equal(await fsDownloadFile(URL_IN, `${d}/a.bin`, opt), `${d}/a.bin`)
                assert.deepEqual(given, [URL_IN])
            }
            assert.equal(await fsDownloadFile(URL_IN, `${d}/b.bin`, { fs: {}, Readable: {}, pipeline: 5, path: {} }), `${d}/b.bin`)
            assert.equal(fs.readFileSync(`${d}/b.bin`, 'utf8'), BODY)
        })

        it(`fsDownloadFile: should check urlIn and fpOut before reading opt`, async function() {
            let n = 0
            let opt = {
                get totalMs() {
                    n++
                    return 5
                }
            }
            assert.equal(await fsDownloadFile('', 'a.bin', opt).catch((e) => e), 'invalid urlIn: must be a non-empty string')
            assert.equal(await fsDownloadFile(URL_IN, '', opt).catch((e) => e), 'invalid fpOut: must be a non-empty string')
            assert.equal(n, 0)
        })

        it(`fsDownloadFileCore: should stop the timer when the transfer ends or fails, so that the time used up later does not replace the error`, async function() {
            let setOld = globalThis.setTimeout
            let clearOld = globalThis.clearTimeout
            let timer = null
            let signal = null
            //fire, 整體時限之計時器仍在者當成此刻到時
            let fire = () => {
                if (timer.on) {
                    timer.fun()
                }
            }
            globalThis.setTimeout = (fun, ms, ...a) => {
                if (ms !== 777777) {
                    return setOld(fun, ms, ...a)
                }
                timer = { fun, on: true }
                return timer
            }
            globalThis.clearTimeout = (t) => {
                if (t !== null && t === timer) {
                    timer.on = false
                    return
                }
                clearOld(t)
            }
            globalThis.fetch = async (u, o) => {
                signal = o.signal
                return new Response(BODY)
            }
            //[code, 注入]: 改名失敗(傳輸已完成); 傳輸失敗(其後關閉暫存檔)
            let KINDS = [
                ['EACCES', {
                    fs: {
                        ...fs,
                        renameSync: () => {
                            fire()
                            throw codeErr('EACCES')
                        },
                    },
                    pipeline,
                }],
                ['ENOSPC', {
                    fs: {
                        ...fs,
                        createWriteStream: (...a) => {
                            let ws = fs.createWriteStream(...a)
                            let destroy = ws.destroy.bind(ws)
                            ws.destroy = (...b) => {
                                fire()
                                return destroy(...b)
                            }
                            return ws
                        },
                    },
                    pipeline: async () => {
                        throw codeErr('ENOSPC')
                    },
                }],
            ]
            try {
                for (let [code, inj] of KINDS) {
                    let d = newDir()
                    let fp = mkFile(d, 'a.bin')
                    let err = await fsDownloadFileCore(URL_IN, fp, { Readable, path, ...inj, totalMs: 777777 }).then(() => null, (e) => e)
                    assert.equal(err.code, code)
                    assert.equal(signal.aborted, false)
                    assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
                    noTmp(d)
                }
            }
            finally {
                globalThis.setTimeout = setOld
                globalThis.clearTimeout = clearOld
            }
        })

        it(`should warn once with a fixed text when opt.debug is true and opt.totalMs is invalid`, async function() {
            let logs = []
            let opt = { totalMs: -1, debug: true, funLog: (...a) => logs.push(a) }
            let d = newDir()
            await fsDownloadFile(URL_IN, `${d}/a.bin`, { ...opt, debug: 1 })
            assert.equal(logs.length, 0)
            await fsDownloadFile(URL_IN, `${d}/a.bin`, opt)
            await fsDownloadFile(URL_IN, `${d}/a.bin`, opt)
            assert.deepEqual(logs, [[
                `[wsemi fsDownloadFile] invalid opt.totalMs: must be a valid number (use 'timer', gt 0), using default null`,
                { fn: 'fsDownloadFile', reason: 'invalid', key: 'opt.totalMs' },
            ]])
        })

        it(`fsDownloadFileCore: should reject E_TIMEOUT_TOTAL when the given pipeline ignores the signal`, async function() {
            let d = newDir()
            let sig = null
            let err = await fsDownloadFileCore(URL_IN, `${d}/a.bin`, {
                fs,
                Readable,
                path,
                totalMs: 50,
                pipeline: (rs, ws, o) => {
                    sig = o.signal
                    return new Promise(() => {})
                }
            }).then(() => null, (e) => e)
            assert.equal(err.code, 'E_TIMEOUT_TOTAL')
            assert.equal(sig.aborted, true)
            assert.deepEqual(fs.readdirSync(d), [])
        })

        it(`fsDownloadFileCore: should keep the first error when the time is used up while the temporary file is being closed`, async function() {
            let d = newDir()
            let bFail = false
            let pm = fsDownloadFileCore(URL_IN, `${d}/a.bin`, {
                fs: {
                    ...fs,
                    createWriteStream: (p, o) => {
                        let ws = fs.createWriteStream(p, o)
                        let destroy = ws._destroy.bind(ws)
                        ws._destroy = (e, cb) => {
                            setTimeout(() => destroy(e, cb), 150) //關閉延後至時限之後
                        }
                        return ws
                    },
                },
                Readable,
                path,
                totalMs: 60,
                pipeline: async () => {
                    bFail = true
                    throw codeErr('ENOSPC')
                },
            })
            let err = await pm.then(() => null, (e) => e)
            assert.equal(bFail, true)
            assert.equal(err.code, 'ENOSPC')
            assert.deepEqual(fs.readdirSync(d), [])
        })

    })

})
