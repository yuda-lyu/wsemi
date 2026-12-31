import path from 'path'
import fs from 'fs'
import fsMergeFilesCore from './fsMergeFilesCore.mjs'
import { fsErrRej } from './_toResultError.mjs'
import mergeInject from './_mergeInject.mjs'


/**
 * 後端nodejs合併多檔案
 *
 * 輸出已存在且為他檔之硬連結(連結數大於1)時，先移除輸出此一名稱再寫入新檔，其他硬連結之內容不變(R-FS-HARDLINK-01)；輸出為符號連結者照舊經之寫入其指向。詳見fsMergeFilesCore
 *
 * 輸出與任一切片為同一檔時reject訊息為'invalid fpOut: must not be the same file as any of fpsIn'、code為'EINVAL'之Error(不帶輸入值)，不建立輸出、不刪除任何切片(細節見fsMergeFilesCore)
 *
 * 切片或輸出為受保護路徑(根、磁碟根、UNC分享根、最末段為'.'或'..'等)或以分隔字元('/'或'\')結尾者(Windows之開檔與刪除把'a.txt/'當成a.txt)不查狀態即拒收：切片者reject說明字串'invalid fpsIn[i]: must be a file path'，輸出者reject說明字串'invalid fpOut: must be a file path'(不依存在與否)，不建立輸出、不刪除任何切片；輸出為本機之Windows具名管道者照常寫入(細節見fsMergeFilesCore)
 *
 * 建立輸出之上層資料夾與開啟輸出之前，核對全部切片(R-FS-MERGE-CHK-01)，不合者reject帶code之Error：先逐一判定種類，不是既存檔案者訊息為'invalid fpsIn[i]: must be an existing file'，不存在者code為'ENOENT'、資料夾為'EISDIR'、連結與特殊項目為'EINVAL'；讀不到切片之狀態(如無權限、開啟之檔案過多)者不當成不存在，訊息後附系統錯誤碼，如'invalid fpsIn[i]: must be an existing file (code EPERM)'，code即該碼(R-FS-STATE-01)；全部切片皆為既存檔案後，才核對與輸出是否為同一檔(見上段)，其後依序核對：與前面之切片為同一檔(路徑相同、只差大小寫、經目錄連結或硬連結而實際為同一檔)者訊息為'invalid fpsIn[i]: must not repeat another item'(i為後出現者)、code為'EINVAL'；不能開啟讀取(被他程式獨占、無讀取權限等；以唯讀開啟後隨即關閉，不讀內容)者訊息後附系統錯誤碼，如'invalid fpsIn[i]: must be an existing file (code EBUSY)'，code即該碼；只報第一個不合者，此時不建立資料夾、不開啟輸出(既有輸出之內容不變)、不刪除任何切片，補齊或放開後可以同一批路徑重試
 *
 * 核對通過後各切片依序併入，併入一片即刪除該片：途中失敗(寫入出錯，核對之後切片才被他方刪除、占用，或切片能開啟而內容讀不到，如他程式鎖住其中一段)時，已併入之切片已刪除而不還原，輸出為不完整之內容；以同一批路徑重試會因切片不存在而reject，須重新取得全部切片再合併。切片已併入而刪除失敗者，合併結果已完整，仍為成功，該切片留在原處
 *
 * 輸出為某檔之資料流者(只於Windows語意，路徑最末段含冒號，如'a.txt:s'；磁碟代號不計，如'C:a.txt'不屬之)reject說明字串'invalid fpOut: must be a file path'，不查狀態、不開啟任何檔、不刪除任何切片：資料流附屬於該檔，該檔若為切片，合併後刪除切片即連同輸出一併消失；輸出為本機之Windows具名管道者不在此限
 *
 * Windows上，fpOut之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject說明字串'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，檔名之訊息為'invalid fpOut: must be a file path'，上層資料夾名之訊息為'invalid fpOut: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fpOut: must not contain a lone surrogate'
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變；回傳值與訊息仍為所給之字串；自給opt.fs而未給opt.path者(如虛擬檔案系統)不轉換，照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsMergeFiles.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} fpsIn 輸入合併前各切片檔案路徑陣列；陣列Proxy之length非合法陣列長度或小於其自有可列舉索引鍵所示者視同非陣列(reject 'invalid fpsIn: must be a non-empty array'；Proxy另以ownKeys隱藏索引鍵者無從偵測)
 * @param {String} fpOut 輸入合併後檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.fnOut=getFileName(fpOut)] 輸入合併後檔案名稱字串，僅回傳時會使用，預設getFileName(fpOut)
 * @returns {Promise} 回傳Promise，合併完成與失敗皆於輸出與切片之檔案關閉後才落定(R-FS-STREAM-DONE-01)，故可立即改名、刪除輸出或其所在之資料夾，輸出於關閉時才回報錯誤者亦為失敗，resolve回傳合併後物件，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如切片不存在為'ENOENT'；R-FS-STATEERR-01)：路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；fpsIn須為非空陣列，否則reject說明字串'invalid fpsIn: must be a non-empty array'；切片不是既存檔案、與輸出或前面之切片為同一檔、讀不到狀態、不能開啟讀取時reject帶code之Error(訊息與code見上，i為索引，不帶路徑)；切片或輸出為受保護路徑或以分隔字元('/'或'\')結尾者，切片reject說明字串'invalid fpsIn[i]: must be a file path'、輸出reject說明字串'invalid fpOut: must be a file path'(不依存在與否，不查狀態，先於建立資料夾、開啟輸出與刪除任何切片；輸出為本機之Windows具名管道者照常寫入，細節見fsMergeFilesCore)；輸出為某檔之資料流者(Windows)reject說明字串'invalid fpOut: must be a file or not exist'；讀不到輸出之狀態、建立上層資料夾失敗(上層路徑中有一段是檔案者code為'ENOTDIR')、讀寫失敗(輸出為資料夾或指向資料夾之連結者為'EISDIR'，磁碟已滿為'ENOSPC')時reject訊息為'operation failed (code ENOSPC)'而帶該code之Error(不帶路徑)；opt.fs給undefined視為未給而取Node內建fs，所需方法見fsMergeFilesCore
 * @example
 * //need test in nodejs
 *
 * let test = async () => {
 *     let ms = []
 *
 *     let fdt = './_test_fsMergeFiles'
 *     fsCreateFolder(fdt) //創建任務資料夾
 *
 *     fs.writeFileSync(`${fdt}/t1.txt`, 'abc', 'utf8')
 *     fs.writeFileSync(`${fdt}/t2.txt`, 'def', 'utf8')
 *     fs.writeFileSync(`${fdt}/t3.txt`, '中文', 'utf8')
 *     fs.writeFileSync(`${fdt}/t4.txt`, '測 試', 'utf8')
 *     fs.writeFileSync(`${fdt}/t5.txt`, '&*#$%', 'utf8')
 *
 *     let fnOut = '合併檔案.txt'
 *     let fpsIn = [
 *         `${fdt}/t1.txt`,
 *         `${fdt}/t2.txt`,
 *         `${fdt}/t3.txt`,
 *         `${fdt}/t4.txt`,
 *         `${fdt}/t5.txt`,
 *     ]
 *     let fpOut = `${fdt}/m.txt`
 *     await fsMergeFiles(fpsIn, fpOut, { fnOut })
 *         .then((res) => {
 *             console.log('res', res)
 *             ms.push(res)
 *         })
 *         .catch((err) => {
 *             console.log('err', err)
 *         })
 *
 *     let c = fs.readFileSync(fpOut, 'utf8')
 *     console.log('c', c)
 *     ms.push({ content: c })
 *
 *     fsDeleteFolder(fdt) //最終階段清除任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // fpIn ./_test_fsMergeFiles/t1.txt
 * // fpIn ./_test_fsMergeFiles/t2.txt
 * // fpIn ./_test_fsMergeFiles/t3.txt
 * // fpIn ./_test_fsMergeFiles/t4.txt
 * // fpIn ./_test_fsMergeFiles/t5.txt
 * // res { filename: '合併檔案.txt', path: './_test_fsMergeFiles/m.txt' }
 * // c abcdef中文測 試&*#$%
 * // ms [
 * //   { filename: '合併檔案.txt', path: './_test_fsMergeFiles/m.txt' },
 * //   { content: 'abcdef中文測 試&*#$%' }
 * // ]
 *
 */
async function fsMergeFiles(fpsIn, fpOut, opt = {}) {
    try {
        return fsMergeFilesCore(fpsIn, fpOut, mergeInject({ path, fs }, opt)) //opt.fs、opt.path給undefined視為未給取Node內建(V5)
    }
    catch (err) {
        //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 不經fsMergeFilesCore, 與其拒絕值同格式(fsErrRej): Node原生錯誤改固定詞彙加錯誤碼並保留code(W-23), 其他Error原樣, 非Error之值轉字串
        return Promise.reject(fsErrRej(err))
    }
}


export default fsMergeFiles
