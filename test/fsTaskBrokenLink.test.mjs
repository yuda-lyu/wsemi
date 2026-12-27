import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import fsTask from '../src/fsTask.mjs'
import fsTreeFolder from '../src/fsTreeFolder.mjs'
import fsGetFilesInFolder from '../src/fsGetFilesInFolder.mjs'
import fsGetFilesWithHashInFolder from '../src/fsGetFilesWithHashInFolder.mjs'
import { traceRec } from './tools/timeKit.mjs'
import { mkRoot, rmRoot } from './tools/fsSafeKit.mjs'
import { makeLink } from './tools/linkSandbox.mjs'
import { errShape } from './tools/fsErrExpect.mjs'
import { faultRealFs } from './tools/fsFaultKit.mjs'


//規格: R-FS-LIST-01規則12與fsTask之JSDoc(error事件)
//  ①被監看之資料夾內之懸空連結(所指不存在或互相指向)略過, 其餘檔案之add、diff、del照常(原整輪失敗, 任何變更皆不派發)
//  ②該項以error事件通報一次: { fun: 'readLink', msg, fp }, msg為固定訊息之Error(code 'EINVAL')而不含路徑, 位置只在fp; 其後不重複, 直到其消失或變為有效後又懸空
//  ③原為檔案(在紀錄內)而變為懸空連結者派發del, 變為有效之檔案者派發add
//  ④列舉類函數之行為不變
let NAME = 'taskBrokenLink'


