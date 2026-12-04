import rangeVal from './_rangeVal.mjs'
import pseudoRandom from './pseudoRandom.mjs'


//vstart, vend: 範圍參數, 未給(undefined或null)用預設0與100; 有給則須為有效整數(iseint, use: 'safe'), 否則throw Error('invalid vstart: must be an integer')等, 訊息不帶值(使用者2026-11-12, dspec〈輸入參數之檢測機制〉§11 Q1-b: 隨機範圍無效即同步拋錯, 不再視為opt類而改用預設), 由_rangeVal.mjs統一判定
//seed由pseudoRandom檢測: undefined用預設'start1', 給了而非字串亦非有限數字即throw(範圍參數先檢)


/**
 * 產生位於指定範圍內偽隨機整數，值域為[vstart,vend]，代表值會大於等於vstart且小於等於vend
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pseudoRandomIntRange.test.mjs Github}
 * @memberOf wsemi
 * @param {Number|String} [vstart=0] 輸入範圍最小值，未給(undefined或null)時用預設0；有給則須為有效整數(安全整數範圍，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效整數、小數、超出安全整數範圍、Infinity、'0x10'、包裝物件、非數字字串、布林等)throw Error('invalid vstart: must be an integer')，訊息不帶輸入值
 * @param {Number|String} [vend=100] 輸入範圍最大值，規則同vstart，未給時用預設100，非預期之輸入throw Error('invalid vend: must be an integer')；若vstart大於vend則拋出錯誤
 * @param {Integer|Number|String} [seed='start1'] 輸入種子seed，給予'start1'為使用初始值1並且隨呼叫次數自增，若為其他有限數字或字串則代表使用為指定seed(處理方式同pseudoRandom)；undefined為未給，其他型別(null、布林、NaN、±Infinity、BigInt、包裝物件、物件、陣列等)throw Error('invalid seed: must be a string or a valid number')，預設'start1'
 * @returns {Integer} 回傳位於指定範圍內隨機整數
 * @throws {Error} vstart或vend有給而非有效整數時throw Error('invalid vstart: must be an integer')或Error('invalid vend: must be an integer')(先檢vstart)；vstart大於vend時throw Error('invalid vstart: must be <= vend')；seed給了而非字串亦非有限數字時throw Error('invalid seed: must be a string or a valid number')(範圍參數先檢；訊息不帶值)
 * @example
 *
 * let r
 *
 * r = pseudoRandomIntRange()
 * console.log('pseudoRandomIntRange', r)
 * // => pseudoRandomIntRange 42 (預設範圍為0至100)
 *
 * r = pseudoRandomIntRange(0, 100)
 * console.log('pseudoRandomIntRange(0, 100)', r)
 * // => pseudoRandomIntRange(0, 100) 44 //因第2次呼叫故值會不同, 但維持呼叫次數順序時重複執行仍會相同
 *
 * r = pseudoRandomIntRange(123, 4567)
 * console.log('pseudoRandomIntRange(123, 4567)', r)
 * // => pseudoRandomIntRange(123, 4567) 2571
 *
 * r = pseudoRandomIntRange(null, null, 123)
 * console.log('pseudoRandomIntRange(null, null, 123)', r)
 * // => pseudoRandomIntRange(null, null, 123) 70
 *
 * r = pseudoRandomIntRange(null, null, 12.3)
 * console.log('pseudoRandomIntRange(null, null, 12.3)', r)
 * // => pseudoRandomIntRange(null, null, 12.3) 15
 *
 * r = pseudoRandomIntRange(null, null, 'abc')
 * console.log('pseudoRandomIntRange(null, null, "abc")', r)
 * // => pseudoRandomIntRange(null, null, "abc") 37
 *
 * r = pseudoRandomIntRange(null, null, 'abc')
 * console.log('pseudoRandomIntRange(null, null, "abc")', r)
 * // => pseudoRandomIntRange(null, null, "abc") 37
 *
 * r = pseudoRandomIntRange(null, null, 'def')
 * console.log('pseudoRandomIntRange(null, null, "def")', r)
 * // => pseudoRandomIntRange(null, null, "def") 98
 *
 * r = pseudoRandomIntRange(null, null, 'BH01S123')
 * console.log('pseudoRandomIntRange(null, null, "BH01S123")', r)
 * // => pseudoRandomIntRange(null, null, "BH01S123") 99
 *
 * r = pseudoRandomIntRange(null, null, 'BH-01:S-123')
 * console.log('pseudoRandomIntRange(null, null, "BH-01:S-123")', r)
 * // => pseudoRandomIntRange(null, null, "BH-01:S-123") 96
 *
 * r = pseudoRandomIntRange(0, 100, 123)
 * console.log('pseudoRandomIntRange(0, 100, 123)', r)
 * // => pseudoRandomIntRange(0, 100, 123) 70
 *
 * r = pseudoRandomIntRange(0, 100, 12.3)
 * console.log('pseudoRandomIntRange(0, 100, 12.3)', r)
 * // => pseudoRandomIntRange(0, 100, 12.3) 15
 *
 * r = pseudoRandomIntRange(0, 100, 'abc')
 * console.log('pseudoRandomIntRange(0, 100, "abc")', r)
 * // => pseudoRandomIntRange(0, 100, "abc") 37
 *
 * r = pseudoRandomIntRange(0, 100, 'abc')
 * console.log('pseudoRandomIntRange(0, 100, "abc")', r)
 * // => pseudoRandomIntRange(0, 100, "abc") 37
 *
 * r = pseudoRandomIntRange(0, 100, 'def')
 * console.log('pseudoRandomIntRange(0, 100, "def")', r)
 * // => pseudoRandomIntRange(0, 100, "def") 98
 *
 * r = pseudoRandomIntRange(0, 100, 'BH01S123')
 * console.log('pseudoRandomIntRange(0, 100, "BH01S123")', r)
 * // => pseudoRandomIntRange(0, 100, "BH01S123") 99
 *
 * r = pseudoRandomIntRange(0, 100, 'BH-01:S-123')
 * console.log('pseudoRandomIntRange(0, 100, "BH-01:S-123")', r)
 * // => pseudoRandomIntRange(0, 100, "BH-01:S-123") 96
 *
 * r = pseudoRandomIntRange(123, 4567, 123)
 * console.log('pseudoRandomIntRange(123, 4567, 123)', r)
 * // => pseudoRandomIntRange(123, 4567, 123) 3218
 *
 * r = pseudoRandomIntRange(123, 4567, 12.3)
 * console.log('pseudoRandomIntRange(123, 4567, 12.3)', r)
 * // => pseudoRandomIntRange(123, 4567, 12.3) 808
 *
 * r = pseudoRandomIntRange(123, 4567, 'abc')
 * console.log('pseudoRandomIntRange(123, 4567, "abc")', r)
 * // => pseudoRandomIntRange(123, 4567, "abc") 1775
 *
 * r = pseudoRandomIntRange(123, 4567, 'abc')
 * console.log('pseudoRandomIntRange(123, 4567, "abc")', r)
 * // => pseudoRandomIntRange(123, 4567, "abc") 1775
 *
 * r = pseudoRandomIntRange(123, 4567, 'def')
 * console.log('pseudoRandomIntRange(123, 4567, "def")', r)
 * // => pseudoRandomIntRange(123, 4567, "def") 4453
 *
 * r = pseudoRandomIntRange(123, 4567, 'BH01S123')
 * console.log('pseudoRandomIntRange(123, 4567, "BH01S123")', r)
 * // => pseudoRandomIntRange(123, 4567, "BH01S123") 4509
 *
 * r = pseudoRandomIntRange(123, 4567, 'BH-01:S-123')
 * console.log('pseudoRandomIntRange(123, 4567, "BH-01:S-123")', r)
 * // => pseudoRandomIntRange(123, 4567, "BH-01:S-123") 4381
 *
 */
function pseudoRandomIntRange(vstart = 0, vend = 100, seed = 'start1') {

    //vstart, 未給用預設0, 有給而無效throw(訊息不帶值), 有效則取轉換值
    vstart = rangeVal(vstart, 0, 'vstart', 'eint')

    //vend, 未給用預設100, 有給而無效throw(訊息不帶值), 有效則取轉換值
    vend = rangeVal(vend, 100, 'vend', 'eint')

    //check
    if (vstart > vend) {
        throw new Error('invalid vstart: must be <= vend')
    }

    //pseudoRandom, [0,1)
    let pr = pseudoRandom(seed)

    //r
    let rng = vend - vstart + 1 //要額外+1才能使取ceil時讓各整數出現機率一致
    let r = pr * rng + vstart
    r = Math.floor(r)

    //vstart、vend位於安全整數邊界時, pr * rng + vstart超過2^53而捨入, 可能大於vend, 故鉗制至vend, 使結果恆在[vstart, vend]
    if (r > vend) {
        r = vend
    }

    return r
}


export default pseudoRandomIntRange
