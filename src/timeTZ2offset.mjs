import tz from './_tz.mjs'


/**
 * 帶時區之時間字串換成指定偏移之寫法(同一時刻)
 *
 * t與offset皆為必須參數：
 * t須為秒時間'YYYY-MM-DDTHH:mm:ss'或毫秒時間'YYYY-MM-DDTHH:mm:ss.SSS'加有效時區偏移('Z'或'±HH:mm'，HH為00~23、mm為00~59，同istimeTZ、istimemsTZ)，年份0000~9999；
 * offset須恰為有效偏移字串'Z'或'±HH:mm'；任一無效回傳''
 *
 * 回傳同一時刻於該偏移之時間字串，與輸入同精度(毫秒時間仍含毫秒)，偏移照所給之寫法('Z'即'Z')；計算後年份超出0000~9999回傳''
 *
 * 計算方式：時刻 = 牆鐘減原偏移，新牆鐘 = 時刻加新偏移，於UTC進行(跨日、月、年依格里曆)，不經本機時間與dayjs，故結果不受執行環境之時區影響；偏移為固定值，不含夏令時間(依IANA時區換算用date2strTZ)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/timeTZ2offset.test.mjs Github}
 * @memberOf wsemi
 * @param {String} t 輸入時間字串，含時區
 * @param {String} offset 輸入偏移字串'Z'或'±HH:mm'
 * @returns {String} 回傳時間字串，含所給之偏移，輸入無效或計算後年份超出0000~9999時回傳''
 * @example
 *
 * console.log(timeTZ2offset('2019-01-01T20:00:00Z', '+08:00'))
 * // => '2019-01-02T04:00:00+08:00'
 *
 * console.log(timeTZ2offset('2019-01-01T08:00:00.123+08:00', 'Z'))
 * // => '2019-01-01T00:00:00.123Z'
 *
 * console.log(timeTZ2offset('2019-01-01T08:00:00+08:00', '-05:30'))
 * // => '2018-12-31T18:30:00-05:30'
 *
 * console.log(timeTZ2offset('2019-01-01T08:00:00', '+08:00'))
 * // => '' (t須帶時區)
 *
 * console.log(timeTZ2offset('2019-01-01T08:00:00Z', '+0800'))
 * // => '' (offset無效)
 *
 */
function timeTZ2offset(t, offset) {

    //check, t為必須參數, 須帶有效偏移
    let p = tz.parseTimeAny(t, false)
    if (p === null || p.offM === null) {
        return ''
    }

    //check, offset為必須參數
    if (!tz.isOffset(offset)) {
        return ''
    }

    //w, 新牆鐘 = 原牆鐘 - 原偏移 + 新偏移
    let w = p.wall + (tz.offsetMin(offset) - p.offM) * 60000
    let r = tz.fmtWall(w, p.withMs)
    if (r === '') {
        return ''
    }

    return r + offset
}


export default timeTZ2offset
