import tz from './_tz.mjs'
import isestr from './isestr.mjs'


/**
 * 判斷是否為日時間
 *
 * 年份限0000~9999(含0000~0099，不依dayjs將兩位數年份對映為1900~1999，見_dayjs.mjs)，須為標準寫法'YYYY-MM-DD'；不需dayjs(排程第864項起，dayjs不可用時不再拋'invalid dayjs')
 *
 * 逐欄驗證年、月、日(依格里曆之閏年)是否在範圍內，不經本機時間往返比對，故結果不受執行環境之時區影響(本機時區整日被跳過之日，如Pacific/Apia之2011-12-30，亦為有效)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isday.test.mjs Github}
 * @memberOf wsemi
 * @param {String} v 輸入日時間字串
 * @returns {Boolean} 回傳是否為日時間布林值
 * @example
 *
 * console.log(isday('2019-01-01'))
 * // => true
 *
 */
function isday(v) {

    //check
    if (!isestr(v)) {
        return false
    }

    //不需dayjs: 排程第864項起不再於dayjs不可用時拋'invalid dayjs'(判定不經dayjs, 原守門只為維持失敗形式, 卻使只用本函數之下游UMD內嵌dayjs)

    //逐欄驗證, 不經本機時間往返比對(原以本機時區解析再format比對, 於本機時區整日被跳過之日誤判無效; 排程第428項)
    return tz.isWallDay(v)
}


export default isday
