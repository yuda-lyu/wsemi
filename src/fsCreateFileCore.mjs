import get from 'lodash-es/get.js'
import isestr from './isestr.mjs'
import fsParentDir from './_fsParentDir.mjs'
import fsExistsCore from './fsExistsCore.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import { createFolderRaw } from './fsCreateFolderCore.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from './_fsDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { fsErrCode } from './_fsErrMsg.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'


/**
 * 後端nodejs建立檔案
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCreateFileCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Buffer|TypedArray|DataView|String} [data=''] 輸入檔案內容資料，預設''；未給(undefined)或null視為未給而取預設''；其餘非字串、非Buffer、TypedArray、DataView者(數字、布林、物件、陣列、函數、包裝String等)為無效，回傳error為說明字串'invalid data: must be a string, Buffer, TypedArray or DataView'(不帶輸入值)，於建立上層資料夾與寫檔之前判定
 * @param {Object} [opt={}] 輸入寫入設定物件，只讀取其fs、path、encoding、logDetail與funLog鍵；非物件(含編碼字串簡寫，如'utf8')不被採用，編碼為預設'utf8'，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、writeFileSync(上層資料夾不存在時另用mkdirSync，用到時才檢查)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, writeFileSync'(不帶輸入值)
 * @param {String} [opt.encoding='utf8'] 輸入編碼字串，預設'utf8'
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsCreateFile] can not create file'，detail為原錯誤，其path於細節內遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fp須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即回傳error說明字串'invalid fp: must be a file path'(不依存在與否)，於路徑之有效性檢查之後、data之檢查、讀取opt與建立上層資料夾之前判定；路徑已存在(檔案、資料夾或連結)時error為說明字串'invalid fp: must not already exist'，寫檔以排他方式建立(writeFileSync之flag為'wx')，判定不存在之後、建立之前被他方建立者(得EEXIST)亦回傳此說明字串，不經既有之項目寫入；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；上層資料夾建立失敗即回傳該錯誤(如EPERM；上層為檔案者EEXIST)；成功訊息'done: <fp>'維持
 * @example
 * need test in nodejs.
 *
 * //see fsCreateFile
 *
 */
function fsCreateFileCore(fp, data = '', opt = {}) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fp, 'fp')
    if (msgPath) {
        return {
            error: msgPath,
        }
    }

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 先於讀取opt、建立上層資料夾與寫檔(Windows之開檔把'a.txt/'當成a.txt)
    if (isProtectedFilePath(fp)) {
        return {
            error: 'invalid fp: must be a file path',
        }
    }

    //check, data須為字串、Buffer、TypedArray或DataView(null視為未給, K3), 先於建立上層資料夾與寫檔(V17), 不回顯輸入值(V20)
    if (data === null) {
        data = ''
    }
    if (typeof data !== 'string' && !ArrayBuffer.isView(data)) {
        return {
            error: 'invalid data: must be a string, Buffer, TypedArray or DataView',
        }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, ['fs'])
    let dctx = fsDiagCtx(dep.opt, 'fsCreateFile', 'create file')

    try {

        //fs
        let fs = dep.fs
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'writeFileSync'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //encoding
        let encoding = get(opt, 'encoding', '')
        if (!isestr(encoding)) {
            encoding = 'utf8'
        }

        //check, 前置檢查置於try內: 注入之fs之lstatSync可拋錯, 於try外即成同步拋錯
        if (fsExistsCore(fp, { fs })) {
            return {
                error: 'invalid fp: must not already exist' //若路徑存在, 可能是資料夾、檔案或符號連結, 則一律視為錯誤(訊息不帶路徑, V20)
            }
        }

        //check
        if (fsIsFileCore(fp, { fs })) {
            return {
                error: 'invalid fp: must not already exist' //若檔案存在則視為錯誤(訊息不帶路徑, V20)
            }
        }

        //fd, 依平台推導上層資料夾(R-FS-PARENT-01)
        let fd = fsParentDir(fp, fsDepsOpt(opt, ['path']))

        //createFolderRaw, 上層資料夾建立失敗即拋原錯誤(R-FS-MKDIR-CHK-01)
        createFolderRaw(fd, fs)

        //writeFileSync, 以排他方式建立(flag 'wx'): 上方之不存在判定與寫入之間若被他方建立(含連結、他檔之硬連結), 即EEXIST而不經之寫入或截斷既有檔(先查後寫之競態), 回同上之訊息
        try {
            fs.writeFileSync(fp, data, { encoding, flag: 'wx' })
        }
        catch (err) {
            if (fsErrCode(err) === 'EEXIST') {
                return {
                    error: 'invalid fp: must not already exist' //建立時已存在(訊息不帶路徑, V20)
                }
            }
            throw err
        }

    }
    catch (err) {
        return withCause({
            error: toResultErrorDiag(err, dctx) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
        })
    }

    return {
        success: 'done: ' + fp
    }
}


export default fsCreateFileCore
