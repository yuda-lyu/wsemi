import get from 'lodash-es/get.js'
import isestr from './isestr.mjs'
import isarr from './isarr.mjs'
import iseobj from './iseobj.mjs'
import haskey from './haskey.mjs'
import downloadFileFromBlob from './downloadFileFromBlob.mjs'
import getExcelWorkbookFromData from './getExcelWorkbookFromData.mjs'
import writeXlsxSafe from './_writeXlsxSafe.mjs'
import ltdtkeysheads2mat from './ltdtkeysheads2mat.mjs'
import isWindow from './isWindow.mjs'
import toResultError from './_toResultError.mjs'
import getDiag from './getDiag.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsPathAbs, { platformPath } from './_fsPathAbs.mjs'


/**
 * 下載資料成為Excel檔案，前後端都可用
 *
 * 本函數為async function，前端觸發瀏覽器下載，後端寫入檔案(fileName可含路徑，相對路徑以呼叫當時之工作目錄為準)
 *
 * 失敗一律resolve { error }(不reject、不拋錯)，error除寫檔失敗為帶code之Error外皆為固定字串，皆不含輸入值(V19、V20；原console.log帶出fileName與整份data，含NUL之檔名與寫檔失敗以Node原生錯誤reject而回顯路徑)：fileName非非空字串為'invalid fileName: must be a non-empty string'，fileName含NUL字元為'invalid fileName: must not contain a NUL character'，後端(非瀏覽器)之fileName以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集)為'invalid fileName: must be a file path'(不依存在與否，先於轉換與寫檔；前端觸發下載者之fileName為下載名稱，不在此限)，data非陣列為'invalid data: must be an array'，data之第一列為非空物件(視為ltdt)而其後有不是物件之列者為'invalid data[<索引>]: must be an object'(第一個無效列，索引自0起算)，寫檔失敗為Error，訊息為'operation failed (code <錯誤碼>)'(不帶路徑)、code為該錯誤碼(R-FS-STATEERR-01)：不建立上層資料夾，上層不存在或為檔案者為'ENOENT'，fileName為資料夾或指向資料夾之連結者為'EISDIR'，另如'EPERM'、'EBUSY'；建活頁簿失敗回傳getExcelWorkbookFromData之{ error }(固定字串)，列數(含表頭)超過1048576(Excel一個分頁之上限)時error為'invalid data: must have at most 1048576 rows per sheet including the header row'(不下載、不寫檔)，寫成Excel位元組失敗(如分頁名含Excel禁用字元、超過31字元)為'can not convert data to Excel'(不含分頁名稱；原回傳寫檔器之Error，其訊息帶出分頁名稱)；檢測順序為fileName、data，且先於任何轉換與寫檔
 *
 * 轉換失敗(建活頁簿或寫成Excel位元組失敗)時之診斷輸出經getDiag(opt)之出口(R-DIAG-01)：預設只以console.log輸出固定詞彙之label與安全摘要{ errType, errCode }(不輸出錯誤本體、堆疊與資料值)；
 * opt.logDetail為true時改輸出遮罩後之細節；opt.funLog為函數時只交給它而不寫console(可用以關閉輸出)；label為'[wsemi downloadExcelFileFromData] can not create workbook'或'[wsemi downloadExcelFileFromData] can not convert workbook to Excel'
 *
 * Windows上，fileName之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面resolve之error為說明字串'invalid fileName: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fileName: must be a file path'，上層資料夾名之訊息為'invalid fileName: must not contain a parent folder name with control characters or <>:"|?*'。瀏覽器與其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fileName: must not contain a lone surrogate'
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/downloadExcelFileFromData.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fileName 輸入檔名字串，後端可含路徑
 * @param {String} [sheetName='data'] 輸入分頁(sheet)名稱字串，預設為'data'
 * @param {Array} data 輸入內容陣列，可為二維陣列(mat)或由物件組成的一維陣列(ltdt)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Array} [opt.columnFormats=[]] 輸入各欄之Excel數值格式陣列，依欄序對應，元素為格式代碼字串(例如'@'為文字、'0.00'為2位小數)，其餘值為不指定(通用格式)；非陣列視為未給，預設[]，見getExcelWorksheetFromData
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.columnFormats非預期時輸出警告布林值，須為true才生效，警告交給opt.funLog，未給者用console.warn，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入轉換失敗時是否於console輸出遮罩後之細節，須為true才生效，同getDiag，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數，格式為(label, safe, detail)=>{}，給予時轉換失敗之診斷只交給它而不寫console，同getDiag，預設null
 * @returns {Promise} 回傳Promise，resolve代表已觸發下載或寫檔完成，輸入無效或轉換失敗時resolve回傳{ error }物件
 * @example
 *
 * let data
 *
 * data = [
 *     ['a', 'b', 'c'],
 *     [1, 23.45, 'xyz']
 * ]
 * await downloadExcelFileFromData('data(mat).xlsx', 'data', data)
 *
 * data = [
 *     { x: 'a', y: 'b', z: 'c' },
 *     { x: 1, y: 23.45, zzz: 'xyz' },
 * ]
 * await downloadExcelFileFromData('data(ltdt).xlsx', 'data', data)
 *
 * data = [
 *     ['編號', '數值'],
 *     ['1-3', 5]
 * ]
 * await downloadExcelFileFromData('data(text).xlsx', 'data', data, { columnFormats: ['@'] })
 *
 */
