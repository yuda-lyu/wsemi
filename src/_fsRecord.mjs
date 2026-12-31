import fs from 'fs'
import get from 'lodash-es/get.js'
import getDiagBriefErr from './getDiagBriefErr.mjs'
import fsWriteTextAtomic from './fsWriteTextAtomic.mjs'
import fsCreateFolder from './fsCreateFolder.mjs'
import { statFollowOrNull } from './_fsLink.mjs'
import { wantErr } from './_fsSafe.mjs'


//本檔為內部使用, 不由index匯出: 任務紀錄檔(JSON物件, 鍵為檔案路徑等外部字串)之讀寫, 讀寫失敗即拋出固定訊息之Error(不帶路徑與原文, 系統錯誤碼設於code), 鍵表為無原型物件(鍵__proto__、constructor等為一般鍵; R-FS-RECORD-01)


//mkErr, 固定訊息之Error, 原錯誤之系統錯誤碼(getDiagBriefErr之errCode)設於code
function mkErr(msg, err) {
    let e = new Error(msg)
    let code = getDiagBriefErr(err).errCode
    if (code !== undefined) {
        e.code = code
    }
    return e
}


//chkRecordFolder, 備妥紀錄資料夾(供fsTask、fsTaskCp於啟動計時器前同步檢查): 不存在則建立(指向資料夾之連結視為已存在); 建立失敗, 或fns所列任一紀錄檔讀不到狀態、已存在而不是檔案(跟進連結; 不存在與懸空連結不計)者, 以mkErr拋出固定訊息msg之Error, code取自原因(建立之錯誤碼、狀態之錯誤碼, 紀錄檔為資料夾EISDIR、為特殊項目EINVAL)
function chkRecordFolder(fd, fns, msg) {
    let r = fsCreateFolder(fd, { followLink: true })
    if (r.error) {
        throw mkErr(msg, r.error)
    }
    for (let fn of fns) {
        let s = null
        try {
            s = statFollowOrNull(`${fd}/${fn}`, { fs })
        }
        catch (err) {
            throw mkErr(msg, err)
        }
        if (s !== null && !s.isFile()) {
            throw mkErr(msg, wantErr({ kind: s.isDirectory() ? 'dir' : 'other' }, 'file', msg))
        }
    }
}


//toKp, 物件之自有可列舉鍵複製為無原型物件; 非一般物件(null、陣列、原始值)回null
function toKp(o) {
    if (o === null || typeof o !== 'object' || Array.isArray(o)) {
        return null
    }
    let r = Object.create(null)
    for (let k of Object.keys(o)) {
        r[k] = o[k]
    }
    return r
}


//readRecord, 讀紀錄檔: 不存在(ENOENT)回空之無原型物件; 其他讀取錯誤拋'failed to read <label>'; 檔首恰一個BOM(U+FEFF, 如經Windows之編輯器存檔)略過; 內容非JSON物件(含空檔、陣列、null)拋'invalid <label>: must be a JSON object'
function readRecord(fp, label) {
    let j = null
    try {
        j = fs.readFileSync(fp, 'utf8')
    }
    catch (err) {
        if (get(err, 'code') === 'ENOENT') {
            return Object.create(null)
        }
        throw mkErr(`failed to read ${label}`, err)
    }
    let o = null
    try {
        o = JSON.parse(j.charCodeAt(0) === 0xFEFF ? j.slice(1) : j) //檔首之BOM只移除恰一個(同fsReadJson), 其他位置之U+FEFF不處理; 寫回時不帶
    }
    catch (err) {
        o = null
    }
    let r = toKp(o)
    if (r === null) {
        throw new Error(`invalid ${label}: must be a JSON object`)
    }
    return r
}


//writeRecord, 以原子寫入(暫存檔再更名, 讀取端不會讀到寫一半之內容)寫紀錄檔; kp須為一般物件, 否則拋'invalid kp: must be an object'; 寫入失敗拋'failed to write <label>'
function writeRecord(fp, kp, label) {
    let r = toKp(kp)
    if (r === null) {
        throw new Error('invalid kp: must be an object')
    }
    let j = null
    try {
        j = JSON.stringify(r)
    }
    catch (err) {
        throw mkErr(`failed to write ${label}`, err)
    }
    let rw = fsWriteTextAtomic(fp, j)
    if (rw.error) {
        throw mkErr(`failed to write ${label}`, rw.error)
    }
}


export {
    mkErr,
    chkRecordFolder,
    toKp,
    readRecord,
    writeRecord
}
