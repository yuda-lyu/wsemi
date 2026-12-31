import fs from 'fs'
import os from 'os'
import path from 'path'
import cp from 'child_process'
import assert from 'assert/strict'
import execProcess from '../src/execProcess.mjs'
import { recTrace, withGuard, isAlive, reapTree } from './tools/execTraceKit.mjs'
import { noKill, gateCode } from './tools/execForcedKit.mjs'
import { makeLink } from './tools/linkSandbox.mjs'
import { needProgs } from './tools/sysProgs.mjs'


//規則帳本R-EXEC-TMPFOLDER-01: execProcess之opt.useTmpFolder
//  以環境變數把系統暫存夾指到本測試之沙盒, 「沒有多出項目」即沙盒為空
describe(`execTmpFolder`, function() {
    this.timeout(60000)

    let node = process.execPath
    let win32 = process.platform === 'win32'
    let names = win32 ? ['TEMP', 'TMP'] : ['TMPDIR']
    let dir = path.resolve(`./test/_tmp/execTmpFolder-${process.pid}`)
    let sys = path.join(dir, 'sys') //作為系統暫存夾
    let envOld = {}
    let left = []
    let undo = []
    let seq = 0

    beforeEach(function() {
        fs.mkdirSync(sys, { recursive: true })
        for (let k of names) {
            envOld[k] = process.env[k]
            process.env[k] = sys
        }
        assert.equal(os.tmpdir(), sys) //前提: 沙盒即系統暫存夾
    })
    afterEach(async function() {
        for (let f of undo.splice(0)) {
            f()
        }
        for (let k of names) {
            if (envOld[k] === undefined) {
                delete process.env[k]
            }
            else {
                process.env[k] = envOld[k]
            }
        }
        for (let pid of left.splice(0)) {
            if (isAlive(pid)) {
                await reapTree(pid)
            }
        }
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    //WRITE, 子程序於其暫存夾內寫檔與子夾, 輸出該夾之位置
    let WRITE = `
let d = os.tmpdir()
fs.mkdirSync(path.join(d, 'sub'))
fs.writeFileSync(path.join(d, 'a.txt'), 'a')
fs.writeFileSync(path.join(d, 'sub', 'b.txt'), 'b')
process.stdout.write('dir:' + d + ';')
`
    let mkChild = (code, pre = WRITE) => {
        seq++
        let gate = path.join(dir, `gate${seq}`)
        let fp = path.join(dir, `child${seq}.mjs`)
        fs.writeFileSync(fp, gateCode(gate, code, pre))
        return { fp, open: () => fs.writeFileSync(gate, '') }
    }

    let run = async (fp, opt = {}, r = rec()) => {
        let pm = execProcess(node, [fp], { useTmpFolder: true, cbStdout: r.onOut, onTrace: r.onTrace, ...opt })
        let o = await withGuard(pm.then((val) => ({ val }), (rej) => ({ rej })), 40000, 'execProcess')
        o.r = r
        o.atSettle = fs.readdirSync(sys) //落定當下系統暫存夾之項目
        return o
    }
    let rec = () => {
        let tr = recTrace({ guard: 20000 })
        let r = { tr, dir: null, text: '' }
        r.onOut = (s) => {
            r.text += s
            let m = /dir:([^;]+);/.exec(r.text)
            if (m && r.dir === null) {
                r.dir = m[1]
                r.inUse = fs.existsSync(path.join(r.dir, 'sub', 'b.txt')) //執行中該夾存在
            }
            m = /up:(\d+);/.exec(r.text)
            if (m) {
                left.push(Number(m[1]))
            }
        }
        r.onTrace = (e) => {
            if (e.type === 'spawn' && typeof e.pid === 'number') {
                left.push(e.pid)
            }
            tr.on(e)
        }
        r.types = () => tr.events.filter((e) => e.type !== 'data').map((e) => e.type === 'settle' ? `settle:${e.reason}` : e.type)
        r.clean = () => tr.events.filter((e) => e.type === 'cleanup')
        return r
    }

    //isOwn, 子程序所得之暫存夾為系統暫存夾下之專用資料夾
    let chkOwn = (r) => {
        assert.equal(path.dirname(r.dir), sys)
        assert.match(path.basename(r.dir), /^wsemi-exec-.{6}$/)
        assert.equal(r.inUse, true)
    }

    for (let mode of ['spawn', 'exec']) {

        describe(mode, function() {

            it('正常結束: 子程序用專屬之夾, 落定時整夾已刪除, cleanup先於settle', async function() {
                let c = mkChild(0)
                c.open()
                let o = await run(c.fp, { mode })
                chkOwn(o.r)
                assert.deepEqual([o.val, o.atSettle], [o.r.text, []])
                assert.deepEqual(o.r.types(), ['spawn', 'cleanup', 'settle:ok'])
                let { type, ok, code, n } = o.r.clean()[0]
                assert.deepEqual([type, ok, code, n >= 1], ['cleanup', true, null, true])
            })

            it('離開碼非0', async function() {
                let c = mkChild(3)
                c.open()
                let o = await run(c.fp, { mode })
                chkOwn(o.r)
                assert.deepEqual([o.rej, o.atSettle], [`code[3]:\n${o.r.text}`, []])
                assert.deepEqual(o.r.types(), ['spawn', 'cleanup', 'settle:code'])
            })

            it('逾時而收到close', async function() {
                if (mode === 'exec') {
                    needProgs(this, ['ps']) //非Windows由shell起子程序, 沒有ps即查不到子孫而只結束shell
                }
                let c = mkChild(0)
                let o = await run(c.fp, { mode, timeout: 1500 })
                chkOwn(o.r)
                assert.deepEqual([o.rej, o.atSettle], [`timeout[1500ms]:\n${o.r.text}`, []])
                assert.deepEqual(o.r.types(), ['spawn', 'timeout', 'kill', 'cleanup', 'settle:timeout'])
            })

            it('中止而收到close', async function() {
                if (mode === 'exec') {
                    needProgs(this, ['ps'])
                }
                let c = mkChild(0)
                let ac = new AbortController()
                let r = rec()
                let pm = run(c.fp, { mode, signal: ac.signal }, r)
                await r.tr.wait((e) => e.type === 'data' && /up:/.test(e.text))
                ac.abort('stop')
                let o = await pm
                chkOwn(r)
                assert.deepEqual([o.rej, o.atSettle], ['stop', []])
                assert.deepEqual(r.types(), ['spawn', 'kill', 'cleanup', 'settle:abort'])
            })

            it('強制落定(逾時、中止)後才結束: 落定時該夾仍在, exit之後才刪除', async function() {
                for (let by of ['timeout', 'abort']) {
                    let c = mkChild(0)
                    let ac = new AbortController()
                    let r = rec()
                    let restore = noKill()
                    undo.push(restore)
                    let pm = run(c.fp, by === 'timeout' ? { mode, timeout: 1500 } : { mode, signal: ac.signal }, r)
                    await r.tr.wait((e) => e.type === 'data' && /up:/.test(e.text))
                    if (by === 'abort') {
                        ac.abort('stop')
                    }
                    let o = await pm
                    restore()
                    chkOwn(r)
                    assert.deepEqual(o.atSettle, [path.basename(r.dir)])
                    assert.equal(fs.readFileSync(path.join(r.dir, 'a.txt'), 'utf8'), 'a') //子程序仍在使用, 內容不動
                    c.open()
                    await r.tr.wait((e) => e.type === 'cleanup')
                    assert.deepEqual(r.types(), by === 'timeout' ? ['spawn', 'timeout', 'kill', 'settle:timeout', 'exit', 'cleanup'] : ['spawn', 'kill', 'settle:abort', 'exit', 'cleanup'])
                    assert.equal(r.clean()[0].ok, true)
                    assert.deepEqual(fs.readdirSync(sys), [])
                }
            })

            it('opt.env已給同名變數者以其為準而不建夾, 其內之檔不刪除', async function() {
                let own = path.join(dir, 'own')
                let list = win32 ? [{ TEMP: own, TMP: own }, { temp: own }, { Tmp: sys }] : [{ TMPDIR: own }]
                for (let env of list) {
                    fs.rmSync(own, { recursive: true, force: true })
                    fs.mkdirSync(own)
                    let c = mkChild(0, `process.stdout.write('dir:' + os.tmpdir() + ';')\nfs.writeFileSync(path.join(${JSON.stringify(own)}, 'keep.txt'), 'k')`)
                    c.open()
                    let o = await run(c.fp, { mode, env })
                    assert.equal(o.r.dir, 'Tmp' in env ? sys : own)
                    assert.deepEqual([fs.readdirSync(own), o.atSettle], [['keep.txt'], []])
                    assert.deepEqual(o.r.types(), ['spawn', 'settle:ok'])
                }
            })

            it('opt.env給了其他變數者照傳, 並另給專屬之夾', async function() {
                let c = mkChild(0, WRITE + `process.stdout.write('x:' + process.env.WSEMI_X + ';')`)
                c.open()
                let o = await run(c.fp, { mode, env: { WSEMI_X: '5' } })
                chkOwn(o.r)
                assert.match(o.val, /x:5;/)
                assert.deepEqual(o.atSettle, [])
            })

            it('建夾失敗: 不起子程序而以固定訊息加錯誤碼拒絕, 不含路徑', async function() {
                let c = mkChild(0)
                c.open()
                for (let k of names) {
                    process.env[k] = path.join(dir, 'not-exist')
                }
                let n = 0
                let fns = [cp.spawn, cp.exec]
                undo.push(() => {
                    cp.spawn = fns[0]
                    cp.exec = fns[1]
                })
                cp.spawn = function(...a) {
                    n++
                    return fns[0].apply(this, a)
                }
                cp.exec = function(...a) {
                    n++
                    return fns[1].apply(this, a)
                }
                let o = await run(c.fp, { mode })
                assert.equal(o.rej, 'tmpFolder[ENOENT]:\ncan not create a temporary folder for the child process')
                assert.deepEqual([n, o.r.types()], [0, ['settle:tmpFolder']])
            })

            it('刪除受阻: 有上限地重試, 仍失敗者不改變執行結果, 以cleanup通知錯誤碼', async function() {
                let rm = fs.rmSync
                undo.push(() => {
                    fs.rmSync = rm
                })
                let nBlock = 2
                fs.rmSync = function(...a) {
                    if (nBlock > 0 && String(a[0]).startsWith(sys)) {
                        nBlock--
                        throw Object.assign(new Error('EBUSY: blocked'), { code: 'EBUSY' })
                    }
                    return rm.apply(this, a)
                }
                let c = mkChild(0)
                c.open()
                let o = await run(c.fp, { mode })
                assert.deepEqual([o.val, o.atSettle], [o.r.text, []]) //重試後刪除成功
                assert.deepEqual([o.r.clean()[0].ok, o.r.clean()[0].n >= 2], [true, true])

                nBlock = Infinity
                let ms = []
                let st = globalThis.setTimeout
                undo.push(() => {
                    globalThis.setTimeout = st
                })
                let r = rec()
                let onTrace = r.onTrace
                r.onTrace = (e) => {
                    if (e.type === 'cleanup') {
                        globalThis.setTimeout = st
                    }
                    onTrace(e)
                }
                globalThis.setTimeout = function(f, t, ...a) {
                    if (/_execTmpFolder\.mjs/.test(new Error().stack)) {
                        ms.push(t)
                    }
                    return st(f, t, ...a)
                }
                let c2 = mkChild(5)
                c2.open()
                let t0 = null
                let o2 = await run(c2.fp, { mode }, r)
                assert.equal(t0, null)
                assert.equal(o2.rej, `code[5]:\n${r.text}`)
                assert.deepEqual(o2.atSettle, [path.basename(r.dir)])
                assert.deepEqual(r.types(), ['spawn', 'cleanup', 'settle:code'])
                let ev = r.clean()[0]
                assert.deepEqual([ev.ok, ev.code], [false, 'EBUSY'])
                assert.equal(ev.n, ms.length + 1)
                assert.ok(ms.length >= 2 && ms.length <= 8, `retries ${ms.length}`)
                assert.ok(ms.reduce((a, b) => a + b, 0) <= 2000, 'the total wait must not exceed 2 seconds')
            })

            it('夾內含連結: 只移除連結本身, 其指向之內容不動', async function() {
                let out = path.join(dir, 'out')
                fs.mkdirSync(out)
                fs.writeFileSync(path.join(out, 'keep.txt'), 'k')
                let c = mkChild(0, WRITE + `fs.symlinkSync(${JSON.stringify(out)}, path.join(d, 'lk'), 'junction')`)
                c.open()
                let o = await run(c.fp, { mode })
                assert.deepEqual([o.val, o.atSettle], [o.r.text, []])
                assert.deepEqual(fs.readdirSync(out), ['keep.txt'])
            })

        })
    }

    it('該夾於子程序執行中被換成連結者不刪除, 其指向之內容不動', async function() {
        let out = path.join(dir, 'out')
        fs.mkdirSync(out)
        fs.writeFileSync(path.join(out, 'keep.txt'), 'k')
        let r = rec()
        let onOut = r.onOut
        r.onOut = (s) => {
            onOut(s)
            if (/up:/.test(r.text) && !fs.lstatSync(r.dir).isSymbolicLink()) {
                fs.rmSync(r.dir, { recursive: true })
                makeLink(out, r.dir)
                c.open()
            }
        }
        let c = mkChild(0)
        let o = await run(c.fp, {}, r)
        assert.equal(o.val, r.text)
        assert.deepEqual([r.clean()[0].ok, r.clean()[0].code, r.clean()[0].n], [false, 'E_REPLACED', 1])
        assert.deepEqual([fs.readdirSync(out), o.atSettle], [['keep.txt'], [path.basename(r.dir)]])
    })

    it('子程序自行刪除該夾者視為已清除', async function() {
        let c = mkChild(0, WRITE + `fs.rmSync(d, { recursive: true })`)
        c.open()
        let o = await run(c.fp)
        assert.deepEqual([o.r.clean()[0].ok, o.r.clean()[0].n, o.atSettle], [true, 1, []])
    })

    it('無法啟動子程序(找不到執行檔、同步拋錯): 該夾刪除後才拒絕', async function() {
        let r = rec()
        let msg = await execProcess(path.join(dir, 'no-such-prog'), [], { useTmpFolder: true, onTrace: r.onTrace }).then(() => null, (e) => e)
        assert.match(msg, /^spawn\[ENOENT\]:\n/)
        assert.deepEqual([r.types(), fs.readdirSync(sys)], [['spawn', 'cleanup', 'settle:spawn'], []])
        let real = cp.spawn
        undo.push(() => {
            cp.spawn = real
        })
        cp.spawn = () => {
            throw Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN', syscall: 'spawn' })
        }
        let r2 = rec()
        msg = await execProcess(node, ['-e', '1'], { useTmpFolder: true, onTrace: r2.onTrace }).then(() => null, (e) => e)
        assert.match(msg, /^spawn\[UNKNOWN\]:\n/)
        assert.deepEqual([r2.types(), fs.readdirSync(sys)], [['cleanup', 'settle:spawn'], []])
    })

    it('系統暫存夾為根者: 專用夾之路徑不多一個分隔字元(以替身記錄, 不於根建立)', async function() {
        let root = win32 ? 'Q:\\' : '/'
        for (let k of names) {
            process.env[k] = root
        }
        assert.equal(os.tmpdir(), root)
        let real = fs.mkdtempSync
        undo.push(() => {
            fs.mkdtempSync = real
        })
        let seen = []
        fs.mkdtempSync = (p) => {
            seen.push(p)
            throw Object.assign(new Error('x'), { code: 'EACCES' })
        }
        await execProcess(node, ['-e', '1'], { useTmpFolder: true }).catch(() => {})
        assert.deepEqual(seen, [`${root}wsemi-exec-`])
    })

    it('系統暫存夾為相對路徑者: 子程序所得為絕對路徑(其工作目錄可能不同), 落定時整夾已刪除', async function() {
        for (let k of names) {
            process.env[k] = path.relative(process.cwd(), sys)
        }
        assert.equal(path.isAbsolute(os.tmpdir()), false) //前提
        let c = mkChild(0)
        c.open()
        let o = await run(c.fp, { cwd: dir })
        chkOwn(o.r)
        assert.deepEqual([o.val, o.atSettle], [o.r.text, []])
    })

    it('檔案系統不提供識別(ino為0)者無從於刪除前比對: 不起子程序而拒絕, 剛建立之夾已移除', async function() {
        let real = fs.lstatSync
        undo.push(() => {
            fs.lstatSync = real
        })
        let n = 0
        fs.lstatSync = function(p, ...a) {
            let st = real.call(this, p, ...a)
            if (String(p).startsWith(path.join(sys, 'wsemi-exec-'))) {
                n++
                st.ino = BigInt(0)
            }
            return st
        }
        let r = rec()
        let msg = await execProcess(node, ['-e', '1'], { useTmpFolder: true, onTrace: r.onTrace }).then(() => null, (e) => e)
        assert.equal(msg, 'tmpFolder[UNKNOWN]:\ncan not create a temporary folder for the child process')
        assert.deepEqual([n > 0, r.types(), fs.readdirSync(sys)], [true, ['settle:tmpFolder'], []])
    })

    it('該夾於子程序執行中被換成另一實體資料夾者不刪除', async function() {
        let other = path.join(dir, 'other')
        fs.mkdirSync(other) //先建立, 使其ino與該夾不同
        fs.writeFileSync(path.join(other, 'keep.txt'), 'k')
        let r = rec()
        let onOut = r.onOut
        r.onOut = (s) => {
            onOut(s)
            if (/up:/.test(r.text) && fs.existsSync(other)) {
                fs.rmSync(r.dir, { recursive: true })
                fs.renameSync(other, r.dir)
                c.open()
            }
        }
        let c = mkChild(0)
        let o = await run(c.fp, {}, r)
        assert.equal(o.val, r.text)
        assert.deepEqual([r.clean()[0].ok, r.clean()[0].code, r.clean()[0].n], [false, 'E_REPLACED', 1])
        assert.deepEqual([o.atSettle, fs.readdirSync(r.dir)], [[path.basename(r.dir)], ['keep.txt']])
    })

    it('重試前確實等到該次之等待結束: 占用於第一次等待結束時才解除者, 第二次即刪除成功', async function() {
        let rm = fs.rmSync
        let st = globalThis.setTimeout
        undo.push(() => {
            fs.rmSync = rm
            globalThis.setTimeout = st
        })
        let blocked = true
        fs.rmSync = function(...a) {
            if (blocked && String(a[0]).startsWith(sys)) {
                throw Object.assign(new Error('EBUSY: blocked'), { code: 'EBUSY' })
            }
            return rm.apply(this, a)
        }
        globalThis.setTimeout = function(f, t, ...a) {
            if (/_execTmpFolder\.mjs/.test(new Error().stack)) {
                return st(() => {
                    blocked = false
                    f()
                }, t)
            }
            return st(f, t, ...a)
        }
        let c = mkChild(0)
        c.open()
        let o = await run(c.fp)
        assert.deepEqual([o.val, o.atSettle], [o.r.text, []])
        assert.deepEqual([o.r.clean()[0].ok, o.r.clean()[0].n], [true, 2]) //不等待者會於占用解除前用完全部次數
    })

    it('刪除前取不到該夾之狀態者該次不刪除, 於重試時再比對', async function() {
        let real = fs.lstatSync
        undo.push(() => {
            fs.lstatSync = real
        })
        let n = 0 //第1次為建立後取識別, 第2次為刪除前之比對
        fs.lstatSync = function(p, ...a) {
            if (String(p).startsWith(path.join(sys, 'wsemi-exec-'))) {
                n++
                if (n === 2) {
                    throw Object.assign(new Error('EPERM: x'), { code: 'EPERM' })
                }
            }
            return real.call(this, p, ...a)
        }
        let c = mkChild(0)
        c.open()
        let o = await run(c.fp)
        assert.deepEqual([o.val, o.atSettle], [o.r.text, []])
        assert.deepEqual([o.r.clean()[0].ok, o.r.clean()[0].n], [true, 2])
    })

    it('未給onTrace者同樣刪除', async function() {
        let c = mkChild(0)
        c.open()
        await execProcess(node, [c.fp], { useTmpFolder: true })
        assert.deepEqual(fs.readdirSync(sys), [])
    })

    it('未給、false及非恰為true者: 子程序之環境變數與事件皆同未給, 不建夾', async function() {
        let code = `process.stdout.write(JSON.stringify(process.env))`
        let get = async (opt) => {
            let r = rec()
            let v = await execProcess(node, ['-e', code], { ...opt, onTrace: r.onTrace })
            let ev = r.tr.events.map((e) => ({ ...e, pid: null }))
            return [JSON.parse(v), ev, fs.readdirSync(sys)]
        }
        let base = await get({})
        assert.equal(base[0][names[0]], sys)
        for (let v of [undefined, false, 'true', 1, null, {}]) {
            assert.deepEqual(await get({ useTmpFolder: v }), base)
        }
    })

})
