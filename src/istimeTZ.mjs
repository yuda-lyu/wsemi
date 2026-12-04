import tz from './_tz.mjs'
import isestr from './isestr.mjs'


/**
 * 判斷是否為秒時間，含時區
 *
 * 年份限0000~9999(含0000~0099，不將兩位數年份對映為1900~1999)，須為標準寫法'YYYY-MM-DDTHH:mm:ss'加時區('Z'或'±HH:mm')
 * 只收無小數秒者：帶毫秒(恰3位小數，如'2019-01-01T12:34:56.789+08:00'，含Date.prototype.toISOString之結果)須用istimemsTZ；其他小數位數兩者皆為false，可能帶或不帶毫秒者請以istimeTZ(v) || istimemsTZ(v)判定
 * 驗證方式：去除時區後，依該時區之固定偏移逐欄驗證(年、月、日依格里曆之閏年，時0~23、分0~59、秒0~59)，不經本機時間往返比對，故結果不受執行環境之時區影響(本機時區之夏令空窗內之時刻，帶時區者仍為有效)；時區須為有效之UTC偏移(ISO 8601、RFC 3339)：'Z'或'±HH:mm'(HH為00~23、mm為00~59，'-00:00'亦收)；不收'±HHmm'、'±HH'、小寫'z'，以'|'為符號或超出範圍之偏移(如'+24:00'、'+99:99'、'+08:60')為false(排程第864項起；修前寬鬆收錄)
 * 不需dayjs(排程第864項起，dayjs不可用時不再拋'invalid dayjs')
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/istimeTZ.test.mjs Github}
 * @memberOf wsemi
 * @param {String} v 輸入秒時間字串，含時區
 * @returns {Boolean} 回傳是否為秒時間布林值
 * @example
 *
 * console.log(istimeTZ('2019-01-01T12:34:56:789+08:00'))
 * // => false
 *
 * console.log(istimeTZ('2019-01-01T12:34:56+08:00'))
 * // => true
 *
 * console.log(istimeTZ('2019-01-01T12:34:56Z'))
 * // => true
 *
 * console.log(istimeTZ('2019-01-01T12:34:56A'))
 * // => false
 *
 * console.log(istimeTZ('2019-01-01T12:34:56+24:00'))
 * // => false
 *
 * console.log(istimeTZ('2019-01-01T12:34:56|08:00'))
 * // => false
 *
 * console.log(istimeTZ(new Date('2019-01-01T12:34:56Z').toISOString()))
 * // => false ('2019-01-01T12:34:56.000Z'帶毫秒, 用istimemsTZ)
 *
 * console.log(istimeTZ('2019-01-01'))
 * // => false
 *
 */
function istimeTZ(v) {

    //check
    if (!isestr(v)) {
        return false
    }

    //check tz
    if (!tz.checkTZ(v)) {
        return false
    }

    //t
    let t = tz.delTZ(v)

    //不需dayjs: 排程第864項起不再於dayjs不可用時拋'invalid dayjs'(timeTZ2past等經dayjs解析者, 有效輸入仍於解析時拋出)

    //checkTZ只收有效偏移('Z'或'±HH:mm'; 排程第864項起, 修前寬鬆收錄者已拒收)
    //依該時區(固定偏移)逐欄驗證時刻, 不經本機時間往返比對(原以本機時區解析再format比對, 於本機時區之夏令空窗內差1小時而誤判無效; 使用者2026-11-15裁定表〈十四〉, 排程第428項)
    return tz.isWallTime(t, false)
}


export default istimeTZ
