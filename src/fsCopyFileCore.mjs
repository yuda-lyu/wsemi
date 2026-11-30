import get from 'lodash-es/get.js'
import isbol from './isbol.mjs'
import fsIsFileCore from './fsIsFileCore.mjs'
import fsCreateFolderCore from './fsCreateFolderCore.mjs'
import toResultError from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { isSameFileFollow, detachHardLink, isProtectedFilePath, isLocalPipeOut } from './_fsLink.mjs'


function fsCopyFileCoreSync(fpSrc, fpTar, opt = {}) {

    //path, fs
    let path = get(opt, 'path')
    let fs = get(opt, 'fs')

    //複製檔案
    try {

        //check, 置於try內: 注入之fs之lstatSync可拋錯, 於try外即成同步拋錯
        if (!fsIsFileCore(fpSrc, { fs })) {
            return {
                error: 'invalid fpSrc: must be an existing file'
            }
        }

        //目標即來源本身者不寫(R-FS-SAMEFILE-01); 目標為他檔之硬連結(連結數大於1)者先移除該名稱再寫(R-FS-HARDLINK-01), 其他名稱之內容不變
        if (!isSameFileFollow(fpSrc, fpTar, { fs }) && !detachHardLink(fpSrc, fpTar, { fs })) {

            //fsCreateFolderCore
            fsCreateFolderCore(path.dirname(fpTar), { fs })

            //copyFileSync
            fs.copyFileSync(fpSrc, fpTar)

        }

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


async function fsCopyFileCoreAsync(fpSrc, fpTar, opt = {}) {

    //path, fs
    let path = get(opt, 'path')
    let fs = get(opt, 'fs')

    //fsCopyFileCoreAsyncCore
    let fsCopyFileCoreAsyncCore = async (fpSrc, fpTar) => {

        //check, 置於async內: 注入之fs之lstatSync拋錯時轉為結果物件, 不觸發reject
        if (!fsIsFileCore(fpSrc, { fs })) {
            return 'invalid fpSrc: must be an existing file'
        }

        //目標即來源本身者不寫(R-FS-SAMEFILE-01): 寫入串流開檔即截空目標; 目標為他檔之硬連結者先移除該名稱再寫(R-FS-HARDLINK-01)
        if (isSameFileFollow(fpSrc, fpTar, { fs }) || detachHardLink(fpSrc, fpTar, { fs })) {
            return ''
        }

        //fsCreateFolderCore
        fsCreateFolderCore(path.dirname(fpTar), { fs })

        //使用串流方式複製檔案
        await new Promise((resolve, reject) => {

            //streamRead, streanWrite
            let streamRead = null
            let streanWrite = null

            //fail, 任一端出錯即銷毀兩端: pipe不會於來源出錯時關閉目的端、亦不會於目的端出錯時關閉來源, 未銷毀者之fd殘留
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

            //create, 寫入流之建構子可同步拋錯(如fpTar含NUL), 此時已建立之讀取流須銷毀
            try {
                streamRead = fs.createReadStream(fpSrc)
                streanWrite = fs.createWriteStream(fpTar)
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

    //fsCopyFileCoreAsyncCore
    let r = null
    await fsCopyFileCoreAsyncCore(fpSrc, fpTar)
        .then((msgErr) => {
            if (msgErr) {
                r = {
                    error: msgErr
                }
                return
            }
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
 * 後端nodejs複製檔案
 *
 * 目標與來源為同一檔(兩路徑字串相同，或跟進連結後以dev與ino({ bigint: true })相同；含目標經連結、硬連結或其他寫法到達來源者)時回成功而不寫入；注入之opt.fs之statSync對不存在之路徑須拋出code為'ENOENT'或'ENOTDIR'之錯誤(同Node)，判定之其他錯誤即回該錯誤；取不到ino(未回傳或為0)者只能判定字串相同之情形，其餘照常覆寫；忽略{ bigint: true }而回Number識別碼者照樣比對(超過2^53之識別碼可能使不同檔被視為同一檔，結果為不寫入)；Windows具名管道不取狀態。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫
 *
 * 目標已存在且為他檔之硬連結(lstatSync之nlink大於1，非連結、非資料夾，與來源非同一檔)時，先移除目標此一名稱(unlinkSync，用到時才檢查)再寫入新檔(R-FS-HARDLINK-01)：其他硬連結之內容與屬性不變，目標成為新檔(識別碼、建立時間、權限、唯讀屬性為新檔者)；缺unlinkSync回傳error說明字串'invalid opt.fs: must be an object providing unlinkSync'而不寫入。目標本身為符號連結者照舊經連結寫入其指向(目標為呼叫端給定之路徑)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsCopyFileCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fpSrc 輸入來源檔案路徑字串
 * @param {String} fpTar 輸入目的檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} opt.fs 輸入fs物件，Core不自行匯入fs須由呼叫端注入，須提供statSync、lstatSync，useSync為true另需copyFileSync，為false另需createReadStream、createWriteStream(目的資料夾不存在時另用mkdirSync，用到時才檢查)；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值，useSync=false時以Promise resolve，不reject)
 * @param {Object} opt.path 輸入path物件，須提供dirname；缺漏同opt.fs，回傳error為說明字串'invalid opt.path: must be an object providing dirname'
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步函數布林值，預設true
 * @returns {Object|Promise} 若useSync=true回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，若useSync=false則回傳Promise，resolve回傳結果物件，提供鍵success代表成功訊息，提供鍵error代表錯誤訊息(說明字串或Error物件)，不觸發reject，路徑參數須為非空字串且不含NUL字元，無效時回傳error為說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fpSrc、fpTar須為檔案路徑：以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首之裝置路徑(含遠端具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集，posix名稱以反斜線結尾者亦拒收)不查狀態即回傳error說明字串'invalid fpSrc: must be a file path'或'invalid fpTar: must be a file path'(依fpSrc、fpTar序；不依存在與否)，於路徑之有效性檢查之後、相依檢查與任何讀寫之前判定，失敗通道同上；fpTar為本機之Windows具名管道(\\.\pipe\、\\?\pipe\起首，其後之管道名稱非空、不以分隔字元結尾且各段不為'.'或'..')者照常寫入；來源不是檔案時error為說明字串'invalid fpSrc: must be an existing file'；Node原生錯誤(如ENOENT、EPERM)之訊息帶出路徑，error改為Error物件，其message為固定詞彙加錯誤碼'operation failed (code ENOENT)'(保留其code，不保留path等屬性)；成功訊息'done: <fpTar>'維持
 * @example
 * need test in nodejs.
 *
 * //see fsCopyFile
 *
 */
function fsCopyFileCore(fpSrc, fpTar, opt = {}) {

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

    //check, 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 於全部路徑之有效性檢查之後、相依檢查與任何讀寫之前(Windows之開檔把'a.txt/'當成a.txt); 失敗通道同上(useSync先讀)
    //  目標為本機之Windows具名管道(isLocalPipeOut)者不在此限: 原即可寫入之輸出(不取狀態), 不是檔案系統上之檔(同fsMergeFilesCore之輸出); 來源之管道原即非檔案而拒收, 改得此訊息
    if (!msgPath && isProtectedFilePath(fpSrc)) {
        msgPath = 'invalid fpSrc: must be a file path'
    }
    if (!msgPath && isProtectedFilePath(fpTar) && !isLocalPipeOut(fpTar)) {
        msgPath = 'invalid fpTar: must be a file path'
    }
    if (msgPath) {
        let rErr = {
            error: msgPath,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 先於任何判斷與建立; 同步用copyFileSync, 非同步用串流
    let msgDeps = chkFsDeps({ fs, path }, {
        fs: useSync ? ['statSync', 'lstatSync', 'copyFileSync'] : ['statSync', 'lstatSync', 'createReadStream', 'createWriteStream'],
        path: ['dirname'],
    })
    if (msgDeps) {
        let rErr = {
            error: msgDeps,
        }
        return useSync ? rErr : Promise.resolve(rErr)
    }

    let r = ''
    if (useSync) {
        r = fsCopyFileCoreSync(fpSrc, fpTar, { path, fs })
    }
    else {
        r = fsCopyFileCoreAsync(fpSrc, fpTar, { path, fs })
    }

    return r
}


export default fsCopyFileCore
