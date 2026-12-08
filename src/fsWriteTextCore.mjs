// import fs from 'fs'
import fsParentDir from './_fsParentDir.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import fsCreateFolderCore from './fsCreateFolderCore.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { detachTarget, isProtectedFilePath, isLocalPipeOut } from './_fsLink.mjs'


/**
 * 後端nodejs寫入utf-8文字至檔案
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteTextCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案名稱
 * @param {String} c 輸入檔案內容utf-8字串，必須為字串(空字串為有效內容)；非字串(含Buffer、TypedArray、undefined、null、數字、物件等)為無效，回傳error為說明字串'invalid c: must be a string'(不帶輸入值)，於建立上層資料夾與寫檔之前判定(同fsWriteTextAtomicCore)
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、writeFileSync(上層資料夾不存在時另用mkdirSync；目標已存在且為他檔之硬連結(連結數大於1)時先以unlinkSync移除該名稱再寫入新檔，其他硬連結之內容不變(R-FS-HARDLINK-01)，目標為符號連結者照舊經之寫入其指向；皆用到時才檢查，缺unlinkSync回傳error說明字串'invalid opt.fs: must be an object providing unlinkSync'而不寫入)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing statSync, lstatSync, writeFileSync'(不帶輸入值)
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(posix僅'/'為分隔字元，反斜線為合法之檔名字元；Windows之'/'與'\'皆是，保留UNC之前置雙反斜線)
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串，提供鍵error代表錯誤訊息(寫檔或檢查上層資料夾之Error物件，注入之fs拋出非Error之值時為其字串)，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fp須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首之裝置路徑(含遠端具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即回傳error說明字串'invalid fp: must be a file path'(不依存在與否)，於路徑之有效性檢查之後、讀取opt與建立上層資料夾之前判定；本機之Windows具名管道(\\.\pipe\、\\?\pipe\起首，其後之管道名稱非空、不以分隔字元結尾且各段不為'.'或'..')照常寫入
 * @example
 * need test in nodejs.
 *
 * //see fsWriteText
 *
 */
function fsWriteTextCore(fp, c, opt = {}) {
    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        return {
            error: msgFp,
        }
    }

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 先於讀取opt、建立上層資料夾與寫檔(Windows之開檔把'a.txt/'當成a.txt, 原先建上層資料夾才失敗或寫入去除分隔字元後之檔)
    //  本機之Windows具名管道(isLocalPipeOut)不在此限: 原即可寫入之輸出, 不是檔案系統上之檔(同fsMergeFilesCore之輸出)
    if (isProtectedFilePath(fp) && !isLocalPipeOut(fp)) {
        return {
            error: 'invalid fp: must be a file path',
        }
    }

    //check, c須為字串, 先於建立上層資料夾與寫檔(V17), 不回顯輸入值(V20)
    if (typeof c !== 'string') {
        return {
            error: 'invalid c: must be a string',
        }
    }

    let bErr = false //是否出錯以布林旗標判定, 不以errTemp是否為null判定(注入之fs可拋出null)
    let errTemp = null

    try {

        //fs, 非一般物件之opt與讀取拋錯皆視為未給(R-FS-DEPS-01規則7)
        let { fs } = fsDepsOpt(opt, ['fs'])

        //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立
        let msgDeps = chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'writeFileSync'] })
        if (msgDeps) {
            return {
                error: msgDeps,
            }
        }

        //fd, 依平台推導上層資料夾(R-FS-PARENT-01)
        let fd = fsParentDir(fp, fsDepsOpt(opt, ['path']))

        //check, 前置檢查置於try內: 注入之fs之lstatSync可拋錯, 於try外即成同步拋錯
        if (!fsIsFolderCore(fd, { fs })) {
            fsCreateFolderCore(fd, { fs })
        }

        //detachTarget, 目標為他檔之硬連結者先移除該名稱再寫(R-FS-HARDLINK-01), 其他名稱之內容不變; 符號連結照舊經之寫入
        detachTarget(fp, { fs })

        //writeFileSync
        fs.writeFileSync(fp, c, 'utf8')

    }
    catch (err) {
        // console.log(err)
        bErr = true
        errTemp = err
    }

    if (bErr) {
        return {
            error: toResultError(errTemp), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }
    return {
        success: fp,
    }
}


export default fsWriteTextCore
