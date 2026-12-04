import nowLocal from './_nowLocal.mjs'


/**
 * 取得目前至秒時間，產生無特殊字串之時間戳
 *
 * 回傳'YYYYMMDDHHmmss'(14位數字)，為執行環境之本機時區之現在時間(本機時區依執行環境，如Node.js之TZ環境變數；指定時區請用genClockTZ(timeZone).stamp8())，年份為4位數
 *
 * 格式化不經dayjs之format(排程第864項起)：不受使用端dayjs全域語系與外掛影響(修前於preParsePostFormat外掛加阿拉伯語系時成在地字形)，不需dayjs
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/now2strp.test.mjs Github}
 * @memberOf wsemi
 * @returns {String} 回傳目前至秒時間字串
 * @example
 *
 * console.log(now2strp())
 * // => '20261204080000' (本機時區為Asia/Taipei時之例)
 *
 */
function now2strp() {
    let { wall } = nowLocal()
    return wall.slice(0, 19).replace(/[-T:]/g, '')
}


export default now2strp
