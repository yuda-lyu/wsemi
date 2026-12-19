import fs from 'fs'
import get from 'lodash-es/get.js'
import isobj from './isobj.mjs'
import isarr from './isarr.mjs'
import isbol from './isbol.mjs'
import { writeTextWith } from './fsWriteTextCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import { isProtectedFilePath, isLocalPipeOut } from './_fsLink.mjs'


/**
 * 後端nodejs將物件或陣列轉成JSON格式文字再儲存至檔案
 *
 * 寫檔經fsWriteTextCore：目標已存在且為他檔之硬連結(連結數大於1)時，先移除目標此一名稱再寫入新檔，其他硬連結之內容不變(R-FS-HARDLINK-01)；目標為符號連結者照舊經之寫入其指向
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteJson.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱
 * @param {Object|Array} inp 輸入物件或陣列數據
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useFormat=false] 輸入是否格式化(縮排2空白)布林值，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsWriteJson] can not write json'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串，提供鍵error代表錯誤訊息(inp非物件或陣列時為說明字串'invalid inp: must be an object or array'，序列化或寫檔失敗時為Error物件，寫檔之Node原生錯誤其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(原錯誤經opt.funLog、opt.logDetail之診斷出口取得；上層資料夾建立失敗即回傳該錯誤(直接上層為檔案者EEXIST，更上層之路徑含檔案者ENOTDIR))，toJSON拋出非Error之值時為其字串)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；以'/'或'\'結尾、為根、磁碟根、UNC分享根、裝置路徑或最末段為'.'或'..'者不查狀態即回傳error說明字串'invalid fp: must be a file path'(本機之Windows具名管道照常寫入，同fsWriteTextCore)；路徑之檢查於inp之型別檢查之後、序列化(執行toJSON)之前
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsWriteJson'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let inp = { str: '測試中文', val: 123.45, int: 5 }
 *
 *     let fn1 = 't1.json'
 *     let fp1 = `${fdt}/${fn1}`
 *
 *     let r1 = fsWriteJson(fp1, inp)
 *     console.log('fsWriteJson', r1)
 *     ms.push({ 'fsWriteJson': r1 })
 *
 *     let c1 = fs.readFileSync(fp1, 'utf8')
 *     console.log('readFileSync', c1)
 *     ms.push({ 'readFileSync': c1 })
 *
 *     let fn2 = 't2.json'
 *     let fp2 = `${fdt}/${fn2}`
 *
 *     let r2 = fsWriteJson(fp2, inp, { useFormat: true })
 *     console.log('fsWriteJson', r2)
 *     ms.push({ 'fsWriteJson': r2 })
 *
 *     let c2 = fs.readFileSync(fp2, 'utf8')
 *     console.log('readFileSync', c2)
 *     ms.push({ 'readFileSync': c2 })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsWriteJson { success: './_test_fsWriteJson/t1.json' }
 * // readFileSync {"str":"測試中文","val":123.45,"int":5}
 * // fsWriteJson { success: './_test_fsWriteJson/t2.json' }
 * // readFileSync {
 * //   "str": "測試中文",
 * //   "val": 123.45,
 * //   "int": 5
 * // }
 * // ms [
 * //   { fsWriteJson: { success: './_test_fsWriteJson/t1.json' } },
 * //   { readFileSync: '{"str":"測試中文","val":123.45,"int":5}' },
 * //   { fsWriteJson: { success: './_test_fsWriteJson/t2.json' } },
 * //   {
 * //     readFileSync: '{\n  "str": "測試中文",\n  "val": 123.45,\n  "int": 5\n}'
 * //   }
 * // ]
 *
 */
function fsWriteJson(fp, inp, opt = {}) {
    let bErr = false //是否出錯以布林旗標判定, 不以errTemp是否為null判定(toJSON可拋出null)
    let errTemp = null

    //check
    if (!isobj(inp) && !isarr(inp)) {
        return {
            error: 'invalid inp: must be an object or array',
        }
    }

    //check, 路徑先於序列化判定(序列化會執行toJSON與getter, 路徑無效者不得先執行之): 無效路徑同fsWriteTextCore之訊息(R-FS-INVALID-PATH-01); 受保護路徑與以分隔字元結尾者(R-FS-PROTECTED-01, 同fsWriteTextCore之判定與本機具名管道之例外)不查狀態即拒收
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        return {
            error: msgFp,
        }
    }
    if (isProtectedFilePath(fp) && !isLocalPipeOut(fp)) {
        return {
            error: 'invalid fp: must be a file path',
        }
    }

    //dctx, 診斷出口之快照(R-FS-DIAG-01), 入口取一次(讀取拋錯同未給)
    let dctx = fsDiagCtx(opt, 'fsWriteJson', 'write json')

    let j = ''
    try {

        //useFormat, 讀取opt置於try內: opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時get拋出, 於try外即成同步拋錯
        let useFormat = get(opt, 'useFormat', null)
        if (!isbol(useFormat)) {
            useFormat = false
        }

        if (useFormat) {
            j = JSON.stringify(inp, null, 2)
        }
        else {
            j = JSON.stringify(inp)
        }
    }
    catch (err) {
        // console.log(err)
        bErr = true
        errTemp = err
    }

    if (bErr) {
        return withCause({
            error: toResultErrorDiag(errTemp, dctx), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    //r, 寫檔失敗之診斷以本函數之label出一次(R-FS-DIAG-01規則6)
    let r = writeTextWith(fp, j, { fs }, dctx)

    return r
}


export default fsWriteJson


