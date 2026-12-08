import each from 'lodash-es/each.js'
import join from 'lodash-es/join.js'
import isstr from './isstr.mjs'
import isarr from './isarr.mjs'
import isearr from './isearr.mjs'
import isbol from './isbol.mjs'
import replace from './replace.mjs'
import cstr from './cstr.mjs'


//quoteCell, 字串格之寫法: 移除換行, 雙引號寫為兩個雙引號(RFC 4180 §2第7點), 以雙引號包住
function quoteCell(value) {
    let q = '"'
    value = replace(value, '\r\n', '')
    value = replace(value, '\r', '')
    value = replace(value, '\n', '')
    value = replace(value, q, `${q}${q}`)
    return `${q}${value}${q}`
}


//reNeedQuote, 不加引號即會使欄位錯位之字元(分欄、引號、分列)
let reNeedQuote = /[",\r\n]/


function getCsv(mat, bom = true) {
    let c = bom ? '\ufeff' : ''
    each(mat, (row) => {
        let cr = []
        each(row, (value) => {
            if (isstr(value)) {
                value = quoteCell(value)
            }
            else if (isbol(value)) {
                value = value ? 'true' : 'false'
            }
            else {
                value = cstr(value)
                if (reNeedQuote.test(value)) { //非字串格轉出之文字(如String包裝物件、Symbol)比照字串格
                    value = quoteCell(value)
                }
            }
            cr.push(value)
        })
        c += join(cr, ',') + '\r\n'
    })
    return c
}


/**
 * 由陣列數據轉成為Excel(*.csv)的字串數據
 *
 * 分欄符號為逗號、分列符號為\r\n。字串格以雙引號包住，格內之雙引號寫為兩個雙引號(RFC 4180)；格內之換行(\r\n、\r、\n)移除。布林值為true、false，數值依原值轉字串，皆不加引號。
 * 其他型別之格依cstr轉字串(數字、BigInt、Symbol轉出其文字，String、Number、BigInt、Symbol之包裝物件取出原始值；null、undefined、一般物件、陣列、Boolean包裝物件為空字串)；轉出之文字含逗號、雙引號或換行者(如new String('a,b')、Symbol('a,b'))比照字串格處理，其餘不加引號。
 * 空陣列為合法資料(內容為空)，不是失敗：data為空陣列時回傳空內容，bom開啟(預設)時為只含BOM(U+FEFF)之字串，bom關閉時為空字串。
 * data不是陣列(或為無效陣列，如[null]、[[]])時回傳{ error: 'invalid data: must be an array of non-empty rows' }物件。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getCsvStrFromData.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} data 輸入內容陣列，空陣列則回傳空內容
 * @param {Boolean} [bom=true] 輸入是否添加開頭BOM符號，預設true
 * @returns {String|Object} 回傳csv字串，data為空陣列時回傳空內容(bom開啟為只含BOM(U+FEFF)之字串、關閉為空字串)；data無效時回傳{ error: 'invalid data: must be an array of non-empty rows' }物件，轉換發生例外時回傳{ error }物件
 * @example
 *
 * let data = [
 *     ['a', '123', 456],
 *     [null, 'abc123', '', 111.222333],
 *     [5, '\r\n', true, 'false'],
 * ]
 * let c = getCsvStrFromData(data)
 * console.log(c)
 * // => "a","123",456
 * //    ,"abc123","",111.222333
 * //    5,"",true,"false"
 * fs.writeFileSync('temp.csv', c, 'utf8')
 *
 * console.log(getCsvStrFromData([['5" pipe', 'r1']], false))
 * // => "5"" pipe","r1"
 *
 * console.log(getCsvStrFromData([]).length)
 * // => 1 (空陣列為合法資料，只含BOM(U+FEFF)之字串)
 *
 * console.log(getCsvStrFromData([], false) === '')
 * // => true
 *
 * console.log(getCsvStrFromData('x'))
 * // => { error: 'invalid data: must be an array of non-empty rows' }
 *
 */
function getCsvStrFromData(data, bom = true) {

    //check, 空陣列為合法資料(轉出空內容), 其餘無效者(非陣列、[null]、[[]]等)回{ error }(ws492j V19: 訊息原'no data')
    if (!(isarr(data) && data.length === 0) && !isearr(data)) {
        let msg = 'invalid data: must be an array of non-empty rows'
        return {
            error: msg
        }
    }

    let c = null
    try {
        c = getCsv(data, bom)
    }
    catch (err) {
        return {
            error: err
        }
    }

    return c
}


export default getCsvStrFromData
