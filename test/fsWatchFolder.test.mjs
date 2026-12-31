import fs from 'fs'
import path from 'path'
import assert from 'assert'
import getFileName from '../src/getFileName.mjs'
import fsDeleteFile from '../src/fsDeleteFile.mjs'
import fsRenameFile from '../src/fsRenameFile.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsRenameFolder from '../src/fsRenameFolder.mjs'
import fsWatchFolder from '../src/fsWatchFolder.mjs'
import { traceRec } from './tools/timeKit.mjs'
import { sleep, waitUntil, withFakeChokidar, withSpyChokidar, fiveOnTrace, collectUnhandled, blockLoop } from './tools/fsWatchKit.mjs'


describe(`fsWatchFolder`, function() {

    //guard, 等事件之防懸置上限(只防懸置, 真實檔案監看每個操作之事件約2.1秒內到達)
    let guard = 45000

    //act, 做一個檔案操作, 並等被測函數回報該操作之全部n個emit事件(一個rename操作會產生unlink與add等多個事件)
    let act = async (tr, n, fun) => {
        let from = tr.mark()
        fun()
        await tr.wait((e) => e.type === 'emit', from, n)
    }

    //test, 真實檔案監看(chokidar, awaitWriteFinish穩定期約2.1秒)之事件來源是作業系統與chokidar而非被測函數之計時器, 不能用假時鐘
    //  原以每3秒排一個檔案操作並於固定時刻收結果, 負載下事件延遲>=約0.9秒即下一操作先發生(rename、刪除使add被吞)或事件晚於結束計時器, 造成少一筆或型別序錯(R-TRACE-01)
    //  改為步進式: 做一個操作→等onTrace之emit事件(該操作之全部事件)→才做下一個; 起始先等ready; 預期事件序列同原案
    let test = async () => {
        let fp = './_test_fsWatchFolder'

        fsDeleteFolder(fp)

        let ms = []
        let tr = traceRec({ guard })
        let ev = fsWatchFolder(fp, { onTrace: tr.on })
        ev.on('change', (msg) => {
            // console.log(msg.type, getFileName(msg.fp))
            ms.push({ type: msg.type, fp: getFileName(msg.fp) })
        })

        try {

            //監看路徑尚不存在: 先等到一次輪詢確認不存在且尚無watcher, 再建立資料夾
            await tr.wait((e) => e.type === 'tick' && !e.watching && !e.exists)
            await act(tr, 1, () => fsCreateFolder(fp)) //addDir
            await tr.wait((e) => e.type === 'ready') //初始掃描完成後, 其後之add與change才經穩定期

            await act(tr, 1, () => fs.writeFileSync(`${fp}/abc.txt`, 'abc', 'utf8')) //add
            await act(tr, 2, () => fsRenameFile(`${fp}/abc.txt`, `${fp}/abc.txt` + '.tmp')) //unlink, add
            await act(tr, 2, () => fsRenameFile(`${fp}/abc.txt` + '.tmp', `${fp}/abc.txt`)) //unlink, add
            await act(tr, 1, () => fs.writeFileSync(`${fp}/abc.txt`, 'def', 'utf8')) //change
            await act(tr, 1, () => fsCreateFolder(`${fp}/test-fd`)) //addDir
            await act(tr, 2, () => fsRenameFolder(`${fp}/test-fd`, `${fp}/test-fd` + '-tmp')) //unlinkDir, addDir
            await act(tr, 2, () => fsRenameFolder(`${fp}/test-fd` + '-tmp', `${fp}/test-fd`)) //unlinkDir, addDir
            await act(tr, 1, () => fsDeleteFile(`${fp}/abc.txt`)) //unlink
            await act(tr, 1, () => fsDeleteFolder(`${fp}/test-fd`)) //unlinkDir
            await act(tr, 1, () => fsDeleteFolder(fp)) //unlinkDir, 被監看之資料夾本身消失

            //收尾: 消失後unWatch關閉watcher並設為null, 等closed再等一次輪詢(watching:false), 此後不應再有任何事件(如重複之unlinkDir)
            let ec = await tr.wait((e) => e.type === 'closed')
            await tr.wait((e) => e.type === 'tick' && !e.watching, tr.events.indexOf(ec) + 1)

        }
        finally {
            ev.clear()
            fsDeleteFolder(fp)
        }

        return { ms, emits: tr.events.filter((e) => e.type === 'emit') }
    }
    // await test()
    //     .catch((err) => {
    //         console.log(err)
    //     })
    // addDir _test_fsWatchFolder
    // add abc.txt
    // unlink abc.txt
    // add abc.txt.tmp
    // unlink abc.txt.tmp
    // add abc.txt
    // change abc.txt
    // addDir test-fd
    // unlinkDir test-fd
    // addDir test-fd-tmp
    // unlinkDir test-fd-tmp
    // addDir test-fd
    // unlink abc.txt
    // unlinkDir test-fd
    // unlinkDir _test_fsWatchFolder
    let ms = [
        { type: 'addDir', fp: '_test_fsWatchFolder' },
        { type: 'add', fp: 'abc.txt' },
        { type: 'unlink', fp: 'abc.txt' },
        { type: 'add', fp: 'abc.txt.tmp' },
        { type: 'unlink', fp: 'abc.txt.tmp' },
        { type: 'add', fp: 'abc.txt' },
        { type: 'change', fp: 'abc.txt' },
        { type: 'addDir', fp: 'test-fd' },
        { type: 'unlinkDir', fp: 'test-fd' },
        { type: 'addDir', fp: 'test-fd-tmp' },
        { type: 'unlinkDir', fp: 'test-fd-tmp' },
        { type: 'addDir', fp: 'test-fd' },
        { type: 'unlink', fp: 'abc.txt' },
        { type: 'unlinkDir', fp: 'test-fd' },
        { type: 'unlinkDir', fp: '_test_fsWatchFolder' }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await test()
        let rr = ms
        assert.strict.deepStrictEqual(r.ms, rr)
        //觀察回調: emit事件(即將派發)與change監聽器收到者一一對應; 除被監看資料夾本身之消失外皆來自chokidar(src為watcher), 該消失可由週期輪詢合成(src為timer)或由chokidar回報(chokidar 5於Windows下不偵測, chokidar 6多先回報)
        assert.strict.deepStrictEqual(r.emits.map((e) => ({ type: e.kind, fp: getFileName(e.fp) })), rr)
        assert.strict.deepStrictEqual(r.emits.slice(0, -1).every((e) => e.src === 'watcher'), true)
        //最後一筆為被監看資料夾本身之消失(R-WATCH-ROOT-ONCE-01: 一次消失只派發一次, 上列一一對應已證僅一筆): 來源為輪詢合成(timer, chokidar 5於Windows下通常不偵測)或chokidar回報(watcher, chokidar 6下多先於輪詢到達)皆屬正確, 兩者先後為競態故不斷言來源
        //  (原斷言Windows下恆為timer, 於chokidar先到時失敗〔2026-11-02 最終碼連跑100次中1次, 'watcher' !== 'timer'〕; 修前同一競態則表現為重複派發; 輪詢合成之src為timer由假chokidar之決定性案釘住)
        assert.strict.deepStrictEqual(['timer', 'watcher'].includes(r.emits[r.emits.length - 1].src), true)
    })

    //
    //以下為語意案(R-TRACE-01), 各用專屬夾具資料夾
    //

    it(`should poll with tick(exists:false, watching:false) and create no watcher while the folder is absent, then notify watch, emit addDir and ready after it appears, and clear, unwatch, closed on clear`, async function() {
        //JSDoc: 資料夾尚不存在時週期輪詢只回報tick; 出現後建立chokidar watcher(watch), 初始掃描派發addDir後ready; clear停止全部監聽
        let fd = './_test_fsWatchFolder_s1'
        fsDeleteFolder(fd)
        let tr = traceRec({ guard })
        let ev = fsWatchFolder(fd, { onTrace: tr.on, timeInterval: 20 })
        try {
            await tr.wait((e) => e.type === 'tick', 0, 3)
            //不存在期間: 只有tick且皆為(尚無watcher, 路徑不存在)
            assert.strict.deepStrictEqual(tr.events.every((e) => e.type === 'tick' && e.watching === false && e.exists === false), true)

            //出現: 看到資料夾之那次tick(watching:false, exists:true)之後緊接watch, 初始掃描之addDir早於ready, 其後之tick皆已有watcher
            let from = tr.mark()
            fsCreateFolder(fd)
            await tr.wait((e) => e.type === 'ready', from)
            let rest = tr.events.slice(from)
            assert.strict.deepStrictEqual(rest.slice(0, 2).map((e) => e.type), ['tick', 'watch'])
            assert.strict.deepStrictEqual({ w: rest[0].watching, x: rest[0].exists }, { w: false, x: true })
            let after = rest.slice(2)
            assert.strict.deepStrictEqual(after.filter((e) => e.type === 'tick').every((e) => e.watching === true && e.exists === true), true)
            let others = after.filter((e) => e.type !== 'tick')
            assert.strict.deepStrictEqual(others.map((e) => e.type), ['emit', 'ready'])
            assert.strict.deepStrictEqual({ kind: others[0].kind, fp: others[0].fp, src: others[0].src }, { kind: 'addDir', fp: path.resolve(fd), src: 'watcher' })

            //clear: clear→unwatch→closed, clearInterval使其後不再有任何事件(含tick)
            let iClear = tr.mark()
            ev.clear()
            await tr.wait((e) => e.type === 'closed', iClear)
            assert.strict.deepStrictEqual(tr.types(iClear), ['clear', 'unwatch', 'closed'])
        }
        finally {
            ev.clear()
            fsDeleteFolder(fd)
        }
    })

    it(`should synthesize a timer unlinkDir when the watched folder itself disappears, then unwatch and closed, and watch again when the folder reappears`, async function() {
        //JSDoc: 被監看之資料夾消失以週期輪詢偵測並派發unlinkDir(chokidar 5不會回報被監看之根資料夾消失, chokidar 6則多先回報; 兩者皆只派發一次), 隨後unWatch關閉watcher使之可再次建立
        let fd = './_test_fsWatchFolder_s2'
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        let ms = []
        let tr = traceRec({ guard })
        let ev = fsWatchFolder(fd, { onTrace: tr.on, timeInterval: 20 })
        ev.on('change', (msg) => {
            ms.push(msg.type)
        })
        try {
            await tr.wait((e) => e.type === 'ready')

            //消失
            let from = tr.mark()
            fsDeleteFolder(fd)
            await tr.wait((e) => e.type === 'closed', from)
            let rest = tr.events.slice(from)
            let ie = rest.findIndex((e) => e.type === 'emit')
            //emit(unlinkDir, 資料夾本身)之後依序unwatch、closed
            assert.strict.deepStrictEqual({ kind: rest[ie].kind, fp: rest[ie].fp }, { kind: 'unlinkDir', fp: path.resolve(fd) })
            //來源為輪詢合成(timer)或chokidar先到(watcher)皆可, 只派發一次(下列non-tick事件序證僅一筆emit); timer之src由假chokidar之決定性案釘住(同上第一案之說明)
            assert.strict.deepStrictEqual(['timer', 'watcher'].includes(rest[ie].src), true)
            //src為timer時, 該次輪詢(watching:true, exists:false)緊接emit; src為watcher時無此前置tick(chokidar 6起Windows下多由chokidar先回報被監看資料夾本身之消失, chokidar 5下恆為timer; 實測20次: chokidar 5為timer 20、chokidar 6為watcher 14~19)
            if (rest[ie].src === 'timer') {
                assert.strict.deepStrictEqual({ w: rest[ie - 1].watching, x: rest[ie - 1].exists, t: rest[ie - 1].type }, { w: true, x: false, t: 'tick' })
            }
            assert.strict.deepStrictEqual(rest.filter((e) => e.type !== 'tick').map((e) => e.type), ['emit', 'unwatch', 'closed'])
            assert.strict.deepStrictEqual(ms, ['addDir', 'unlinkDir']) //初始掃描之addDir與消失之unlinkDir, unlinkDir只派發一次

            //closed後watcher為null: 輪詢回到(watching:false, exists:false)且不再派發
            let ic = tr.events.findIndex((e, i) => i >= from && e.type === 'closed')
            let tk = await tr.wait((e) => e.type === 'tick' && !e.watching, ic + 1)
            assert.strict.deepStrictEqual({ w: tk.watching, x: tk.exists }, { w: false, x: false })

            //再現: 重新建立watcher
            let from2 = tr.mark()
            fsCreateFolder(fd)
            await tr.wait((e) => e.type === 'ready', from2)
            assert.strict.deepStrictEqual(tr.events.slice(from2).filter((e) => e.type !== 'tick').map((e) => e.type), ['watch', 'emit', 'ready'])
            assert.strict.deepStrictEqual(ms, ['addDir', 'unlinkDir', 'addDir'])
        }
        finally {
            ev.clear()
            fsDeleteFolder(fd)
        }
    })

    it(`should notify nothing after clear (clear, unwatch, closed only) even for a write pending inside the watcher`, async function() {
        //JSDoc: clear為停止全部監聽, 其後不再通知(unwatch與closed為資源釋放之回報); 事件以clear事件斷言, 否定斷言保留一個略長於穩定期(約2.1秒)之觀察窗
        let fd = './_test_fsWatchFolder_s3'
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        fs.writeFileSync(`${fd}/a.txt`, 'abc', 'utf8')
        fs.utimesSync(`${fd}/a.txt`, new Date(Date.now() - 60000), new Date(Date.now() - 60000)) //較早寫入者於初次掃描即通知(近期寫入者須待其寫完, R-WATCH-WRITE-01)
        let ms = []
        let tr = traceRec({ guard })
        let ev = fsWatchFolder(fd, { onTrace: tr.on, timeInterval: 20 })
        ev.on('change', (msg) => {
            ms.push(msg.type + '|' + getFileName(msg.fp))
        })
        try {
            await tr.wait((e) => e.type === 'ready')
            assert.strict.deepStrictEqual(ms, ['addDir|_test_fsWatchFolder_s3', 'add|a.txt'])

            //寫入一個新檔(穩定期內尚未回報)後立即clear; 關閉完成後重複clear不再通知(clear事件只有首次)
            fs.writeFileSync(`${fd}/b.txt`, 'def', 'utf8')
            let iClear = tr.mark()
            ev.clear()
            await tr.wait((e) => e.type === 'closed', iClear)
            ev.clear()
            assert.strict.deepStrictEqual(tr.types(iClear), ['clear', 'unwatch', 'closed'])

            //觀察窗(否定斷言): 略長於穩定期, 其間不得再有任何事件或派發
            await sleep(2600)
            assert.strict.deepStrictEqual(tr.types(iClear), ['clear', 'unwatch', 'closed'])
            assert.strict.deepStrictEqual(ms, ['addDir|_test_fsWatchFolder_s3', 'add|a.txt'])
        }
        finally {
            ev.clear()
            fsDeleteFolder(fd)
        }
    })

    it(`should notify emit for each watcher event with kind, resolved fp and src before the change listener, error before the error listener, and nothing after clear (fake chokidar)`, async function() {
        //以假watcher決定性地送出ready、all、error(不經作業系統與穩定期); JSDoc: watcher自身出錯以error事件回報{ fun: 'watcher', msg }
        let fd = './_test_fsWatchFolder_f1'
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        try {
            await withFakeChokidar(async (ws) => {
                let rec = traceRec({ guard })
                let order = []
                let ev = fsWatchFolder(fd, {
                    onTrace: (e) => {
                        if (e.type !== 'tick') {
                            order.push('trace:' + e.type)
                        }
                        rec.on(e)
                    },
                    timeInterval: 20,
                })
                ev.on('change', (m) => order.push('change:' + m.type))
                let errMsgs = []
                ev.on('error', (m) => {
                    errMsgs.push(m.msg.message)
                    order.push('error:' + m.fun + ':' + m.msg.code)
                })
                await rec.wait((e) => e.type === 'watch')
                let w = ws[0]

                //chokidar.watch之引數與監聽器: all、error各一, 傳了onTrace才多監聽ready
                assert.strict.deepStrictEqual([w.args[0], w.args[1].awaitWriteFinish, w.args[1].usePolling], [path.resolve(fd), true, false])
                assert.strict.deepStrictEqual([w.listenerCount('all'), w.listenerCount('error'), w.listenerCount('ready')], [1, 1, 1])

                w.emit('ready')
                w.emit('all', 'add', `${fd}/a.txt`, undefined)
                w.emit('all', 'unlinkDir', `${fd}/sub`, undefined)
                w.emit('error', Object.assign(new Error('boom'), { code: 'EPERM' }))

                let es = rec.events.filter((e) => e.type !== 'tick')
                assert.strict.deepStrictEqual(es.map((e) => e.type), ['watch', 'ready', 'emit', 'emit', 'error'])
                assert.strict.deepStrictEqual(es.filter((e) => e.type === 'emit').map((e) => ({ kind: e.kind, fp: e.fp, src: e.src })), [
                    { kind: 'add', fp: path.resolve(`${fd}/a.txt`), src: 'watcher' },
                    { kind: 'unlinkDir', fp: path.resolve(`${fd}/sub`), src: 'watcher' },
                ])
                assert.strict.deepStrictEqual(es[4].fun, 'watcher')
                //每個事件之回報皆早於對應之監聽器
                assert.strict.deepStrictEqual(order, ['trace:watch', 'trace:ready', 'trace:emit', 'change:add', 'trace:emit', 'change:unlinkDir', 'trace:error', 'error:watcher:EPERM'])
                // V20: Node原生錯誤(帶code)之訊息(含路徑)改為固定詞彙加錯誤碼, 本例之new Error('boom')+code為原生錯誤形狀
                assert.strict.deepStrictEqual(errMsgs, ['operation failed (code EPERM)'])

                //clear: clear→unwatch(以被監看路徑呼叫)→closed; 其後即使watcher再送事件亦不再通知
                let iClear = rec.mark()
                ev.clear()
                await rec.wait((e) => e.type === 'closed', iClear)
                assert.strict.deepStrictEqual(rec.types(iClear), ['clear', 'unwatch', 'closed'])
                assert.strict.deepStrictEqual([w.unwatched, w.closeCount], [[path.resolve(fd)], 1])
                let n = rec.mark()
                w.emit('ready')
                w.emit('all', 'add', `${fd}/b.txt`, undefined)
                w.emit('error', new Error('late'))
                assert.strict.deepStrictEqual(rec.mark(), n)
            })
        }
        finally {
            fsDeleteFolder(fd)
        }
    })

    it(`should create no watcher and dispatch no event when clear is called within the onTrace callback of tick, emit (from the watcher or the timer) or error, and none to the listeners after clear (fake chokidar)`, async function() {
        //JSDoc: clear為停止全部監聽, 呼叫後不再派發監看之事件; 觀察回調為同步呼叫, 於其內clear者自該次起即停止
        let fd = './_test_fsWatchFolder_f0'
        try {
            for (let at of ['tick', 'emit', 'timer', 'error', 'none']) { //none為對照: 不呼叫clear, 其後才clear
                fsDeleteFolder(fd)
                fsCreateFolder(fd)
                await withFakeChokidar(async (ws) => {
                    let rec = traceRec({ guard })
                    let got = []
                    let ev = fsWatchFolder(fd, {
                        onTrace: (e) => {
                            rec.on(e)
                            if (e.type === at || (at === 'timer' && e.src === 'timer')) {
                                ev.clear()
                            }
                        },
                        timeInterval: 20,
                    })
                    ev.on('change', (m) => got.push(m.type))
                    ev.on('error', () => got.push('error'))
                    try {
                        await rec.wait((e) => e.type === (at === 'tick' ? 'clear' : 'watch'))
                        if (at === 'timer') {
                            fsDeleteFolder(fd)
                            await rec.wait((e) => e.type === 'clear')
                        }
                        else if (at !== 'tick') {
                            ws[0].emit(at === 'error' ? 'error' : 'all', at === 'error' ? new Error('boom') : 'add', `${fd}/a.txt`, undefined)
                        }
                        await sleep(60) //否定斷言之觀察窗: 其後之輪詢不得建立監看
                        assert.strict.deepStrictEqual([ws.length, got], [at === 'tick' ? 0 : 1, at === 'none' ? ['add'] : []], at)
                        ev.clear()
                        if (ws.length > 0) {
                            ws[0].emit('all', 'add', `${fd}/b.txt`, undefined)
                            ws[0].emit('error', new Error('late'))
                        }
                        assert.strict.deepStrictEqual(got.length, at === 'none' ? 1 : 0, at)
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

    it(`should synthesize unlinkDir with src timer, then unwatch and closed, and create a new watcher when the folder reappears (fake chokidar)`, async function() {
        //以假watcher決定性地驗證: 資料夾消失由週期輪詢合成unlinkDir(先emit再unwatch、closed), closed後watcher為null使再現時重新建立
        let fd = './_test_fsWatchFolder_f2'
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        try {
            await withFakeChokidar(async (ws) => {
                let rec = traceRec({ guard })
                let ev = fsWatchFolder(fd, { onTrace: rec.on, timeInterval: 20 })
                let got = []
                ev.on('change', (m) => got.push({ type: m.type, fp: m.fp, stats: m.stats }))
                try {
                    await rec.wait((e) => e.type === 'watch')
                    let from = rec.mark()
                    fsDeleteFolder(fd)
                    await rec.wait((e) => e.type === 'closed', from)
                    assert.strict.deepStrictEqual(rec.events.slice(from).filter((e) => e.type !== 'tick').map((e) => `${e.type}${e.kind ? ':' + e.kind : ''}${e.src ? ':' + e.src : ''}`), ['emit:unlinkDir:timer', 'unwatch', 'closed'])
                    assert.strict.deepStrictEqual(got, [{ type: 'unlinkDir', fp: path.resolve(fd), stats: undefined }])
                    assert.strict.deepStrictEqual([ws[0].unwatched, ws[0].closeCount], [[path.resolve(fd)], 1])

                    //closed後輪詢不再派發; 再現後重新建立watcher(第2個)
                    let ic = rec.events.findIndex((e, i) => i >= from && e.type === 'closed')
                    await rec.wait((e) => e.type === 'tick' && !e.watching && !e.exists, ic + 1)
                    assert.strict.deepStrictEqual(ws.length, 1)
                    let from2 = rec.mark()
                    fsCreateFolder(fd)
                    await rec.wait((e) => e.type === 'watch', from2)
                    assert.strict.deepStrictEqual(ws.length, 2)
                    assert.strict.deepStrictEqual(got.length, 1)

                    //chokidar 6起close()為終結態(其後add()丟錯): 新watcher為另一個實例, 舊者維持已關閉且從未被add, 新者以chokidar.watch之新選項名(pollingInterval、pollingBinaryInterval)建立
                    assert.strict.deepStrictEqual(ws[0] !== ws[1], true)
                    assert.strict.deepStrictEqual([ws[0].closed, ws[1].closed], [true, false])
                    assert.strict.deepStrictEqual([ws[0].added, ws[1].added], [[], []])
                    assert.throws(() => ws[0].add(fd), /after FSWatcher\.close\(\)/)
                    assert.strict.deepStrictEqual({ pi: ws[1].args[1].pollingInterval, pb: ws[1].args[1].pollingBinaryInterval }, { pi: 20, pb: 300 })
                }
                finally {
                    ev.clear()
                }
            })
        }
        finally {
            fsDeleteFolder(fd)
        }
    })

    it(`should create a new real chokidar watcher after the previous one is closed (close() is terminal since chokidar 6) and keep notifying events from the new one`, async function() {
        //使用端: 被監看資料夾消失→unWatch關閉watcher→再現須新建(舊watcher已終結不可再add); 以透傳真chokidar之spy取得各次之真watcher實例; 其後於新watcher之下新增檔案須回報add
        let fd = './_test_fsWatchFolder_c6'
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        let ms = []
        try {
            await withSpyChokidar(async (ws) => {
                let tr = traceRec({ guard })
                let ev = fsWatchFolder(fd, { onTrace: tr.on, timeInterval: 20 })
                ev.on('change', (m) => {
                    ms.push({ type: m.type, fp: getFileName(m.fp) })
                })
                try {
                    await tr.wait((e) => e.type === 'ready')
                    assert.strict.deepStrictEqual(ws.length, 1)
                    assert.strict.deepStrictEqual(ws[0].closed, false)

                    //消失: 關閉第1個watcher, 其為終結態(closed為true, 再add丟錯)
                    let from = tr.mark()
                    fsDeleteFolder(fd)
                    await tr.wait((e) => e.type === 'closed', from)
                    assert.strict.deepStrictEqual(ws.length, 1)
                    assert.strict.deepStrictEqual(ws[0].closed, true)
                    assert.throws(() => ws[0].add(path.resolve(fd)), /after FSWatcher\.close\(\)/)

                    //再現: 新建第2個watcher(另一個實例, 未關閉), 舊者仍為已關閉
                    let from2 = tr.mark()
                    fsCreateFolder(fd)
                    await tr.wait((e) => e.type === 'ready', from2)
                    assert.strict.deepStrictEqual(ws.length, 2)
                    assert.strict.deepStrictEqual(ws[0] !== ws[1], true)
                    assert.strict.deepStrictEqual([ws[0].closed, ws[1].closed], [true, false])

                    //新watcher運作中: 新增檔案回報add(事件由第2個watcher產生)
                    await act(tr, 1, () => fs.writeFileSync(`${fd}/n.txt`, 'abc', 'utf8'))
                    assert.strict.deepStrictEqual(ms.map((m) => m.type), ['addDir', 'unlinkDir', 'addDir', 'add'])
                    assert.strict.deepStrictEqual(ms[3].fp, 'n.txt')
                }
                finally {
                    ev.clear()
                }
                //clear後第2個watcher亦關閉, 不再新建
                await waitUntil(() => ws[1].closed)
                assert.strict.deepStrictEqual(ws.length, 2)
            })
        }
        finally {
            fsDeleteFolder(fd)
        }
    })

    //
    //以下為P3/P4案(R-TRACE-01)
    //

    //runP3, 預先建好夾具(資料夾與一個檔), 初始掃描(穩定期之前)即同步回報addDir與add, 故不需等ready與穩定期
    let runP3 = async (onTrace) => {
        let fd = './_test_fsWatchFolder_p3'
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        fs.writeFileSync(`${fd}/a.txt`, 'abc', 'utf8')
        let ms = []
        let errs = []
        let ev = fsWatchFolder(fd, { onTrace, timeInterval: 20 })
        ev.on('error', (e) => errs.push(e.fun))
        ev.on('change', (m) => {
            ms.push({ type: m.type, fp: getFileName(m.fp) })
        })
        try {
            await waitUntil(() => ms.length >= 2)
        }
        finally {
            ev.clear()
            fsDeleteFolder(fd)
        }
        return { ms, errs }
    }

    it(`should behave the same without onTrace, with a recording onTrace, and with a throwing, rejecting or invalid onTrace`, async function() {
        //R-TRACE-01 P3: 未傳觀察回調時之對外行為不變; P4: 回調之拋錯與回傳值不影響監看、不產生未處理之rejection
        let rec = traceRec()
        let { result: rs, un } = await collectUnhandled(async () => {
            let rs = []
            for (let { onTrace } of fiveOnTrace(rec.on)) {
                rs.push(await runP3(onTrace))
            }
            return rs
        })
        let rr = { ms: [{ type: 'addDir', fp: '_test_fsWatchFolder_p3' }, { type: 'add', fp: 'a.txt' }], errs: [] }
        assert.strict.deepStrictEqual([rs, un], [[rr, rr, rr, rr, rr], []])
        assert.strict.deepStrictEqual(rec.events.length > 0, true)
    })

    it(`should attach the same listeners (all, error, ready) with or without onTrace (fake chokidar)`, async function() {
        //ready一律監聽: 初次掃描完成與否決定add是否等候寫入穩定(R-WATCH-WRITE-01), 與onTrace無關
        let fd = './_test_fsWatchFolder_f3'
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        try {
            let rec = traceRec()
            let counts = []
            await withFakeChokidar(async (ws) => {
                for (let { onTrace } of fiveOnTrace(rec.on)) {
                    let n = ws.length
                    let ev = fsWatchFolder(fd, { onTrace, timeInterval: 20 })
                    try {
                        await waitUntil(() => ws.length > n)
                        let w = ws[n]
                        counts.push([w.listenerCount('all'), w.listenerCount('error'), w.listenerCount('ready')])
                    }
                    finally {
                        ev.clear()
                    }
                }
            })
            assert.strict.deepStrictEqual(counts, [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]])
        }
        finally {
            fsDeleteFolder(fd)
        }
    })

    it(`should notify frozen events of fixed primitive fields per type with no receiver (fake chokidar)`, async function() {
        //JSDoc opt.onTrace: 事件為凍結物件{ type, ... }, 欄位依type列舉且皆為原始值; 回調不帶接收者呼叫(R-TRACE-01 P4: 唯讀快照、最少欄位、不暴露內部可變狀態)
        let fd = './_test_fsWatchFolder_f4'
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        try {
            let meta = []
            let rec = traceRec({ guard })
            let onTrace = function(e) {
                meta.push([this, Object.isFrozen(e)])
                rec.on(e)
            }
            await withFakeChokidar(async (ws) => {
                let ev = fsWatchFolder(fd, { onTrace, timeInterval: 20 })
                ev.on('error', () => {})
                try {
                    await rec.wait((e) => e.type === 'watch')
                    ws[0].emit('ready')
                    ws[0].emit('all', 'add', `${fd}/a.txt`, undefined) //src: watcher
                    ws[0].emit('error', new Error('boom'))
                    fsDeleteFolder(fd)
                    await rec.wait((e) => e.type === 'closed') //src: timer, unwatch, closed
                }
                finally {
                    ev.clear() //watcher已為null, 只通知clear
                }
            })
            let keys = {}
            for (let e of rec.events) {
                keys[e.type] = Object.keys(e).sort().join(',')
            }
            assert.strict.deepStrictEqual(keys, {
                tick: 'exists,type,watching',
                watch: 'type',
                ready: 'type',
                emit: 'fp,kind,src,type',
                error: 'fun,type',
                unwatch: 'type',
                closed: 'type',
                clear: 'type',
            })
            //欄位皆為原始值(數字、字串、布林或null)
            assert.strict.deepStrictEqual(rec.events.every((e) => Object.values(e).every((v) => v === null || ['number', 'string', 'boolean'].includes(typeof v))), true)
            //事件為凍結物件, 回調不帶接收者(this為undefined)
            assert.strict.deepStrictEqual(meta.length > 0 && meta.every(([self, frozen]) => self === undefined && frozen), true)
            //各type之取值: emit之src分watcher與timer; error之fun為watcher
            assert.strict.deepStrictEqual(rec.events.filter((e) => e.type === 'emit').map((e) => e.src), ['watcher', 'timer'])
            assert.strict.deepStrictEqual(rec.events.find((e) => e.type === 'error').fun, 'watcher')
        }
        finally {
            fsDeleteFolder(fd)
        }
    })

    //
    //以下為被監看資料夾本身消失之unlinkDir只派發一次(第238項), 各用專屬夾具資料夾與假chokidar
    //  成因: 輪詢偵測到消失即派發unlinkDir並以setTimeout 1ms延後unWatch, 而unWatch之close為非同步, watcher於其完成後才置null;
    //  輪詢回呼內耗時超過timeInterval時(同步stat變慢、onTrace或監聽器阻塞), 下一次輪詢之到期時刻(以回呼開始計)早於延後1ms之unWatch(以耗時後計), 先於unWatch執行, 此時watcher仍非null且資料夾仍不存在, 重複派發(原測試之['watcher','timer','timer'])
    //  chokidar若亦回報該資料夾之unlinkDir(部分平台會)而與輪詢先後到達亦同
    //  注入: 於特定emit事件之onTrace內以blockLoop同步阻塞事件迴圈超過timeInterval(只一次), 使上述順序可重現; 斷言只看事件內容與次數, 不看時間
    //
    let timeInterval = 20
    let stall = timeInterval * 3

    //runRoot, 於假chokidar下執行fun(ws, ev, rec, fd)並於最後等closed與其後一次輪詢(watching:false), 回傳{ ms, emits, types }
    let runRoot = async (fd, onTrace, fun) => {
        fsDeleteFolder(fd)
        fsCreateFolder(fd)
        let ms = []
        let rec = traceRec({ guard })
        let on = (e) => {
            rec.on(e)
            onTrace(e)
        }
        try {
            await withFakeChokidar(async (ws) => {
                let ev = fsWatchFolder(fd, { onTrace: on, timeInterval })
                ev.on('change', (msg) => {
                    ms.push({ type: msg.type, fp: getFileName(msg.fp) })
                })
                try {
                    await rec.wait((e) => e.type === 'watch')
                    ws[0].emit('ready')
                    await fun(ws, ev, rec)
                }
                finally {
                    ev.clear()
                }
            })
        }
        finally {
            fsDeleteFolder(fd)
        }
        return { ms, emits: rec.events.filter((e) => e.type === 'emit').map((e) => ({ kind: e.kind, src: e.src })), types: rec.events.filter((e) => e.type !== 'tick').map((e) => e.type) }
    }

    //waitClosed, 等第一個closed及其後一次輪詢(watching:false, 此時watcher為null, 其後不應再有派發)
    let waitClosed = async (rec) => {
        let ec = await rec.wait((e) => e.type === 'closed')
        await rec.wait((e) => e.type === 'tick' && !e.watching, rec.events.indexOf(ec) + 1)
    }

    it(`should notify unlinkDir of the watched folder itself once when the next poll is already due before the delayed unwatch runs (fake chokidar, event loop blocked in the first timer emit)`, async function() {
        //JSDoc: 被監看之資料夾消失以週期輪詢偵測並派發unlinkDir, 隨後unWatch關閉watcher; 一次消失只派發一次
        let fd = './_test_fsWatchFolder_r1'
        let blocked = 0
        let r = await runRoot(fd, (e) => {
            if (e.type === 'emit' && e.src === 'timer' && blocked === 0) {
                blocked++
                blockLoop(stall)
            }
        }, async (ws, ev, rec) => {
            fsDeleteFolder(fd)
            await waitClosed(rec)
        })
        assert.strict.deepStrictEqual(blocked, 1) //注入確實發生
        assert.strict.deepStrictEqual(r.ms, [{ type: 'unlinkDir', fp: '_test_fsWatchFolder_r1' }])
        assert.strict.deepStrictEqual(r.emits, [{ kind: 'unlinkDir', src: 'timer' }])
        assert.strict.deepStrictEqual(r.types, ['watch', 'ready', 'emit', 'unwatch', 'closed', 'clear'])
    })

    it(`should notify unlinkDir of the watched folder itself once when chokidar reports it and the next poll is already due before the delayed unwatch runs (fake chokidar, event loop blocked in the first watcher emit)`, async function() {
        let fd = './_test_fsWatchFolder_r2'
        let blocked = 0
        let r = await runRoot(fd, (e) => {
            if (e.type === 'emit' && e.src === 'watcher' && e.kind === 'unlinkDir' && blocked === 0) {
                blocked++
                blockLoop(stall)
            }
        }, async (ws, ev, rec) => {
            fsDeleteFolder(fd)
            ws[0].emit('all', 'unlinkDir', fd, undefined) //chokidar回報被監看之資料夾本身消失
            await waitClosed(rec)
        })
        assert.strict.deepStrictEqual(blocked, 1)
        assert.strict.deepStrictEqual(r.ms, [{ type: 'unlinkDir', fp: '_test_fsWatchFolder_r2' }])
        assert.strict.deepStrictEqual(r.emits, [{ kind: 'unlinkDir', src: 'watcher' }])
        assert.strict.deepStrictEqual(r.types, ['watch', 'ready', 'emit', 'unwatch', 'closed', 'clear'])
    })

    it(`should notify unlinkDir of the watched folder itself once when the poll reports it first and chokidar reports it before the delayed unwatch runs (fake chokidar)`, async function() {
        let fd = './_test_fsWatchFolder_r3'
        let wsRef = null
        let sent = 0
        let r = await runRoot(fd, (e) => {
            if (e.type === 'emit' && e.src === 'timer' && sent === 0) {
                sent++
                //輪詢之emit之後、延後之unWatch之前, chokidar才回報同一次消失(微任務於本輪詢回呼結束後即執行)
                queueMicrotask(() => wsRef[0].emit('all', 'unlinkDir', fd, undefined))
            }
        }, async (ws, ev, rec) => {
            wsRef = ws
            fsDeleteFolder(fd)
            await waitClosed(rec)
        })
        assert.strict.deepStrictEqual(sent, 1)
        assert.strict.deepStrictEqual(r.ms, [{ type: 'unlinkDir', fp: '_test_fsWatchFolder_r3' }])
        assert.strict.deepStrictEqual(r.emits, [{ kind: 'unlinkDir', src: 'timer' }])
        assert.strict.deepStrictEqual(r.types, ['watch', 'ready', 'emit', 'unwatch', 'closed', 'clear'])
    })

    it(`should still notify unlinkDir of a sub folder reported by chokidar and then once the watched folder itself disappears (fake chokidar)`, async function() {
        //只有被監看之資料夾本身之unlinkDir算一次消失; 子資料夾之unlinkDir照常派發且不影響其後之消失通知
        let fd = './_test_fsWatchFolder_r4'
        let r = await runRoot(fd, () => {}, async (ws, ev, rec) => {
            ws[0].emit('all', 'unlinkDir', `${fd}/sub`, undefined)
            ws[0].emit('all', 'unlinkDir', `${fd}/sub`, undefined) //同一子資料夾之重複事件不歸本規則(照常派發)
            fsDeleteFolder(fd)
            await waitClosed(rec)
        })
        assert.strict.deepStrictEqual(r.ms, [
            { type: 'unlinkDir', fp: 'sub' },
            { type: 'unlinkDir', fp: 'sub' },
            { type: 'unlinkDir', fp: '_test_fsWatchFolder_r4' },
        ])
        assert.strict.deepStrictEqual(r.emits, [
            { kind: 'unlinkDir', src: 'watcher' },
            { kind: 'unlinkDir', src: 'watcher' },
            { kind: 'unlinkDir', src: 'timer' },
        ])
    })

    it(`should notify unlinkDir again for each later disappearance after the folder reappears and a new watcher is created (fake chokidar)`, async function() {
        //一次消失只一次, 不是整個生命週期只一次: 資料夾再現且重建watcher後再消失須再通知
        let fd = './_test_fsWatchFolder_r5'
        let r = await runRoot(fd, () => {}, async (ws, ev, rec) => {
            fsDeleteFolder(fd)
            await waitClosed(rec)
            let from = rec.mark()
            fsCreateFolder(fd)
            await rec.wait((e) => e.type === 'watch', from)
            fsDeleteFolder(fd)
            let ec = await rec.wait((e) => e.type === 'closed', from)
            await rec.wait((e) => e.type === 'tick' && !e.watching, rec.events.indexOf(ec) + 1)
        })
        assert.strict.deepStrictEqual(r.emits, [{ kind: 'unlinkDir', src: 'timer' }, { kind: 'unlinkDir', src: 'timer' }])
        assert.strict.deepStrictEqual(r.types, ['watch', 'ready', 'emit', 'unwatch', 'closed', 'watch', 'emit', 'unwatch', 'closed', 'clear'])
    })

})


//排程第610項⑤之常駐路徑(twsm1b; R-DIAG-01規則20): 停止監看時chokidar之unwatch同步拋錯或close被reject, 記錄經getDiag(opt)出口——預設console.error只出固定詞彙label與安全摘要(不出錯誤本體與路徑); opt.funLog為函數時只交給它; opt.logDetail為true時輸出遮罩後之細節
//以替身包住chokidar之FSWatcher.prototype之unwatch與close(先執行原方法再拋錯/reject, 監看資源照常釋放), 案例結束還原; 以onTrace之watch、closed事件同步
describe(`fsWatchFolder 停止監看之診斷出口(opt.funLog、opt.logDetail)`, function() {

    let fd = './test/_tmp/fsWatchFolderDiag'

    before(function() {
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(`${fd}/f.txt`, 'x', 'utf8')
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    //runClear, 建監看、等watch事件後clear, 等closed事件; 回傳funLog之呼叫與console.error之記錄
    let runClear = async (opt) => {
        let fn = (await import('../src/fsWatchFolder.mjs')).default
        let { FSWatcher } = await import('chokidar')
        let pu = FSWatcher.prototype.unwatch
        let pc = FSWatcher.prototype.close
        FSWatcher.prototype.unwatch = function(...a) {
            pu.apply(this, a)
            throw new Error(`unwatch failed at ${fd}/SECRETDIR`)
        }
        FSWatcher.prototype.close = function(...a) {
            return pc.apply(this, a).then(() => {
                throw Object.assign(new Error(`close failed at ${fd}/SECRETDIR`), { code: 'EPERM' })
            })
        }
        let rec = []
        let calls = []
        let ce = console.error
        console.error = (...a) => rec.push(a)
        try {
            await new Promise((resolve, reject) => {
                let t = setTimeout(() => reject(new Error('watch/closed not received within 10s')), 10000)
                let ev = null
                let o = {
                    timeInterval: 20,
                    ...opt,
                    onTrace: (e) => {
                        if (e.type === 'watch') {
                            setImmediate(() => ev.clear())
                        }
                        if (e.type === 'closed') {
                            clearTimeout(t)
                            resolve()
                        }
                    },
                }
                if (opt.funLog === 'rec') {
                    o.funLog = (...a) => calls.push(a)
                }
                ev = fn(fd, o)
            })
        }
        finally {
            console.error = ce
            FSWatcher.prototype.unwatch = pu
            FSWatcher.prototype.close = pc
        }
        return { calls, rec }
    }

    it(`should print only the fixed labels and safe summaries to console.error by default (no error text, no path)`, async function() {
        let { rec } = await runClear({})
        assert.strict.deepStrictEqual(rec, [
            ['[wsemi fsWatchFolder] can not unwatch', { errType: 'Error' }],
            ['[wsemi fsWatchFolder] can not close watcher', { errType: 'Error', errCode: 'EPERM' }],
        ])
        assert.strict.deepStrictEqual(JSON.stringify(rec).includes('SECRETDIR'), false)
    })

    it(`should hand both records only to opt.funLog with details, writing nothing to console.error`, async function() {
        let { calls, rec } = await runClear({ funLog: 'rec' })
        assert.strict.deepStrictEqual(calls.map((c) => [c[0], c[1]]), [
            ['[wsemi fsWatchFolder] can not unwatch', { errType: 'Error' }],
            ['[wsemi fsWatchFolder] can not close watcher', { errType: 'Error', errCode: 'EPERM' }],
        ])
        assert.strict.deepStrictEqual(calls.every((c) => c[2] instanceof Error), true)
        assert.strict.deepStrictEqual(rec.length, 0)
    })

    it(`should print the masked details to console.error with opt.logDetail true`, async function() {
        let { rec } = await runClear({ logDetail: true })
        assert.strict.deepStrictEqual(rec.map((a) => a[0]), ['[wsemi fsWatchFolder] can not unwatch', '[wsemi fsWatchFolder] can not close watcher'])
        assert.strict.deepStrictEqual(rec.every((a) => a[1] instanceof Error), true)
    })

})


//主控裁定(twsm1c, twsm1b需裁示1 A; R-DIAG-01規則20): 監聽器拋錯之通報(evEmit)與停止監看錯誤之記錄同一診斷出口——opt.logDetail、opt.funLog同一快照;
//無error監聽者(或拋錯者即error監聽器)時: 預設console.error'[wsemi fsWatchFolder] listener threw'與安全摘要, opt.funLog為函數時只交給它, opt.logDetail為true時console.error輸出遮罩後之細節; 有error監聽者時仍以error事件交給它(程式化通道)
//以假watcher決定性送出all、error事件(test/tools/fsWatchKit之withFakeChokidar)
describe(`fsWatchFolder 監聽器拋錯之通報經同一診斷出口(twsm1c)`, function() {

    let fd = './test/_tmp/fsWatchFolderListener'

    before(function() {
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(`${fd}/f.txt`, 'x', 'utf8')
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    //runEmit, 建監看(假watcher)後執行act(ev, w); 回傳funLog之呼叫與console.error之記錄
    let runEmit = async (opt, act) => withFakeChokidar(async (ws) => {
        let rec = []
        let calls = []
        let ce = console.error
        console.error = (...a) => rec.push(a)
        let ev = null
        try {
            let o = { timeInterval: 20, ...opt }
            if (opt.funLog === 'rec') {
                o.funLog = (...a) => calls.push(a)
            }
            ev = fsWatchFolder(fd, o)
            await waitUntil(() => ws.length > 0)
            await act(ev, ws[0])
        }
        finally {
            console.error = ce
            if (ev) {
                ev.clear()
            }
        }
        return { calls, rec }
    })

    let throwChange = (ev, w) => {
        ev.on('change', () => {
            throw new Error('token=SECRET-9f3a')
        })
        w.emit('all', 'change', `${fd}/f.txt`, undefined)
    }

    it(`should hand a change-listener throw only to opt.funLog as (label, safe, detail) when there is no error listener`, async function() {
        let { calls, rec } = await runEmit({ funLog: 'rec' }, throwChange)
        assert.strict.deepStrictEqual([calls.length, calls[0][0], calls[0][1]], [1, '[wsemi fsWatchFolder] listener threw', { errType: 'Error' }])
        assert.strict.deepStrictEqual(calls[0][2].event, 'change')
        assert.strict.deepStrictEqual(calls[0][2].err instanceof Error && calls[0][2].err.message, 'token=***')
        assert.strict.deepStrictEqual(rec.length, 0)
    })

    it(`should print the fixed label and the safe summary to console.error by default, and the masked detail with opt.logDetail true`, async function() {
        let a = await runEmit({}, throwChange)
        assert.strict.deepStrictEqual(a.rec, [['[wsemi fsWatchFolder] listener threw', { errType: 'Error' }]])
        let b = await runEmit({ logDetail: true }, throwChange)
        assert.strict.deepStrictEqual([b.rec.length, b.rec[0][0]], [1, '[wsemi fsWatchFolder] listener threw'])
        assert.strict.deepStrictEqual(b.rec[0][1].err instanceof Error && b.rec[0][1].err.message, 'token=***')
    })

    it(`should treat non-true logDetail and non-function funLog as not given (K3)`, async function() {
        for (let o of [{ logDetail: 'true' }, { logDetail: 1 }, { funLog: 'x' }]) {
            let r = await runEmit(o, throwChange)
            assert.strict.deepStrictEqual(r.rec, [['[wsemi fsWatchFolder] listener threw', { errType: 'Error' }]], JSON.stringify(o))
        }
    })

    it(`should hand an error-listener throw (watcher error event) only to opt.funLog`, async function() {
        let { calls, rec } = await runEmit({ funLog: 'rec' }, (ev, w) => {
            ev.on('error', () => {
                throw new Error('in error listener')
            })
            w.emit('error', Object.assign(new Error('boom'), { code: 'EPERM' }))
        })
        assert.strict.deepStrictEqual([calls.length, calls[0][0], calls[0][1]], [1, '[wsemi fsWatchFolder] listener threw', { errType: 'Error' }])
        assert.strict.deepStrictEqual(rec.length, 0)
    })

    it(`should still deliver a change-listener throw to an error listener (programmatic channel) and not to opt.funLog`, async function() {
        let got = []
        let { calls, rec } = await runEmit({ funLog: 'rec' }, (ev, w) => {
            ev.on('error', (m) => got.push(m.fun))
            throwChange(ev, w)
        })
        assert.strict.deepStrictEqual([got, calls.length, rec.length], [['listener'], 0, 0])
    })

})


//主控裁定(twsm1c): 監看之資料夾本身消失時派發unlinkDir之change(計時器內之evEmit)亦經同一診斷出口
describe(`fsWatchFolder 監看資料夾消失時之監聽器拋錯通報(twsm1c)`, function() {

    let fd2 = './test/_tmp/fsWatchFolderRootGoneDiag'

    after(function() {
        fs.rmSync(fd2, { recursive: true, force: true })
    })

    it(`should hand an unlinkDir change-listener throw (root folder removed) only to opt.funLog`, async function() {
        fs.mkdirSync(fd2, { recursive: true })
        let calls = []
        let rec = []
        let ce = console.error
        console.error = (...a) => rec.push(a)
        let ev = null
        try {
            await withFakeChokidar(async (ws) => {
                ev = fsWatchFolder(fd2, { timeInterval: 20, funLog: (...a) => calls.push(a) })
                ev.on('change', (m) => {
                    if (m.type === 'unlinkDir') {
                        throw new Error('token=SECRET-9f3a')
                    }
                })
                await waitUntil(() => ws.length > 0)
                fs.rmSync(fd2, { recursive: true, force: true })
                await waitUntil(() => calls.length > 0)
            })
        }
        finally {
            console.error = ce
            if (ev) {
                ev.clear()
            }
        }
        assert.strict.deepStrictEqual([calls[0][0], calls[0][1], calls[0][2].event], ['[wsemi fsWatchFolder] listener threw', { errType: 'Error' }, 'change'])
        assert.strict.deepStrictEqual(rec.length, 0)
    })

})
