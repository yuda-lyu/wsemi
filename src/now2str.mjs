import nowLocal from './_nowLocal.mjs'


/**
 * 取得目前至秒時間
 *
 * 回傳'YYYY-MM-DDTHH:mm:ss±HH:mm'，為執行環境之本機時區之現在時間(本機時區依執行環境，如Node.js之TZ環境變數；指定時區請用genClockTZ或date2strTZ)，年份為4位數
 *
 * 格式化不經dayjs之format(排程第864項起)：不受使用端dayjs全域語系與外掛影響(修前於preParsePostFormat外掛加阿拉伯語系時數字成在地字形)，偏移取自本機時間之牆鐘與時刻之差(不捨入至15分)，不需dayjs；
 * 任意時刻轉字串用date2str
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/now2str.test.mjs Github}
 * @memberOf wsemi
 * @returns {String} 回傳目前至秒時間字串，含時區偏移
 * @example
 *
 * console.log(now2str())
 * // => '2026-12-04T08:00:00+08:00' (本機時區為Asia/Taipei時之例)
 *
 */
function now2str() {
    let { iso } = nowLocal()
    if (iso === '') {
        return ''
    }
    return iso.slice(0, 19) + iso.slice(23) //去除'.SSS'
}


export default now2str
