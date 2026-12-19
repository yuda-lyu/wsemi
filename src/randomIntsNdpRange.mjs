import range from 'lodash-es/range.js'
import sampleSize from 'lodash-es/sampleSize.js'
import optVal from './_optVal.mjs'
import rangeVal from './_rangeVal.mjs'
import { readRandom, intsNdpOf } from './_randomFun.mjs'


//vstart, vend: 範圍參數, 未給(undefined或null)用預設0與100; 有給則須為有效整數(iseint, use: 'safe'), 否則throw Error('invalid vstart: must be an integer')等, 訊息不帶值(使用者2026-11-12, dspec〈輸入參數之檢測機制〉§11 Q1-b: 隨機範圍無效即同步拋錯, 不再視為opt類而改用預設), 由_rangeVal.mjs統一判定
//n: opt類參數(JSDoc [n=1]或程式碼有回退), 須為個數0~4294967295(iseint, use: 'count'; 0回[]且不取亂數, 排程第1369項, 晚於1.9.117); 非預期(含負數、小數、超出範圍、Infinity、'0x10'、包裝物件等)視為未給、改用預設1, 不報錯; 位置參數無opt物件可帶debug, 故不警告
let RULE_N = { fn: 'randomIntsNdpRange', name: 'n', kind: 'eint', chk: { use: 'count' } }
//opt.random: 產生[0,1)之函數(排程第917項b輪, 第956項§5), K3例外(決定可重現性): 未給(undefined、null)時程式路徑同前版(lodash之sampleSize, 輸出與Math.random之耗用逐位不變), 給了而非函數throw Error('invalid opt.random: must be a function'), 範圍參數先檢;
//  給了時只經它取值(部分Fisher-Yates, 記憶體O(n), 見_randomFun.mjs), 個數vend - vstart + 1須為安全整數, 否則throw Error('invalid vend: must make vend - vstart + 1 a safe integer')(未給時之路徑不檢此項, 照前版)


