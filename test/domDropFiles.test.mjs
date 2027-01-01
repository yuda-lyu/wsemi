import assert from 'assert'
//import domDropFiles from '../src/domDropFiles.mjs'
import domDropFiles from '../src/domDropFiles.mjs'
import { traceRec, useFakeClock } from './tools/timeKit.mjs'
import { mkBrowser, mkFile, mkItem, mkDataTransfer, mkDragEvent, fiveOnTrace, collectUnhandled, mkMeta, flush } from './tools/domFilesKit.mjs'
import { NOT_ELE } from './tools/domArgKit.mjs'


//ws492e: W-17(使用者2026-11-16「甲」): 會掛載事件監聽者比照domAppend, domDropFiles之ele非元素即以固定訊息(V19)拋錯、先於任何監聽之掛載與evem之建立(原ele.addEventListener對null拋原生TypeError)
//  規格: dspec〈輸入參數之檢測機制〉§11 W-17、V19、V20(不回顯輸入值)、V17(無殘留)
//  DOM測試作法: 以最小假瀏覽器(test/tools/domFilesKit.mjs之mkBrowser)驅動, 真實拖放事件派送屬瀏覽器語義, 另以真瀏覽器實測
describe(`domDropFiles`, function() {

    let env = null

    beforeEach(function() {
        env = mkBrowser()
    })

    afterEach(function() {
        env.restore()
    })

    //spec: ele非元素拋Error('invalid ele: must be an element'), 先於任何動作(觀察回調未被呼叫)
    for (let [label, v] of NOT_ELE) {
        it(`should throw invalid ele when ele is ${label}, before any trace notification`, function() {
            let n = 0
            assert.throws(() => domDropFiles(v, { onTrace: () => n++ }), (err) => {
                assert.strict.deepStrictEqual(err instanceof Error, true)
                assert.strict.deepStrictEqual(err.message, 'invalid ele: must be an element')
                return true
            })
            assert.strict.deepStrictEqual(n, 0)
        })
    }

    //spec(V20): 訊息不回顯輸入值
    it(`should not echo the input value in the error message`, function() {
        assert.throws(() => domDropFiles('SECRET-ele-9f3a'), (err) => !err.message.includes('SECRET'))
    })

    //spec: 有效元素掛上4個拖放監聽並回傳事件物件, off移除全部
    it(`should mount the four drag listeners on a valid element and remove them by off`, function() {
        let ele = env.document.createElement('div')
        let ev = domDropFiles(ele)
        assert.strict.deepStrictEqual(ele.nListeners(), 4)
        assert.strict.deepStrictEqual(typeof ev.on, 'function')
        ev.off()
        assert.strict.deepStrictEqual(ele.nListeners(), 0)
    })

})


