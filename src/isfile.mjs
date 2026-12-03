import { isFileSlot } from './_slotKind.mjs'


/**
 * 判斷是否為File，瀏覽器與NodeJS(20以上)皆有File；File為Blob之子型別，isblob對File亦回傳true，須區分兩者時用本函數
 *
 * 以內建之File.prototype.name存取器判定(內部槽)：真File與其子類為true；不讀Symbol.toStringTag，偽造標籤([object File])之物件與Blob為false
 *
 * 與以內部標籤判型之差：polyfill或jsdom等非原生實作之File(與執行環境之全域File不同實作者)為false；存取器取得時先自檢(對一般物件須拋錯、對新建之實例須回字串)，全域File為不做品牌檢查之polyfill者不採用(改走下述退路)
 *
 * Node之已知限制：File之存取器之判定方式依NodeJS版本而定(NodeJS 24實測以實例之自有Symbol屬性判定：Proxy包裝之真File、以真File為原型之物件、複製真File之自有屬性之類別實例為true；以私有欄位判定之版本則為false；瀏覽器皆為false)；複製至原型為Object.prototype或null之一般物件者另行擋下為false
 *
 * 執行環境無全域File者(NodeJS 18)：退為「isblob為真且內部標籤為[object File]」(NodeJS 18.13起buffer模組之File)，偽造標籤之一般物件仍為false，但真Blob而自設File標籤者會通過(退路之已知限制)；無Blob者一律為false
 *
 * 對任何輸入皆不拋錯(含已撤銷之Proxy、讀取內部標籤即拋錯之物件)，判定拋錯者回傳false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isfile.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * let fl = new File([new Uint8Array([66, 97, 115])], 'a.txt')
 * console.log(isfile(fl))
 * // => true
 *
 * let bb = new Blob([new Uint8Array([66, 97, 115])])
 * console.log(isfile(bb))
 * // => false
 *
 * console.log(isfile({ [Symbol.toStringTag]: 'File' }))
 * // => false
 *
 */
function isfile(v) {
    return isFileSlot(v)
}


export default isfile
