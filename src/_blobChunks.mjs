import { fsStateErr } from './_fsErrMsg.mjs'


//本檔為內部使用, 不由index匯出: 逐塊讀取Blob或File完整內容之單一擁有者(getFileBasicHash、getFileXxHash共用), 讀不到或讀不全即拋錯, 不得以部分內容或空內容算出雜湊而當成功


//MSG_BLOB_CONTENT, 本庫判定內容不完整之固定訊息(不含檔名與輸入值)
let MSG_BLOB_CONTENT = 'can not read the whole content: the file may have been changed or removed'


//errContent, 讀得之位元組數與應有大小不符: 屬狀態不合而非引數無效, 帶code 'E_SIZE_MISMATCH'(與下載及複製之大小不符同一代碼, R-FS-STATEERR-01)
function errContent() {
    return fsStateErr(MSG_BLOB_CONTENT, 'E_SIZE_MISMATCH')
}


/**
 * 依序逐塊讀取Blob或File之完整內容，內部共用不對外
 *
 * 大小只於開頭讀一次：瀏覽器內使用者選入之File，其檔案於途中被刪除或改動者大小可能變動，每塊重讀大小會提早結束而只算到前段；
 * 大小為0者仍實際讀一次：檔案於選入後被刪除或清空者大小亦為0，不讀取即無從分辨，讀不到者照拋原錯誤，讀得非0位元組者亦拋錯，真正之空檔不呼叫onChunk；
 * 每塊之位元組數須恰為該塊應有之長度，不等即拋固定訊息
 *
 * @param {Blob|File} inp 輸入Blob或File
 * @param {Integer} chunkSize 輸入每塊位元組數，須為正整數(由呼叫端檢核)
 * @param {Function} onChunk 輸入每塊內容之處理函數，以(Uint8Array)依序呼叫
 * @returns {Promise} 回傳Promise，讀完resolve(undefined)；讀取失敗reject原錯誤值，內容不完整reject帶code 'E_SIZE_MISMATCH'之Error
 */
async function readBlobChunks(inp, chunkSize, onChunk) {

    //size, 只讀一次
    let size = inp.size

    //check, 大小為0者實際讀一次
    if (!(size > 0)) {
        let ab = await inp.arrayBuffer()
        if (ab.byteLength !== 0) {
            throw errContent()
        }
        return
    }

    for (let offset = 0; offset < size; offset += chunkSize) {
        let ab = await inp.slice(offset, offset + chunkSize).arrayBuffer() //超出大小之訖點由slice自行截至檔尾
        if (ab.byteLength !== Math.min(chunkSize, size - offset)) {
            throw errContent()
        }
        onChunk(new Uint8Array(ab))
    }

}


export { MSG_BLOB_CONTENT }
export default readBlobChunks
