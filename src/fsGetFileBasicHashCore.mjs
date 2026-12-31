import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import { fsErrRej } from './_toResultError.mjs'
import { entryOf, wantErr, LINK_KEY } from './_fsSafe.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import chkHashType from './_chkHashType.mjs'
import { BLOB_HASH_TYPES, isBlobFs, openBlob } from './_fsBlob.mjs'
import { watchClose, destroyStream, genSettle } from './_fsStreamDone.mjs'
import getFileBasicHash from './getFileBasicHash.mjs'


/**
 * 後端nodejs計算檔案HASH值
 *
 * 給了opt.path(提供resolve)者，相對路徑以呼叫當時之工作目錄為準，交給opt.fs者為絕對路徑；未給者照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetFileBasicHash.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync(讀取串流之createReadStream於用到時才檢查；沒有createReadStream而有openAsBlob者(如瀏覽器內以使用者選入之File為內容之fs)改以openAsBlob所得之Blob分塊計算，雜湊值相同且不需opt.crypto)；createReadStream所回串流須於檔案關閉後發出'close'，或以布林值之closed屬性表示是否已關閉；兩者皆無者無從得知何時關閉，於讀畢或出錯後等滿5秒才落定(R-FS-STREAM-DONE-01)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，reject說明字串'invalid opt.fs: must be an object providing statSync, lstatSync'(不帶輸入值)
 * @param {Object} opt.crypto 輸入crypto物件，須提供createHash(opt.fs以openAsBlob計算時不需要)；缺漏同opt.fs，reject說明字串'invalid opt.crypto: must be an object providing createHash'
 * @param {String} [opt.type='sha512'] 輸入計算HASH方法字串，預設'sha512'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be one of crypto.getHashes()'(不帶輸入值)，不改用預設、先於讀檔(入口檢查)；以openAsBlob計算者之允許集合為'md5'、'sha1'、'sha256'、'sha384'、'sha512'，無效時reject說明字串'invalid opt.type: must be one of …'(列出該集合)
 * @param {Object} [opt.path] 選配之path物件，只用於把相對路徑轉為絕對路徑(須提供resolve，另讀sep)，見上；未給或不提供resolve者不轉換
 * @returns {Promise} 回傳Promise，以createReadStream讀取者成功與失敗皆於檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除該檔案或其所在之資料夾，resolve回傳檔案HASH值，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如檔案不存在為'ENOENT'；R-FS-STATEERR-01)：路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；路徑不是檔案(連結不算檔案)時reject訊息為'invalid fp: must be an existing file'之Error，不存在者code為'ENOENT'、資料夾為'EISDIR'、連結與特殊項目(裝置、具名管道等)為'EINVAL'；讀不到路徑之狀態(如無權限、開啟之檔案過多)者不當成不存在，不開啟檔案，與讀檔失敗同為訊息'operation failed (code EPERM)'而code為該系統錯誤碼之Error(R-FS-STATE-01，不帶路徑)
 * @example
 * need test in nodejs.
 *
 * //see fsGetFileBasicHash
 *
 */
function fsGetFileBasicHashCore(fp, opt = {}) {

    //pm
    let pm = genPm()

    //input, 讀取流; settle, 讀取流關閉後才落定(R-FS-STREAM-DONE-01), 只取最先之結果
    let input = null
    let settle = genSettle()

    //fail, 銷毀讀取流(尚未建立者略過), 其關閉後reject(系統錯誤為帶code之Error, R-FS-STATEERR-01); 先settle才銷毀, 銷毀所引起之錯誤不取代真正之原因
    let fail = (err) => {
        settle(input, pm.reject, fsErrRej(err)) //注入之crypto、fs可拋出任意值, 其所產stream亦可以非Error之值結束, 不可直接err.toString()(監聽器內再拋即成未捕捉例外且pm永不settle); 原生錯誤改固定詞彙加錯誤碼並保留code(不帶路徑)
        destroyStream(input)
    }

    //stream無法被try catch, 此處是攔截stream以外錯誤; 讀取opt與前置檢查亦置於try內(opt之一般鍵之getter可拋錯, 注入之fs之lstatSync可拋出任意值, 本函數非async, 於try外拋出即成同步拋錯)
    try {

        //fs, path, crypto
        let dep = fsDepsOpt(opt, ['fs', 'path', 'crypto', LINK_KEY])
        let { fs, path, crypto } = dep
        opt = dep.opt //非一般物件之opt各鍵視為未給(R-FS-DEPS-01規則7)

        //type, 未給(undefined、null)取預設, 給了須通過檢核(安全相關opt, 無效即拒絕不改用預設, 見下)
        let type = get(opt, 'type')

        //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
        let msgFp = chkFsPath(fp, 'fp')
        if (msgFp) {
            pm.reject(msgFp)
            return pm
        }

        //useBlob, 注入之fs沒有createReadStream而有openAsBlob者以Blob計算(見_fsBlob), 不需crypto
        let useBlob = isBlobFs(fs)

        //check, 注入之fs、crypto缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷, 以說明字串reject(不帶輸入值)
        let msgDeps = chkFsDeps({ fs, crypto }, useBlob ? { fs: ['statSync', 'lstatSync'] } : { fs: ['statSync', 'lstatSync'], crypto: ['createHash'] })
        if (msgDeps) {
            pm.reject(msgDeps)
            return pm
        }

        //check, 雜湊演算法(安全相關opt, W-08): 給了而無效即拒絕, 先於讀檔; 允許集合為注入之crypto.getHashes(), 以Blob計算者為固定集合
        let msgType = chkHashType(type, useBlob ? { list: BLOB_HASH_TYPES } : { crypto })
        if (msgType) {
            pm.reject(msgType)
            return pm
        }
        if (type === undefined || type === null) {
            type = 'sha512'
        }

        //fp, 給了path者於呼叫當時定案為絕對路徑(R-FS-CWD-01), 開檔在其後
        fp = fsPathAbs(fp, path)

        //check, 一次取得種類, 讀不到狀態者不當成不存在(R-FS-STATE-01)
        let ent = entryOf(fp, { fs, followLink: dep[LINK_KEY] === true })
        if (ent.kind !== 'file') {
            pm.reject(fsErrRej(wantErr(ent, 'file', 'invalid fp: must be an existing file')))
            return pm
        }

        //useBlob, 開檔與讀取失敗之拒絕值同串流途徑
        if (useBlob) {
            openBlob(fp, fs)
                .then((b) => getFileBasicHash(b, { type }))
                .then(pm.resolve)
                .catch((err) => pm.reject(fsErrRej(err)))
            return pm
        }

        //createHash
        let hash = crypto.createHash(type)

        //createReadStream
        input = watchClose(fs.createReadStream(fp))

        //readable, 監聽器內之read、update、digest(注入之fs、crypto)可拋出任意值, 未保護即成未捕捉例外且pm不settle(或於後續readable以出錯後之雜湊resolve), 故包try並銷毀串流
        //  read取得null即已讀畢, 此時檔案仍開著: 於此即回報者, 呼叫端隨即改名所在之資料夾時Windows得EPERM
        input.on('readable', () => {
            try {
                let data = input.read()
                if (data) {
                    hash.update(data)
                }
                else {
                    settle(input, pm.resolve, hash.digest('hex'))
                }
            }
            catch (err) {
                fail(err)
            }
        })

        //end, 注入之串流可為讀畢不自行關閉者(autoDestroy:false), 故於此銷毀
        input.on('end', () => {
            destroyStream(input)
        })

        //error
        input.on('error', fail)

    }
    catch (err) {
        fail(err)
    }

    return pm
}


export default fsGetFileBasicHashCore
