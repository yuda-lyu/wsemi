//診斷輸出之發送核心: diag(label, safe, getDetail, level)與diag.brief, getDiag與_diagIfAsked共用之單一實作(內部模組不進index), 規則見sgud/rule/rulebook_diag.md R-DIAG-01
//自getDiag分出之目的: 只需輸出診斷者(經_diagIfAsked之fs、轉換類函數)打包時不帶入getDiag所附方法(shape、mask、copy、err、with)之相依(排程第1369項⓪之一)
import getDiagBriefErr from './getDiagBriefErr.mjs'
import maskDiagCopy from './maskDiagCopy.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import { isObjLike, isProxy, gd, hasOwn, normLabel, normSafe, markHandled, arrVals, pickList } from './_diagKit.mjs'


//readOpt, 讀設定之一個鍵(各自try; 讀取拋錯或不存在為undefined)
let readOpt = (o, k) => {
    try {
        if (!isObjLike(o)) {
            return undefined
        }
        return o[k]
    }
    catch (err) {
        return undefined
    }
}


//readSnap, 讀opt之logDetail、funLog與funLog之noDetail(各讀一次)
let readSnap = (opt) => {
    let logDetail = readOpt(opt, 'logDetail') === true
    let funLog = readOpt(opt, 'funLog')
    funLog = typeof funLog === 'function' ? funLog : null
    let noDetail = funLog !== null && readOpt(funLog, 'noDetail') === true
    return { logDetail, funLog, noDetail }
}


//readFormat, diag.brief之第2引數之format(只讀自有資料屬性; 恰為'text'者照傳, 其餘為undefined)
let readFormat = (o) => {
    try {
        if (!isObjLike(o) || isProxy(o)) {
            return undefined
        }
        let d = gd(o, 'format')
        return d !== undefined && hasOwn(d, 'value') && d.value === 'text' ? 'text' : undefined
    }
    catch (err) {
        return undefined
    }
}


//UNREADABLE, 套件宣告之secrets無法讀取(cfg或其原型為可偵測之Proxy、secrets為存取器〔含類別原型上之getter〕、讀取拋錯)
const UNREADABLE = Symbol('unreadable')


//toLists, 秘密參數轉兩份清單(同pickList之規則: getDiagSecrets之結果、陣列(兩清單同)、undefined與null(空); 其餘拋出, 由getLists轉為fail-closed)
//清單原樣沿用(getDiagSecrets之凍結清單可沿用比對器快取)
let toLists = (s) => {
    return { detail: pickList(s, 'detail'), reject: pickList(s, 'reject') }
}


//mergeLists, 合併兩組清單(以自有資料屬性讀取, 存取器之項拋出; 凍結, 使比對器可快取)
let mergeLists = (a, b) => {
    return { detail: Object.freeze([...arrVals(a.detail, true), ...arrVals(b.detail, true)]), reject: Object.freeze([...arrVals(a.reject, true), ...arrVals(b.reject, true)]) }
}


//isFrozenList, 凍結之清單(內容不再改變, 合併結果可依身分沿用)
let isFrozenList = (v) => {
    try {
        return Object.isFrozen(v)
    }
    catch (err) {
        return false
    }
}


