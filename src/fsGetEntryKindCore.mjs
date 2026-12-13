import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { fsDiagCtx, toResultErrorDiag } from './_fsDiag.mjs'
import { rePipe } from './_fsLink.mjs'
import { kindOne } from './_fsSafe.mjs'


//固定訊息(不回顯輸入值; 使用者2026-12-12裁示之字面): 非字串、空字串與含NUL字元者同一句
let MSG_FP = 'invalid fp: must be a non-empty string without NUL'


/**
 * 後端nodejs取得路徑目前之項目種類
 *
 * 以單一lstatSync判定(R-FS-ENTRYKIND-01)，不跟進連結，不提供跟進連結之選項；種類分為'none'(不存在)、'file'(一般檔案，含硬連結)、'folder'(實體資料夾)、'link'(符號連結含懸空者、junction，與lstat回報為資料夾而實際位於他處之掛載點型目錄連結：判定同fsIsFolderCore之第二道核對，R-FS-REALDIR-01)、'other'(具名管道FIFO、socket、裝置檔)；判定與fsIsFolder、fsIsFile、fsExists一致(同一項目依此函數之種類為'folder'者，fsIsFolder為true)，另把各函數以布林回傳而分不出之情形分開：不存在與判不出為不同結果('none'與{ error })
 *
 * 路徑不存在(ENOENT)或其上層不是資料夾(ENOTDIR)為'none'；Windows具名管道路徑(本機與遠端之寫法，判定同fsIsFolderCore)不取其狀態而為'other'(取其狀態會連上管道並耗用一個連線)；lstatSync之其他錯誤(EPERM、EACCES、EBUSY、ELOOP等)與第二道核對(realpathSync、readdirSync)之錯誤皆不歸入任何種類而回傳{ error }(核對出錯者於刪除類流程維持視為連結而不刪除，此處不然：判不出不歸為他種)
 *
 * 判定之界線(皆為與既有函數相同之既有行為，非本函數另訂)：①Windows具名管道路徑為'other'，而fsExists、fsIsFile、fsIsFolder對其皆為false(不取狀態)，故「非'none'即fsExists為true」之對照不含此類；②延伸前綴之根(\\?\C:\、\\?\UNC\伺服器\分享)其上層無從以realpathSync解析，第二道核對出錯，回傳{ error }(fsIsFolder為false)，不歸為'folder'；③POSIX路徑之尾端分隔字元(如'lnk/')由作業系統之lstat解讀為跟進該連結，故指向資料夾之連結寫成'lnk/'時為'folder'(與fsIsFolder一致；Windows之junction不受影響)，要判連結本身請勿帶尾端分隔字元
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetEntryKind.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入路徑字串，須為非空字串且不含NUL字元；非字串(含Buffer、URL、包裝String物件)、空字串、含NUL字元者皆為無效路徑，回傳{ error }(不走到fs，與路徑不存在分開)
 * @param {Object} [opt={}] 輸入設定物件，Core不自行匯入fs，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)；其餘各鍵於非一般物件或讀取拋錯時取預設(K3)，預設{}
 * @param {Object} opt.fs 輸入fs物件，須提供lstatSync，選配realpathSync(供第二道核對，未提供者不核對)與readdirSync(第二道之同層列舉，以{ withFileTypes: true }呼叫，未提供者不做列舉之核對)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing lstatSync'，不帶輸入值)，不回傳{ error }
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值(經getDiag之出口，原錯誤之path於細節內遮為'***')，須為true才生效，入口取快照，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(同getDiag；label為'[wsemi fsGetEntryKind] can not get entry kind'，detail為原錯誤)；給予時只交給它而不寫console；每次失敗只呼叫一次；回傳值不受其拋錯或回傳之Promise影響；未給且opt.logDetail不為true時不輸出任何東西，預設null
 * @returns {Object} 回傳結果物件，成功為{ success: kind }，kind為'none'、'file'、'folder'、'link'、'other'之一；失敗為{ error }：路徑無效時error為說明字串'invalid fp: must be a non-empty string without NUL'(不回顯輸入值)；Node原生錯誤(如EPERM、EACCES、EBUSY、ELOOP)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code EPERM)'(保留其code，不保留path等屬性)，原錯誤經opt.funLog、opt.logDetail之診斷出口取得；注入之fs所回之狀態不合(如缺isSymbolicLink)而拋出之無code錯誤原樣為error；呼叫端以chkFsResult(fsGetEntryKind(fp), '<固定訊息>')取kind或拋錯
 * @example
 * need test in nodejs.
 *
 * //see fsGetEntryKind
 *
 */
function fsGetEntryKindCore(fp, opt = {}) {
    return kindWith(fp, opt, null)
}


//kindWith, fsGetEntryKindCore與對外fsGetEntryKind共用之單一實作: fsFixed為對外函數固定之內建fs(不讀opt.fs), Core為null(取opt.fs); 種類之判定單一實作為_fsSafe之kindOne('dir'於對外改稱'folder')
function kindWith(fp, opt, fsFixed) {

    //check, 無效路徑回{ error }(R-FS-INVALID-PATH-01之判定chkFsPath, 訊息為本函數裁示之固定字面), 先於fs檢查, 不走到fs
    if (chkFsPath(fp, 'fp') !== null) {
        return { error: MSG_FP }
    }

    //dep, dctx, opt只判定一次(非一般物件之opt與讀取拋錯皆視為未給, R-FS-DEPS-01規則7; K3), 診斷出口之快照取自同一判定(R-FS-DIAG-01規則7)
    let dep = fsDepsOpt(opt, fsFixed !== null ? [] : ['fs'])
    let fs = fsFixed !== null ? fsFixed : dep.fs
    let dctx = fsDiagCtx(dep.opt, 'fsGetEntryKind', 'get entry kind')

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error(同fsIsFolderCore)
    let msgDeps = chkFsDeps({ fs }, { fs: ['lstatSync'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //Windows具名管道不取狀態(R-FS-ENTRY-01)
    if (rePipe.test(fp)) {
        return { success: 'other' }
    }

    try {

        //kindOne, 第二道核對(realpath、readdir)出錯者st.failed為true(kindOne於此仍回'link', 刪除類流程之fail-closed), 對外判不出不歸為他種而回{ error }
        let st = { failed: false, err: null }
        let kind = kindOne(fp, fs, st)
        if (st.failed) {
            return { error: toResultErrorDiag(st.err, dctx) }
        }
        return { success: kind === 'dir' ? 'folder' : kind }
    }
    catch (err) {
        return { error: toResultErrorDiag(err, dctx) } //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤先經診斷出口(R-FS-DIAG-01)
    }
}


export { kindWith }
export default fsGetEntryKindCore