describe(`fsTask with a link whose target does not exist (R-FS-LIST-01)`, function() {

    this.timeout(60000)
    let root = ''
    let nCase = 0

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
    })

    //mk, 案例資料夾: fd為被監看之資料夾(內有a.txt), st為紀錄資料夾, to為連結之標的所在
    let mk = () => {
        nCase++
        let b = path.join(root, `c${nCase}`)
        let c = { fd: path.join(b, 'w'), st: path.join(b, 'st'), to: path.join(b, 'to') }
        fs.mkdirSync(c.fd, { recursive: true })
        fs.mkdirSync(c.to)
        fs.writeFileSync(path.join(c.fd, 'a.txt'), 'A')
        return c
    }

    //broken, 建立懸空連結fp(建立時標的存在, 其後移除)
    let nTo = 0
    let broken = (c, fp) => {
        nTo++
        let to = path.join(c.to, `t${nTo}`)
        fs.mkdirSync(to)
        makeLink(to, fp)
        fs.rmdirSync(to)
        assert.equal(fs.existsSync(fp), false)
        assert.equal(fs.lstatSync(fp).isSymbolicLink(), true)
    }

    //unlink, 移除連結本身
    let unlink = (fp) => {
        try {
            fs.unlinkSync(fp)
        }
        catch (err) {
            fs.rmdirSync(fp)
        }
    }

    //start, 啟動監看; changes為[種類, 相對路徑], errs為error事件之原物件
    //  next(n), 等到其後另有n輪「無任何變更」之比對: 此前之變更皆已派發並記入紀錄檔
    let start = (c, { listenError = true, ...o } = {}) => {
        let tr = traceRec()
        let changes = []
        let errs = []
        let ev = fsTask(c.fd, { fdStorage: c.st, timeInterval: 20, onTrace: tr.on, ...o })
        ev.on('change', (m) => {
            changes.push([m.type, path.relative(c.fd, m.fp).split(path.sep).join('/')])
            m.pm.resolve()
        })
        if (listenError) {
            ev.on('error', (m) => errs.push(m))
        }
        let next = (n = 2) => tr.wait((e) => e.type === 'compare' && e.add + e.del + e.diff === 0, tr.mark(), n)
        let fails = () => tr.events.filter((e) => e.type === 'fail').map((e) => e.fun)
        return { ev, tr, changes, errs, next, fails }
    }

    //take, 取出並清空已收到之事件
    let take = (vs) => vs.splice(0, vs.length)

    let expErr = (fp) => ['readLink', ['Error', 'skipped: the target of the link does not exist', 'EINVAL'], fp]
    let errsOf = (w) => take(w.errs).map((m) => {
        assert.deepEqual(Object.keys(m), ['fun', 'msg', 'fp'])
        return [m.fun, errShape(m.msg), m.fp]
    })

    it(`add, diff and del of the other files go on; the link is reported once although many rounds follow`, async function() {
        let c = mk()
        let j = path.join(c.fd, 'j')
        broken(c, j)
        let w = start(c)
        try {
            await w.next()
            assert.deepEqual([take(w.changes), errsOf(w)], [[['add', 'a.txt']], [expErr(j)]])
            fs.writeFileSync(path.join(c.fd, 'b.txt'), 'B')
            await w.next()
            fs.writeFileSync(path.join(c.fd, 'a.txt'), 'A2')
            await w.next()
            fs.unlinkSync(path.join(c.fd, 'b.txt'))
            await w.next(3)
            assert.deepEqual([take(w.changes), errsOf(w)], [[['add', 'b.txt'], ['diff', 'a.txt'], ['del', 'b.txt']], []])
            assert.deepEqual(w.fails(), ['readLink'])
        }
        finally {
            w.ev.clear()
        }
        assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(c.st, 'fpHash.json'), 'utf8'))), [path.join(c.fd, 'a.txt')]) //紀錄檔不含連結
    })

    it(`a recorded file replaced by a broken link gives del and one report; a file in its place again gives add; broken again is reported again`, async function() {
        let c = mk()
        let x = path.join(c.fd, 'x')
        fs.writeFileSync(x, 'X')
        let w = start(c)
        try {
            await w.next()
            assert.deepEqual([take(w.changes), errsOf(w)], [[['add', 'a.txt'], ['add', 'x']], []])
            for (let i = 0; i < 2; i++) {
                fs.unlinkSync(x)
                broken(c, x)
                await w.next()
                assert.deepEqual([take(w.changes), errsOf(w)], [[['del', 'x']], [expErr(x)]])
                unlink(x)
                fs.writeFileSync(x, 'X')
                await w.next()
                assert.deepEqual([take(w.changes), errsOf(w)], [[['add', 'x']], []])
            }
        }
        finally {
            w.ev.clear()
        }
    })

    it(`a recorded file that is a broken link when a round reads the folder and is a file again when the folder is listed again gives no del and no add`, async function() {
        //R-FS-LIST-01規則9、12: 再列舉時已為有效之檔案者沿用前次紀錄, 只有當時仍懸空者才派發del; 該輪所見之懸空連結照常通報一次
        let c = mk()
        let x = path.join(c.fd, 'x')
        fs.writeFileSync(x, 'X')
        let w = start(c)
        let restore = () => {}
        let n = 0
        try {
            await w.next()
            assert.deepEqual([take(w.changes), errsOf(w)], [[['add', 'a.txt'], ['add', 'x']], []])
            restore = faultRealFs(['readdirSync'], (k, p) => {
                if (p !== c.fd) {
                    return null
                }
                n++
                if (n === 1) { //該輪計算雜湊之列舉前
                    fs.unlinkSync(x)
                    broken(c, x)
                }
                if (n === 2) { //發出刪除前之再列舉前
                    unlink(x)
                    fs.writeFileSync(x, 'X')
                }
                return null
            })
            await w.next(3)
            assert.equal(n >= 4, true) //第1輪列舉兩次, 其後每輪一次
            assert.deepEqual([take(w.changes), errsOf(w)], [[], [expErr(x)]])
        }
        finally {
            w.ev.clear()
            restore()
        }
    })

    it(`a link that is removed and made again is reported again; of two links each is reported once, a later one alone`, async function() {
        let c = mk()
        let [j1, j2] = ['j1', 'j2'].map((n) => path.join(c.fd, n))
        broken(c, j1)
        let w = start(c)
        try {
            await w.next()
            assert.deepEqual(errsOf(w), [expErr(j1)])
            broken(c, j2)
            await w.next()
            assert.deepEqual(errsOf(w), [expErr(j2)])
            unlink(j1)
            await w.next()
            assert.deepEqual(errsOf(w), [])
            broken(c, j1)
            await w.next()
            assert.deepEqual(errsOf(w), [expErr(j1)])
            assert.deepEqual(take(w.changes), [['add', 'a.txt']])
        }
        finally {
            w.ev.clear()
        }
    })

    it(`links that point to each other, and a broken link in a subfolder within opt.levelLimit, are skipped in the same way`, async function() {
        let c = mk()
        let s = path.join(c.fd, 's')
        fs.mkdirSync(s)
        fs.writeFileSync(path.join(s, 'b.txt'), 'B')
        let [p, q] = ['p', 'q'].map((n) => path.join(s, n))
        fs.mkdirSync(q)
        makeLink(q, p)
        fs.rmdirSync(q)
        makeLink(p, q)
        let w = start(c, { levelLimit: 2 })
        try {
            await w.next()
            assert.deepEqual([take(w.changes), errsOf(w)], [[['add', 'a.txt'], ['add', 's/b.txt']], [expErr(p), expErr(q)]])
        }
        finally {
            w.ev.clear()
        }
        //層數以外者不列舉, 不通報
        let c2 = mk()
        fs.mkdirSync(path.join(c2.fd, 's'))
        broken(c2, path.join(c2.fd, 's', 'j'))
        let w2 = start(c2)
        try {
            await w2.next()
            assert.deepEqual([take(w2.changes), errsOf(w2)], [[['add', 'a.txt']], []])
        }
        finally {
            w2.ev.clear()
        }
    })

    it(`a link to a file (skipped where creating one needs a privilege): del when its target is gone, add when the target is back`, async function() {
        let c = mk()
        let f = path.join(c.fd, 'f.txt')
        let t = path.join(c.to, 't.txt')
        fs.writeFileSync(t, 'T')
        try {
            fs.symlinkSync(t, f, 'file')
        }
        catch (err) {
            this.skip()
        }
        let w = start(c)
        try {
            await w.next()
            assert.deepEqual([take(w.changes), errsOf(w)], [[['add', 'a.txt'], ['add', 'f.txt']], []])
            fs.renameSync(t, t + '2')
            await w.next()
            assert.deepEqual([take(w.changes), errsOf(w)], [[['del', 'f.txt']], [expErr(f)]])
            fs.renameSync(t + '2', t)
            await w.next()
            assert.deepEqual([take(w.changes), errsOf(w)], [[['add', 'f.txt']], []])
        }
        finally {
            w.ev.clear()
        }
    })

    it(`without an error listener one line goes to console.error: a fixed text and the code, not the path`, async function() {
        let c = mk()
        broken(c, path.join(c.fd, 'j'))
        let logs = []
        let orig = console.error
        console.error = (...a) => logs.push(a)
        try {
            let w = start(c, { listenError: false })
            try {
                await w.next(3)
            }
            finally {
                w.ev.clear()
            }
        }
        finally {
            console.error = orig
        }
        assert.deepEqual(logs, [['[wsemi fsTask] skipped a link whose target does not exist', { errType: 'Error', errCode: 'EINVAL' }]])
    })

    it(`the functions that list or hash a folder are unchanged: the link is listed, and hashing the folder fails as a whole`, async function() {
        let c = mk()
        broken(c, path.join(c.fd, 'j'))
        assert.deepEqual(fsTreeFolder(c.fd).map((v) => v.name).sort(), ['a.txt', 'j'])
        assert.deepEqual(fsGetFilesInFolder(c.fd).map((v) => v.name).sort(), ['a.txt', 'j'])
        let r = await fsGetFilesWithHashInFolder(c.fd).then((v) => v, (err) => errShape(err))
        assert.deepEqual(r, ['Error', 'invalid fp: must be an existing file', 'EINVAL'])
    })

})
