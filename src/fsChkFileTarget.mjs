import fs from 'fs'
import path from 'path'
import { chkTargetWith } from './fsChkFileTargetCore.mjs'


/**
 * 後端nodejs於寫入前檢查輸出檔路徑可否寫入
 *
 * 供耗時工作(下載、轉檔、產檔等)之前先檢查輸出路徑，不合即拒，免做完才於寫檔時失敗。回傳''表示可寫入，否則為固定訊息(不回顯輸入值)；本函數不拋錯，不建立、不修改任何檔案或資料夾
 *
 * 判定依序為：
 * ① 字面：同chkPath(fp, name, { nonBlank: true, file: true })，即非空白字串、不含純空白之段、不含NUL、不以'/'或反斜線結尾、最末段為合法之單一檔名(各平台皆套Windows之嚴格規則)、Windows上層各段不含控制字元與<>:"|?*、不含孤立之代理碼元、非根與裝置命名空間等；不合回chkPath之訊息
 * ② Windows上任一段以點或半形空白結尾，或為不含副檔名之保留裝置名(NUL、CON等)：'invalid <name>: must not contain a name that is reserved on Windows or ends with a dot or space'(寫入類函數亦拒收此類路徑，不論該項目是否已存在)
 * ③ 最末段檔名超過平台上限(Windows為255個UTF-16碼元，其他平台為255個UTF-8位元組)：'invalid <name>: file name too long'；opt.nameMax為false時不檢查，但其他平台之作業系統於取狀態時即以檔名過長拒絕，此時依⑧
 * ④ 既存之一般檔，或跟進連結後為一般檔之連結：''
 * ⑤ 既存之資料夾、指向資料夾之連結(含junction)、FIFO、裝置檔、socket，以及跟進不到之連結(懸空、循環、權限不足等，不論錯誤碼)：'invalid <name>: must be a file or not exist'
 * ⑥ 不存在，且最近之既存上層(跟進連結)為資料夾：''(上層資料夾不存在者由寫入函數建立)
 * ⑦ 不存在，且上層為檔案(含間接)、跟進不到之連結(不論錯誤碼)或取不到狀態，或往上到根皆無既存項目：'invalid <name>: must be under a folder'
 * ⑧ 判不出者不放行：本身取不到狀態(ENOENT、ENOTDIR以外之錯誤，如權限不足、被占用；上層為連結循環者依⑦)：'invalid <name>: must be a file or not exist'
 * ⑨ opt.chkReadOnly為true，且既存之一般檔(跟進連結)為唯讀：'invalid <name>: must not be read-only'；預設不檢查
 *
 * opt.atomic為true者，判定改與原子寫入(fsWriteTextAtomic、fsWriteBufferAtomic)相同：字面、名稱、連結與種類之判定即寫入函數所用之同一實作，另依目前之狀態判出寫入時才由作業系統回報之失敗。先以本函數檢測，再以相同之opt.followLink、opt.createParent實寫，兩者之成敗與錯誤碼一致(權限、占用、磁碟空間與檢測後之改變除外)。與預設判定之差別：帶副檔名之保留名(con.txt)可；連結須給opt.followLink才可，且所指不存在者亦可；尚無上層資料夾而opt.createParent為false者不可；Windows之唯讀檔不可；opt.nameMax與opt.chkReadOnly不適用
 *
 * opt.returnDetail為true者回傳{ ok, msg, code, path }：ok為可否寫入，msg為說明字串(可寫入為'')，code為寫入函數將回報之error.code(如EISDIR、EINVAL、ENOENT、ENOTDIR、EPERM；寫入函數以說明字串回報之字面不合，以及未給opt.atomic者為null)，path為可寫入之實際路徑(連結已解開；不是連結者即fp；不可寫入為null)
 *
 * 檢測並解開連結後，以回傳之path寫入而不必再解一次。path於寫入前又被換成連結者：寫入函數不給opt.followLink即以EINVAL拒收，不會寫到連結所指之處，故以path寫入時不給opt.followLink；其上層資料夾被換成連結者不在此限，寫入會經過該連結
 *
 * 判定之界線：只反映呼叫當下之狀態，其後他方改變路徑者不在此限；不檢查寫入權限、唯讀屬性(opt.chkReadOnly為true者除外)、是否被占用與磁碟空間(唯取不到狀態者依⑤⑦⑧拒收)，亦不檢查整段路徑之長度，上層各段之檔名只依②檢查；'..'依作業系統之解讀(POSIX先解開連結)。非Windows上，重複之分隔字元視為一個，'..'之前一段不存在者以兩者相消後之位置判定(寫入時先建立該段，如'不存在/../a.txt'之結果同'a.txt')，回傳之path仍為所給之寫法
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsChkFileTarget.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入要寫入之檔案路徑字串
 * @param {String} [name='fp'] 輸入參數名稱(用於訊息)，如'fp'、'fpOut'、'opt.fpLog'，淨化同chkPath(控制字元、零寬與方向控制字元換成?，至多64字元)，給了而非非空字串時視為未給、用'fp'，預設'fp'
 * @param {Object} [opt={}] 輸入設定物件，只讀一般物件之自有屬性，非一般物件或不可讀時各鍵取預設，預設{}
 * @param {Boolean} [opt.nameMax=true] 輸入是否檢查最末段檔名之長度上限，須恰為false才關閉，未給或非布林取預設true(opt.debug為true時另輸出警告)，預設true
 * @param {Boolean} [opt.chkReadOnly=false] 輸入是否拒收唯讀之既存檔，須恰為true才生效，供長時間工作(下載、轉檔)於開始前得知最後之寫入必然失敗。只看權限位元：Windows為唯讀屬性，此時直接寫入與以改名取代(fsWriteTextAtomic、fsRenameFileSafe等)皆失敗；其他平台為擁有者、群組、其他人皆無寫入位，此時直接寫入失敗，但以改名取代只需資料夾之寫入權限而仍會成功，故以改名取代者宜只於Windows給true。不判斷存取控制清單與擁有者，預設false
 * @param {Boolean} [opt.atomic=false] 輸入是否改依原子寫入判定(見上)，須恰為true才生效，預設false
 * @param {Boolean} [opt.followLink=false] 輸入fp為連結者是否改以其所指之位置判定，只於opt.atomic為true時有效，須與寫入時所給者相同，須恰為true才生效，預設false
 * @param {Boolean} [opt.createParent=true] 輸入寫入時是否將建立不存在之上層資料夾，只於opt.atomic為true時有效，須與寫入時所給者相同，須恰為false才視為不建立，預設true
 * @param {Boolean} [opt.returnDetail=false] 輸入是否改回傳明細物件(見上)，須恰為true才生效，預設false
 * @param {Boolean} [opt.debug=false] 輸入opt之鍵非預期時是否輸出警告，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String|Object} 回傳說明字串，可寫入為''；opt.returnDetail為true者回傳{ ok, msg, code, path }
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsChkFileTarget'
 *     let fpt = `${fdt}/a.txt`
 *
 *     fsCreateFolder(fdt)
 *     fsWriteText(fpt, 'abc')
 *
 *     let r1 = fsChkFileTarget(fpt)
 *     console.log('fsChkFileTarget(file)', r1)
 *     ms.push({ 'fsChkFileTarget(file)': r1 })
 *
 *     let r2 = fsChkFileTarget(`${fdt}/b/c.txt`, 'fpOut')
 *     console.log('fsChkFileTarget(new file)', r2)
 *     ms.push({ 'fsChkFileTarget(new file)': r2 })
 *
 *     let r3 = fsChkFileTarget(fdt, 'fpOut')
 *     console.log('fsChkFileTarget(folder)', r3)
 *     ms.push({ 'fsChkFileTarget(folder)': r3 })
 *
 *     let r4 = fsChkFileTarget(`${fpt}/c.txt`, 'fpOut')
 *     console.log('fsChkFileTarget(under file)', r4)
 *     ms.push({ 'fsChkFileTarget(under file)': r4 })
 *
 *     let r5 = fsChkFileTarget(`${fdt}/${'a'.repeat(256)}`)
 *     console.log('fsChkFileTarget(long name)', r5)
 *     ms.push({ 'fsChkFileTarget(long name)': r5 })
 *
 *     let r6 = fsChkFileTarget(fdt, 'fpOut', { atomic: true, returnDetail: true })
 *     console.log('fsChkFileTarget(atomic)', r6)
 *     ms.push({ 'fsChkFileTarget(atomic)': r6 })
 *
 *     fsDeleteFolder(fdt)
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // fsChkFileTarget(file)
 * // fsChkFileTarget(new file)
 * // fsChkFileTarget(folder) invalid fpOut: must be a file or not exist
 * // fsChkFileTarget(under file) invalid fpOut: must be under a folder
 * // fsChkFileTarget(long name) invalid fp: file name too long
 * // fsChkFileTarget(atomic) {
 * //   ok: false,
 * //   msg: 'invalid fpOut: must be a file or not exist',
 * //   code: 'EISDIR',
 * //   path: null
 * // }
 * // ms [
 * //   { 'fsChkFileTarget(file)': '' },
 * //   { 'fsChkFileTarget(new file)': '' },
 * //   { 'fsChkFileTarget(folder)': 'invalid fpOut: must be a file or not exist' },
 * //   { 'fsChkFileTarget(under file)': 'invalid fpOut: must be under a folder' },
 * //   { 'fsChkFileTarget(long name)': 'invalid fp: file name too long' },
 * //   {
 * //     'fsChkFileTarget(atomic)': {
 * //       ok: false,
 * //       msg: 'invalid fpOut: must be a file or not exist',
 * //       code: 'EISDIR',
 * //       path: null
 * //     }
 * //   }
 * // ]
 *
 */
function fsChkFileTarget(fp, name = 'fp', opt = {}) {
    return chkTargetWith(fp, name, opt, { fs, path })
}


export default fsChkFileTarget
