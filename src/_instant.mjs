//本檔為內部使用, 不由index匯出(排程第864項)


/**
 * 取時刻輸入之epoch毫秒數(供date2str、datems2str、date2strTZ、datems2strTZ、date2dayTZ): 收有效之Date物件(以內建Date.prototype.getTime之內部槽判定, 不讀Symbol.toStringTag; 已撤銷之Proxy、偽造標籤之物件皆不收)
 * 或有限之原始數字(epoch毫秒; 小數依內建Date截去小數部分), 超出Date可表示之範圍(±8.64e15)者無效; 對任何輸入不拋錯
 * 數字字串不收(排程第868項): '2026'一類字串究為年份或毫秒無從分辨, 原當毫秒而靜默得1970-01-01起2.026秒之時刻(依時區顯示為1969-12-31或1970-01-01); 本家族之時刻參數為R-NUM-INPUT-01(數值輸入收字串型數字)之明示例外
 *
 * @param {*} v 輸入任意資料
 * @returns {Number|null} 回傳epoch毫秒數(整數), 無效回傳null
 */
function toInstantMs(v) {
    let t = NaN
    let isD = false
    try {
        t = Date.prototype.getTime.call(v) //非Date(含Proxy、偽造標籤者)拋TypeError
        isD = true
    }
    catch (err) {
        isD = false
    }
    if (!isD) {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
            return null
        }
        t = new Date(v).getTime() //TimeClip: 截去小數部分, 超出±8.64e15為NaN
    }
    if (!Number.isFinite(t)) { //無效之Date(Invalid Date)、超出範圍
        return null
    }
    return t === 0 ? 0 : t //-0視為0
}


export default toInstantMs
