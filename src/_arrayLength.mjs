//陣列(Array.isArray為真, 含陣列Proxy)與型別陣列之length是否可信, 內部共用不對外, 對外之arrLength亦經此(R-ARRAY-LENGTH-01; 排程第845項②、第867項)
//  陣列Proxy之get陷阱可回任意length: NaN使走訪成空而照常成功, 少報使其後元素靜默略過, 'RangeError: Invalid array length'等引擎原文外洩
//  須為合法陣列長度(0~2^32-1之整數), 且不小於自有屬性描述所示之length; 多報(超過實際元素, 與稀疏陣列無從分辨)者無從偵測
//  length為真陣列不可重新設定之自有屬性, 陣列Proxy之屬性描述陷阱依語言規則至多把可寫者之值報為他值而不能隱藏它: 只攔截get者之描述即實際長度; 描述與get兩者一致造假者無從偵測
//  讀取length或其屬性描述之陷阱拋錯時原樣外拋, 由呼叫端依其失敗通道處理


//LEN_MAX, 陣列長度上限2^32-1
const LEN_MAX = 4294967295


//typedLen, 型別陣列之length內建存取器: 由內部槽取得, 不受自訂之同名屬性影響; 非型別陣列(含DataView)拋錯
let typedLen = /*#__PURE__*/Object.getOwnPropertyDescriptor(/*#__PURE__*/Object.getPrototypeOf(Uint8Array.prototype), 'length').get


/**
 * @param {Array} arr 輸入陣列(含陣列Proxy)
 * @param {*} n 輸入已讀得之arr.length(呼叫端只讀一次, 檢查之值即走訪所用之值)
 * @returns {Boolean} 回傳n可否作為走訪arr之長度
 */
function isArrayLengthOk(arr, n) {
    if (!(typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= LEN_MAX)) {
        return false
    }
    return !(Object.getOwnPropertyDescriptor(arr, 'length').value > n)
}


//readLength, 讀arr.length一次並檢核: 可信回該值, 不可信或讀取length、屬性描述即拋錯回null; 呼叫端以回傳值走訪, 元素仍照原順序逐一讀取
function readLength(arr) {
    try {
        let n = arr.length
        return isArrayLengthOk(arr, n) ? n : null
    }
    catch (err) {
        return null
    }
}


export { readLength, typedLen }
export default isArrayLengthOk
