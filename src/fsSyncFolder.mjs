import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import fsSyncFolderCore from './fsSyncFolderCore.mjs'
import { fsErrRej } from './_toResultError.mjs'
import mergeInject from './_mergeInject.mjs'


/**
 * 後端nodejs針對新舊資料夾進行差異同步
 *
 * 比對之相對路徑僅於Windows(path.sep為反斜線)把反斜線換成'/'；其他平台之反斜線為合法之檔名字元，照原樣比對、刪除與寫入
 * 任何刪除與寫入之前先以實際路徑判定來源與目標：兩者相同或互相包含(含經連結、大小寫不同寫法等到達；目標尚不存在者取其最近之既存上層)即reject訊息為'invalid fdTar: must not be the same as, inside, or contain fdSrc'之Error(code為'EINVAL'，不帶輸入值)
 * 目標資料夾存在而做差異同步時，將刪除與寫入之路徑字串須嚴格位於目標資料夾內，任一不合即reject訊息為'invalid sync target: must be strictly inside fdTar'之Error(code為'EINVAL'，不帶輸入值)，此次不做任何刪除與寫入
 * 寫入與刪除不經過目標資料夾內之連結：本次要刪除與寫入之各目標路徑，自目標資料夾之下一段起逐段以lstatSync判定，任一段(含目標本身)為連結(符號連結、Windows之junction)即reject訊息為'invalid sync target: must not be or cross a link inside fdTar'之Error(code為'EINVAL'，不帶輸入值)，此次不做任何刪除與寫入；目標資料夾本身(使用者指定之路徑)為連結者允許
 * 目標為既存之檔案、特殊項目或懸空之連結者，於讀取來源之前即reject訊息為'invalid fdTar: must be a folder or not exist'之Error(code為'ENOTDIR')，來源為空資料夾時亦同
 *
 * 目標不存在或本身為指向資料夾之連結時整份複製(不刪除目標多出之項目)：來源任一層含連結即reject訊息為'invalid fdSrc: must not contain a link'之Error(code為'EINVAL')，寫入目標之對應路徑(目標資料夾本身除外)含連結即reject同上之目標訊息，皆不做任何寫入；複製期間每次建資料夾與寫檔前再判定一次且不建立任何連結，此時才發現者亦reject(已寫入目標內之項目保留)
 * 差異同步亦拒收含連結之來源：列舉來源後、雜湊與任何刪除寫入之前逐項判定，任一層含連結即reject同上之來源訊息；目標端之檔案連結沿列舉雜湊之既有行為reject
 * 同一檔(以dev與ino比對)：覆寫既存目標檔之前，目標與來源為同一檔(不論連結數，含經不同路徑到達者)時不寫入，視為已同步(兩分支皆然)；差異同步列為多出而要刪除之目標項目，與來源資料夾本身或來源任一項目為同一檔者(含來源檔之硬連結)，及目標內含有該等項目之資料夾皆不刪除；差異同步不寫入之檔與不刪除之項目皆不計入回傳之是否同步(整份複製分支成功即回true)；取不到ino者無法判定，照常寫入與刪除。磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同，此時視為同一檔而不寫、不刪
 * 寫入之每一檔(整份複製與差異同步皆然)先寫至與目標檔同資料夾之暫存檔(名稱以'.tmp'結尾，不與來源同層之項目同名)，讀寫兩端皆關閉後才改名取代目標檔：來源開不起來、讀到一半失敗或途中消失者，該目標檔之前次內容逐位元組不變，暫存檔清除並reject。故寫入之目標檔一律成為新檔(檔案識別碼、建立時間、權限、擁有者與ACL依新檔)，不保留原目標檔者；目標檔原為硬連結(連結數大於1)者，其他硬連結之內容與屬性不變，原唯讀者亦被取代；連結數為1之唯讀目標檔於Windows不能取代而reject
 * 目標檔被其他程式開啟而不能改名者(Windows之EPERM、EBUSY、EACCES)，重試至多3次，第n次重試前等待50*n毫秒(不阻塞事件迴圈)，仍失敗即reject，不改為直接覆寫；已完成之刪除與寫入不復原
 * 程式被強制終止而留下之暫存檔，於下一次差異同步時當成目標多出之項目移除；整份複製(目標不存在或本身為連結者)不移除目標多出之項目，故不清除
 * 連結之判定以lstatSync之isSymbolicLink()為準，判定回非'ENOENT'、'ENOTDIR'之錯誤即reject
 *
 * Windows上，fdTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject說明字串'invalid fdTar: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid fdTar: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid fdTar: must not contain a lone surrogate'
 *
 * 非Windows之系統上，fdSrc與fdTar之路徑含'..'者以作業系統實際到達之資料夾為準(連結之後之'..'為其所指處之上層)。'..'之前有一段不存在或為檔案者(如'不存在/../a')作業系統到不了，一律拒收而不建立、寫入、改名或刪除任何項目：來源同不存在者，reject之訊息為'invalid fdSrc: must be an existing folder'(code：'ENOENT')；目標reject之訊息為'invalid fdTar: must be a folder or not exist'(code：'ENOENT'或'ENOTDIR')。目標之上層尚未建立而不含此種'..'者(如'新夾/子夾')照常建立
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變；自給opt.fs而未給opt.path者(如虛擬檔案系統)不轉換，照原字串交給opt.fs。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsSyncFolder.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdSrc 輸入來源資料夾字串
 * @param {String} fdTar 輸入目標資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.type='md5'] 輸入計算HASH方法字串，預設'md5'；雜湊演算法屬安全相關opt，為opt類參數「非預期改用預設」之例外：未給(undefined、null)取預設，給了須為crypto.getHashes()之成員(原始字串，包裝物件、數字、空字串皆無效)，無效時reject說明字串'invalid opt.type: must be one of crypto.getHashes()'(不帶輸入值)，不改用預設、先於任何複製與刪除，目標資料夾不存在而整份複製時亦檢查
 * @param {Array} [opt.keepNames=[]] 輸入差異同步時不刪除之名稱字串陣列，預設[]：目標資料夾第1層中名稱在此清單內而來源沒有同名項目者(資料夾含其內全部項目)不刪除，亦不列舉其內容(其內有使用中之檔案或連結者不影響同步)；來源有同名者照常同步；只決定刪除之範圍，不使來源之項目被略過；Windows上名稱不分大小寫比對，其他平台逐字元比對；各元素須為單一段名稱(非空字串，不含路徑分隔字元與NUL字元，不為'.'或'..')，給了而非字串陣列或任一元素不合即reject說明字串(如'invalid opt.keepNames[0]: must be a single name without path separators, not '.' or '..''，不帶輸入值)，先於任何刪除與寫入，目標資料夾不存在而整份複製時亦檢查
 * @returns {Promise} 回傳Promise，resolve回傳是否有進行同步的布林值，成功與失敗皆於所讀寫之檔案關閉後才落定(R-FS-STREAM-DONE-01；沒有檔案需要複製者亦同)，故可立即改名、刪除目標資料夾，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(如來源資料夾不存在為'ENOENT'；R-FS-STATEERR-01)：路徑參數須為非空字串且不含NUL字元，無效時reject說明字串(如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)；來源不是資料夾時reject訊息為'invalid fdSrc: must be an existing folder'之Error，不存在者code為'ENOENT'，檔案、連結與特殊項目為'ENOTDIR'；讀不到來源或目標之狀態、列舉或讀檔失敗(如無權限、同時開啟之檔案過多)，與複製失敗、刪除目標內多出之檔案或資料夾失敗者，reject訊息為'operation failed (code EPERM)'而code為該系統錯誤碼之Error(不帶路徑)，讀不到者不當成不存在，差異同步時於任何刪除與寫入之前即失敗；來源之項目於列舉途中消失者，reject訊息為'operation failed (code ENOENT)'、code為'ENOENT'之Error，來源之檔案於計算雜湊途中消失或換成資料夾者，reject訊息為'invalid fdSrc: must not change during the sync'、code為'ENOENT'或'EISDIR'之Error，皆不視同來源沒有，此次不做任何刪除與寫入；目標內有多出之項目將刪除時，於刪除之前再列舉來源兩次(連同首次共三次，每次之前等待30毫秒，不計算雜湊)，任一次見到將刪除之項目(如他程式移開後放回；首次列舉所無而只差大小寫者亦同)即reject訊息為'invalid fdSrc: must not change during the sync'、code為'EBUSY'之Error，將刪除之項目或其上下層於重新列舉途中消失者reject訊息為'operation failed (code ENOENT)'之Error；其他項目於重新列舉途中消失者，該次不算數而再列舉，重新列舉合計至多5次，有效者仍不足兩次即reject訊息為'operation failed (code ENOENT)'之Error；將寫入之檔案於最後一次重新列舉時已不在來源內者，reject訊息為'invalid fdSrc: must not change during the sync'、code為'ENOENT'之Error；以上皆不做任何刪除與寫入，可稍後再試；三次列舉時皆不在來源內者視為來源已刪除，故他程式反覆以「先刪除再重建」存檔者仍可能於每次列舉時都不在而使目標內之對應項目被刪除，重要資料夾之同步應避開寫入中之時段；同步之內容以首次列舉為準，其後才新增於來源者由下一次同步處理；複製途中來源之檔案消失或換成他種者，code依其當時之種類(消失為'ENOENT'，資料夾為'EISDIR')，訊息同為'invalid fdSrc: must not change during the sync'，惟於核對種類之後、開啟檔案之前才發生者為'operation failed (code ENOENT)'、'operation failed (code EISDIR)'，此時已完成之刪除與寫入不復原；來源有名稱無法以字串還原之項目(Windows為含單獨之surrogate者，其他平台為不是有效UTF-8者)，或差異同步時目標有此類項目者，每次皆reject code為'ENOENT'之Error，不做任何刪除與寫入，須先改名；opt.path、opt.fs、opt.crypto給undefined視為未給而取Node內建(自給opt.path者須提供resolve、dirname、join、basename、relative、isAbsolute與非空字串sep)；列舉來源或目標而讀不到其內之子資料夾者，reject之Error另有鍵rel為該子資料夾相對於來源或目標資料夾之路徑(以'/'相接；不分來源與目標)
 * @example
 * //need test in nodejs
 *
 * let test = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsSyncFolder'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fdSrc = `${fdt}/src`
 *     let fdTar = `${fdt}/tar`
 *
 *     let fp
 *     let stage
 *     let b
 *     let bSync
 *
 *     if (true) {
 *
 *         fp = `${fdTar}/t0.txt`
 *         fsWriteText(fp, 't0')
 *
 *         fp = `${fdTar}/abc/t1.txt`
 *         fsWriteText(fp, 'abc-t1')
 *
 *         fp = `${fdTar}/abc/t2.txt`
 *         fsWriteText(fp, 'abc-t2')
 *
 *         fp = `${fdTar}/def/xyz/t3.txt`
 *         fsWriteText(fp, 'def-xyz-t3')
 *
 *     }
 *
 *     if (true) {
 *
 *         //檔案內容變更
 *         fp = `${fdSrc}/t0.txt`
 *         fsWriteText(fp, 't0-mod')
 *
 *         //未變更
 *         fp = `${fdSrc}/abc/t1.txt`
 *         fsWriteText(fp, 'abc-t1')
 *
 *         //檔案新增
 *         fp = `${fdSrc}/abc/t1-add.txt`
 *         fsWriteText(fp, 'abc-t1-add')
 *
 *         //檔案刪除
 *         // fp = `${fdSrc}/abc/t2.txt`
 *         // fsWriteText(fp, 'abc-t2')
 *
 *         //資料夾刪除, 檔案刪除
 *         // fp = `${fdSrc}/def/xyz/t3.txt`
 *         // fsWriteText(fp, 'def-xyz-t3')
 *
 *         //資料夾新增, 檔案新增
 *         fp = `${fdSrc}/def/xyz-add/t3.txt`
 *         fsWriteText(fp, 'def-xyz-add-t3')
 *
 *     }
 *
 *     stage = 'before'
 *
 *     fp = `${fdTar}/t0.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b)
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     fp = `${fdTar}/abc`
 *     b = fsIsFolder(fp)
 *     console.log(stage, fp, 'fsIsFolder', b)
 *     ms.push({ stage, fp, fsIsFolder: b })
 *
 *     fp = `${fdTar}/abc/t1.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b)
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     fp = `${fdTar}/abc/t2.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b)
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     fp = `${fdTar}/def`
 *     b = fsIsFolder(fp)
 *     console.log(stage, fp, 'fsIsFolder', b)
 *     ms.push({ stage, fp, fsIsFolder: b })
 *
 *     fp = `${fdTar}/def/xyz`
 *     b = fsIsFolder(fp)
 *     console.log(stage, fp, 'fsIsFolder', b)
 *     ms.push({ stage, fp, fsIsFolder: b })
 *
 *     fp = `${fdTar}/def/xyz/t3.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b)
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     stage = 'sync'
 *
 *     bSync = await fsSyncFolder(fdSrc, fdTar)
 *     console.log(stage, 'bSync', bSync)
 *     ms.push({ stage, bSync }) //bSync=true, 有差異故需同步
 *
 *     stage = 'after'
 *
 *     fp = `${fdTar}/t0.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b)
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     fp = `${fdTar}/abc`
 *     b = fsIsFolder(fp)
 *     console.log(stage, fp, 'fsIsFolder', b)
 *     ms.push({ stage, fp, fsIsFolder: b })
 *
 *     fp = `${fdTar}/abc/t1.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b)
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     fp = `${fdTar}/abc/t1-add.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b)
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     fp = `${fdTar}/abc/t2.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b) //b=false
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     fp = `${fdTar}/def`
 *     b = fsIsFolder(fp)
 *     console.log(stage, fp, 'fsIsFolder', b)
 *     ms.push({ stage, fp, fsIsFolder: b })
 *
 *     fp = `${fdTar}/def/xyz`
 *     b = fsIsFolder(fp)
 *     console.log(stage, fp, 'fsIsFolder', b)
 *     ms.push({ stage, fp, fsIsFolder: b }) //b=false
 *
 *     fp = `${fdTar}/def/xyz-add`
 *     b = fsIsFolder(fp)
 *     console.log(stage, fp, 'fsIsFolder', b)
 *     ms.push({ stage, fp, fsIsFolder: b })
 *
 *     fp = `${fdTar}/def/xyz/t3.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b) //b=false
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     fp = `${fdTar}/def/xyz-add/t3.txt`
 *     b = fsIsFile(fp)
 *     console.log(stage, fp, 'fsIsFile', b)
 *     ms.push({ stage, fp, fsIsFile: b })
 *
 *     stage = 'sync-again'
 *
 *     bSync = await fsSyncFolder(fdSrc, fdTar)
 *     console.log(stage, 'bSync', bSync)
 *     ms.push({ stage, bSync }) //bSync=false, 已無差異故無須同步
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', JSON.stringify(ms, null, 2))
 *     return ms
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // before ./_test_fsSyncFolder/tar/t0.txt fsIsFile true
 * // before ./_test_fsSyncFolder/tar/abc fsIsFolder true
 * // before ./_test_fsSyncFolder/tar/abc/t1.txt fsIsFile true
 * // before ./_test_fsSyncFolder/tar/abc/t2.txt fsIsFile true
 * // before ./_test_fsSyncFolder/tar/def fsIsFolder true
 * // before ./_test_fsSyncFolder/tar/def/xyz fsIsFolder true
 * // before ./_test_fsSyncFolder/tar/def/xyz/t3.txt fsIsFile true
 * // sync bSync true
 * // after ./_test_fsSyncFolder/tar/t0.txt fsIsFile true
 * // after ./_test_fsSyncFolder/tar/abc fsIsFolder true
 * // after ./_test_fsSyncFolder/tar/abc/t1.txt fsIsFile true
 * // after ./_test_fsSyncFolder/tar/abc/t1-add.txt fsIsFile true
 * // after ./_test_fsSyncFolder/tar/abc/t2.txt fsIsFile false
 * // after ./_test_fsSyncFolder/tar/def fsIsFolder true
 * // after ./_test_fsSyncFolder/tar/def/xyz fsIsFolder false
 * // after ./_test_fsSyncFolder/tar/def/xyz-add fsIsFolder true
 * // after ./_test_fsSyncFolder/tar/def/xyz/t3.txt fsIsFile false
 * // after ./_test_fsSyncFolder/tar/def/xyz-add/t3.txt fsIsFile true
 * // sync-again bSync false
 * // ms [
 * //   {
 * //     "stage": "before",
 * //     "fp": "./_test_fsSyncFolder/tar/t0.txt",
 * //     "fsIsFile": true
 * //   },
 * //   {
 * //     "stage": "before",
 * //     "fp": "./_test_fsSyncFolder/tar/abc",
 * //     "fsIsFolder": true
 * //   },
 * //   {
 * //     "stage": "before",
 * //     "fp": "./_test_fsSyncFolder/tar/abc/t1.txt",
 * //     "fsIsFile": true
 * //   },
 * //   {
 * //     "stage": "before",
 * //     "fp": "./_test_fsSyncFolder/tar/abc/t2.txt",
 * //     "fsIsFile": true
 * //   },
 * //   {
 * //     "stage": "before",
 * //     "fp": "./_test_fsSyncFolder/tar/def",
 * //     "fsIsFolder": true
 * //   },
 * //   {
 * //     "stage": "before",
 * //     "fp": "./_test_fsSyncFolder/tar/def/xyz",
 * //     "fsIsFolder": true
 * //   },
 * //   {
 * //     "stage": "before",
 * //     "fp": "./_test_fsSyncFolder/tar/def/xyz/t3.txt",
 * //     "fsIsFile": true
 * //   },
 * //   {
 * //     "stage": "sync",
 * //     "bSync": true
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/t0.txt",
 * //     "fsIsFile": true
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/abc",
 * //     "fsIsFolder": true
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/abc/t1.txt",
 * //     "fsIsFile": true
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/abc/t1-add.txt",
 * //     "fsIsFile": true
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/abc/t2.txt",
 * //     "fsIsFile": false
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/def",
 * //     "fsIsFolder": true
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/def/xyz",
 * //     "fsIsFolder": false
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/def/xyz-add",
 * //     "fsIsFolder": true
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/def/xyz/t3.txt",
 * //     "fsIsFile": false
 * //   },
 * //   {
 * //     "stage": "after",
 * //     "fp": "./_test_fsSyncFolder/tar/def/xyz-add/t3.txt",
 * //     "fsIsFile": true
 * //   },
 * //   {
 * //     "stage": "sync-again",
 * //     "bSync": false
 * //   }
 * // ]
 *
 */
function fsSyncFolder(fdSrc, fdTar, opt = {}) {
    try {
        return fsSyncFolderCore(fdSrc, fdTar, mergeInject({ path, fs, crypto }, opt)) //opt.path、opt.fs、opt.crypto給undefined視為未給取Node內建(V5)
    }
    catch (err) {
        return Promise.reject(fsErrRej(err)) //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy)時展開即拋出, 本函數非async, 於try外即成同步拋錯; 拋出者為Node原生錯誤時改固定詞彙加錯誤碼並保留code(W-23), 沒有code之Error原樣
    }
}


export default fsSyncFolder
