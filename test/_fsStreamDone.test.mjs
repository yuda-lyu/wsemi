import fs from 'fs'
import path from 'path'
import http from 'http'
import crypto from 'crypto'
import { EventEmitter } from 'events'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { performance } from 'perf_hooks'
import assert from 'assert/strict'
import xxhashWasm from 'xxhash-wasm'
import { watchClose, waitClose, destroyStream, genSettle, copyByStream } from '../src/_fsStreamDone.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'
import fsDownloadFileCore from '../src/fsDownloadFileCore.mjs'
import fsDownloadFileVerifyCore from '../src/fsDownloadFileVerifyCore.mjs'
import fsBuildWriteStreamText from '../src/fsBuildWriteStreamText.mjs'
import fsGetFileBasicHashCore from '../src/fsGetFileBasicHashCore.mjs'
import fsGetFileXxHashCore from '../src/fsGetFileXxHashCore.mjs'
import fsTreeFolderWithHashCore from '../src/fsTreeFolderWithHashCore.mjs'
import fsGetBinManifestEntry from '../src/fsGetBinManifestEntry.mjs'
import { mkFsReadStub } from './tools/codecThrown.mjs'
import { countCalls } from './tools/safeRuleScan.mjs'
import { useFakeClock } from './tools/timeKit.mjs'


//規格: 規則帳本R-FS-STREAM-DONE-01(sgud/rule/rulebook_fs.md): 以串流寫檔者與以串流讀檔計算雜湊者, 成功與失敗皆於檔案關閉後才落定, 失敗時讀寫兩端皆銷毀, 等待有上限
//  檔案何時關閉由測試決定: 以串流之opt.fs扣住實際之close, 扣住期間為「關閉前」, 放行後為「關閉後」; 不以延時或反覆執行偵測
let fdt = path.resolve('./test/_tmp/_fsStreamDone')
let win = process.platform === 'win32'
let realWrite = fs.createWriteStream
let realRead = fs.createReadStream
let realTimeout = setTimeout
let nCase = 0
let gates = []
let clocks = []

//box, 每案專屬資料夾, 回傳其內路徑之組合函數
let box = () => {
    nCase++
    let fd = path.join(fdt, `c${nCase}`)
    fs.mkdirSync(fd, { recursive: true })
    return (...n) => path.join(fd, ...n)
}

//native, 帶code之原生錯誤
let native = (code) => Object.assign(new Error(`${code}: injected`), { code })

//until, 每輪事件迴圈檢查一次條件, 10秒內未成立即失敗(只防懸置; 不使用計時器, 假時鐘下亦可用)
let until = async (fun, lab) => {
    let t = performance.now()
    while (!fun()) {
        assert.ok(performance.now() - t < 10000, `not reached: ${lab}`)
        await new Promise((resolve) => setImmediate(resolve))
    }
}

