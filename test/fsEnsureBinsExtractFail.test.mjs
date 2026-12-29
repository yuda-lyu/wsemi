import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import EventEmitter from 'events'
import assert from 'assert/strict'
import { spawn } from 'child_process'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import fsEnsureBinsCore from '../src/fsEnsureBinsCore.mjs'
import tgzStore from './tools/tgzStore.mjs'


//規則帳本R-BIN-ENSURE-01規則26: 解壓子行程無法啟動時一律由本函數reject(E_EXTRACT), 各管線之error不成為未捕捉例外; 工作目錄過長者訊息寫明原因, 路徑放cwd欄位
//全部不連網: 來源以注入之fetch自記憶體回應
describe('fsEnsureBinsExtractFail', function() {
    this.timeout(60000)

    let fdt = path.resolve('./test/_tmp/fsEnsureBinsExtractFail')
    let sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
    let exe = Buffer.from(Array.from({ length: 30000 }, (v, i) => (i * 3) % 256))
    let tgz = tgzStore([{ name: 'p/tool.exe', data: exe }])
    let mf = {
        schema: 1,
        pkg: 'w-l',
        mode: 'pinned',
        repo: 'yuda-lyu/w-l',
        commit: '0123456789abcdef0123456789abcdef01234567',
        files: [{ name: 'tool.exe', url: 'https://github.com/o/r/releases/download/v1/p.tar.gz', sha256: sha(tgz), size: tgz.length, extract: { type: 'tgz', member: 'p/tool.exe', sha256: sha(exe), size: exe.length } }],
    }
    let ens = async (opt) => await fsEnsureBinsCore(mf, {
        fs,
        path,
        crypto,
        Readable,
        pipeline,
        spawn,
        env: { SystemRoot: process.env.SystemRoot },
        pkgRoot: fdt,
        fetch: async () => new Response(new Uint8Array(tgz), { status: 200, headers: { 'content-length': String(tgz.length) } }),
        maxAttempts: 1,
        ...opt,
    })
    let catchErr = async (pm) => await pm.then(() => null, (e) => e)
    let rm = () => fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })

    //未捕捉例外: mocha亦監聽uncaughtException而把該案判為失敗, 此處另收集以便斷言
    let uncaught = []
    let onUncaught = (err) => {
        uncaught.push(err.code)
    }

    //dirLen, 使解壓工作夾之路徑恰為n字元之快取資料夾: 先以短快取夾量得工作夾相對於快取夾之長度(含PID與亂數, 同一行程內長度固定)
    let relLen = null
    let dirLen = async (n) => {
        if (relLen === null) {
            let seen = null
            let cacheDir = path.join(fdt, 'measure')
            await ens({
                cacheDir,
                spawn: (prog, args, o) => {
                    seen = o.cwd
                    return spawn(prog, args, o)
                },
            })
            relLen = seen.length - cacheDir.length
        }
        let d = fdt
        let len = n - relLen
        while (len - d.length > 101) {
            d = path.join(d, 'd'.repeat(99))
        }
        return path.join(d, 'e'.repeat(len - d.length - 1))
    }

    beforeEach(function() {
        rm()
        fs.mkdirSync(fdt, { recursive: true })
        uncaught = []
        process.on('uncaughtException', onUncaught)
    })

    afterEach(function() {
        process.removeListener('uncaughtException', onUncaught)
        rm()
    })

    it('Windows: 解壓工作夾之路徑恰在上限內而解壓程式自行失敗者, 不說成路徑過長', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let e = await catchErr(ens({ cacheDir: await dirLen(256), spawn: (prog, args, o) => spawn(process.execPath, ['-e', 'process.exit(3)'], o) }))
        assert.deepEqual([e.code, e.step, e.message.includes('too long')], ['E_EXTRACT', 'extract', false])
        assert.match(e.message, /can not extract the member/)
    })

    it('Windows: 解壓工作夾之路徑256字元可解壓, 257字元起以E_EXTRACT拒絕並寫明路徑過長, 路徑只在cwd欄位', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let cwds = []
        let sp = (prog, args, o) => {
            cwds.push(o.cwd.length)
            return spawn(prog, args, o)
        }
        let r = await ens({ cacheDir: await dirLen(256), spawn: sp })
        assert.deepEqual([sha(fs.readFileSync(r['tool.exe'])), cwds], [sha(exe), [256]])
        for (let n of [257, 258, 259, 260, 300]) { //257與258: 可啟動而進不去其下之解壓夾; 259起: 無法啟動; 260起: 管線另發error
            cwds = []
            let cacheDir = await dirLen(n)
            cwds = []
            let e = await catchErr(ens({ cacheDir, spawn: sp }))
            assert.deepEqual([e.code, e.step, e.pkg, e.bin, cwds], ['E_EXTRACT', 'extract', 'w-l', 'tool.exe', [n]])
            assert.equal(e.message, 'fsEnsureBins[w-l] file[tool.exe]: can not extract the member: the path of the work folder is too long for the extraction program on Windows (see the cwd field of this error); use a shorter cache folder (opt.cacheDir or W_BIN_CACHE)')
            assert.deepEqual([e.cwd.length, e.cwd.startsWith(cacheDir), e.cause && e.cause.message, e.rejectText.includes(fdt)], [n, true, n > 258 ? 'operation failed (code ENOENT)' : undefined, false])
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
        assert.deepEqual(uncaught, [])
    })

    it('解壓程式不存在而工作夾路徑不長者, 訊息仍為解壓程式不存在, 不帶cwd', async function() {
        let e = await catchErr(ens({ cacheDir: path.join(fdt, 'c'), spawn: (prog, args, o) => spawn(path.join(fdt, 'no-such-tar.exe'), args, o) }))
        assert.deepEqual([e.code, e.message.includes('the extraction program is not available'), 'cwd' in e], ['E_EXTRACT', true, false])
    })

    //fakeCp, 替身子行程: 依給定之管線於行程error之前或之後發出error
    let fakeCp = (act, ks) => () => {
        let cp = new EventEmitter()
        for (let k of ks) {
            cp[k] = new EventEmitter()
        }
        cp.kill = () => {}
        process.nextTick(act, cp)
        return cp
    }
    let boom = (code) => Object.assign(new Error(`read ${code}`), { code, errno: -1, syscall: 'read' })
    for (let k of ['stdin', 'stdout', 'stderr']) {
        for (let bFirst of [true, false]) {
            it(`${k}於行程error${bFirst ? '之前' : '之後'}發出error: 以E_EXTRACT拒絕, 無未捕捉例外`, async function() {
                let e = await catchErr(ens({
                    cacheDir: path.join(fdt, 'c'),
                    spawn: fakeCp((cp) => {
                        let acts = [() => cp[k].emit('error', boom('ENOTCONN')), () => cp.emit('error', boom('EACCES'))]
                        for (let f of bFirst ? acts : acts.reverse()) {
                            f()
                        }
                    }, ['stdin', 'stdout', 'stderr']),
                }))
                assert.deepEqual([e.code, e.cause.message, uncaught], ['E_EXTRACT', 'operation failed (code EACCES)', []])
            })
        }
    }

    it('spawn同步拋錯, 與未建立任何管線(EMFILE)者, 皆以E_EXTRACT拒絕', async function() {
        let e1 = await catchErr(ens({
            cacheDir: path.join(fdt, 'c'),
            spawn: () => {
                throw boom('EPERM')
            },
        }))
        let e2 = await catchErr(ens({ cacheDir: path.join(fdt, 'c'), spawn: fakeCp((cp) => cp.emit('error', boom('EMFILE')), []) }))
        assert.deepEqual([e1.code, e1.cause.message, e2.code, e2.cause.message], ['E_EXTRACT', 'operation failed (code EPERM)', 'E_EXTRACT', 'operation failed (code EMFILE)'])
    })

})
