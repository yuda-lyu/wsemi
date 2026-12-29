import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsEvem from '../src/fsEvem.mjs'
import { traceRec } from './tools/timeKit.mjs'
import { waitUntil, withFakeChokidar, fiveOnTrace, collectUnhandled } from './tools/fsWatchKit.mjs'


describe(`fsEvem`, function() {

    //guard, 等事件之防懸置上限(只防懸置, 真實檔案監看每個事件約2.1秒內到達)
    let guard = 45000

    //test, 事件經chokidar(fsWatchFolder, awaitWriteFinish穩定期約2.1秒)送達, 事件來源是作業系統與chokidar而非被測函數之計時器, 不能用假時鐘
    //  原以setInterval每3000ms發一個事件並與獨立之12000ms結束計時器賽跑, 負載下第3筆晚於12秒而少一筆, 或相鄰兩次寫入被合併(R-TRACE-01)
    //  改為步進式: 起始先等ready, 每發一個事件就等該事件經監看送達本程序監聽器(onTrace之emit事件)才發下一個; 預期同原案[1,2,3]
    let test = async () => {
        let fd = './_evps'

        fsDeleteFolder(fd)

        let ms = []
        let tr = traceRec({ guard })
        let ev = fsEvem({ onTrace: tr.on })

        ev.on('conut', (msg) => {
            // console.log('conut', msg)
            ms.push(msg)
        })

        let types = []
        try {

            //內部watcher就緒(初始掃描完成)後, 其後寫入之事件檔案才經穩定期被接收
            await tr.wait((e) => e.type === 'ready')

            for (let n = 1; n <= 3; n++) {
                let from = tr.mark()
                ev.emit('conut', n)
                await tr.wait((e) => e.type === 'emit' && e.evName === 'conut', from)
            }

            types = tr.types()

        }
        finally {
            ev.clear()
        }

        return { ms, types, events: tr.events }
    }
    // await test()
    //     .catch((err) => {
    //         console.log(err)
    //     })
    // conut 1
    // conut 2
    // conut 3
    let ms = [1, 2, 3]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await test()
        let rr = ms
        assert.strict.deepStrictEqual(r.ms, rr)
        //觀察回調: 資料夾本身之addDir被略過(kind)、ready後每次emit先寫出事件檔案(write)再經監看送達本程序(emit), 無其他略過
        assert.strict.deepStrictEqual(r.types, ['skip', 'ready', 'write', 'emit', 'write', 'emit', 'write', 'emit'])
        let sk = r.events[0]
        assert.strict.deepStrictEqual({ reason: sk.reason, kind: sk.kind }, { reason: 'kind', kind: 'addDir' })
        assert.strict.deepStrictEqual(r.events.filter((e) => e.type === 'write' || e.type === 'emit').every((e) => e.evName === 'conut'), true)
    })

    //
    //以下為語意案(R-TRACE-01), 各用專屬夾具資料夾
    //

    //mkFx, 建立夾具資料夾: foo為合法事件檔案({ pkg, time }), bad.txt內容非JSON, num.txt內容為合法JSON但非物件, emp為空檔案
    let mkFx = (fd) => {
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        fs.writeFileSync(`${fd}/foo`, JSON.stringify({ pkg: { a: 1 }, time: 't1' }), 'utf8')
        fs.writeFileSync(`${fd}/bad.txt`, 'not json', 'utf8')
        fs.writeFileSync(`${fd}/num.txt`, '123', 'utf8')
        fs.writeFileSync(`${fd}/emp`, '', 'utf8')
        for (let n of ['foo', 'bad.txt', 'num.txt', 'emp']) {
            fs.utimesSync(`${fd}/${n}`, new Date(Date.now() - 60000), new Date(Date.now() - 60000)) //較早寫入者於初次掃描即通知(近期寫入者須待其寫完, R-WATCH-WRITE-01)
        }
    }

    it(`should skip events of non add/change kinds or of content that is not a non-empty object, and emit the others to the local listeners after emit is notified`, async function() {
        //JSDoc: 事件檔案內容變更由watcher接收再於本地派發; 以初始掃描(穩定期之前)同步送達夾具之各檔案
        let fd = './_test_fsEvem_s1'
        mkFx(fd)
        let tr = traceRec({ guard })
        let order = []
        let ev = fsEvem({
            fd,
            timeInterval: 20,
            onTrace: (e) => {
                order.push('trace:' + e.type + (e.evName ? ':' + e.evName : ''))
                tr.on(e)
            },
        })
        let got = []
        ev.on('foo', (pkg, time) => {
            order.push('listener:foo')
            got.push([pkg, time])
        })
        try {
            await tr.wait((e) => e.type === 'ready')

            //初始掃描: 資料夾本身addDir被略過(kind), 三個內容不合者被略過(content), 合法者派發; 檔案之順序依掃描而定故排序後比較
            let sk = tr.events.filter((e) => e.type === 'skip').map((e) => `${e.reason}|${e.kind}|${e.evName}`)
            assert.strict.deepStrictEqual(sk.filter((s) => s.startsWith('kind|')).length, 1)
            assert.strict.deepStrictEqual(sk.filter((s) => s.startsWith('kind|'))[0].startsWith('kind|addDir|'), true)
            //事件名稱即檔名(含副檔名), 與emit寫出者一致(wsemi-run09: 原以getFileTrueName去掉最後一段, 含.之名稱收端還原錯誤)
            assert.strict.deepStrictEqual(sk.filter((s) => s.startsWith('content|')).sort(), ['content|add|bad.txt', 'content|add|emp', 'content|add|num.txt'])
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'emit').map((e) => e.evName), ['foo'])
            assert.strict.deepStrictEqual(got, [[{ a: 1 }, 't1']])
            //emit事件緊接於監聽器之前(先通知再派發)
            assert.strict.deepStrictEqual(order.indexOf('trace:emit:foo') + 1, order.indexOf('listener:foo'))

            //寫出: emit一個事件即同步寫出事件檔案並通知write(evName); 事件檔案內容為{ pkg, time }
            let from = tr.mark()
            ev.emit('ping', { n: 1 })
            let ws = tr.events.slice(from)
            assert.strict.deepStrictEqual(ws.map((e) => `${e.type}|${e.evName}`), ['write|ping'])
            let c = JSON.parse(fs.readFileSync(`${fd}/ping`, 'utf8'))
            assert.strict.deepStrictEqual([c.pkg, typeof c.time], [{ n: 1 }, 'string'])

            //寫出失敗(事件名稱為空字串致寫入目標為資料夾)同步拋錯, 不通知write
            let from2 = tr.mark()
            assert.throws(() => ev.emit('', 1))
            assert.strict.deepStrictEqual(tr.types(from2), [])

            //本地派發(msg含keySys者不寫檔): 先通知emit再派發給監聽器, 不寫檔
            let loc = []
            ev.on('loc', (pkg, time) => loc.push([pkg, time]))
            let from3 = tr.mark()
            ev.emit('loc', { '[::pkg_content::]': { pkg: 'P', time: 'T' } })
            assert.strict.deepStrictEqual(tr.types(from3), ['emit'])
            assert.strict.deepStrictEqual(loc, [['P', 'T']])
            assert.strict.deepStrictEqual(fs.existsSync(`${fd}/loc`), false)
        }
        finally {
            ev.clear()
            fsDeleteFolder(fd)
        }
    })

    it(`should notify clear once and nothing afterwards`, async function() {
        //JSDoc: clear為停止全部監聽(並只刪除本實例寫入之事件檔, 第802項④); clear後不再通知
        let fd = './_test_fsEvem_s2'
        mkFx(fd)
        let tr = traceRec({ guard })
        let ev = fsEvem({ fd, timeInterval: 20, onTrace: tr.on })
        try {
            await tr.wait((e) => e.type === 'ready')
            let from = tr.mark()
            ev.clear()
            ev.clear()
            assert.strict.deepStrictEqual(tr.types(from), ['clear'])

            //clear後之emit(夾具資料夾非本實例建立而保留, 寫入成功; 寫入失敗時同步拋錯; 皆不通知)
            try {
                ev.emit('x', 1)
            }
            catch (err) {}
            assert.strict.deepStrictEqual(tr.types(from), ['clear'])
        }
        finally {
            ev.clear()
            fsDeleteFolder(fd)
        }
    })

    //
    //以下為P3/P4案(R-TRACE-01)
    //

    //runP3, 預先建好夾具, 初始掃描(穩定期之前)即同步送達合法事件檔案, 故不需等ready與穩定期
    let runP3 = async (onTrace) => {
        let fd = './_test_fsEvem_p3'
        mkFx(fd)
        let got = []
        let errs = []
        let ev = fsEvem({ fd, timeInterval: 20, onTrace })
        ev.on('error', (e) => errs.push(e.fun))
        ev.on('foo', (pkg, time) => got.push([pkg, time]))
        try {
            await waitUntil(() => got.length >= 1)
        }
        finally {
            ev.clear()
            fsDeleteFolder(fd)
        }
        return { got, errs }
    }

    it(`should behave the same without onTrace, with a recording onTrace, and with a throwing, rejecting or invalid onTrace`, async function() {
        //R-TRACE-01 P3: 未傳觀察回調時之對外行為不變; P4: 回調之拋錯與回傳值不影響事件傳遞、不產生未處理之rejection
        let rec = traceRec()
        let { result: rs, un } = await collectUnhandled(async () => {
            let rs = []
            for (let { onTrace } of fiveOnTrace(rec.on)) {
                rs.push(await runP3(onTrace))
            }
            return rs
        })
        let rr = { got: [[{ a: 1 }, 't1']], errs: [] }
        assert.strict.deepStrictEqual([rs, un], [[rr, rr, rr, rr, rr], []])
        assert.strict.deepStrictEqual(rec.events.length > 0, true)
    })

    it(`should dispatch no event to the listeners after clear, also when clear is called within the onTrace callback of emit or fail (fake chokidar)`, async function() {
        //JSDoc: clear為停止全部監聽, 呼叫後不再派發收到之事件; 觀察回調為同步呼叫, 於其內clear者自該次起即停止
        let fd = './_test_fsEvem_f2'
        try {
            for (let at of ['emit', 'fail', 'none']) { //none為對照: 不於回調內呼叫clear
                mkFx(fd)
                fsCreateFolder(`${fd}/dir`) //以資料夾充作讀不到之事件檔
                await withFakeChokidar(async (ws) => {
                    let got = []
                    let types = []
                    let ev = fsEvem({
                        fd,
                        timeInterval: 20,
                        onTrace: (e) => {
                            types.push(e.type)
                            if (e.type === at) {
                                ev.clear()
                            }
                        },
                    })
                    ev.on('foo', () => got.push('foo'))
                    ev.on('error', (m) => got.push(`error ${m.fun}`))
                    try {
                        await waitUntil(() => ws.length > 0)
                        let w = ws[0]
                        w.emit('all', 'add', path.resolve(`${fd}/${at === 'fail' ? 'dir' : 'foo'}`), undefined)
                        if (at === 'none') {
                            w.emit('all', 'add', path.resolve(`${fd}/dir`), undefined)
                        }
                        assert.strict.deepStrictEqual([got, types.filter((t) => t !== 'ready')], { emit: [[], ['emit', 'clear']], fail: [[], ['fail', 'clear']], none: [['foo', 'error readEvent'], ['emit', 'fail']] }[at], at)
                    }
                    finally {
                        ev.clear()
                    }
                })
            }
        }
        finally {
            fsDeleteFolder(fd)
        }
    })

    it(`should not forward onTrace to the inner fsWatchFolder, and attach the same watcher listeners whatever onTrace is (fake chokidar)`, async function() {
        //P3: 事件流不混(只有本函數之type, 無內部之tick、watch等); ready一律監聽(內部據以分辨初次掃描, R-WATCH-WRITE-01), 不依onTrace而異
        let fd = './_test_fsEvem_f3'
        mkFx(fd)
        try {
            let rec = traceRec()
            let counts = []
            await withFakeChokidar(async (ws) => {
                for (let { onTrace } of fiveOnTrace(rec.on)) {
                    let n = ws.length
                    let ev = fsEvem({ fd, timeInterval: 20, onTrace })
                    try {
                        await waitUntil(() => ws.length > n)
                        let w = ws[n]
                        counts.push([w.listenerCount('all'), w.listenerCount('error'), w.listenerCount('ready')])
                        w.emit('ready')
                    }
                    finally {
                        ev.clear()
                        mkFx(fd)
                    }
                }
            })
            assert.strict.deepStrictEqual(counts, [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]])
            //紀錄器只收到本函數之type(ready與clear), 無內部fsWatchFolder之tick、watch、unwatch、closed等
            assert.strict.deepStrictEqual(rec.types(), ['ready', 'clear'])
        }
        finally {
            fsDeleteFolder(fd)
        }
    })

    it(`should notify frozen events of fixed primitive fields per type with no receiver (fake chokidar)`, async function() {
        //JSDoc opt.onTrace: 事件為凍結物件{ type, ... }, 欄位依type列舉且皆為原始值; 回調不帶接收者呼叫(R-TRACE-01 P4: 唯讀快照、最少欄位、不暴露內部可變狀態)
        let fd = './_test_fsEvem_f4'
        mkFx(fd)
        try {
            let meta = []
            let rec = traceRec({ guard })
            let onTrace = function(e) {
                meta.push([this, Object.isFrozen(e)])
                rec.on(e)
            }
            await withFakeChokidar(async (ws) => {
                let ev = fsEvem({ fd, timeInterval: 20, onTrace })
                ev.on('foo', () => {})
                try {
                    await waitUntil(() => ws.length > 0)
                    let w = ws[0]
                    w.emit('ready') //ready
                    w.emit('all', 'addDir', path.resolve(fd), undefined) //skip(kind)
                    w.emit('all', 'add', path.resolve(`${fd}/foo`), undefined) //emit
                    w.emit('all', 'add', path.resolve(`${fd}/bad.txt`), undefined) //skip(content)
                    ev.emit('ping', { n: 1 }) //write
                }
                finally {
                    ev.clear() //clear
                }
            })
            let keys = {}
            for (let e of rec.events) {
                keys[e.type] = Object.keys(e).sort().join(',')
            }
            assert.strict.deepStrictEqual(keys, {
                ready: 'type',
                skip: 'evName,kind,reason,type',
                emit: 'evName,type',
                write: 'evName,type',
                clear: 'type',
            })
            assert.strict.deepStrictEqual(rec.types(), ['ready', 'skip', 'emit', 'skip', 'write', 'clear'])
            //欄位皆為原始值(數字、字串、布林或null)
            assert.strict.deepStrictEqual(rec.events.every((e) => Object.values(e).every((v) => v === null || ['number', 'string', 'boolean'].includes(typeof v))), true)
            //事件為凍結物件, 回調不帶接收者(this為undefined)
            assert.strict.deepStrictEqual(meta.length > 0 && meta.every(([self, frozen]) => self === undefined && frozen), true)
            //各type之取值
            assert.strict.deepStrictEqual(rec.events.filter((e) => e.type === 'skip').map((e) => `${e.reason}|${e.kind}|${e.evName}`).map((s) => s.replace(/\|[^|]*$/, '|')), ['kind|addDir|', 'content|add|'])
            assert.strict.deepStrictEqual(rec.events.filter((e) => e.type === 'emit' || e.type === 'write').map((e) => `${e.type}|${e.evName}`), ['emit|foo', 'write|ping'])
        }
        finally {
            fsDeleteFolder(fd)
        }
    })

    //
    //以下為事件名稱安全案(wsemi-run09, 見sgud/rule/rulebook_fs.md R-FS-EVEM-NAME-01)
    //  JSDoc: 事件名稱即事件檔案之檔名, 須為單一安全檔名; 不得使寫入目標離開事件資料夾, 含.之名稱須原樣送達
    //

    //mkRoot, 夾具根資料夾root(內含inner, inner內含事件資料夾fd), 供偵測是否有檔案寫到事件資料夾之外(上一層為inner, 上上層為root, 皆在夾具內)
    let mkRoot = (root) => {
        fsDeleteFolder(root)
        fsCreateFolder(`${root}/inner`)
        return `${root}/inner/fd`
    }

    //names
    let namesEscape = (root) => [
        '../escape', //上一層
        '..\\escape', //上一層(反斜線)
        '../../escape2', //上上層
        'sub/x', //子資料夾
        'sub\\x', //子資料夾(反斜線)
        path.resolve(root, 'inner', 'abs_escape'), //絕對路徑(位於夾具內, 修前會寫到事件資料夾之外)
        '.', //目前資料夾
        '..', //上一層資料夾
    ]
    let namesUnsafe = [
        '', //空字串
        'a:b', //NTFS替代資料流/磁碟機代號
        'a*b', 'a?b', 'a<b', 'a>b', 'a"b', 'a|b', //Windows不合法字元
        'x\u0000y', 'x\ny', 'x\ty', //控制字元
        'trail.', 'trail ', //Windows會去掉結尾之.與空白而與他名衝突
        'CON', 'nul', 'Com1', 'lpt9', 'aux.txt', //Windows裝置名稱
        'x'.repeat(300), //超過檔名長度上限
        123, null, undefined, {}, //非字串
    ]
    let namesSafe = ['ping', 'a-b_c', '中文事件', 'user.login', 'a b', 'v1.2.3', '.hidden', 'CONSOLE', 'com10', 'it\'s', 'a,b', 'a;b', 'a=b', 'a+b', 'a@b', 'a#b', 'a%b', 'a&b', 'a(b)', 'a[b]', 'a{b}', 'a~b', 'a^b', 'a`b']

    it(`should throw and write nothing outside the event folder when the event name would leave it (relative, backslash, absolute, . and ..)`, async function() {
        //JSDoc: 事件名稱須為單一安全檔名, 寫入目標不得離開事件資料夾; 修前path.resolve(fd, evName)可寫出fd之外
        let root = './_test_fsEvem_name1'
        let fd = mkRoot(root)
        let ev = fsEvem({ fd, timeInterval: 20 })
        try {
            for (let name of namesEscape(root)) {
                assert.throws(() => ev.emit(name, 1), Error, `emit(${JSON.stringify(name)}) should throw`)
            }
            //夾具內事件資料夾之上一層(inner)只有事件資料夾本身、上上層(root)只有inner, 事件資料夾內沒有任何事件檔案
            assert.strict.deepStrictEqual(fs.readdirSync(`${root}/inner`).sort(), ['fd'])
            assert.strict.deepStrictEqual(fs.readdirSync(root).sort(), ['inner'])
            assert.strict.deepStrictEqual(fs.readdirSync(fd), [])
        }
        finally {
            ev.clear()
            fsDeleteFolder(root)
        }
    })

    it(`should throw for an empty, non-string, over-long or otherwise unsafe file name, and write nothing`, async function() {
        let root = './_test_fsEvem_name2'
        let fd = mkRoot(root)
        let ev = fsEvem({ fd, timeInterval: 20 })
        try {
            for (let name of namesUnsafe) {
                assert.throws(() => ev.emit(name, 1), Error, `emit(${JSON.stringify(name)}) should throw`)
            }
            assert.strict.deepStrictEqual(fs.readdirSync(`${root}/inner`).sort(), ['fd'])
            assert.strict.deepStrictEqual(fs.readdirSync(root).sort(), ['inner'])
            assert.strict.deepStrictEqual(fs.readdirSync(fd), [])
        }
        finally {
            ev.clear()
            fsDeleteFolder(root)
        }
    })

    it(`should write the event file named exactly as the event name for safe names (dots, spaces, non-ASCII, punctuation)`, async function() {
        let root = './_test_fsEvem_name3'
        let fd = mkRoot(root)
        let ev = fsEvem({ fd, timeInterval: 20 })
        try {
            for (let name of namesSafe) {
                assert.doesNotThrow(() => ev.emit(name, 1), `emit(${JSON.stringify(name)}) should not throw`)
            }
            assert.strict.deepStrictEqual(fs.readdirSync(fd).sort(), [...namesSafe].sort())
            assert.strict.deepStrictEqual(fs.readdirSync(`${root}/inner`).sort(), ['fd'])
        }
        finally {
            ev.clear()
            fsDeleteFolder(root)
        }
    })

    it(`should deliver an event whose name contains dots with the exact name, not the name without its last dot segment`, async function() {
        //JSDoc: 事件名稱即檔名; 修前收端以getFileTrueName去掉最後一段, 'user.login'還原為'user'
        let root = './_test_fsEvem_name4'
        let fd = mkRoot(root)
        let tr = traceRec({ guard })
        let ev = fsEvem({ fd, timeInterval: 20, onTrace: tr.on })
        let got = []
        for (let name of ['user.login', 'v1.2.3', 'a.b.c.d']) {
            ev.on(name, (pkg) => got.push([name, pkg]))
        }
        try {
            await tr.wait((e) => e.type === 'ready')
            for (let name of ['user.login', 'v1.2.3', 'a.b.c.d']) {
                let from = tr.mark()
                ev.emit(name, name.length)
                await tr.wait((e) => e.type === 'emit', from) //任一emit事件(修前為被截斷之名稱, 以斷言判定而不等不到之事件)
                let em = tr.events.slice(from).find((e) => e.type === 'emit')
                assert.strict.deepStrictEqual(em.evName, name)
            }
            assert.strict.deepStrictEqual(got, [['user.login', 10], ['v1.2.3', 6], ['a.b.c.d', 7]])
        }
        finally {
            ev.clear()
            fsDeleteFolder(root)
        }
    })

})


