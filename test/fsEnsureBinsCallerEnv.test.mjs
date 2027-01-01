import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import { EventEmitter } from 'events'
import fsEnsureBins from '../src/fsEnsureBins.mjs'
import tgzStore from './tools/tgzStore.mjs'


//opt.callerOpt.env(使用者給套件之設定)只採W_BIN_*; 系統資料夾(解壓所用tar.exe之所在)與主機名(跨程序鎖之持有者)一律取自行程環境(R-BIN-ENSURE-01規則24⑬)
//  外層opt.env(套件端之設定)維持現行。不連網、不解壓: fetch與spawn皆為替身(spawn只記錄程式路徑後回ENOENT)


describe(`fsEnsureBins callerOpt.env adopts only W_BIN_*`, function() {

    this.timeout(60000)

    let FD = path.resolve('test/_tmp/fsEnsureBinsCallerEnv')
    let sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
    let exe = Buffer.alloc(3000, 7)
    let tgz = tgzStore([{ name: 'p/', kind: 'dir' }, { name: 'p/tool.exe', data: exe }])
    let MF = { schema: 1, pkg: 'w-g', mode: 'pinned', repo: 'yuda-lyu/w-g', commit: '0123456789abcdef0123456789abcdef01234567', files: [{ name: 'tool.exe', url: 'https://github.com/o/r/releases/download/v1/p.tar.gz', sha256: sha(tgz), size: tgz.length, extract: { type: 'tgz', member: 'p/tool.exe', sha256: sha(exe), size: exe.length } }] }
    let EVIL = path.join(FD, 'callerRoot')
    let isWin = process.platform === 'win32'
    let procRoot = String(process.env.SystemRoot || process.env.windir || 'C:\\Windows').trim()
    let procHost = String(process.env.COMPUTERNAME || process.env.HOSTNAME || '').trim()

    before(function() {
        fs.rmSync(FD, { recursive: true, force: true })
        fs.mkdirSync(FD, { recursive: true })
    })
    after(function() {
        fs.rmSync(FD, { recursive: true, force: true })
    })

    let nCase = 0

    //run, 經公開函數fsEnsureBins取得(spawn、fetch由套件端外層opt注入, fs記錄鎖之持有者紀錄), 回傳{ progs, hosts, err, fetched }
    let run = async (opt) => {
        nCase++
        let root = path.join(FD, `c${nCase}`)
        fs.mkdirSync(root, { recursive: true })
        let progs = []
        let hosts = []
        let fetched = []
        let spawnRec = (prog) => {
            progs.push(prog)
            let e = new EventEmitter()
            e.stderr = new EventEmitter()
            e.kill = () => {}
            process.nextTick(() => {
                e.emit('error', Object.assign(new Error('no'), { code: 'ENOENT' }))
                e.emit('close', null)
            })
            return e
        }
        let fsRec = {
            ...fs,
            writeSync: (fd, buf, ...a) => {
                let m = /"host":"([^"]*)"/.exec(Buffer.from(buf).toString('utf8'))
                if (m) {
                    hosts.push(m[1])
                }
                return fs.writeSync(fd, buf, ...a)
            },
        }
        let err = null
        try {
            await fsEnsureBins(MF, {
                pkgRoot: root,
                fs: fsRec,
                spawn: spawnRec,
                fetch: async (u) => {
                    fetched.push(String(u))
                    return new Response(tgz)
                },
                retryDelayMs: 1,
                maxAttempts: 1,
                ...opt
            })
        }
        catch (e) {
            err = e
        }
        return { progs, hosts, err, fetched }
    }

    let tarOf = (root) => isWin ? [path.join(root, 'System32', 'tar.exe')] : ['bsdtar', 'tar']

    for (let k of ['SystemRoot', 'windir', 'SYSTEMROOT', 'systemroot']) {

        it(`should not take the folder of tar from callerOpt.env.${k}`, async function() {
            let r = await run({ callerOpt: { env: { [k]: EVIL } } })
            assert.strict.deepStrictEqual(r.progs, tarOf(procRoot))
        })

    }

    it(`should use the system folder of the process environment when callerOpt.env is empty or not given`, async function() {
        for (let opt of [{ callerOpt: { env: {} } }, { callerOpt: {} }, {}]) {
            let r = await run(opt)
            assert.strict.deepStrictEqual(r.progs, tarOf(procRoot))
            assert.strict.deepStrictEqual(r.hosts, [procHost])
        }
    })

    it(`should not take the host name of the lock holder from callerOpt.env`, async function() {
        for (let env of [{ COMPUTERNAME: 'callerHost' }, { HOSTNAME: 'callerHost' }]) {
            let r = await run({ callerOpt: { env } })
            assert.strict.deepStrictEqual(r.hosts, [procHost])
        }
    })

    it(`should keep taking the system folder and the host name from the outer opt.env (the package side), also when callerOpt.env is given too`, async function() {
        for (let opt of [{ env: { SystemRoot: EVIL, COMPUTERNAME: 'outerHost' } }, { env: { SystemRoot: EVIL, COMPUTERNAME: 'outerHost' }, callerOpt: { env: { SystemRoot: 'other', COMPUTERNAME: 'callerHost' } } }]) {
            let r = await run(opt)
            assert.strict.deepStrictEqual(r.progs, tarOf(EVIL))
            assert.strict.deepStrictEqual(r.hosts, ['outerHost'])
        }
    })

    it(`should take SystemRoot of the outer opt.env before SYSTEMROOT, and windir when neither is given`, async function() {
        for (let env of [{ windir: EVIL }, { SystemRoot: EVIL, SYSTEMROOT: '' }, { SYSTEMROOT: EVIL, windir: 'other' }]) {
            let r = await run({ env })
            assert.strict.deepStrictEqual(r.progs, tarOf(EVIL), Object.keys(env).join(','))
        }
    })

    it(`should treat an outer opt.env of undefined as not given, so callerOpt.env is the one whose W_BIN_* are used`, async function() {
        let r = await run({ env: undefined, callerOpt: { env: { W_BIN_OFFLINE: '1', SystemRoot: EVIL } } })
        assert.strict.deepStrictEqual([r.err && r.err.code, r.fetched, r.progs], ['E_OFFLINE_MISSING', [], []])
    })

    it(`should still adopt W_BIN_OFFLINE, W_BIN_MIRROR and W_BIN_CACHE of callerOpt.env`, async function() {
        let off = await run({ callerOpt: { env: { W_BIN_OFFLINE: '1' } } })
        assert.strict.deepStrictEqual([off.err && off.err.code, off.fetched], ['E_OFFLINE_MISSING', []])
        let mirror = path.join(FD, 'mirror') //鏡像內之位置: <鏡像>/<套件>/<sha256>/<名稱>
        fs.mkdirSync(path.join(mirror, 'w-g', sha(exe)), { recursive: true })
        fs.writeFileSync(path.join(mirror, 'w-g', sha(exe), 'tool.exe'), exe)
        let mir = await run({ callerOpt: { env: { W_BIN_MIRROR: mirror } } })
        assert.strict.deepStrictEqual([mir.err, mir.fetched, mir.progs], [null, [], []])
        let cache = path.join(FD, 'cache')
        await run({ callerOpt: { env: { W_BIN_CACHE: cache } } })
        assert.strict.deepStrictEqual(fs.existsSync(cache), true)
    })

    it(`should still reject an invalid callerOpt.env as E_ARG`, async function() {
        for (let env of [null, 5, 'W_BIN_OFFLINE=1', false]) {
            let r = await run({ callerOpt: { env } })
            assert.strict.deepStrictEqual([r.err && r.err.code, r.err && r.err.message.includes('invalid opt.env: must be an object'), r.fetched], ['E_ARG', true, []])
        }
    })

})
