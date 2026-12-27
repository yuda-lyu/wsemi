import fs from 'fs'
import os from 'os'
import path from 'path'
import assert from 'assert'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import fsTask from '../src/fsTask.mjs'
import fsEvem from '../src/fsEvem.mjs'
import { traceRec } from './tools/timeKit.mjs'
import { nativeErr, faultRealFs } from './tools/fsFaultKit.mjs'
import { makeLink } from './tools/linkSandbox.mjs'

let __dirname = path.dirname(fileURLToPath(import.meta.url))


//規格: fsTask、fsEvem之JSDoc; 規則帳本R-FS-RECORD-01(ws725b): 紀錄檔與事件檔之讀寫失敗一律回報(固定訊息、系統錯誤碼設code), 回報形態同fsTaskCp
describe(`fsTask、fsEvem 紀錄檔與事件檔讀寫失敗之回報(R-FS-RECORD-01)`, function() {

    let root = path.join(__dirname, '_tmp', 'fsTaskRecordFail')
    let n = 0
    let mk = () => {
        n++
        let d = path.join(root, `c${n}`)
        fs.mkdirSync(path.join(d, 'watch'), { recursive: true })
        fs.mkdirSync(path.join(d, 'st'), { recursive: true })
        return d
    }
    let rmRoot = async () => {
        let rr = path.resolve(root)
        assert.ok(rr.endsWith(`${path.sep}test${path.sep}_tmp${path.sep}fsTaskRecordFail`))
        for (let i = 0; i < 30; i++) {
            try {
                fs.rmSync(rr, { recursive: true, force: true })
            }
            catch (err) {}
            if (!fs.existsSync(rr)) {
                return
            }
            await new Promise((resolve) => setTimeout(resolve, 100))
        }
        assert.ok(!fs.existsSync(rr), 'fixture root not removed')
    }
    before(rmRoot)
    after(rmRoot)

    let thrownBy = (fn) => {
        try {
            fn()
        }
        catch (err) {
            return err
        }
        return null
    }

    //denyRead, 使檔案無法讀取內容(Windows以icacls拒絕本使用者之讀取資料, 其他平台chmod 000); 回傳還原函數(須於清除前呼叫)
    let denyRead = (fp) => {
        if (process.platform === 'win32') {
            let user = os.userInfo().username
            let r = spawnSync('icacls', [fp, '/deny', `${user}:(RD)`], { windowsHide: true })
            assert.strict.strictEqual(r.status, 0, 'precondition: icacls deny')
            return () => {
                spawnSync('icacls', [fp, '/remove:d', user], { windowsHide: true })
            }
        }
        fs.chmodSync(fp, 0o000)
        return () => {
            fs.chmodSync(fp, 0o644)
        }
    }

    //readOnly, 使檔案無法被更名取代(Windows之唯讀屬性; 其他平台改使其所在資料夾不可寫), 回傳還原函數
    let readOnly = (fp) => {
        if (process.platform === 'win32') {
            fs.chmodSync(fp, 0o444)
            return () => {
                fs.chmodSync(fp, 0o666)
            }
        }
        let fd = path.dirname(fp)
        fs.chmodSync(fd, 0o555)
        return () => {
            fs.chmodSync(fd, 0o755)
        }
    }

    describe(`fsTask`, function() {

        //規格: opt.fdStorage之JSDoc; 不能建立或使用者於建構時同步拋出固定訊息, code取自原因
        let msgStorage = 'fsTask: opt.fdStorage can not be created or used as a folder'
        for (let [title, code, prep] of [
            ['is a file', 'ENOTDIR', (d) => {
                fs.writeFileSync(path.join(d, 'x'), 'keep')
                return path.join(d, 'x')
            }],
            ['is below a file', 'ENOTDIR', (d) => {
                fs.writeFileSync(path.join(d, 'x'), 'keep')
                return path.join(d, 'x', 'st')
            }],
            ['has a folder at fpHash.json', 'EISDIR', (d) => {
                fs.mkdirSync(path.join(d, 'st', 'fpHash.json'))
                return path.join(d, 'st')
            }],
            ['has a folder at fpResult.json', 'EISDIR', (d) => {
                fs.mkdirSync(path.join(d, 'st', 'fpResult.json'))
                return path.join(d, 'st')
            }],
        ]) {
            it(`should throw a fixed message with code ${code} and start no timer when opt.fdStorage ${title}`, function() {
                let d = mk()
                let fdStorage = prep(d)
                let orig = globalThis.setInterval
                let nTimer = 0
                globalThis.setInterval = (...a) => {
                    nTimer++
                    return orig(...a)
                }
                let err = null
                try {
                    err = thrownBy(() => fsTask(path.join(d, 'watch'), { fdStorage }).clear())
                }
                finally {
                    globalThis.setInterval = orig
                }
                assert.ok(err instanceof Error, 'must throw')
                assert.strict.deepStrictEqual([err.message, err.code, nTimer], [msgStorage, code, 0])
                if (fs.existsSync(path.join(d, 'x'))) {
                    assert.strict.strictEqual(fs.readFileSync(path.join(d, 'x'), 'utf8'), 'keep') //占用之檔不變
                }
            })
        }

        for (let [title, rel, methods] of [
            ['the state of opt.fdStorage', 'st', ['lstatSync', 'statSync']],
            ['the state of fpHash.json', 'st/fpHash.json', ['lstatSync', 'statSync']],
            ['the state of fpResult.json', 'st/fpResult.json', ['lstatSync', 'statSync']],
        ]) {
            it(`should throw a fixed message with the system code when ${title} can not be read`, function() {
                let d = mk()
                for (let fn of ['fpHash.json', 'fpResult.json']) {
                    fs.writeFileSync(path.join(d, 'st', fn), '{}')
                }
                let run = () => fsTask(path.join(d, 'watch'), { fdStorage: path.join(d, 'st'), timeInterval: 100000 }).clear()
                let bad = path.join(d, ...rel.split('/'))
                for (let code of ['EPERM', 'EBUSY']) {
                    let hits = 0
                    let restore = faultRealFs(methods, (name, p) => {
                        if (p !== bad) {
                            return null
                        }
                        hits++
                        return nativeErr(code, p)
                    })
                    let err = null
                    try {
                        err = thrownBy(run)
                    }
                    finally {
                        restore()
                    }
                    assert.ok(err instanceof Error, 'must throw')
                    assert.strict.deepStrictEqual([err.message, err.code, hits > 0], [msgStorage, code, true])
                }
                assert.strict.strictEqual(thrownBy(run), null) //對照: 還原後不拋錯
            })
        }

        it(`should accept opt.fdStorage that is a link to a folder`, function() {
            let d = mk()
            makeLink(path.join(d, 'st'), path.join(d, 'lk'))
            let ev = fsTask(path.join(d, 'watch'), { fdStorage: path.join(d, 'lk'), timeInterval: 100000 })
            try {
                ev.setResult('a', 'h', [{ type: 'file', path: 'p' }])
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(fs.readdirSync(path.join(d, 'st')), ['fpResult.json'])
            fs.unlinkSync(path.join(d, 'lk'))
        })

        it(`should report error { fun: 'readHash' } with code EISDIR and dispatch nothing when fpHash.json becomes a folder`, async function() {
            this.timeout(60000)
            let d = mk()
            fs.writeFileSync(path.join(d, 'watch', 'a.txt'), 'A')
            let tr = traceRec({ guard: 40000 })
            let ev = fsTask(path.join(d, 'watch'), { fdStorage: path.join(d, 'st'), timeInterval: 40, onTrace: tr.on })
            fs.mkdirSync(path.join(d, 'st', 'fpHash.json')) //建立後紀錄檔之位置被資料夾占用
            let errs = []
            let changes = []
            ev.on('error', (m) => errs.push(m))
            ev.on('change', (msg) => {
                changes.push(msg.type)
                msg.pm.resolve()
            })
            try {
                await tr.wait((e) => e.type === 'fail', 0, 2) //第2個fail: 正確者為下一輪之讀取失敗; 讀取失敗後未結束本輪者為其後之掃描錯誤(本輪仍在進行時下一輪不起跑)
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(changes, [])
            assert.ok(errs.length >= 2)
            assert.strict.strictEqual(errs[0].fun, 'readHash')
            assert.strict.strictEqual(errs[1].fun, 'readHash')
            assert.strict.strictEqual(errs[0].msg.message, 'failed to read task record')
            assert.strict.strictEqual(errs[0].msg.code, 'EISDIR')
            assert.ok(!errs[0].msg.message.includes(d))
            assert.ok(!tr.events.some((e) => e.type === 'scan' && e.phase === 'end'), 'the round stops right after the failed read') //讀取失敗即止, 不續算雜湊
            assert.ok(tr.events.filter((e) => e.type === 'fail').every((e) => e.fun === 'readHash'))
        })

        it(`should report error { fun: 'writeHash' } and not notify record when fpHash.json can not be written after the task succeeded`, async function() {
            this.timeout(60000)
            let d = mk()
            fs.writeFileSync(path.join(d, 'watch', 'a.txt'), 'A')
            let tr = traceRec({ guard: 40000 })
            let ev = fsTask(path.join(d, 'watch'), { fdStorage: path.join(d, 'st'), timeInterval: 40, onTrace: tr.on })
            let errs = []
            let changes = []
            ev.on('error', (m) => errs.push(m))
            ev.on('change', (msg) => {
                changes.push(msg.type)
                fs.mkdirSync(path.join(d, 'st', 'fpHash.json')) //任務期間紀錄檔之位置被占用
                msg.pm.resolve()
            })
            try {
                await tr.wait((e) => e.type === 'fail' && e.fun === 'writeHash')
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(changes, ['add'])
            assert.strict.strictEqual(errs[0].fun, 'writeHash')
            assert.strict.strictEqual(errs[0].msg.message, 'failed to write task record')
            //R-FS-RECORD-01規則3: 原錯誤帶code者照設; 紀錄檔之位置為資料夾時, 原子寫入於建暫存檔前即以種類拒收, 代碼為EISDIR(R-FS-STATEERR-01)
            //  系統錯誤之code照設, 由下方「fpResult.json can not be replaced」之案(唯讀檔之取代失敗)守住
            assert.strict.strictEqual(errs[0].msg.code, 'EISDIR')
            assert.ok(!tr.events.some((e) => e.type === 'record'))
        })

        it(`should give the failure to console.error (fixed label and safe summary) when there is no error listener`, async function() {
            this.timeout(60000)
            let d = mk()
            let tr = traceRec({ guard: 40000 })
            let logs = []
            let orig = console.error
            console.error = (...a) => logs.push(a)
            let ev = null
            try {
                ev = fsTask(path.join(d, 'watch'), { fdStorage: path.join(d, 'st'), timeInterval: 40, onTrace: tr.on })
                fs.mkdirSync(path.join(d, 'st', 'fpHash.json'))
                await tr.wait((e) => e.type === 'fail')
            }
            finally {
                if (ev) {
                    ev.clear()
                }
                console.error = orig
            }
            assert.ok(logs.length >= 1)
            assert.strict.strictEqual(logs[0][0], '[wsemi fsTask] can not read task record')
            assert.ok(!JSON.stringify(logs[0]).includes('fpHash'))
        })

        it(`should throw 'failed to read task result record' with code EISDIR from getResult, setResult and getAndEliminateResult when fpResult.json is a folder`, function() {
            let d = mk()
            let ev = fsTask(path.join(d, 'watch'), { fdStorage: path.join(d, 'st'), timeInterval: 100000 })
            try {
                fs.mkdirSync(path.join(d, 'st', 'fpResult.json'))
                for (let fn of [() => ev.getResult('a', 'h'), () => ev.setResult('a', 'h', []), () => ev.getAndEliminateResult('a', 'h')]) {
                    let err = thrownBy(fn)
                    assert.ok(err instanceof Error, 'must throw')
                    assert.strict.strictEqual(err.message, 'failed to read task result record')
                    assert.strict.strictEqual(err.code, 'EISDIR')
                }
            }
            finally {
                ev.clear()
            }
        })

        it(`should throw 'failed to write task result record' from setResult and getAndEliminateResult when fpResult.json can not be replaced`, function() {
            let d = mk()
            let ev = fsTask(path.join(d, 'watch'), { fdStorage: path.join(d, 'st'), timeInterval: 100000 })
            let fp = path.join(d, 'st', 'fpResult.json')
            fs.writeFileSync(fp, JSON.stringify({ 'a|h': [{ type: 'file', path: 'x' }] }))
            let restore = readOnly(fp)
            try {
                for (let fn of [() => ev.setResult('b', 'h', []), () => ev.getAndEliminateResult('a', 'h')]) {
                    let err = thrownBy(fn)
                    assert.ok(err instanceof Error, 'must throw')
                    assert.strict.strictEqual(err.message, 'failed to write task result record')
                    assert.ok(typeof err.code === 'string', 'code')
                }
                assert.strict.deepStrictEqual(ev.getResult('a', 'h'), [{ type: 'file', path: 'x' }]) //讀取仍可
            }
            finally {
                restore()
                ev.clear()
            }
            assert.strict.deepStrictEqual(JSON.parse(fs.readFileSync(fp, 'utf8')), { 'a|h': [{ type: 'file', path: 'x' }] })
        })

        it(`should keep results with keys literally (control: set, get and take back; keys with '.' are not lodash paths)`, function() {
            let d = mk()
            let ev = fsTask(path.join(d, 'watch'), { fdStorage: path.join(d, 'st'), timeInterval: 100000 })
            try {
                assert.strict.deepStrictEqual(ev.getResult('a.b', 'c'), [])
                ev.setResult('a.b', 'c', [{ type: 'file', path: 'p' }])
                assert.strict.deepStrictEqual(ev.getResult('a.b', 'c'), [{ type: 'file', path: 'p' }])
                assert.strict.deepStrictEqual(ev.getAndEliminateResult('a.b', 'c'), [{ type: 'file', path: 'p' }])
                assert.strict.deepStrictEqual(ev.getResult('a.b', 'c'), [])
                assert.strict.deepStrictEqual(fs.readdirSync(path.join(d, 'st')).sort(), ['fpResult.json']) //原子寫入不殘留暫存檔
            }
            finally {
                ev.clear()
            }
        })

    })

    describe(`fsEvem 收取端`, function() {

        it(`should emit error { fun: 'readEvent', name, msg } with a system code and not dispatch the event when the event file can not be read`, async function() {
            this.timeout(60000)
            let d = mk()
            let fd = path.join(d, 'ev')
            let tr = traceRec({ guard: 40000 })
            let ev = fsEvem({ fd, timeInterval: 20, onTrace: tr.on })
            let errs = []
            let got = []
            let restore = () => {}
            ev.on('error', (m) => errs.push(m))
            ev.on('e1', (pkg) => got.push(pkg))
            try {
                await tr.wait((e) => e.type === 'ready')
                ev.emit('e1', { x: 1 })
                restore = denyRead(path.join(fd, 'e1')) //寫出後、監看送達之前使其無法讀取(同步, 監看之回呼尚未執行)
                await tr.wait((e) => e.type === 'fail' || e.type === 'emit')
            }
            finally {
                restore()
                ev.clear()
            }
            assert.strict.deepStrictEqual(got, [])
            assert.ok(errs.length >= 1)
            assert.strict.strictEqual(errs[0].fun, 'readEvent')
            assert.strict.strictEqual(errs[0].name, 'e1')
            assert.ok(errs[0].msg instanceof Error)
            assert.strict.strictEqual(errs[0].msg.message, 'failed to read event file')
            assert.ok(['EPERM', 'EACCES'].includes(errs[0].msg.code), `code=${errs[0].msg.code}`)
            assert.ok(tr.events.some((e) => e.type === 'fail' && e.fun === 'readEvent' && e.evName === 'e1'))
            assert.ok(!fs.existsSync(path.join(fd, 'error')), 'error event must not be written as an event file')
        })

        it(`should give the failure to opt.funLog (fixed label, safe summary) when there is no error listener`, async function() {
            this.timeout(60000)
            let d = mk()
            let fd = path.join(d, 'ev')
            let tr = traceRec({ guard: 40000 })
            let logs = []
            let ev = fsEvem({ fd, timeInterval: 20, onTrace: tr.on, funLog: (label, safe) => logs.push({ label, safe }) })
            let restore = () => {}
            try {
                await tr.wait((e) => e.type === 'ready')
                ev.emit('e3', { z: 3 })
                restore = denyRead(path.join(fd, 'e3'))
                await tr.wait((e) => e.type === 'fail' || e.type === 'emit')
            }
            finally {
                restore()
                ev.clear()
            }
            assert.ok(logs.length >= 1)
            assert.strict.strictEqual(logs[0].label, '[wsemi fsEvem] can not read event file')
            assert.strict.strictEqual(logs[0].safe.errType, 'Error')
            assert.ok(['EPERM', 'EACCES'].includes(logs[0].safe.errCode), `errCode=${logs[0].safe.errCode}`)
        })

        //R-DIAG-01、R-FS-RECORD-01: 派發error事件時error監聽者自身拋錯(或回傳之Promise被拒), 仍須經診斷出口通報一次; 有funLog者只交funLog
        //  派發經evEmitCore, 其診斷出口由fsEvem以第6引數傳入: 漏傳時通報之拋錯被隔離, console與funLog皆收不到而無跡可循
        for (let [label, useFunLog, listener] of [
            ['console.error when the error listener throws', false, () => {
                throw new RangeError('SECRET-L')
            }],
            ['opt.funLog only when the error listener throws', true, () => {
                throw new RangeError('SECRET-L')
            }],
            ['console.error when the error listener returns a rejected promise', false, () => Promise.reject(new RangeError('SECRET-L'))],
        ]) {
            it(`should report once to ${label} while handling an unreadable event file`, async function() {
                this.timeout(60000)
                let d = mk()
                let fd = path.join(d, 'ev')
                let tr = traceRec({ guard: 40000 })
                let logs = [] //console.error之引數
                let funLogs = [] //funLog之label與安全摘要
                let calls = []
                let orig = console.error
                let restore = () => {}
                let ev = null
                console.error = (...a) => logs.push(a)
                try {
                    let opt = { fd, timeInterval: 20, onTrace: tr.on }
                    if (useFunLog) {
                        opt.funLog = (lb, safe) => funLogs.push([lb, safe])
                    }
                    ev = fsEvem(opt)
                    ev.on('error', (m) => {
                        calls.push(m.fun)
                        return listener()
                    })
                    await tr.wait((e) => e.type === 'ready')
                    ev.emit('e4', { w: 4 })
                    restore = denyRead(path.join(fd, 'e4'))
                    await tr.wait((e) => e.type === 'fail' || e.type === 'emit')
                    await new Promise((resolve) => setImmediate(resolve)) //被拒者之通報於微任務執行
                }
                finally {
                    restore()
                    if (ev) {
                        ev.clear()
                    }
                    console.error = orig
                }
                let want = calls.map(() => ['[wsemi fsEvem] listener threw', { errType: 'RangeError' }])
                assert.ok(calls.length >= 1 && calls.every((v) => v === 'readEvent'), 'precondition: the error listener is called for the failed read')
                assert.strict.deepStrictEqual(useFunLog ? funLogs : logs, want) //每次派發恰通報一次, 摘要不含訊息
                assert.strict.deepStrictEqual(useFunLog ? logs : funLogs, [])
            })
        }

        it(`should dispatch a readable event normally (control)`, async function() {
            this.timeout(60000)
            let d = mk()
            let fd = path.join(d, 'ev')
            let tr = traceRec({ guard: 40000 })
            let ev = fsEvem({ fd, timeInterval: 20, onTrace: tr.on })
            let errs = []
            let got = []
            ev.on('error', (m) => errs.push(m))
            ev.on('e2', (pkg) => got.push(pkg))
            try {
                await tr.wait((e) => e.type === 'ready')
                ev.emit('e2', { y: 2 })
                await tr.wait((e) => e.type === 'fail' || e.type === 'emit')
            }
            finally {
                ev.clear()
            }
            assert.strict.deepStrictEqual(errs, [])
            assert.strict.deepStrictEqual(got, [{ y: 2 }])
        })

    })

})