//主控裁定(twsm1c, twsm1b需裁示2 A; R-DIAG-01規則20): opt增logDetail、funLog(logDetail須===true、funLog須為函數, 其餘視為未給), 轉傳給內部之fsWatchFolder(其停止監看錯誤之記錄與監聽器拋錯之通報)
//以假watcher(test/tools/fsWatchKit之withFakeChokidar)使unwatch同步拋錯、close被reject, 以funLog或console.error之第2筆為同步點
describe(`fsEvem 轉傳opt.logDetail、opt.funLog給內部之fsWatchFolder(twsm1c)`, function() {

    let fdA = './test/_tmp/fsEvemDiagA'
    let fdB = './test/_tmp/fsEvemDiagB'

    after(function() {
        fs.rmSync(fdA, { recursive: true, force: true })
        fs.rmSync(fdB, { recursive: true, force: true })
    })

    //run, 建立後等內部之假watcher, 使其unwatch拋錯、close被reject, 再clear; 回傳funLog之呼叫與console.error之記錄
    let run = async (opt) => {
        let { withFakeChokidar: wfc, waitUntil: wu } = await import('./tools/fsWatchKit.mjs')
        return wfc(async (ws) => {
            let rec = []
            let calls = []
            let ce = console.error
            console.error = (...a) => rec.push(a)
            try {
                let o = { ...opt }
                if (opt.funLog === 'rec') {
                    o.funLog = (...a) => calls.push(a)
                }
                let ev = fsEvem({ fd: fdA, timeInterval: 20, ...o })
                await wu(() => ws.length > 0)
                let w = ws[0]
                w.unwatch = () => {
                    throw new Error('unwatch failed at SECRETDIR')
                }
                w.close = () => Promise.reject(Object.assign(new Error('close failed at SECRETDIR'), { code: 'EPERM' }))
                ev.clear()
                await wu(() => calls.length + rec.length >= 2)
            }
            finally {
                console.error = ce
            }
            return { calls, rec }
        })
    }

    let LB = ['[wsemi fsWatchFolder] can not unwatch', '[wsemi fsWatchFolder] can not close watcher']
    let SF = [{ errType: 'Error' }, { errType: 'Error', errCode: 'EPERM' }]

    it(`should forward opt.funLog: both records go only to it with details, nothing to console.error`, async function() {
        let { calls, rec } = await run({ funLog: 'rec' })
        assert.strict.deepStrictEqual(calls.map((c) => [c[0], c[1]]), [[LB[0], SF[0]], [LB[1], SF[1]]])
        assert.strict.deepStrictEqual(calls.every((c) => c[2] instanceof Error), true)
        assert.strict.deepStrictEqual(rec.length, 0)
    })

    it(`should forward opt.logDetail true: console.error prints the masked details`, async function() {
        let { rec } = await run({ logDetail: true })
        assert.strict.deepStrictEqual([rec.map((a) => a[0]), rec.every((a) => a[1] instanceof Error)], [LB, true])
    })

    it(`should print only the fixed labels and safe summaries by default and for non-true logDetail or non-function funLog (K3)`, async function() {
        for (let o of [{}, { logDetail: 'true' }, { logDetail: 1 }, { funLog: 'x' }]) {
            let { rec } = await run(o)
            assert.strict.deepStrictEqual(rec, [[LB[0], SF[0]], [LB[1], SF[1]]], JSON.stringify(o))
            assert.strict.deepStrictEqual(JSON.stringify(rec).includes('SECRETDIR'), false)
        }
    })

})


