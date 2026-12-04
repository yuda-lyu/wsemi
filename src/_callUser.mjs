import isGenObj from './_isGenObj.mjs'
import { pmOnRejected } from './_pmMarkHandled.mjs'


//execProcess、execCli、execCliSession呼叫「呼叫端串流回調」之單一呼叫點, 內部共用不對外
//  另含選填回呼之呼叫錯誤處置(R-CALLBACK-01): rethrowLater、callPolicy(事件監聽器內之政策回呼)、isUncallable與throwCallError(同步運算回呼)
//  文件契約: 回調內拋出之錯誤不會被攔截, 將成為未捕捉例外, 請於回調內自行處理
//  但回調位於本套件之事件監聽器內(data、close), 直接拋出會中斷監聽器之其餘工作: 累積輸出、逐行切分、收尾flush、settle與喚醒stop()
//  致輸出遺失、行延遲至逾時、stop()誤報未能結束、Promise永不落定
//  故於此承接後以queueMicrotask原樣重拋(仍為未捕捉例外, 錯誤值不變), 監聽器其餘工作照常完成
//  用微任務而非setTimeout: 微任務排在本次監聽器同步段之後、呼叫端之await續行之前(其settle於同一監聽器內稍後才排入), 無處理器時行程如修前般以該錯誤結束, 不會因呼叫端隨即process.exit而遺失


//callUser, 呼叫fn(...args), 拋錯時回傳false並排程重拋, 否則回傳true
function callUser(fn, ...args) {
    try {
        fn(...args)
        return true
    }
    catch (err) {
        rethrowLater(err)
        return false
    }
}


//rethrowLater, 以微任務原樣重拋(無queueMicrotask之環境退用setTimeout), 使錯誤仍為未捕捉例外而不中斷目前之流程
function rethrowLater(err) {
    let fun = () => {
        throw err
    }
    if (typeof queueMicrotask === 'function') {
        queueMicrotask(fun)
    }
    else {
        setTimeout(fun, 0)
    }
}


//callPolicy, 呼叫「函式庫自行消費回傳值」之政策回呼(事件監聽器內): 拋錯, 或回傳generator物件(含async generator, 其本體未執行而物件為真值)視為呼叫失敗, 回傳fallback使監聽器之其餘工作照常, 錯誤以rethrowLater重拋
//  回傳原生Promise(async函數)被reject者亦以rethrowLater重拋(不留未處理之拒絕), 回傳值照舊交回由呼叫端判定
//  name為固定詞彙之回呼名稱(用於回傳generator物件之固定訊息)
function callPolicy(fn, args, name, fallback) {
    try {
        let r = fn(...args)
        if (isGenObj(r)) {
            throw new Error(`invalid ${name}: must not return a generator object`)
        }
        pmOnRejected(r, rethrowLater)
        return r
    }
    catch (err) {
        rethrowLater(err)
        return fallback
    }
}


//isUncallable, 回呼是否為無法呼叫之函數(已撤銷之函數Proxy: typeof仍為'function', 其原型讀取亦拋TypeError)
function isUncallable(fn) {
    try {
        Object.getPrototypeOf(fn)
        return false
    }
    catch (err) {
        return true
    }
}


//throwCallError, 同步運算函數呼叫選填回呼拋錯時: 回呼無法呼叫者改拋固定訊息(不以引擎原文外拋), 其餘原樣外拋
function throwCallError(err, fn, name) {
    if (isUncallable(fn)) {
        throw new Error(`invalid ${name}: must be a callable function`)
    }
    throw err
}


export { rethrowLater, callPolicy, isUncallable, throwCallError }
export default callUser
