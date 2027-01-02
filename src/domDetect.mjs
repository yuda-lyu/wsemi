import get from 'lodash-es/get.js'
import throttle from 'lodash-es/throttle.js'
import isenum from './isenum.mjs'
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import isfun from './isfun.mjs'
import domIsRendered from './domIsRendered.mjs'
import optVal from './_optVal.mjs'
import getTrace from './getTrace.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'


//timeInterval, throttle: opt類參數, 有效整數且為正數計時毫秒(iseint, use: 'timer', min: 1; 交給setTimeout、setInterval), 非預期(含0、負數、小數、Infinity、超出計時器上限、'0x10'、包裝物件等)視為未給、改用預設20與0(throttle為0表示不節流), 不報錯、不夾至上限
let RULE_TIME_INTERVAL = { fn: 'domDetect', name: 'opt.timeInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }
let RULE_THROTTLE = { fn: 'domDetect', name: 'opt.throttle', kind: 'eint', chk: { use: 'timer', min: 1 } }

//tolerancePixel, toleranceBounce: opt類參數, 有效整數且不小於0(iseint, min: 0, 安全整數範圍), 非預期(含負數、小數、Infinity、超出安全整數範圍、'0x10'、包裝物件等)視為未給、改用預設1與3, 不報錯; 欲「幾乎不限」者由呼叫端給足夠大之有限整數
let RULE_TOLERANCE_PIXEL = { fn: 'domDetect', name: 'opt.tolerancePixel', kind: 'eint', chk: { min: 0 } }
let RULE_TOLERANCE_BOUNCE = { fn: 'domDetect', name: 'opt.toleranceBounce', kind: 'eint', chk: { min: 0 } }


//2020年曾以IntersectionObserver與ResizeObserver實作(詳細請查git紀錄), 因實作缺陷致WTextSelect下拉選單不穩而改為輪詢:
//1.元素尺寸為0(隱藏或移出DOM)時仍發出resize, 使用端讀到高度0而算錯版面
//2.clear未防空值, 元素尚未取得即clear時拋錯, 且已建立之觀察器與已排定之事件未解除
//3.觀察器只綁首次取得之元素, 元素被換成新節點後即失去偵測

//現已恢復並用以ResizeObserver偵測尺寸, 並以共用MutationObserver於[元素取不到、不在頁面中或尺寸為0]時重新取得元素, 逐一對應上述缺陷; 無ResizeObserver或MutationObserver時退回輪詢


//waiting, 等待重新取得元素之偵測器; mo, 共用之MutationObserver, 僅於有偵測器等待時啟用
let waiting = new Set()
let mo = null


//RUN_MAX, 同一軸容許誤差內同向連續判定為變化之上限: 使用端於事件內使尺寸同向再變1px之單向回授(例如以含框線之offsetHeight設定撐開自身之子元素高)至此中斷, 否則逐幀無限增長
//  持續之逐px變化於達上限後之下一次量測即因累積超過容許誤差而發出, 故只略過1次; 代價為同向逐px之變化恰於連續第RUN_MAX+1次結束時停在差1px之舊值
let RUN_MAX = 10


function waitAdd(fn) {
    waiting.add(fn)
    if (!mo) {
        mo = new window.MutationObserver(() => {
            for (let g of Array.from(waiting)) {
                g()
            }
        })
        mo.observe(document.documentElement, { childList: true, subtree: true })
    }
}


function waitRemove(fn) {
    waiting.delete(fn)
    if (waiting.size === 0 && mo) {
        mo.disconnect()
        mo = null
    }
}


//getTimeInterval, 正整數(可為數字字串), 超過計時器上限(含Infinity)者視為非預期, 無效時20
//  以下四個getter(getTimeInterval、getTolerancePixel、getToleranceBounce、getThrottle)判定時只收集於col, 業務鍵全部讀完後由呼叫端col.flush(opt)才至多讀一次opt.debug(V11, 排程第437項①)
function getTimeInterval(col, opt) {
    return col.take(get(opt, 'timeInterval', null), 20, RULE_TIME_INTERVAL)
}


//getTolerancePixel, 不小於0之整數(可為數字字串), 可給0表示任何變化皆發出, 無效(含Infinity)時1
function getTolerancePixel(col, opt) {
    return col.take(get(opt, 'tolerancePixel', null), 1, RULE_TOLERANCE_PIXEL)
}


//getToleranceBounce, 容許誤差內來回跳動之次數, 不小於0之整數(可為數字字串), 0表示容許誤差內之變化一律不發出(舊版行為), 無效(含Infinity)時3
function getToleranceBounce(col, opt) {
    return col.take(get(opt, 'toleranceBounce', null), 3, RULE_TOLERANCE_BOUNCE)
}


//getThrottle, 正整數(可為數字字串), 超過計時器上限(含Infinity)者視為非預期, 未給、0或無效表示不節流
function getThrottle(col, opt) {
    return col.take(get(opt, 'throttle', null), 0, RULE_THROTTLE)
}


function getFun(opt, key) {
    let f = get(opt, key, null)
    return isfun(f) ? f : null
}


//getEle, f()拋錯或回傳非元素時視為取不到, 不中斷偵測
function getEle(f) {
    let p = null
    try {
        p = f()
    }
    catch (err) {
        p = null
    }
    return (p && p.nodeType === 1) ? p : null
}


//toNum, 非有效數字(含拋錯、未給、Infinity、'0x10'、包裝物件)者為null
function toNum(v) {
    return isenum(v) ? Number(v) : null
}


function sizeZero() {
    return {
        offsetWidth: 0,
        offsetHeight: 0,
        clientWidth: 0,
        clientHeight: 0,
        windowWidth: 0,
        windowHeight: 0,
        width: 0,
        height: 0,
    }
}


//measure, width與height為比較用尺寸: 預設同offsetWidth與offsetHeight(border-box), 有給getSize時取其回傳(例如使用端依內容區繪製者)
function measure(p, getSize) {
    let r = {
        offsetWidth: p.offsetWidth,
        offsetHeight: p.offsetHeight,
        clientWidth: p.clientWidth,
        clientHeight: p.clientHeight,
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight,
        width: p.offsetWidth,
        height: p.offsetHeight,
    }
    if (getSize) {
        let s = null
        try {
            s = getSize(p)
            pmMarkHandled(s) //回傳拒絕中之Promise(async函數)視同拋錯而忽略, 不留未處理之拒絕
        }
        catch (err) {
            s = null
        }
        r.width = toNum(get(s, 'width', null)) || 0
        r.height = toNum(get(s, 'height', null)) || 0
    }
    return r
}


//isShown, 量測時元素可見(外框非0)且比較用尺寸非0
function isShown(s) {
    return s.offsetWidth > 0 && s.offsetHeight > 0 && s.width > 0 && s.height > 0
}


//createCore, 輪詢與ResizeObserver兩種模式共用之比較、發出、視窗事件與清除, 使兩者之規則只寫一處
//  比較基準預設為上次判定變化時之尺寸sb, 判定為變化時才更新; 若每次量測皆更新基準, 未判定之小變化(因回授而停止, 或toleranceBounce為0時容許誤差內之變化)累積再大也不發出
//  容許誤差內之變化照常判定為變化而發出: 同向之逐px變化(如動畫或拖曳之末段)若略過, 最後一次發出之尺寸會停在過期值(例如高度動畫逐幀+1px時末段恰差1px而不發出);
//  惟使用端於事件內改變尺寸所形成之回授須阻斷(見judgeAxis), 容許誤差即界定此類小變化之範圍
//  尺寸為0時差值必超過容許誤差而使基準歸0, 故由隱藏恢復顯示時必發出
//  有給getBase時比較基準改為使用端目前套用之尺寸(例如圖表目前寬高), 故掛載時尺寸已一致者不發出, 且與偵測器之回報次序無關
//  onReobserve為延後發出因元素已不被繪製而略過時, 請觀察層重新觀察目前元素並登記等待之函數(輪詢模式不需要, 下一次取樣即重新比較)
//  onRecheck為延後發出送達時元素尺寸已與所報者不同時, 請觀察層使該元素於下一幀必回報一次之函數(輪詢模式不需要, 同上)
//  col為呼叫端建立之收集器(optVal.defer()), 由呼叫端於createCore回傳後(opt之最後一次讀取之後)col.flush(opt)
function createCore(ev, opt, onReobserve, onRecheck, col) {

    //tolerancePixel, toleranceBounce
    let tolerancePixel = getTolerancePixel(col, opt)
    let toleranceBounce = getToleranceBounce(col, opt)

    //bounce, 各軸之判定狀態: dir為相鄰兩次量測之差之方向(1或-1, 0為未知), n為連續反向次數, m為容許誤差內同向連續判定為變化之次數
    //  方向以相鄰兩次量測判定而非相對比較基準: 已不判定而比較基準未更新時, 仍能判斷是否持續來回跳動
    let bounceInit = () => {
        return {
            width: { dir: 0, n: 0, m: 0 },
            height: { dir: 0, n: 0, m: 0 },
        }
    }
    let bounce = bounceInit()

    //sync, 於ResizeObserver回呼內同步發出事件(繪製前), 供須於同一幀更新版面之使用端(例如圖表重繪); 預設以setTimeout脫勾
    let sync = get(opt, 'sync', false) === true

    //getSize, getBase, throttleTime
    let getSize = getFun(opt, 'getSize')
    let getBase = getFun(opt, 'getBase')
    let throttleTime = getThrottle(col, opt)

    //emitHide, 元素由顯示變為未顯示時是否另發出hide事件
    let emitHide = get(opt, 'emitHide', false) === true

    //trace, 觀察回調(opt.onTrace), 未給時為null
    let trace = getTrace(opt)

    //optEmit, evEmit之設定: 監聽器拋錯之通報經opt.logDetail、opt.funLog之快照(R-DIAG-01規則14)
    let optEmit = { tag: 'domDetect', ...pickDiagOpt(opt) }

    //cleared, sd, sb, pLast, timers, seqCheck, seqPost
    let cleared = false
    let sd = sizeZero() //最新量測
    let sb = sizeZero() //上次判定變化時之尺寸
    let pLast = null //最新量測之元素, 供視窗事件確認其當下是否被繪製
    let timers = new Set()
    let seqCheck = 0 //判定變化之序號
    let seqPost = 0 //已處理(發出, 或因尺寸0、不被繪製、使用端已同步而不發出)之最新序號
    let sShown = null //最近一次可見之量測, 未曾可見或已通知未顯示者為null(只供emitHide)
    let timerHide = null //待發出hide之計時器
    let sSeen = null //延後發出送達時元素之尺寸, 與所報者不同時才記錄, 至再判定為變化時清除(見noteMoved)
    let nMoved = 0 //連續於送達時尺寸與所報者不同之次數

    //readBase, 比較基準: 有給getBase時取其回傳(該軸非數字表示該軸不比較, 例如固定寬度), 否則為sb
    //  pending為判定變化時: 有給getBase且尚有未處理之延後發出者, 使用端尺寸將被其更新, 故比較之軸改以其量測(sb)比較;
    //  否則之後量得與使用端當下相近之尺寸會被判為未變化, 待延後發出套用後使用端即停在過期尺寸; 發出前之再比較(pending為false)則以使用端當下之尺寸比較
    let readBase = (pending) => {
        if (!getBase) {
            return {
                width: sb.width,
                height: sb.height,
            }
        }
        let b = null
        try {
            b = getBase()
            pmMarkHandled(b) //回傳拒絕中之Promise(async函數)視同拋錯而忽略, 不留未處理之拒絕
        }
        catch (err) {
            b = null
        }
        let width = toNum(get(b, 'width', null))
        let height = toNum(get(b, 'height', null))
        if (pending && seqPost < seqCheck) {
            return {
                width: width === null ? null : sb.width,
                height: height === null ? null : sb.height,
            }
        }
        return {
            width,
            height,
        }
    }

    //diff, 各軸相對比較基準之差與是否超過容許誤差
    let diff = (snew, pending) => {
        let base = readBase(pending)
        let dw = base.width === null ? 0 : base.width - snew.width
        let dh = base.height === null ? 0 : base.height - snew.height
        return {
            dw,
            dh,
            bw: Math.abs(dw) > tolerancePixel,
            bh: Math.abs(dh) > tolerancePixel,
        }
    }

    //judgeAxis, 該軸是否判定為變化, dAxis為相對比較基準之差, exceed為是否超過容許誤差, step為相鄰兩次量測之差(判定方向用, 不相鄰時為0):
    //  超過容許誤差者必是, 並使計次歸0; 差為0者否;
    //  容許誤差內之非0差照常判定, 惟以下兩種使用端於事件內改變尺寸所形成之回授不判定, toleranceBounce為0時容許誤差內一律不判定(舊版行為):
    //  (1)來回回授: 該軸連續反向達toleranceBounce次後不判定, 直到同向變化或超過容許誤差
    //  (2)單向回授: 該軸同向連續判定達RUN_MAX次後不判定, 直到反向或超過容許誤差
    //  每週期含超過容許誤差之變化者(如+1、+1、-2之鋸齒)不在此列, 同超過容許誤差之回授屬使用端版面缺陷
    let judgeAxis = (key, dAxis, exceed, step) => {
        let s = bounce[key]
        let dir = step > 0 ? 1 : (step < 0 ? -1 : 0)
        if (dir !== 0) {
            let reverse = s.dir !== 0 && dir !== s.dir
            s.n = reverse ? s.n + 1 : 0
            if (reverse) {
                s.m = 0
            }
            s.dir = dir
        }
        if (exceed) {
            s.n = 0
            s.m = 0
            return true
        }
        if (dAxis === 0) {
            return false
        }
        if (s.n >= toleranceBounce || s.m >= RUN_MAX) {
            return false
        }
        if (dir !== 0) {
            s.m++
        }
        return true
    }

    //mode, 方向只於該軸判定為變化時給: 未判定之軸(差為0, 或容許誤差內而不判定)視同未變化, 若仍給方向, 另一軸觸發之事件會帶出該軸之殘餘方向
    let mode = (d, q) => {
        return {
            width: q.cw && d.dw !== 0 ? (d.dw > 0 ? 'smaller' : 'larger') : '',
            height: q.ch && d.dh !== 0 ? (d.dh > 0 ? 'smaller' : 'larger') : '',
        }
    }

    //skip, 延後發出前元素已不被繪製而不發出:
    //  若此為最近一次判定之變化(之後未再判定), 比較基準與最新量測歸0, 並請觀察層重新觀察目前元素; 否則元素於下一幀前恢復顯示且尺寸與隱藏前相同時ResizeObserver不再回報(上次回報之尺寸未變), 此次變化即永不發出
    //  之後已再判定變化者由該次發出處理, 不得歸0, 否則覆蓋較新之比較基準
    //  最新量測歸0後之下一次量測與其不相鄰, 判定狀態隨之歸0(見check)
    let skip = (snew) => {
        if (sb !== snew) {
            return
        }
        sb = sizeZero()
        sd = sizeZero()
        if (onReobserve) {
            onReobserve()
        }
        noteHide(false) //不等重新觀察之回報: 舊版Safari對0尺寸之新觀察不回報
    }

    //noteMoved, 延後發出送達時元素尺寸已與所報者不同(自量測至發出之間又改變)者, 使其後之量測另與送達時之尺寸比較:
    //  監聽器讀到的是當下之尺寸, 若於下一次量測前改回所報者, 相對比較基準(sb)為未變, ResizeObserver亦不回報(上次回報之尺寸未變), 使用端即停在其所讀到之尺寸
    //  故記錄送達時之尺寸, 並請觀察層使下一幀必回報一次; 有給getBase者比較基準即使用端之尺寸, 只須使其再比較
    //  比較基準不改為送達時之尺寸: 停在該尺寸者, 所報之尺寸仍為過期, 須照常再發出一次
    //  之後已再判定變化者(sb非此次量測)由該次發出處理
    //  連續RUN_MAX次皆如此而其間量得之尺寸未再改變者不再處理, 使監聽器互相改變尺寸者不因此無止盡
    let noteMoved = (snew, p, seq) => {
        if (sb !== snew) {
            return
        }
        let s = measure(p, getSize)
        if (s.width === snew.width && s.height === snew.height) {
            nMoved = 0
            return
        }
        if (trace) {
            trace('moved', { seq, width: s.width, height: s.height })
        }

        //cleared, 觀察回調或getSize內可能呼叫clear, 其後不得再重新觀察
        if (cleared) {
            return
        }
        nMoved++
        if (nMoved > RUN_MAX) {
            return
        }
        if (!getBase) {
            sSeen = s
        }
        if (onRecheck) {
            onRecheck(p)
        }
    }

    //judgeBack, 未判定為變化而有送達時之尺寸者, 改與其比較; 容許誤差內之差依該軸目前之判定狀態(見judgeAxis), 不更動之
    let judgeBack = (seen, snew) => {
        let j = (key) => {
            let s = bounce[key]
            let dAxis = Math.abs(seen[key] - snew[key])
            return dAxis > tolerancePixel || (dAxis > 0 && s.n < toleranceBounce && s.m < RUN_MAX)
        }
        return {
            d: { dw: seen.width - snew.width, dh: seen.height - snew.height },
            q: { cw: j('width'), ch: j('height') },
        }
    }

    //noteShown, noteHide, 於每次量測後記錄可見與否, 由可見變為未顯示(尺寸任一維為0、移出頁面或取不到元素)時發出一次hide; 只於emitHide為true時作用, 不影響其他事件
    //  延後發出者於發出前又量得可見即取消. 比較基準一併歸0, 使取不到元素者再出現時亦發出(未給emitHide者基準不動, 同尺寸即不發出)
    //  不節流: 為狀態之改變而非連續之尺寸變化
    let cancelHide = () => {
        if (timerHide !== null) {
            clearTimeout(timerHide)
            timers.delete(timerHide)
            timerHide = null
        }
    }
    let noteShown = (snew) => {
        if (emitHide && isShown(snew)) {
            sShown = snew
            cancelHide()
        }
    }
    let noteHide = (now) => {
        if (cleared || sShown === null || isShown(sd)) {
            return
        }
        let msg = {
            sold: sShown,
            snew: sd,
            ele: pLast,
        }
        sShown = null
        if (isShown(sb)) {
            sb = sizeZero()
        }
        if (now) {
            if (trace) {
                trace('hide', { deferred: false })
            }
            ev.emit('hide', msg)
            return
        }
        timerHide = setTimeout(() => {
            timers.delete(timerHide)
            timerHide = null
            if (trace) {
                trace('hide', { deferred: true })
            }
            evEmit(ev, 'hide', [msg], optEmit)
        }, 1)
        timers.add(timerHide)
    }

    //post, 發出事件
    //  deferred為延後發出(setTimeout、節流之後續呼叫或refresh): 自量測至發出之間元素可能已隱藏或移出頁面, 若照發則使用端讀到尺寸0而算錯版面(即上方2020年缺陷1), 故發出前確認元素當下仍被繪製;
    //  有給getBase者亦再比較一次, 期間使用端已自行同步尺寸時不發出, 方向亦依當下比較重給
    let post = (sold, snew, sm, p, seq, deferred) => {

        //cleared, clear後不再發出已排定之事件
        if (cleared) {
            return
        }

        //seq, 已處理較新之量測者不發出較舊者: sync時refresh或節流之後續發出為延後發出, 可能晚於其後已同步發出之事件, 照發則使用端最後收到過期尺寸
        if (seq < seqPost) {
            if (trace) {
                trace('skip', { seq, reason: 'stale' })
            }
            return
        }
        seqPost = seq

        //尺寸為0(隱藏或移出DOM)不發出
        if (!isShown(snew)) {
            if (trace) {
                trace('skip', { seq, reason: 'zero' })
            }
            return
        }

        //emitHide, hide已發出者不補發先前可見時之量測(如節流之後續發出), 否則使用端最後收到的是顯示時之尺寸; hide仍待發出者照發(先resize後hide)
        if (emitHide && sShown === null && timerHide === null) {
            if (trace) {
                trace('skip', { seq, reason: 'hidden' })
            }
            return
        }

        //deferred
        if (deferred) {
            if (!domIsRendered(p)) {
                skip(snew)
                if (trace) {
                    trace('skip', { seq, reason: 'hidden' })
                }
                return
            }
            if (getBase) {
                //再比較: 保留超過容許誤差之軸, 以及判定時已判定為變化(有方向)且與使用端當下尺寸仍不同之軸; toleranceBounce為0時容許誤差內一律不發出(同舊版), 只保留前者
                let d = diff(snew, false)
                let within = toleranceBounce > 0
                let q = {
                    cw: d.bw || (within && sm.width !== '' && d.dw !== 0),
                    ch: d.bh || (within && sm.height !== '' && d.dh !== 0),
                }
                if (!q.cw && !q.ch) {
                    if (trace) {
                        trace('skip', { seq, reason: 'base' })
                    }
                    return
                }
                sm = mode(d, q)
            }
            if (!sync) {
                noteMoved(snew, p, seq)

                //cleared, 同noteMoved內所述, 該次亦不發出
                if (cleared) {
                    return
                }
            }
        }

        //trace, 於派發前通知: 監聽器拋錯時(非sync之派發會中斷)仍已通知
        if (trace) {
            trace('emit', { seq, width: snew.width, height: snew.height, deferred })
        }

        //emit, 延後發出(deferred: setTimeout、節流之後續呼叫、refresh)於計時器內派發, 無呼叫端之堆疊, 監聽器拋錯須經evEmit攔截(同堆疊內try; 有error監聽者則emit('error', { fun: 'listener', name, msg, args }), 否則經getDiag輸出), 使resize之監聽器拋錯不成uncaught、不使其後之resizeWithWindow不發(R-EVEM-RAW-01規則2);
        //  同步發出(於ResizeObserver回呼內, sync選項)維持直接派發: 監聽器拋錯外拋至瀏覽器之回呼(等待狀態於其前已更新, 見測試)
        let emit = (name, payload) => {
            if (deferred) {
                evEmit(ev, name, [payload], optEmit)
            }
            else {
                ev.emit(name, payload)
            }
        }

        emit('resize', {
            sold,
            snew,
            smode: sm,
            ele: p,
        })

        //cleared, resize之監聽器內可能呼叫clear
        if (cleared) {
            return
        }

        emit('resizeWithWindow', {
            sold,
            snew,
            smode: sm,
            ele: p,
            from: 'dom',
        })

    }

    //fire, 於ResizeObserver回呼內同步發出(inSync)或延後發出
    //  延後發出各自一個task: 前一個監聽器於microtask之DOM異動(如Vue之非同步更新)於下一個發出前已套用, 且監聽器不集中於同一個task
    //  發出前之確認只需樣式(domIsRendered, 只計算樣式不讀外框); sync為false者確認後另量測一次(noteMoved), 版面於量得後已被更動者因此至多多一次強制重排, 未更動者無
    let inSync = false
    let fire = (sold, snew, sm, p, seq) => {
        if (inSync) {
            post(sold, snew, sm, p, seq, false)
            return
        }
        let t = setTimeout(() => { //emit觸發事件為同步, 用setTimeout脫勾
            timers.delete(t)
            post(sold, snew, sm, p, seq, true)
        }, 1)
        timers.add(t)
    }

    //fireThrottled, 節流: 首次立即(同步或延後), 其後throttleTime內至多一次並以最後一次之量測延後發出
    let fireThrottled = null
    if (throttleTime > 0) {
        fireThrottled = throttle(fire, throttleTime)
    }

    //deliver, now為於ResizeObserver回呼內同步發出
    let deliver = (sold, snew, sm, p, seq, now) => {
        inSync = now
        try {
            if (fireThrottled) {
                fireThrottled(sold, snew, sm, p, seq)
            }
            else {
                fire(sold, snew, sm, p, seq)
            }
        }
        finally {
            inSync = false
        }
    }

    //check, 量測並與比較基準比較, 其後判定是否由可見變為未顯示
    let check = (p, allowSync, source) => {
        if (cleared) {
            return
        }
        compare(p, allowSync, source)
        noteHide(allowSync && sync)
    }

    //compare, 量測並與比較基準比較, source為量測之來源(觀察回調之check事件用)
    let compare = (p, allowSync, source) => {

        //取不到元素: 最新量測歸0, 視窗事件不發出(同移出頁面); 比較基準不動, 同尺寸之元素再出現時與既有行為相同不發出dom事件
        if (!p) {
            sd = sizeZero()
            pLast = null
            if (trace) {
                trace('check', { source, found: false, width: 0, height: 0, changed: false, seq: null })
            }
            return
        }

        //new size
        let snew = measure(p, getSize)

        //adjacent, 與上次量測是否相鄰: 同一元素且前後皆可見(尺寸非0), 否則判定狀態歸0且不比較方向
        //  元素換新節點、曾取不到(pLast為null)、隱藏(量得0)或延後發出被略過(最新量測已歸0)皆使回授中斷, 其前之方向與計次不延續
        let adjacent = p === pLast && isShown(sd) && isShown(snew)
        if (!adjacent) {
            bounce = bounceInit()
        }
        let stepWidth = adjacent ? snew.width - sd.width : 0
        let stepHeight = adjacent ? snew.height - sd.height : 0

        //save
        sd = snew
        pLast = p
        noteShown(snew)

        //diff, judge, 兩軸皆須判定(各自更新判定狀態), 不得短路
        let d = diff(snew, true)
        let q = {
            cw: judgeAxis('width', d.dw, d.bw, stepWidth),
            ch: judgeAxis('height', d.dh, d.bh, stepHeight),
        }
        let seen = sSeen
        let back = !q.cw && !q.ch && seen !== null && isShown(snew)
        if (back) {
            ({ d, q } = judgeBack(seen, snew))
        }
        if (!q.cw && !q.ch) {
            if (trace) {
                trace('check', { source, found: true, width: snew.width, height: snew.height, changed: false, seq: null })
            }
            return
        }

        //nMoved, 量得之尺寸確有改變者重新計次
        if (snew.width !== sb.width || snew.height !== sb.height) {
            nMoved = 0
        }

        //sold, sb, 改回所報之尺寸者以送達時之尺寸為sold
        let sold = back ? seen : sb
        sb = snew
        sSeen = null

        //deliver, 判定為變化之check事件於交付前通知, 使其先於同步發出之emit事件
        seqCheck++
        if (trace) {
            trace('check', { source, found: true, width: snew.width, height: snew.height, changed: true, seq: seqCheck })
        }
        deliver(sold, snew, mode(d, q), p, seqCheck, allowSync && sync)

    }

    //fWindowResize, 視窗尺寸取當下值, 否則元素尺寸未變時會一直帶著上次量測時之視窗尺寸
    //  sold為比較基準, 與dom事件同義; 任何超過容許誤差之變化皆已立即更新比較基準, 故最新量測與比較基準之差必在容許誤差內, 方向恆為空
    //  元素隱藏、移出頁面、取不到或尚未量得尺寸(最新量測為0)時不發出, 與dom事件之規則一致, 否則使用端於視窗改變時讀到尺寸0而算錯版面
    //  視窗事件於同一幀之ResizeObserver回報前派發, 視窗改變本身使元素隱藏時(如媒體查詢)最新量測仍為隱藏前之尺寸, 故另確認元素當下仍被繪製(只需樣式, 不強制重排)
    let fWindowResize = (e) => {
        if (cleared) {
            return
        }
        sd = {
            ...sd,
            windowWidth: window.innerWidth,
            windowHeight: window.innerHeight,
        }
        if (!isShown(sd) || !domIsRendered(pLast)) {
            return
        }
        ev.emit('resizeWithWindow', {
            sold: sb,
            snew: sd,
            smode: {
                width: '',
                height: '',
            },
            from: 'window',
        })
    }
    window.addEventListener('resize', fWindowResize)

    //clear
    let clear = () => {
        cleared = true
        for (let t of timers) {
            clearTimeout(t)
        }
        timers.clear()
        if (fireThrottled) {
            fireThrottled.cancel()
        }
        window.removeEventListener('resize', fWindowResize)
        pLast = null
    }

    return {
        check,
        clear,
        isCleared: () => cleared,
        isVisible: () => sd.offsetWidth > 0 && sd.offsetHeight > 0,
    }
}


function domDetectByPolling(f, opt = {}) {

    //check
    if (!isfun(f)) {
        console.log('invalid f: must be a function')
        return null
    }

    //ev, core
    let ev = evem()
    let col = optVal.defer()
    let core = createCore(ev, opt, undefined, undefined, col)

    //timeInterval, 其後opt無其他讀取, 於此flush
    let timeInterval = getTimeInterval(col, opt)
    col.flush(opt)

    //setInterval, 取不到元素時亦交check處理(最新量測歸0)
    let timer = setInterval(() => {
        core.check(getEle(f), false, 'poll')
    }, timeInterval)

    //refresh, 立即重新取得元素並比較(延後發出); clear後不再呼叫f, 同ResizeObserver模式
    ev.refresh = () => {
        if (core.isCleared()) {
            return
        }
        core.check(getEle(f), false, 'refresh')
    }

    //clear
    ev.clear = () => {
        clearInterval(timer)
        core.clear()
    }

    return ev
}


function domDetectByObserver(f, opt = {}) {

    //check
    if (!isfun(f)) {
        console.log('invalid f: must be a function')
        return null
    }

    //watchIdentity, 元素可見時亦持續於DOM變動時重新取得元素, 供f()可能於舊元素仍可見時改回傳他元素之使用端
    let watchIdentity = get(opt, 'watchIdentity', false) === true

    //timeInterval, 行內元素改以定期量測時使用
    let col = optVal.defer()
    let timeInterval = getTimeInterval(col, opt)

    //trace, 觀察回調(opt.onTrace), 未給時為null; 本層通知行內元素之定期量測開始與停止, 量測與發出由core通知
    let trace = getTrace(opt)

    //ev, core
    //  延後發出略過時重新觀察目前元素, 並依[尺寸為0時等待DOM變動]登記等待(最新量測已歸0), 不依賴重新觀察之首次回報(舊版Safari對0尺寸之新觀察不回報)
    let ev = evem()
    //  送達時尺寸已與所報者不同者只重新觀察content-box, 使下一幀必回報一次; border-box之觀察不動, 尺寸變為0時仍由其回報(理由同上)
    let core = createCore(ev, opt, () => {
        reobserve()
        updateWaiting()
    }, (p) => {
        if (p === ele) {
            roContent.unobserve(ele)
            roContent.observe(ele)
        }
    }, col)

    //createCore已讀完opt之其餘鍵, 於此flush
    col.flush(opt)

    //ele, timerInline, inlineConn, eleInline, roBorder, roContent
    let ele = null
    let timerInline = null
    let inlineConn = false //上次判定是否為行內時元素是否在頁面中
    let eleInline = false //目前元素是否曾判定為行內, 換成新節點時歸零
    let roBorder = null
    let roContent = null

    //observe, 同時觀察border-box與content-box: 比較用之offsetWidth即border-box, 只觀察content-box會漏掉只改padding或border之變化; content-box則使捲軸出現或消失時clientWidth保持最新, 且getSize依內容區量測時只改padding之變化亦會回報
    let observe = () => {
        roBorder.observe(ele, { box: 'border-box' })
        roContent.observe(ele)
    }

    //reobserve, 重新觀察目前元素: 新建之觀察於下一幀回報一次, 供延後發出被略過後重新比較
    //  須先unobserve: 瀏覽器對已以同一盒觀察之元素再observe直接返回, 不重建觀察(Chromium實測)
    let reobserve = () => {
        if (core.isCleared() || !ele) {
            return
        }
        roBorder.unobserve(ele)
        roContent.unobserve(ele)
        observe()
    }

    //syncInline, 非替換之行內元素ResizeObserver不回報(規範明定), 取得之元素為display:inline時改以定期量測, 不為inline時停止
    //  元素自身隱藏(display:none, 如v-show)時看不出顯示後之型別: 曾判定為行內者持續定期量測, 否則顯示時ResizeObserver會回報; 不在頁面中時display為空字串, 停止量測, 待插入頁面時(onDomChange)重判
    let syncInline = () => {
        let display = ''
        if (ele) {
            try {
                display = window.getComputedStyle(ele).display
            }
            catch (err) {
                display = ''
            }
        }
        inlineConn = !!(ele && ele.isConnected)
        if (display === 'inline') {
            eleInline = true
        }
        else if (display !== 'none' && display !== '') {
            eleInline = false
        }
        let inline = display === 'inline' || (display === 'none' && eleInline)
        if (inline && timerInline === null) {
            timerInline = setInterval(onResizeInline, timeInterval)
            if (trace) {
                trace('inline', { on: true })
            }
        }
        else if (!inline && timerInline !== null) {
            clearInterval(timerInline)
            timerInline = null
            if (trace) {
                trace('inline', { on: false })
            }
        }
    }

    //retarget, 重新取得元素: 換成新節點時改觀察新節點, 新節點之首次回報由check比較
    let retarget = () => {
        if (core.isCleared()) {
            return
        }
        let p = getEle(f)
        if (p === ele) {
            return
        }
        if (ele) {
            roBorder.unobserve(ele)
            roContent.unobserve(ele)
        }
        ele = p
        eleInline = false
        if (ele) {
            observe()
        }
        syncInline()
    }

    //updateWaiting, 元素取不到、不在頁面中或尺寸為0時登記等待DOM變動:
    //  元素消失(移除或換新節點)時ResizeObserver無從得知新節點, 且已隱藏(尺寸0)之元素再被移除時尺寸0→0不會回報, 故尺寸為0時亦須等待
    let updateWaiting = () => {
        if (core.isCleared()) {
            return
        }
        let visible = ele && ele.isConnected && core.isVisible()
        if (visible && !watchIdentity) {
            waitRemove(onDomChange)
        }
        else {
            waitAdd(onDomChange)
        }
    }

    //onDomChange, 僅重新取得元素不量測, 避免強制重排版; 換新節點後由ResizeObserver之首次回報觸發check
    //  元素插入或移出頁面時重判是否為行內: 不在頁面中之元素取不到display而判為非行內(如Vue指令之bind時元素尚未插入, 或行內元素移出後定期量測已停止), 行內元素ResizeObserver又不回報, 不於插入後重判則永不量測
    //  僅於在頁面與否改變時重判, 等待中之其他DOM變動不重複讀取樣式
    let onDomChange = () => {
        retarget()
        if (ele && ele.isConnected !== inlineConn) {
            syncInline()
        }
        updateWaiting()
    }

    //onResize, source為量測之來源: 'observer'為ResizeObserver回報, 'inline'為行內元素之定期量測
    let onResize = (source) => {
        retarget()
        try {
            core.check(ele, true, source)
        }
        finally {
            //sync模式下監聽器拋錯時仍須更新行內與等待狀態
            syncInline()
            updateWaiting()
        }
    }
    let onResizeObserver = () => {
        onResize('observer')
    }
    let onResizeInline = () => {
        onResize('inline')
    }

    //roBorder, roContent
    roBorder = new window.ResizeObserver(onResizeObserver)
    roContent = new window.ResizeObserver(onResizeObserver)

    //initialize
    retarget()
    updateWaiting()

    //refresh, 立即重新取得元素並比較(延後發出), 供比較基準因尺寸以外之原因改變時使用(例如getBase之固定寬度被取消)
    ev.refresh = () => {
        retarget()
        core.check(ele, false, 'refresh')
        syncInline()
        updateWaiting()
    }

    //clear, 可於任何時點呼叫(含元素尚未取得), 並取消已排定之事件
    ev.clear = () => {
        if (core.isCleared()) {
            return
        }
        core.clear()
        waitRemove(onDomChange)
        roBorder.disconnect()
        roContent.disconnect()
        if (timerInline !== null) {
            clearInterval(timerInline)
            timerInline = null
        }
        ele = null
    }

    return ev
}


/**
 * 前端針對DOM元素監聽resize、resizeWithWindow事件，其中resizeWithWindow為dom resize與window resize皆會觸發的事件
 *
 * 瀏覽器支援ResizeObserver與MutationObserver時以其偵測(即時且閒置時不耗資源)，否則退回定期輪詢，兩者之比較規則與事件相同：以比較用尺寸(預設offsetWidth、offsetHeight)與比較基準之差超過容許誤差即發出，比較基準預設為上次發出事件時之尺寸，故緩慢之連續小變化累積超過容許誤差亦會發出；容許誤差內之變化亦照常發出(同向逐px之變化如動畫或拖曳之末段不被略過)，惟為阻斷使用端於事件內改變尺寸所形成之回授，某軸之量測來回跳動(相鄰兩次量測之變化方向連續反向)達toleranceBounce次後，該軸容許誤差內之變化不再發出，直到該軸出現同向變化或超過容許誤差，且某軸容許誤差內之同向變化連續發出10次後，不再發出容許誤差內之同向變化，直到該軸反向或超過容許誤差(持續之逐px變化於下一次即累積超過容許誤差而照發，單向回授則至此中斷)；尺寸為0(隱藏或移出DOM)不發出，由隱藏恢復顯示時會發出，首次取得非0尺寸時會發出；延後發出(非同步、節流或refresh)時，發出前元素已不被繪製(移出頁面，或自身或祖先為display:none)者不發出，待其再顯示時重新比較(同由隱藏恢復顯示，sold為0、smode兩軸為'larger')，此確認只計算樣式而不讀外框，故元素仍被繪製而尺寸於空檔內縮為0者照發；sync為true時refresh與節流之後續發出仍為延後發出，其量測早於已處理之事件者不發出
 *
 * 延後發出之待送期間尺寸又改變：事件於量得尺寸後約1毫秒(節流之後續發出亦同)才送達，監聽器於送達時讀到之當下尺寸可與事件所報者(snew)不同，其後停在該尺寸或改為其他尺寸者，依上述規則再發出；改回所報之尺寸者亦再發出一次，其sold為送達時之尺寸，使依當下尺寸排版之使用端不停在中間之尺寸。有給getBase者依使用端尺寸判定，已套用事件所報之尺寸者不再發出；與送達時尺寸之差在容許誤差內者依toleranceBounce，給0者不發出；每次送達時皆與所報者不同而其後皆改回、其間未量得其他尺寸者，最多連續再發出10次；監聽器於事件內改變所監聽元素之尺寸者不屬此情形。為此延後發出前另量測一次當下尺寸，同頁有多個偵測器而其監聽器改變版面者，每個事件至多因此多一次強制重排(監聽器本來即讀取尺寸者不增加)；opt.sync為true者不適用，不另量測
 *
 * 元素尺寸為0(未顯示)時：寬或高任一為0即視為未顯示(含自身或祖先為display:none，或只有高度為0之空元素)，visibility:hidden者仍有尺寸而視為顯示；一開始即未顯示者不發出任何事件，至顯示後才發出第一次；由顯示變為未顯示時不發出resize與resizeWithWindow，須得知者給opt.emitHide為true而監聽hide事件；未顯示期間尺寸或視窗改變皆不發出；再顯示時即使尺寸與隱藏前相同仍發出一次，其sold為未顯示時之量測(display:none者寬高皆為0，只有一軸為0者另一軸為當時之值)，而非隱藏前之尺寸；有給getBase者依使用端尺寸比較，再顯示時尺寸相同即不發出
 *
 * 元素可取不到、中途消失或重建為新節點：取不到、不在頁面中或尺寸為0時，於DOM變動時重新以f取得元素並改觀察之。行內元素(display:inline)ResizeObserver不回報，該偵測器改以定期量測，元素自身隱藏(display:none，如v-show)期間亦持續，顯示後即可量得；是否為行內於取得元素、ResizeObserver回報、定期量測及元素插入或移出頁面時判定
 *
 * 事件內容：sold為上次判定變化時之量測(待送期間改變又改回而再發出者為前次送達時之量測)，snew為本次量測(另含width、height為比較用尺寸)，smode為寬與高相對比較基準之變化方向('larger'、'smaller'或'')，僅該軸判定為變化時(超過容許誤差，或容許誤差內且未因回授而停止)給方向，否則為''，有給getBase者延後發出時依發出當下與使用端尺寸之比較重給，ele為元素；from為'window'之事件無ele，其snew為最新量測，其中視窗尺寸取事件當下之值，其smode寬與高恆為''(視窗事件不代表元素尺寸變化，且最新量測與比較基準之差必在容許誤差內)；視窗事件於最新量測之任一維為0(隱藏、移出頁面、取不到元素、尚未量得尺寸，或寬高其一為0之元素)，或元素當下不被繪製(例如媒體查詢隨視窗改變而隱藏)時不發出，與dom事件之規則一致
 *
 * hide事件(opt.emitHide為true者)：元素由顯示變為未顯示(寬或高變為0，含自身或祖先為display:none、移出頁面、f取不到元素、換成未顯示之新節點)時發出一次，內容為{ sold, snew, ele }，sold為最近一次顯示時之量測，snew為變為未顯示時之量測(display:none、移出頁面者皆為0，只有一軸為0者另一軸為當時之值)，ele為元素(取不到者為null)；一開始即未顯示者未曾顯示故不發出，未顯示期間尺寸或視窗改變亦不發出，因此[由有尺寸變為0]會收到hide，[一直為0而視窗已縮放]則不會；其後再顯示時必發出resize(sold為0)，f取不到元素後再取得同尺寸之元素者亦同，惟有給getBase者仍依使用端尺寸比較，須於hide事件內使getBase改回傳0，再顯示時才會發出；預設延後發出，發出前又量得顯示者取消，opt.sync為true且由ResizeObserver回報者於其回呼內同步發出；不受opt.throttle節流，節流中待發出之resize於hide發出後不再補發
 *
 * 已知限制：ResizeObserver模式下，僅屬性變化(如class)使f改指他元素、或Shadow DOM內之節點被替換時不會跟隨，行內元素自取得起即自身為display:none(未曾以行內顯示過)、之後僅以style或class改為顯示者不會開始量測，此類使用端請用mode:'polling'；sync為true時監聽器不得使所監聽元素之尺寸於同一幀內再變，否則瀏覽器回報ResizeObserver loop錯誤；Safari 15.4以前不支援觀察border-box，只改padding或border之變化於該處不會發出；回授之阻斷僅限容許誤差內之來回跳動與單向兩種，每週期含超過容許誤差之變化者(例如+1、+1、-2之鋸齒)與超過容許誤差之回授不阻斷，此類屬使用端版面缺陷(例如以含框線之offsetHeight設定撐開自身之子元素高)；因回授而停止時，以及同向逐px之變化恰於連續第11次結束時，最後一次發出之尺寸可與實際差在容許誤差內
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/domDetect.test.mjs Github}
 * @memberOf wsemi
 * @param {Function} f 輸入取得dom函數，可回傳null表示目前取不到
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.mode=''] 輸入偵測模式字串，給'polling'則強制使用定期輪詢，預設''
 * @param {Integer} [opt.timeInterval=20] 輸入定期偵測時間整數，單位毫秒，用於輪詢模式與行內元素，須為1至2147483647(計時器上限)之有效整數(可為數字字串)，非預期之輸入(0、負數、小數、Infinity、超過2147483647、'0x10'、包裝物件等)視為未給而改用預設，不報錯、不夾至上限，預設20
 * @param {Integer} [opt.tolerancePixel=1] 輸入容許誤差整數，單位px，差值不超過此值之變化為容許誤差內之變化(是否發出見toleranceBounce)，可給0表示任何變化皆發出(無回授之阻斷)，須為不小於0之有效整數(可為數字字串)，非預期之輸入(負數、小數、Infinity、超出安全整數範圍、'0x10'、包裝物件等)視為未給而改用預設，不報錯(給Infinity不代表任何變化皆不發出)；欲幾乎不發出任何變化者請給足夠大之有限整數並將toleranceBounce給0，預設1
 * @param {Integer} [opt.toleranceBounce=3] 輸入容許誤差內來回跳動之次數整數，容許誤差內之變化照常發出，惟某軸相鄰兩次量測(同一元素之前後兩次可見量測，元素換新、取不到或隱藏後重新計數)之變化方向連續反向達此次數後(視為使用端於事件內改變尺寸所形成之回授)，該軸容許誤差內之變化不再發出，直到該軸出現同向變化或超過容許誤差；另某軸容許誤差內之同向變化連續發出10次後，不再發出容許誤差內之同向變化，直到該軸反向或超過容許誤差(阻斷單向回授)；給0表示容許誤差內之變化一律不發出(舊版行為)，須為不小於0之有效整數(可為數字字串)，非預期之輸入(負數、小數、Infinity、超出安全整數範圍、'0x10'、包裝物件等)視為未給而改用預設，不報錯(給Infinity不代表不阻斷回授，單向回授之連續發出上限10次不可關閉)，預設3
 * @param {Boolean} [opt.sync=false] 輸入是否於ResizeObserver回呼內同步發出事件布林值，true時使用端可於瀏覽器繪製前更新版面(例如圖表重繪)，僅ResizeObserver模式有效，輪詢模式仍為延後發出，惟給true者於兩種模式皆不處理延後發出之待送期間改變又改回者(見上)，預設false
 * @param {Boolean} [opt.watchIdentity=false] 輸入元素可見時是否仍於DOM變動時重新取得元素布林值，f可能於舊元素仍可見時改回傳另一元素者給true，僅ResizeObserver模式有效，預設false
 * @param {Function} [opt.getSize=null] 輸入比較用尺寸函數，傳入元素，回傳{width,height}，供依內容區或特定量測方式繪製之使用端(例如圖表依clientWidth扣除padding)，給予時只改padding、元素內出現或消失捲軸等外框不變之變化亦會發出，每次量測呼叫一次，opt.sync非true者延後發出前另呼叫一次，回傳非數字或拋錯(含回傳拒絕中之Promise)之軸視為0(不發出)，預設null表示使用offsetWidth、offsetHeight
 * @param {Function} [opt.getBase=null] 輸入比較基準函數，回傳使用端目前套用之尺寸{width,height}，該軸非數字(含拋錯、回傳拒絕中之Promise)表示該軸不比較(例如固定寬度)，給予時以其取代上次發出事件時之尺寸，故掛載時尺寸已一致者不發出(其後事件之sold於首次判定變化前為0)，由隱藏恢復顯示時若與使用端尺寸相同亦不發出；使用端須於事件內套用新尺寸(getBase之回傳隨之更新)，否則之後每次回報皆判定為變化而發出，預設null
 * @param {Integer} [opt.throttle=0] 輸入節流時間整數，單位毫秒，首次立即發出，其後每throttle毫秒至多發出一次並以最後一次之量測發出(其sold為最後一次判定變化前之量測，可能未曾發出)，clear時取消待發出者，僅作用於元素尺寸之事件(resize與from為'dom'之resizeWithWindow)，視窗事件不節流，須為1至2147483647(計時器上限)之有效整數(可為數字字串)，非預期之輸入(0、負數、小數、Infinity、超過2147483647、'0x10'、包裝物件等)視為未給而改用預設0，不報錯、不夾至上限，預設0表示不節流
 * @param {Boolean} [opt.emitHide=false] 輸入元素由顯示變為未顯示時是否另發出hide事件布林值(見上)，須恰為true才生效，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeInterval、opt.tolerancePixel、opt.toleranceBounce、opt.throttle為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入監聽器拋錯之通報(無error監聽者時)輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，建立時取快照，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入警告與診斷之出口函數：opt.debug之警告以(msg, { fn, reason, key })呼叫，監聽器拋錯之通報(無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)；給予時皆只交給它而不寫console，未給則警告用console.warn、通報用console.error，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於偵測器內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'check'時為每次量測與比較(含source為量測來源：'poll'輪詢、'observer'ResizeObserver回報、'inline'行內元素之定期量測、'refresh'；found為是否取得元素；width、height為比較用尺寸，取不到元素時為0；changed為是否判定為變化而交付發出；seq為判定為變化之序號，否則null)，'emit'時為即將發出resize事件(含seq、width、height，deferred為是否延後發出)，'skip'時為判定為變化而不發出(含seq，reason為'stale'已處理較新之量測、'zero'尺寸為0、'hidden'延後發出前元素已不被繪製、'base'延後發出前與getBase之尺寸已一致)，'moved'時為延後發出送達時元素尺寸已與所報者不同(含seq與送達時之width、height，於該次emit之前)，'inline'時為行內元素之定期量測開始或停止(含on)，'hide'時為即將發出hide事件(含deferred，僅opt.emitHide為true時)；節流期間併入後續發出之判定無emit或skip事件；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響偵測，clear後不再呼叫，預設null
 * @returns {Object} 回傳物件，可使用on、refresh與clear函數，on可監聽resize與resizeWithWindow事件(opt.emitHide為true時另有hide)，refresh為立即重新量測並比較(延後發出，給throttle時併入節流而至多延後throttle毫秒)，供比較基準因尺寸以外之原因改變時使用，clear為釋放監聽，可於任何時點呼叫(含元素尚未取得)，並取消已排定之事件；延後發出(預設，於計時器內)之事件經evEmit派發，監聽器之同步拋錯不成為uncaught exception、不使其後之事件不發(有error監聽者時以error事件{ fun: 'listener', name, msg, args }通報，否則經getDiag輸出固定標籤與安全摘要)；opt.sync為true時於ResizeObserver回呼內直接派發，監聽器拋錯仍外拋至瀏覽器之回呼
 * @example
 * need test in browser
 *
 * //監聽dom
 * let de = domDetect(() => {
 *     return document.querySelector('#id')
 * })
 * de.on('resize', (s) => {
 *     console.log('resize', s)
 * })
 * de.on('resizeWithWindow', (s) => {
 *     console.log('resizeWithWindow', s)
 * })
 *
 * //釋放監聽
 * de.clear()
 *
 */
function domDetect(f, opt = {}) {
    let useObserver = typeof window !== 'undefined' && !!window.ResizeObserver && !!window.MutationObserver && get(opt, 'mode', '') !== 'polling'
    if (useObserver) {
        return domDetectByObserver(f, opt)
    }
    return domDetectByPolling(f, opt)
}


export default domDetect
