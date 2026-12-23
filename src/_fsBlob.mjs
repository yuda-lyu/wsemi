import fsMissFns from './_fsMissFns.mjs'
import isblob from './isblob.mjs'
import isfile from './isfile.mjs'
import { fsPlainErr } from './_fsErrMsg.mjs'


//本檔為內部使用, 不由index匯出: 注入之fs沒有讀取串流(createReadStream)而有openAsBlob者(例如瀏覽器內以使用者選入之File為內容之fs), 檔案雜湊改以Blob計算(getFileBasicHash、getFileXxHash), 不需opt.crypto
//  有createReadStream者不論有無openAsBlob皆走原途徑(串流加opt.crypto.createHash), 行為不變


//BLOB_HASH_TYPES, 以Blob計算時opt.type之允許集合: 只收crypto.getHashes()亦有之名稱, 使同一opt.type於兩種途徑皆有效且雜湊值相同(getFileBasicHash另收之'MD5'、'SHA-256'等別名不在getHashes()內, 不收)
let BLOB_HASH_TYPES = ['md5', 'sha1', 'sha256', 'sha384', 'sha512']


//isBlobFs, 注入之fs是否須以Blob計算雜湊; 缺漏或不可讀之fs為false, 由後續之相依檢查依原途徑回報, 不拋錯
function isBlobFs(fs) {
    return fsMissFns(fs, ['createReadStream']).length > 0 && fsMissFns(fs, ['openAsBlob']).length === 0
}


//openBlob, 以fs.openAsBlob取檔案之Blob(內容於計算時才分塊讀取, 不整份載入記憶體), 回傳非Blob者為相依無效而拋錯; 內容讀不到或讀不全(含選入後被刪除而大小為0者)由計算時之_blobChunks判定, 此處不另查
async function openBlob(fp, fs) {
    let b = await fs.openAsBlob(fp)
    if (!isblob(b) && !isfile(b)) {
        throw fsPlainErr('invalid opt.fs: must be an object providing openAsBlob returning a Blob')
    }
    return b
}


export { BLOB_HASH_TYPES, isBlobFs, openBlob }
