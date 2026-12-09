//noop, 無作用之拒絕處理
let noop = () => {}

//PM_THEN, 載入時之內建then(其後Promise.prototype.then被改寫亦不呼叫使用端程式)
const PM_THEN = Promise.prototype.then

//IS_PROMISE, util.types.isPromise(Node 20.16、22.3起經process.getBuiltinModule取得; 以內部槽位判定, 含跨realm, 對Proxy為false且不觸發陷阱); 取不到(瀏覽器、Node<20.16)為null
//只作預檢以省去非Promise之物件於then之品牌檢查所建之例外(成本約數微秒); 取不到時全由then之品牌檢查判定, 結果相同
const IS_PROMISE = (() => {
    try {
        let p = globalThis.process
        let gb = p !== null && typeof p === 'object' ? p.getBuiltinModule : undefined
        if (typeof gb !== 'function') {
            return null
        }
        let u = gb.call(p, 'util')
        let f = u !== null && typeof u === 'object' && u.types !== null && typeof u.types === 'object' ? u.types.isPromise : null
        return typeof f === 'function' ? f : null
    }
    catch (err) {
        return null
    }
})()


/**
 * 對原生Promise預先掛上無作用之拒絕處理，使其標記為已處理，內部共用不對外
 *
 * 用於接收先行產生之Promise陣列而依序或限量取用者(pmSeries、pmMap未給fun時)：排在後面之Promise先reject時，若尚未被取用即成為未處理之rejection(Node預設即結束行程)，預先標記後其結果仍由原流程取用
 *
 * 以品牌判定原生Promise：直接以載入時之Promise.prototype.then執行(call)，非原生Promise者於then之品牌檢查(內部槽位)即拋TypeError而忽略，不讀其任何屬性、不觸發Proxy之陷阱、不呼叫一般thenable之then；
 * 故跨realm(vm新context、iframe)之原生Promise、原型為null或原型被改之原生Promise與子類別之實例皆標記；不經instanceof(其不認跨realm者與原型為null者，且對Proxy會觸發getPrototypeOf陷阱)
 *
 * 原始值直接略過；util.types.isPromise可用時先以之預檢(非Promise者不進then，免建例外之成本)，結果與只用then之品牌檢查相同
 *
 * then取得衍生Promise之建構子(species)時會讀原生Promise之constructor與其Symbol.species，子類別或被改寫者其建構子或getter為使用端程式(同instanceof時之既有行為)；任何拋錯皆忽略
 *
 * constructor查得undefined與物件以外之值(null、數字、字串等)者，then依語言規格拋TypeError，無從以then掛上處理，不標記
 *
 * @param {*} v 輸入任意值
 */
function pmMarkHandled(v) {
    pmOnRejected(v, noop)
}


/**
 * 對原生Promise掛上拒絕處理(判定同pmMarkHandled), 供「回呼回傳拒絕中之Promise須接入呼叫端之錯誤處置」之站點; 非原生Promise不讀屬性、不呼叫其then
 *
 * onRejected須自行不拋錯(其拋出會使衍生之Promise成為未處理之拒絕)
 *
 * @param {*} v 輸入任意值
 * @param {Function} onRejected 輸入拒絕處理函數
 * @returns {Boolean} v為原生Promise且已掛上時回傳true, 否則false
 */
function pmOnRejected(v, onRejected) {
    return pmOnSettled(v, undefined, onRejected)
}


//pmOnSettled, 同pmOnRejected, 另掛履行處理(一次掛上兩者, 免分兩次呼叫then而第二次拋錯)
function pmOnSettled(v, onFulfilled, onRejected) {
    if (v === null || (typeof v !== 'object' && typeof v !== 'function')) {
        return false
    }
    try {
        if (IS_PROMISE !== null && !IS_PROMISE(v)) {
            return false
        }
        PM_THEN.call(v, onFulfilled, onRejected)
        return true
    }
    catch (err) {
        return false
    }
}


//isNativePm, v是否為原生Promise(判定同pmMarkHandled, 並一併標記為已處理)
function isNativePm(v) {
    return pmOnRejected(v, noop)
}


export { pmOnRejected, pmOnSettled, isNativePm, PM_THEN }
export default pmMarkHandled