//loops, 讓出n輪事件迴圈
let loops = async (n) => {
    for (let i = 0; i < n; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}

//quiet, 觀察窗, 只供「尚未落定」之否定斷言: 長於輪詢closed之間隔(20ms)
let quiet = () => new Promise((resolve) => realTimeout(resolve, 60))

//track, 追蹤Promise之落定: r於落定後為{ v }或{ e }
let track = (pm) => {
    let s = { r: null }
    s.pm = pm.then((v) => (s.r = { v }), (e) => (s.r = { e }))
    return s
}

//plain, 結果之Error取訊息與錯誤碼
let plain = (r) => {
    let f = (v) => (v instanceof Error ? [v.message, v.code] : v)
    return 'e' in r ? { e: f(r.e) } : { v: r.v && r.v.error !== undefined ? { error: f(r.v.error) } : r.v }
}

//gateFs, 以實體fs為底: hold列出('write'、'read')之串流於關閉檔案時扣住, 由release放行; errs可使write、read、close(寫入流之關閉)回報錯誤; optW、optR為寫入流、讀取流之額外設定, mark、markR收其建立之串流, pick選出要扣住之路徑(預設全部)
let gateFs = (hold = [], errs = {}, { optW = {}, optR = {}, mark = () => {}, markR = () => {}, pick = () => true } = {}) => {
    let held = []
    let open = false
    let fds = new Set() //目前開著之檔案(含以openSync開啟後交給串流者), 供核對「落定時皆已關閉」(不依賴作業系統與機上其他程式)
    let ss = { write: [], read: [] }
    let openFile = (...v) => fs.open(...v.slice(0, -1), (err, fd) => {
        if (!err) {
            fds.add(fd)
        }
        v.at(-1)(err, fd)
    })
    let close = (kind, p) => (fd, cb) => {
        let go = () => fs.close(fd, (err) => {
            fds.delete(fd)
            cb(err || (kind === 'write' && errs.close) || null)
        })
        if (open || !hold.includes(kind) || !pick(path.resolve(p))) {
            go()
        }
        else {
            held.push({ kind, go })
        }
    }
    let g = {
        ss,
        nOpen: () => fds.size,
        nHeld: (kind) => held.filter((h) => h.kind === kind).length,
        release: () => {
            open = true
            held.splice(0).forEach((h) => h.go())
        },
        fs: {
            ...fs,
            openSync: (...v) => {
                let fd = fs.openSync(...v)
                fds.add(fd)
                return fd
            },
            closeSync: (fd) => {
                fs.closeSync(fd)
                fds.delete(fd)
            },
            createWriteStream: (p, o) => {
                let write = errs.write ? (fd, buf, off, len, pos, cb) => cb(errs.write) : fs.write
                let s = realWrite(p, { ...o, ...optW, fs: { open: openFile, write, close: close('write', p) } })
                mark(s)
                ss.write.push(s)
                return s
            },
            createReadStream: (p, o) => {
                let read = errs.read ? (fd, buf, off, len, pos, cb) => cb(errs.read) : fs.read
                let s = realRead(p, { ...o, ...optR, fs: { open: openFile, read, close: close('read', p) } })
                markR(s)
                ss.read.push(s)
                return s
            },
        },
    }
    gates.push(g)
    return g
}

//hide, 遮蔽串流之closed屬性, 只剩close事件
let hide = (s) => Object.defineProperty(s, 'closed', { value: undefined })

//noisy, 使串流於destroy時先同步再發出error('aborted'), 其後才做原本之銷毀(自製而沒有destroy者只發出close); 每次皆發出(至多20次, 使重複銷毀之退化為紅案而非無限遞迴), once為true者只有第一次; s.n為destroy之次數
let noisy = (s, once = false) => {
    let org = s.destroy
    s.n = 0
    s.destroy = function(...v) {
        s.n++
        if (s.n <= (once ? 1 : 20)) {
            s.emit('error', new Error('aborted'))
        }
        return org ? org.apply(this, v) : s.emit('close')
    }
    return s
}

//newClock, 建立假時鐘; 案懸置而逾時者來不及還原, 由afterEach還原, 不使其後各案連鎖失敗
let newClock = () => {
    let clock = useFakeClock()
    clocks.push(clock)
    return clock
}

//noTime, 於假時鐘下執行而不推進時間: 等待上限(5000ms)與輪詢皆不會觸發, 能落定者即未花時間等待
let noTime = async (fun) => {
    let clock = newClock()
    try {
        return await fun(clock)
    }
    finally {
        clock.restore()
    }
}


describe(`_fsStreamDone`, function() {

    let sv = null
    let url = (p) => `http://127.0.0.1:${sv.address().port}/${p}`

    before(async function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
        sv = http.createServer((req, res) => {
            if (req.url === '/ok') {
                res.end('hello')
                return
            }
            res.writeHead(200, { 'content-length': 100 }) //其餘: 送出一部分後斷線
            res.write('hello', () => setImmediate(() => res.destroy()))
        })
        await new Promise((resolve) => sv.listen(0, '127.0.0.1', resolve))
    })

    afterEach(function() {
        fs.createWriteStream = realWrite
        fs.createReadStream = realRead
        gates.splice(0).forEach((g) => g.release())
        clocks.splice(0).forEach((clock) => clock.restore())
    })

    after(async function() {
        sv.closeAllConnections()
        await new Promise((resolve) => sv.close(resolve))
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 5 })
    })


    //SITES, 以串流寫檔之各對外函數: put建立輸入, run執行, ok為成功之結果, out為成功後之檔案內容, bad為寫入流出錯(ENOSPC)之結果
    //  目標一律於J('t')之內, 供核對「關閉前該資料夾不能改名、關閉後可以」
    let sha = (c) => crypto.createHash('sha256').update(c).digest('hex')
    //  以Promise reject之各函數, 系統錯誤為帶code之Error(R-FS-STATEERR-01), bad、badRead以plain之形狀[訊息, code]描述
    let ENOSPC = 'operation failed (code ENOSPC)'
    let failed = (code, pre = '') => ({ e: [`${pre}operation failed (code ${code})`, code] })
    let DL = 'failed to download: '
    let folder = (J) => {
        fs.mkdirSync(J('s', 'd'), { recursive: true })
        fs.writeFileSync(J('s', 'd', 'a.txt'), 'hello')
    }
    let SITES = [
        {
            name: 'fsCopyFileCore',
            put: folder,
            run: (J, f) => fsCopyFileCore(J('s', 'd', 'a.txt'), J('t', 'a.txt'), { fs: f, path, useSync: false }),
            ok: (J) => ({ success: `done: ${J('t', 'a.txt')}` }),
            out: ['a.txt', 'hello'],
            bad: { v: { error: [ENOSPC, 'ENOSPC'] } },
            badRead: { v: { error: ['operation failed (code EIO)', 'EIO'] } },
        },
        {
            name: 'fsCopyFolderCore',
            put: folder,
            run: (J, f) => fsCopyFolderCore(J('s'), J('t'), { fs: f, path, useSync: false }),
            ok: (J) => ({ success: `done: ${J('t')}` }),
            out: ['d/a.txt', 'hello'],
            bad: { v: { error: [ENOSPC, 'ENOSPC'] } },
            badRead: { v: { error: ['operation failed (code EIO)', 'EIO'] } },
        },
        {
            name: 'fsSyncFolderCore, a new target',
            put: folder,
            run: (J, f) => fsSyncFolderCore(J('s'), J('t'), { fs: f, path, crypto }),
            ok: () => true,
            out: ['d/a.txt', 'hello'],
            bad: failed('ENOSPC'),
            badRead: failed('EIO'),
        },
        {
            name: 'fsSyncFolderCore, a changed file',
            put: (J) => {
                folder(J)
                fs.mkdirSync(J('t', 'd'), { recursive: true })
                fs.writeFileSync(J('t', 'd', 'a.txt'), 'old')
            },
            run: (J, f) => fsSyncFolderCore(J('s'), J('t'), { fs: f, path, crypto }),
            ok: () => true,
            out: ['d/a.txt', 'hello'],
            bad: failed('ENOSPC'),
        },
        {
            name: 'fsMergeFilesCore',
            put: (J) => {
                fs.writeFileSync(J('p0'), 'hel')
                fs.writeFileSync(J('p1'), 'lo')
            },
            run: (J, f) => fsMergeFilesCore([J('p0'), J('p1')], J('t', 'a.txt'), { fs: f, path }),
            ok: (J) => ({ filename: 'a.txt', path: J('t', 'a.txt') }),
            out: ['a.txt', 'hello'],
            bad: failed('ENOSPC'),
            badRead: failed('EIO'),
        },
        {
            name: 'fsBuildWriteStreamText',
            put: (J) => fs.mkdirSync(J('t')),
            run: (J, f) => {
                fs.createWriteStream = f.createWriteStream //本函數無opt.fs, 使用內建fs
                let b = fsBuildWriteStreamText()
                let pm = b.create(J('t', 'a.txt'))
                b.write('hello')
                b.end()
                return pm
            },
            ok: () => undefined,
            out: ['a.txt', 'hello\n'],
            bad: failed('ENOSPC'),
        },
        {
            name: 'fsDownloadFileCore',
            put: () => {},
            run: (J, f, src = 'ok') => fsDownloadFileCore(url(src), J('t', 'a.txt'), { fs: f, Readable, pipeline }),
            ok: (J) => J('t', 'a.txt'),
            out: ['a.txt', 'hello'],
            bad: failed('ENOSPC', DL),
            cut: true,
        },
        {
            name: 'fsDownloadFileVerifyCore',
            put: () => {},
            run: (J, f, src = 'ok') => {
                let cut = () => new ReadableStream({
                    start(c) {
                        c.enqueue(new Uint8Array(5))
                    },
                    pull(c) {
                        c.error(new TypeError('the connection is cut'))
                    },
                })
                let fetch = async () => new Response(src === 'ok' ? 'hello' : cut())
                return fsDownloadFileVerifyCore('http://127.0.0.1:1/a', J('t', 'a.txt'), { sha256: sha('hello') }, { fs: f, crypto, Readable, pipeline, fetch, maxAttempts: 1 }).then((r) => r.fp, (e) => {
                    throw e.code
                })
            },
            ok: (J) => J('t', 'a.txt'),
            out: ['a.txt', 'hello'],
            bad: { e: 'E_FS' },
            cut: true,
        },
    ]

    //moved, 目標資料夾能否改名(改名後改回)
    let moved = (J) => {
        try {
            fs.renameSync(J('t'), J('t2'))
        }
        catch (err) {
            return err.code
        }
        for (let i = 0; ; i++) { //改回: 機上其他程式短暫開著者再試, 至多約3秒
            try {
                fs.renameSync(J('t2'), J('t'))
                return true
            }
            catch (err) {
                if (i >= 150) {
                    throw err
                }
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
            }
        }
    }

    //freed, 落定之後: 本案所開之檔皆已關閉(被測函數之責任, 立即核對), 且目標資料夾可改名
    //  前者成立而仍不能改名者, 是機上其他程式(防毒、備份等)短暫開著該檔: 至多再試3秒, 並印出所等之時間; 被測函數以其他方式留下開著之檔者, 3秒後仍不能改名而轉紅
    let freed = async (J, g) => {
        assert.equal(g.nOpen(), 0, 'a file opened by the function is still open')
        let t = performance.now()
        let first = moved(J)
        let r = first
        while (r !== true && performance.now() - t < 3000) {
            await new Promise((resolve) => realTimeout(resolve, 20))
            r = moved(J)
        }
        if (first !== true && r === true) {
            console.log(`_fsStreamDone: the folder could be renamed only after ${Math.round(performance.now() - t)}ms (${first}), although every file opened here was closed`)
        }
        assert.equal(r, true)
    }

    //heldThenDone, 等某端之關閉被扣住 → 尚未落定(Windows另核對檔案確實仍開著: inTar為被扣住之檔位於J('t')之內) → 放行 → 回傳落定之結果
    let heldThenDone = async (J, g, s, kind, inTar = kind === 'write') => {
        await until(() => g.nHeld(kind) > 0 || s.r !== null, `the ${kind} stream is being closed`)
        await quiet()
        assert.deepEqual([s.r, g.nHeld(kind)], [null, 1], `settled before the ${kind} stream is closed`)
        if (win && inTar) {
            assert.equal(moved(J), 'EPERM')
        }
        g.release()
        await s.pm
        return s.r
    }

    describe(`every function that writes a file by a stream settles after the file is closed`, function() {

        for (let o of SITES) {

            it(`${o.name}, success: not before the write stream is closed, then the same result`, async function() {
                let J = box()
                o.put(J)
                let g = gateFs(['write'])
                let r = await heldThenDone(J, g, track(o.run(J, g.fs)), 'write')
                assert.deepEqual(r, { v: o.ok(J) })
                await freed(J, g)
                assert.equal(fs.readFileSync(J('t', o.out[0]), 'utf8'), o.out[1])
            })

            it(`${o.name}, the write stream fails: not before it is closed, then the same error`, async function() {
                let J = box()
                o.put(J)
                let g = gateFs(['write'], { write: native('ENOSPC') })
                let r = await heldThenDone(J, g, track(o.run(J, g.fs)), 'write')
                assert.deepEqual(plain(r), o.bad)
                await freed(J, g)
                for (let s of [...g.ss.write, ...g.ss.read]) {
                    assert.ok(s.destroyed)
                }
            })

            if (o.badRead) {

                it(`${o.name}, the read stream fails: not before the write stream is closed, both are destroyed`, async function() {
                    let J = box()
                    o.put(J)
                    let g = gateFs(['write'], { read: native('EIO') })
                    let r = await heldThenDone(J, g, track(o.run(J, g.fs)), 'write')
                    assert.deepEqual(plain(r), o.badRead)
                    await freed(J, g)
                    assert.deepEqual([...g.ss.write, ...g.ss.read].map((s) => s.closed), [true, true])
                })

                it(`${o.name}, success and failure: not before the read stream is closed`, async function() {
                    for (let errs of [{}, { write: native('ENOSPC') }]) {
                        let J = box()
                        o.put(J)
                        let g = gateFs(['read'], errs)
                        let r = await heldThenDone(J, g, track(o.run(J, g.fs)), 'read')
                        assert.deepEqual(plain(r), errs.write ? o.bad : { v: o.ok(J) })
                    }
                })

            }

            if (o.cut) {

                it(`${o.name}, the connection is cut: not before the write stream is closed, the temporary file is removed`, async function() {
                    let J = box()
                    o.put(J)
                    let g = gateFs(['write'])
                    let r = await heldThenDone(J, g, track(o.run(J, g.fs, 'cut')), 'write')
                    assert.match(r.e instanceof Error ? `${r.e.code} ${r.e.message}` : r.e, /^E_NETWORK failed to download: |^E_NETWORK$/)
                    assert.deepEqual(fs.readdirSync(J('t')), [])
                })

            }

            it(`${o.name}, closing the file reports an error: it is a failure although all is written`, async function() {
                let J = box()
                o.put(J)
                let g = gateFs([], { close: native('ENOSPC') })
                assert.deepEqual(plain(await track(o.run(J, g.fs)).pm), o.bad)
            })

        }

        //既不發出close亦無closed屬性之寫入流: 真實之寫入流以emitClose:false建立, 並遮蔽其closed屬性
        for (let o of SITES.filter((v) => v.name !== 'fsDownloadFileVerifyCore')) { //該函數以performance.now計整體時限, 不適用假時鐘; 其逾時之結果見fsDownloadFileVerify.test.mjs之R11
            for (let bFail of [false, true]) {
                it(`${o.name}, the write stream tells nothing about closing, ${bFail ? 'failure' : 'success'}: settles after 5000ms, not before and not never`, async function() {
                    let J = box()
                    o.put(J)
                    let done = false
                    let mark = (s) => hide(s).on(bFail ? 'error' : 'finish', () => {
                        done = true
                    })
                    let g = gateFs([], bFail ? { write: native('ENOSPC') } : {}, { optW: { emitClose: false }, mark })
                    let clock = newClock()
                    try {
                        let s = track(o.run(J, g.fs))
                        await until(() => done, 'the write stream ends')
                        await loops(20)
                        await clock.advance(4999)
                        assert.equal(s.r, null)
                        await clock.advance(1)
                        await until(() => s.r !== null, 'settled after 5000ms')
                        assert.deepEqual(plain(s.r), bFail ? o.bad : { v: o.ok(J) })
                    }
                    finally {
                        clock.restore()
                    }
                })
            }
        }

        it(`fsBuildWriteStreamText: the Promise of create settles before the one of end, for success and failure`, async function() {
            for (let errs of [{}, { write: native('ENOSPC') }]) {
                let J = box()
                let g = gateFs([], errs)
                fs.createWriteStream = g.fs.createWriteStream
                let b = fsBuildWriteStreamText()
                let seq = []
                let pm = b.create(J('a.txt')).then(() => seq.push('create'), () => seq.push('create failed'))
                b.write('x')
                await Promise.all([pm, b.end().then(() => seq.push('end'))])
                assert.deepEqual(seq, [errs.write ? 'create failed' : 'create', 'end'])
            }
        })

        it(`fsMergeFilesCore, the write stream fails in the middle of a part: not before the read stream is closed`, async function() {
            let J = box()
            fs.writeFileSync(J('p0'), '1'.repeat(300000)) //多塊, 失敗時尚未讀畢
            let g = gateFs(['read'], { write: native('ENOSPC') })
            let r = await heldThenDone(J, g, track(fsMergeFilesCore([J('p0')], J('t', 'a.txt'), { fs: g.fs, path })), 'read')
            assert.deepEqual([plain(r), fs.existsSync(J('p0'))], [failed('ENOSPC'), true])
        })

        it(`fsMergeFilesCore, the write stream fails while the read stream gives no data: settles with that error, the read stream is destroyed`, async function() {
            let J = box()
            fs.writeFileSync(J('p0'), 'x')
            let ws = new EventEmitter() //自製之寫入流: 先發出error, 銷毀後由本案發出close
            Object.assign(ws, { write: () => setImmediate(() => ws.emit('error', native('ENOSPC'))) && true, destroy: () => {} })
            let go = null
            let rs = new Readable({ //給一塊後不再有資料, 亦不結束; 其關閉由本案放行
                read() {},
                destroy(err, cb) {
                    go = () => cb(err)
                },
            })
            rs.push('x')
            let s = track(fsMergeFilesCore([J('p0')], J('t', 'a.txt'), { fs: { ...fs, createReadStream: () => rs, createWriteStream: () => ws }, path }))
            await until(() => go !== null, 'the read stream is destroyed')
            go() //此後切片之讀取得ERR_STREAM_PREMATURE_CLOSE, 不得取代最先之錯誤
            await quiet()
            assert.deepEqual([s.r, rs.closed], [null, true])
            ws.emit('close')
            await s.pm
            assert.deepEqual([plain(s.r), rs.destroyed, fs.existsSync(J('p0'))], [failed('ENOSPC'), true, true])
        })

        it(`fsDownloadFileCore: a pipeline that settles before the file is even opened leaves no temporary file, and its success is still a whole file`, async function() {
            let J = box()
            let rs = null
            let R = {
                fromWeb: (b) => {
                    rs = Readable.fromWeb(b)
                    return rs
                },
            }
            let g1 = gateFs()
            let r1 = await track(fsDownloadFileCore(url('ok'), J('a.txt'), { fs: g1.fs, Readable: R, pipeline: () => Promise.reject(new Error('early')) })).pm
            assert.deepEqual([plain(r1), fs.readdirSync(J()), rs.destroyed, g1.ss.write[0].closed], [{ e: ['failed to download: Error: early', 'E_NETWORK'] }, [], true, true])
            let early = async (a, b) => {
                a.pipe(b)
            }
            let r2 = await track(fsDownloadFileCore(url('ok'), J('a.txt'), { fs, Readable: R, pipeline: early })).pm
            assert.deepEqual([r2, fs.readdirSync(J()), fs.readFileSync(J('a.txt'), 'utf8')], [{ v: J('a.txt') }, ['a.txt'], 'hello'])
            let r3 = await track(fsDownloadFileCore(url('ok'), J('a.txt'), { fs: gateFs([], { write: native('ENOSPC') }).fs, Readable: R, pipeline: early })).pm
            assert.deepEqual([plain(r3), fs.readdirSync(J()), fs.readFileSync(J('a.txt'), 'utf8')], [failed('ENOSPC', DL), ['a.txt'], 'hello']) //pipeline完成之後寫入才失敗
        })

        it(`fsDownloadFileCore: the write stream can not be created: the body of the response is released`, async function() {
            let J = box()
            let rs = null
            let R = {
                fromWeb: (b) => {
                    rs = Readable.fromWeb(b)
                    return rs
                },
            }
            let createWriteStream = () => {
                throw native('EMFILE')
            }
            let r = await track(fsDownloadFileCore(url('ok'), J('a.txt'), { fs: { ...fs, createWriteStream }, Readable: R, pipeline })).pm
            assert.deepEqual([plain(r), rs.destroyed], [failed('EMFILE', DL), true])
        })

    })


    describe(`every function that hashes a file by a stream settles after the file is closed`, function() {

        let md5 = (c) => crypto.createHash('md5').update(c).digest('hex')
        let create64 = null
        let xxh = (c) => create64().update(Buffer.from(c)).digest().toString(16).padStart(16, '0')

        before(async function() {
            create64 = (await xxhashWasm()).create64
        })

        //HASH, 以串流讀檔計算雜湊之各函數: 被讀之檔皆於J('t')之內, 供核對「關閉前該資料夾不能改名、關閉後可以」; ok為成功之結果, badRead為讀取出錯(EIO)之結果
        let one = (J) => {
            fs.mkdirSync(J('t'))
            fs.writeFileSync(J('t', 'a.txt'), 'hello')
        }
        let two = (c) => (J) => {
            for (let k of ['s', 't']) {
                fs.mkdirSync(J(k, 'd'), { recursive: true })
                fs.writeFileSync(J(k, 'd', 'a.txt'), k === 's' ? 'hello' : c)
                fs.writeFileSync(J(k, 'd', 'b.txt'), 'same')
            }
        }
        //EIO, 讀取出錯之結果: 帶code之Error(R-FS-STATEERR-01)
        let EIO = { e: ['operation failed (code EIO)', 'EIO'] }
        let HASH = [
            {
                name: 'fsGetFileBasicHashCore',
                put: one,
                run: (J, f) => fsGetFileBasicHashCore(J('t', 'a.txt'), { fs: f, crypto, type: 'md5' }),
                ok: () => md5('hello'),
            },
            {
                name: 'fsGetFileXxHashCore',
                put: one,
                run: (J, f) => fsGetFileXxHashCore(J('t', 'a.txt'), { fs: f }),
                ok: () => xxh('hello'),
            },
            {
                name: 'fsTreeFolderWithHashCore',
                put: one,
                run: (J, f) => fsTreeFolderWithHashCore(J('t'), { fs: f, path, crypto }).then((vs) => vs.map((v) => v.hash)),
                ok: () => [md5('hello')],
            },
            {
                name: 'fsSyncFolderCore, nothing to copy',
                put: two('hello'),
                run: (J, f) => fsSyncFolderCore(J('s'), J('t'), { fs: f, path, crypto }),
                held: ['d', 'b.txt'],
                ok: () => false,
            },
            {
                name: 'fsSyncFolderCore, one file to copy and one unchanged',
                put: two('old'),
                run: (J, f) => fsSyncFolderCore(J('s'), J('t'), { fs: f, path, crypto }),
                held: ['d', 'b.txt'],
                ok: () => true,
            },
        ]
        for (let o of HASH) {

            it(`${o.name}, success: not before the read stream is closed, then the same result`, async function() {
                let J = box()
                o.put(J)
                let g = gateFs(['read'], {}, { pick: (p) => p === J('t', ...(o.held || ['a.txt'])) })
                assert.deepEqual(await heldThenDone(J, g, track(o.run(J, g.fs)), 'read', true), { v: o.ok() })
                await freed(J, g)
            })

            it(`${o.name}, reading fails: not before the read stream is closed, then the same error`, async function() {
                let J = box()
                o.put(J)
                let g = gateFs(['read'], { read: native('EIO') })
                assert.deepEqual(plain(await heldThenDone(J, g, track(o.run(J, g.fs)), 'read', !o.held)), EIO) //有來源者先讀來源, 出錯之檔不在J('t')之內
                await freed(J, g)
                assert.ok(g.ss.read.every((s) => s.closed))
            })

        }

        it(`the hash of files of 0 bytes up to several blocks, also of an exact multiple of the block, is the one of the whole content`, async function() {
            let J = box()
            for (let n of [0, 1, 65535, 65536, 65537, 131072, 200001]) {
                let c = Buffer.from(Array.from({ length: n }, (v, i) => (i * 7 + n) % 251))
                fs.writeFileSync(J('a.bin'), c)
                let r = [await fsGetFileBasicHashCore(J('a.bin'), { fs, crypto, type: 'md5' })]
                for (let chunkSize of [undefined, 65536, 1000]) {
                    r.push(await fsGetFileXxHashCore(J('a.bin'), { fs, chunkSize }))
                }
                assert.deepEqual([n, ...r], [n, md5(c), xxh(c), xxh(c), xxh(c)])
            }
        })

        it(`a stream that does not close by itself after reading (autoClose: false) is destroyed, no time is spent`, async function() {
            for (let o of HASH.slice(0, 2)) {
                let J = box()
                o.put(J)
                let g = gateFs([], {}, { optR: { autoClose: false } })
                await noTime(async () => {
                    let s = track(o.run(J, g.fs))
                    await until(() => s.r !== null, o.name)
                    assert.deepEqual([s.r, g.ss.read[0].closed], [{ v: o.ok() }, true])
                })
            }
        })

        //CORES, 以事件操作之讀取流(無closed屬性, 不自行發出close)餵兩支Core: end為讀畢(空內容), bad為使監聽器內出錯
        let mkRead = () => {
            let s = new EventEmitter()
            s.n = 0
            s.read = () => null
            s.destroy = () => {
                s.n++
            }
            return s
        }
        let CORES = [
            {
                name: 'fsGetFileBasicHashCore',
                run: (s) => fsGetFileBasicHashCore('x', { fs: mkFsReadStub(() => s), crypto, type: 'md5' }),
                end: (s) => s.emit('readable'),
                empty: () => md5(''),
                bad: (s) => {
                    s.read = () => {
                        throw new Error('boom')
                    }
                    s.emit('readable')
                },
            },
            {
                name: 'fsGetFileXxHashCore',
                run: (s) => fsGetFileXxHashCore('x', { fs: mkFsReadStub(() => s) }),
                end: (s) => s.emit('end'),
                empty: () => xxh(''),
                bad: (s) => s.emit('data', null),
            },
        ]

        //begin, 起跑並等監聽已掛上(xxHash須先載入wasm)
        let begin = async (o, s = mkRead()) => {
            let r = track(o.run(s))
            await until(() => s.listenerCount('error') > 0, 'the listeners are added')
            return { s, r }
        }
        for (let o of CORES) {

            it(`${o.name}: an error in a listener destroys the read stream, the rejection waits for its close`, async function() {
                await noTime(async () => {
                    let { s, r } = await begin(o)
                    o.bad(s)
                    await loops(3)
                    assert.deepEqual([r.r, s.n > 0], [null, true])
                    s.emit('close')
                    await r.pm
                    assert.deepEqual([r.r.e instanceof Error, 'code' in r.r.e], [true, false]) //監聽器內所拋而沒有錯誤碼之Error原樣拒絕(R-FS-STATEERR-01)
                })
            })

            it(`${o.name}: the first outcome is kept until the close: an error after the end of reading is ignored, an end after an error too`, async function() {
                await noTime(async () => {
                    let a = await begin(o)
                    o.end(a.s)
                    a.s.emit('error', 'late')
                    a.s.emit('close')
                    assert.deepEqual(await a.r.pm, { v: o.empty() })
                    let b = await begin(o)
                    b.s.emit('error', 'first')
                    o.end(b.s)
                    b.s.emit('error', 'late')
                    assert.ok(b.s.n > 0)
                    b.s.emit('close')
                    assert.deepEqual(await b.r.pm, { e: 'first' })
                })
            })

            it(`${o.name}, the read stream tells nothing about closing: settles after 5000ms, not before and not never`, async function() {
                for (let bFail of [false, true]) {
                    await noTime(async (clock) => {
                        let { s, r } = await begin(o)
                        if (bFail) {
                            s.emit('error', 'x')
                        }
                        else {
                            o.end(s)
                        }
                        await loops(3)
                        await clock.advance(4999)
                        assert.equal(r.r, null)
                        await clock.advance(1)
                        await until(() => r.r !== null, 'settled after 5000ms')
                        assert.deepEqual(r.r, bFail ? { e: 'x' } : { v: o.empty() })
                    })
                }
            })

            it(`${o.name}, the read stream closes before the reading ends or fails and has no closed: it is known, no time is spent`, async function() {
                await noTime(async () => {
                    for (let bFail of [false, true]) {
                        let { s, r } = await begin(o)
                        s.emit('close')
                        if (bFail) {
                            s.emit('error', 'x')
                        }
                        else {
                            o.end(s)
                        }
                        await loops(5)
                        assert.deepEqual(r.r, bFail ? { e: 'x' } : { v: o.empty() })
                    }
                })
            })

        }

        for (let o of CORES) {

            it(`${o.name}, destroying the read stream emits an error again: settles at once with the first outcome, it is destroyed once`, async function() {
                for (let once of [false, true]) {
                    for (let bFail of [true, false]) {
                        await noTime(async () => {
                            let { s, r } = await begin(o, noisy(Object.assign(new EventEmitter(), { read: () => null }), once))
                            if (bFail) {
                                s.emit('error', 'EIO first')
                            }
                            else {
                                o.end(s) //fsGetFileBasicHashCore於此已得結果, 其後之end才銷毀
                                if (s.n === 0) {
                                    s.emit('end')
                                }
                            }
                            await until(() => r.r !== null, 'settled')
                            assert.deepEqual([r.r, s.n], [bFail ? { e: 'EIO first' } : { v: o.empty() }, 1])
                        })
                    }
                }
            })

        }

        it(`genSettle: only the first call counts, null (no stream yet) settles at once`, async function() {
            await noTime(async () => {
                let vs = []
                let settle = genSettle()
                settle(null, (v) => vs.push(v), 1)
                settle(null, (v) => vs.push(v), 2)
                await loops(3)
                assert.deepEqual(vs, [1])
            })
        })

        //以for await讀取者不經waitClose: 內建讀取流讀畢後, 迴圈於其關閉後才結束(Node之行為, 故不套); 此行為改變時由本案轉紅
        it(`functions that read by for await: the loop of a built-in read stream ends only after it is closed`, async function() {
            let J = box()
            one(J)
            let g1 = gateFs(['read'])
            fs.createReadStream = g1.fs.createReadStream //本函數無opt.fs, 使用內建fs
            let r1 = await heldThenDone(J, g1, track(fsGetBinManifestEntry(J('t', 'a.txt'), { name: null })), 'read', true)
            assert.deepEqual(r1, { v: { sha256: sha('hello'), size: 5 } })
            let g2 = gateFs(['read'])
            let r2 = await heldThenDone(J, g2, track(SITES.find((o) => o.name === 'fsDownloadFileVerifyCore').run(J, g2.fs)), 'read', true)
            assert.deepEqual(r2, { v: J('t', 'a.txt') })
        })

    })


    //各站點建立串流後即監看close: 沒有closed屬性之串流於開始等待之前已發出close者, 不監看即無從得知而等滿5000ms(雜湊之兩站點見上)
    describe(`a stream that closes before the waiting starts and has no closed: it is known, no time is spent`, function() {

        it(`copyByStream, the read stream and the write stream`, async function() {
            await noTime(async () => {
                let mk = () => Object.assign(new EventEmitter(), { destroy: () => {}, pipe: () => {} })
                let pair = () => {
                    let r = mk()
                    let w = mk()
                    return { r, w, s: track(copyByStream('a', 'b', { fs: { createReadStream: () => r, createWriteStream: () => w } })) }
                }
                let a = pair()
                a.r.emit('close') //讀畢即關閉, 早於寫入流寫完
                a.w.emit('finish')
                a.w.emit('close')
                await loops(5)
                assert.deepEqual(a.s.r, { v: undefined }, 'the read stream')
                let b = pair()
                b.w.emit('close') //寫入流先關閉, 其後讀取才出錯
                b.r.emit('error', 'x')
                b.r.emit('close')
                await loops(5)
                assert.deepEqual(b.s.r, { e: 'x' }, 'the write stream')
            })
        })

        it(`fsMergeFilesCore, the read stream of the last part`, async function() {
            let J = box()
            fs.writeFileSync(J('p0'), 'hel')
            fs.writeFileSync(J('p1'), 'lo')
            let g = gateFs([], {}, { mark: hide, markR: hide })
            await noTime(async () => {
                let s = track(fsMergeFilesCore([J('p0'), J('p1')], J('t', 'a.txt'), { fs: g.fs, path }))
                await until(() => s.r !== null, 'settled')
                assert.deepEqual([s.r, fs.readFileSync(J('t', 'a.txt'), 'utf8')], [{ v: { filename: 'a.txt', path: J('t', 'a.txt') } }, 'hello'])
            })
        })

        it(`fsMergeFilesCore, the write stream`, async function() {
            let J = box()
            fs.writeFileSync(J('p0'), 'x')
            let ws = new EventEmitter()
            Object.assign(ws, {
                write: (c, cb) => {
                    cb()
                    return true
                },
                end: () => {},
                destroy: () => {},
            })
            let rs = {
                async *[Symbol.asyncIterator]() {
                    yield Buffer.from('x')
                    ws.emit('close') //寫入流先關閉, 其後讀取才出錯
                    throw native('EIO')
                },
            }
            await noTime(async () => {
                let s = track(fsMergeFilesCore([J('p0')], J('t', 'a.txt'), { fs: { ...fs, createReadStream: () => rs, createWriteStream: () => ws }, path }))
                await until(() => s.r !== null, 'settled')
                assert.deepEqual([plain(s.r), fs.existsSync(J('p0'))], [{ e: ['operation failed (code EIO)', 'EIO'] }, true])
            })
        })

        it(`fsDownloadFileCore, the write stream (closed before the pipeline settles)`, async function() {
            let J = box()
            let g = gateFs([], {}, { mark: hide })
            let fetchReal = globalThis.fetch
            globalThis.fetch = async () => new Response('hello') //不用真實之fetch: 其內部計時器會落入假時鐘
            try {
                await noTime(async () => {
                    let s = track(fsDownloadFileCore('http://127.0.0.1:1/a', J('a.txt'), { fs: g.fs, Readable, pipeline }))
                    await until(() => s.r !== null, 'settled')
                    assert.deepEqual([s.r, fs.readFileSync(J('a.txt'), 'utf8')], [{ v: J('a.txt') }, 'hello'])
                })
            }
            finally {
                globalThis.fetch = fetchReal
            }
        })

        it(`fsDownloadFileVerifyCore, the write stream (closed before the pipeline settles): a success, not E_FS after 5s`, async function() {
            let J = box()
            let g = gateFs([], {}, { mark: hide })
            let o = SITES.find((v) => v.name === 'fsDownloadFileVerifyCore')
            assert.deepEqual(await track(o.run(J, g.fs)).pm, { v: o.ok(J) })
        })

    })


    //銷毀時同步再發出error之自製串流(R-FS-STREAM-DONE-01規則2、5): 不得與各函數之error監聽互相呼叫而不落定, 回報者為最先之錯誤; 假時鐘不推進, 能落定者即未等滿5000ms(雜湊之兩站點見上)
    describe(`a stream that emits an error again while it is destroyed: settles at once with the first error`, function() {

        //run, 不經網路(globalThis.fetch以替身取代: 真實之fetch其內部計時器會落入假時鐘), 於不推進之假時鐘下執行並等其落定
        let run = async (fun) => {
            let fetchReal = globalThis.fetch
            globalThis.fetch = async () => new Response('hello')
            try {
                return await noTime(async () => {
                    let s = track(fun())
                    await until(() => s.r !== null, 'settled')
                    return s.r
                })
            }
            finally {
                globalThis.fetch = fetchReal
            }
        }

        for (let o of SITES) {
            for (let once of [false, true]) {

                it(`${o.name}, the write stream, ${once ? 'the first time' : 'each time'}`, async function() {
                    let J = box()
                    o.put(J)
                    let mark = (s) => {
                        noisy(s, once).write = () => { //最先之錯誤於收到內容時發出
                            s.emit('error', native('ENOSPC'))
                            return true
                        }
                    }
                    assert.deepEqual(plain(await run(() => o.run(J, gateFs([], {}, { mark }).fs))), o.bad)
                })

                if (o.badRead) {
                    it(`${o.name}, the read stream, ${once ? 'the first time' : 'each time'}`, async function() {
                        let J = box()
                        o.put(J)
                        let markR = (s) => {
                            noisy(s, once)._read = () => s.emit('error', native('EIO'))
                        }
                        assert.deepEqual(plain(await run(() => o.run(J, gateFs([], {}, { markR }).fs))), o.badRead)
                    })
                }

            }
        }

        it(`fsMergeFilesCore, the read stream is not one of Node and has no listener of error: it is still closed`, async function() {
            let J = box()
            fs.writeFileSync(J('p0'), 'x')
            let closed = 0
            let rs = noisy(Object.assign(new EventEmitter(), {
                async *[Symbol.asyncIterator]() {
                    yield Buffer.from('x')
                },
            }))
            rs.on('close', () => closed++)
            let ws = noisy(new EventEmitter())
            ws.write = () => {
                ws.emit('error', native('ENOSPC'))
                return true
            }
            let r = await run(() => fsMergeFilesCore([J('p0')], J('t', 'a.txt'), { fs: { ...fs, createReadStream: () => rs, createWriteStream: () => ws }, path }))
            assert.deepEqual([plain(r), rs.n, ws.n, closed, fs.existsSync(J('p0'))], [{ e: ['operation failed (code ENOSPC)', 'ENOSPC'] }, 1, 1, 1, true])
        })

        //src, 回應本體之讀取流: 不給內容, 被讀取時發出最先之錯誤
        let R = {
            ...Readable,
            fromWeb: () => noisy(new Readable({
                read() {
                    this.emit('error', native('EIO'))
                },
            })),
        }

        it(`fsDownloadFileCore and fsDownloadFileVerifyCore, the stream of the response`, async function() {
            let J = box()
            let r1 = await run(() => fsDownloadFileCore('http://127.0.0.1:1/a', J('a.txt'), { fs, Readable: R, pipeline }))
            assert.deepEqual(plain(r1), { e: ['failed to download: operation failed (code EIO)', 'EIO'] })
            let r2 = await run(() => fsDownloadFileVerifyCore('http://127.0.0.1:1/a', J('a.txt'), { sha256: sha('hello') }, { fs, crypto, Readable: R, pipeline, fetch: async () => new Response('hello'), maxAttempts: 1 }))
            assert.deepEqual([r2.e.code, r2.e.message.includes('EIO'), r2.e.message.includes('aborted')], ['E_NETWORK', true, false])
            assert.deepEqual(fs.readdirSync(J()), [])
        })

        it(`fsDownloadFileCore, the write stream reports two errors after the pipeline settles: the first one is reported`, async function() {
            let J = box()
            let ws = new EventEmitter()
            let r = track(fsDownloadFileCore(url('ok'), J('a.txt'), { fs: { ...fs, createWriteStream: () => ws }, Readable, pipeline: async () => {} }))
            await until(() => ws.listenerCount('error') > 0, 'the write stream is created')
            await quiet()
            ws.emit('error', native('ENOSPC'))
            ws.emit('error', native('EIO'))
            ws.emit('close')
            await r.pm
            assert.deepEqual(plain(r.r), { e: ['failed to download: operation failed (code ENOSPC)', 'ENOSPC'] })
        })

        it(`fsDownloadFileVerifyCore, the given pipeline fails by itself: that error is reported, not what destroying the write stream emits or throws`, async function() {
            let throws = (s) => {
                let org = s.destroy
                s.destroy = function(...v) {
                    org.apply(this, v)
                    throw new Error('can not destroy')
                }
            }
            for (let mark of [noisy, throws]) {
                let J = box()
                let r = await run(() => fsDownloadFileVerifyCore('http://127.0.0.1:1/a', J('a.txt'), { sha256: sha('hello') }, { fs: gateFs([], {}, { mark }).fs, crypto, Readable, pipeline: () => Promise.reject(new Error('early')), fetch: async () => new Response('hello'), maxAttempts: 1 }))
                assert.deepEqual([r.e.code, r.e.message.includes('early'), fs.readdirSync(J())], ['E_NETWORK', true, []])
            }
        })

    })


    describe(`waitClose`, function() {

        //stub, 只有事件之串流; closed未給者沒有該屬性
        let stub = (closed) => {
            let s = new EventEmitter()
            if (closed !== undefined) {
                s.closed = closed
            }
            return s
        }
        let timed = async (fun) => {
            let clock = newClock()
            try {
                await fun(clock)
            }
            finally {
                clock.restore()
            }
        }

        it(`null and a stream that is already closed: true without waiting, no listener is left`, async function() {
            await timed(async () => {
                let s = stub(true)
                assert.deepEqual([await waitClose(null), await waitClose(s), s.listenerCount('close')], [true, true, 0])
            })
        })

        it(`the close event: true at once, the listener and the timers are removed`, async function() {
            for (let closed of [undefined, false]) {
                await timed(async (clock) => {
                    let s = stub(closed)
                    let w = track(waitClose(s))
                    await clock.advance(100)
                    assert.deepEqual([w.r, s.listenerCount('close')], [null, 1])
                    s.emit('close')
                    assert.deepEqual([await w.pm, s.listenerCount('close')], [{ v: true }, 0])
                    let n = 0
                    Object.defineProperty(s, 'closed', {
                        get() {
                            n++
                            return false
                        },
                    })
                    await clock.advance(100)
                    assert.equal(n, 0) //輪詢已停止
                })
            }
        })

        it(`closed turns true without a close event: true at the next check, every 20ms`, async function() {
            await timed(async (clock) => {
                let s = stub(false)
                let w = track(waitClose(s))
                await clock.advance(25)
                s.closed = true
                await clock.advance(14)
                assert.equal(w.r, null)
                await clock.advance(1)
                assert.deepEqual([w.r, s.listenerCount('close')], [{ v: true }, 0])
            })
        })

        it(`neither: false at 5000ms, not before; only the value true of closed counts`, async function() {
            for (let closed of [undefined, false, 1, 'true', Promise.resolve(true)]) {
                await timed(async (clock) => {
                    let s = stub(closed)
                    let w = track(waitClose(s))
                    await clock.advance(4999)
                    assert.equal(w.r, null)
                    await clock.advance(1)
                    assert.deepEqual([w.r, s.listenerCount('close')], [{ v: false }, 0])
                })
            }
        })

        it(`a stream that gives no way to know (no on, no closed): false without waiting; with closed only, it is checked`, async function() {
            await timed(async (clock) => {
                let thrower = {
                    get closed() {
                        throw new Error('x')
                    },
                }
                assert.deepEqual([await waitClose({}), await waitClose(undefined), await waitClose(thrower)], [false, false, false])
                let s = { closed: false }
                let w = track(waitClose(s))
                await clock.advance(30)
                assert.equal(w.r, null)
                s.closed = true
                await clock.advance(10)
                assert.deepEqual(w.r, { v: true })
            })
        })

        it(`watchClose: a close event before the waiting is known although there is no closed; it returns the stream`, async function() {
            await timed(async () => {
                let s = stub()
                assert.equal(watchClose(s), s)
                s.emit('close')
                assert.equal(await waitClose(s), true)
                assert.deepEqual([watchClose(undefined), watchClose(5)], [undefined, 5]) //沒有on者略過而不拋錯
            })
        })

        it(`a stream without removeListener can be waited for`, async function() {
            let h = null
            let w = waitClose({
                on: (ev, f) => {
                    h = f
                },
            })
            h()
            assert.equal(await w, true)
        })

        it(`destroyStream: null and streams whose destroy is missing or throws are skipped`, function() {
            let n = 0
            for (let s of [null, undefined, {}, {
                destroy: () => {
                    n++
                    throw new Error('x')
                },
            }]) {
                destroyStream(s)
            }
            assert.equal(n, 1)
        })

        it(`destroyStream: a stream is destroyed only once, an error that it emits meanwhile does not stop it although nobody listens`, function() {
            let seq = []
            let s = new EventEmitter()
            s.destroy = () => {
                seq.push('destroy')
                s.emit('error', new Error('x'))
                seq.push('close')
            }
            destroyStream(s)
            destroyStream(s)
            assert.deepEqual(seq, ['destroy', 'close'])
        })

    })


    describe(`copyByStream`, function() {

        //pair, 以事件操作之讀寫兩端
        let pair = () => {
            let mk = () => {
                let s = new EventEmitter()
                s.n = 0
                s.destroy = () => {
                    s.n++
                }
                return s
            }
            let r = mk()
            let w = mk()
            r.pipe = () => {}
            return { r, w, fs: { createReadStream: () => r, createWriteStream: () => w } }
        }

        it(`the first error is kept, any value of it is a failure, both ends are destroyed`, async function() {
            for (let v of [null, undefined, 0, 'x']) {
                let { r, w, fs: f } = pair()
                let s = track(copyByStream('a', 'b', { fs: f }))
                r.emit('error', v)
                w.emit('error', new Error('later'))
                r.emit('close')
                await loops(2)
                assert.equal(s.r, null)
                w.emit('close')
                await s.pm
                assert.deepEqual([s.r, r.n > 0, w.n > 0], [{ e: v }, true, true])
            }
        })

        it(`after everything is written: an error of the read stream is ignored, one of the write stream is a failure`, async function() {
            for (let bad of ['r', 'w']) {
                let p = pair()
                let s = track(copyByStream('a', 'b', { fs: p.fs }))
                p.w.emit('finish')
                p[bad].emit('error', 'late')
                p.r.emit('close')
                p.w.emit('close')
                await s.pm
                assert.deepEqual([s.r, p.r.n > 0], [bad === 'r' ? { v: undefined } : { e: 'late' }, true])
            }
        })

        it(`destroying an end emits an error again: settles at once with the first error, a finished copy stays a success, each end is destroyed once`, async function() {
            for (let once of [false, true]) {
                for (let bad of ['r', 'w', null]) {
                    let p = { r: noisy(new EventEmitter(), once), w: noisy(new EventEmitter(), once) }
                    p.r.pipe = () => {}
                    await noTime(async () => {
                        let s = track(copyByStream('a', 'b', { fs: { createReadStream: () => p.r, createWriteStream: () => p.w } }))
                        if (bad !== null) {
                            p[bad].emit('error', 'first')
                        }
                        else {
                            p.w.emit('finish')
                            p.w.emit('close')
                        }
                        await until(() => s.r !== null, 'settled')
                        assert.deepEqual([s.r, p.r.n, p.w.n], bad !== null ? [{ e: 'first' }, 1, 1] : [{ v: undefined }, 1, 0])
                    })
                }
            }
        })

        it(`the write stream can not be created and destroying the read stream emits an error: settles at once with the first one`, async function() {
            let r = noisy(new EventEmitter())
            let fsBad = {
                createReadStream: () => r,
                createWriteStream: () => {
                    throw native('EMFILE')
                },
            }
            await noTime(async () => {
                let s = track(copyByStream('a', 'b', { fs: fsBad }))
                await until(() => s.r !== null, 'settled')
                assert.deepEqual([plain(s.r), r.n], [{ e: ['EMFILE: injected', 'EMFILE'] }, 1])
            })
        })

        it(`the write stream can not be created: the read stream is destroyed and closed before the rejection`, async function() {
            let J = box()
            fs.writeFileSync(J('a.txt'), 'x')
            let g = gateFs(['read'])
            let s = track(copyByStream(J('a.txt'), `${J('b')}\u0000`, { fs: g.fs }))
            let r = await heldThenDone(J, g, s, 'read')
            assert.deepEqual([r.e.code, g.ss.read[0].closed, g.ss.write.length], ['ERR_INVALID_ARG_VALUE', true, 0])
        })

    })


    describe(`the sites in src`, function() {

        it(`createWriteStream is called only by the listed files, and each of them waits by the shared waitClose`, function() {
            let fd = path.resolve('./src')
            let c = {}
            for (let fn of fs.readdirSync(fd).filter((v) => v.endsWith('.mjs'))) {
                let code = fs.readFileSync(path.join(fd, fn), 'utf8')
                if (code.includes('createWriteStream')) {
                    let r = countCalls(code, ['createWriteStream', 'waitClose', 'copyByStream', 'destroyStream'])
                    if (Object.keys(r).length > 0) {
                        c[fn] = r
                    }
                }
                assert.ok(fn === '_fsStreamDone.mjs' || !/function waitClose\b|let waitClose\b/.test(code), fn) //等關閉只有一份實作
            }
            assert.deepEqual(c, { //新增以串流寫檔者: 依R-FS-STREAM-DONE-01處理後加入本表與規則帳本之站點表, 並於上方SITES加案
                '_fsStreamDone.mjs': { createWriteStream: 1, waitClose: 3, destroyStream: 3 },
                'fsBuildWriteStreamText.mjs': { createWriteStream: 1, waitClose: 2 },
                'fsCopyFileCore.mjs': { copyByStream: 1 },
                'fsCopyFolderCore.mjs': { copyByStream: 1 },
                'fsDownloadFileCore.mjs': { createWriteStream: 1, waitClose: 2, destroyStream: 2 },
                'fsDownloadFileVerifyCore.mjs': { createWriteStream: 1, waitClose: 2, destroyStream: 1 },
                'fsMergeFilesCore.mjs': { createWriteStream: 1, waitClose: 2, destroyStream: 2 },
            })
            assert.ok(!fs.readFileSync(path.join(fd, 'index.mjs'), 'utf8').includes('_fsStreamDone')) //內部使用, 不公開
        })

        it(`createReadStream is called only by the listed files; those that hash by events settle by the shared genSettle; a direct destroy is only at the listed files`, function() {
            let fd = path.resolve('./src')
            let c = {}
            for (let fn of fs.readdirSync(fd).filter((v) => v.endsWith('.mjs'))) {
                let code = fs.readFileSync(path.join(fd, fn), 'utf8')
                if (/create(Read|Write)Stream/.test(code)) {
                    let r = countCalls(code, ['createReadStream', 'genSettle', 'destroy'])
                    if (Object.keys(r).length > 0) {
                        c[fn] = r
                    }
                }
            }
            assert.deepEqual(c, { //新增以串流讀檔者: 依R-FS-STREAM-DONE-01處理後加入本表與規則帳本之讀取流站點表; destroy為不經destroyStream而直接銷毀者(規則7, 皆為for await或toWeb之讀取流)
                '_fsStreamDone.mjs': { createReadStream: 1, destroy: 1 },
                'fsBuildReadStreamText.mjs': { createReadStream: 1 }, //以close事件回報
                'fsBuildWriteStreamText.mjs': { destroy: 1 }, //opt.atomic之destroy(): 須以ABORT_ERR銷毀, 該錯誤即create之Promise之拒絕值
                'fsDownloadFileVerifyCore.mjs': { createReadStream: 1, destroy: 1 }, //for await
                'fsEnsureBinsCore.mjs': { createReadStream: 3, destroy: 3 }, //for await兩處, 另一處交Readable.toWeb
                'fsGetBinManifestEntry.mjs': { createReadStream: 1, destroy: 1 }, //for await
                'fsGetFileBasicHashCore.mjs': { createReadStream: 1, genSettle: 1 },
                'fsGetFileXxHashCore.mjs': { createReadStream: 1, genSettle: 1 },
                'fsMergeFilesCore.mjs': { createReadStream: 1 },
            })
        })

    })

})
