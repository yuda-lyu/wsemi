// import path from 'path'
// import fs from 'fs'
import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import fsIsFolderCore from './fsIsFolderCore.mjs'
import fsCreateFolderCore from './fsCreateFolderCore.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { MSG_COPY_SRC_LINK, MSG_COPY_TAR_LINK, isRedirectDir, kindByLstat, chkCopyTree, detachHardLink } from './_fsLink.mjs'
import { MSG_COPY_OVERLAP, isOverlap } from './_fsOverlap.mjs'


//chkBeforeCopy, 寫入任何項目之前: 來源與目標相同或互相包含回固定訊息(R-FS-OVERLAP-01); 走訪全部來源(R-FS-COPY-LINK-01), 來源任一層含連結、寫入目標之對應路徑含連結(fpTar本身不查)回固定訊息; 將覆寫硬連結檔而fs缺unlinkSync回相依訊息(R-FS-HARDLINK-01); 合格回null; 判定與走訪之錯誤照拋
function chkBeforeCopy(fpSrc, fpTar, { fs, path, join }) {
    if (isOverlap(fpSrc, fpTar, { fs, path })) {
        return MSG_COPY_OVERLAP
    }
    let { link, hardLink } = chkCopyTree(fpSrc, fpTar, { fs, join })
    if (link === 'src') {
        return MSG_COPY_SRC_LINK
    }
    if (link === 'tar') {
        return MSG_COPY_TAR_LINK
    }
    if (hardLink) {
        return chkFsDeps({ fs }, { fs: ['unlinkSync'] })
    }
    return null
}


//guardTar, 每次建資料夾與寫檔之前再核對fpTar以下至該項目(chain為其間之目標資料夾)之各段不是連結(含lstat為資料夾而實際位於他處者, R-FS-REALDIR-01): 檢查之值即使用之值, 事前走訪之後目標內才出現之連結(他行程改動)亦拒收
function guardTar(chain, fp, { fs }) {
    if ([...chain, fp].some((v) => kindByLstat(v, { fs }) === 'link')) {
        throw MSG_COPY_TAR_LINK
    }
}


//isSrcLink, 來源項目為連結(含lstat為資料夾而實際位於他處者)
function isSrcLink(current, fp, { fs }) {
    return current.isSymbolicLink() || (current.isDirectory() && isRedirectDir(fp, { fs }))
}


//fsCopyFolderCoreSync, chain未給(最外層)時先做事前核對; 遞迴時chain為fpTar以下至本層之目標資料夾
function fsCopyFolderCoreSync(fpSrc, fpTar, opt = {}, chain = null) {

    //path, fs
    let path = get(opt, 'path')
    let fs = get(opt, 'fs')

    //複製資料夾
    try {

        //check, 置於try內: 注入之fs之lstatSync可拋錯, 於try外即成同步拋錯
        if (!fsIsFolderCore(fpSrc, { fs })) {
            return {
                error: 'invalid fpSrc: must be an existing folder'
            }
        }

        //事前核對, 先於任何寫入
        if (chain === null) {
            let msg = chkBeforeCopy(fpSrc, fpTar, { fs, path, join: (a, b) => path.resolve(a, b) })
            if (msg) {
                return {
                    error: msg
                }
            }
            chain = []
        }

        fs.readdirSync(fpSrc).forEach(function(file) {

            //fpSrcTemp, fpTarTemp
            let fpSrcTemp = path.resolve(fpSrc, file)
            let fpTarTemp = path.resolve(fpTar, file)

            //current
            let current = fs.lstatSync(fpSrcTemp)

            //proc
            if (isSrcLink(current, fpSrcTemp, { fs })) {

                //事前核對之後才出現之來源連結: 不把連結建到目標
                throw MSG_COPY_SRC_LINK

            }
            else if (current.isDirectory()) {

                guardTar(chain, fpTarTemp, { fs })

                //fsCreateFolderCore
                fsCreateFolderCore(fpTarTemp, { fs })

                //fsCopyFolderCoreSync, 子資料夾之複製失敗須向上傳遞(原丟棄其{ error }, 深層檔案複製失敗仍回成功)
                let rSub = fsCopyFolderCoreSync(fpSrcTemp, fpTarTemp, { path, fs }, [...chain, fpTarTemp])
                if (rSub.error) {
                    throw rSub.error
                }

            }
            else {

                guardTar(chain, fpTarTemp, { fs })

                //fsCreateFolderCore
                fsCreateFolderCore(path.dirname(fpTarTemp), { fs })

                //目標即來源本身者不寫; 硬連結之目標檔先移除再寫
                if (!detachHardLink(fpSrcTemp, fpTarTemp, { fs })) {

                    //copyFileSync
                    fs.copyFileSync(fpSrcTemp, fpTarTemp)

                }

            }

        })

    }
    catch (err) {
        return {
            error: toResultError(err) //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy
        }
    }

    return {
        success: 'done: ' + fpTar
    }
}


