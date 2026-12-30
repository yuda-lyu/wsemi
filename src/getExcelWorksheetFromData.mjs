import every from 'lodash-es/every.js'
import findLastIndex from 'lodash-es/findLastIndex.js'
import isarr from './isarr.mjs'
import iseobj from './iseobj.mjs'
import isestr from './isestr.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import ltdtkeysheads2mat from './ltdtkeysheads2mat.mjs'


//MAX_COLS, Excel分頁之欄數上限(XFD), 超出之元素略過
let MAX_COLS = 16384


//getColumns, 由opt.columnFormats產生各欄之格式定義(hucre之ColumnDef), 皆未指定者回傳null; 尾端未指定者不列, 使無格式之欄不擴大分頁之範圍
function getColumns(opt) {
    let columns = []
    let desc = 'an array of non-empty strings'
    let rd = getOptReader('wsemi getExcelWorksheetFromData', opt, { keys: ['columnFormats'] })
    rd('columnFormats', null, (v) => {
        if (!isarr(v)) {
            return false
        }
        columns = Array.from({ length: Math.min(v.length, MAX_COLS) }, (_, j) => v[j]) //於檢測當下複製, 其後只用副本
        return true
    }, desc, 'no format')
    let jBad = columns.findIndex((v) => v !== undefined && v !== null && v !== '' && !isestr(v))
    if (jBad >= 0) {
        rd.warn(`columnFormats[${jBad}]`, 'a non-empty string')
    }
    let n = findLastIndex(columns, (v) => isestr(v)) + 1
    if (n === 0) {
        return null
    }
    return columns.slice(0, n).map((v) => (isestr(v) ? { numFmt: v } : {}))
}


/**
 * 由數據陣列轉成為Excel的Worksheet物件
 *
 * Worksheet物件格式為{ rows }，rows為二維值陣列，不含分頁名稱，名稱由getExcelWorkbookFromWorksheet或addExcelWorksheetFromData給予；opt.columnFormats有指定格式時另含columns，為各欄之{ numFmt }
 * 數據陣列可為二維陣列(mat)或物件陣列(ltdt)，ltdt會以各物件之鍵作為表頭自動轉為mat
 *
 * opt.columnFormats指定之格式套用於整欄，含表頭與其後尚無資料之儲存格：給'@'之欄，使用者於Excel內輸入'1-3'、'0780809014'、'1.10'時維持原文字，不被轉為日期或數值
 * 格式只決定顯示方式與其後輸入之解讀，不改變資料值之型別：數值與日期仍以數值寫出，須為文字者請給字串；格式代碼原樣寫入檔案，不檢查是否為Excel可接受者
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getExcelWorksheetFromData.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} data 輸入數據陣列，可為二維陣列(mat)或物件陣列(ltdt)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Array} [opt.columnFormats=[]] 輸入各欄之Excel數值格式陣列，依欄序對應，元素為格式代碼字串(例如'@'為文字、'0.00'為2位小數)，其餘值為不指定(通用格式)；非陣列視為未給，預設[]；超過Excel欄數上限(16384)之元素略過
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.columnFormats非預期時輸出警告布林值，預設false
 * @param {Function} [opt.funLog=null] 輸入接收警告之函數，未給則用console.warn，預設null
 * @returns {Object} 回傳Excel的Worksheet物件，data非陣列時回傳{ error }物件
 * @example
 *
 * let mat = [
 *     ['a', '123', 456],
 *     [null, 'abc123', '', 111.222333],
 * ]
 *
 * let ws1 = getExcelWorksheetFromData(mat)
 * console.log(ws1)
 * // => {
 * //   rows: [ [ 'a', '123', 456 ], [ null, 'abc123', '', 111.222333 ] ]
 * // }
 *
 * let ltdt = [
 *     { x: 'a', y: '123', z: 456 },
 *     { x: null, y: 'abc123', z: '', a: 111.222333 },
 * ]
 *
 * let ws2 = getExcelWorksheetFromData(ltdt)
 * console.log(ws2)
 * // => {
 * //   rows: [
 * //     [ 'x', 'y', 'z', 'a' ],
 * //     [ 'a', '123', 456, '' ],
 * //     [ 'null', 'abc123', '', 111.222333 ]
 * //   ]
 * // }
 *
 * let ws3 = getExcelWorksheetFromData([['編號', '數值'], ['1-3', 5]], { columnFormats: ['@'] })
 * console.log(JSON.stringify(ws3))
 * // => {"rows":[["編號","數值"],["1-3",5]],"columns":[{"numFmt":"@"}]}
 *
 */
function getExcelWorksheetFromData(data, opt = {}) {

    //check
    if (!isarr(data)) {
        return {
            error: 'invalid data: must be an array',
        }
    }

    //ws
    let ws = null
    try {

        //check ltdt, 全元素皆為物件時視為ltdt, 以鍵作表頭轉mat
        let b = every(data, iseobj)
        if (b) {
            data = ltdtkeysheads2mat(data)
        }

        //ws
        ws = {
            rows: data,
        }

        //columns, 有指定格式才附加, 未指定者維持只有rows
        let columns = getColumns(opt)
        if (columns) {
            ws.columns = columns
        }

    }
    catch (err) {
        return {
            error: err
        }
    }

    return ws
}


export default getExcelWorksheetFromData