describe(`domDropFiles 觀察回調(R-TRACE-01)`, function() {

    //以最小假瀏覽器(test/tools/domFilesKit.mjs之mkBrowser)與假拖放事件驗證opt.onTrace之事件語意; 瀏覽器本身之拖放事件派送非本檔驗證範圍, 依函數註解所載之現象手動依序派發
    //100ms判定(dgOut之setTimeout)本身即規格, 於假時鐘下以advance精確推進(P5), 其餘斷言事件序列與內容(P1、P2); 讀取拖曳內容為純microtask鏈, 以files或error事件為同步點
    //未傳回調時行為不變、回調之拋錯與回傳rejection不影響拖曳處理、不產生未處理之rejection(P3、P4)
    //seq記錄onTrace事件('t:<type>')與使用端事件('ev:<name>')之通知先後, 驗證JSDoc「事件皆於派發對應事件之前通知」

    let env = null

    beforeEach(function() {
        env = mkBrowser()
    })

    afterEach(function() {
        env.restore()
    })

    //mk, 建立被監聽元素與ev; o.cb為true時getFiles監聽器內呼叫cb、o.boom為true時getFiles監聽器於記錄後拋錯; got為getFiles收到之訊息
    let mk = (o = {}) => {
        let ele = env.document.createElement('div')
        let seq = []
        let got = []
        let tr = traceRec()
        let onTrace = (e) => {
            seq.push('t:' + e.type)
            tr.on(e)
        }
        let ev = domDropFiles(ele, { onTrace })
        ev.on('dropIn', () => seq.push('ev:dropIn'))
        ev.on('dropOut', () => seq.push('ev:dropOut'))
        ev.on('error', () => seq.push('ev:error'))
        ev.on('getFiles', (msg) => {
            seq.push('ev:getFiles')
            got.push(msg)
            if (o.cb) {
                msg.cb()
            }
            if (o.boom) {
                throw new Error('listener boom')
            }
        })
        return { ele, ev, seq, got, tr }
    }

    //dtOk, 一般檔案1個(files)與項目2個(1檔案、1資料夾含1檔案)之dataTransfer: files有type者1、entries共3(a.txt、d、b.txt)、其中檔案2
    let dtOk = () => mkDataTransfer({
        files: [mkFile('a.txt'), { name: 'dir', type: '' }],
        entries: [{ file: 'a.txt' }, { dir: 'd', children: [{ file: 'b.txt' }] }],
    })

    //dtBad, 讀取files時拋錯之dataTransfer(treeFiles讀v.type拋錯 → treeDataTransfer reject → 派發error)
    let dtBad = () => {
        let bad = { name: 'x' }
        let get = () => {
            throw new Error('type boom')
        }
        Object.defineProperty(bad, 'type', { get })
        return { files: [bad], items: [] }
    }

    it(`should notify in with emit true only for the first entering and before dropIn is emitted`, function() {
        let { ele, seq, tr } = mk()
        ele.dispatchEvent(mkDragEvent('dragenter'))
        ele.dispatchEvent(mkDragEvent('dragover'))
        ele.dispatchEvent(mkDragEvent('dragover'))
        //JSDoc onTrace: in為收到dragenter、dragover或drop, emit為是否為自上次移出後首次移入而即將派發dropIn; 事件於派發dropIn之前通知
        assert.strict.deepStrictEqual(tr.events.map((e) => [e.type, e.emit]), [['in', true], ['in', false], ['in', false]])
        assert.strict.deepStrictEqual(seq, ['t:in', 'ev:dropIn', 't:in', 't:in'])
    })

    it(`should notify out with by dragleave and then leave with emit true exactly 100ms later before dropOut is emitted`, async function() {
        let clock = useFakeClock()
        try {
            let { ele, seq, tr } = mk()
            ele.dispatchEvent(mkDragEvent('dragenter'))
            ele.dispatchEvent(mkDragEvent('dragleave'))
            //JSDoc onTrace: out為收到dragleave而暫視為移出並排定100ms後判定(by為dragleave、ms固定100); 100ms本身即規格(假時鐘)
            await clock.advance(99)
            assert.strict.deepStrictEqual(seq, ['t:in', 'ev:dropIn', 't:out'])
            await clock.advance(1)
            let leave = await tr.wait((e) => e.type === 'leave')
            //JSDoc onTrace: leave為100ms後之判定, emit為true代表期間未再移入而即將派發dropOut
            assert.strict.deepStrictEqual({ out: tr.events[1], leave }, { out: { type: 'out', by: 'dragleave', ms: 100 }, leave: { type: 'leave', emit: true } })
            assert.strict.deepStrictEqual(seq, ['t:in', 'ev:dropIn', 't:out', 't:leave', 'ev:dropOut'])
        }
        finally {
            clock.restore()
        }
    })

    it(`should notify leave with emit false and not emit dropOut when it enters again within the 100ms window`, async function() {
        let clock = useFakeClock()
        try {
            let { ele, seq, tr } = mk()
            ele.dispatchEvent(mkDragEvent('dragenter'))
            ele.dispatchEvent(mkDragEvent('dragleave'))
            await clock.advance(99)
            ele.dispatchEvent(mkDragEvent('dragover')) //第99ms又移入(dragleave後緊接子元素之dragenter/dragover為常態)
            await clock.advance(1)
            await tr.wait((e) => e.type === 'leave')
            //JSDoc onTrace: leave之emit為false代表期間又收到in而不派發dropOut; 此時仍為移入狀態, 其後之dragover不重複派發dropIn
            ele.dispatchEvent(mkDragEvent('dragover'))
            assert.strict.deepStrictEqual(seq, ['t:in', 'ev:dropIn', 't:out', 't:in', 't:leave', 't:in'])
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'leave' || e.type === 'in').map((e) => e.emit), [true, false, false, false])
            //真正移出後(100ms內無再移入)才派發dropOut, 且只一次
            ele.dispatchEvent(mkDragEvent('dragleave'))
            await clock.advance(100)
            await tr.wait((e) => e.type === 'leave', 0, 2)
            assert.strict.deepStrictEqual(seq.slice(6), ['t:out', 't:leave', 'ev:dropOut'])
            assert.strict.deepStrictEqual(tr.events.filter((e) => e.type === 'leave').map((e) => e.emit), [false, true])
        }
        finally {
            clock.restore()
        }
    })

    it(`should notify drop, in and files with the counts before getFiles is emitted, then out by cb and leave after the user calls cb`, async function() {
        let clock = useFakeClock()
        try {
            let { ele, seq, got, tr } = mk({ cb: true })
            ele.dispatchEvent(mkDragEvent('drop', dtOk()))
            let files = await tr.wait((e) => e.type === 'files')
            //JSDoc onTrace: drop為收到drop而開始讀取; files之files為dataTransfer.files有類型者數量(1)、filesTree為遍歷後之檔案數量(a.txt、b.txt共2)、entries為遍歷後之檔案與資料夾總數(a.txt、d、b.txt共3)
            assert.strict.deepStrictEqual(files, { type: 'files', files: 1, filesTree: 2, entries: 3 })
            //事件值與派發給使用端之getFiles內容一致
            assert.strict.deepStrictEqual(got.map((m) => [m.files.length, m.filesTree.length, m.entries.length]), [[1, 2, 3]])
            //JSDoc onTrace: 事件皆於派發對應事件之前通知; cb被呼叫(out by cb)後100ms才判定
            assert.strict.deepStrictEqual(seq, ['t:drop', 't:in', 'ev:dropIn', 't:files', 'ev:getFiles', 't:out'])
            assert.strict.deepStrictEqual(tr.events[tr.events.length - 1], { type: 'out', by: 'cb', ms: 100 })
            await clock.advance(100)
            await tr.wait((e) => e.type === 'leave')
            assert.strict.deepStrictEqual(seq.slice(6), ['t:leave', 'ev:dropOut'])
        }
        finally {
            clock.restore()
        }
    })

    it(`should notify error before error is emitted when reading the dropped content fails or the getFiles listener throws`, async function() {
        //JSDoc onTrace: error為讀取失敗或getFiles之監聽器拋錯而即將派發error
        let a = mk()
        a.ele.dispatchEvent(mkDragEvent('drop', dtBad()))
        await a.tr.wait((e) => e.type === 'error')
        assert.strict.deepStrictEqual(a.seq, ['t:drop', 't:in', 'ev:dropIn', 't:error', 'ev:error'])
        let b = mk({ boom: true })
        b.ele.dispatchEvent(mkDragEvent('drop', dtOk()))
        await b.tr.wait((e) => e.type === 'error')
        assert.strict.deepStrictEqual(b.seq, ['t:drop', 't:in', 'ev:dropIn', 't:files', 'ev:getFiles', 't:error', 'ev:error'])
    })

    it(`should notify off once, remove the DOM listeners and notify nothing more (pending judgement and reading included) after ev.off()`, async function() {
        let clock = useFakeClock()
        try {
            //排定中之100ms判定
            let a = mk()
            assert.strict.deepStrictEqual(a.ele.nListeners(), 4)
            a.ele.dispatchEvent(mkDragEvent('dragenter'))
            a.ele.dispatchEvent(mkDragEvent('dragleave'))
            a.ev.off()
            a.ev.off() //重複呼叫不重複通知
            await clock.advance(100)
            //JSDoc onTrace: 呼叫off之後不再通知(含off前已排定之100ms判定), 其對ev之派發維持原行為(舊版off只移除DOM監聽, 不取消已排定之判定)
            assert.strict.deepStrictEqual(a.seq, ['t:in', 'ev:dropIn', 't:out', 't:off', 'ev:dropOut'])
            assert.strict.deepStrictEqual(a.ele.nListeners(), 0)
            a.ele.dispatchEvent(mkDragEvent('dragenter')) //監聽已移除
            assert.strict.deepStrictEqual(a.seq.length, 5)
            //讀取中
            let b = mk()
            b.ele.dispatchEvent(mkDragEvent('drop', dtOk()))
            b.ev.off()
            await flush()
            assert.strict.deepStrictEqual(b.seq, ['t:drop', 't:in', 'ev:dropIn', 't:off', 'ev:getFiles'])
        }
        finally {
            clock.restore()
        }
    })

    it(`should give the same results without onTrace, with a recording onTrace, and with a throwing, rejecting or invalid onTrace`, async function() {
        //R-TRACE-01 P3: 未傳觀察回調(含省略第2參數)時行為不變; P4: 回調之拋錯與回傳之rejection不影響拖曳處理、不產生未處理之rejection
        let un = collectUnhandled()
        let rec = traceRec()
        let got = []
        try {
            for (let onTrace of fiveOnTrace(rec.on)) {
                let clock = useFakeClock()
                try {
                    let ele = env.document.createElement('div')
                    let out = []
                    let ev = onTrace === undefined ? domDropFiles(ele) : domDropFiles(ele, { onTrace })
                    ev.on('dropIn', () => out.push('dropIn'))
                    ev.on('dropOut', () => out.push('dropOut'))
                    ev.on('error', (err) => out.push('error:' + err.message))
                    ev.on('getFiles', (m) => {
                        out.push(`getFiles:${m.files.length}/${m.filesTree.length}/${m.entries.length}`)
                        m.cb()
                    })
                    //drop成功(getFiles、cb、100ms後dropOut)
                    ele.dispatchEvent(mkDragEvent('dragenter'))
                    ele.dispatchEvent(mkDragEvent('drop', dtOk()))
                    await flush()
                    await clock.advance(100)
                    //drop失敗(error)
                    ele.dispatchEvent(mkDragEvent('drop', dtBad()))
                    await flush()
                    //移出後又移入(100ms內)不派發dropOut
                    ele.dispatchEvent(mkDragEvent('dragleave'))
                    await clock.advance(60)
                    ele.dispatchEvent(mkDragEvent('dragover'))
                    await clock.advance(40)
                    //真正移出
                    ele.dispatchEvent(mkDragEvent('dragleave'))
                    await clock.advance(100)
                    ev.off()
                    got.push({ out, listeners: ele.nListeners() })
                }
                finally {
                    clock.restore()
                }
            }
            await flush()
            await flush()
        }
        finally {
            un.stop()
        }
        //使用端事件序列: dragenter的dropIn → drop成功(getFiles、cb後100ms的dropOut) → drop失敗(再移入故dropIn、error) → 移出後60ms又移入不派發 → 真正移出後100ms的dropOut
        let one = {
            out: ['dropIn', 'getFiles:1/2/3', 'dropOut', 'dropIn', 'error:type boom', 'dropOut'],
            listeners: 0,
        }
        assert.strict.deepStrictEqual(got, [one, one, one, one, one])
        assert.strict.deepStrictEqual(un.list, [])
        //紀錄器確有收到事件
        assert.strict.deepStrictEqual(rec.events.length > 0, true)
        assert.strict.deepStrictEqual(rec.events.some((e) => e.type === 'files') && rec.events.some((e) => e.type === 'error') && rec.events.some((e) => e.type === 'off'), true)
    })

    it(`should accept an omitted, null or non-object second parameter as no callback (including being used directly as an array callback)`, function() {
        //opt為選用: 省略、null、數字(如[ele].map(domDropFiles)傳入之索引)皆視同未傳回調, 行為同舊版
        let eles = [env.document.createElement('div'), env.document.createElement('div'), env.document.createElement('div')]
        let evs = [domDropFiles(eles[0]), domDropFiles(eles[1], null), ...eles.slice(2).map(domDropFiles)]
        let out = []
        evs.forEach((ev, i) => ev.on('dropIn', () => out.push(i)))
        eles.forEach((ele) => ele.dispatchEvent(mkDragEvent('dragenter')))
        assert.strict.deepStrictEqual(out, [0, 1, 2])
    })

    it(`should notify in, out, leave, drop, files, error and off with frozen events of primitive fields and no receiver`, async function() {
        //JSDoc opt.onTrace: 事件為凍結物件{ type, ... }, 欄位依type列舉且皆為原始值; 回調不帶接收者呼叫(R-TRACE-01 P4)
        let clock = useFakeClock()
        try {
            let rec = traceRec()
            let m = mkMeta(rec.on)
            let ele = env.document.createElement('div')
            let ev = domDropFiles(ele, { onTrace: m.fn })
            ev.on('getFiles', (msg) => msg.cb())
            ele.dispatchEvent(mkDragEvent('dragenter')) //in
            ele.dispatchEvent(mkDragEvent('dragleave')) //out(dragleave)
            await clock.advance(100) //leave
            ele.dispatchEvent(mkDragEvent('drop', dtOk())) //drop, in, files, out(cb)
            await rec.wait((e) => e.type === 'out' && e.by === 'cb')
            await clock.advance(100) //leave
            ele.dispatchEvent(mkDragEvent('drop', dtBad())) //drop, in, error
            await rec.wait((e) => e.type === 'error')
            ev.off() //off
            let keys = {}
            for (let e of rec.events) {
                keys[e.type] = Object.keys(e).sort().join(',')
            }
            assert.strict.deepStrictEqual(keys, { in: 'emit,type', out: 'by,ms,type', leave: 'emit,type', drop: 'type', files: 'entries,files,filesTree,type', error: 'type', off: 'type' })
            //欄位皆為原始值(數字、字串、布林或null)
            assert.strict.deepStrictEqual(rec.events.every((e) => Object.values(e).every((v) => v === null || ['number', 'string', 'boolean'].includes(typeof v))), true)
            //事件為凍結物件, 回調不帶接收者(this為undefined)
            assert.strict.deepStrictEqual(m.meta.length > 0 && m.meta.length === rec.events.length && m.meta.every(([self, frozen]) => self === undefined && frozen), true)
        }
        finally {
            clock.restore()
        }
    })

    //R-EVEM-RAW-01規則2(第663項): 計時器與Promise鏈之catch內(無呼叫端承接)之派發經evEmit
    it(`should isolate a throwing dropOut listener in the 100ms timer: no uncaught exception, reported to the error event as { fun: 'listener', name: 'dropOut' } [R-EVEM-RAW-01]`, async function() {
        let clock = useFakeClock()
        try {
            let { ele, ev, seq } = mk()
            let errs = []
            ev.on('error', (m) => errs.push(m))
            ev.on('dropOut', () => {
                throw new Error('consumer boom')
            })
            ele.dispatchEvent(mkDragEvent('dragenter'))
            ele.dispatchEvent(mkDragEvent('dragleave'))
            await clock.advance(100)
            assert.strict.deepStrictEqual(errs.map((m) => [m.fun, m.name, m.msg.message]), [['listener', 'dropOut', 'consumer boom']])
            assert.strict.deepStrictEqual(seq.filter((x) => x === 'ev:dropOut' || x === 'ev:error'), ['ev:dropOut', 'ev:error'])
        }
        finally {
            clock.restore()
        }
    })

    it(`should not leave an unhandled rejection when an error listener throws while the read failure is reported (the catch of the promise chain), and report it through the diagnostic output [R-EVEM-RAW-01]`, async function() {
        let un = collectUnhandled()
        let printed = []
        let savedErr = console.error
        console.error = (...a) => printed.push(a)
        try {
            let { ele, ev } = mk()
            ev.on('error', () => {
                throw new Error('error listener boom')
            })
            ele.dispatchEvent(mkDragEvent('drop', dtBad()))
            await flush()
            await flush()
        }
        finally {
            console.error = savedErr
            un.stop()
        }
        assert.strict.deepStrictEqual(un.list, [])
        assert.strict.deepStrictEqual(printed.map((a) => a[0]), ['[wsemi domDropFiles] listener threw'])
    })

    it(`should report a throwing dropOut listener and a throwing error listener to opt.funLog instead of the console`, async function() {
        let logs = []
        let fl = (...a) => logs.push(a)
        let clock = useFakeClock()
        let saved = console.error
        console.error = (...a) => logs.push(['console', ...a])
        try {
            let ele = env.document.createElement('div')
            let ev = domDropFiles(ele, { funLog: fl })
            ev.on('dropOut', () => {
                throw new Error('consumer boom')
            })
            ele.dispatchEvent(mkDragEvent('dragenter'))
            ele.dispatchEvent(mkDragEvent('dragleave'))
            await clock.advance(100)
            ev.on('error', () => {
                throw new Error('error listener boom')
            })
            ele.dispatchEvent(mkDragEvent('drop', dtBad()))
            await flush()
            await flush()
        }
        finally {
            console.error = saved
            clock.restore()
        }
        assert.strict.deepStrictEqual(logs.map((a) => a.slice(0, 2)), new Array(2).fill(['[wsemi domDropFiles] listener threw', { errType: 'Error' }]))
    })

    //getFiles之監聽器拋錯轉為error事件為文件化之契約(JSDoc與onTrace之error說明), 鏈尾有.catch承接, 刻意不套evEmit(見帳本R-EVEM-RAW-01)
    it(`should keep reporting a throwing getFiles listener as the plain error (documented contract, caught by the .catch of the chain) [R-EVEM-RAW-01]`, async function() {
        let a = mk({ boom: true })
        let errs = []
        a.ev.on('error', (e) => errs.push(e))
        a.ele.dispatchEvent(mkDragEvent('drop', dtOk()))
        await a.tr.wait((e) => e.type === 'error')
        assert.strict.deepStrictEqual(errs.map((e) => e.message), ['listener boom'])
    })

})