async function downloadExcelFileFromData(fileName, sheetName = 'data', data, opt = {}) {

    //check, 失敗走{ error }通道(Excel類既有通道), 訊息V19固定詞彙, 不回顯輸入值(V20; 原console.log帶出fileName與整份data)
    if (!isestr(fileName)) {
        return {
            error: 'invalid fileName: must be a non-empty string'
        }
    }
    if (fileName.indexOf('\u0000') >= 0) { //含NUL之檔名(R-FS-INVALID-PATH-01), 原於寫檔時才由Node拋原生錯誤並回顯路徑
        return {
            error: 'invalid fileName: must not contain a NUL character'
        }
    }
    if (!isWindow() && isProtectedFilePath(fileName)) { //後端寫檔: 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 先於轉換與寫檔(Windows之開檔把'a.xlsx/'當成a.xlsx); 前端之fileName為下載名稱, 不判
        return {
            error: 'invalid fileName: must be a file path'
        }
    }
    if (!isWindow()) { //後端寫檔: 含Windows上其他程式無法開啟或刪除之名稱者, 先於轉換與寫檔依字面拒收(R-FS-WINNAME-01)
        let msgName = chkFsWinName(fileName, 'fileName')
        if (msgName) {
            return {
                error: msgName,
            }
        }
    }
    let fpWrite = fsPathAbs(fileName, isWindow() ? null : platformPath()) //後端寫檔之路徑於呼叫當時定案為絕對路徑(R-FS-CWD-01), 寫檔在轉換與動態載入fs之等待之後; 前端為下載名稱, 不轉換
    if (!isestr(sheetName)) {
        sheetName = 'data'
    }
    if (!isarr(data)) {
        return {
            error: 'invalid data: must be an array',
        }
    }

    //check ltdt
    //ltdtkeysheads2mat
    if (isarr(data) && iseobj(get(data, 0, null))) {

        //ltdtkeysheads2mat, 須查成敗: 不給returnWithStateAndMsg者失敗時為[], 會寫出空白之檔案而不報錯
        let r = ltdtkeysheads2mat(data, [], {}, { returnWithStateAndMsg: true })

        //check, 訊息為固定詞彙(不含輸入值), 參數名改為本函數之data, 如'invalid data[2]: must be an object'
        if (r.state === 'error') {
            return {
                error: r.msg.replace('invalid ltdt', 'invalid data'),
            }
        }
        data = r.msg

    }

    //getExcelWorkbookFromData
    let wb = getExcelWorkbookFromData(data, sheetName, opt)

    //check, 診斷輸出經getDiag出口(R-DIAG-01): 預設只出固定詞彙label與安全摘要, 錯誤本體(含堆疊)只在logDetail或funLog時以遮罩後細節交出
    if (haskey(wb, 'error')) {
        let diag = getDiag(opt)
        let e = wb.error
        diag('[wsemi downloadExcelFileFromData] can not create workbook', diag.brief(e), () => e)
        return wb
    }

    //writeXlsxSafe, 診斷輸出經getDiag(opt)之出口(R-DIAG-01): 預設只出固定詞彙label與安全摘要, 錯誤本體(含堆疊、分頁名)只在logDetail或funLog時以遮罩後細節交出; 寫檔器拒絕者回傳{ error }為固定字串, 不帶寫檔器之Error(其訊息帶出分頁名稱, V20)
    let u8a = await writeXlsxSafe(wb, '[wsemi downloadExcelFileFromData] can not convert workbook to Excel', 'can not convert data to Excel', opt, true)

    //check
    if (haskey(u8a, 'error')) {
        return u8a
    }

    //check
    if (isWindow()) {

        //downloadFileFromBlob
        downloadFileFromBlob(fileName, new Blob([u8a]))

    }
    else {

        //writeFileSync
        //本檔保持dual-env(前後端都可用), 故不於檔頂端import fs, 改於Node分支動態import(本函數已為async故可行)
        //webpack為靜態分析: 字面import('fs')於browser target會直接Module not found建置失敗; 變數間接化import(key)可過但留Critical dependency警告
        let keyFs = 'fs'
        let fs = await import(/* webpackIgnore: true */ /* @vite-ignore */ keyFs)
        try {
            fs.default.writeFileSync(fpWrite, u8a)
        }
        catch (err) {
            return {
                error: toResultError(err), //Node原生錯誤為帶code之Error, 訊息為固定詞彙加錯誤碼, 不帶路徑(V20、W-23、R-FS-STATEERR-01)
            }
        }

    }

}


export default downloadExcelFileFromData