//排程第621項①(twsm2; R-DIAG-01規則20): 本函數自身於本程序派發事件給使用端監聽器時之拋錯通報(evEmit), 改經建立時同一快照之opt.logDetail、opt.funLog(同twsm1c對fsWatchFile、fsWatchFolder之作法)
//無error監聽者時: opt.funLog為函數者只交給它, opt.logDetail為true者console.error輸出遮罩後之細節, 其餘console.error固定label與安全摘要
describe(`fsEvem 自身派發之監聽器拋錯通報經opt.logDetail、opt.funLog(twsm2)`, function() {

    let fdE = './test/_tmp/fsEvemEmitA'
    let LB = '[wsemi fsEvem] listener threw'
    let keySys = '[::pkg_content::]' //本地派發之包裝鍵(fsEvem之opt.keySys預設)

    after(function() {
        fs.rmSync(fdE, { recursive: true, force: true })
    })

    it(`should give a listener error of an event received through the real watcher only to opt.funLog with details, nothing to console.error`, async function() {
        this.timeout(120000)
        let calls = []
        let rec = []
        let ce = console.error
        console.error = (...a) => rec.push(a)
        let tr = traceRec({ guard: 45000 })
        let ev = fsEvem({ fd: fdE, onTrace: tr.on, funLog: (...a) => calls.push(a) })
        try {
            await tr.wait((e) => e.type === 'ready')
            ev.on('ping', () => {
                throw new Error('token=SECRET-9f3a')
            })
            ev.emit('ping', { n: 1 }) //寫事件檔→監看→本地派發
            await tr.wait((e) => e.type === 'emit' && e.evName === 'ping')
        }
        finally {
            ev.clear()
            console.error = ce
        }
        assert.strict.deepStrictEqual(calls.map((c) => [c[0], c[1], c[2].event]), [[LB, { errType: 'Error' }, 'ping']])
        assert.strict.deepStrictEqual(calls[0][2].err instanceof Error && calls[0][2].err.message, 'token=***')
        assert.strict.deepStrictEqual(rec.length, 0)
    })

    //runLocal, 以本地派發(同上述之派發處: 包裝鍵之訊息不寫檔而直接派發)使拋錯之監聽器收到一次事件
    let runLocal = (opt) => {
        let rec = []
        let calls = []
        let ce = console.error
        console.error = (...a) => rec.push(a)
        let o = { ...opt }
        if (opt.funLog === 'rec') {
            o.funLog = (...a) => calls.push(a)
        }
        let ev = fsEvem({ fd: fdE, ...o })
        try {
            ev.on('ping', () => {
                throw new Error('token=SECRET-9f3a')
            })
            ev.emit('ping', { [keySys]: { pkg: { n: 1 }, time: 't' } })
        }
        finally {
            ev.clear()
            console.error = ce
        }
        return { calls, rec }
    }

    //排程第1024項: 本地派發逐一隔離監聽器(首個拋錯第二個照收), 通報之error亦逐一派發且不寫成事件檔廣播
    it(`should still call the second listener when the first one throws on local dispatch, and report to every error listener without writing any event file`, function() {
        let fdI = './test/_tmp/fsEvemIso'
        fs.rmSync(fdI, { recursive: true, force: true })
        let seq = []
        let ev = fsEvem({ fd: fdI, timeInterval: 3600000 })
        let files = null
        try {
            ev.on('error', () => {
                seq.push('E1')
                throw new Error('error listener boom')
            })
            ev.on('error', (m) => {
                seq.push(`E2:${m.fun}:${m.name}:${m.msg.message}`)
            })
            ev.on('ping', () => {
                seq.push('L1')
                throw new Error('first')
            })
            ev.on('ping', (p) => {
                seq.push(`L2:${p.n}`)
            })
            let rec = []
            let ce = console.error
            console.error = (...a) => rec.push(a)
            try {
                ev.emit('ping', { [keySys]: { pkg: { n: 7 }, time: 't' } }) //本地派發(包裝鍵之訊息不寫檔)
            }
            finally {
                console.error = ce
            }
            assert.strict.deepStrictEqual(seq, ['L1', 'E1', 'E2:listener:ping:first', 'L2:7'])
            assert.strict.deepStrictEqual(rec.map((v) => v[0]), ['[wsemi fsEvem] listener threw, and reporting it also threw'])
            files = fs.readdirSync(fdI)
        }
        finally {
            ev.clear()
            fs.rmSync(fdI, { recursive: true, force: true })
        }
        assert.strict.deepStrictEqual(files, [])
    })

    it(`should print the masked details with opt.logDetail true, and only the fixed label and safe summary by default or for non-true logDetail or non-function funLog (K3)`, function() {
        let a = runLocal({ funLog: 'rec' })
        assert.strict.deepStrictEqual([a.calls.map((c) => [c[0], c[1]]), a.rec.length], [[[LB, { errType: 'Error' }]], 0])
        let b = runLocal({ logDetail: true })
        assert.strict.deepStrictEqual(b.rec.map((v) => [v[0], v[1].event, v[1].err.message]), [[LB, 'ping', 'token=***']])
        for (let o of [{}, { logDetail: 'true' }, { funLog: 'x' }]) {
            let r = runLocal(o)
            assert.strict.deepStrictEqual(r.rec, [[LB, { errType: 'Error' }]], JSON.stringify(o))
        }
    })

})


