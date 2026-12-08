//本檔為內部使用, 不由index匯出: base64字串格式規則之單一實作, 供isb64(判斷)與b642u8arr(解碼前之驗證)共用(排程第920項b輪)
//規則依RFC 4648 §4(字母表A-Z、a-z、0-9、+、/, 補齊字元=)與TC39之Uint8Array.fromBase64之預設模式(lastChunkHandling: 'loose'): 末段2或3字元可不補齊, 但長度模4為1之末段一律無效; 有補齊者須補齊正確
//不處理空白: 呼叫端自行決定(b642u8arr先剝除ASCII空白再驗證; isb64不剝除, 含空白即非base64字串)


//reB64, base64字母表, padding僅可出現於末端且至多2個
//RFC 4648 §3.3為MUST等級: 含字母表外之字元一律拒絕, 否則忽略非法字元會形成隱蔽通道、可繞過字串相等比較, 亦可能觸發實作缺陷
let reB64 = /^[A-Za-z0-9+/]*={0,2}$/

//rePadTail, 取末端連續padding
let rePadTail = /=+$/


/**
 * base64字串之格式缺陷，內部共用不對外
 *
 * @param {String} s 輸入字串(呼叫端已確認為原始字串)
 * @returns {String|null} 回傳缺陷種類：'alphabet'(含字母表外之字元，或padding不在末端、多於2個)、'single'(未補齊而末段僅1字元)、'pad1'(1個padding而末段非3字元)、'pad2'(2個padding而末段非2字元)；合乎規則(含空字串)回傳null
 */
function b64Fault(s) {

    //check, 字母表與padding位置
    if (!reB64.test(s)) {
        return 'alphabet'
    }

    //check, 長度與padding數須配對; 末段採loose(允許末段2或3字元不補padding), 但長度模4為1之末段一律無效
    let nPad = s.length - s.replace(rePadTail, '').length
    let nBody = s.length - nPad
    let mod = nBody % 4
    if (nPad === 0 && mod === 1) {
        return 'single'
    }
    if (nPad === 1 && mod !== 3) {
        return 'pad1'
    }
    if (nPad === 2 && mod !== 2) {
        return 'pad2'
    }

    return null
}


export default b64Fault
