//Safe系六對函數之opt.useSync之案例(R-SYNC-ASYNC-01、R-FS-SAFE-01規則21), 供test/fsSafeUseSync.test.mjs執行: 以參數收被測函數, 每案為[案名, 函數({ dir, skip })], dir()建立並回傳該案專用之空資料夾
import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { mock } from 'node:test'
import getOptReader from '../../src/getOptReader.mjs'
import { mkErr, mkRig, evOf, tree, tmpsIn } from './fsSafeKit.mjs'


//plain, 結果物件之可比對形式(Error取訊息與代碼; 路徑中之專用資料夾d與暫存名之變動部分代換)
let plain = (r, d) => JSON.parse(JSON.stringify(r, (k, v) => (v instanceof Error ? { message: v.message, code: v.code } : v)).split(JSON.stringify(d).slice(1, -1)).join('<d>').replace(/\.\d+-[0-9a-z]+-[0-9a-z]*\.tmp/g, '.<tmp>'))


//isPm, 是否為Promise
let isPm = (r) => r instanceof Promise


function casesOf(fn) {
    let cases = []
    let add = (name, f) => cases.push([name, f])

    //PAIRS, 六對: mk(d)備妥夾具並回傳引數; op為其主操作方法(占用之注入處), step為該步; busy為占用時之錯誤碼
    let file = (d, n, c) => {
        fs.writeFileSync(path.join(d, n), c)
        return path.join(d, n)
    }
    let folder = (d, n, c) => {
        fs.mkdirSync(path.join(d, n))
        file(path.join(d, n), 'x.txt', c)
        return path.join(d, n)
    }
    let PAIRS = [
        { name: 'fsDeleteFileSafe', op: 'unlinkSync', step: 'delete', mk: (d) => [file(d, 'a.txt', 'A')] },
        { name: 'fsDeleteFolderSafe', op: 'rmSync', step: 'delete', mk: (d) => [folder(d, 'a', 'A')] },
        { name: 'fsCopyFileSafe', op: 'renameSync', step: 'commit', mk: (d) => [file(d, 'a.txt', 'A'), path.join(d, 'b.txt')] },
        { name: 'fsCopyFolderSafe', op: 'renameSync', step: 'commit', mk: (d) => [folder(d, 'a', 'A'), path.join(d, 'b')] },
        { name: 'fsRenameFileSafe', op: 'renameSync', step: 'commit', mk: (d) => [file(d, 'a.txt', 'A'), path.join(d, 'b.txt')] },
        { name: 'fsRenameFolderSafe', op: 'renameSync', step: 'commit', mk: (d) => [folder(d, 'a', 'A'), path.join(d, 'b')] },
    ]

    //busyFs, 主操作方法於held()為true時拋EBUSY
    let busyFs = (op, held, cnt = { n: 0 }) => ({
        ...fs,
        [op]: (...a) => {
            cnt.n++
            if (held()) {
                throw mkErr('EBUSY')
            }
            return fs[op](...a)
        },
    })

    for (let p of PAIRS) {
        let pub = fn[p.name]
        let core = fn[p.name + 'Core']

        add(`${p.name}: should return a Promise resolving to the same result and the same files as the default synchronous mode`, async ({ dir }) => {
            for (let [k, f, opt] of [['public', pub, {}], ['Core', core, { fs, path }]]) {
                let d1 = dir()
                let r1 = f(...p.mk(d1), { ...opt })
                let d2 = dir()
                let r2 = f(...p.mk(d2), { ...opt, useSync: true })
                let d3 = dir()
                let r3 = f(...p.mk(d3), { ...opt, useSync: false })
                //S1: 未給與true為結果物件(不是Promise), false為Promise
                assert.deepStrictEqual([k, isPm(r1), isPm(r2), isPm(r3)], [k, false, false, true])
                let got = await r3
                assert.ok(typeof r1.success === 'string', k)
                assert.deepStrictEqual([plain(r2, d2), plain(got, d3)], [plain(r1, d1), plain(r1, d1)])
                assert.deepStrictEqual([tree(d2), tree(d3)], [tree(d1), tree(d1)])
            }
        })

        add(`${p.name}Core: should let the event loop run while waiting: an entry released by a timer succeeds with useSync false and runs out of retries with useSync true`, async ({ dir }) => {
            //占用由計時器解除: 同步等待期間計時器無從執行, 故同步模式必用盡; 非同步模式於第2次嘗試成功
            let run = (useSync) => {
                let d = dir()
                let held = true
                let args = p.mk(d)
                let es = []
                let t = setTimeout(() => {
                    held = false
                }, 0)
                let r = core(...args, { fs: busyFs(p.op, () => held), path, useSync, onTrace: (e) => es.push(evOf(e)) })
                return { d, r, es, t }
            }
            let a = run(false)
            let ra = await a.r
            assert.ok(typeof ra.success === 'string')
            assert.deepStrictEqual(a.es.filter((e) => /^(attempt|retry):/.test(e) && e.includes(`:${p.step}:`)), [`attempt:${p.step}:1`, `retry:${p.step}:2:50:EBUSY`, `attempt:${p.step}:2`])
            let b = run(true)
            clearTimeout(b.t)
            assert.deepStrictEqual([b.r.error.code, b.es.filter((e) => e.startsWith(`retry:${p.step}`))], ['EBUSY', [`retry:${p.step}:2:50:EBUSY`, `retry:${p.step}:3:100:EBUSY`, `retry:${p.step}:4:150:EBUSY`]])
        })

        add(`${p.name}Core: should wait by timers only (never Atomics.wait) for 50, 100 and 150 ms, then resolve, not reject, with the same error as the synchronous mode`, async ({ dir }) => {
            let orig = Atomics.wait
            let waits = []
            let d = dir()
            let args = p.mk(d)
            let cnt = { n: 0 }
            let res = null
            mock.timers.enable({ apis: ['setTimeout'] })
            Atomics.wait = (...a) => {
                waits.push(a[3])
                return 'timed-out'
            }
            try {
                let flush = async () => {
                    for (let i = 0; i < 20; i++) {
                        await Promise.resolve()
                    }
                }
                //只占用目標之操作: 清除暫存(cleanup)照常
                core(...args, { fs: busyFs(p.op, () => true, cnt), path, useSync: false }).then((r) => {
                    res = r
                })
                let seen = [cnt.n]
                for (let ms of [49, 1, 99, 1, 149, 1]) {
                    mock.timers.tick(ms)
                    await flush()
                    seen.push(cnt.n)
                }
                //規格: 第n次重試前等待50*n毫秒(與同步模式相同), 第1次嘗試於呼叫當下執行
                assert.deepStrictEqual([seen, waits], [[1, 1, 2, 2, 3, 3, 4], []])
                await flush()
                assert.ok(res !== null, 'must be settled')
            }
            finally {
                Atomics.wait = orig
                mock.timers.reset()
            }
            let d2 = dir()
            let args2 = p.mk(d2)
            let origWait = Atomics.wait
            let r2 = null
            Atomics.wait = (...a) => {
                waits.push(a[3])
                return 'timed-out'
            }
            try {
                r2 = core(...args2, { fs: busyFs(p.op, () => true), path })
            }
            finally {
                Atomics.wait = origWait
            }
            assert.deepStrictEqual([plain(res, d), waits], [plain(r2, d2), [50, 100, 150]])
            assert.deepStrictEqual([res.error.message, res.error.code], ['operation failed (code EBUSY)', 'EBUSY'])
            assert.deepStrictEqual(tree(d), tree(d2))
        })

        add(`${p.name}: should resolve the same error as the synchronous mode for invalid paths, missing dependencies and a missing source`, async ({ dir }) => {
            let d = dir()
            let two = p.mk(dir()).length === 2
            let sets = [
                [pub, ['', 'b'], {}],
                [pub, [path.join(d, 'nope'), path.join(d, 'nope2')], {}],
                [pub, ['a\0b', 'b'], {}],
                [pub, ['.', '.'], {}],
                [core, [path.join(d, 'x'), path.join(d, 'y')], {}],
                [core, [path.join(d, 'x'), path.join(d, 'y')], { fs: {}, path }],
            ]
            let n = 0
            for (let [f, args, opt] of sets) {
                let as = two ? args : args.slice(0, 1)
                let r1 = f(...as, { ...opt })
                let pm = f(...as, { ...opt, useSync: false })
                assert.ok(isPm(pm))
                assert.deepStrictEqual(plain(await pm, d), plain(r1, d))
                n++
            }
            assert.strictEqual(n, 6)
        })

        add(`${p.name}: should take a useSync that is not exactly a boolean, or whose reading throws, as not given (synchronous), and warn once when opt.debug is true`, ({ dir }) => {
            let bads = ['false', 0, 1, Object(false), {}, []]
            for (let useSync of [...bads, null, undefined]) {
                let r = pub(...p.mk(dir()), { useSync })
                assert.deepStrictEqual([isPm(r), typeof r.success], [false, 'string'])
            }
            let o = Object.defineProperty({}, 'useSync', {
                enumerable: true,
                get: () => {
                    throw new Error('getter')
                },
            })
            assert.strictEqual(typeof pub(...p.mk(dir()), o).success, 'string')
            //S2: 繼承而來者不讀
            assert.strictEqual(typeof pub(...p.mk(dir()), Object.create({ useSync: false })).success, 'string')
            getOptReader.resetWarned()
            let logs = []
            for (let i = 0; i < 2; i++) {
                pub(...p.mk(dir()), { useSync: 'false', debug: true, funLog: (m) => logs.push(m) })
            }
            getOptReader.resetWarned()
            assert.deepStrictEqual(logs, [`[wsemi ${p.name}] invalid opt.useSync: must be a boolean, using default true`])
        })

        add(`${p.name}: should read opt.useSync exactly once, after the existing keys, and not read opt again after the call returns`, async ({ dir }) => {
            let d = dir()
            let args = p.mk(d)
            let reads = []
            let held = true
            let base = { fs: busyFs(p.op, () => held), path, retries: 2, useSync: false, funLog: null }
            let o = {}
            for (let k of Object.keys(base)) {
                Object.defineProperty(o, k, {
                    enumerable: true,
                    configurable: true,
                    get: () => {
                        reads.push(k)
                        return base[k]
                    },
                })
            }
            let pm = core(...args, o)
            let atCall = reads.slice()
            base.retries = 0
            base.fs = null
            held = false
            let r = await pm
            assert.strictEqual(typeof r.success, 'string')
            assert.deepStrictEqual(reads, atCall) //呼叫返回後不再讀取
            assert.deepStrictEqual([atCall.filter((k) => k === 'useSync').length, atCall.indexOf('useSync') > atCall.indexOf('funLog'), atCall.filter((k) => k === 'retries').length], [1, true, 1])
        })

        add(`${p.name}Core: should keep working on the entries under the working directory at the time of the call (R-FS-CWD-01), with messages keeping the given path`, async ({ dir }) => {
            //以可切換之工作目錄代替process.chdir: path.resolve與fs之相對路徑皆依cwd變數(切換工作目錄影響整個行程)
            let d1 = dir()
            let d2 = dir()
            let args = p.mk(d1).map((v) => path.relative(d1, v))
            p.mk(d2)
            let before2 = tree(d2)
            let cwd = d1
            let held = true
            let at = (v) => (path.isAbsolute(v) ? v : path.join(cwd, v))
            let vpath = { ...path, resolve: (...a) => path.resolve(cwd, ...a) }
            let b = busyFs(p.op, () => held)
            let vfs = { ...b }
            for (let m of ['lstatSync', 'statSync', 'readdirSync', 'mkdirSync', 'unlinkSync', 'rmSync', 'rmdirSync']) {
                vfs[m] = (v, ...a) => b[m](at(v), ...a)
            }
            for (let m of ['renameSync', 'copyFileSync']) {
                vfs[m] = (v, w, ...a) => b[m](at(v), at(w), ...a)
            }
            vfs.realpathSync = Object.assign((v) => fs.realpathSync(at(v)), { native: (v) => fs.realpathSync.native(at(v)) })
            let pm = core(...args, { fs: vfs, path: vpath, useSync: false })
            cwd = d2 //第1次嘗試已失敗, 等待期間切換至放有同名項目之另一資料夾
            held = false
            let r = await pm
            let d3 = dir()
            core(...p.mk(d3), { fs, path })
            assert.deepStrictEqual([r, tree(d1), tree(d2)], [{ success: 'done: ' + args[args.length - 1] }, tree(d3), before2])
        })

    }

    add(`fsCopyFolderSafeCore: with opt.overwrite, every step (backup, commit, restore, cleanup) should wait without blocking, and restore the old folder when the commit fails`, async ({ dir }) => {
        for (let useSync of [true, false]) {
            let d = dir()
            folder(d, 'a', 'NEW')
            folder(d, 'b', 'OLD')
            let rig = mkRig({ backup: { codes: ['EPERM'] }, commit: { always: 'EBUSY' }, restore: { codes: ['EACCES'] }, cleanup: { codes: ['ENOTEMPTY'] } })
            let pm = fn.fsCopyFolderSafeCore(path.join(d, 'a'), path.join(d, 'b'), { fs: rig.fs, path, overwrite: true, retries: 1, useSync, onTrace: rig.onTrace })
            assert.strictEqual(isPm(pm), !useSync)
            let r = await pm
            assert.deepStrictEqual([r.error.code, r.leftovers, rig.events.map(evOf), fs.readFileSync(path.join(d, 'b', 'x.txt'), 'utf8'), tmpsIn(d)], ['EBUSY', undefined, [
                'attempt:backup:1', 'retry:backup:2:50:EPERM', 'attempt:backup:2',
                'attempt:commit:1', 'retry:commit:2:50:EBUSY', 'attempt:commit:2',
                'attempt:restore:1', 'retry:restore:2:50:EACCES', 'attempt:restore:2',
                'attempt:cleanup:1', 'retry:cleanup:2:50:ENOTEMPTY', 'attempt:cleanup:2',
                'done:false:rename',
            ], 'OLD', []])
        }
    })

    add(`fsRenameFileSafeCore: without opt.overwrite, a file made at the new path during the wait (useSync false) should be kept and reported as existing`, async ({ dir }) => {
        let d = dir()
        let fpOld = file(d, 'a.txt', 'MINE')
        let fpNew = path.join(d, 'b.txt')
        let n = 0
        let r = await fn.fsRenameFileSafeCore(fpOld, fpNew, {
            fs: {
                ...fs,
                renameSync: (...a) => {
                    n++
                    if (n === 1) {
                        setImmediate(() => file(d, 'b.txt', 'OTHER')) //等待期間, 同一行程內之其他程式建立目標
                        throw mkErr('EBUSY')
                    }
                    return fs.renameSync(...a)
                },
            },
            path,
            useSync: false,
        })
        assert.deepStrictEqual([r.error.message, r.error.code, n], ['invalid fpNew: must not already exist', 'EEXIST', 1])
        assert.deepStrictEqual([fs.readFileSync(fpOld, 'utf8'), fs.readFileSync(fpNew, 'utf8')], ['MINE', 'OTHER'])
    })

    add(`fsRenameFileSafeCore: with opt.useBackupFallback, opt.backupName should receive the given path and the leftover list should name the absolute path`, async ({ dir }) => {
        let d = dir()
        file(d, 'a.txt', 'NEW')
        file(d, 'b.txt', 'OLD')
        let n = 0
        let got = []
        let cwdRel = path.relative(process.cwd(), d)
        let r = await fn.fsRenameFileSafeCore(path.join(cwdRel, 'a.txt'), path.join(cwdRel, 'b.txt'), {
            fs: {
                ...fs,
                renameSync: (...a) => {
                    n++
                    if (n === 1) {
                        throw mkErr('EPERM')
                    }
                    return fs.renameSync(...a)
                },
                unlinkSync: () => {
                    throw mkErr('EIO')
                },
            },
            path,
            overwrite: true,
            useBackupFallback: true,
            retries: 0,
            useSync: false,
            backupName: (v) => {
                got.push(v)
                return 'b.bak'
            },
        })
        assert.deepStrictEqual([r.success, got, r.leftovers.map((v) => [v.fp, v.error.code])], ['done: ' + path.join(cwdRel, 'b.txt'), [path.join(cwdRel, 'b.txt')], [[path.join(d, 'b.bak'), 'EIO']]])
        assert.deepStrictEqual([fs.readFileSync(path.join(d, 'b.txt'), 'utf8'), fs.readFileSync(path.join(d, 'b.bak'), 'utf8')], ['NEW', 'OLD'])
    })

    add(`fsCopyFileSafe: opt.expected should also be checked with useSync false, leaving the target unchanged and no temporary file`, async ({ dir }) => {
        let d = dir()
        let a = file(d, 'a.txt', 'NEW')
        let b = file(d, 'b.txt', 'OLD')
        let pm = fn.fsCopyFileSafe(a, b, { useSync: false, expected: { size: 4 } })
        assert.ok(isPm(pm))
        let r = await pm
        assert.deepStrictEqual([r.error.code, fs.readFileSync(b, 'utf8'), fs.readdirSync(d).sort()], ['E_SIZE_MISMATCH', 'OLD', ['a.txt', 'b.txt']])
        let r2 = await fn.fsCopyFileSafe(a, b, { useSync: false, expected: { size: 3 } })
        assert.deepStrictEqual([r2, fs.readFileSync(b, 'utf8')], [{ success: 'done: ' + b }, 'NEW'])
    })

    add(`fsDeleteFileSafe, fsDeleteFolderSafe: the confirmation after the delete should also wait without blocking (pending delete released by a timer)`, async ({ dir }) => {
        for (let p of PAIRS.slice(0, 2)) {
            let d = dir()
            let [fp] = p.mk(d)
            let dels = 0
            setTimeout(() => fs.rmSync(fp, { recursive: true }), 0)
            let r = await fn[p.name + 'Core'](fp, {
                fs: {
                    ...fs,
                    [p.op]: () => {
                        dels++
                    },
                },
                path,
                useSync: false,
            })
            assert.deepStrictEqual([r, dels, fs.existsSync(fp)], [{ success: 'done: ' + fp }, 1, false])
        }
    })

    for (let [name, args, want] of [
        ['fsDeleteFolderSafeCore', ['link/../data'], { intended: ['landing'], work: ['data', 'link'] }],
        ['fsCopyFileSafeCore', ['link/../data/x.txt', 'link/../y.txt'], { intended: ['data', 'landing', 'y.txt'], work: ['data', 'link'] }],
        ['fsRenameFolderSafeCore', ['link/../data', 'link/../new'], { intended: ['landing', 'new'], work: ['data', 'link'] }],
    ]) {
        add(`${name}: with a path object that has no sep, a '..' after a link should be left to the system in both modes (not on Windows)`, async ({ dir, skip }) => {
            if (process.platform === 'win32') {
                return skip()
            }
            let cwd = process.cwd()
            for (let useSync of [true, false]) {
                let d = fs.realpathSync(path.resolve(dir()))
                let [work, intended] = [path.join(d, 'work'), path.join(d, 'other')]
                for (let v of [work, intended]) {
                    fs.mkdirSync(path.join(v, 'data'), { recursive: true })
                    file(path.join(v, 'data'), 'x.txt', path.basename(v))
                }
                fs.mkdirSync(path.join(intended, 'landing'))
                fs.symlinkSync(path.join(intended, 'landing'), path.join(work, 'link'))
                process.chdir(work)
                let r = null
                try {
                    r = await fn[name](...args, { fs, path: { ...path, sep: undefined }, useSync })
                }
                finally {
                    process.chdir(cwd)
                }
                assert.deepStrictEqual([useSync, r, { intended: fs.readdirSync(intended).sort(), work: fs.readdirSync(work).sort() }], [useSync, { success: 'done: ' + args[args.length - 1] }, want])
                assert.strictEqual(fs.readFileSync(path.join(work, 'data', 'x.txt'), 'utf8'), 'work')
            }
        })
    }

    return cases
}


export default casesOf
