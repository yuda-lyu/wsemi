import path from 'path'
import fs from 'fs'
import fsTreeFolderCore from './fsTreeFolderCore.mjs'
import chkFsLevelOpt from './_chkFsLevelOpt.mjs'
import pickOpt from './_pickOpt.mjs'


/**
 * 後端nodejs列舉指定資料夾下的全部檔案或資料夾
 *
 * 非Windows之系統上，fd於連結之後接'..'者(如'link/../a')以作業系統實際到達之資料夾為準，回傳之path為其實際位置下之路徑
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsTreeFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲列舉的資料夾字串，須為實體資料夾：fd本身為連結(符號連結、junction、掛載點型目錄連結)者不跟進，不論其所指為何皆同步拋出Error(訊息為'invalid fd: must be an existing folder')；要列舉連結所指之資料夾者，先以fsRealPath取其真實路徑再傳入：fsTreeFolder(fsRealPath(fd))，回傳各項之path以該真實路徑起算(fsRealPath於無法取得時回傳null，傳入即因路徑無效而拋錯)
 * @param {Object} [opt={}] 輸入設定物件，預設{}；本參數原為levelLimit(列舉層數，預設1)，現改為設定物件，遷移期給了而非物件者(含舊寫法之數字如1、4294967295，以及陣列、函數、包裝物件)同步拋出Error(訊息為'invalid opt: must be an object'，不帶輸入值；fd無效者先報fd)，undefined、null視為未給，第3個引數有給(非undefined，如舊3參數形之opt)亦同步拋出Error(訊息為'invalid arguments: must be fd and opt only')；fs、path固定使用Node內建(opt.fs、opt.path不採用)
 * @param {Integer} [opt.levelLimit=null] 輸入列舉層數限制正整數，設定1為列舉資料夾下第一層的檔案或資料夾，須為有效整數且介於1至4294967295(iseint之use:'count'，可為字串型數字)才限定層數；未給或非預期之輸入(含null、0、負數、小數、超過4294967295、Infinity、'0x10'、包裝物件，以及讀取拋錯之存取器或Proxy陷阱)視為未給而改用預設，即不限層數而窮舉全部層級，預設null
 * @param {Boolean} [opt.useLinkKind=false] 輸入是否於每個列舉項目附加連結種類欄位linkKind布林值，只有原始true生效，未給以外之非布林值視為未給(opt.debug為true時警告)，預設false(回傳與不給時逐值相同，項目不含linkKind鍵)；linkKind之值：'none'為非連結(一般檔案與實體資料夾)，'folder'為指向資料夾之目錄連結(Windows之junction、指向磁碟區GUID路徑之掛載點型junction、符號連結；列出而不走入)，'file'為指向非資料夾之檔案連結，'dangling'為指向之目標不存在之懸空連結(含目標已刪除之掛載點型junction)；目標是否存在判不出者(如無權限)歸'file'(同其isFolder為false；opt.useLinkKindUnknown為true者改歸'unknown')；開啟時每個項目另取一次lstatSync，取不到者另讀上層列舉判定
 * @param {Boolean} [opt.useLinkKindUnknown=false] 輸入opt.useLinkKind為true時，「是連結但目標是否存在判不出」(statSync之錯誤碼不是ENOENT、ENOTDIR、ELOOP，如無權限之EPERM)之項目其linkKind是否改報'unknown'布林值，只有原始true生效，未給以外之非布林值視為未給(opt.debug為true時警告)，預設false(歸'file')；useLinkKind未開啟時本參數不作用
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.levelLimit、opt.useLinkKind或opt.useLinkKindUnknown為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Array} 回傳列舉檔案或資料夾陣列(名稱無法以字串如實表示之項目亦列出而不拋錯，如Linux之非UTF-8檔名、Windows之含孤立代理碼元之檔名：其name與path為取代後之文字，以該path開不到該項目)，若fd不是資料夾則同步拋出Error(訊息為'invalid fd: must be an existing folder'，不帶輸入值；不存在者code為'ENOENT'，檔案、連結與特殊項目為'ENOTDIR')；讀不到fd或須進入之子資料夾之狀態或內容(如無權限、同時開啟之檔案過多)者，同步拋出訊息為'operation failed (code EPERM)'而code為該系統錯誤碼之Error(不帶路徑)，不當成不存在，亦不回傳不完整之清單；列舉途中消失之項目：種類尚未得知者不列，已得知為子資料夾者只不列其內容，皆不拋錯；有此情形者於回傳前核對清單仍完整：略去之項目其後又出現(如他程式移開後放回)者，同步拋出訊息為'operation failed (code ENOENT)'、code為'ENOENT'之Error，fd本身已不存在或已不是資料夾者拋出上述fd不是資料夾之Error(code為'ENOENT'或'ENOTDIR')，不回傳不完整之清單；名稱無法以字串還原之項目(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者；Node以U+FFFD代替，以該字串取不到狀態)不是消失而照列，種類依上層之列舉，其為須進入之子資料夾者讀不到內容，每次皆同步拋出訊息為'operation failed (code ENOENT)'之Error；路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；連結之列法：目錄連結(含junction、掛載點型junction與指向資料夾之符號連結)列為資料夾(isFolder為true)但不走入其內容，指向檔案之連結與懸空連結(指向之目標不存在)列為檔案(isFolder為false)，目標已刪除之掛載點型junction亦同列為檔案；欲區分連結與否者用opt.useLinkKind；讀不到之子項目為fd本身以外者，該Error另有鍵rel為其相對於fd之路徑(各名稱以'/'相接，如'a/b')，可據以指出是哪一個子資料夾
 * @example
 * //need test in nodejs
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let t = '_test_fsTreeFolder'
 *     let fdt = './_test_fsTreeFolder'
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
 *     let r1 = fsTreeFolder(fdt, { levelLimit: 1 })
 *     console.log('fsTreeFolder(levelLimit=1)', ftpaths(r1))
 *     ms.push({ 'fsTreeFolder(evelLimit=1)': ftpaths(r1) })
 *
 *     let rall = fsTreeFolder(fdt)
 *     console.log('fsTreeFolder(levelLimit=unset)', ftpaths(rall))
 *     ms.push({ 'fsTreeFolder(evelLimit=unset)': ftpaths(rall) })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', JSON.stringify(ms))
 *     return ms
 * }
 * test()
 * // fsTreeFolder(levelLimit=1) [
 * //   { isFolder: true, level: 1, path: './abc', name: 'abc' },
 * //   { isFolder: true, level: 1, path: './def', name: 'def' },
 * //   { isFolder: true, level: 1, path: './mno', name: 'mno' },
 * //   { isFolder: false, level: 1, path: './z1.txt', name: 'z1.txt' }
 * // ]
 * // fsTreeFolder(levelLimit=unset) [
 * //   { isFolder: true, level: 1, path: './abc', name: 'abc' },
 * //   { isFolder: false, level: 2, path: './abc/z2.txt', name: 'z2.txt' },
 * //   { isFolder: true, level: 1, path: './def', name: 'def' },
 * //   { isFolder: true, level: 2, path: './def/ijk', name: 'ijk' },
 * //   {
 * //     isFolder: false,
 * //     level: 3,
 * //     path: './def/ijk/z3.txt',
 * //     name: 'z3.txt'
 * //   },
 * //   { isFolder: true, level: 1, path: './mno', name: 'mno' },
 * //   { isFolder: true, level: 2, path: './mno/pqr', name: 'pqr' },
 * //   { isFolder: false, level: 1, path: './z1.txt', name: 'z1.txt' }
 * // ]
 * // ms [{"fsTreeFolder(evelLimit=1)":[{"isFolder":true,"level":1,"path":"./abc","name":"abc"},{"isFolder":true,"level":1,"path":"./def","name":"def"},{"isFolder":true,"level":1,"path":"./mno","name":"mno"},{"isFolder":false,"level":1,"path":"./z1.txt","name":"z1.txt"}]},{"fsTreeFolder(evelLimit=unset)":[{"isFolder":true,"level":1,"path":"./abc","name":"abc"},{"isFolder":false,"level":2,"path":"./abc/z2.txt","name":"z2.txt"},{"isFolder":true,"level":1,"path":"./def","name":"def"},{"isFolder":true,"level":2,"path":"./def/ijk","name":"ijk"},{"isFolder":false,"level":3,"path":"./def/ijk/z3.txt","name":"z3.txt"},{"isFolder":true,"level":1,"path":"./mno","name":"mno"},{"isFolder":true,"level":2,"path":"./mno/pqr","name":"pqr"},{"isFolder":false,"level":1,"path":"./z1.txt","name":"z1.txt"}]}]
 *
 */
function fsTreeFolder(fd, opt = {}) {

    //check, 第2參數非物件(舊寫法之levelLimit數字等)或第3個引數有給即同步拋出Error(R-LEVEL-LIMIT-02), fd無效者先報fd
    let msgOpt = chkFsLevelOpt(fd, opt, arguments[2])
    if (msgOpt) {
        throw new Error(msgOpt)
    }

    //以Node內建之fs、path注入(不採用呼叫端之opt.fs、opt.path); opt.levelLimit、opt.useLinkKind、opt.useLinkKindUnknown各讀一次(讀取拋錯之存取器、陷阱視為未給, K3; 第663項), opt本身轉交為optDbg(debug、funLog由fsTreeFolderCore於該三鍵非預期時才讀, V11)
    let optSnap = pickOpt(opt, ['levelLimit', 'useLinkKind', 'useLinkKindUnknown'], [])
    return fsTreeFolderCore(fd, { path, fs, levelLimit: optSnap.levelLimit, useLinkKind: optSnap.useLinkKind, useLinkKindUnknown: optSnap.useLinkKindUnknown, optDbg: opt })
}


export default fsTreeFolder
