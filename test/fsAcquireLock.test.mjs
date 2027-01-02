import fs from 'fs'
import path from 'path'
import util from 'util'
import v8 from 'v8'
import vm from 'vm'
import assert from 'assert/strict'
import { execFileSync } from 'child_process'
import fsAcquireLock from '../src/fsAcquireLock.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import getOptReader from '../src/_getOptReaderBase.mjs'
import getWinSysExe from '../src/getWinSysExe.mjs'
import { startPeer, race } from './tools/fsLockKit.mjs'


//規格: src/fsAcquireLock.mjs之JSDoc; 規則帳本R-FS-LOCK-01(sgud/rule/rulebook_lock.md)
//  「另一方」皆為真實之獨立行程(tools/fsLockChild.mjs), 以其exit事件判定已結束; 改壞之版本(拿掉取得時之寫入)由本檔之競爭案對照證明測得出
//  macOS未實測(沒有機器), 其專用分支以替身驗
describe(`fsAcquireLock`, function() {
    this.timeout(60000)

    let test = () => {

        let ms = []

        let fdt = './_test_fsAcquireLock'
        let fd = `${fdt}/.lock-job`

        //brief, 去除每次不同之值
        let brief = (r) => ({ state: r.success || r.error.code, took: r.took === undefined ? null : r.took.length })

        let r0 = fsAcquireLock(fd, { peek: true }) //只查看, 不建立任何檔案
        // console.log('peek before', r0)
        ms.push({ 'peek before': r0 })

        let r1 = fsAcquireLock(fd)
        // console.log('first', brief(r1))
        ms.push({ 'first': brief(r1) })

        let r2 = fsAcquireLock(fd) //已被持有, 同一行程內亦互斥
        // console.log('second', brief(r2))
        ms.push({ 'second': brief(r2) })

        let r3 = r1.release()
        // console.log('release', r3)
        ms.push({ 'release': r3 })

        let r4 = fsAcquireLock(fd)
        // console.log('after release', brief(r4))
        ms.push({ 'after release': brief(r4) })

        r4.release()
        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // peek before { success: 'free' }
    // first { state: 'locked', took: 0 }
    // second { state: 'E_LOCKED', took: null }
    // release { success: 'released' }
    // after release { state: 'locked', took: 0 }
    let ms = [
        { 'peek before': { success: 'free' } },
        { 'first': { state: 'locked', took: 0 } },
        { 'second': { state: 'E_LOCKED', took: null } },
        { 'release': { success: 'released' } },
        { 'after release': { state: 'locked', took: 0 } },
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, function() {
        assert.deepEqual(test(), ms)
    })

    let isWin = process.platform === 'win32'
    let itWin = isWin ? it : it.skip
    let itLinux = process.platform === 'linux' ? it : it.skip

    let root = path.resolve('./test/_tmp/fsAcquireLock')
    let fd = ''
    let n = 0
    let F = (name) => path.join(fd, name)
    let lsOf = (p) => fs.readdirSync(p).sort()

    //locks、peers, 各案取得之鎖與所起之行程, 一律於afterEach收尾(斷言失敗時亦然)
    let locks = []
    let peers = []
    let get = (...args) => {
        let r = fsAcquireLock(...args)
        if (r.success === 'locked') {
            locks.push(r)
        }
        return r
    }
    let peer = async (opt) => {
        let p = await startPeer(opt)
        peers.push(p)
        return p
    }
    let codeOf = (r) => (r.error instanceof Error ? r.error.code : r.error)

    //withSqlite, 呼叫期間以替身取代node:sqlite(同步, 結束即還原)
    let withSqlite = (mod, f) => {
        let org = process.getBuiltinModule
        process.getBuiltinModule = (name) => {
            if (name !== 'node:sqlite') {
                return org.call(process, name)
            }
            if (mod instanceof Error) {
                throw mod
            }
            return mod
        }
        try {
            return f()
        }
        finally {
            process.getBuiltinModule = org
        }
    }

    //withFs, 呼叫期間以替身取代fs之方法(同步, 結束即還原)
    let withFs = (over, f) => {
        let org = {}
        for (let k of Object.keys(over)) {
            org[k] = fs[k]
            fs[k] = over[k](org[k])
        }
        try {
            return f()
        }
        finally {
            Object.assign(fs, org)
        }
    }

    //withClock, 呼叫期間改用模擬之時鐘: 只在f自行前進clock.now與同步等待時才前進, 亂數恆為random; 回傳各次等待之毫秒數(同步, 結束即還原)
    let withClock = (random, f) => {
        let clock = { now: 0 }
        let sleeps = []
        let org = [Atomics.wait, Math.random]
        performance.now = () => clock.now
        Atomics.wait = (a, i, v, ms) => {
            sleeps.push(ms)
            clock.now += ms
            return 'timed-out'
        }
        Math.random = () => {
            if (sleeps.length >= 5000) {
                throw new Error('too many waits') //重試不結束者於計算下次等待時拋錯, 免得測試懸置
            }
            return random
        }
        try {
            f(clock)
        }
        finally {
            delete performance.now
            Atomics.wait = org[0]
            Math.random = org[1]
        }
        return sleeps
    }

    //best, 執行f至多5次取最短者之毫秒數(整機忙碌時單次量測會偏長)
    let best = (f, enough) => {
        let m = Infinity
        for (let i = 0; i < 5 && m > enough; i++) {
            let t = performance.now()
            f()
            m = Math.min(m, performance.now() - t)
        }
        return m
    }

    before(function() {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(root, { recursive: true })
    })
    beforeEach(function() {
        fd = path.join(root, `k${++n}`)
    })
    afterEach(async function() {
        for (let r of locks.splice(0)) {
            r.release()
        }
        for (let p of peers.splice(0)) {
            await p.kill()
        }
    })
    after(function() {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    describe(`exclusion`, function() {

        it(`while another process holds the lock: a process, a thread and a second call of the holder itself all get E_LOCKED with the holder`, async function() {
            let a = await peer()
            let ra = await a.ask('acquire', { fd })
            assert.equal(ra.success, 'locked')

            //other process
            let r = get(fd)
            assert.deepEqual([codeOf(r), r.error.message, Object.keys(r)], ['E_LOCKED', 'locked by another holder', ['error', 'holder']])
            assert.deepEqual(r.holder, { token: ra.token, pid: a.pid, at: r.holder.at })
            assert.ok(Math.abs(Date.now() - r.holder.at) < 60000)

            //thread of a third process, and the holder itself
            let b = await peer()
            assert.equal((await b.ask('thread', { fd })).error.code, 'E_LOCKED')
            assert.equal((await a.ask('acquire', { fd })).error.code, 'E_LOCKED')
            assert.equal(await a.ask('isHeld'), true)
            assert.deepEqual(fsAcquireLock(fd, { peek: true }), { success: 'held', holder: r.holder })

            //released: free for the others
            assert.deepEqual(await a.ask('release'), { success: 'released' })
            assert.deepEqual(fsAcquireLock(fd, { peek: true }), { success: 'free' })
            assert.deepEqual(get(fd).took, [])
        })

        it(`a holder that is killed: another process gets the lock within 200 ms and is told about it`, async function() {
            let a = await peer()
            let { token } = await a.ask('acquire', { fd })
            await a.kill()
            let t = performance.now()
            let r = get(fd, { waitMs: 5000 })
            let ms = performance.now() - t
            assert.equal(r.success, 'locked')
            assert.deepEqual(r.took.map((v) => [v.token, v.pid]), [[token, a.pid]])
            assert.ok(ms < 200, `${ms}`)
        })

        it(`a holder that ends without release() is also a previous holder in took`, async function() {
            let a = await peer()
            await a.ask('acquire', { fd })
            a.cp.send({ id: -1, op: 'exit' })
            await a.exited
            assert.deepEqual(get(fd).took.map((v) => v.pid), [a.pid])
        })

        it(`a holder that is killed while a process it started is still running does not keep the lock`, async function() {
            let a = await peer()
            await a.ask('acquire', { fd })
            let pid = await a.ask('grandchild')
            try {
                await a.kill()
                assert.equal(process.kill(pid, 0), true) //前提: 子行程仍在執行
                assert.equal(get(fd).success, 'locked')
            }
            finally {
                process.kill(pid, 'SIGKILL')
            }
        })

        it(`a thread that is terminated does not keep the lock`, async function() {
            let a = await peer()
            let r = await a.ask('thread', { fd })
            assert.equal(r.success, 'locked')
            assert.equal(codeOf(get(fd)), 'E_LOCKED')
            await a.ask('terminate')
            assert.deepEqual(get(fd).took.map((v) => [v.token, v.pid]), [[r.token, a.pid]]) //行程本身仍在執行
        })

        it(`the result of a successful call is dropped and garbage is collected: the lock is still held`, async function() {
            let a = await peer({ execArgv: ['--expose-gc'] })
            await a.ask('acquire', { fd })
            assert.equal(await a.ask('drop'), 'function')
            assert.equal(codeOf(get(fd)), 'E_LOCKED')
        })

        it(`a holder that computes for 10 seconds keeps the lock all the time`, async function() {
            let a = await peer()
            await a.ask('acquire', { fd })
            await a.ask('spin', { ms: 10000 })
            let t = performance.now()
            let rs = []
            while (performance.now() - t < 9500) {
                rs.push(codeOf(await fsAcquireLock(fd, { useSync: false })))
            }
            assert.ok(rs.length > 20, `${rs.length}`)
            assert.deepEqual([...new Set(rs)], ['E_LOCKED'])
            assert.equal(await a.ask('isHeld'), true) //計算結束後才回覆
        })

        itLinux(`a holder that is stopped (SIGSTOP) keeps the lock`, async function() {
            let a = await peer()
            await a.ask('acquire', { fd })
            process.kill(a.pid, 'SIGSTOP')
            let r = get(fd, { waitMs: 1000 })
            process.kill(a.pid, 'SIGCONT')
            assert.equal(codeOf(r), 'E_LOCKED')
            assert.equal(await a.ask('isHeld'), true)
        })

        it(`several processes compete and are killed at random: never two holders, never stuck`, async function() {
            let r = await race(fd, { total: 400, peers: 4 })
            assert.deepEqual([r.acquired >= 400, r.overlaps, r.stalled, r.codes], [true, 0, false, {}], JSON.stringify(r))
            assert.ok(r.kills > 5, JSON.stringify(r)) //前提: 確有強制結束
        })

        it(`the same competition with a lock file that is not writable: nobody gets the lock (the same version without the write at acquisition has two holders)`, async function() {

            //broken, 拿掉取得時之寫入: 唯讀之鎖檔上獨占交易只取得讀取鎖, 各方同時「取得」. 證明上一案之偵測方式測得出重疊持有
            let fdSrc = path.join(fd, 'src')
            fs.cpSync(path.resolve('./src'), fdSrc, { recursive: true })
            let fp = path.join(fdSrc, 'fsAcquireLock.mjs')
            let c = fs.readFileSync(fp, 'utf8')
            let broken = c.replace('BEGIN EXCLUSIVE; PRAGMA user_version=1', 'BEGIN EXCLUSIVE')
            assert.ok(broken !== c, 'the source is not changed')
            fs.writeFileSync(fp, broken)
            let rb = await race(path.join(fd, 'b'), { total: 300, peers: 4, fdSrc, readonly: true })
            assert.ok(rb.overlaps > 0, JSON.stringify(rb))

            let r = await race(path.join(fd, 'a'), { total: 1, peers: 4, readonly: true, stallMs: 1500 })
            assert.deepEqual([r.acquired, r.stalled, Object.keys(r.codes)], [0, true, ['E_LOCK_READONLY']], JSON.stringify(r))
            for (let k of ['a', 'b']) {
                fs.chmodSync(path.join(fd, k, 'lk', 'lock'), 0o666)
            }
        })

    })

    describe(`waiting`, function() {

        it(`two processes try exactly once at the same time: at least one gets the lock in every round, also when holder.json names an unrelated running process`, async function() {
            let ps = [await peer(), await peer()]
            let none = []
            let both = 0
            for (let i = 0; i < 200; i++) {
                let isOld = i % 2 === 1
                if (isOld) {
                    fs.writeFileSync(F('holder.json'), JSON.stringify({ token: 'old', pid: process.pid, at: 1, took: [] }))
                }
                let rs = await Promise.all(ps.map((p) => p.ask('tryAt', { fd, at: Date.now() + 4 })))
                let gots = rs.filter((r) => r.got)
                both += gots.length === 2 ? 1 : 0
                if (gots.length === 0 || gots.some((r) => r.code !== null) || gots.map((r) => r.took.length).sort().join() !== [...new Array(gots.length - 1).fill(0), isOld ? 1 : 0].join()) {
                    none.push([i, rs])
                }
            }
            assert.deepEqual(none, [])
            assert.ok(both > 0, 'the two processes never met') //先取得者立即釋放, 後者於重試期間取得
        })

        it(`another process looks (opt.peek) all the time: a process that tries once gets the lock`, async function() {
            let fpStop = path.join(root, `stop${n}`)
            let a = await peer()
            get(fd).release()
            await a.ask('loop', { kind: 'peek', fd, fpStop })
            let codes = []
            for (let i = 0; i < 200; i++) {
                let r = fsAcquireLock(fd)
                codes.push(r.success === 'locked' ? r.release().success : codeOf(r))
                await new Promise((resolve) => setTimeout(resolve, Math.random() * 3)) //讓查看者有未被本方占用之時段
            }
            fs.writeFileSync(fpStop, '')
            assert.ok(await a.ask('stopped') > 20) //前提: 確有查看
            let miss = codes.filter((c) => c !== 'released')
            assert.deepEqual(miss.filter((c) => c !== 'E_LOCKED'), [])
            assert.ok(miss.length <= 2, `${miss.length}`) //重試以時間為限, 整機忙碌時容許極少數; 不重試者約一成五以上
        })

        it(`two processes look (opt.peek) at the same time as often as they can: none of them reports held`, async function() {
            let a = await peer()
            get(fd).release()
            let fpStop = path.join(root, `stop${n}`)
            await a.ask('loop', { kind: 'peek', fd, fpStop })
            let rs = Array.from({ length: 200 }, () => fsAcquireLock(fd, { peek: true }).success)
            fs.writeFileSync(fpStop, '')
            assert.ok(await a.ask('stopped') > 20) //前提: 確有同時查看
            assert.deepEqual([...new Set(rs)], ['free']) //查看者之間不互斥
        })

        it(`when it tries again (simulated clock): a pause of 1 to 5 ms after every 4 tries for 50 ms, then 50 to 100 ms between tries, and never past opt.waitMs by more than 1 ms`, function() {
            get(fd).release()
            let run = (opt, random) => {
                let opts = []
                let at = []
                let code = null
                let sleeps = withClock(random, (clock) => {
                    let mod = {
                        DatabaseSync: class {
                            constructor(fp, o) {
                                opts.push(o)
                                at.push(clock.now)
                                clock.now += 1 //每次嘗試費時1毫秒
                                throw Object.assign(new Error('x'), { errcode: opts.length < 5000 ? 5 : 1 }) //嘗試不結束者改為其他錯誤而不懸置
                            }
                        },
                    }
                    let r = withSqlite(mod, () => fsAcquireLock(fd, opt))
                    code = r.success || codeOf(r)
                })
                assert.deepEqual(at.slice(0, 6), [0, 1, 2, 3, 4 + sleeps[0], 5 + sleeps[0]]) //第1次等待在第4次嘗試之後
                return { code, tries: opts.length, sleeps, opts: [...new Set(opts.map((v) => JSON.stringify(v)))] }
            }
            let two = new Array(8).fill(2) //亂數0.25者為1+0.25*4
            let own = ['{"timeout":0,"readOnly":false}']
            assert.deepEqual(run({}, 0.25), { code: 'E_LOCKED', tries: 34, sleeps: two, opts: own }) //第34次恰為50毫秒
            for (let waitMs of [30, 2 ** 31]) { //超過上限者視為未給
                assert.deepEqual(run({ waitMs }, 0.25), { code: 'E_LOCKED', tries: 34, sleeps: two, opts: own })
            }
            assert.deepEqual(run({ waitMs: 300 }, 0.25), { code: 'E_LOCKED', tries: 38, sleeps: [...two, 62.5, 62.5, 62.5, 59.5], opts: own })
            assert.deepEqual(run({ waitMs: 241 }, 0.25).sleeps, [...two, 62.5, 62.5, 62.5, 1])
            assert.deepEqual(run({ peek: true }, 0.25), { code: 'held', tries: 34, sleeps: two, opts: ['{"timeout":0,"readOnly":true}'] })
        })

        it(`opt.waitMs 0 or not given: E_LOCKED within 200 ms, after retrying for about 50 ms`, function() {
            get(fd)
            for (let opt of [undefined, { waitMs: 0 }]) {
                let ms = best(() => assert.equal(codeOf(fsAcquireLock(fd, opt)), 'E_LOCKED'), 200)
                assert.ok(ms >= 49 && ms < 200, `${ms}`)
            }
        })

        it(`opt.waitMs N: E_LOCKED after about N ms, for both values of opt.useSync and for a numeric string`, async function() {
            get(fd)
            for (let waitMs of [400, '400']) {
                let ms = best(() => assert.equal(codeOf(fsAcquireLock(fd, { waitMs })), 'E_LOCKED'), 600)
                assert.ok(ms >= 399 && ms < 600, `${ms}`)
            }
            let t = performance.now()
            let pm = fsAcquireLock(fd, { waitMs: 400, useSync: false })
            assert.ok(pm instanceof Promise && performance.now() - t < 200, 'blocked') //等待期間不阻塞
            assert.equal(codeOf(await pm), 'E_LOCKED')
            assert.ok(performance.now() - t >= 399)
        })

        it(`the holder releases while others wait: a waiting process and a waiting call of the same process get the lock one after another`, async function() {
            let a = await peer()
            let b = await peer()
            await a.ask('acquire', { fd })
            let pb = b.ask('acquire', { fd, opt: { waitMs: 30000 } })
            let pc = fsAcquireLock(fd, { waitMs: 30000, useSync: false })
            let first = Promise.race([pb.then((r) => ['b', r]), pc.then((r) => ['c', r])])
            await new Promise((resolve) => setTimeout(resolve, 150)) //短暫觀察窗: 持有期間皆未取得
            assert.equal(await Promise.race([first, 'waiting']), 'waiting')
            await a.ask('release')
            let [who, r1] = await first
            assert.equal(r1.success, 'locked')
            who === 'b' ? await b.ask('release') : r1.release()
            let r2 = await (who === 'b' ? pc : pb)
            assert.deepEqual([r2.success, r2.took], ['locked', []])
            who === 'b' ? r2.release() : await b.ask('release')
        })

    })

    describe(`lock file that can not be used`, function() {

        it(`a lock file that is read-only: two processes both get E_LOCK_READONLY and not E_LOCKED, holder.json is not written`, async function() {
            get(fd).release()
            fs.chmodSync(F('lock'), 0o444)
            try {
                let b = await peer()
                let r = get(fd)
                assert.deepEqual([codeOf(r), r.error.message, Object.keys(r)], ['E_LOCK_READONLY', 'lock not acquired: the lock file is not writable by this user', ['error']])
                assert.equal((await b.ask('acquire', { fd })).error.code, 'E_LOCK_READONLY')
                assert.deepEqual(fsAcquireLock(fd, { peek: true }), { success: 'free' }) //確實無人持有, 查看只需讀取權限
                assert.deepEqual(lsOf(fd), ['lock'])
            }
            finally {
                fs.chmodSync(F('lock'), 0o666)
            }
        })

        itWin(`a lock file whose permissions deny writing (ACL): two processes both get an error that is not E_LOCKED`, async function() {
            get(fd).release()
            let who = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
            execFileSync(getWinSysExe('icacls'), [F('lock'), '/deny', `${who}:(WD,AD)`], { windowsHide: true, stdio: 'ignore' })
            try {
                assert.throws(() => fs.appendFileSync(F('lock'), 'x'), { code: 'EPERM' }) //前提: 確實不可寫
                let b = await peer()
                assert.deepEqual([codeOf(get(fd)), (await b.ask('acquire', { fd })).error.code], ['E_LOCK_READONLY', 'E_LOCK_READONLY'])
            }
            finally {
                execFileSync(getWinSysExe('icacls'), [F('lock'), '/remove:d', who], { windowsHide: true, stdio: 'ignore' })
            }
        })

        it(`an existing file that is not a lock file: E_LOCK_FAILED and its content is kept`, function() {
            fs.mkdirSync(fd, { recursive: true })
            for (let c of ['not a lock file', 'x'.repeat(5000)]) {
                fs.writeFileSync(F('lock'), c)
                let r = get(fd)
                assert.deepEqual([codeOf(r), r.error.message, Object.keys(r)], ['E_LOCK_FAILED', 'lock not acquired: the lock file can not be used', ['error']])
                assert.ok(/not a database/.test(r.cause.message)) //原錯誤不在error內, 另由不可列舉之cause取得
                assert.deepEqual([fs.readFileSync(F('lock'), 'utf8') === c, lsOf(fd)], [true, ['lock']])
            }
        })

        it(`a folder in place of the lock file: an error that is not E_LOCKED`, function() {
            fs.mkdirSync(F('lock'), { recursive: true })
            assert.equal(codeOf(get(fd)), 'E_LOCK_FAILED')
        })

        it(`node:sqlite is not available: E_NO_SQLITE for acquiring and looking, nothing is created`, function() {
            for (let mod of [undefined, {}, new Error('x')]) {
                for (let opt of [{}, { peek: true }]) {
                    let r = withSqlite(mod, () => fsAcquireLock(fd, opt))
                    assert.deepEqual([codeOf(r), r.error.message, Object.keys(r)], ['E_NO_SQLITE', 'not available: node:sqlite is required (Node.js 24 or later)', ['error']])
                }
            }
            assert.equal(fs.existsSync(fd), false)
        })

        it(`no process object at all, as in a browser: E_NO_SQLITE`, function() {
            let d = Object.getOwnPropertyDescriptor(globalThis, 'process')
            let r = null
            try {
                Object.defineProperty(globalThis, 'process', { value: undefined, configurable: true, writable: true })
                r = fsAcquireLock(fd)
            }
            finally {
                Object.defineProperty(globalThis, 'process', d)
            }
            assert.equal(codeOf(r), 'E_NO_SQLITE')
        })

        //sqliteFail, 依序以各結果碼失敗之替身, 記錄開啟與關閉之次數
        let sqliteFail = (errcode, rec, step = 'open') => ({
            DatabaseSync: class {
                constructor() {
                    rec.open++
                    if (step === 'open') {
                        this.fail()
                    }
                }

                fail() {
                    throw Object.assign(new Error('C:\\secret\\x'), { code: 'ERR_SQLITE_ERROR', errcode })
                }

                exec() {
                    this.fail()
                }

                close() {
                    rec.close++
                }
            },
        })

        it(`result codes of SQLite: read-only, file locks not supported and others have their own codes, extended codes included, without the original text`, function() {
            let cases = [
                [8, 'E_LOCK_READONLY'],
                [8 + 256 * 5, 'E_LOCK_READONLY'],
                [10, 'E_LOCK_UNSUPPORTED'],
                [10 + 256 * 15, 'E_LOCK_UNSUPPORTED'],
                [15, 'E_LOCK_UNSUPPORTED'],
                [22, 'E_LOCK_UNSUPPORTED'],
                [14, 'E_LOCK_FAILED'],
                [26, 'E_LOCK_FAILED'],
                [undefined, 'E_LOCK_FAILED'],
                [5, 'E_LOCKED'],
                [5 + 256, 'E_LOCKED'],
            ]
            for (let step of ['open', 'exec']) {
                for (let [rc, code] of cases) {
                    let rec = { open: 0, close: 0 }
                    let r = withSqlite(sqliteFail(rc, rec, step), () => fsAcquireLock(fd))
                    assert.deepEqual([rc, codeOf(r), r.error.message.includes('secret')], [rc, code, false])
                    assert.equal(rec.close, step === 'exec' ? rec.open : 0) //已開啟而未取得者一律關閉
                    assert.equal(rec.open > 1, code === 'E_LOCKED') //只有占用者重試
                }
            }
            assert.deepEqual(lsOf(fd), [])
        })

        it(`macOS (simulated): a lock.lock beside the lock file means that file locks are not supported`, function() {
            get(fd).release()
            fs.mkdirSync(F('lock.lock'))
            let d = Object.getOwnPropertyDescriptor(process, 'platform')
            let r = null
            try {
                Object.defineProperty(process, 'platform', { ...d, value: 'darwin' })
                r = fsAcquireLock(fd)
            }
            finally {
                Object.defineProperty(process, 'platform', d)
            }
            assert.deepEqual([codeOf(r), r.error.message, lsOf(fd)], ['E_LOCK_UNSUPPORTED', 'lock not acquired: the file system does not support file locks', ['lock', 'lock.lock']])
            assert.equal(get(fd).success, 'locked') //已釋放; 其他平台不看lock.lock
        })

    })

    describe(`losing the lock`, function() {

        it(`the lock file is opened and closed by the holder process: on Linux the system removes the lock and isHeld() and release() report it, on Windows it is still held`, async function() {
            let a = await peer()
            await a.ask('acquire', { fd })
            assert.equal(await a.ask('isHeld'), true)
            await a.ask('readFile', { fp: F('lock') })
            if (isWin) {
                assert.equal(await a.ask('isHeld'), true)
                assert.equal(codeOf(get(fd)), 'E_LOCKED')
                assert.deepEqual(await a.ask('release'), { success: 'released' })
                return
            }
            assert.equal(await a.ask('isHeld'), false)
            let r = get(fd) //他方已可取得
            assert.equal(r.success, 'locked')
            assert.deepEqual(await a.ask('release'), { error: { message: 'the lock is no longer held', code: 'E_LOCK_LOST' } })
            assert.equal(r.isHeld(), true) //他方之holder.json未被刪除
            assert.deepEqual(r.release(), { success: 'released' })
        })

        itLinux(`the lock file is deleted or created again: the holder reports E_LOCK_LOST and leaves holder.json of the new holder`, async function() {
            let a = await peer()
            await a.ask('acquire', { fd })
            fs.unlinkSync(F('lock'))
            assert.equal(await a.ask('isHeld'), false)
            let r = get(fd)
            assert.equal(r.success, 'locked')
            assert.equal((await a.ask('release')).error.code, 'E_LOCK_LOST')
            assert.deepEqual([r.isHeld(), r.release()], [true, { success: 'released' }])

            //同一檔案內容而已是另一檔(holder.json仍為自己者)
            let r2 = get(fd)
            fs.renameSync(F('lock'), F('moved'))
            fs.writeFileSync(F('lock'), '')
            assert.deepEqual([r2.isHeld(), codeOf(r2.release())], [false, 'E_LOCK_LOST'])
        })

        itWin(`the lock file can not be deleted while it is held`, function() {
            let r = get(fd)
            assert.throws(() => fs.unlinkSync(F('lock')), (err) => ['EBUSY', 'EPERM'].includes(err.code))
            assert.equal(r.isHeld(), true)
        })

        it(`the lock file is another file or does not exist (simulated state): not held`, function() {
            let r = get(fd)
            let stat = (mk) => ({
                lstatSync: (org) => (p, o) => (String(p).endsWith(`${path.sep}lock`) ? mk(org(p, o)) : org(p, o)),
            })
            let gone = () => {
                throw Object.assign(new Error('x'), { code: 'ENOENT' })
            }
            let other = (s) => Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: s.ino + 1n })
            assert.deepEqual([withFs(stat(gone), () => r.isHeld()), withFs(stat(other), () => r.isHeld()), r.isHeld()], [false, false, true])
            assert.equal(codeOf(withFs(stat(other), () => r.release())), 'E_LOCK_LOST')
            assert.deepEqual(lsOf(fd), ['holder.json', 'lock'])
        })

        it(`Linux (simulated): a write lock of this process on this file is looked up in /proc/locks, three times before it counts as lost; not looked up when it was not there at acquisition`, function() {
            get(fd).release()
            let ino = String(fs.lstatSync(F('lock'), { bigint: true }).ino)
            let line = (o = {}) => `12: ${o.type || 'POSIX'}  ADVISORY  ${o.kind || 'WRITE'} ${o.pid || process.pid} fd:0a:${o.ino || ino} 1073741826 1073742335`
            let own = `1: FLOCK  ADVISORY  WRITE 5 08:01:77 0 EOF\n${line()}\n`
            let others = [{ type: 'FLOCK' }, { kind: 'READ' }, { pid: process.pid + 1 }, { pid: `1${process.pid}` }, { ino: `${ino}1` }, { ino: `1${ino}` }].map((o) => line(o)).join('\n') + `\n12: -> POSIX  ADVISORY  WRITE ${process.pid} fd:0a:${ino} 0 EOF\n`

            //sim, 呼叫期間為Linux且/proc/locks依序為list各項(用完後為最末項), 回傳[f之結果, 讀取次數]
            let sim = (list, f, platform = 'linux') => {
                let reads = 0
                let d = Object.getOwnPropertyDescriptor(process, 'platform')
                Object.defineProperty(process, 'platform', { ...d, value: platform })
                try {
                    let r = withFs({
                        readFileSync: (org) => (p, ...a) => {
                            if (p !== '/proc/locks') {
                                return org(p, ...a)
                            }
                            let v = list[Math.min(reads++, list.length - 1)]
                            if (v instanceof Error) {
                                throw v
                            }
                            return a[0] === 'utf8' ? v : Buffer.from(v)
                        },
                    }, f)
                    return [r, reads]
                }
                finally {
                    Object.defineProperty(process, 'platform', d)
                }
            }
            let err = (code) => Object.assign(new Error('x'), { code })

            let [r, k] = sim([own], () => get(fd))
            assert.deepEqual([r.success, k], ['locked', 1])
            assert.deepEqual(sim([own], () => r.isHeld()), [true, 1])
            assert.deepEqual(sim([others, '', own], () => r.isHeld()), [true, 3])
            assert.deepEqual(sim([others], () => r.isHeld()), [false, 3])
            assert.deepEqual(sim([err('EIO')], () => r.isHeld()), [false, 1])
            let [e] = sim([others], () => r.release())
            assert.equal(codeOf(e), 'E_LOCK_LOST')

            for (let [list, platform, n] of [[[others], 'linux', 3], [[err('ENOENT')], 'linux', 1], [[own], 'sunos', 0]]) {
                fs.rmSync(F('holder.json'), { force: true })
                let [r, k] = sim(list, () => get(fd), platform)
                assert.deepEqual([platform, r.success, k], [platform, 'locked', n])
                assert.deepEqual(sim(list, () => r.isHeld(), platform), [true, 0])
                assert.deepEqual(sim(list, () => r.release(), platform), [{ success: 'released' }, 0])
            }
        })

        it(`a released lock is not kept in memory`, async function() {
            v8.setFlagsFromString('--expose-gc')
            let gc = vm.runInNewContext('gc')
            let { DatabaseSync } = process.getBuiltinModule('node:sqlite')
            let refs = []
            let mod = {
                DatabaseSync: class extends DatabaseSync {
                    constructor(...a) {
                        super(...a)
                        refs.push(new WeakRef(this))
                    }
                },
            }
            let once = () => withSqlite(mod, () => fsAcquireLock(fd)).release().success
            assert.equal(once(), 'released')
            for (let i = 0; i < 20 && refs[0].deref() !== undefined; i++) {
                await new Promise((resolve) => setTimeout(resolve, 5))
                gc()
            }
            assert.deepEqual([refs.length, refs[0].deref() === undefined], [1, true])
        })

        it(`holder.json names another holder: isHeld() is false, release() is E_LOCK_LOST and keeps that file; no holder.json at all is still held`, function() {
            let r = get(fd)
            let own = fs.readFileSync(F('holder.json'), 'utf8')
            let text = JSON.stringify({ token: 'other', pid: 1, at: 1, took: [] })
            fs.writeFileSync(F('holder.json'), text)
            assert.equal(r.isHeld(), false)
            fs.writeFileSync(F('holder.json'), own)
            assert.equal(r.isHeld(), true)
            fs.rmSync(F('holder.json'))
            assert.equal(r.isHeld(), true)
            fs.writeFileSync(F('holder.json'), text)
            let e = r.release().error
            assert.deepEqual([e.code, e.message, fs.readFileSync(F('holder.json'), 'utf8') === text], ['E_LOCK_LOST', 'the lock is no longer held', true])
            let r2 = get(fd)
            assert.equal(r2.success, 'locked') //不論結果為何皆已釋放
            fs.rmSync(F('holder.json'))
            assert.deepEqual([r2.release(), get(fd).success], [{ success: 'released' }, 'locked'])
        })

        it(`release() more than once returns the very same result of the first call, whether it succeeded or not, and isHeld() is false`, function() {
            let r = get(fd)
            let r1 = r.release()
            let other = get(fd) //釋放後為他方持有
            assert.ok(r.release() === r1, 'not the same object')
            assert.deepEqual([r1, r.isHeld(), other.isHeld()], [{ success: 'released' }, false, true])
            fs.writeFileSync(F('holder.json'), '{}')
            let r2 = other.release()
            assert.equal(r2.error.code, 'E_LOCK_LOST')
            assert.ok(other.release() === r2, 'not the same object')
            assert.equal(other.isHeld(), false)
        })

        it(`the state can not be read: isHeld() is false and release() returns the system code, the lock is released`, function() {
            let r = get(fd)
            let deny = {
                lstatSync: () => () => {
                    throw Object.assign(new Error('C:\\secret\\x'), { code: 'EIO' })
                },
            }
            assert.equal(withFs(deny, () => r.isHeld()), false)
            let rs = withFs(deny, () => r.release())
            assert.deepEqual([rs.error.code, rs.error.message, Object.keys(rs), rs.cause.message], ['EIO', 'operation failed (code EIO)', ['error'], 'C:\\secret\\x'])
            assert.equal(get(fd).success, 'locked')
        })

        it(`holder.json can not be deleted: release() returns an error, the lock is released and the next holder is told`, function() {
            let r = get(fd)
            let t = performance.now()
            let rs = withFs({
                rmSync: () => () => {
                    throw Object.assign(new Error('x'), { code: 'EBUSY' })
                },
            }, () => r.release())
            let ms = performance.now() - t
            assert.equal(rs.error.code, 'EBUSY')
            assert.ok(ms >= 1999 && ms < 20000, `${ms}`) //占用者重試2秒
            assert.deepEqual(get(fd).took.map((v) => v.token), [r.token])
        })

        it(`the functions of this package that run while holding do not remove the lock`, async function() {
            let r = get(fd)
            for (let i = 0; i < 20; i++) {
                fsAcquireLock(fd, { peek: true })
                fsAcquireLock(fd)
                assert.equal(r.isHeld(), true)
            }
            let a = await peer()
            assert.equal((await a.ask('acquire', { fd })).error.code, 'E_LOCKED')
            if (process.platform === 'linux') {
                let ino = String(fs.lstatSync(F('lock')).ino)
                assert.ok(fs.readFileSync('/proc/locks', 'utf8').split('\n').some((v) => v.includes(` WRITE ${process.pid} `) && v.includes(`:${ino} `)), 'not in /proc/locks')
            }
        })

        describe(`holder.json`, function() {

            itWin(`another process reads holder.json all the time: 1000 times of acquiring and releasing without an error`, async function() {
                let fpStop = path.join(root, `stop${n}`)
                let a = await peer()
                get(fd).release()
                await a.ask('loop', { kind: 'read', fp: F('holder.json'), fpStop })
                let b = await peer()
                let bad = await b.ask('tryMany', { fd, n: 1000 })
                fs.writeFileSync(fpStop, '')
                assert.ok(await a.ask('stopped') > 100) //前提: 確有讀到
                assert.deepEqual(bad, [])
            })

            it(`holder.json that is empty, cut off or not as expected: acquired, and there is a previous holder without details`, function() {
                fs.mkdirSync(fd, { recursive: true })
                let none = { token: null, pid: null, at: null }
                let cases = [
                    ['', [none]],
                    ['{"token":"a","pi', [none]],
                    ['5', [none]],
                    ['null', [none]],
                    ['[]', [none]],
                    ['{"token":"","pid":"5","at":"1"}', [none]],
                    ['{"token":"a","pid":0,"at":null}', [{ token: 'a', pid: null, at: null }]],
                    ['{"token":"a","pid":1,"at":0}', [{ token: 'a', pid: 1, at: 0 }]], //容器內之主行程為1
                    ['{"token":"a","pid":7,"at":9,"took":5}', [{ token: 'a', pid: 7, at: 9 }]],
                    ['{"token":"a","pid":7,"at":9,"took":[{"token":"b","pid":-1,"x":1},null]}', [{ token: 'b', pid: null, at: null }, none, { token: 'a', pid: 7, at: 9 }]],
                ]
                for (let [text, took] of cases) {
                    fs.writeFileSync(F('holder.json'), text)
                    let r = get(fd)
                    assert.deepEqual([text, r.success, r.took], [text, 'locked', took])
                    assert.deepEqual(r.release(), { success: 'released' })
                }
            })

            it(`holder.json can not be written or read: an error, the lock is free again and the previous holder is still on record`, function() {
                fs.mkdirSync(fd, { recursive: true })
                let old = JSON.stringify({ token: 'old', pid: 7, at: 9, took: [] })
                fs.writeFileSync(F('holder.json'), old)
                let fail = (code) => () => () => {
                    throw Object.assign(new Error('C:\\secret\\x'), { code })
                }
                for (let over of [{ writeFileSync: fail('ENOSPC') }, { renameSync: fail('EIO') }, { readFileSync: fail('EIO') }, { lstatSync: (org) => (p, o) => (String(p).endsWith(`${path.sep}lock`) ? fail('EIO')()() : org(p, o)) }]) {
                    let r = withFs(over, () => fsAcquireLock(fd))
                    let code = 'writeFileSync' in over ? 'ENOSPC' : 'EIO'
                    assert.deepEqual([codeOf(r), r.error.message, Object.keys(r)], [code, `operation failed (code ${code})`, ['error']])
                    assert.equal(fs.readFileSync(F('holder.json'), 'utf8'), old)
                }
                assert.deepEqual(get(fd).took, [{ token: 'old', pid: 7, at: 9 }])
            })

            it(`how long a busy holder.json is tried again (simulated clock): until 2000 ms have passed, with pauses of 1 to 5 ms`, function() {
                let run = (random, msTry) => {
                    let tries = 0
                    let code = null
                    let sleeps = withClock(random, (clock) => {
                        code = codeOf(withFs({
                            renameSync: () => () => {
                                tries++
                                clock.now += msTry
                                throw Object.assign(new Error('x'), { code: 'EBUSY' })
                            },
                        }, () => fsAcquireLock(fd)))
                    })
                    return [code, tries, sleeps.length, [...new Set(sleeps)]]
                }
                assert.deepEqual(run(0.25, 1), ['EBUSY', 668, 667, [2]]) //第667次為1999毫秒
                assert.deepEqual(run(0, 2), ['EBUSY', 667, 666, [1]]) //第667次恰為2000毫秒
            })

            it(`while it is held, a holder.json that is not there or can not be read: E_LOCKED with holder null`, function() {
                get(fd)
                let fail = () => () => {
                    throw Object.assign(new Error('x'), { code: 'EIO' })
                }
                for (let opt of [{}, { peek: true }]) {
                    let r = withFs({ readFileSync: fail }, () => fsAcquireLock(fd, opt))
                    assert.deepEqual([r.success || codeOf(r), r.holder], [opt.peek ? 'held' : 'E_LOCKED', null])
                }
                fs.rmSync(F('holder.json'))
                assert.deepEqual(fsAcquireLock(fd, { peek: true }), { success: 'held', holder: null })
            })

            it(`opt.funLog is called after the lock is free again`, function() {
                let seen = []
                let r = withFs({
                    renameSync: () => () => {
                        throw Object.assign(new Error('x'), { code: 'EIO' })
                    },
                }, () => fsAcquireLock(fd, { funLog: () => seen.push(fsAcquireLock(fd, { peek: true })) }))
                assert.deepEqual([codeOf(r), seen], ['EIO', [{ success: 'free' }]])
            })

            it(`holder.json is busy for a while: acquired after retrying; busy all the time: an error after about 2 seconds`, function() {
                let k = 0
                let busy = (max) => ({
                    renameSync: (org) => (a, b) => {
                        if (k++ < max) {
                            throw Object.assign(new Error('x'), { code: 'EPERM' })
                        }
                        return org(a, b)
                    },
                })
                let r = withFs(busy(5), () => get(fd))
                assert.deepEqual([r.success, k, r.release()], ['locked', 6, { success: 'released' }])
                let t = performance.now()
                let r2 = withFs(busy(Infinity), () => fsAcquireLock(fd))
                let ms = performance.now() - t
                assert.equal(codeOf(r2), 'EPERM')
                assert.ok(ms >= 1999 && ms < 20000, `${ms}`)
                assert.deepEqual(get(fd).took, []) //寫入未完成者不算前手
            })

        })

    })

    describe(`previous holders (took)`, function() {

        it(`each holder that was killed stays in took until a release() succeeds, oldest first`, async function() {
            let toks = []
            let pids = []
            for (let i = 0; i < 3; i++) {
                let a = await peer()
                let r = await a.ask('acquire', { fd })
                assert.deepEqual(r.took.map((v) => [v.token, v.pid]), toks.map((v, j) => [v, pids[j]]))
                toks.push(r.token)
                pids.push(a.pid)
                await a.kill()
            }
            let r = get(fd)
            assert.deepEqual(r.took.map((v) => v.token), toks)
            assert.ok(r.took.every((v, i) => Object.keys(v).join() === 'token,pid,at' && v.at > 0 && (i === 0 || v.at >= r.took[i - 1].at)))
            assert.deepEqual(r.release(), { success: 'released' })
            assert.deepEqual(get(fd).took, [])
        })

        it(`at most the latest 10000 are kept`, function() {
            fs.mkdirSync(fd, { recursive: true })
            let took = Array.from({ length: 10000 }, (v, i) => ({ token: `t${i}`, pid: 1, at: i }))
            fs.writeFileSync(F('holder.json'), JSON.stringify({ token: 'last', pid: 2, at: 3, took }))
            let r = get(fd)
            assert.deepEqual([r.took.length, r.took[0].token, r.took.at(-1).token], [10000, 't1', 'last'])
            assert.equal(JSON.parse(fs.readFileSync(F('holder.json'), 'utf8')).took.length, 10000)
        })

        it(`changing the returned took does not change the record`, async function() {
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(F('holder.json'), JSON.stringify({ token: 'old', pid: 7, at: 9, took: [] }))
            let r = get(fd)
            r.took.length = 0
            assert.equal(JSON.parse(fs.readFileSync(F('holder.json'), 'utf8')).took.length, 1)
        })

    })

    describe(`files and paths`, function() {

        it(`the lock file is always 0 bytes, without a journal, also after the holder is killed; only holder.json comes and goes`, async function() {
            let a = await peer()
            await a.ask('acquire', { fd })
            assert.deepEqual([lsOf(fd), fs.statSync(F('lock')).size], [['holder.json', 'lock'], 0])
            await a.kill()
            assert.deepEqual([lsOf(fd), fs.statSync(F('lock')).size], [['holder.json', 'lock'], 0])
            get(fd).release()
            assert.deepEqual([lsOf(fd), fs.statSync(F('lock')).size], [['lock'], 0])
        })

        it(`acquiring updates the modification time of the lock file, a failure to do so does not matter`, function() {
            get(fd).release()
            let old = new Date(Date.now() - 86400000 * 30)
            fs.utimesSync(F('lock'), old, old)
            get(fd).release()
            assert.ok(Date.now() - fs.statSync(F('lock')).mtimeMs < 60000)
            let org = fs.utimesSync
            fs.utimesSync = () => {
                throw Object.assign(new Error('x'), { code: 'EPERM' })
            }
            try {
                assert.equal(get(fd).success, 'locked')
            }
            finally {
                fs.utimesSync = org
            }
        })

        it(`paths with Chinese characters, '#', '%', '?' of a URL form and spaces`, function() {
            for (let name of ['鎖 一', 'a#b', 'a%20b', 'file%3Ax', `a'b&c=d`]) {
                let p = F(name)
                let r = get(p)
                assert.deepEqual([name, r.success, codeOf(get(p)), r.isHeld(), lsOf(p)], [name, 'locked', 'E_LOCKED', true, ['holder.json', 'lock']])
                assert.deepEqual(r.release(), { success: 'released' })
            }
        })

        itWin(`a path longer than 260 characters, as well as the same path with and without the '\\\\?\\' prefix`, async function() {
            let p = path.join(fd, ...new Array(4).fill('長路徑'.repeat(20)))
            assert.ok(p.length > 260 && Buffer.byteLength(p) < 1000, `${p.length}`)
            let r = get(p)
            assert.equal(r.success, 'locked')
            let a = await peer()
            assert.equal((await a.ask('acquire', { fd: `\\\\?\\${p}` })).error.code, 'E_LOCKED')
            assert.deepEqual([r.isHeld(), r.release()], [true, { success: 'released' }])
        })

        it(`a path longer than SQLite accepts: E_LOCK_FAILED and not E_LOCKED`, function() {
            let p = path.join(fd, ...new Array(12).fill('a'.repeat(100)))
            assert.equal(codeOf(get(p)), 'E_LOCK_FAILED')
        })

        it(`a relative path, a path with a trailing separator and a link to the folder are the same lock; the working directory of the call is used`, async function() {
            let r = get(fd)
            let rel = path.relative(process.cwd(), fd)
            fs.symlinkSync(fd, `${fd}-link`, 'junction')
            for (let p of [rel, `${fd}${path.sep}`, `./${rel}/`, `${fd}-link`]) {
                assert.deepEqual([p, codeOf(get(p))], [p, 'E_LOCKED'])
            }
            assert.deepEqual(r.release(), { success: 'released' })

            //等待期間改變工作目錄者, 仍為呼叫當時之位置
            let r1 = get(fd)
            let pm = fsAcquireLock(rel, { waitMs: 20000, useSync: false })
            let cwd = process.cwd()
            process.chdir(root)
            try {
                r1.release()
                let r2 = await pm
                assert.deepEqual([r2.success, r2.isHeld(), lsOf(fd), r2.release()], ['locked', true, ['holder.json', 'lock'], { success: 'released' }])
            }
            finally {
                process.chdir(cwd)
            }
        })

        it(`opt.peek on a folder or a lock file that does not exist: free, and nothing is created`, function() {
            assert.deepEqual([fsAcquireLock(fd, { peek: true }), fs.existsSync(fd)], [{ success: 'free' }, false])
            fs.mkdirSync(fd)
            assert.deepEqual([fsAcquireLock(fd, { peek: true }), lsOf(fd)], [{ success: 'free' }, []])
        })

        it(`opt.peek after a holder was killed: free, and the record of that holder is kept`, async function() {
            let a = await peer()
            await a.ask('acquire', { fd })
            await a.kill()
            assert.deepEqual([fsAcquireLock(fd, { peek: true }), lsOf(fd)], [{ success: 'free' }, ['holder.json', 'lock']])
            assert.deepEqual(get(fd).took.map((v) => v.pid), [a.pid])
        })

        it(`invalid fd: fixed messages, nothing is created`, function() {
            let before = lsOf('.')
            let bads = [
                [undefined, 'invalid fd: must be a non-empty string'],
                ['', 'invalid fd: must be a non-empty string'],
                ['a\0b', 'invalid fd: must not contain a NUL character'],
                ['.', 'invalid fd: must be a folder path other than a root, . or ..'],
                ['..', 'invalid fd: must be a folder path other than a root, . or ..'],
                [`${root}/x/..`, 'invalid fd: must be a folder path other than a root, . or ..'],
                [path.parse(root).root, 'invalid fd: must be a folder path other than a root, . or ..'],
                ['/', 'invalid fd: must be a folder path other than a root, . or ..'],
            ]
            for (let [v, msg] of bads) {
                assert.deepEqual(fsAcquireLock(v), { error: msg })
                assert.deepEqual(fsAcquireLock(v, { peek: true }), { error: msg })
            }
            assert.deepEqual(lsOf('.'), before)
        })

        it(`a file in place of the folder, or a parent that is a file: an error with a code, the file is kept`, function() {
            fs.mkdirSync(fd)
            fs.writeFileSync(F('f'), 'x')
            let r = get(F('f'))
            assert.deepEqual([codeOf(r), r.error.message], ['ENOTDIR', 'invalid fd: must be a folder or not exist'])
            let r2 = get(path.join(F('f'), 'a'))
            assert.equal(r2.error instanceof Error && ['ENOTDIR', 'EEXIST', 'ENOENT'].includes(r2.error.code), true, String(codeOf(r2)))
            assert.equal(fs.readFileSync(F('f'), 'utf8'), 'x')
        })

        it(`parent folders that do not exist are created`, function() {
            assert.equal(get(path.join(fd, 'a', 'b', 'c')).success, 'locked')
            fs.symlinkSync(fd, `${fd}-link`, 'junction')
            assert.equal(get(path.join(`${fd}-link`, 'd')).success, 'locked')
            assert.deepEqual(lsOf(F('d')), ['holder.json', 'lock'])
        })

        it(`a link to a folder that somebody else creates right after the folder was not found is used`, function() {
            let fdReal = `${fd}-real`
            fs.mkdirSync(fdReal)
            let done = false
            let r = withFs({
                lstatSync: (org) => (p, ...a) => {
                    let s = null
                    try {
                        s = org(p, ...a)
                    }
                    finally {
                        if (!done && String(p).endsWith(path.basename(fd))) {
                            done = true
                            fs.symlinkSync(fdReal, fd, 'junction')
                        }
                    }
                    return s
                },
            }, () => get(fd))
            assert.deepEqual([done, r.success, lsOf(fdReal)], [true, 'locked', ['holder.json', 'lock']])
        })

    })

    describe(`opt`, function() {

        it(`opt.peek that is given and is not a boolean, or can not be read: an error, nothing is created and nothing is acquired`, function() {
            let bad = {
                get peek() {
                    throw new Error('C:\\secret\\x')
                },
            }
            for (let opt of [...[0, 1, '', 'true', {}, []].map((peek) => ({ peek })), bad]) {
                assert.deepEqual(fsAcquireLock(fd, opt), { error: 'invalid opt.peek: must be a boolean' })
            }
            assert.equal(fs.existsSync(fd), false)
        })

        it(`opt.peek false, undefined or null: acquires`, function() {
            for (let peek of [false, undefined, null]) {
                let r = get(fd, { peek })
                assert.equal(r.success, 'locked')
                r.release()
            }
        })

        it(`opt.waitMs 0 is valid: no warning when opt.debug is true (before any warning of this key)`, function() {
            let msgs = []
            assert.deepEqual(fsAcquireLock(fd, { peek: true, waitMs: 0, debug: true, funLog: (m) => msgs.push(m) }), { success: 'free' })
            assert.deepEqual(msgs, [])
        })

        it(`opt.waitMs that is invalid is the default 0, with one warning when opt.debug is true`, function() {
            get(fd)
            for (let waitMs of [-1, NaN, Infinity, 2147483648, 'x', '', [], {}]) {
                getOptReader.resetWarned()
                let msgs = []
                let ms = best(() => assert.equal(codeOf(fsAcquireLock(fd, { waitMs, debug: true, funLog: (m) => msgs.push(m) })), 'E_LOCKED'), 300)
                assert.ok(ms < 300, `${ms}`)
                assert.equal(msgs.length, 1, String(waitMs))
            }
        })

        it(`an unknown key is ignored, with one warning when opt.debug is true`, function() {
            getOptReader.resetWarned()
            let msgs = []
            assert.deepEqual(fsAcquireLock(fd, { peek: true, waitMS: 5, debug: true, funLog: (m) => msgs.push(m) }), { success: 'free' })
            fsAcquireLock(fd, { peek: true, waitMs: 'x', debug: true, funLog: (m) => msgs.push(m) })
            assert.deepEqual(msgs, [
                '[wsemi fsAcquireLock] invalid opt.waitMS: unknown option, ignored',
                '[wsemi fsAcquireLock] invalid opt.waitMs: must be a number from 0 to 2147483647, using default 0',
            ])
        })

        it(`an opt that is not a plain object or can not be read is the same as none`, function() {
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            for (let opt of [null, 5, 'x', [], proxy]) {
                let r = get(fd, opt)
                assert.equal(r.success, 'locked')
                r.release()
            }
        })

        it(`opt.useSync false: a Promise with the same kind of result, never rejected`, async function() {
            let pm = fsAcquireLock(fd, { useSync: false })
            assert.equal(pm instanceof Promise, true)
            let r = await pm
            locks.push(r)
            assert.deepEqual([r.success, Object.keys(r), r.isHeld()], ['locked', ['success', 'took', 'token', 'isHeld', 'release'], true])
            assert.equal(codeOf(await fsAcquireLock(fd, { useSync: false })), 'E_LOCKED')
            assert.deepEqual(await fsAcquireLock('', { useSync: false }), { error: 'invalid fd: must be a non-empty string' })
            assert.deepEqual(r.release(), { success: 'released' }) //恆為同步
        })

        it(`the original error goes to opt.funLog, or to the console when opt.logDetail is true, and nowhere else`, function() {
            fs.mkdirSync(fd)
            fs.writeFileSync(F('lock'), 'not a lock file')
            let org = console.log
            let run = (opt) => {
                let rec = { funLog: [], console: [] }
                console.log = (...a) => rec.console.push(util.inspect(a, { depth: null }))
                try {
                    fsAcquireLock(fd, opt === 'fun' ? { funLog: (...a) => rec.funLog.push(util.inspect(a, { depth: null })) } : opt)
                }
                finally {
                    console.log = org
                }
                return [rec.funLog, rec.console].map((v) => v.filter((m) => m.includes('can not acquire lock') && /not a database/.test(m)).length + (v.length > 1 ? 100 : 0))
            }
            assert.deepEqual([run({}), run({ logDetail: true }), run('fun')], [[0, 0], [0, 1], [1, 0]])
        })

        it(`the original error of release() goes to opt.funLog once, with the name of this function`, function() {
            let logs = []
            let r = get(fd, { funLog: (...a) => logs.push(a) })
            let rs = withFs({
                lstatSync: () => () => {
                    throw Object.assign(new Error('x'), { code: 'EIO' })
                },
            }, () => r.release())
            assert.deepEqual([codeOf(rs), logs.length, logs[0][0], logs[0][1].errCode], ['EIO', 1, '[wsemi fsAcquireLock] can not acquire lock', 'EIO'])
        })

    })

})
