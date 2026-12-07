import Decimal from 'decimal.js'
import get from 'lodash-es/get.js'
import isenum from './isenum.mjs'
import iseint from './iseint.mjs'
import pickOpt from './_pickOpt.mjs'


/**
 * 數字或字串四捨五入至指定位數(0位為整數)
 *
 * v須為有效數字(isenum: 有限數字，或去頭尾空白後為十進位寫法之數字字串)，其餘(Infinity、'Infinity'、'0x10'、'1e400'、'-'、''、null、包裝物件等)回傳空字串；
 * idig屬選填參數，須為0~100之有效整數(iseint，use為'digits')，不是則用預設0，不報錯。
 * 半位之處理：v為數字時以其十進位文字(即JS印出之最短表示，String(v))逐位取捨(Decimal；唯正負號保留數值本身之號，-0與捨入為零之負數得-0，而String(-0)為'0')，不以其二進位值或二進位乘積計算，故與Math.round(v * 10 ** idig) / 10 ** idig在半位附近互有不同(排程第917項b輪，第912項：使用端對拍運算所得之浮點100001筆中448筆不同)：
 * 如round(1.005, 2)為1.01(印出為1.005，第3位5進位)，而Math.round(1.005 * 100) / 100為1(乘積為100.49999999999999)；運算所得之6.0649999999999995以round(_, 2)為6.06(印出之文字第3位為4)，而Math.round(_ * 100) / 100為6.07(乘積捨入為606.5)。
 * 兩者不可互換；要與Math.round(x * 100) / 100逐位相同者請直接用該式，要以印出之十進位文字取捨者用本函數。數字字串則依其文字本身取捨(不經Number先捨入)。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/round.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} v 輸入數值，需為有效數字(數字或數字字串，定義見isenum，不收Infinity與'0x10'等)，非有效數字時回傳空字串
 * @param {Integer} [idig=0] 輸入指定位數，需為0~100之有效整數(數字或數字字串，定義見iseint之use為digits)，非有效時改用預設0，預設0
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {String} [opt.rounding='ROUND_HALF_UP'] 輸入取捨方式，可選'ROUND_HALF_UP'代表四捨五入或'ROUND_HALF_EVEN'代表四捨六入五成雙，預設'ROUND_HALF_UP'
 * @returns {Number} 回傳四捨五入的數字，v非有效數字時回傳空字串
 * @example
 *
 * console.log(round(1.5))
 * // => 2
 *
 * console.log(round('1.5'))
 * // => 2
 *
 * console.log(round(-1.5))
 * // => -2 (四捨五入不看正負號得-2)
 *
 * console.log(round('125abc'))
 * // => ''
 *
 * console.log(round(9.83501, 2))
 * // => 9.84
 *
 * console.log(round(9.8350, 2))
 * // => 9.84
 *
 * console.log(round(9.82501, 2))
 * // => 9.83
 *
 * console.log(round(9.8250, 2))
 * // => 9.83
 *
 * console.log(round(9.8249, 2))
 * // => 9.82
 *
 * console.log(round(12.6449, 2))
 * // => 12.64
 *
 * console.log(round(12.645, 2))
 * // => 12.65
 *
 * console.log(round(12.6451, 2))
 * // => 12.65
 *
 * console.log(round(12.65, 2))
 * // => 12.65
 *
 * console.log(round(12.64, 2))
 * // => 12.64
 *
 * console.log(round(12.6, 2))
 * // => 12.6
 *
 * console.log(round(12, 2))
 * // => 12
 *
 * console.log(round(9.83501, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 9.84
 *
 * console.log(round(9.8350, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 9.84 (四捨六入五成雙, 第3位5進位得9.84)
 *
 * console.log(round(9.82501, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 9.83
 *
 * console.log(round(9.8250, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 9.82 (四捨六入五成雙, 第3位5捨去得9.82)
 *
 * console.log(round(9.8249, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 9.82
 *
 * console.log(round(12.6449, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 12.64
 *
 * console.log(round(12.645, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 12.64 (四捨六入五成雙, 第3位5捨去得12.64)
 *
 * console.log(round(12.6451, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 12.65
 *
 * console.log(round(12.65, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 12.65
 *
 * console.log(round(12.64, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 12.64
 *
 * console.log(round(12.6, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 12.6
 *
 * console.log(round(12, 2, { rounding: 'ROUND_HALF_EVEN' }))
 * // => 12
 *
 * console.log(round(' 1.5 '))
 * // => 2
 *
 * console.log(round(Infinity))
 * // => ''
 *
 * console.log(round('0x10'))
 * // => ''
 *
 * console.log(round(1.2345, 101))
 * // => 1 (idig非0~100之有效整數, 改用預設0)
 *
 * console.log(round(1.005, 2), Math.round(1.005 * 100) / 100)
 * // => 1.01 1 (本函數依印出之文字'1.005'取捨; 後者之乘積為100.49999999999999)
 *
 * console.log(round(6.0649999999999995, 2), Math.round(6.0649999999999995 * 100) / 100)
 * // => 6.06 6.07 (本函數依印出之文字取捨; 後者之乘積捨入為606.5)
 *
 */
function round(v, idig = 0, opt = {}) {

    //idig, 非0~100之有效整數(含數字字串)則用預設0, 其後一律使用轉換值
    if (!iseint(idig, { use: 'digits' })) {
        idig = 0
    }
    idig = Number(idig)

    //opt, 取快照: 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯
    let optSnap = pickOpt(opt, ['rounding'], [])

    //rounding
    let rounding = get(optSnap, 'rounding', '')
    if (rounding !== 'ROUND_HALF_UP' && rounding !== 'ROUND_HALF_EVEN') {
        rounding = 'ROUND_HALF_UP'
    }

    //check
    if (!isenum(v)) {
        return ''
    }

    //v為字串時去頭尾空白(Decimal不接受前後空白), 檢測之值即為使用之值
    //decimal也支援數字字串輸入, 直接解析字串可保留多餘位數(不經Number先捨入), 故不轉Number
    if (typeof v === 'string') {
        v = v.trim()
    }

    //r
    let r = new Decimal(v).toDecimalPlaces(idig, Decimal[rounding]).toNumber()

    return r
}


export default round
