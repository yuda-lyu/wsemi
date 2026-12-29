import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { mock } from 'node:test'
import fsWatchFile from '../src/fsWatchFile.mjs'
import { traceRec } from './tools/timeKit.mjs'
import { sleep, waitUntil, withFakeChokidar, withSpyChokidar } from './tools/fsWatchKit.mjs'
import { removeSandbox } from './tools/linkSandbox.mjs'
import { runChildCase } from './tools/runChildCase.mjs'


//規則: R-WATCH-ROOT-LINK-01、R-WATCH-WRITE-01(sgud/rule/rulebook_watch.md)之於fsWatchFile
//  監看目標為連結者監看其所指之檔案; 監看開始時已存在而可能尚未寫完之檔, 寫完才派發add
describe('fsWatchFile: links and files still being written at the start (R-WATCH-ROOT-LINK-01, R-WATCH-WRITE-01)', function() {

    let guard = 45000
    let root = path.resolve('./test/_tmp/fsWatchFileFirstScan')
    let n = 0
    let mk = (c = 'abc') => {
        let fd = path.join(root, `${++n}`)
        fs.mkdirSync(fd, { recursive: true })
        let fp = path.join(fd, 'a.txt')
        if (c !== null) {
            fs.writeFileSync(fp, c)
        }
        return fp
    }

    before(function() {
        removeSandbox(root)
    })
    after(function() {
        removeSandbox(root)
    })

    //stOf, chokidar所給之狀態樣貌: 修改時間為距今ms毫秒之前
    let stOf = (size, ms) => ({ size, mtimeMs: Math.floor(Date.now() - ms) })

    //fake, 以假watcher監看既存之檔fp
    let fake = (fp, fun) => withFakeChokidar(async (ws) => {
        let ms = []
        let tr = traceRec({ guard })
        let ev = fsWatchFile(fp, { timeInterval: 20, onTrace: tr.on })
        ev.on('change', (m) => ms.push(m))
        try {
            let w = await waitUntil(() => ws[0])
            await fun({ w, ev, ms, tr, kinds: () => ms.map((m) => m.type), holds: () => tr.events.filter((e) => e.type === 'hold').map((e) => e.fp) })
        }
        finally {
            ev.clear()
        }
    })

    describe('files still being written (injected watcher)', function() {

        it('should notify at once a file not modified within the last 2 seconds, and anything after the first scan', async function() {
            //規格: 修改時間距當時不足2秒者可能仍在寫入; 其後之新增與變更由chokidar等候寫入穩定
            let fp = mk()
            await fake(fp, async ({ w, kinds, holds }) => {
                w.emit('all', 'add', fp, stOf(3, 2500))
                w.emit('ready')
                w.emit('all', 'change', fp, stOf(4, 0))
                w.emit('all', 'unlink', fp)
                w.emit('all', 'add', fp, stOf(5, 0))
                assert.deepEqual([kinds(), holds()], [['add', 'change', 'unlink', 'add'], []])
            })
        })

        it('should hold a file modified less than 2 seconds ago, and notify add with the final state when the watcher reports it again', async function() {
            let fp = mk()
            await fake(fp, async ({ w, ms, kinds, holds }) => {
                w.emit('all', 'add', fp, stOf(3, 100))
                w.emit('ready')
                assert.deepEqual([kinds(), holds()], [[], [fp]])
                let st = stOf(9, 0)
                w.emit('all', 'change', fp, st)
                assert.deepEqual([kinds(), ms[0].fp], [['add'], fp])
                assert.ok(ms[0].stats === st)
                w.emit('all', 'change', fp, stOf(10, 0))
                assert.deepEqual(kinds(), ['add', 'change'])
            })
        })

        it('should not notify a held file that is removed, nor after clear', async function() {
            //規格: 其間被刪除者不派發; clear呼叫後不再派發
            let fp = mk()
            await fake(fp, async ({ w, ev, kinds }) => {
                w.emit('all', 'add', fp, stOf(3, 100))
                w.emit('ready')
                w.emit('all', 'unlink', fp)
                assert.deepEqual(kinds(), [])
                w.emit('all', 'add', fp, stOf(3, 0))
                assert.deepEqual(kinds(), ['add'])
            })
            await fake(fp, async ({ w, ev, kinds, holds }) => {
                w.emit('all', 'add', fp, stOf(3, 100))
                assert.equal(holds().length, 1)
                ev.clear()
                await sleep(2300)
                assert.deepEqual(kinds(), [])
            })
        })

        it('should notify add once the size and time stay the same for 2 seconds', async function() {
            let fp = mk('12345')
            let st = fs.statSync(fp)
            await fake(fp, async ({ w, ms, kinds, tr }) => {
                let t0 = Date.now()
                w.emit('all', 'add', fp, { size: st.size, mtimeMs: st.mtimeMs })
                w.emit('ready')
                await tr.wait((e) => e.type === 'emit')
                assert.deepEqual([kinds(), ms[0].fp, ms[0].stats.size], [['add'], fp, 5])
                assert.ok(Date.now() - t0 >= 1990)
            })
        })

    })

    //規格(R-WATCH-WRITE-01): clear()後等待寫入完成之計時器不得留存. 於子行程驗: 等到開始等待(hold)後clear, 監看結束(closed)時之計時器須為0個; 留存者會使行程多活2秒且到期時仍查該檔
    describe('clear while a file is still being written (child process)', function() {

        it('should leave no timer after clear, and the process can end', function() {
            let fp = mk()
            let { r, status } = runChildCase(path.resolve('./test/tools/fsWatchFileClearRunner.mjs'), fp, { timeout: 30000 })
            assert.deepEqual(r, { held: true, timersHeld: 1, timers: 0, kinds: [] })
            assert.equal(status, 0)
        })

    })

    describe('files still being written (real watcher)', function() {

        it('should notify add with the whole content for a file being written when watching starts', async function() {
            let fp = mk('0123456789')
            let tr = traceRec({ guard })
            let sizes = []
            let ev = fsWatchFile(fp, { timeInterval: 20, onTrace: tr.on })
            ev.on('change', (m) => sizes.push(`${m.type} ${fs.statSync(fp).size}`))
            try {
                await tr.wait((e) => e.type === 'hold')
                for (let i = 0; i < 4; i++) {
                    await sleep(200)
                    fs.appendFileSync(fp, '0123456789')
                }
                await tr.wait((e) => e.type === 'emit')
                assert.deepEqual(sizes, ['add 50'])
            }
            finally {
                ev.clear()
            }
        })

    })

    describe('links', function() {

        //link, 建立檔案連結; Windows無建立權限(EPERM)者略過該案(該平台另有以注入watcher之案)
        let link = (t, to, fp) => {
            try {
                fs.symlinkSync(to, fp, 'file')
            }
            catch (err) {
                if (err.code === 'EPERM') {
                    t.skip()
                }
                throw err
            }
        }

        it('should start watching a path that is a link to a file (state injected, all platforms)', async function() {
            //規格: 為連結者監看其所指之檔案; 項目本身之狀態為連結而其所指為檔案
            let fp = mk()
            let orig = fs.lstatSync
            let m = mock.method(fs, 'lstatSync', (p, ...a) => {
                return p === fp ? { isFile: () => false, isDirectory: () => false, isSymbolicLink: () => true } : orig(p, ...a)
            })
            try {
                await fake(fp, async ({ w }) => {
                    assert.equal(w.args[0], fp)
                })
            }
            finally {
                m.mock.restore()
            }
        })

        it('should watch the file a link points to, and report the path as given', async function() {
            let to = mk()
            fs.utimesSync(to, new Date(Date.now() - 60000), new Date(Date.now() - 60000))
            let fp = path.join(path.dirname(to), 'lnk')
            link(this, to, fp)
            let tr = traceRec({ guard })
            let ms = []
            let ev = fsWatchFile(fp, { timeInterval: 20, onTrace: tr.on })
            ev.on('change', (m) => ms.push([m.type, m.fp]))
            try {
                await tr.wait((e) => e.type === 'emit')
                await tr.wait((e) => e.type === 'ready')
                let from = tr.mark()
                fs.writeFileSync(to, 'changed')
                await tr.wait((e) => e.type === 'emit', from)
                assert.deepEqual(ms, [['add', fp], ['change', fp]])
            }
            finally {
                ev.clear()
            }
        })

        it('should treat a link to a folder and a dangling link as missing, and start once the target file appears', async function() {
            let to = mk(null)
            let fd = path.dirname(to)
            let fp = path.join(fd, 'lnk')
            fs.symlinkSync(fd, path.join(fd, 'lnkDir'), 'junction')
            await withSpyChokidar(async (ws) => {
                let tr = traceRec({ guard })
                let ev = fsWatchFile(path.join(fd, 'lnkDir'), { timeInterval: 20, onTrace: tr.on })
                try {
                    await tr.wait((e) => e.type === 'tick', 0, 3)
                    assert.equal(ws.length, 0)
                }
                finally {
                    ev.clear()
                }
            })
            link(this, to, fp)
            let tr = traceRec({ guard })
            let ms = []
            let ev = fsWatchFile(fp, { timeInterval: 20, onTrace: tr.on })
            ev.on('change', (m) => ms.push([m.type, m.fp]))
            try {
                await tr.wait((e) => e.type === 'tick' && !e.exists)
                fs.writeFileSync(to, 'abc')
                await tr.wait((e) => e.type === 'emit')
                assert.deepEqual(ms, [['add', fp]])
            }
            finally {
                ev.clear()
            }
        })

    })

})
