import round from 'lodash-es/round.js'
import isenum from './isenum.mjs'
import optVal from './_optVal.mjs'


//idig: opt類參數(JSDoc [idig=0]), 有效整數且為小數位數(iseint, use: 'digits', 0~100), 非預期改用預設0
let RULE_IDIG = { fn: 'dig', name: 'idig', kind: 'eint', chk: { use: 'digits' } }


/**
 * 數字取指定小數位的字串
 * 為字串故可自動補0
 * console.log(1.005.toFixed(2)) //1.00
 * console.log(dig(1.005, 2)) //1.01
 * v須為有效數字(isenum: 有限數字，或去頭尾空白後為十進位寫法之數字字串)，其餘(Infinity、'Infinity'、'0x10'、'1e400'、'-'、''、null、包裝物件等)回傳空字串
 * 金額、數量等用途: 位數idig無效(非有效整數、負數、超過100、讀不到)時，本函數改用0(即取整數)為既定設計，行為不變，不拋錯也不警告；呼叫端須先以iseint(idig, { use: 'digits' })判定位數有效，再呼叫本函數，不要把無效位數交給本函數靜默取整(例如要兩位小數卻因位數無效而得整數字串)。
 * 精度限制(僅於說明，行為未改，以下為實測): 本函數以IEEE754雙精度之toFixed輸出，有效數字超過約15位(雙精度只保證約15位十進位有效數字；實測自17位起可見殘差)時，輸出含二進位浮點之殘差，例如dig(0.1, 17)得'0.10000000000000001'、dig(0.1, 20)得'0.10000000000000000555'(型別為string)、dig(0.1 + 0.2, 17)得'0.30000000000000004'；整數部分超過約15位時末位亦可能為二進位近似值(超過2^53即約9.007e15者確定如此)，例如dig(123456789012345680000, 2)得'123456789012345683968.00'；絕對值大於等於1e21時輸出為指數形且不補小數位，例如dig(1e21, 2)得'1e+21'、dig(1e25, 0)得'1e+25'、dig(-1e21, 2)得'-1e+21'(絕對值1e20者仍為一般寫法，dig(1e20, 2)得'100000000000000000000.00')。需要精確十進位者(如大額金額、超過15位有效數字之數值)請另用十進位字串之方式處理，不要依賴本函數。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/dig.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} v 輸入數值，需為有效數字(數字或數字字串，定義見isenum，不收Infinity與'0x10'等)，非有效數字時回傳空字串
 * @param {Integer} [idig=0] 輸入指定小數位整數，須為有效整數且介於0至100(iseint之use:'digits'，toFixed之範圍，可為字串型數字)，非預期之輸入(含Infinity、負數、小數、超過100、'0x10'、包裝物件)視為未給而改用預設0(舊版回傳空字串或拋RangeError)，預設為0
 * @returns {String} 回傳取指定小數位的字串，v非有效數字時回傳空字串
 * @example
 *
 * console.log(dig(0.123456789, 3))
 * // => '0.123'
 *
 * console.log(dig(0.123456789, 4))
 * // => '0.1235'
 *
 * console.log(dig(' 1.005 ', 2))
 * // => '1.01'
 *
 * console.log(dig(Infinity, 2))
 * // => '' (舊版為'NaN')
 *
 * console.log(dig('0x10', 2))
 * // => '' (舊版為'16.00')
 *
 * console.log(dig(1.25, Infinity))
 * // => '1' (idig非預期改用預設0; 舊版拋RangeError)
 *
 */
function dig(v, idig = 0) {

    //check
    if (!isenum(v)) {
        return ''
    }

    //idig, opt類參數(JSDoc [idig=0])以iseint判定(帳本G17、R-OPT-VAL-01, 同digExp): 須為有效整數且為小數位數(0~100, toFixed之範圍), 非預期(含Infinity、負數、小數、超過100、'0x10'、包裝物件)視為未給、改用預設0(原回空字串或toFixed拋RangeError); 無opt物件可帶debug, 故不警告
    idig = optVal(idig, 0, RULE_IDIG)

    v = Number(v) //檢測之值即為使用之值(去頭尾空白後Number)
    let r = round(v, idig).toFixed(idig) //IEEE754, toFixed回傳為string

    return r
}


export default dig
