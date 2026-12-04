import tz from './_tz.mjs'
import iseint from './iseint.mjs'


//本檔為內部使用, 不由index匯出(排程第864項)


/**
 * 時間字串加減固定長度之時間(供addHour、addMinute、addSecond之單一實作): t須為秒時間、毫秒時間或其帶有效偏移者(同istime、istimems、istimeTZ、istimemsTZ),
 * n須為安全整數(iseint, 數字字串亦可); 牆鐘時刻(視為UTC之毫秒數)加n*unitMs, 由內建Date依格里曆進位至日、月、年, 不經本機時間;
 * 帶偏移者偏移不變(固定偏移下牆鐘之加減即時刻之加減), 回傳與輸入同精度、同偏移寫法('Z'維持'Z')之字串
 *
 * @param {*} t 輸入時間字串
 * @param {*} n 輸入加減之數量
 * @param {Number} unitMs 輸入單位毫秒數
 * @returns {String} 回傳時間字串, 輸入無效或結果年份超出0000~9999時回傳''
 */
function addTime(t, n, unitMs) {

    //check, t為必須參數
    let p = tz.parseTimeAny(t, false)
    if (p === null) {
        return ''
    }

    //check, n為必須參數, 須為安全整數(數字字串亦可), 其後只用轉換後之值
    if (!iseint(n, { use: 'safe' })) {
        return ''
    }
    n = Number(n)

    //w, 結果之牆鐘; n極大者超出Date可表示之範圍為NaN, fmtWall回傳''
    let w = p.wall + n * unitMs
    let r = tz.fmtWall(w, p.withMs)
    if (r === '') {
        return ''
    }

    return r + p.offStr
}


export default addTime
