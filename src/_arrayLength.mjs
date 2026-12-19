//陣列(Array.isArray為真, 含陣列Proxy)之length是否可信, 內部共用不對外(R-ARRAY-LENGTH-01; 排程第845項②、第867項)
//  陣列Proxy之get陷阱可回任意length: NaN使走訪成空而照常成功, 少報使其後元素靜默略過, 'RangeError: Invalid array length'等引擎原文外洩
//  須為合法陣列長度(0~2^32-1之整數), 且不小於自有可列舉索引鍵所示(真陣列恆成立); Proxy另以ownKeys陷阱隱藏索引鍵者、多報(超過實際元素, 與稀疏陣列無從分辨)者無從偵測
//  讀取鍵之陷阱拋錯時原樣外拋, 由呼叫端依其失敗通道處理


//RE_INDEX, 無前導零之非負整數字串; 陣列索引另須小於4294967295(2^32-1以上者為一般屬性, 不影響length)
const RE_INDEX = /^(0|[1-9]\d*)$/
const INDEX_END = 4294967295


/**
 * @param {Array} arr 輸入陣列(含陣列Proxy)
 * @param {*} n 輸入已讀得之arr.length(呼叫端只讀一次, 檢查之值即走訪所用之值)
 * @returns {Boolean} 回傳n可否作為走訪arr之長度
 */
function isArrayLengthOk(arr, n) {
    if (!(typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= INDEX_END)) {
        return false
    }
    //先比數值(廉價)再比格式: 三者皆為字串上之純運算, 次序不影響結果(排程第1369項①: 百萬元素之陣列多數鍵小於n, 免逐鍵跑正規式)
    return !Object.keys(arr).some((k) => Number(k) >= n && Number(k) < INDEX_END && RE_INDEX.test(k))
}


//readLength, 讀arr.length一次並檢核: 可信回該值, 不可信或讀取length、索引鍵即拋錯回null; 呼叫端以回傳值走訪, 元素仍照原順序逐一讀取
function readLength(arr) {
    try {
        let n = arr.length
        return isArrayLengthOk(arr, n) ? n : null
    }
    catch (err) {
        return null
    }
}


export { readLength }
export default isArrayLengthOk
