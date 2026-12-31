import path from 'path'
import fs from 'fs'
import fsGetFilesInFolderCore from './fsGetFilesInFolderCore.mjs'
import chkFsLevelOpt from './_chkFsLevelOpt.mjs'
import pickOpt from './_pickOpt.mjs'
import readExcludeNames from './_fsExcludeNames.mjs'


/**
 * 後端nodejs列舉指定資料夾下的全部檔案
 *
 * 非Windows之系統上，fd於連結之後接'..'者(如'link/../a')以作業系統實際到達之資料夾為準，回傳之path為其實際位置下之路徑
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFilesInFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲列舉的資料夾字串，須為實體資料夾：fd本身為連結(符號連結、junction、掛載點型目錄連結)者不跟進，不論其所指為何皆同步拋出Error(訊息為'invalid fd: must be an existing folder')；要列舉連結所指之資料夾者，先以fsRealPath取其真實路徑再傳入：fsGetFilesInFolder(fsRealPath(fd))，回傳各項之path以該真實路徑起算(fsRealPath於無法取得時回傳null，傳入即因路徑無效而拋錯)
 * @param {Object} [opt={}] 輸入設定物件，預設{}；本參數原為levelLimit(列舉層數，預設1)，現改為設定物件，遷移期給了而非物件者(含舊寫法之數字如1、4294967295，以及陣列、函數、包裝物件)同步拋出Error(訊息為'invalid opt: must be an object'，不帶輸入值；fd無效者先報fd)，undefined、null視為未給，第3個引數有給(非undefined，如舊3參數形之opt)亦同步拋出Error(訊息為'invalid arguments: must be fd and opt only')；fs、path固定使用Node內建(opt.fs、opt.path不採用)
 * @param {Integer} [opt.levelLimit=null] 輸入列舉層數限制正整數，設定1為列舉資料夾下第一層的檔案，須為有效整數且介於1至4294967295(iseint之use:'count'，可為字串型數字)才限定層數；未給或非預期之輸入(含null、0、負數、小數、超過4294967295、Infinity、'0x10'、包裝物件，以及讀取拋錯之存取器或Proxy陷阱)視為未給而改用預設，即不限層數而窮舉全部層級，預設null
 * @param {Array} [opt.excludeNames=null] 輸入排除之資料夾名稱字串陣列(如['node_modules', '.git'])：名稱完全相同(區分大小寫)之資料夾不走入(含指向資料夾之連結)，同名之檔案照列；決定列舉範圍，給了而非非空字串之陣列同步拋出Error('invalid opt.excludeNames: must be an array of non-empty strings')，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.levelLimit為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Array} 回傳列舉檔案陣列，以「非資料夾即檔」列舉：各項經statSync(跟進連結)判定，不是資料夾者皆列為檔案，故檔案符號連結與懸空連結(statSync失敗者)亦在結果內，指向資料夾之連結(符號連結、junction)不列入亦不走入；若fd不是資料夾(含fd本身為目錄連結)則同步拋出Error(訊息為'invalid fd: must be an existing folder'，不帶輸入值；不存在者code為'ENOENT'，檔案、連結與特殊項目為'ENOTDIR')；讀不到fd或須進入之子資料夾之狀態或內容(如無權限、同時開啟之檔案過多)者，同步拋出訊息為'operation failed (code EPERM)'而code為該系統錯誤碼之Error(不帶路徑)，不當成不存在，亦不回傳不完整之清單；列舉途中消失之項目：種類尚未得知者不列，已得知為子資料夾者只不列其內容，皆不拋錯；有此情形者於回傳前核對清單仍完整：略去之項目其後又出現(如他程式移開後放回)者，同步拋出訊息為'operation failed (code ENOENT)'、code為'ENOENT'之Error，fd本身已不存在或已不是資料夾者拋出上述fd不是資料夾之Error(code為'ENOENT'或'ENOTDIR')，不回傳不完整之清單；名稱無法以字串還原之項目(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者；Node以U+FFFD代替，以該字串取不到狀態)不是消失而照列，種類依上層之列舉，其為須進入之子資料夾者讀不到內容，每次皆同步拋出訊息為'operation failed (code ENOENT)'之Error；路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；讀不到之子項目為fd本身以外者，該Error另有鍵rel為其相對於fd之路徑(各名稱以'/'相接，如'a/b')，可據以指出是哪一個子資料夾
 * @example
 * //need test in nodejs
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let t = '_test_fsGetFilesInFolder'
 *     let fdt = './_test_fsGetFilesInFolder'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let ftpath = (v) => {
 *         // console.log(v, 'v.path', v.path)
 *         let ss = _.split(v.path, t)
 *         // console.log('ss', ss)
 *         let p = ss[1]
 *         p = p.replaceAll('\\', '/')
 *         p = `.${p}`
 *         // console.log('p', p)
 *         v.path = p
 *         return v
 *     }
 *
 *     let ftpaths = (vs) => {
 *         return _.map(_.cloneDeep(vs), ftpath)
 *     }
 *
 *     fsWriteText(`${fdt}/z1.txt`, 'z1')
 *     fsWriteText(`${fdt}/abc/z2.txt`, 'z2')
 *     fsWriteText(`${fdt}/def/ijk/z3.txt`, 'z3')
 *     fsCreateFolder(`${fdt}/mno/pqr`)
 *
 *     let r1 = fsGetFilesInFolder(fdt, { levelLimit: 1 })
 *     console.log('fsGetFilesInFolder(levelLimit=1)', ftpaths(r1))
 *     ms.push({ 'fsGetFilesInFolder(evelLimit=1)': ftpaths(r1) })
 *
 *     let rall = fsGetFilesInFolder(fdt)
 *     console.log('fsGetFilesInFolder(levelLimit=unset)', ftpaths(rall))
 *     ms.push({ 'fsGetFilesInFolder(evelLimit=unset)': ftpaths(rall) })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', JSON.stringify(ms))
 *     return ms
 * }
 * test()
 * // fsGetFilesInFolder(levelLimit=1) [ { level: 1, path: './z1.txt', name: 'z1.txt' } ]
 * // fsGetFilesInFolder(levelLimit=unset) [
 * //   { level: 2, path: './abc/z2.txt', name: 'z2.txt' },
 * //   { level: 3, path: './def/ijk/z3.txt', name: 'z3.txt' },
 * //   { level: 1, path: './z1.txt', name: 'z1.txt' }
 * // ]
 * // ms [{"fsGetFilesInFolder(evelLimit=1)":[{"level":1,"path":"./z1.txt","name":"z1.txt"}]},{"fsGetFilesInFolder(evelLimit=unset)":[{"level":2,"path":"./abc/z2.txt","name":"z2.txt"},{"level":3,"path":"./def/ijk/z3.txt","name":"z3.txt"},{"level":1,"path":"./z1.txt","name":"z1.txt"}]}]
 *
 */
function fsGetFilesInFolder(fd, opt = {}) {

    //check, 第2參數非物件(舊寫法之levelLimit數字等)或第3個引數有給即同步拋出Error(R-LEVEL-LIMIT-02), fd無效者先報fd
    let msgOpt = chkFsLevelOpt(fd, opt, arguments[2])
    if (msgOpt) {
        throw new Error(msgOpt)
    }

    //以Node內建之fs、path注入(不採用呼叫端之opt.fs、opt.path); 只讀opt.levelLimit一次, opt本身轉交為optDbg(debug、funLog由fsTreeFolderCore於levelLimit非預期時才讀, V11)
    let optSnap = pickOpt(opt, ['levelLimit'], []) //opt.levelLimit讀取拋錯之存取器、陷阱視為未給(K3; 第663項)
    let ex = readExcludeNames(opt) //opt.excludeNames(排程第895項B9), 給了而無效即拋錯
    if (ex.err !== null) {
        throw new Error(ex.err)
    }
    return fsGetFilesInFolderCore(fd, { path, fs, levelLimit: optSnap.levelLimit, excludeNames: ex.names === null ? undefined : [...ex.names], optDbg: opt })
}


export default fsGetFilesInFolder
