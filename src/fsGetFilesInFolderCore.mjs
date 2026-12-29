import filter from 'lodash-es/filter.js'
import map from 'lodash-es/map.js'
import fsTreeFolderCore from './fsTreeFolderCore.mjs'
import { entryOf, wantErr, GONE_KEY } from './_fsSafe.mjs'
import { fsErrSan } from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import chkFsLevelOpt from './_chkFsLevelOpt.mjs'
import pickOpt from './_pickOpt.mjs'
import readExcludeNames from './_fsExcludeNames.mjs'


/**
 * 後端nodejs列舉指定資料夾下的全部檔案
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFilesInFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲列舉的資料夾字串，須為實體資料夾：fd本身為連結(符號連結、junction、掛載點型目錄連結)者不跟進，同步拋出Error(訊息為'invalid fd: must be an existing folder')；要列舉連結所指之資料夾者，先以fsRealPathCore取其真實路徑再傳入，回傳各項之path以該真實路徑起算
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs、path，須由呼叫端注入；本參數原為levelLimit(列舉層數，預設1)，現改為設定物件，遷移期給了而非物件者(含舊寫法之數字如1、4294967295，以及陣列、函數、包裝物件、已撤銷之Proxy)同步拋出Error(訊息為'invalid opt: must be an object'，不帶輸入值；fd無效者先報fd)，undefined、null視為未給，第3個引數有給(非undefined，如舊3參數形之opt)亦同步拋出Error(訊息為'invalid arguments: must be fd and opt only')；其餘非一般物件(類別實例等)、相依非自有屬性或讀取拋錯(getter、Proxy之陷阱)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、lstatSync、readdirSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing …'，不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供resolve、basename；缺漏同opt.fs，同步拋出Error(訊息為'invalid opt.path: must be an object providing resolve, basename')
 * @param {Integer} [opt.levelLimit=null] 輸入列舉層數限制正整數，設定1為列舉資料夾下第一層的檔案，須為有效整數且介於1至4294967295(iseint之use:'count'，可為字串型數字)才限定層數；未給或非預期之輸入(含null、0、負數、小數、超過4294967295、Infinity、'0x10'、包裝物件，以及讀取拋錯之存取器或Proxy陷阱)視為未給而改用預設，即不限層數而窮舉全部層級，預設null
 * @param {Array} [opt.excludeNames=null] 輸入排除之資料夾名稱字串陣列：名稱完全相同(區分大小寫)之資料夾不走入(含指向資料夾之連結)，同名之檔案照列；給了而非非空字串之陣列即同步拋出Error('invalid opt.excludeNames: must be an array of non-empty strings')(詳fsTreeFolderCore)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.levelLimit為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Array} 回傳列舉檔案陣列，以「非資料夾即檔」列舉：各項經statSync(跟進連結)判定，不是資料夾者皆列為檔案，故檔案符號連結與懸空連結(statSync失敗者)亦在結果內，指向資料夾之連結(符號連結、junction)不列入亦不走入；若fd不是資料夾(含fd本身為目錄連結)則同步拋出Error(訊息為'invalid fd: must be an existing folder'，不帶輸入值；不存在者code為'ENOENT'，檔案、連結與特殊項目為'ENOTDIR')；讀不到fd或須進入之子資料夾之狀態或內容(如無權限、同時開啟之檔案過多)者，同步拋出Error，其訊息為固定詞彙加錯誤碼'operation failed (code EPERM)'(原生錯誤之訊息帶出路徑，不回傳原文；保留其code)，不當成不存在，亦不回傳不完整之清單；列舉途中消失之項目：種類尚未得知者不列，已得知為子資料夾者只不列其內容，皆不拋錯；有此情形者於回傳前核對清單仍完整：略去之項目其後又出現(如他程式移開後放回)者，同步拋出訊息為'operation failed (code ENOENT)'、code為'ENOENT'之Error，fd本身已不存在或已不是資料夾者拋出上述fd不是資料夾之Error(code為'ENOENT'或'ENOTDIR')，不回傳不完整之清單；名稱無法以字串還原之項目(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者；Node以U+FFFD代替，以該字串取不到狀態)不是消失而照列，種類依上層之列舉，其為須進入之子資料夾者讀不到內容，每次皆同步拋出訊息為'operation failed (code ENOENT)'之Error；路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；讀不到之子項目為fd本身以外者，該Error另有鍵rel為其相對於fd之路徑(各名稱以'/'相接，如'a/b')，可據以指出是哪一個子資料夾
 * @example
 * //need test in nodejs
 *
 * //see fsGetFilesInFolder
 *
 */
function fsGetFilesInFolderCore(fd, opt = {}) {

    //check, 第2參數之遷移期檢查(R-LEVEL-LIMIT-02): 給了而非物件(舊寫法之levelLimit數字等)即同步拋出Error, fd無效者先報fd, 先於讀取opt之鍵
    let msgOpt = chkFsLevelOpt(fd, opt, arguments[2])
    if (msgOpt) {
        throw new Error(msgOpt)
    }

    //path, fs, 讀取拋錯(存取器、陷阱拋錯)視為未給(K3; 第663項), 缺漏者由下方相依檢查fail-closed(固定訊息, 不轉出呼叫端所拋之文字)
    let { path, fs, [GONE_KEY]: onGone } = fsDepsOpt(opt, ['path', 'fs', GONE_KEY])

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFd = chkFsPath(fd, 'fd')
    if (msgFd) {
        throw new Error(msgFd)
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 先於「是否為資料夾」之判斷, 同步拋出Error(與fsTreeFolderCore同一清單)
    let msgDeps = chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync', 'readdirSync'], path: ['resolve', 'basename'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //check, 讀不到狀態者拋出該錯誤(固定詞彙加錯誤碼), 不當成不存在(R-FS-STATE-01)
    let e = entryOf(fd, { fs })
    if (e.kind !== 'dir') {
        throw fsErrSan(wantErr(e, 'folder', 'invalid fd: must be an existing folder'))
    }

    //fps
    let fps = []
    let optLv = pickOpt(opt, ['optDbg', 'levelLimit'], []) //optDbg、levelLimit讀取拋錯(存取器、陷阱拋錯)視為未給(K3; 第663項)
    let optDbg = optLv.optDbg //內部呼叫端轉交之debug、funLog來源, 未轉交者為本函數之opt; 再轉交fsTreeFolderCore供opt.levelLimit非預期時才讀(V11)
    let ex = readExcludeNames(opt) //opt.excludeNames(排程第895項B9), 無效即拋錯
    if (ex.err !== null) {
        throw new Error(ex.err)
    }
    fps = fsTreeFolderCore(fd, { path, fs, levelLimit: optLv.levelLimit, excludeNames: ex.names === null ? undefined : [...ex.names], optDbg: optDbg !== undefined ? optDbg : opt, [GONE_KEY]: onGone }) //opt.levelLimit之判定由fsTreeFolderCore單一擁有; 途中略去之項目由其核對, 內部呼叫端附有回調者轉交
    fps = filter(fps, { isFolder: false })
    fps = map(fps, (v) => {
        delete v.isFolder
        return v
    })

    return fps
}


export default fsGetFilesInFolderCore