//
//以下為clear只刪除本實例寫入之事件檔(第802項④, 主控裁定; R-FS-EVEM-CLEAR-01)
//  JSDoc: clear只刪除本實例經emit寫入之事件檔(以寫入後所記之dev與ino比對, 已被他方換掉或取不到識別者不刪), 事件資料夾只在由本實例建立、識別相同且已空時才移除(不遞迴); opt.fd指向既有資料夾時其中之其他檔案、他實例之事件檔與該資料夾皆保留; 原遞迴刪除整個事件資料夾
//  事件檔之寫出為同步(emit即寫), 不需等監看; 監看之計時拉長(不觸發), clear即停止
//
describe(`fsEvem clear只刪除本實例寫入之事件檔(第802項④)`, function() {

    let fdC = path.join('test', '_tmp', 'fsEvemClear')
    let nC = 0
    let cdir = () => {
        nC++
        return path.join(fdC, `c${nC}`)
    }
    let ls = (fd) => fs.existsSync(fd) ? fs.readdirSync(fd).sort() : null //資料夾不存在為null(斷言失敗而非拋錯)
    let mk = (fd) => fsEvem({ fd, timeInterval: 3600000 })

    before(function() {
        fs.rmSync(fdC, { recursive: true, force: true })
        fs.mkdirSync(fdC, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdC, { recursive: true, force: true })
    })

    it(`should keep the other files and the folder itself when opt.fd is an existing folder, removing only the event files it wrote`, function() {
        let fd = cdir()
        fsCreateFolder(fd)
        fs.writeFileSync(path.join(fd, 'user.txt'), 'USER') //使用端之非事件檔
        fs.writeFileSync(path.join(fd, 'peer'), JSON.stringify({ pkg: 1, time: 't' })) //他程序寫入之事件檔
        let ev = mk(fd)
        ev.emit('mine', { a: 1 })
        assert.strict.deepStrictEqual(ls(fd), ['mine', 'peer', 'user.txt']) //前提: 已寫出事件檔
        ev.clear()
        assert.strict.deepStrictEqual(ls(fd), ['peer', 'user.txt'])
        assert.strict.deepStrictEqual(fs.readFileSync(path.join(fd, 'user.txt'), 'utf8'), 'USER')
    })

    it(`should keep an existing empty folder after removing its own event files (the folder was not created by it)`, function() {
        let fd = cdir()
        fsCreateFolder(fd)
        let ev = mk(fd)
        ev.emit('a', 1)
        ev.emit('b', 2)
        ev.clear()
        assert.strict.deepStrictEqual(ls(fd), [])
    })

    it(`should remove the folder it created when only its own event files were inside (unchanged)`, function() {
        let fd = cdir()
        let ev = mk(fd)
        assert.ok(fs.existsSync(fd), 'precondition: the folder was created by fsEvem')
        ev.emit('a', 1)
        ev.emit('b', 2)
        ev.emit('a', 3) //同名再寫
        ev.clear()
        assert.strict.deepStrictEqual(fs.existsSync(fd), false)
        ev.clear() //再次clear不拋錯
    })

    it(`should keep the folder it created and the files of others added afterwards, removing only its own event files`, function() {
        let fd = cdir()
        let ev = mk(fd)
        ev.emit('a', 1)
        fs.writeFileSync(path.join(fd, 'user.txt'), 'USER')
        ev.clear()
        assert.strict.deepStrictEqual(ls(fd), ['user.txt'])
    })

    it(`should not remove an event file replaced by another entry after it was written (dev/ino differ)`, function() {
        let fd = cdir()
        fsCreateFolder(fd)
        fs.writeFileSync(path.join(fd, 'other.txt'), 'OTHER')
        let ev = mk(fd)
        ev.emit('a', 1)
        fs.renameSync(path.join(fd, 'other.txt'), path.join(fd, 'a')) //他方以他檔取代本實例之事件檔
        ev.clear()
        assert.strict.deepStrictEqual(ls(fd), ['a'])
        assert.strict.deepStrictEqual(fs.readFileSync(path.join(fd, 'a'), 'utf8'), 'OTHER')
    })

    it(`should not remove a folder that replaced the one it created (dev/ino differ), even when empty`, function() {
        let fd = cdir()
        let ev = mk(fd)
        ev.emit('a', 1)
        fs.renameSync(fd, `${fd}-away`) //本實例建立之資料夾被移走
        fsCreateFolder(fd) //他方於原處建立另一空資料夾
        ev.clear()
        assert.strict.deepStrictEqual([fs.existsSync(fd), ls(fd)], [true, []])
        assert.strict.deepStrictEqual(ls(`${fd}-away`), ['a']) //被移走者不在原處, 不刪
    })

    it(`should remove an event file of the same name rewritten in place by another instance (one shared file per event name)`, function() {
        //JSDoc: 同一事件名稱之事件檔為各實例共用之同一檔, 他實例其後就地覆寫者仍視為本實例寫入而刪除(R-FS-EVEM-CLEAR-01規則4)
        let fd = cdir()
        let ev1 = mk(fd)
        let ev2 = mk(fd)
        try {
            ev1.emit('x', 1)
            ev2.emit('x', 2) //就地覆寫: dev/ino不變
            ev1.clear()
            assert.strict.deepStrictEqual(fs.existsSync(path.join(fd, 'x')), false)
        }
        finally {
            ev2.clear()
        }
    })

    it(`should keep the event files of another instance on the same folder`, function() {
        let fd = cdir()
        let ev1 = mk(fd) //建立資料夾
        let ev2 = mk(fd) //資料夾已存在
        try {
            ev1.emit('x', 1)
            ev2.emit('y', 2)
            ev1.clear()
            assert.strict.deepStrictEqual(ls(fd), ['y']) //他實例之事件檔與資料夾保留
        }
        finally {
            ev2.clear()
        }
        assert.strict.deepStrictEqual(ls(fd), []) //ev2未建立資料夾: 只刪自己之事件檔
    })

})
