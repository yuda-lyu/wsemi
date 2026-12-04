import tz from './_tz.mjs'


//UNITS, 單位 → 毫秒數(固定長度; 日為86400000毫秒)
let UNITS = {
    milliseconds: 1,
    seconds: 1000,
    minutes: 60000,
    hours: 3600000,
    days: 86400000,
}


/**
 * 取兩時間字串之時間差(tEnd減tStart)，以指定單位表示
 *
 * tStart、tEnd、unit皆為必須參數：
 * tStart與tEnd須同為帶時區或同為不帶時區之時間字串：
 * 1. 帶時區：秒時間'YYYY-MM-DDTHH:mm:ss'或毫秒時間'YYYY-MM-DDTHH:mm:ss.SSS'加有效偏移('Z'或'±HH:mm'，HH為00~23、mm為00~59，同istimeTZ、istimemsTZ)，依其偏移換算為絕對時刻後相減(兩者偏移可不同)；
 * 2. 不帶時區：日時間'YYYY-MM-DD'(視為00:00:00)、秒時間或毫秒時間(同isday、istime、istimems)，視為同一固定時區之牆鐘時刻(無夏令時間)相減，不經本機時間；
 * 一帶時區一不帶時區(無法判定時刻)或任一無效回傳null；年份0000~9999；
 * unit須為'milliseconds'、'seconds'、'minutes'、'hours'、'days'之一(日為固定86400000毫秒)，無效回傳null
 *
 * 回傳數值，tEnd晚於tStart為正、早於為負；不取整(如90分鐘以'hours'得1.5)，需整數者請自行Math.trunc、Math.floor或Math.ceil
 *
 * 計算方式：不經本機時間與dayjs，故結果不受執行環境之時區影響(帶時區者依所給偏移；不帶時區者為牆鐘差，如本機夏令起始日之00:00至次日00:00仍為1日)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getTimeDiff.test.mjs Github}
 * @memberOf wsemi
 * @param {String} tStart 輸入開始時間字串
 * @param {String} tEnd 輸入結束時間字串
 * @param {String} unit 輸入單位字串，'milliseconds'、'seconds'、'minutes'、'hours'或'days'
 * @returns {Number|null} 回傳時間差數值，輸入無效時回傳null
 * @example
 *
 * console.log(getTimeDiff('2019-01-01T00:00:00+08:00', '2019-01-01T01:30:00+08:00', 'hours'))
 * // => 1.5
 *
 * console.log(getTimeDiff('2019-01-01T00:00:00Z', '2019-01-01T08:00:00+08:00', 'milliseconds'))
 * // => 0 (同一時刻)
 *
 * console.log(getTimeDiff('1974-04-01', '1974-04-02T12:00:00', 'days'))
 * // => 1.5
 *
 * console.log(getTimeDiff('2019-01-01T00:00:00.500Z', '2019-01-01T00:00:01.000Z', 'seconds'))
 * // => 0.5
 *
 * console.log(getTimeDiff('2019-01-01T00:00:00Z', '2019-01-01T08:00:00', 'hours'))
 * // => null (一帶時區一不帶時區)
 *
 */
function getTimeDiff(tStart, tEnd, unit) {

    //check, tStart、tEnd為必須參數
    let a = tz.parseTimeAny(tStart, true)
    let b = tz.parseTimeAny(tEnd, true)
    if (a === null || b === null) {
        return null
    }
    if ((a.offM === null) !== (b.offM === null)) {
        return null
    }

    //check, unit為必須參數, 須為可選集合之一(只認自有之鍵)
    if (typeof unit !== 'string' || !Object.prototype.hasOwnProperty.call(UNITS, unit)) {
        return null
    }

    //時刻: 帶時區者為牆鐘減偏移, 不帶時區者為牆鐘(同一固定時區)
    let ta = a.offM === null ? a.wall : a.wall - a.offM * 60000
    let tb = b.offM === null ? b.wall : b.wall - b.offM * 60000

    let r = (tb - ta) / UNITS[unit]

    return r === 0 ? 0 : r //-0視為0
}


export default getTimeDiff
