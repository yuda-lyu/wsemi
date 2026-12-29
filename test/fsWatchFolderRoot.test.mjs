import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import fsWatchFolder from '../src/fsWatchFolder.mjs'
import { traceRec } from './tools/timeKit.mjs'
import { sleep, waitUntil, withFakeChokidar } from './tools/fsWatchKit.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { errShape } from './tools/fsErrExpect.mjs'


//規格(sgud/rule/rulebook_watch.md):
//  R-WATCH-ROOT-LINK-01 監看路徑本身為連結者監看其所指
//  R-WATCH-ROOT-REPLACE-01 兩次輪詢之間被換成另一個資料夾者, 視同消失後再出現: 一次unlinkDir後重新監看
//  R-WATCH-ROOT-NAME-01 監看路徑本身之名稱符合chokidar固定略過之樣式者照常監看, 只對其內之項目套用
//  R-WATCH-DENIED-01 無權列舉之子資料夾以error事件通報{ fun, msg, fp }
//  R-WATCH-WRITE-01 初次掃描所得而可能仍在寫入之檔, 連續2秒無變動才派發add
//  假chokidar供決定性之語意案; 真chokidar各案驗證與套件之接線
let root = path.resolve('./test/_tmp/fsWatchFolderRoot')
let R = (...a) => path.join(root, ...a)


