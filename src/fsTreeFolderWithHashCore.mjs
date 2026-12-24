import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import pmSeries from './pmSeries.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import fsTreeFolderCore from './fsTreeFolderCore.mjs'
import fsGetFileBasicHashCore from './fsGetFileBasicHashCore.mjs'
import fsGetFolderBasicHashCore from './fsGetFolderBasicHashCore.mjs'
import fsErrMsg from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import chkHashType from './_chkHashType.mjs'
import chkFsLevelOpt from './_chkFsLevelOpt.mjs'
import { BLOB_HASH_TYPES, isBlobFs } from './_fsBlob.mjs'


/**
 * 後端nodejs列舉指定資料夾下的全部檔案或資料夾，且計算各自HASH值
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsTreeFolderWithHashCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲列舉的資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；本參數原為levelLimit(列舉層數，預設1)，現改為設定物件，遷移期給了而非物件者(含舊寫法之數字如1、4294967295，以及陣列、函數、包裝物件、已撤銷之Proxy)reject說明字串'invalid opt: must be an object'(不帶輸入值；fd無效者先報fd)，undefined、null視為未給，第3個引數有給(非undefined，如舊3參數形之opt)亦reject說明字串'invalid arguments: must be fd and opt only'；其餘非一般物件(類別實例等)、相依非自有屬性或讀取拋錯(getter、Proxy之陷阱)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Integer} [opt.levelLimit=null] 輸入列舉層數限制正整數，設定1為列舉資料夾下第一層的檔案或資料夾，須為有效整數且介於1至4294967295(iseint之use:'count'，可為字串型數字)才限定層數；未給或非預期之輸入(含null、0、負數、小數、超過4294967295、Infinity、'0x10'、包裝物件)視為未給而改用預設，即不限層數而窮舉全部層級，預設null
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、readdirSync(讀取串流之createReadStream於用到時才檢查；沒有createReadStream而有openAsBlob者(如瀏覽器內以使用者選入之File為內容之fs)改以openAsBlob所得之Blob分塊計算，雜湊值相同且不需opt.crypto)；串流關閉之表示方式同fsGetFileBasicHashCore('close'事件或closed屬性)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供resolve、basename；缺漏同opt.fs，reject說明字串'invalid opt.path: must be an object providing resolve, basename'
 * @param {Object} opt.crypto 輸入crypto物件，須提供createHash(opt.fs以openAsBlob計算時不需要)；缺漏同opt.fs，reject說明字串'invalid opt.crypto: must be an object providing createHash'
 * @param {String} [opt.type='md5'] 輸入計算HASH方法字串，預設'md5'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be one of crypto.getHashes()'(不帶輸入值)，不改用預設、先於列舉與讀檔(入口檢查，資料夾無檔案時亦檢查)；以openAsBlob計算者之允許集合為'md5'、'sha1'、'sha256'、'sha384'、'sha512'，無效時reject說明字串'invalid opt.type: must be one of …'(列出該集合)
 * @param {Boolean} [opt.forFile=true] 輸入是否針對檔案計算HASH值，預設true
 * @param {Boolean} [opt.forFolder=false] 輸入是否針對資料夾計算HASH值(資料夾之HASH值同fsGetFolderBasicHashCore)，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.levelLimit為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，以createReadStream讀取者成功與失敗皆於所讀檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除該資料夾，resolve回傳檔案或資料夾陣列且含HASH值，reject回傳錯誤訊息字串，路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是資料夾時reject說明字串'invalid fd: must be an existing folder'；Node原生錯誤(列舉、讀檔失敗等)之訊息帶出路徑，改為固定詞彙加錯誤碼'operation failed (code ENOENT)'
 * @example
 * //need test in nodejs
 *
 * //see fsTreeFolderWithHash
 *
 */
