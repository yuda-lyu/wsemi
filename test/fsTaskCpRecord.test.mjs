import fs from 'fs'
import assert from 'assert'
import { fileURLToPath } from 'url'
import { dirname, join, resolve, sep } from 'path'
import fsTaskCp from '../src/fsTaskCp.mjs'
import { traceRec } from './tools/timeKit.mjs'
import { nativeErr, faultRealFs } from './tools/fsFaultKit.mjs'

let __dirname = dirname(fileURLToPath(import.meta.url))


//規格: fsTaskCp之JSDoc(紀錄檔之讀寫失敗一律回報不靜默、鍵表為無原型物件); 規則帳本R-FS-RECORD-01
describe(`fsTaskCp 紀錄檔讀寫失敗之回報與鍵表(R-FS-RECORD-01)`, function() {

    let root = join(__dirname, '_tmp', 'fsTaskCpRecord')
    let n = 0
    let mkCase = () => {
        n++
        let d = join(root, `c${n}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }

    let rmRoot = async () => {
        let rr = resolve(root)
        assert.ok(rr.endsWith(`${sep}test${sep}_tmp${sep}fsTaskCpRecord`), `unexpected fixture root: ${rr}`)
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
        assert.ok(!fs.existsSync(rr), `fixture root not removed: ${rr}`)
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

    describe(`建立時: 紀錄資料夾無法建立或使用即同步拋錯`, function() {

        it(`should throw 'fsTaskCp: fdSrc can not be created or used as a folder' when fdSrc is occupied by a file`, function() {
            let d = mkCase()
            fs.writeFileSync(join(d, 'src'), 'occupied')
            let err = thrownBy(() => fsTaskCp(join(d, 'src'), join(d, 'tar')))
            assert.ok(err instanceof Error, 'must throw')
            assert.strict.strictEqual(err.message, 'fsTaskCp: fdSrc can not be created or used as a folder')
            assert.strict.strictEqual(err.code, 'ENOTDIR')
            assert.ok(!err.message.includes(d))
            assert.strict.strictEqual(fs.readFileSync(join(d, 'src'), 'utf8'), 'occupied') //占用之檔不變
        })

        it(`should throw 'fsTaskCp: fdTar can not be created or used as a folder' when fdTar is occupied by a file`, function() {
            let d = mkCase()
            fs.writeFileSync(join(d, 'tar'), 'occupied')
            let err = thrownBy(() => fsTaskCp(join(d, 'src'), join(d, 'tar')))
            assert.ok(err instanceof Error, 'must throw')
            assert.strict.strictEqual(err.message, 'fsTaskCp: fdTar can not be created or used as a folder')
            assert.strict.strictEqual(err.code, 'ENOTDIR')
        })

        it(`should throw with code ENOTDIR when the parent of fdSrc is a file`, function() {
            let d = mkCase()
            fs.writeFileSync(join(d, 'f'), 'x')
            let err = thrownBy(() => fsTaskCp(join(d, 'f', 'src'), join(d, 'tar')))
            assert.ok(err instanceof Error, 'must throw')
            assert.strict.strictEqual(err.message, 'fsTaskCp: fdSrc can not be created or used as a folder')
            assert.strict.strictEqual(err.code, 'ENOTDIR')
        })

        it(`should throw with code EISDIR when fpHash.json in fdSrc or fdTar is a folder`, function() {
            for (let side of ['Src', 'Tar']) {
                let d = mkCase()
                fs.mkdirSync(join(d, side, 'fpHash.json'), { recursive: true })
                let err = thrownBy(() => fsTaskCp(join(d, 'Src'), join(d, 'Tar')))
                assert.ok(err instanceof Error, 'must throw')
                assert.strict.deepStrictEqual([err.message, err.code], [`fsTaskCp: fd${side} can not be created or used as a folder`, 'EISDIR'])
            }
        })

        it(`should throw with the system code when the state of fdSrc, fdTar or a fpHash.json in them can not be read`, function() {
            let d = mkCase()
            for (let side of ['Src', 'Tar']) {
                fs.mkdirSync(join(d, side))
                fs.writeFileSync(join(d, side, 'fpHash.json'), '{}')
            }
            for (let [side, bad] of [['Src', join(d, 'Src')], ['Tar', join(d, 'Tar')], ['Src', join(d, 'Src', 'fpHash.json')], ['Tar', join(d, 'Tar', 'fpHash.json')]]) {
                let hits = 0
                let restore = faultRealFs(['lstatSync', 'statSync'], (name, p) => {
                    if (p !== bad) {
                        return null
                    }
                    hits++
                    return nativeErr('EPERM', p)
                })
                let err = null
                try {
                    err = thrownBy(() => fsTaskCp(join(d, 'Src'), join(d, 'Tar')))
                }
                finally {
                    restore()
                }
                assert.ok(err instanceof Error, 'must throw')
                assert.strict.deepStrictEqual([err.message, err.code, hits > 0], [`fsTaskCp: fd${side} can not be created or used as a folder`, 'EPERM', true])
            }
            assert.strict.strictEqual(thrownBy(() => fsTaskCp(join(d, 'Src'), join(d, 'Tar'))), null) //對照: 還原後不拋錯
        })

        it(`should use fdTar equal to fdSrc (only buildSrc used) as before`, function() {
            let d = mkCase()
            let ev = fsTaskCp(join(d, 'src'), join(d, 'src')).buildSrc()
            ev.set('a', 'h1')
            assert.strict.strictEqual(ev.get('a'), 'h1')
        })

    })

    describe(`執行時: 兩端之set、get、remove、readKp、writeKp讀寫失敗即拋錯`, function() {

        for (let side of ['buildSrc', 'buildTar']) {

            it(`${side}: should throw 'failed to read task record' with code EISDIR, not emit set or remove, when fpHash.json becomes a folder`, function() {
                let d = mkCase()
                let otk = fsTaskCp(join(d, 'src'), join(d, 'tar'))
                let ev = otk[side]()
                try {
                    let fd = join(d, side === 'buildSrc' ? 'src' : 'tar')
                    fs.mkdirSync(join(fd, 'fpHash.json'))
                    let emitted = []
                    ev.on('set', (m) => emitted.push(m))
                    ev.on('remove', (m) => emitted.push(m))
                    for (let fn of [() => ev.set('a', 'h1'), () => ev.get('a'), () => ev.remove('a'), () => ev.readKp()]) {
                        let err = thrownBy(fn)
                        assert.ok(err instanceof Error, 'must throw')
                        assert.strict.strictEqual(err.message, 'failed to read task record')
                        assert.strict.strictEqual(err.code, 'EISDIR')
                        assert.ok(!err.message.includes(d))
                    }
                    let errW = thrownBy(() => ev.writeKp({ a: 'h1' }))
                    assert.ok(errW instanceof Error, 'writeKp must throw')
                    assert.strict.strictEqual(errW.message, 'failed to write task record')
                    assert.strict.strictEqual(errW.code, 'EISDIR') //紀錄檔位置為資料夾時, 原子寫入於建暫存檔前即以種類拒收, 代碼為EISDIR(R-FS-STATEERR-01)
                    assert.strict.deepStrictEqual(emitted, [])
                }
                finally {
                    if (ev.clear) {
                        ev.clear()
                    }
                }
            })

        }

        it(`should throw 'invalid task record: must be a JSON object' when the record is not a JSON object (null, array, empty, broken, string, number)`, function() {
            for (let raw of ['null', '[]', '[1]', '', 'xx', '{"a":', '"s"', '1', 'true']) {
                let d = mkCase()
                let ev = fsTaskCp(join(d, 'src'), join(d, 'tar')).buildSrc()
                fs.writeFileSync(join(d, 'src', 'fpHash.json'), raw)
                for (let fn of [() => ev.readKp(), () => ev.get('a'), () => ev.set('a', 'h'), () => ev.remove('a')]) {
                    let err = thrownBy(fn)
                    assert.ok(err instanceof Error, `must throw for ${JSON.stringify(raw)}`)
                    assert.strict.strictEqual(err.message, 'invalid task record: must be a JSON object')
                }
                assert.strict.strictEqual(fs.readFileSync(join(d, 'src', 'fpHash.json'), 'utf8'), raw) //不覆寫
            }
        })

        it(`should skip exactly one BOM at the start of the record and write it back without BOM`, function() {
            let d = mkCase()
            let ev = fsTaskCp(join(d, 'src'), join(d, 'tar')).buildSrc()
            let fp = join(d, 'src', 'fpHash.json')
            let bom = String.fromCharCode(0xfeff)
            fs.writeFileSync(fp, `${bom}{"a":"h1","${bom}b":"${bom}h2"}`)
            assert.strict.strictEqual(fs.readFileSync(fp)[0], 0xef) //夾具確有BOM
            assert.strict.strictEqual(ev.get('a'), 'h1')
            assert.strict.strictEqual(ev.get(`${bom}b`), `${bom}h2`) //其他位置之U+FEFF照留
            ev.set('c', 'h3')
            assert.strict.strictEqual(fs.readFileSync(fp, 'utf8'), `{"a":"h1","${bom}b":"${bom}h2","c":"h3"}`)
            for (let raw of [`${bom}${bom}{"a":"h1"}`, bom, `{"a":"h1"}${bom}`, ` ${bom}{"a":"h1"}`, `${bom}[]`, `${bom}null`]) {
                fs.writeFileSync(fp, raw)
                let err = thrownBy(() => ev.readKp())
                assert.ok(err instanceof Error, `must throw for ${JSON.stringify(raw)}`)
                assert.strict.strictEqual(err.message, 'invalid task record: must be a JSON object')
                assert.strict.strictEqual(fs.readFileSync(fp, 'utf8'), raw)
            }
        })

        it(`should treat a missing record (ENOENT) as an empty record`, function() {
            let d = mkCase()
            let ev = fsTaskCp(join(d, 'src'), join(d, 'tar')).buildSrc()
            assert.strict.deepStrictEqual(Object.keys(ev.readKp()), [])
            assert.strict.strictEqual(ev.get('a'), '')
            ev.remove('a')
            ev.set('a', 'h1')
            fs.rmSync(join(d, 'src'), { recursive: true, force: true }) //紀錄資料夾於執行時被刪
            assert.strict.strictEqual(ev.get('a'), '')
            ev.set('b', 'h2') //原子寫入建立上層
            assert.strict.strictEqual(ev.get('b'), 'h2')
        })

        it(`should throw 'invalid kp: must be an object' for writeKp of a non-object and leave the record unchanged`, function() {
            let d = mkCase()
            let ev = fsTaskCp(join(d, 'src'), join(d, 'tar')).buildSrc()
            ev.set('a', 'h1')
            let before = fs.readFileSync(join(d, 'src', 'fpHash.json'), 'utf8')
            for (let kp of [null, undefined, [], ['a'], 'x', 1, true]) {
                let err = thrownBy(() => ev.writeKp(kp))
                assert.ok(err instanceof Error)
                assert.strict.strictEqual(err.message, 'invalid kp: must be an object')
            }
            assert.strict.strictEqual(fs.readFileSync(join(d, 'src', 'fpHash.json'), 'utf8'), before)
        })

        it(`should write atomically (no temporary file left in the record folder after many writes)`, function() {
            let d = mkCase()
            let ev = fsTaskCp(join(d, 'src'), join(d, 'tar')).buildSrc()
            for (let i = 0; i < 20; i++) {
                ev.set(`k${i}`, `h${i}`)
            }
            assert.strict.deepStrictEqual(fs.readdirSync(join(d, 'src')), ['fpHash.json'])
            assert.strict.strictEqual(Object.keys(JSON.parse(fs.readFileSync(join(d, 'src', 'fpHash.json'), 'utf8'))).length, 20)
        })

    })

    describe(`鍵表為無原型物件: __proto__等鍵照字面儲存與取得`, function() {

        let keys = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'a.b', 'a[0]', 'a.b.c', 'length', '0']
        it(`should store, get and remove the keys ${JSON.stringify(keys)} literally`, function() {
            let d = mkCase()
            let ev = fsTaskCp(join(d, 'src'), join(d, 'tar')).buildSrc()
            for (let k of keys) {
                assert.strict.strictEqual(ev.get(k), '', `get of missing ${k}`) //前版經lodash get, 'constructor'等取得繼承之函數
            }
            keys.forEach((k, i) => {
                ev.set(k, `h${i}`)
            })
            keys.forEach((k, i) => {
                assert.strict.strictEqual(ev.get(k), `h${i}`, `get ${k}`)
            })
            let kp = ev.readKp()
            assert.strict.strictEqual(Object.getPrototypeOf(kp), null)
            assert.strict.deepStrictEqual(Object.keys(kp).sort(), [...keys].sort())
            assert.strict.strictEqual(Object.prototype.hasOwnProperty.call(kp, '__proto__'), true)
            assert.strict.strictEqual(Object.getOwnPropertyDescriptor(kp, '__proto__').value, 'h0')
            let onDisk = JSON.parse(fs.readFileSync(join(d, 'src', 'fpHash.json'), 'utf8'))
            assert.strict.strictEqual(Object.prototype.hasOwnProperty.call(onDisk, '__proto__'), true) //JSON.parse之__proto__為自有鍵
            ev.remove('__proto__')
            assert.strict.strictEqual(ev.get('__proto__'), '')
            assert.strict.strictEqual(ev.get('constructor'), 'h1')
        })

        it(`should keep __proto__ through writeKp and readKp`, function() {
            let d = mkCase()
            let ev = fsTaskCp(join(d, 'src'), join(d, 'tar')).buildSrc()
            let kp = JSON.parse('{"__proto__":"hp","a":"ha"}')
            ev.writeKp(kp)
            let r = ev.readKp()
            assert.strict.deepStrictEqual(Object.keys(r).sort(), ['__proto__', 'a'])
            assert.strict.strictEqual(ev.get('__proto__'), 'hp')
        })

    })

    describe(`偵測端: 偵測時讀取失敗與任務成功後寫入失敗以error事件或診斷輸出回報`, function() {

        //runTar, 建立兩端, 以writeKp寫來源端紀錄觸發偵測; prep於建立後、寫來源前執行; onChange為change監聽(可不給)
        let runTar = async ({ prep, onChange, listenError = true, funLog = null, srcKp = { 'a.txt': 'h1' }, until = (e) => e.type === 'fail' || e.type === 'record' }) => {
            let d = mkCase()
            let tr = traceRec({ guard: 40000 })
            let opt = { onTrace: tr.on }
            if (funLog) {
                opt.funLog = funLog
            }
            let otk = fsTaskCp(join(d, 'src'), join(d, 'tar'), opt)
            let evS = otk.buildSrc()
            let evT = otk.buildTar()
            let errs = []
            let changes = []
            if (listenError) {
                evT.on('error', (m) => errs.push(m))
            }
            evT.on('change', (msg) => {
                changes.push(msg)
                if (onChange) {
                    onChange(msg, d)
                }
            })
            try {
                if (prep) {
                    prep(d)
                }
                evS.writeKp(srcKp)
                await tr.wait(until)
            }
            finally {
                evT.clear()
            }
            return { d, tr, errs, changes }
        }

        it(`should emit error { fun: 'readKp', msg } and not dispatch change when the tar record is not a JSON object`, async function() {
            this.timeout(60000)
            let { tr, errs, changes } = await runTar({
                prep: (d) => fs.writeFileSync(join(d, 'tar', 'fpHash.json'), 'null'),
            })
            assert.strict.strictEqual(changes.length, 0)
            assert.strict.strictEqual(errs.length, 1)
            assert.strict.strictEqual(errs[0].fun, 'readKp')
            assert.ok(errs[0].msg instanceof Error)
            assert.strict.strictEqual(errs[0].msg.message, 'invalid task record: must be a JSON object')
            assert.ok(tr.events.some((e) => e.type === 'fail' && e.fun === 'readKp'))
            assert.ok(!tr.events.some((e) => e.type === 'emit'))
        })

        it(`should emit error { fun: 'readKp' } with code EISDIR when the tar record becomes a folder`, async function() {
            this.timeout(60000)
            let { errs, changes } = await runTar({
                prep: (d) => fs.mkdirSync(join(d, 'tar', 'fpHash.json')),
            })
            assert.strict.strictEqual(changes.length, 0)
            assert.strict.strictEqual(errs.length, 1)
            assert.strict.strictEqual(errs[0].fun, 'readKp')
            assert.strict.strictEqual(errs[0].msg.message, 'failed to read task record')
            assert.strict.strictEqual(errs[0].msg.code, 'EISDIR')
        })

        it(`should emit error { fun: 'writeKp', msg } and not notify record when the tar record can not be written after the task succeeded`, async function() {
            this.timeout(60000)
            let { tr, errs, changes } = await runTar({
                onChange: (msg, d) => {
                    fs.mkdirSync(join(d, 'tar', 'fpHash.json')) //紀錄檔位置於任務期間被占用
                    msg.pm.resolve()
                },
            })
            assert.strict.strictEqual(changes.length, 1)
            assert.strict.strictEqual(errs.length, 1)
            assert.strict.strictEqual(errs[0].fun, 'writeKp')
            assert.strict.strictEqual(errs[0].msg.message, 'failed to write task record')
            assert.strict.strictEqual(errs[0].msg.code, 'EISDIR') //原子寫入於建暫存檔前即以種類拒收資料夾目標, 代碼為EISDIR(R-FS-STATEERR-01)
            assert.ok(tr.events.some((e) => e.type === 'fail' && e.fun === 'writeKp'))
            assert.ok(!tr.events.some((e) => e.type === 'record'))
        })

        it(`should give the failure to opt.funLog (fixed label, safe summary) when there is no error listener`, async function() {
            this.timeout(60000)
            let logs = []
            let { errs } = await runTar({
                listenError: false,
                funLog: (label, safe) => logs.push({ label, safe }),
                prep: (d) => fs.mkdirSync(join(d, 'tar', 'fpHash.json')),
            })
            assert.strict.strictEqual(errs.length, 0)
            assert.strict.strictEqual(logs.length, 1)
            assert.strict.strictEqual(logs[0].label, '[wsemi fsTaskCp] can not read task record')
            assert.strict.deepStrictEqual(logs[0].safe, { errType: 'Error', errCode: 'EISDIR' })
        })

        it(`should skip with reason 'no src' (no change, no error) when the source record is an empty object`, async function() {
            this.timeout(60000)
            let { tr, errs, changes } = await runTar({
                srcKp: {},
                prep: (d) => fs.writeFileSync(join(d, 'tar', 'fpHash.json'), '{"old.txt":"h9"}'),
                until: (e) => e.type === 'skip' || e.type === 'emit' || e.type === 'fail',
            })
            assert.strict.strictEqual(errs.length, 0)
            assert.strict.strictEqual(changes.length, 0)
            assert.ok(tr.events.some((e) => e.type === 'skip' && e.reason === 'no src'))
        })

        it(`should record the tar side and dispatch change normally when reading and writing succeed (control)`, async function() {
            this.timeout(60000)
            let { tr, errs, changes, d } = await runTar({
                onChange: (msg) => msg.pm.resolve(),
            })
            assert.strict.strictEqual(errs.length, 0)
            assert.strict.strictEqual(changes.length, 1)
            assert.strict.deepStrictEqual(JSON.parse(JSON.stringify(changes[0].kpCmp)), { del: [], add: [{ fp: 'a.txt', hash: 'h1' }], same: [], diff: [] })
            assert.ok(tr.events.some((e) => e.type === 'record'))
            assert.strict.deepStrictEqual(JSON.parse(fs.readFileSync(join(d, 'tar', 'fpHash.json'), 'utf8')), { 'a.txt': 'h1' })
        })

    })

})
