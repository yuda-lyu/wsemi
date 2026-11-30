/**
 * 訊息內之程式常數(函數名、鍵名、參數名、種類描述)之淨化，內部共用不對外(getOptReader與chkPath共用)
 *
 * 非空字串才用且至多取前length字元；其中C0與C1控制字元、零寬與方向控制字元(U+200B~U+200F、U+2028~U+202E、U+2066~U+2069)、孤立之代理碼元(含截斷而成者)換成?；其餘(非字串、空字串)取fallback；不拋錯
 *
 * @param {*} v 輸入任意值
 * @param {Number} length 輸入至多取之字元數
 * @param {String} fallback 輸入v非有效字串時之替代字串
 * @returns {String} 回傳淨化後之字串
 */
function safeText(v, length, fallback) {
    if (typeof v !== 'string' || v === '') {
        return fallback
    }
    return v.slice(0, length).replace(/[\u{0}-\u{1f}\u{7f}-\u{9f}\u{200b}-\u{200f}\u{2028}-\u{202e}\u{2066}-\u{2069}\u{d800}-\u{dfff}]/gu, '?') // eslint-disable-line no-control-regex
}


export default safeText
