import isstr from './isstr.mjs'
import isbol from './isbol.mjs'
import cstr from './cstr.mjs'


//本檔為內部使用, 不由index匯出


/**
 * 任意值轉為要放進文字檔(csv、markdown)之文字，getCsvStrFromData之儲存格與md系列函數之輸入共用(單一擁有者，規則見sgud/rule/rulebook_md.md R-MD-TEXT-01)
 *
 * 字串原樣；布林為'true'、'false'；其餘依cstr(數字、BigInt、Symbol轉出其文字，String、Number、BigInt、Symbol之包裝物件取出原始值；null、undefined、NaN、一般物件、陣列、Date、函數、Boolean包裝物件為空字串)
 * 永不拋錯(含已撤銷之Proxy)
 * 與_cellText不同：該檔為矩陣轉換與差異比對之表示法，null為'null'、NaN為'NaN'、物件為JSON
 *
 * @param {*} v 輸入任意值
 * @returns {String} 回傳文字
 */
function textOf(v) {
    if (isstr(v)) {
        return v
    }
    if (isbol(v)) {
        return v ? 'true' : 'false'
    }
    return cstr(v)
}


export default textOf