describe(`domDropFiles 拖曳內容之讀取、files判定與失敗(第1493項)`, function() {

    //規格(JSDoc【getFiles事件之內容】【讀法】【讀取失敗】): 讀完整個資料夾(同一reader呼叫readEntries至回傳空陣列)、file://且安全環境且具getAsFileSystemHandle且非不透明來源時改用控制代碼、
    //  兩種讀法輸出同形、資料夾或資料夾內之檔案讀取失敗即error而不派發getFiles並自行離場一次、最外層檔案讀取失敗改用已取得之File、files不漏類型為空之檔案、entries恆為陣列
    //  瀏覽器語義(拖放派送、File讀取、file://之限制、非安全環境)由domDropFilesBrowser.test.mjs以真瀏覽器驗證
    this.timeout(10000)

    let env = null
    let restores = []

    beforeEach(function() {
        env = mkBrowser()
    })

    afterEach(function() {
        for (let r of restores.splice(0).reverse()) {
            r()
        }
        env.restore()
    })

    //setGlobal, 覆蓋全域(location、isSecureContext、navigator), 由afterEach還原
    let setGlobal = (k, v) => defGlobal(k, { value: v, configurable: true, writable: true })

    //defGlobal, 以屬性描述覆蓋全域, 由afterEach還原
    let defGlobal = (k, desc) => {
        let prev = Object.getOwnPropertyDescriptor(globalThis, k)
        Object.defineProperty(globalThis, k, desc)
        restores.push(() => {
            delete globalThis[k]
            if (prev) {
                Object.defineProperty(globalThis, k, prev)
            }
        })
    }

    //asFile, 模擬file://頁面(安全環境, 來源可讀localStorage)
    let asFile = () => {
        setGlobal('location', { protocol: 'file:' })
        setGlobal('isSecureContext', true)
        setGlobal('localStorage', {})
    }

    //runDrop, 觸發一次drop並推進假時鐘超過離場判定兩輪; seq為onTrace與對外事件之通知先後(out附by)
    //  o.listener取代預設getFiles監聽器(預設呼叫cb)、o.afterDispatch於派送drop後立即呼叫
    let runDrop = async (dt, o = {}) => {
        let ele = env.document.createElement('div')
        let seq = []
        let got = []
        let errs = []
        let printed = []
        let outs = []
        let un = collectUnhandled()
        let saved = {}
        for (let k of ['log', 'info', 'warn', 'error', 'debug']) {
            saved[k] = console[k]
            console[k] = (...a) => printed.push([k, ...a])
        }
        let clock = useFakeClock()
        let ev = null
        let dropEv = mkDragEvent('drop', dt)
        try {
            ev = domDropFiles(ele, { onTrace: (e) => seq.push(e.type === 'out' ? `t:out:${e.by}` : `t:${e.type}`) })
            ev.on('dropIn', () => seq.push('ev:dropIn'))
            ev.on('dropOut', (m) => {
                seq.push('ev:dropOut')
                outs.push(m)
            })
            ev.on('error', (err) => {
                seq.push('ev:error')
                errs.push(err)
            })
            ev.on('getFiles', (m) => {
                seq.push('ev:getFiles')
                got.push(m)
                if (o.listener) {
                    o.listener(m)
                }
                else {
                    m.cb()
                }
            })
            ele.dispatchEvent(dropEv)
            if (o.afterDispatch) {
                o.afterDispatch(ev)
            }
            await flush()
            await clock.advance(100)
            await clock.advance(100)
        }
        finally {
            clock.restore()
            un.stop()
            Object.assign(console, saved)
        }
        return { ele, ev, seq, got, errs, printed, outs, dropEv, unhandled: un.list }
    }

    let SEQ_OK = ['t:drop', 't:in', 'ev:dropIn', 't:files', 'ev:getFiles', 't:out:cb', 't:leave', 'ev:dropOut']
    let SEQ_READ_FAIL = ['t:drop', 't:in', 'ev:dropIn', 't:error', 'ev:error', 't:out:cb', 't:leave', 'ev:dropOut']

    //dtTree, entries規格陣列之dataTransfer(files之第i個對應第i個檔案類項目, 資料夾類型為空, 同瀏覽器)
    let dtTree = (specs, opt = {}) => mkDataTransfer({
        files: specs.filter((s) => s.str === undefined).map((s) => s.dir !== undefined ? { name: s.dir, type: '' } : mkFile(s.file || s.virtual, 0.001, s.type === undefined ? 'text/plain' : s.type)),
        entries: specs,
        ...opt,
    })

    let pick = (entries) => entries.map((e) => [e.type, e.path, e.name, e.file ? e.file.name : null])

    let many = (n, prefix = 'f') => Array.from({ length: n }, (v, i) => ({ file: `${prefix}${i}.txt` }))

    let TREE = {
        dir: 'd',
        children: [
            { file: 'a.txt' },
            { dir: 'sub', children: [{ file: 'b' }, { dir: 'deep', children: [{ file: '中文 空格.txt' }] }] },
            { dir: 'empty' },
        ],
    }
    let TREE_PICK = [
        ['folder', '/d', 'd', null],
        ['file', '/d/a.txt', 'a.txt', 'a.txt'],
        ['folder', '/d/sub', 'sub', null],
        ['file', '/d/sub/b', 'b', 'b'],
        ['folder', '/d/sub/deep', 'deep', null],
        ['file', '/d/sub/deep/中文 空格.txt', '中文 空格.txt', '中文 空格.txt'],
        ['folder', '/d/empty', 'empty', null],
    ]

    //spec: readEntries每次至多回傳100個, 須呼叫至回傳空陣列, 每一層子資料夾皆同
    for (let n of [0, 1, 99, 100, 101, 200, 201, 250]) {
        it(`should read all ${n} files of a folder although one readEntries call returns at most 100`, async function() {
            let r = await runDrop(dtTree([{ dir: 'd', children: many(n) }]))
            assert.strict.deepStrictEqual(r.got.map((m) => m.filesTree.map((e) => e.path)), [many(n).map((v) => `/d/${v.file}`)])
            assert.strict.deepStrictEqual(r.got[0].entries.length, n + 1)
            assert.strict.deepStrictEqual(r.seq, SEQ_OK)
        })
    }

    it(`should read every level completely, 130 files in a sub folder and 101 files in a sub sub folder, in pre-order`, async function() {
        let spec = { dir: 'd', children: [{ file: 'x' }, { dir: 'sub', children: [...many(130), { dir: 'deep', children: many(101, 'g') }] }, { file: 'y' }] }
        let r = await runDrop(dtTree([spec]))
        let exp = ['/d', '/d/x', '/d/sub', ...many(130).map((v) => `/d/sub/${v.file}`), '/d/sub/deep', ...many(101, 'g').map((v) => `/d/sub/deep/${v.file}`), '/d/y']
        assert.strict.deepStrictEqual(r.got.map((m) => m.entries.map((e) => e.path)), [exp])
        assert.strict.deepStrictEqual(r.got[0].filesTree.length, 233)
    })

    it(`should keep calling readEntries until it returns empty even when a batch is shorter than the limit`, async function() {
        let r = await runDrop(dtTree([{ dir: 'd', batch: 2, children: many(5) }]))
        assert.strict.deepStrictEqual(r.got.map((m) => m.filesTree.length), [5])
    })

    //spec: 兩種讀法輸出同一組鍵與同一內容; 一般頁面以entry讀取(handle為null)
    it(`should output entries with the keys type, path, name, entry, handle and file, with handle null, when reading by entries`, async function() {
        let r = await runDrop(dtTree([TREE]))
        let m = r.got[0]
        assert.strict.deepStrictEqual(Object.keys(m).sort(), ['cb', 'entries', 'ev', 'files', 'filesTree'])
        assert.strict.deepStrictEqual(pick(m.entries), TREE_PICK)
        assert.strict.deepStrictEqual(m.entries.map((e) => Object.keys(e).sort().join()), TREE_PICK.map(() => 'entry,file,handle,name,path,type'))
        assert.strict.deepStrictEqual(m.entries.map((e) => [e.handle, e.entry !== null]), TREE_PICK.map(() => [null, true]))
        assert.strict.deepStrictEqual(m.filesTree, m.entries.filter((e) => e.type === 'file'))
    })

    //spec: file://且isSecureContext且項目具getAsFileSystemHandle且來源可讀localStorage時以控制代碼讀取, entry為null、另給handle
    it(`should read by file system handles on a file:// secure page, giving the same type, path, name and files as entries, taking the handle and the entry of each item once`, async function() {
        asFile()
        let calls = { entry: 0, handle: 0 }
        let r = await runDrop(dtTree([TREE, { file: 'top.txt' }], { handle: true, calls }))
        let m = r.got[0]
        assert.strict.deepStrictEqual(pick(m.entries), [...TREE_PICK, ['file', '/top.txt', 'top.txt', 'top.txt']])
        assert.strict.deepStrictEqual(m.entries.map((e) => Object.keys(e).sort().join()), m.entries.map(() => 'entry,file,handle,name,path,type'))
        assert.strict.deepStrictEqual(m.entries.map((e) => [e.entry, e.handle.kind]), m.entries.map((e) => [null, e.type === 'folder' ? 'directory' : 'file']))
        assert.strict.deepStrictEqual(m.filesTree.map((e) => e.path), ['/d/a.txt', '/d/sub/b', '/d/sub/deep/中文 空格.txt', '/top.txt'])
        //files: 資料夾依控制代碼之kind排除
        assert.strict.deepStrictEqual(m.files.map((f) => f.name), ['top.txt'])
        //控制代碼與entry於各項目各取一次(entry只供最外層檔案讀不到時判定其為檔案並改用, 不以entry讀取)
        assert.strict.deepStrictEqual(calls, { entry: 2, handle: 2 })
        assert.strict.deepStrictEqual(r.seq, SEQ_OK)
    })

    it(`should read all 250 files of a folder by handles`, async function() {
        asFile()
        let r = await runDrop(dtTree([{ dir: 'd', children: many(250) }], { handle: true }))
        assert.strict.deepStrictEqual(r.got.map((m) => m.filesTree.length), [250])
        assert.strict.deepStrictEqual(r.got[0].entries.every((e) => e.handle !== null && e.entry === null), true)
    })

    //spec: 四個條件缺一即走entry讀法, 且非安全環境與不透明來源不得呼叫getAsFileSystemHandle; 各案其餘條件皆成立
    let conditions = [
        ['protocol http: and secure context', () => {
            setGlobal('location', { protocol: 'http:' })
            setGlobal('isSecureContext', true)
        }],
        ['protocol https: and secure context', () => {
            setGlobal('location', { protocol: 'https:' })
            setGlobal('isSecureContext', true)
        }],
        ['file: but not a secure context', () => {
            setGlobal('location', { protocol: 'file:' })
            setGlobal('isSecureContext', false)
        }],
        ['file: and isSecureContext being a truthy non-boolean', () => {
            setGlobal('location', { protocol: 'file:' })
            setGlobal('isSecureContext', 'true')
        }],
        ['file: and no isSecureContext', () => setGlobal('location', { protocol: 'file:' })],
        ['secure context without location', () => setGlobal('isSecureContext', true)],
        ['secure context with a null location', () => {
            setGlobal('location', null)
            setGlobal('isSecureContext', true)
        }],
    ].map(([label, set]) => [label, () => {
        setGlobal('localStorage', {})
        set()
    }])
    conditions.push(
        ['file: and secure context but reading localStorage throws (opaque origin, such as a sandboxed iframe)', () => {
            asFile()
            let get = () => {
                throw Object.assign(new Error('denied'), { name: 'SecurityError' })
            }
            defGlobal('localStorage', { get, configurable: true })
        }],
        ['file: and secure context but localStorage is undefined', () => {
            asFile()
            setGlobal('localStorage', undefined)
        }],
        ['file: and secure context but localStorage is null', () => {
            asFile()
            setGlobal('localStorage', null)
        }],
    )
    for (let [label, set] of conditions) {
        it(`should read by entries and never call getAsFileSystemHandle when ${label}`, async function() {
            set()
            let calls = { entry: 0, handle: 0 }
            let r = await runDrop(dtTree([TREE], { handle: true, calls }))
            assert.strict.deepStrictEqual(calls, { entry: 1, handle: 0 })
            assert.strict.deepStrictEqual(r.got.map((m) => pick(m.entries)), [TREE_PICK])
            assert.strict.deepStrictEqual(r.got[0].entries.every((e) => e.handle === null && e.entry !== null), true)
        })
    }

    //spec: 以能否讀取localStorage判定來源, 只讀取該屬性、不寫入任何資料
    it(`should only read the localStorage property to tell the origin, without reading or writing any key of it`, async function() {
        asFile()
        let used = []
        let traps = {}
        for (let k of ['get', 'set', 'has', 'deleteProperty', 'defineProperty', 'ownKeys', 'getOwnPropertyDescriptor']) {
            traps[k] = (...a) => {
                used.push(k)
                return Reflect[k](...a)
            }
        }
        let storage = new Proxy({}, traps)
        let nRead = 0
        let get = () => {
            nRead++
            return storage
        }
        let set = () => used.push('assign')
        defGlobal('localStorage', { get, set, configurable: true })
        let calls = { entry: 0, handle: 0 }
        let r = await runDrop(dtTree([TREE], { handle: true, calls }))
        assert.strict.deepStrictEqual(r.got.map((m) => pick(m.entries)), [TREE_PICK])
        assert.strict.deepStrictEqual(calls.handle, 1)
        assert.strict.deepStrictEqual([nRead > 0, used], [true, []])
    })

    it(`should read by entries and never call getAsFileSystemHandle when an item does not provide it, even on a file:// secure page`, async function() {
        asFile()
        let calls = { entry: 0, handle: 0 }
        let items = [mkItem(TREE, { handle: true, calls }), mkItem({ file: 't.txt' }, { calls })]
        let r = await runDrop({ files: [{ name: 'd', type: '' }, mkFile('t.txt')], items })
        assert.strict.deepStrictEqual(calls, { entry: 2, handle: 0 })
        assert.strict.deepStrictEqual(r.got.map((m) => m.entries.every((e) => e.handle === null)), [true])
    })

    //spec: 非檔案類項目(文字、連結)與無檔案系統來源之檔案不進entries; 後者仍為files之一員
    it(`should skip text items and items without a file system entry in entries, while a virtual file stays in files (by entries and by handles)`, async function() {
        let specs = [{ str: 'text/plain' }, { virtual: 'v.png', type: '' }, { dir: 'd', children: [{ file: 'a' }] }, { str: 'text/uri-list' }, { file: 'n', type: '' }]
        let exp = [['folder', '/d', 'd', null], ['file', '/d/a', 'a', 'a'], ['file', '/n', 'n', 'n']]
        let a = await runDrop(dtTree(specs))
        assert.strict.deepStrictEqual(a.got.map((m) => [m.files.map((f) => f.name), pick(m.entries)]), [[['v.png', 'n'], exp]])
        asFile()
        let b = await runDrop(dtTree(specs, { handle: true }))
        assert.strict.deepStrictEqual(b.got.map((m) => [m.files.map((f) => f.name), pick(m.entries)]), [[['v.png', 'n'], exp]])
        assert.strict.deepStrictEqual(b.seq, SEQ_OK)
    })

    //spec: files以項目之isDirectory判定資料夾而排除, 類型為空之檔案(無副檔名、認不出之副檔名)皆列入; 文字項目排在檔案項目之前不影響對應
    it(`should keep every file with an empty MIME type in files and exclude only directories, wherever they are`, async function() {
        let specs = [{ str: 'text/plain' }, { file: 'a.txt' }, { dir: 'd', children: [] }, { file: 'noext', type: '' }, { dir: 'e', children: [] }, { file: 'x.zzz9', type: '' }]
        let dt = dtTree(specs)
        let r = await runDrop(dt)
        let m = r.got[0]
        assert.strict.deepStrictEqual(m.files.map((f) => [f.type, f.name, f.file.name]), [['file', 'a.txt', 'a.txt'], ['file', 'noext', 'noext'], ['file', 'x.zzz9', 'x.zzz9']])
        //file即dataTransfer.files之原物件
        assert.strict.deepStrictEqual(m.files.map((f) => dt.files.indexOf(f.file)), [0, 2, 4])
    })

    //spec: onTrace之files事件之files為派發之files之數量
    it(`should report the number of dispatched files, empty types included, in the files trace event`, async function() {
        let ele = env.document.createElement('div')
        let rec = traceRec()
        let ev = domDropFiles(ele, { onTrace: rec.on })
        ele.dispatchEvent(mkDragEvent('drop', dtTree([{ file: 'noext', type: '' }, { dir: 'd', children: [] }])))
        await flush()
        ev.off()
        assert.strict.deepStrictEqual(rec.events.find((e) => e.type === 'files'), { type: 'files', files: 1, filesTree: 1, entries: 2 })
    })

    //spec: 瀏覽器不提供項目讀法時, files沿用「類型為空即略過」, entries恆為陣列
    let legacyFiles = () => [mkFile('a.txt'), mkFile('noext', 0.001, ''), { name: 'd', type: '' }]
    let legacy = [
        ['no items', () => ({ files: legacyFiles() })],
        ['items without webkitGetAsEntry', () => ({ files: legacyFiles(), items: [{ kind: 'file' }, { kind: 'file' }, { kind: 'file' }] })],
        ['fewer file items than files', () => ({ files: legacyFiles(), items: [mkItem({ file: 'a.txt' })] })],
    ]
    for (let [label, mk] of legacy) {
        it(`should fall back to skipping empty types when the correspondence cannot be told: ${label}`, async function() {
            let r = await runDrop(mk())
            assert.strict.deepStrictEqual(r.got.map((m) => m.files.map((f) => f.name)), [['a.txt']])
            assert.strict.deepStrictEqual(r.got.map((m) => Array.isArray(m.entries)), [true])
            assert.strict.deepStrictEqual(r.seq, SEQ_OK)
        })
    }

    it(`should ignore items on IE (no entry API) and give an empty entries array`, async function() {
        setGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Trident/7.0; rv:11.0) like Gecko' })
        let calls = { entry: 0, handle: 0 }
        let r = await runDrop(dtTree([{ file: 'a.txt' }, { file: 'noext', type: '' }], { calls }))
        assert.strict.deepStrictEqual(r.got.map((m) => [m.files.map((f) => f.name), m.entries, m.filesTree]), [[['a.txt'], [], []]])
        assert.strict.deepStrictEqual(calls, { entry: 0, handle: 0 })
    })

    //spec: 拖曳文字、連結等非檔案內容不拋錯, files、filesTree、entries皆為空陣列, 照常派發getFiles
    for (let [label, dt] of [
        ['text and link items', () => mkDataTransfer({ entries: [{ str: 'text/plain' }, { str: 'text/uri-list' }] })],
        ['no dataTransfer', () => undefined],
    ]) {
        for (let mode of ['entries', 'handles']) {
            it(`should give empty arrays and still emit getFiles for ${label} (by ${mode})`, async function() {
                if (mode === 'handles') {
                    asFile()
                }
                let t = dt()
                if (t && mode === 'handles') {
                    t = mkDataTransfer({ entries: [{ str: 'text/plain' }, { str: 'text/uri-list' }], handle: true })
                }
                let r = await runDrop(t)
                assert.strict.deepStrictEqual(r.got.map((m) => [m.files, m.filesTree, m.entries]), [[[], [], []]])
                assert.strict.deepStrictEqual(r.seq, SEQ_OK)
            })
        }
    }

    //spec: 任一項讀取失敗即error(該錯誤本身), 不派發getFiles, 其後自行離場一次; 無unhandled rejection與console輸出
    let boom = new Error('read boom')
    let denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' })
    let failures = [
        ['the second readEntries batch fails', false, () => dtTree([{ dir: 'd', children: many(150), failBatch: 2, err: boom }])],
        ['the first readEntries call of a sub folder fails', false, () => dtTree([{ dir: 'd', children: [{ file: 'a' }, { dir: 's', children: many(3), failBatch: 1, err: boom }] }])],
        ['a file() call fails deep inside', false, () => dtTree([{ dir: 'd', children: [{ file: 'a' }, { dir: 's', children: [{ file: 'b', failRead: true, err: boom }] }, { file: 'c' }] }])],
        ['a folder cannot be read while a top level file of the same drop cannot be read either', false, () => dtTree([{ file: 'z', failRead: true, err: denied }, { dir: 'd', children: many(3), failBatch: 1, err: boom }])],
        ['a top level file() call fails and the files cannot be paired with the items', false, () => ({ files: [mkFile('z'), mkFile('y')], items: [mkItem({ file: 'z', failRead: true, err: boom })] })],
        ['webkitGetAsEntry throws', false, () => ({
            files: [],
            items: [
                {
                    kind: 'file',
                    webkitGetAsEntry: () => {
                        throw boom
                    },
                },
            ],
        })],
        ['a folder handle is rejected (two folder handles rejected)', true, () => dtTree([{ file: 'a' }, { dir: 'b', rejectHandle: boom }, { dir: 'c', rejectHandle: denied }], { handle: true })],
        ['getAsFileSystemHandle of a folder throws synchronously after the handle of a top level file was rejected', true, () => dtTree([{ file: 'a', rejectHandle: denied }, { dir: 'b', throwHandle: boom }], { handle: true })],
        ['getFile fails inside a folder', true, () => dtTree([{ dir: 'd', children: [{ file: 'a' }, { file: 'b', failRead: true, err: boom }] }], { handle: true })],
        ['iterating a directory handle fails', true, () => dtTree([{ dir: 'd', children: [{ file: 'a' }, { file: 'b' }], failValues: 2, err: boom }], { handle: true })],
        ['iterating a directory handle fails while the handle of a top level file of the same drop is rejected', true, () => dtTree([{ file: 'z', rejectHandle: denied }, { dir: 'd', children: many(2), failValues: 1, err: boom }], { handle: true })],
        ['the handle of a top level file is rejected and the files cannot be paired with the items', true, () => ({ files: [mkFile('z'), mkFile('y')], items: [mkItem({ file: 'z', rejectHandle: boom }, { handle: true })] })],
        ['the handle of a top level file is rejected and webkitGetAsEntry throws', true, () => dtTree([{ file: 'z', rejectHandle: boom, throwEntry: denied }], { handle: true })],
        ['the handle of a top level file is rejected and webkitGetAsEntry is not provided', true, () => dtTree([{ file: 'z', rejectHandle: boom, noEntry: true }], { handle: true })],
        ['the handle of a file without a file system entry is rejected', true, () => dtTree([{ virtual: 'v.png', rejectHandle: boom }], { handle: true })],
        ['the handle of a text item is rejected', true, () => dtTree([{ file: 'a' }, { str: 'text/plain', rejectHandle: boom }], { handle: true })],
        ['getFile of a top level file fails and webkitGetAsEntry is not provided', true, () => dtTree([{ file: 'z', failRead: true, err: boom, noEntry: true }], { handle: true })],
    ]
    for (let [label, isHandle, mk] of failures) {
        it(`should emit error with the very error, no getFiles, and leave by itself once when ${label}`, async function() {
            if (isHandle) {
                asFile()
            }
            let r = await runDrop(mk())
            assert.strict.deepStrictEqual(r.errs.length, 1)
            assert.strict.strictEqual(r.errs[0], boom)
            assert.strict.deepStrictEqual(r.got.length, 0)
            assert.strict.deepStrictEqual(r.seq, SEQ_READ_FAIL)
            //自行離場之dropOut與呼叫cb同路徑, 夾帶本次drop事件
            assert.strict.strictEqual(r.outs[0].ev, r.dropEv)
            assert.strict.deepStrictEqual(r.unhandled, [])
            assert.strict.deepStrictEqual(r.printed, [])
        })
    }

    //spec: 最外層檔案讀不到(file()失敗、控制代碼被拒或同步拋錯、getFile()失敗)時改用dataTransfer.files內對應之File, 不算失敗; 該元素之handle為null、entry為webkitGetAsEntry所得者
    //  對應依「第i個非字串項目」, 故於文字項目、資料夾之後者亦須取到自己之File; exp為改用者各為[於entries之索引, path, name, 其File為dataTransfer.files之第幾個]
    let P = TREE_PICK.length
    let rescued = [
        ['a top level file() call fails after a successful folder', false, () => dtTree([TREE, { file: 'z', failRead: true, err: boom }]), [[P, '/z', 'z', 1]]],
        ['two top level file() calls fail, with a text item and a folder before them', false, () => dtTree([{ str: 'text/plain' }, { file: 'y', failRead: true }, TREE, { str: 'text/uri-list' }, { file: 'z', failRead: true, type: '' }]), [[0, '/y', 'y', 0], [P + 1, '/z', 'z', 2]]],
        ['the handle of a top level file is rejected', true, () => dtTree([{ file: 'y', rejectHandle: denied }, TREE], { handle: true }), [[0, '/y', 'y', 0]]],
        ['the handles of two top level files are rejected, with a text item and a folder before them', true, () => dtTree([{ str: 'text/plain' }, { file: 'y', rejectHandle: denied }, TREE, { file: 'z', rejectHandle: boom, type: '' }], { handle: true }), [[0, '/y', 'y', 0], [P + 1, '/z', 'z', 2]]],
        ['getAsFileSystemHandle of a top level file throws synchronously', true, () => dtTree([TREE, { file: 'z', throwHandle: boom }], { handle: true }), [[P, '/z', 'z', 1]]],
        ['getFile of a top level file fails', true, () => dtTree([TREE, { file: 'z', failRead: true, err: boom }], { handle: true }), [[P, '/z', 'z', 1]]],
    ]
    for (let [label, isHandle, mk, exp] of rescued) {
        it(`should use the File already taken from dataTransfer.files, and emit getFiles without any error, when ${label}`, async function() {
            if (isHandle) {
                asFile()
            }
            let dt = mk()
            let r = await runDrop(dt)
            assert.strict.deepStrictEqual(r.errs, [])
            assert.strict.deepStrictEqual(r.seq, SEQ_OK)
            assert.strict.deepStrictEqual([r.unhandled, r.printed], [[], []])
            let m = r.got[0]
            assert.strict.deepStrictEqual(m.entries.length, P + exp.length)
            for (let [i, path, name, iFile] of exp) {
                let e = m.entries[i]
                assert.strict.deepStrictEqual(Object.keys(e).sort().join(), 'entry,file,handle,name,path,type')
                assert.strict.deepStrictEqual([e.type, e.path, e.name, e.handle, e.entry.isFile, e.entry.fullPath], ['file', path, name, null, true, path])
                assert.strict.deepStrictEqual(dt.files.indexOf(e.file), iFile)
            }
            //其餘項目照常讀取且依項目順序排列, entry與handle恰一者有值
            let is = exp.map((v) => v[0])
            let rest = m.entries.filter((e, i) => !is.includes(i))
            assert.strict.deepStrictEqual(pick(rest), TREE_PICK)
            assert.strict.deepStrictEqual(rest.map((e) => [e.entry !== null, e.handle !== null]), rest.map(() => [!isHandle, isHandle]))
            //files與filesTree皆含該檔
            assert.strict.deepStrictEqual(m.files.map((f) => f.name), exp.map((v) => v[2]))
            assert.strict.deepStrictEqual(m.filesTree, m.entries.filter((e) => e.type === 'file'))
        })
    }

    //spec: 控制代碼讀得到時, webkitGetAsEntry之有無與拋錯不影響輸出
    it(`should not be affected by a throwing or missing webkitGetAsEntry when the handles can be read`, async function() {
        asFile()
        let r = await runDrop(dtTree([{ ...TREE, throwEntry: boom }, { file: 'top.txt', noEntry: true }], { handle: true }))
        assert.strict.deepStrictEqual(r.got.map((m) => pick(m.entries)), [[...TREE_PICK, ['file', '/top.txt', 'top.txt', 'top.txt']]])
        assert.strict.deepStrictEqual(r.got[0].files.map((f) => f.name), ['top.txt'])
        assert.strict.deepStrictEqual(r.seq, SEQ_OK)
    })

    //spec: getFiles之監聽器拋錯轉為error後, 同樣離場; 監聽器於拋錯前已呼叫cb者dropOut仍只一次
    let thrown = new Error('listener boom')
    let listeners = [
        ['throwing before cb', () => () => {
            throw thrown
        }, ['t:drop', 't:in', 'ev:dropIn', 't:files', 'ev:getFiles', 't:error', 'ev:error', 't:out:cb', 't:leave', 'ev:dropOut']],
        ['throwing after calling cb', () => (m) => {
            m.cb()
            throw thrown
        }, ['t:drop', 't:in', 'ev:dropIn', 't:files', 'ev:getFiles', 't:out:cb', 't:error', 'ev:error', 't:leave', 'ev:dropOut']],
        ['throwing before a cb that it calls later', () => (m) => {
            setTimeout(m.cb, 150)
            throw thrown
        }, ['t:drop', 't:in', 'ev:dropIn', 't:files', 'ev:getFiles', 't:error', 'ev:error', 't:out:cb', 't:leave', 'ev:dropOut']],
    ]
    for (let [label, mk, seq] of listeners) {
        it(`should report the thrown value and emit dropOut exactly once when the getFiles listener is ${label}`, async function() {
            let listener = mk()
            //setTimeout之後續於假時鐘下由runDrop之advance觸發
            let r = await runDrop(dtTree([TREE]), { listener })
            assert.strict.deepStrictEqual(r.errs, [thrown])
            assert.strict.deepStrictEqual(r.seq, seq)
            assert.strict.strictEqual(r.outs[0].ev, r.dropEv)
            assert.strict.deepStrictEqual(r.unhandled, [])
        })
    }

    //spec: 成功時cb之呼叫行為同前(呼叫兩次即兩次判定)
    it(`should keep the behaviour of cb on success: each call schedules one judgement`, async function() {
        let r = await runDrop(dtTree([TREE]), {
            listener: (m) => {
                m.cb()
                m.cb()
            },
        })
        assert.strict.deepStrictEqual(r.seq.filter((x) => x === 'ev:dropOut').length, 2)
    })

    it(`should leave by itself only for the failed drop: a later successful drop still gets a working cb`, async function() {
        let clock = useFakeClock()
        try {
            let ele = env.document.createElement('div')
            let seq = []
            let ev = domDropFiles(ele)
            ev.on('dropOut', () => seq.push('dropOut'))
            ev.on('error', () => seq.push('error'))
            ev.on('getFiles', (m) => {
                seq.push('getFiles')
                m.cb()
            })
            ele.dispatchEvent(mkDragEvent('drop', dtTree([{ dir: 'd', children: [{ file: 'a', failRead: true }] }])))
            await flush()
            await clock.advance(100)
            ele.dispatchEvent(mkDragEvent('drop', dtTree([{ file: 'a' }])))
            await flush()
            await clock.advance(100)
            assert.strict.deepStrictEqual(seq, ['error', 'dropOut', 'getFiles', 'dropOut'])
        }
        finally {
            clock.restore()
        }
    })

    //spec: off之後讀取才失敗者, 其派發維持原行為(error與自行離場之dropOut), 不再通知onTrace
    it(`should still emit error and leave once when off() is called while the read that fails is in progress, without further trace notifications`, async function() {
        let r = await runDrop(dtTree([{ dir: 'd', children: [{ file: 'a', failRead: true, err: boom }] }]), { afterDispatch: (ev) => ev.off() })
        assert.strict.deepStrictEqual(r.errs, [boom])
        assert.strict.deepStrictEqual(r.seq, ['t:drop', 't:in', 'ev:dropIn', 't:off', 'ev:error', 'ev:dropOut'])
    })

})