/**
 * 產生位於指定範圍內不重複之偽隨機整數陣列，各元素值域為[vstart,vend]，代表值會大於等於vstart且小於等於vend
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/randomIntsNdpRange.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer|String} [vstart=0] 輸入範圍最小值，未給(undefined或null)時用預設0；有給則須為有效整數(安全整數範圍，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效整數、小數、超出安全整數範圍、Infinity、'0x10'、包裝物件、非數字字串、布林等)throw Error('invalid vstart: must be an integer')，訊息不帶輸入值
 * @param {Integer|String} [vend=100] 輸入範圍最大值，規則同vstart，未給時用預設100，非預期之輸入throw Error('invalid vend: must be an integer')；若vstart大於vend則拋出錯誤
 * @param {Integer|String} [n=1] 輸入產生數量，opt類參數(有效整數，個數0~4294967295；給0回傳空陣列[]且不取亂數；數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效整數、負數、超過4294967295、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯，最長為vend-vstart+1個，預設1
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，給了而非一般物件(陣列、字串、數字、類別實例等)或不可讀(已撤銷之Proxy)時throw Error('invalid opt: must be a readable object')，預設{}
 * @param {Function} [opt.random=null] 輸入產生[0,1)之數之函數(如pseudoRandom(seed, true)之回傳)，給予時本次呼叫只經它取值，以部分Fisher–Yates取出(候選為vstart至vend依序排列，第i步(i由0起)取j = i + floor(r * (個數 - i))並交換第i與第j位，取前n個；r為其回傳值，換算同randomIntRange之opt.random)，恰呼叫min(n, vend - vstart + 1)次(只剩一個候選之步亦呼叫)，同一序列即得同一結果，記憶體與n成正比(不隨範圍大小；個數不超過2n時存放全部候選，仍與n成正比；唯n超過8388608時一律存放全部候選，與範圍大小成正比，個數超過4294967295時拋RangeError；r之解析度與浮點捨入使個數甚大時各排列之機率不完全相等)；其回傳值不檢測(不在[0,1)時結果不保證在範圍內或不重複)，呼叫拋錯則原樣拋出；給予時vend - vstart + 1須為安全整數，否則throw Error('invalid vend: must make vend - vstart + 1 a safe integer')。undefined、null視為未給：取值方式同前版(lodash之sampleSize，經其載入時取得之Math.random；須建立範圍內全部整數之陣列，記憶體與範圍大小成正比，大範圍(如數千萬以上)可能耗盡記憶體，此時請給予opt.random)；給了而非函數時throw Error('invalid opt.random: must be a function')(決定可重現性，不改用預設；訊息不帶值)，預設null
 * @returns {Array} 回傳位於指定範圍內不重複之隨機整數陣列(長度為n與vend-vstart+1之較小者)
 * @throws {Error} vstart或vend有給而非有效整數時throw Error('invalid vstart: must be an integer')或Error('invalid vend: must be an integer')(先檢vstart)；vstart大於vend時throw Error('invalid vstart: must be <= vend')；其後檢opt：opt給了而非一般物件或不可讀時throw Error('invalid opt: must be a readable object')，opt.random給了而非函數時throw Error('invalid opt.random: must be a function')，給了函數而vend - vstart + 1非安全整數時throw Error('invalid vend: must make vend - vstart + 1 a safe integer')(訊息皆不帶值)
 * @example
 *
 * let rs
 *
 * rs = randomIntsNdpRange()
 * console.log('randomIntsNdpRange', rs)
 * // => randomIntsNdpRange [ [0,100] ] (預設範圍為0至100)
 *
 * rs = randomIntsNdpRange(0, 100)
 * console.log('randomIntsNdpRange(0, 100)', rs)
 * // => randomIntsNdpRange(0, 100) [ [0,100] ]
 *
 * rs = randomIntsNdpRange(0, 100, 2)
 * console.log('randomIntsNdpRange(0, 100, 2)', rs)
 * // => randomIntsNdpRange(0, 100, 2) [ [0,100], [0,100] ]
 *
 * rs = randomIntsNdpRange(123, 4567)
 * console.log('randomIntsNdpRange(123, 4567)', rs)
 * // => randomIntsNdpRange(123, 4567) [ [123,4567] ]
 *
 * rs = randomIntsNdpRange(123, 4567, 2)
 * console.log('randomIntsNdpRange(123, 4567, 2)', rs)
 * // => randomIntsNdpRange(123, 4567, 2) [ [123,4567], [123,4567] ]
 *
 * //給予產生函數: 同一序列即得同一結果, 大範圍亦只用與n成正比之記憶體
 * let f1 = pseudoRandom(123, true)
 * let f2 = pseudoRandom(123, true)
 * console.log(JSON.stringify(randomIntsNdpRange(0, 1e15, 3, { random: f1 })) === JSON.stringify(randomIntsNdpRange(0, 1e15, 3, { random: f2 })))
 * // => true
 *
 * console.log(randomIntsNdpRange(0, 4, 5, { random: () => 0 }))
 * // => [ 0, 1, 2, 3, 4 ]
 *
 */
function randomIntsNdpRange(vstart = 0, vend = 100, n, opt) {

    //vstart, 未給用預設0, 有給而無效throw(訊息不帶值), 有效則取轉換值
    vstart = rangeVal(vstart, 0, 'vstart', 'eint')

    //vend, 未給用預設100, 有給而無效throw(訊息不帶值), 有效則取轉換值
    vend = rangeVal(vend, 100, 'vend', 'eint')

    //n, 非預期改用預設1, 有效則取轉換值
    n = optVal(n, 1, RULE_N)

    //check
    if (vstart > vend) {
        throw new Error('invalid vstart: must be <= vend')
    }

    //fr, opt.random(K3例外), 未給為null
    let fr = readRandom('wsemi randomIntsNdpRange', opt)

    //未給: 同前版(n為0者不建全部整數之陣列, 直接回[])
    if (fr === null) {
        if (n === 0) {
            return []
        }
        let rs = sampleSize(range(vstart, vend + 1), n)
        return rs
    }

    //給了: 個數須為安全整數(換算與交換之位置皆為精確整數)
    if (!Number.isSafeInteger(vend - vstart + 1)) {
        throw new Error('invalid vend: must make vend - vstart + 1 a safe integer')
    }

    //rs, 部分Fisher-Yates, 只經fr取值
    let rs = intsNdpOf(fr, vstart, vend, n)

    return rs
}


export default randomIntsNdpRange
