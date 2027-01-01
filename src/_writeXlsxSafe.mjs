import { writeXlsx } from 'hucre/xlsx'
import get from 'lodash-es/get.js'
import isarr from './isarr.mjs'
import diagIfAsked from './_diagIfAsked.mjs'


//MAX_ROWS, Excel(xlsx)一個分頁之列數上限; 寫檔器不檢查, 超過者寫出之檔案Excel無法完整開啟
let MAX_ROWS = 1048576


//getSheetRows, 分頁寫出後之列數(含表頭), 判定順序同寫檔器: 有data與columns者為物件列(任一欄有header時另加表頭1列), 否則取rows; cells(鍵為'列,欄', 自0起)可再往下延伸
function getSheetRows(sheet) {
    let data = get(sheet, 'data')
    let columns = get(sheet, 'columns')
    let rows = get(sheet, 'rows')
    let n = 0
    if (data && columns) {
        n = (isarr(data) ? data.length : 0) + (isarr(columns) && columns.some((c) => get(c, 'header')) ? 1 : 0)
    }
    else if (isarr(rows)) {
        n = rows.length
    }
    let cells = get(sheet, 'cells')
    if (cells instanceof Map) {
        for (let k of cells.keys()) {
            n = Math.max(n, parseInt(k, 10) + 1 || 0)
        }
    }
    return n
}


/**
 * 將活頁簿寫成Excel位元組(內部共用不對外)，寫檔器拒絕(如分頁名含Excel禁用字元)時不外傳原錯誤，改回固定訊息之{ error }
 *
 * 寫檔器之錯誤訊息會帶出分頁名稱等輸入內容(如'Sheet name "x:y" contains ":"')，依V20不得回顯於回傳值；
 * 任一分頁之列數(含表頭)超過1048576者不寫檔，回{ error: `invalid ${name}: must have at most 1048576 rows per sheet including the header row` }
 * 診斷經diagIfAsked(opt.logDetail、opt.funLog)，bAlways為false(預設)時未要求則靜默，為true時預設輸出固定詞彙label與安全摘要
 *
 * @param {Object} wb 輸入活頁簿物件{ sheets }
 * @param {String} label 輸入診斷之固定詞彙標籤字串
 * @param {String} msg 輸入失敗時回傳之固定訊息字串
 * @param {Object} [opt={}] 輸入診斷設定物件，取opt.logDetail與opt.funLog，預設{}
 * @param {Boolean} [bAlways=false] 輸入是否預設即輸出診斷布林值，預設false
 * @param {String} [name='data'] 輸入列數超過上限時訊息內之參數名稱字串，預設'data'
 * @returns {Promise} 回傳Promise，resolve成功時為Uint8Array，失敗時為{ error }
 */
async function writeXlsxSafe(wb, label, msg, opt = {}, bAlways = false, name = 'data') {
    try {
        if (wb.sheets.some((sheet) => getSheetRows(sheet) > MAX_ROWS)) {
            return {
                error: `invalid ${name}: must have at most ${MAX_ROWS} rows per sheet including the header row`,
            }
        }
        return await writeXlsx(wb)
    }
    catch (err) {
        diagIfAsked(opt, label, err, bAlways)
        return {
            error: msg,
        }
    }
}


export default writeXlsxSafe