async function fsCopyFolderCoreAsync(fpSrc, fpTar, opt = {}) {

    //path, fs
    let path = get(opt, 'path')
    let fs = get(opt, 'fs')

    //check, 注入之fs之lstatSync拋錯時轉為結果物件, 不觸發reject
    try {
        if (!fsIsFolderCore(fpSrc, { fs })) {
            return {
                error: 'invalid fpSrc: must be an existing folder'
            }
        }

        //事前核對, 先於任何寫入
        let msg = chkBeforeCopy(fpSrc, fpTar, { fs, path, join: (a, b) => path.join(a, b) })
        if (msg) {
            return {
                error: msg
            }
        }
    }
    catch (err) {
        return {
            error: toResultError(err)
        }
    }

    //fsCopyFolderCoreAsyncCore, chain為fpTar以下至本層之目標資料夾
    let fsCopyFolderCoreAsyncCore = async (fpSrc, fpTar, chain) => {

        //讀取來源資料夾內容
        let entries = fs.readdirSync(fpSrc)
        // console.log('entries', entries)

        for (let entry of entries) {
            // console.log('entry', entry)

            //fpSrcTemp
            let fpSrcTemp = path.join(fpSrc, entry)
            // console.log('fpSrcTemp', fpSrcTemp)

            //fpTarTemp
            let fpTarTemp = path.join(fpTar, entry)
            // console.log('fpTarTemp', fpTarTemp)

            //current
            let current = fs.lstatSync(fpSrcTemp)
            // console.log('current', current)

            //遍歷
            if (isSrcLink(current, fpSrcTemp, { fs })) {

                //事前核對之後才出現之來源連結: 不把連結建到目標
                throw MSG_COPY_SRC_LINK

            }
            else if (current.isDirectory()) {

                guardTar(chain, fpTarTemp, { fs })

                //fsCreateFolderCore
                fsCreateFolderCore(fpTarTemp, { fs })

                //fsCopyFolderCoreAsyncCore, 遞迴複製子資料夾
                await fsCopyFolderCoreAsyncCore(fpSrcTemp, fpTarTemp, [...chain, fpTarTemp])

            }
            else {

                guardTar(chain, fpTarTemp, { fs })

                //fsCreateFolderCore
                fsCreateFolderCore(path.dirname(fpTarTemp), { fs })

                //目標即來源本身者不寫; 硬連結之目標檔先移除再寫
                if (detachHardLink(fpSrcTemp, fpTarTemp, { fs })) {
                    continue
                }

                //使用串流方式複製檔案
                await new Promise((resolve, reject) => {

                    //streamRead, streanWrite
                    let streamRead = null
                    let streanWrite = null

                    //fail, 任一端出錯即銷毀兩端(pipe不互相關閉, 未銷毀者之fd殘留)
                    let fail = (err) => {
                        try {
                            if (streamRead !== null) {
                                streamRead.destroy()
                            }
                        }
                        catch (e) {}
                        try {
                            if (streanWrite !== null) {
                                streanWrite.destroy()
                            }
                        }
                        catch (e) {}
                        reject(err)
                    }

                    //create, 寫入流之建構子可同步拋錯(如目標路徑含NUL), 此時已建立之讀取流須銷毀
                    try {
                        streamRead = fs.createReadStream(fpSrcTemp)
                        streanWrite = fs.createWriteStream(fpTarTemp)
                    }
                    catch (err) {
                        fail(err)
                        return
                    }

                    //on
                    streamRead.on('error', fail)
                    streanWrite.on('error', fail)
                    streanWrite.on('finish', resolve)

                    //pipe
                    streamRead.pipe(streanWrite)

                })

            }

        }

    }

    //fsCopyFolderCoreAsyncCore
    let r = null
    await fsCopyFolderCoreAsyncCore(fpSrc, fpTar, [])
        .then(() => {
            r = {
                success: 'done: ' + fpTar
            }
        })
        .catch((err) => {
            r = {
                error: toResultError(err) //Error或非空字串原樣, 其餘(如串流以null出錯)轉字串, 恆為truthy
            }
        })

    return r
}


