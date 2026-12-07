import rangeVal from './_rangeVal.mjs'
import random from './random.mjs'
import { readRandom, intOf } from './_randomFun.mjs'


//vstart, vend: 範圍參數, 未給(undefined或null)用預設0與100; 有給則須為有效整數(iseint, use: 'safe'), 否則throw Error('invalid vstart: must be an integer')等, 訊息不帶值(使用者2026-11-12, dspec〈輸入參數之檢測機制〉§11 Q1-b: 隨機範圍無效即同步拋錯, 不再視為opt類而改用預設), 由_rangeVal.mjs統一判定
//opt.random: 產生[0,1)之函數(排程第917項b輪), K3例外(決定可重現性): 未給(undefined、null)用本模組之亂數(同前版), 給了而非函數throw Error('invalid opt.random: must be a function'), 範圍參數先檢; 給了時個數須為安全整數(同randomIntsNdpRange, 外審ws917b-sol#5); 讀取與換算見_randomFun.mjs


/**
 * 產生位於指定範圍內隨機整數，值域為[vstart,vend]，代表值會大於等於vstart且小於等於vend
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/randomIntRange.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer|String} [vstart=0] 輸入範圍最小值，未給(undefined或null)時用預設0；有給則須為有效整數(安全整數範圍，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效整數、小數、超出安全整數範圍、Infinity、'0x10'、包裝物件、非數字字串、布林等)throw Error('invalid vstart: must be an integer')，訊息不帶輸入值
 * @param {Integer|String} [vend=100] 輸入範圍最大值，規則同vstart，未給時用預設100，非預期之輸入throw Error('invalid vend: must be an integer')；若vstart大於vend則拋出錯誤
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，給了而非一般物件(陣列、字串、數字、類別實例等)或不可讀(已撤銷之Proxy)時throw Error('invalid opt: must be a readable object')，預設{}
 * @param {Function} [opt.random=null] 輸入產生[0,1)之數之函數(如pseudoRandom(seed, true)之回傳)，給予時本次呼叫只經它取值且恰呼叫1次(vstart等於vend時亦呼叫)，結果為floor(r * (vend - vstart + 1) + vstart)(大於vend時取vend，同未給時之換算；r之解析度與浮點捨入使個數甚大或vstart之絕對值甚大時各值之機率不完全相等)，同一序列即得同一結果；其回傳值不檢測(不在[0,1)時結果不保證在範圍內)，呼叫拋錯則原樣拋出；給予時vend - vstart + 1須為安全整數(同randomIntsNdpRange)，否則throw Error('invalid vend: must make vend - vstart + 1 a safe integer')(先於呼叫)；undefined、null視為未給(用本模組之亂數，同前版)；給了而非函數時throw Error('invalid opt.random: must be a function')(決定可重現性，不改用預設；訊息不帶值)，預設null
 * @returns {Integer} 回傳位於指定範圍內隨機整數
 * @throws {Error} vstart或vend有給而非有效整數時throw Error('invalid vstart: must be an integer')或Error('invalid vend: must be an integer')(先檢vstart)；vstart大於vend時throw Error('invalid vstart: must be <= vend')；其後檢opt：opt給了而非一般物件或不可讀時throw Error('invalid opt: must be a readable object')，opt.random給了而非函數時throw Error('invalid opt.random: must be a function')，給了函數而vend - vstart + 1非安全整數時throw Error('invalid vend: must make vend - vstart + 1 a safe integer')(訊息皆不帶值)
 * @example
 *
 * let r
 *
 * r = randomIntRange()
 * console.log('randomIntRange', r)
 * // => randomIntRange [0,100] (預設範圍為0至100)
 *
 * r = randomIntRange(0, 100)
 * console.log('randomIntRange(0, 100)', r)
 * // => randomIntRange(0, 100) [0,100]
 *
 * r = randomIntRange(123, 4567)
 * console.log('randomIntRange(123, 4567)', r)
 * // => randomIntRange(123, 4567) [123,4567]
 *
 * r = randomIntRange(null, 5)
 * console.log('randomIntRange(null, 5)', r)
 * // => randomIntRange(null, 5) [0,5] (null視為未給, 用預設0)
 *
 * try {
 *     randomIntRange('a', 2)
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid vstart: must be an integer
 *
 * //給予產生函數: 同一序列即得同一結果
 * let f1 = pseudoRandom(123, true)
 * let f2 = pseudoRandom(123, true)
 * console.log(randomIntRange(0, 100, { random: f1 }) === randomIntRange(0, 100, { random: f2 }))
 * // => true
 *
 * console.log(randomIntRange(0, 100, { random: () => 0.5 }))
 * // => 50
 *
 */
function randomIntRange(vstart = 0, vend = 100, opt) {

    //vstart, 未給用預設0, 有給而無效throw(訊息不帶值), 有效則取轉換值
    vstart = rangeVal(vstart, 0, 'vstart', 'eint')

    //vend, 未給用預設100, 有給而無效throw(訊息不帶值), 有效則取轉換值
    vend = rangeVal(vend, 100, 'vend', 'eint')

    //check
    if (vstart > vend) {
        throw new Error('invalid vstart: must be <= vend')
    }

    //fr, opt.random(K3例外), 未給為null
    let fr = readRandom('wsemi randomIntRange', opt)

    //給了: 個數須為安全整數(同randomIntsNdpRange; 非安全整數時換算之個數已捨入, 部分值取不到), 先於呼叫fr; 未給不檢(同前版)
    if (fr !== null && !Number.isSafeInteger(vend - vstart + 1)) {
        throw new Error('invalid vend: must make vend - vstart + 1 a safe integer')
    }

    //random, [0,1), 未給用本模組之亂數(同前版), 給了只經它
    let pr = fr === null ? random() : fr()

    //r, 換算式同前版(_randomFun之intOf), 大於vend時鉗制至vend
    let r = intOf(pr, vstart, vend)

    return r
}


export default randomIntRange
