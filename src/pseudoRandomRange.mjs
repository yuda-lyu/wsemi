import rangeVal from './_rangeVal.mjs'
import pseudoRandom from './pseudoRandom.mjs'


//vstart, vend: 範圍參數, 未給(undefined或null)用預設0與1; 有給則須為有效數字(isenum, 無範圍限制), 否則throw Error('invalid vstart: must be a valid number')等, 訊息不帶值(使用者2026-11-12, dspec〈輸入參數之檢測機制〉§11 Q1-b: 隨機範圍無效即同步拋錯, 不再視為opt類而改用預設), 由_rangeVal.mjs統一判定
//seed由pseudoRandom檢測: undefined用預設'start1', 給了而非字串亦非有限數字即throw(範圍參數先檢)


/**
 * 產生位於指定範圍內偽隨機數，值域為[vstart,vend)，代表值會大於等於vstart但小於vend
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pseudoRandomRange.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} [vstart=0] 輸入範圍最小值，未給(undefined或null)時用預設0；有給則須為有效數字(數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效數字、Infinity、'0x10'、包裝物件、非數字字串、布林等)throw Error('invalid vstart: must be a valid number')，訊息不帶輸入值
 * @param {Number|String} [vend=1] 輸入範圍最大值，規則同vstart，未給時用預設1，非預期之輸入throw Error('invalid vend: must be a valid number')；若vstart大於vend則拋出錯誤
 * @param {Integer|Number|String} [seed='start1'] 輸入種子seed，給予'start1'為使用初始值1並且隨呼叫次數自增，若為其他有限數字或字串則代表使用為指定seed(處理方式同pseudoRandom)；undefined為未給，其他型別(null、布林、NaN、±Infinity、BigInt、包裝物件、物件、陣列等)throw Error('invalid seed: must be a string or a valid number')，預設'start1'
 * @returns {Number} 回傳位於指定範圍內隨機數字
 * @throws {Error} vstart或vend有給而非有效數字時throw Error('invalid vstart: must be a valid number')或Error('invalid vend: must be a valid number')(先檢vstart)；vstart大於vend時throw Error('invalid vstart: must be <= vend')；seed給了而非字串亦非有限數字時throw Error('invalid seed: must be a string or a valid number')(範圍參數先檢；訊息不帶值)
 * @example
 *
 * let r
 *
 * r = pseudoRandomRange()
 * console.log('pseudoRandomRange', r)
 * // => pseudoRandomRange 0.4170219984371215 (預設範圍為0至1)
 *
 * r = pseudoRandomRange(0, 1)
 * console.log('pseudoRandomRange(0,1)', r)
 * // => pseudoRandomRange(0,1) 0.43599490262567997 //因第2次呼叫故值會不同, 但維持呼叫次數順序時重複執行仍會相同
 *
 * r = pseudoRandomRange(12.3, 456.7)
 * console.log('pseudoRandomRange(12.3, 456.7)', r)
 * // => pseudoRandomRange(12.3, 456.7) 257.074588704668
 *
 * r = pseudoRandomRange(null, null, 123)
 * console.log('pseudoRandomRange(null, null, 123)', r)
 * // => pseudoRandomRange(null, null, 123) 0.6964691872708499
 *
 * r = pseudoRandomRange(null, null, 12.3)
 * console.log('pseudoRandomRange(null, null, 12.3)', r)
 * // => pseudoRandomRange(null, null, 12.3) 0.15416284161619842
 *
 * r = pseudoRandomRange(null, null, 'abc')
 * console.log('pseudoRandomRange(null, null, "abc")', r)
 * // => pseudoRandomRange(null, null, 'abc') 0.37187377572990954
 *
 * r = pseudoRandomRange(null, null, 'abc')
 * console.log('pseudoRandomRange(null, null, "abc")', r)
 * // => pseudoRandomRange(null, null, 'abc') 0.37187377572990954
 *
 * r = pseudoRandomRange(null, null, 'def')
 * console.log('pseudoRandomRange(null, null, "def")', r)
 * // => pseudoRandomRange(null, null, 'def') 0.9743434484116733
 *
 * r = pseudoRandomRange(null, null, 'BH01S123')
 * console.log('pseudoRandomRange(null, null, "BH01S123")', r)
 * // => pseudoRandomRange(null, null, 'BH01S123') 0.9867715470027179
 *
 * r = pseudoRandomRange(null, null, 'BH-01:S-123')
 * console.log('pseudoRandomRange(null, null, "BH-01:S-123")', r)
 * // => pseudoRandomRange(null, null, 'BH-01:S-123') 0.9579511017072946
 *
 * r = pseudoRandomRange(12.3, 456.7, 123)
 * console.log('pseudoRandomRange(12.3, 456.7, 123)', r)
 * // => pseudoRandomRange(12.3, 456.7, 123) 321.81090682316574
 *
 * r = pseudoRandomRange(12.3, 456.7, 12.3)
 * console.log('pseudoRandomRange(12.3, 456.7, 12.3)', r)
 * // => pseudoRandomRange(12.3, 456.7, 12.3) 80.80996681423858
 *
 * r = pseudoRandomRange(12.3, 456.7, 'abc')
 * console.log('pseudoRandomRange(12.3, 456.7,"abc")', r)
 * // => pseudoRandomRange(12.3, 456.7, 'abc') 177.5607059343718
 *
 * r = pseudoRandomRange(12.3, 456.7, 'abc')
 * console.log('pseudoRandomRange(12.3, 456.7,"abc")', r)
 * // => pseudoRandomRange(12.3, 456.7, 'abc') 177.5607059343718
 *
 * r = pseudoRandomRange(12.3, 456.7, 'def')
 * console.log('pseudoRandomRange(12.3, 456.7,"def")', r)
 * // => pseudoRandomRange(12.3, 456.7, 'def') 445.2982284741476
 *
 * r = pseudoRandomRange(12.3, 456.7, 'BH01S123')
 * console.log('pseudoRandomRange(12.3, 456.7,"BH01S123")', r)
 * // => pseudoRandomRange(12.3, 456.7, 'BH01S123') 450.8212754880078
 *
 * r = pseudoRandomRange(12.3, 456.7, 'BH-01:S-123')
 * console.log('pseudoRandomRange(12.3, 456.7,"BH-01:S-123")', r)
 * // => pseudoRandomRange(12.3, 456.7, 'BH-01:S-123') 438.0134695987217
 *
 */
function pseudoRandomRange(vstart = 0, vend = 1, seed = 'start1') {

    //vstart, 未給用預設0, 有給而無效throw(訊息不帶值), 有效則取轉換值
    vstart = rangeVal(vstart, 0, 'vstart', 'enum')

    //vend, 未給用預設1, 有給而無效throw(訊息不帶值), 有效則取轉換值
    vend = rangeVal(vend, 1, 'vend', 'enum')

    //check
    if (vstart > vend) {
        throw new Error('invalid vstart: must be <= vend')
    }

    //pseudoRandom, [0,1)
    let pr = pseudoRandom(seed)

    //r
    let rng = vend - vstart
    let r = pr * rng + vstart

    return r
}


export default pseudoRandomRange
