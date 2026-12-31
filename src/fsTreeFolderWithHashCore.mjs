import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import iseint from './iseint.mjs'
import pmSeries from './pmSeries.mjs'
import { isMissing } from './_fsLink.mjs'
import { entryOf, wantErr, GONE_KEY, HASHED_KEY, SKIP_KEY, LINK_KEY, goneErr, chkGone } from './_fsSafe.mjs'
import fsTreeFolderCore from './fsTreeFolderCore.mjs'
import fsGetFileBasicHashCore from './fsGetFileBasicHashCore.mjs'
import fsGetFolderBasicHashCore from './fsGetFolderBasicHashCore.mjs'
import { fsErrRej } from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import chkHashType from './_chkHashType.mjs'
import chkFsLevelOpt from './_chkFsLevelOpt.mjs'
import { BLOB_HASH_TYPES, isBlobFs } from './_fsBlob.mjs'


/**
 * 後端nodejs列舉指定資料夾下的全部檔案或資料夾，且計算各自HASH值
 *
 * 相對路徑以呼叫當時之工作目錄為準。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsTreeFolderWithHash.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入欲列舉的資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；本參數原為levelLimit(列舉層數，預設1)，現改為設定物件，遷移期給了而非物件者(含舊寫法之數字如1、4294967295，以及陣列、函數、包裝物件、已撤銷之Proxy)reject說明字串'invalid opt: must be an object'(不帶輸入值；fd無效者先報fd)，undefined、null視為未給，第3個引數有給(非undefined，如舊3參數形之opt)亦reject說明字串'invalid arguments: must be fd and opt only'；其餘非一般物件(類別實例等)、相依非自有屬性或讀取拋錯(getter、Proxy之陷阱)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Integer} [opt.levelLimit=null] 輸入列舉層數限制正整數，設定1為列舉資料夾下第一層的檔案或資料夾，須為有效整數且介於1至4294967295(iseint之use:'count'，可為字串型數字)才限定層數；未給或非預期之輸入(含null、0、負數、小數、超過4294967295、Infinity、'0x10'、包裝物件)視為未給而改用預設，即不限層數而窮舉全部層級，預設null
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、readdirSync(讀取串流之createReadStream於用到時才檢查；沒有createReadStream而有openAsBlob者(如瀏覽器內以使用者選入之File為內容之fs)改以openAsBlob所得之Blob分塊計算，雜湊值相同且不需opt.crypto)；串流關閉之表示方式同fsGetFileBasicHashCore('close'事件或closed屬性)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供resolve、basename；缺漏同opt.fs，reject說明字串'invalid opt.path: must be an object providing resolve, basename'
 * @param {Object} opt.crypto 輸入crypto物件，須提供createHash(opt.fs以openAsBlob計算時不需要)；缺漏同opt.fs，reject說明字串'invalid opt.crypto: must be an object providing createHash'
 * @param {String} [opt.type='md5'] 輸入計算HASH方法字串，預設'md5'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be one of crypto.getHashes()'(不帶輸入值)，不改用預設、先於列舉與讀檔(入口檢查，資料夾無檔案時亦檢查)；以openAsBlob計算者之允許集合為'md5'、'sha1'、'sha256'、'sha384'、'sha512'，無效時reject說明字串'invalid opt.type: must be one of …'(列出該集合)
 * @param {Boolean} [opt.forFile=true] 輸入是否針對檔案計算HASH值，預設true
 * @param {Boolean} [opt.forFolder=false] 輸入是否針對資料夾計算HASH值(資料夾之HASH值同fsGetFolderBasicHashCore)，為true時途中消失之資料夾連同其內之項目自結果略去，計算資料夾之HASH值時納入列舉所無之檔案(如計算途中新增)，或未納入列舉所得而回傳前仍存在之檔案者，以code為'ENOENT'之Error失敗，其間已刪除之檔案只自結果略去，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.levelLimit為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，以createReadStream讀取者成功與失敗皆於所讀檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除該資料夾，resolve回傳檔案或資料夾陣列且含HASH值，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如資料夾不存在為'ENOENT'；R-FS-STATEERR-01)：路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是資料夾時reject訊息為'invalid fd: must be an existing folder'之Error，不存在者code為'ENOENT'，檔案、連結與特殊項目為'ENOTDIR'；讀不到該資料夾、須進入之子資料夾或其內之檔案(如無權限、被其他程式獨占、同時開啟之檔案過多)者，reject訊息為'operation failed (code EPERM)'而code為該系統錯誤碼之Error(不帶路徑)，不當成不存在，亦不以不完整之清單為結果；列舉途中消失之項目：種類尚未得知者不列，已得知為子資料夾者只不列其內容，列舉後、計算前消失之檔案(含隨其資料夾消失者)亦自結果略去，皆不reject；有略去者於回傳前核對清單仍完整：略去之項目其後又出現(如他程式移開後放回)者，reject訊息為'operation failed (code ENOENT)'、code為'ENOENT'之Error，該資料夾本身已不存在或已不是資料夾者reject上述不是資料夾之Error(code為'ENOENT'或'ENOTDIR')；計算途中於該資料夾內改名之檔案，新舊名稱可能皆不在結果內(舊名已消失，新名不在先前之列舉內)；指向檔案之連結列為檔案，其雜湊以所指檔案之內容計算，懸空或互相指向之連結無從計算，reject訊息為'invalid fp: must be an existing file'、code為'EINVAL'之Error；名稱無法以字串還原而須計算HASH之檔案，或須進入之子資料夾(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者；Node以U+FFFD代替，以該字串開啟不到)，每次皆reject訊息為'operation failed (code ENOENT)'之Error，須先改名；讀不到之子項目為fd本身以外者，reject之Error另有鍵rel為其相對於fd之路徑(各名稱以'/'相接，如'a/b')，可據以指出是哪一個子資料夾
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
        let dep = fsDepsOpt(opt, ['path', 'fs', 'crypto', GONE_KEY, SKIP_KEY, LINK_KEY])
        let { path, fs, crypto, [GONE_KEY]: onGone, [SKIP_KEY]: funSkip, [LINK_KEY]: followLink = true } = dep //followLink, 指向檔案之連結以其所指檔案計算; 內部呼叫端給false者照舊拒絕(fsSyncFolderCore之目標)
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

        //optDbg, 本函數之opt轉交fsTreeFolderCore作為debug、funLog之來源(R-OPT-VAL-01), 由其於opt.levelLimit非預期時才讀一次(V11), 有效時不讀
        return await core(fd, { path, fs, crypto, type, forFile, forFolder, levelLimit, optDbg: opt, onGone, funSkip, followLink })
    }
    catch (err) {
        //前置檢查之說明字串原樣; 狀態不合、讀不到狀態與系統錯誤(列舉、讀檔)為帶code之Error, 其餘(opt不可讀之Error、注入之fs拋出之任意值)同結果物件之error(R-FS-STATEERR-01)
        return Promise.reject(fsErrRej(err))
    }
}


//core, 列舉並計算HASH; 任何失敗由fsTreeFolderWithHashCore統一轉為reject之值
async function core(fd, { path, fs, crypto, type, forFile, forFolder, levelLimit, optDbg, onGone, funSkip, followLink }) {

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

    //fd, 於呼叫當時定案為絕對路徑(R-FS-CWD-01): 列舉所得之路徑本為絕對, 雜湊之後之核對(chkGone)仍取本資料夾之狀態
    fd = fsPathAbs(fd, path)

    //check
    let e = entryOf(fd, { fs })
    if (e.kind !== 'dir') {
        throw wantErr(e, 'folder', 'invalid fd: must be an existing folder')
    }

    // //check, 改交由fsTreeFolderCore檢核
    // if (levelLimit !== null && ispint(levelLimit)) {
    //     levelLimit = cint(levelLimit)
    //     if (levelLimit < 1) {
    //         levelLimit = 1
    //     }
    // }

    //fpsGone, 列舉與雜湊途中所略去之項目; 內部呼叫端未附回調者於回傳前核對(chkGone)
    let fpsGone = []
    let nGone = 0
    let gone = (fp) => {
        nGone++
        if (onGone) {
            onGone(fp)
        }
        else {
            fpsGone.push(fp)
        }
    }

    //vfps
    let vfps = fsTreeFolderCore(fd, { path, fs, levelLimit, optDbg, [GONE_KEY]: gone, [SKIP_KEY]: funSkip })
    // console.log('vfps', vfps)

    //levelMax, 清單所及之層數; 判準同fsTreeFolderCore之opt.levelLimit(非預期者不限層數)
    let levelMax = iseint(levelLimit, { use: 'count', min: 1 }) ? Number(levelLimit) : Infinity

    //chkHashed, 核對資料夾vfps[i]之雜湊所納入之檔案vsIn與清單內該資料夾之下者相同(雜湊另行列舉該資料夾之全部層級, 兩次列舉之間可能變動): 清單所無者(level超過levelMax者本不列出, 不計)為兩者不符而拋出'ENOENT'; 雜湊所缺者記為略去, 由回傳前之核對判定其為已移除或又出現
    let chkHashed = (i, vsIn) => {
        let { level } = vfps[i]
        let fpsIn = new Set(vsIn.map((v) => v.path))
        let fps = new Set()
        for (let j = i + 1; j < vfps.length && vfps[j].level > level; j++) {
            if (!vfps[j].isFolder) {
                fps.add(vfps[j].path)
            }
        }
        if (vsIn.some((v) => level + v.level <= levelMax && !fps.has(v.path))) {
            throw goneErr()
        }
        for (let fp of fps) {
            if (!fpsIn.has(fp)) {
                gone(fp)
            }
        }
    }

    //add hash, 列舉後、計算前消失之檔案與資料夾(isMissing)自結果略去, 資料夾者連同其內之項目(列舉為先資料夾後其內容, 其內容之level較大); 其間又出現者由回傳前之核對判為清單不完整
    let rs = []
    let levelGone = null //略去中之資料夾之level
    await pmSeries(vfps, async(v, i) => {
        if (levelGone !== null && v.level > levelGone) {
            return
        }
        levelGone = null
        let hash = ''
        let vsIn = null //資料夾之雜湊所納入之檔案
        try {
            if (forFile && !v.isFolder) {
                hash = await fsGetFileBasicHashCore(v.path, { fs, crypto, type, [LINK_KEY]: followLink })
                // console.log('file', v.path, hash)
            }
            if (forFolder && v.isFolder) {
                hash = await fsGetFolderBasicHashCore(v.path, {
                    path,
                    fs,
                    crypto,
                    type,
                    [GONE_KEY]: gone,
                    [HASHED_KEY]: (vs) => {
                        vsIn = vs
                    },
                })
                // console.log('folder', v.path, hash)
            }
        }
        catch (err) {
            //資料夾連結(列出而不走入)之雜湊恆以'ENOTDIR'失敗, 不是消失
            if (!isMissing(err) || (v.isFolder && entryOf(v.path, { fs }).kind === 'link')) {
                throw err
            }
            gone(v.path)
            if (v.isFolder) {
                levelGone = v.level
            }
            return
        }
        if (vsIn !== null) {
            chkHashed(i, vsIn)
        }
        v.hash = hash
        rs.push(v)
    })

    //資料夾已算得雜湊而於其後計算其內檔案時消失者(其內之檔案因而略去)亦自結果略去, 連同其內之項目
    if (forFolder && nGone > 0) {
        levelGone = null
        rs = rs.filter((v) => {
            if (levelGone !== null && v.level > levelGone) {
                return false
            }
            levelGone = null
            if (v.isFolder && entryOf(v.path, { fs }).kind === 'none') {
                gone(v.path)
                levelGone = v.level
                return false
            }
            return true
        })
    }

    //check, 有略去者核對清單仍完整(R-FS-LIST-01規則7)
    chkGone(fd, fpsGone, { fs, path })

    return rs
}


export default fsTreeFolderWithHashCore
