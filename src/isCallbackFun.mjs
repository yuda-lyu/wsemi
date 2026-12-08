import isfun from './isfun.mjs'


//toStr, Object.prototype.toString(載入時取得, 其後被覆寫不影響結果)
let toStr = Function.prototype.call.bind(Object.prototype.toString)


/**
 * 判斷是否可作為回呼函數：可呼叫之函數且非async generator函數
 *
 * 呼叫回呼只取其回傳值(或await其回傳之Promise)之處，async generator函數呼叫後只回傳非同步迭代器、函數本體不執行，故排除；其餘函數(一般、箭頭、async、generator、class、bound、內建、函數之Proxy)為true
 *
 * 與isfun之差：isfun只看typeof(async generator函數與已撤銷之函數Proxy皆為true)；本函數另讀內部標籤(Object.prototype.toString)，標籤為[object AsyncGeneratorFunction]者與讀取即拋錯者(已撤銷之Proxy、陷阱拋錯之Proxy、拋錯之Symbol.toStringTag存取器)為false
 *
 * 不呼叫受檢值(讀標籤時會執行其自設之Symbol.toStringTag存取器)，對任何輸入皆不拋錯；跨realm(vm、iframe)之函數同樣判定。已知限制：以標籤判定async generator函數，故自設Symbol.toStringTag為'AsyncGeneratorFunction'之一般函數為false、自設為他值之async generator函數為true；bound之async generator函數其原型仍帶該標籤故為false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isCallbackFun.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isCallbackFun(function() {}), isCallbackFun(async() => {}), isCallbackFun(function*() {}))
 * // => true true true
 *
 * console.log(isCallbackFun(async function*() {}))
 * // => false
 *
 * console.log(isCallbackFun('1.25'), isCallbackFun(null), isCallbackFun({}))
 * // => false false false
 *
 * let r = Proxy.revocable(function() {}, {})
 * r.revoke()
 * console.log(isCallbackFun(r.proxy))
 * // => false (已撤銷之函數Proxy, 呼叫必拋錯)
 *
 */
function isCallbackFun(v) {
    if (!isfun(v)) {
        return false
    }
    try {
        return toStr(v) !== '[object AsyncGeneratorFunction]'
    }
    catch (err) {
        return false
    }
}


export default isCallbackFun
