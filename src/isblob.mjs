import { isBlobSlot } from './_slotKind.mjs'


/**
 * 判斷是否為Blob或其子型別(File)
 *
 * 以內建之Blob.prototype.size存取器判定(內部槽)：真Blob、File與其子類為true；不讀Symbol.toStringTag，偽造標籤([object Blob]、[object File])之物件為false；跨iframe等不同realm之真Blob於瀏覽器仍為true
 *
 * 與以內部標籤判型之差：polyfill或jsdom等非原生實作之Blob(與執行環境之全域Blob不同實作者)為false；存取器取得時先自檢(對一般物件須拋錯、對新建之實例須回數字)，全域Blob為不做品牌檢查之polyfill者不採用而一律為false；執行環境無Blob者一律為false
 *
 * Node之已知限制：Node之Blob以實例之自有Symbol屬性判定(非內部槽，NodeJS 24實測)，Proxy包裝之真Blob、以真Blob為原型之物件、複製真Blob之自有屬性之類別實例於Node為true(瀏覽器為false)；複製至原型為Object.prototype或null之一般物件者另行擋下為false
 *
 * 對任何輸入皆不拋錯(含已撤銷之Proxy、讀取內部標籤即拋錯之物件)，判定拋錯者回傳false；不呼叫被檢測值自身之方法(Node之Proxy仍可能觸發其陷阱，陷阱拋錯者為false)
 *
 * File繼承自Blob，具備Blob全部方法，由input type=file取得者皆為File，故一併視為Blob；若須區分File請用isfile。瀏覽器與NodeJS(18以上)皆有Blob，NodeJS 20以上有File
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isblob.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * let bb = new Blob([new Uint8Array([66, 97, 115])])
 * console.log(isblob(bb))
 * // => true
 *
 * let fl = new File([new Uint8Array([66, 97, 115])], 'a.txt')
 * console.log(isblob(fl))
 * // => true
 *
 * console.log(isblob({ [Symbol.toStringTag]: 'Blob' }))
 * // => false
 *
 */
function isblob(v) {
    return isBlobSlot(v)
}


export default isblob