//buildEmit, 建只帶brief之diag函數(snap為讀opt所得之快照, base為套件宣告, extra為with併入之來源清單)
//回傳{ diag, getLists, pat }: getLists與pat供getDiag所附方法沿用同一份清單與樣式
let buildEmit = (snap, base, extra) => {
    let { logDetail, funLog, noDetail } = snap
    let { secrets, codes, types, nested, patterns, safeKeys } = base
    let pat = { patterns }

    //getLists, 取當下之秘密清單(函數形式者每次呼叫); 取不到(宣告無法讀取、函數拋錯、函數回傳undefined/null或不合、已撤銷之Proxy)為null, 呼叫端fail-closed
    //with併入之清單: 來源兩清單皆凍結時依其身分快取合併結果(沿用同一份凍結清單); 未凍結者(可被原地修改, 如權杖簿)每次重新合併
    let last = null
    let getLists = () => {
        try {
            if (secrets === UNREADABLE || extra === UNREADABLE) {
                return null
            }
            let s = secrets
            if (typeof secrets === 'function') {
                s = secrets()
                markHandled(s, pmMarkHandled) //回傳之原生Promise(含rejected)標記已處理(其為不合之回傳, fail-closed)
                if (s === undefined || s === null) {
                    return null //函數形式之秘密回傳空值視為取不到(不當作未宣告)
                }
            }
            let r = toLists(s)
            if (extra === null) {
                return r
            }
            if (last !== null && last.d === r.detail && last.j === r.reject) {
                return last.m
            }
            let m = mergeLists(r, extra)
            last = isFrozenList(r.detail) && isFrozenList(r.reject) ? { d: r.detail, j: r.reject, m } : null
            return m
        }
        catch (err) {
            return null
        }
    }

    let diag = (label, safe, getDetail, level) => {
        try {
            let lb = normLabel(label)
            let sf = normSafe(safe, safeKeys)
            let hasDetail = typeof getDetail === 'function'

            //getD, 完整細節(遮罩後); 只在需要時取得
            let getD = () => {
                let d
                try {
                    d = getDetail()
                    markHandled(d, pmMarkHandled) //回傳之原生Promise(含rejected)標記已處理(細節為[Promise])
                }
                catch (err) {
                    return '(unprintable)'
                }
                let ls = getLists()
                return ls === null ? '(unprintable)' : maskDiagCopy(d, ls.detail, pat)
            }

            //funLog, 取代console輸出
            if (funLog !== null) {
                try {
                    let r = hasDetail && !noDetail ? funLog(lb, sf, getD()) : funLog(lb, sf)
                    markHandled(r, pmMarkHandled)
                }
                catch (err) {
                    //放棄輸出
                }
                return
            }

            //console, 預設為安全摘要; logDetail為true且有細節時改為細節; level為'error'寫console.error、'warn'寫console.warn, 其餘console.log
            let m = level === 'error' ? 'error' : (level === 'warn' ? 'warn' : 'log')
            let fn = null
            try {
                fn = console[m]
            }
            catch (err) {
                fn = null
            }
            if (typeof fn !== 'function') {
                return
            }
            //out, 呼叫console並將回傳值同funLog出口標記已處理(排程第1030項: console被換成非同步記錄器者, 其rejection不成未處理之rejection; 一般thenable不呼叫then)
            let out = (...a) => {
                markHandled(fn.call(console, ...a), pmMarkHandled)
            }
            //args, 先組好引數(取細節或遮罩拋錯者改為(label, '(unprintable)')), 再呼叫console恰一次: console寫出後才拋錯者不再寫第二次(ws1043c B07: 同一次失敗輸出兩次), console拋錯即放棄
            let args = null
            try {
                if (logDetail && hasDetail) {
                    args = [lb, getD()]
                }
                else if (sf === undefined) {
                    args = [lb]
                }
                else {
                    args = [lb, sf]
                }
            }
            catch (err) {
                args = [lb, '(unprintable)']
            }
            try {
                out(...args)
            }
            catch (err) {
                //放棄輸出
            }
        }
        catch (err) {
            //全程不使呼叫端流程拋錯
        }
    }

    //(第2引數只讀其format: 恰為'text'時回行內字串, 同getDiagBriefErr)
    diag.brief = (err, o) => getDiagBriefErr(err, { codes, types, nested, format: readFormat(o) })

    return { diag, getLists, pat }
}


//getDiagEmit, 無套件宣告之只輸出版: 同getDiag(opt)之diag(label, safe, getDetail, level)與diag.brief, 不附shape、mask、copy、err、with
let getDiagEmit = (opt) => {
    return buildEmit(readSnap(opt), { secrets: undefined, codes: [], types: [], nested: [], patterns: [], safeKeys: [] }, null).diag
}


export { UNREADABLE, toLists, mergeLists, readSnap, buildEmit, getDiagEmit }
