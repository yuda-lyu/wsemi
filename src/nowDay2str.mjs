import nowLocal from './_nowLocal.mjs'


/**
 * 取得目前至日時間
 *
 * 回傳'YYYY-MM-DD'，為執行環境之本機時區之今日(本機時區依執行環境，如Node.js之TZ環境變數；指定時區之今日請用genClockTZ(timeZone).date8()或date2dayTZ)，年份為4位數
 *
 * 日期取本機之真實牆鐘(偏移含秒之地方平時亦不捨入)；格式化不經dayjs之format(排程第864項起)：不受使用端dayjs全域語系與外掛影響(修前於preParsePostFormat外掛加阿拉伯語系時得'٢٠٢٦-١٢-٠٤')，不需dayjs
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/nowDay2str.test.mjs Github}
 * @memberOf wsemi
 * @returns {String} 回傳目前至日時間字串
 * @example
 *
 * console.log(nowDay2str())
 * // => '2026-12-04' (本機時區為Asia/Taipei時之例)
 *
 */
function nowDay2str() {
    let { wall } = nowLocal()
    return wall.slice(0, 10)
}


export default nowDay2str