describe('fsWatchFolder: the watched folder itself and the first scan', function() {

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(root, { recursive: true })
    })

    after(function() {
        removeSandbox(root)
    })

    //mk, 建立該案之專用夾
    let mk = (name) => {
        let fd = R(name)
        fs.mkdirSync(fd, { recursive: true })
        return fd
    }

    //open, 監看並記錄全部事件; steps為各觀察事件之型別(不含tick)
    let open = (fd, opt = {}) => {
        let rec = traceRec({ guard: 30000 })
        let ms = []
        let errs = []
        let ev = fsWatchFolder(fd, { timeInterval: 20, ...opt, onTrace: rec.on })
        ev.on('change', (m) => {
            ms.push([m.type, path.relative(path.resolve(fd), m.fp) || '.', m.stats])
            opt.onChange && opt.onChange(m)
        })
        ev.on('error', (m) => errs.push(m))
        let kinds = () => ms.map((m) => `${m[0]} ${m[1]}`)
        return { ev, rec, ms, errs, kinds, wait: rec.wait, mark: rec.mark }
    }

    //fake, 以假chokidar執行fun({ w, ...open之回傳 }), w(i)為第i個假watcher; 結束時clear
    let fake = async (fd, opt, fun) => {
        await withFakeChokidar(async (ws) => {
            let o = open(fd, opt)
            try {
                await o.wait((e) => e.type === 'watch')
                await fun({ ...o, ws, w: ws[0] })
            }
            finally {
                o.ev.clear()
            }
        })
    }

    describe('replaced between two polls (R-WATCH-ROOT-REPLACE-01)', function() {

        it('should notify unlinkDir once and watch the new folder', async function() {
            let fd = mk('rep1')
            await fake(fd, {}, async ({ ws, wait, mark, kinds, rec }) => {
                await wait((e) => e.type === 'tick' && e.watching)
                let from = mark()
                fs.renameSync(fd, R('rep1-moved'))
                fs.mkdirSync(fd)
                let i = rec.events.indexOf(await wait((e) => e.type === 'watch', from))
                assert.deepEqual(kinds(), ['unlinkDir .'])
                //規格: 輪詢期間資料夾一直存在(exists皆為true), 仍判得出已更換; 來源為輪詢
                assert.ok(rec.events.slice(from, i).filter((e) => e.type === 'tick').every((e) => e.exists))
                assert.deepEqual(rec.events.slice(from, i).filter((e) => e.type !== 'tick').map((e) => [e.type, e.src]), [['emit', 'timer'], ['unwatch', undefined], ['closed', undefined]])
                assert.deepEqual([ws.length, ws[0].closeCount], [2, 1])
                //規格: 重新監看後不再視為已更換
                await wait((e) => e.type === 'tick' && e.watching, i, 3)
                assert.deepEqual([kinds().length, ws.length], [1, 2])
            })
        })

        it('should not treat changes inside the folder as a replacement', async function() {
            let fd = mk('rep2')
            await fake(fd, {}, async ({ ws, wait, mark, kinds }) => {
                fs.writeFileSync(path.join(fd, 'a.txt'), 'a')
                fs.mkdirSync(path.join(fd, 's'))
                fs.rmSync(path.join(fd, 'a.txt'))
                await wait((e) => e.type === 'tick' && e.watching, mark(), 4)
                assert.deepEqual([kinds(), ws.length], [[], 1])
            })
        })

        it('should go on watching when the state used to tell the folder apart can not be read', async function() {
            //規格: 任一狀態取不到者無法判定, 不視為已更換; 資料夾本身一直存在
            let stat = fs.statSync
            let n = 0
            let block = (fd) => {
                fs.statSync = (p, o, ...a) => {
                    if (typeof p === 'string' && path.resolve(p) === fd && o && o.bigint) { //只擋取識別碼之讀取, 是否存在之判定照常
                        n += 1
                        throw Object.assign(new Error('x'), { code: 'EPERM' })
                    }
                    return stat(p, o, ...a)
                }
            }
            let unblock = () => {
                fs.statSync = stat
            }
            try {
                //監看期間讀不到, 其後又讀得到
                let fd = mk('rep5')
                await fake(fd, {}, async ({ ws, wait, mark, kinds, errs }) => {
                    await wait((e) => e.type === 'tick' && e.watching)
                    block(fd)
                    await wait((e) => e.type === 'tick' && e.watching, mark(), 3)
                    assert.ok(n > 0)
                    unblock()
                    await wait((e) => e.type === 'tick' && e.watching, mark(), 2)
                    assert.deepEqual([kinds(), errs, ws.length], [[], [], 1])
                })

                //開始監看時讀不到, 其後讀得到
                let fd2 = mk('rep6')
                n = 0
                block(fd2)
                await fake(fd2, {}, async ({ ws, wait, mark, kinds, errs }) => {
                    assert.ok(n > 0)
                    await wait((e) => e.type === 'tick' && e.watching, mark(), 2)
                    unblock()
                    await wait((e) => e.type === 'tick' && e.watching, mark(), 3)
                    assert.deepEqual([kinds(), errs, ws.length], [[], [], 1])
                })
            }
            finally {
                unblock()
            }
        })

        it('should drop additions and changes of the old watcher after the folder itself is gone, and keep its removals', async function() {
            //規格: 新watcher會重新通知其內之項目, 舊watcher遲到之add、addDir、change不派發; unlink、unlinkDir照常
            let fd = mk('rep3')
            let late = null
            await fake(fd, { onChange: (m) => m.type === 'unlinkDir' && m.fp === fd && late() }, async ({ w, wait, mark, kinds }) => {
                late = () => {
                    w.emit('all', 'add', path.join(fd, 'a.txt'), undefined)
                    w.emit('all', 'addDir', path.join(fd, 's'), undefined)
                    w.emit('all', 'change', path.join(fd, 'a.txt'), undefined)
                    w.emit('all', 'unlink', path.join(fd, 'b.txt'), undefined)
                    w.emit('all', 'unlinkDir', path.join(fd, 't'), undefined)
                }
                let from = mark()
                fs.rmdirSync(fd)
                await wait((e) => e.type === 'closed', from)
                assert.deepEqual(kinds().sort(), ['unlink b.txt', 'unlinkDir .', 'unlinkDir t'])
            })
        })

        it('should notice the replacement with the real watcher, also right after the watcher is created', async function() {
            let fd = mk('rep4')
            fs.writeFileSync(path.join(fd, 'old.txt'), 'x')
            let done = false
            let o = null
            let rep = () => {
                fs.renameSync(fd, R(`rep4-moved${done ? 2 : 1}`))
                fs.mkdirSync(fd)
                fs.writeFileSync(path.join(fd, done ? 'n2.txt' : 'n1.txt'), 'x')
                done = true
            }
            o = open(fd, { timeInterval: 200 })
            try {
                await o.wait((e) => {
                    if (e.type === 'watch' && !done) {
                        rep() //初次掃描尚未開始即更換: 修前ready可能不到, 或其後之檔案事件不通知
                    }
                    return e.type === 'unwatch'
                })
                let iw = o.rec.events.indexOf(await o.wait((e) => e.type === 'watch', o.rec.events.findIndex((e) => e.type === 'unwatch')))
                await o.wait((e) => e.type === 'ready', iw)
                await o.wait((e) => e.type === 'emit' && e.kind === 'add' && e.fp === path.join(fd, 'n1.txt'), iw)
                let from = o.mark()
                rep()
                await o.wait((e) => e.type === 'emit' && e.kind === 'add' && e.fp === path.join(fd, 'n2.txt'), from)
                assert.equal(o.kinds().filter((k) => k === 'unlinkDir .').length, 2)
                assert.equal(o.kinds().filter((k) => k === 'add n1.txt').length, 1)
            }
            finally {
                o.ev.clear()
            }
        })

    })

    describe('a link as the watched path (R-WATCH-ROOT-LINK-01)', function() {

        it('should watch the folder behind the link and report paths under the given path', async function() {
            let real = mk('lk-real')
            fs.mkdirSync(path.join(real, 's'))
            makeLink(real, R('lk'))
            let o = open(R('lk'))
            try {
                await o.wait((e) => e.type === 'ready')
                assert.deepEqual(o.kinds().sort(), ['addDir .', 'addDir s'])
                fs.writeFileSync(path.join(real, 'a.txt'), 'a')
                let e = await o.wait((e) => e.type === 'emit' && e.kind === 'add')
                assert.equal(e.fp, R('lk', 'a.txt'))
            }
            finally {
                o.ev.clear()
            }
        })

        it('should watch again when the link is pointed to another folder', async function() {
            let a = mk('lk2-a')
            let b = mk('lk2-b')
            makeLink(a, R('lk2'))
            await fake(R('lk2'), {}, async ({ ws, wait, mark, kinds }) => {
                let from = mark()
                fs.unlinkSync(R('lk2'))
                makeLink(b, R('lk2'))
                await wait((e) => e.type === 'watch', from)
                assert.deepEqual([kinds(), ws.length], [['unlinkDir .'], 2])
            })
        })

        it('should keep waiting for a link that points to nothing', async function() {
            let gone = mk('lk3-gone')
            makeLink(gone, R('lk3'))
            fs.rmdirSync(gone)
            await withFakeChokidar(async (ws) => {
                let o = open(R('lk3'))
                try {
                    await o.wait((e) => e.type === 'tick' && !e.exists, 0, 3)
                    assert.equal(ws.length, 0)
                    fs.mkdirSync(gone)
                    await o.wait((e) => e.type === 'watch')
                }
                finally {
                    o.ev.clear()
                }
            })
        })

    })

    describe('a watched folder whose own name is skipped by the watcher (R-WATCH-ROOT-NAME-01)', function() {

        for (let name of ['data~', '.a.swp', '.b.swx', '.sublime-x.tmp']) {
            it(`should turn off the built-in skipping and apply it only inside ${name}`, async function() {
                let fd = mk(name)
                for (let p of [fd, `${path.relative('.', fd)}${path.sep}`]) {
                    await fake(p, {}, async ({ w }) => {
                        let { atomic, ignored } = w.args[1]
                        assert.equal(atomic, false)
                        for (let [f, skip] of [
                            [fd, false],
                            [path.dirname(fd), false],
                            [root, false],
                            [path.join(fd, 'a.txt'), false],
                            [path.join(fd, 'a.txt~'), true],
                            [path.join(fd, 's', '.a.txt.swp'), true],
                            [path.join(fd, '.subl1.tmp'), true],
                            [path.join(fd, '..a~'), true],
                            [`${fd}-other~`, false],
                        ]) {
                            assert.equal(ignored(f), skip, f)
                        }
                    })
                }
            })
        }

        it('should not touch the options for other names or for polling', async function() {
            for (let [name, opt] of [['plain', {}], ['data~', { polling: true }], ['x~y', {}]]) {
                await fake(mk(name), opt, async ({ w }) => {
                    assert.deepEqual(['atomic' in w.args[1], 'ignored' in w.args[1]], [false, false])
                })
            }
        })

        it('should notify files inside such a folder with the real watcher', async function() {
            let fd = mk('real~')
            fs.mkdirSync(path.join(fd, 's'))
            let o = open(fd)
            try {
                await o.wait((e) => e.type === 'ready')
                assert.deepEqual(o.kinds().sort(), ['addDir .', 'addDir s'])
                fs.writeFileSync(path.join(fd, 's', 'skip.txt~'), 'a')
                fs.writeFileSync(path.join(fd, 's', 'a.txt'), 'a')
                await o.wait((e) => e.type === 'emit' && e.kind === 'add')
                await sleep(300) //否定斷言之觀察窗: 略過之檔不通知
                assert.deepEqual(o.kinds().slice(2), [`add ${path.join('s', 'a.txt')}`])
            }
            finally {
                o.ev.clear()
            }
        })

    })

    describe('subfolders that can not be listed (R-WATCH-DENIED-01)', function() {

        //withOpendir, 執行fun期間以替身取代fs.promises.opendir(被測函數經同一個fs匯出物件呼叫)
        let withOpendir = async (f, fun) => {
            let orig = fs.promises.opendir
            fs.promises.opendir = f
            try {
                await fun()
            }
            finally {
                fs.promises.opendir = orig
            }
        }
        let denied = (code, p) => Object.assign(new Error(`x ${p}`), { code, path: p })

        it('should report each of them once with its path, one opened at a time, and close the others', async function() {
            let fd = mk('den1')
            let act = 0
            let most = 0
            let closed = []
            let seen = []
            let opendir = async (p) => {
                seen.push(path.basename(p))
                act += 1
                most = Math.max(most, act)
                await sleep(2)
                let n = path.basename(p)
                if (n.startsWith('no')) {
                    act -= 1
                    throw denied(n === 'no2' ? 'EPERM' : 'EACCES', p)
                }
                if (n === 'gone') {
                    act -= 1
                    throw denied('ENOENT', p)
                }
                return {
                    close: async () => {
                        await sleep(2) //關閉完成後才開啟下一個
                        closed.push(n)
                        act -= 1
                    },
                }
            }
            await withOpendir(opendir, async () => {
                await fake(fd, {}, async ({ w, wait, errs, kinds }) => {
                    w.emit('all', 'addDir', fd, undefined)
                    for (let n of ['no1', 'ok1', 'gone', 'no2', 'ok2']) {
                        w.emit('all', 'addDir', path.join(fd, n), undefined)
                    }
                    await wait((e) => e.type === 'error', 0, 2)
                    await waitUntil(() => closed.length >= 2)
                    assert.deepEqual(errs.map((e) => [Object.keys(e), e.fun, errShape(e.msg), e.fp]), [
                        [['fun', 'msg', 'fp'], 'watcher', ['Error', 'operation failed (code EACCES)', 'EACCES'], path.join(fd, 'no1')],
                        [['fun', 'msg', 'fp'], 'watcher', ['Error', 'operation failed (code EPERM)', 'EPERM'], path.join(fd, 'no2')],
                    ])
                    //規格: 監看之資料夾本身由chokidar通報, 不另開啟
                    assert.deepEqual([seen, most, kinds().length], [['no1', 'ok1', 'gone', 'no2', 'ok2'], 1, 6])
                })
            })
        })

        it('should not report the same folder twice when the watcher reports it too, in either order', async function() {
            let fd = mk('den2')
            await withOpendir(async (p) => {
                await sleep(1)
                throw denied('EACCES', p)
            }, async () => {
                await fake(fd, {}, async ({ w, wait, errs }) => {
                    //chokidar先通報
                    w.emit('error', denied('EACCES', path.join(fd, 'a')))
                    w.emit('all', 'addDir', path.join(fd, 'a'), undefined)
                    //本函數先通報, chokidar其後對同一夾之通報略過一次; 再次通報者照常
                    w.emit('all', 'addDir', path.join(fd, 'b'), undefined)
                    await wait((e) => e.type === 'error', 0, 2)
                    w.emit('error', denied('EACCES', path.join(fd, 'b')))
                    assert.deepEqual(errs.map((e) => e.fp), [undefined, path.join(fd, 'b')])
                    w.emit('error', denied('EIO', path.join(fd, 'b')))
                    w.emit('error', new Error('no path'))
                    assert.deepEqual(errs.map((e) => [e.msg.message, 'fp' in e]), [
                        ['operation failed (code EACCES)', false],
                        ['operation failed (code EACCES)', true],
                        ['operation failed (code EIO)', false],
                        ['no path', false],
                    ])
                })
            })
        })

        it('should report again after the watched folder is replaced, whoever reported before', async function() {
            //規格: 重新監看即重新判定, 先前之通報不影響
            let fd = mk('den4')
            await withOpendir(async (p) => {
                throw denied('EACCES', p)
            }, async () => {
                await fake(fd, {}, async ({ ws, w, wait, mark, errs }) => {
                    w.emit('error', denied('EACCES', path.join(fd, 'a')))
                    w.emit('all', 'addDir', path.join(fd, 'b'), undefined)
                    await wait((e) => e.type === 'error', 0, 2)
                    let from = mark()
                    fs.renameSync(fd, R('den4-moved'))
                    fs.mkdirSync(fd)
                    await wait((e) => e.type === 'watch', from)
                    ws[1].emit('all', 'addDir', path.join(fd, 'a'), undefined)
                    await wait((e) => e.type === 'error', from)
                    ws[1].emit('error', denied('EACCES', path.join(fd, 'b')))
                    assert.deepEqual(errs.map((e) => e.fp), [undefined, path.join(fd, 'b'), path.join(fd, 'a'), undefined])
                })
            })
        })

        it('should report nothing after clear', async function() {
            let fd = mk('den3')
            let go = null
            let n = 0
            await withOpendir((p) => {
                n += 1
                return new Promise((resolve, reject) => {
                    go = () => reject(denied('EACCES', p))
                })
            }, async () => {
                await fake(fd, {}, async ({ ev, w, errs }) => {
                    w.emit('all', 'addDir', path.join(fd, 'a'), undefined)
                    w.emit('all', 'addDir', path.join(fd, 'b'), undefined)
                    await waitUntil(() => go !== null)
                    ev.clear()
                    go()
                    await sleep(50) //否定斷言之觀察窗
                    assert.deepEqual([errs, n], [[], 1])
                })
            })
        })

        it('should report a really unreadable subfolder with the real watcher and still watch the rest', async function() {
            let fd = mk('den4')
            let no = path.join(fd, 'no')
            fs.mkdirSync(no)
            fs.mkdirSync(path.join(fd, 'yes'))
            let win = process.platform === 'win32'
            let acl = (...a) => execFileSync('icacls', [no, ...a], { windowsHide: true, stdio: 'ignore' })
            win ? acl('/deny', '*S-1-1-0:(RD)') : fs.chmodSync(no, 0o000)
            try {
                let ok = true
                try {
                    fs.readdirSync(no)
                }
                catch (err) {
                    ok = false
                }
                if (ok) {
                    this.skip() //以系統管理員(root)執行者權限不受限(未測)
                }
                let o = open(fd)
                try {
                    await o.wait((e) => e.type === 'error')
                    await o.wait((e) => e.type === 'ready')
                    fs.writeFileSync(path.join(fd, 'yes', 'a.txt'), 'a')
                    await o.wait((e) => e.type === 'emit' && e.kind === 'add')
                    assert.equal(o.errs.length, 1)
                    assert.ok(['EPERM', 'EACCES'].includes(o.errs[0].msg.code))
                    //Linux、macOS上chokidar自行通報者不帶fp
                    assert.ok(win ? o.errs[0].fp === no : [no, undefined].includes(o.errs[0].fp))
                }
                finally {
                    o.ev.clear()
                }
            }
            finally {
                win ? acl('/remove:d', '*S-1-1-0') : fs.chmodSync(no, 0o755)
            }
        })

    })

    describe('files that may still be written during the first scan (R-WATCH-WRITE-01)', function() {

        //stOf, chokidar所給之狀態樣貌: 修改時間為距今ms毫秒之前
        let stOf = (size, ms, big = false) => {
            let m = Math.floor(Date.now() - ms)
            return big ? { size: BigInt(size), mtimeMs: BigInt(m) } : { size, mtimeMs: m }
        }

        it('should notify at once a file that was not modified within the last 2 seconds, has no state, or comes after the first scan', async function() {
            let fd = mk('wr1')
            await fake(fd, {}, async ({ w, kinds }) => {
                w.emit('all', 'add', path.join(fd, 'old.txt'), stOf(1, 2500))
                w.emit('all', 'add', path.join(fd, 'oldBig.txt'), stOf(1, 2500, true))
                w.emit('all', 'add', path.join(fd, 'future.txt'), stOf(1, -60000))
                w.emit('all', 'add', path.join(fd, 'nostat.txt'), undefined)
                w.emit('all', 'addDir', path.join(fd, 'dir'), stOf(0, 0)) //資料夾不等候
                w.emit('ready')
                w.emit('all', 'add', path.join(fd, 'after.txt'), stOf(1, 0)) //初次掃描之後者chokidar已等候寫入穩定
                assert.deepEqual(kinds(), ['add old.txt', 'add oldBig.txt', 'add future.txt', 'add nostat.txt', 'addDir dir', 'add after.txt'])
            })
        })

        it('should hold only a file that was modified less than 2 seconds ago', async function() {
            //規格: 修改時間距當時不足2秒者等候, 滿2秒者立即派發(固定現在時刻以驗界線)
            let fd = mk('wr6')
            await fake(fd, {}, async ({ w, kinds, rec }) => {
                let now = Date.now
                let t = now()
                Date.now = () => t
                try {
                    w.emit('all', 'add', path.join(fd, 'at'), { size: 1, mtimeMs: t - 2000 })
                    w.emit('all', 'add', path.join(fd, 'within'), { size: 1, mtimeMs: t - 1999.5 })
                }
                finally {
                    Date.now = now
                }
                assert.deepEqual(kinds(), ['add at'])
                assert.deepEqual(rec.events.filter((e) => e.type === 'hold').map((e) => e.fp), [path.join(fd, 'within')])
            })
        })

        it('should work the same without opt.onTrace', async function() {
            let fd = mk('wr7')
            await withFakeChokidar(async (ws) => {
                let ms = []
                let errs = []
                let ev = fsWatchFolder(fd, { timeInterval: 20 })
                ev.on('change', (m) => ms.push(`${m.type} ${path.basename(m.fp)}`))
                ev.on('error', (m) => errs.push(m.fun))
                try {
                    let w = await waitUntil(() => ws[0])
                    w.emit('all', 'add', path.join(fd, 'a'), stOf(1, 100))
                    w.emit('ready')
                    w.emit('error', new Error('x'))
                    assert.deepEqual([ms, errs], [[], ['watcher']])
                    w.emit('all', 'change', path.join(fd, 'a'), stOf(2, 0))
                    assert.deepEqual(ms, ['add a'])
                }
                finally {
                    ev.clear()
                }
            })
        })

        it('should hold the others, and notify add with the final state when the watcher says they changed or appeared again', async function() {
            let fd = mk('wr2')
            await fake(fd, {}, async ({ w, kinds, ms, rec }) => {
                for (let n of ['a', 'b', 'c']) {
                    w.emit('all', 'add', path.join(fd, n), stOf(1, 100, n === 'b'))
                }
                w.emit('ready')
                assert.deepEqual(kinds(), [])
                assert.deepEqual(rec.events.filter((e) => e.type === 'hold').map((e) => e.fp), ['a', 'b', 'c'].map((n) => path.join(fd, n)))
                let sa = stOf(9, 0)
                w.emit('all', 'change', path.join(fd, 'a'), sa)
                assert.deepEqual(kinds(), ['add a'])
                assert.ok(ms[0][2] === sa)
                w.emit('all', 'change', path.join(fd, 'a'), stOf(10, 0)) //其後之變更照常
                w.emit('all', 'add', path.join(fd, 'b'), stOf(2, 0))
                w.emit('all', 'unlink', path.join(fd, 'c'), undefined) //從未通知其add者不通知其移除
                w.emit('all', 'unlink', path.join(fd, 'b'), undefined)
                assert.deepEqual(kinds(), ['add a', 'change a', 'add b', 'unlink b'])
                await sleep(2200) //否定斷言之觀察窗: 已由watcher通知或移除者, 到時不再通知
                assert.equal(kinds().length, 4)
            })
        })

        it('should notify add by itself after 2 seconds without a change, wait again after a change, and not notify a file that is gone', async function() {
            let fd = mk('wr3')
            let fp = (n) => path.join(fd, n)
            for (let n of ['still', 'big', 'grow', 'gone', 'time', 'len']) {
                fs.writeFileSync(fp(n), 'x')
            }
            let sec = new Date(Math.floor(Date.now() / 1000) * 1000) //整秒, 供設回完全相同之修改時間
            fs.utimesSync(fp('len'), sec, sec)
            await fake(fd, {}, async ({ w, kinds, ms, wait }) => {
                let t0 = Date.now()
                w.emit('all', 'add', fp('still'), fs.statSync(fp('still')))
                w.emit('all', 'add', fp('big'), fs.statSync(fp('big'), { bigint: true }))
                w.emit('all', 'add', fp('grow'), fs.statSync(fp('grow')))
                w.emit('all', 'add', fp('gone'), fs.statSync(fp('gone')))
                w.emit('all', 'add', fp('time'), fs.statSync(fp('time')))
                w.emit('all', 'add', fp('len'), fs.statSync(fp('len')))
                w.emit('ready')
                fs.appendFileSync(fp('grow'), 'yy')
                fs.unlinkSync(fp('gone'))
                //只有修改時間改變(同大小之覆寫)、只有大小改變者, 皆須重新等候
                fs.utimesSync(fp('time'), sec, new Date(sec.getTime() - 5000))
                fs.appendFileSync(fp('len'), 'z')
                fs.utimesSync(fp('len'), sec, sec)
                await wait((e) => e.type === 'emit', 0, 2)
                assert.ok(Date.now() - t0 >= 1900)
                assert.deepEqual(kinds(), ['add still', 'add big'])
                //規格: stats之型別與chokidar所給者相同
                assert.deepEqual(ms.map((m) => [typeof m[2].size, Number(m[2].size), m[2].isFile()]), [['number', 1, true], ['bigint', 1, true]])
                await wait((e) => e.type === 'emit', 0, 5)
                assert.ok(Date.now() - t0 >= 3900)
                assert.deepEqual([kinds().slice(2), ms.slice(2).map((m) => m[2].size)], [['add grow', 'add time', 'add len'], [3, 1, 2]])
                w.emit('all', 'unlink', fp('gone'), undefined)
                assert.equal(kinds().length, 5)
                //規格: 已派發add者, 其後之事件照常派發
                w.emit('all', 'change', fp('still'), fs.statSync(fp('still')))
                w.emit('all', 'unlink', fp('big'), undefined)
                assert.deepEqual(kinds().slice(5), ['change still', 'unlink big'])
            })
        })

        it('should still notify a file whose state can not be read again', async function() {
            let fd = mk('wr4')
            let fp = path.join(fd, 'busy')
            let st = stOf(1, 0)
            let orig = fs.statSync
            await fake(fd, {}, async ({ w, kinds, ms, wait }) => {
                fs.statSync = (p, ...a) => {
                    if (p === fp) {
                        throw Object.assign(new Error('x'), { code: 'EBUSY' })
                    }
                    return orig(p, ...a)
                }
                try {
                    w.emit('all', 'add', fp, st)
                    await wait((e) => e.type === 'emit')
                    assert.deepEqual([kinds(), ms[0][2] === st], [['add busy'], true])
                }
                finally {
                    fs.statSync = orig
                }
            })
        })

        it('should drop the held files on clear and when the folder itself is gone', async function() {
            for (let how of ['clear', 'root', 'poll']) {
                let fd = mk(`wr5-${how}`)
                let sec = new Date(Math.floor(Date.now() / 1000) * 1000) //整秒, 供同名資料夾內之同名檔具相同之修改時間
                let put = () => {
                    fs.writeFileSync(path.join(fd, 'a'), 'x')
                    fs.utimesSync(path.join(fd, 'a'), sec, sec)
                }
                put()
                await fake(fd, {}, async ({ ev, w, kinds, wait, mark }) => {
                    w.emit('all', 'add', path.join(fd, 'a'), fs.statSync(path.join(fd, 'a')))
                    let from = mark()
                    if (how === 'clear') {
                        ev.clear()
                    }
                    else if (how === 'root') {
                        w.emit('all', 'unlinkDir', fd, undefined)
                    }
                    else {
                        fs.renameSync(fd, `${fd}-moved`)
                        fs.mkdirSync(fd)
                        put() //再出現之資料夾有相同之檔: 由新watcher通知(此處之替身不通知), 原等候者不得另行通知
                    }
                    await wait((e) => e.type === 'closed', from)
                    await sleep(2200) //否定斷言之觀察窗
                    assert.deepEqual(kinds(), how === 'clear' ? [] : ['unlinkDir .'])
                })
            }
        })

        it('should notify one add with the complete content for a file being written when the real watcher starts', async function() {
            let fd = mk('wr6')
            let fp = path.join(fd, 'a.txt')
            fs.writeFileSync(fp, 'x')
            let n = 0
            let o = open(fd)
            let t = setInterval(() => {
                fs.appendFileSync(fp, 'x'.repeat(100))
                n += 1
                if (n >= 6) {
                    clearInterval(t)
                }
            }, 150)
            try {
                await o.wait((e) => e.type === 'hold')
                await o.wait((e) => e.type === 'emit' && e.kind === 'add')
                assert.deepEqual([o.kinds(), Number(o.ms[1][2].size)], [['addDir .', 'add a.txt'], 601])
            }
            finally {
                clearInterval(t)
                o.ev.clear()
            }
        })

    })

})
