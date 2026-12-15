import round from 'lodash-es/round.js'
import Decimal from 'decimal.js'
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
 * 輸出為十進位字串(第1081項⑪，ws1215c): 取位規則仍為lodash round(正數半數進位、負數半數朝零，如dig(-1.005, 2)為'-1.00'、dig(-0.4, 0)為'0')，其結果再以decimal.js展開為一般十進位寫法並補零至idig位小數，故不含二進位浮點之殘差(dig(0.1, 20)為'0.10000000000000000000'、dig(1234567.1, 12)為'1234567.100000000000'、dig(0.1 + 0.2, 18)為'0.300000000000000040')，絕對值大於等於1e21亦不為指數形(dig(1e21, 2)為'1000000000000000000000.00'、dig(-1e25, 0)為'-10000000000000000000000000')。有效數字超過約15位者，其值即輸入之雙精度數字(最短十進位表示)，並非更精確之值：整數部分超過約15位時，末位以後補零(dig(123456789012345680000, 2)為'123456789012345680000.00'，修前為二進位近似值'123456789012345683968.00')；需要精確十進位者(如大額金額、超過15位有效數字之數值)請另用十進位字串之方式處理，不要依賴本函數。與修前之輸出：Number(輸出)相同，有效數字(整數位數加小數位數)小於16者文字逐位相同(隨機對拍見test/digDecimal.test.mjs)；digExp與cfinancial經本函數一併改變(同上)。另，絕對值乘以10之idig次方超過雙精度上限(約1.797e308)者經lodash round溢位為NaN，輸出為'NaN'(如dig(1e308, 2)，修前亦同，未改)。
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
    let r = new Decimal(round(v, idig)).toFixed(idig) //取位規則(lodash round, 負數之半數處置)不變, 再以decimal.js展開為十進位字串: 補零至idig位小數, 無二進位浮點之殘差, 絕對值大於等於1e21亦不為指數形(修前以IEEE754之toFixed輸出)

    return r
}


export default dig