/**
 * 後端nodejs複製資料夾
 *
 * 寫入任何項目之前先以實際路徑(opt.fs.realpathSync.native，未提供native者用realpathSync；目標尚不存在者取其最近之既存上層)判定來源與目標：兩者相同或互相包含(含經連結、大小寫不同寫法等到達)回傳error說明字串'invalid fpTar: must not be the same as, inside, or contain fpSrc'(不帶輸入值)，不寫入任何項目；判定所需之讀取出錯(路徑不存在除外；上層資料夾屬性不可讀者改以實際路徑字串比對)即回傳該錯誤
 * 寫入任何項目之前先走訪全部來源：來源任一層含連結(以opt.fs.lstatSync判定，符號連結、Windows之junction)回傳error說明字串'invalid fpSrc: must not contain a link'；寫入目標之對應路徑(目標資料夾fpTar本身除外)任一段為連結回傳error說明字串'invalid copy target: must not be or cross a link inside fpTar'；兩者皆不寫入任何項目，且不把連結建到目標。複製期間每次建資料夾與寫檔前再核對一次，此時才發現者亦回上述訊息(已寫入之項目保留)。fpTar本身(使用者指定之路徑)為連結者允許；fpSrc本身為連結者視為非資料夾
 * 覆寫既存目標檔之前以dev與ino({ bigint: true })比對來源與目標，兩者為同一檔(不論連結數，含目標經不同路徑到達來源本身者)時不寫入，視為已同步；注入之opt.fs取不到ino(未回傳或為0)者無法判定，照常覆寫；忽略{ bigint: true }而回Number識別碼者照樣比對(超過2^53之識別碼可能使不同檔被視為同一檔，結果為不寫入)。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫
 * 覆寫目標內連結數(nlink)大於1之檔案(硬連結)時，先移除該目標路徑再寫入：其他硬連結之內容與屬性不變，該目標檔成為新檔(檔案識別碼、建立時間、權限、擁有者與ACL依新檔，唯讀屬性不保留舊值；原唯讀者亦被取代)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFolderCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源資料夾路徑字串
 * @param {String} fpTar 輸入目的資料夾路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync、readdirSync、realpathSync(有native者用之；不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤)，useSync為true另需copyFileSync，為false另需createReadStream、createWriteStream(依內容另用mkdirSync；覆寫硬連結檔時另用unlinkSync，事前走訪發現須覆寫硬連結檔而缺少者於寫入前回報)。lstatSync亦用於寫入目標之對應路徑，不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤(同Node)，其他錯誤視為無法判定而失敗；覆寫既存目標檔時以第2參數{ bigint: true }取得來源與目標之dev與ino；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值，useSync=false時以Promise resolve，不reject)
 * @param {Object} opt.path 輸入path物件，須提供dirname，useSync為true另需resolve，為false另需join；缺漏同opt.fs，回傳error為說明字串'invalid opt.path: must be an object providing …'
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步函數布林值，預設true
 * @returns {Object|Promise} 若useSync=true回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，若useSync=false則回傳Promise，resolve回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，不觸發reject，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；來源不是資料夾時error為說明字串'invalid fpSrc: must be an existing folder'；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path等屬性)；成功訊息'done: <fpTar>'維持
 * @example
 * need test in nodejs.
 *
 * //see fsCopyFolder
 *
 */
function fsCopyFolderCore(fpSrc, fpTar, opt = {}) {

    //useSync, 先讀以決定失敗時之回傳形式; opt本身或其屬性不可讀時視為預設true
    let useSync = null
    try {
        useSync = get(opt, 'useSync', '')
    }
    catch (err) {}
    if (!isbol(useSync)) {
        useSync = true
    }

    //path, fs, 讀取opt置於try內: opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時get拋出, 轉為結果物件而不同步拋出(useSync=false時以Promise resolve)
    let path = null
    let fs = null
    try {
        path = get(opt, 'path')
        fs = get(opt, 'fs')
    }
    catch (err) {
        let rErr = {
            error: toResultError(err), //Error原樣, 其餘轉字串, 恆為truthy
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgPath = chkFsPath(fpSrc, 'fpSrc') || chkFsPath(fpTar, 'fpTar')
    if (msgPath) {
        let rErr = {
            error: msgPath,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立; 同步用copyFileSync與path.resolve, 非同步用串流與path.join(符號連結之readlinkSync、symlinkSync僅遇連結才用, 不列必要)
    let msgDeps = chkFsDeps({ fs, path }, {
        fs: useSync ? ['statSync', 'lstatSync', 'readdirSync', 'copyFileSync', 'realpathSync'] : ['statSync', 'lstatSync', 'readdirSync', 'createReadStream', 'createWriteStream', 'realpathSync'],
        path: useSync ? ['dirname', 'resolve'] : ['dirname', 'join'],
    })
    if (msgDeps) {
        let rErr = {
            error: msgDeps,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    let r = ''
    if (useSync) {
        r = fsCopyFolderCoreSync(fpSrc, fpTar, { path, fs })
    }
    else {
        r = fsCopyFolderCoreAsync(fpSrc, fpTar, { path, fs })
    }

    return r
}


export default fsCopyFolderCore