async function fsTreeFolderWithHashCore(fd, opt = {}) {
    try {

        //check, 第2參數之遷移期檢查(R-LEVEL-LIMIT-02): 給了而非物件(舊寫法之levelLimit數字等)即reject說明字串, fd無效者先報fd, 先於讀取opt之鍵
        let msgOpt = chkFsLevelOpt(fd, opt, arguments[2])
        if (msgOpt) {
            return Promise.reject(msgOpt)
        }

        //path, fs, crypto, 非一般物件之opt與讀取拋錯皆視為未給(R-FS-DEPS-01規則7)
        let dep = fsDepsOpt(opt, ['path', 'fs', 'crypto'])
        let { path, fs, crypto } = dep
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)

        //type, 未給(undefined、null)取預設, 給了須通過檢核(安全相關opt, 無效即拒絕不改用預設, 見core)
        let type = get(opt, 'type')

        //forFile
        let forFile = get(opt, 'forFile', null)
        if (!isbol(forFile)) {
            forFile = true
        }

        //forFolder
        let forFolder = get(opt, 'forFolder', null)
        if (!isbol(forFolder)) {
            forFolder = false
        }

        //levelLimit, 原樣轉交fsTreeFolderCore判定(單一擁有者)
        let levelLimit = get(opt, 'levelLimit')

        //strictSub, 內部選項(不列於文件), 原樣轉交fsTreeFolderCore: 據以刪除與寫入之呼叫端(fsSyncFolderCore)才給true(外審sol #01)
        let strictSub = get(opt, 'strictSub') === true

        //optDbg, 本函數之opt轉交fsTreeFolderCore作為debug、funLog之來源(R-OPT-VAL-01), 由其於opt.levelLimit非預期時才讀一次(V11), 有效時不讀
        return await core(fd, { path, fs, crypto, type, forFile, forFolder, levelLimit, strictSub, optDbg: opt })
    }
    catch (err) {
        //opt不可讀之Error、前置檢查之字串、fsTreeFolderCore之readdirSync(EPERM等)Error、注入之fs拋出之任意值, 一律轉字串; 已為字串者原樣
        return Promise.reject(fsErrMsg(err))
    }
}


//core, 列舉並計算HASH; 任何失敗由fsTreeFolderWithHashCore統一轉字串reject
async function core(fd, { path, fs, crypto, type, forFile, forFolder, levelLimit, strictSub, optDbg }) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFd = chkFsPath(fd, 'fd')
    if (msgFd) {
        return Promise.reject(msgFd)
    }

    //useBlob, 注入之fs沒有createReadStream而有openAsBlob者以Blob計算(見_fsBlob), 不需crypto
    let useBlob = isBlobFs(fs)

    //check, 注入之fs、path、crypto缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷, 以說明字串reject(不帶輸入值)
    let msgDeps = chkFsDeps({ fs, path, crypto }, useBlob ? { fs: ['statSync', 'lstatSync', 'readdirSync'], path: ['resolve', 'basename'] } : { fs: ['statSync', 'lstatSync', 'readdirSync'], path: ['resolve', 'basename'], crypto: ['createHash'] })
    if (msgDeps) {
        return Promise.reject(msgDeps)
    }

    //check, 雜湊演算法(安全相關opt, W-08): 給了而無效即拒絕, 先於列舉與讀檔(資料夾無檔案時亦檢查); 允許集合為注入之crypto.getHashes(), 以Blob計算者為固定集合
    let msgType = chkHashType(type, useBlob ? { list: BLOB_HASH_TYPES } : { crypto })
    if (msgType) {
        return Promise.reject(msgType)
    }
    if (type === undefined || type === null) {
        type = 'md5'
    }

    //check
    if (!fsIsFolderCore(fd, { fs })) {
        return Promise.reject('invalid fd: must be an existing folder')
    }

    // //check, 改交由fsTreeFolderCore檢核
    // if (levelLimit !== null && ispint(levelLimit)) {
    //     levelLimit = cint(levelLimit)
    //     if (levelLimit < 1) {
    //         levelLimit = 1
    //     }
    // }

    //vfps
    let vfps = fsTreeFolderCore(fd, { path, fs, levelLimit, strictSub, optDbg })
    // console.log('vfps', vfps)

    //add hash
    vfps = await pmSeries(vfps, async(v) => {
        let hash = ''
        if (forFile && !v.isFolder) {
            hash = await fsGetFileBasicHashCore(v.path, { fs, crypto, type })
            // console.log('file', v.path, hash)
        }
        if (forFolder && v.isFolder) {
            hash = await fsGetFolderBasicHashCore(v.path, { path, fs, crypto, type })
            // console.log('folder', v.path, hash)
        }
        v.hash = hash
        return v
    })

    return vfps
}


export default fsTreeFolderWithHashCore
