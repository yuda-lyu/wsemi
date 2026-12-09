import isarr from './isarr.mjs'
import { typedArrayName } from './_slotKind.mjs'


//reTypedArr, 型別陣列之名稱(含Float16Array、BigInt64Array、BigUint64Array); 缺內建存取器之舊引擎其typedArrayName退回內部標籤(如'Object'), 由此濾除
let reTypedArr = /^(?:Int|Uint|Float|BigInt|BigUint)\d+(?:Clamped)?Array$/


/**
 * 判斷是否為陣列或型別陣列(TypedArray)
 *
 * 陣列之判定同isarr(內部標籤)：偽造Symbol.toStringTag為'Array'之一般物件為true，自設他種標籤之真陣列為false，陣列之Proxy為true
 * 型別陣列之判定同isu8arr(內部槽)：Uint8Array至BigUint64Array之各型別陣列與Node之Buffer為true，偽造Symbol.toStringTag之一般物件與型別陣列之Proxy為false；缺內建存取器之舊引擎退回內部標籤判定(同isu8arr)，該類引擎上偽造型別陣列標籤者為true
 * DataView、ArrayBuffer、類陣列物件、字串、Set皆為false；跨realm(vm、iframe)之真陣列與型別陣列為true
 * 對任何輸入皆不拋錯(含已撤銷之Proxy、讀取內部標籤即拋錯之物件)，判定拋錯者回傳false；讀取內部標籤即拋錯之真陣列為false(同isarr)，真型別陣列仍為true(不讀標籤)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isArrOrTypedArr.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isArrOrTypedArr([]))
 * // => true
 *
 * console.log(isArrOrTypedArr(new Float64Array(2)))
 * // => true
 *
 * console.log(isArrOrTypedArr(new DataView(new ArrayBuffer(2))))
 * // => false
 *
 * console.log(isArrOrTypedArr({ length: 0 }))
 * // => false
 *
 */
function isArrOrTypedArr(v) {
    return isarr(v) || reTypedArr.test(typedArrayName(v))
}


export default isArrOrTypedArr
