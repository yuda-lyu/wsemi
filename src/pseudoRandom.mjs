import isnbr from './isnbr.mjs'
import isstr from './isstr.mjs'
import isenum from './isenum.mjs'
import str2hint from './str2hint.mjs'


let _seed = 0

/**
 * 產生偽隨機數，範圍[0,1)，代表0≦隨機數＜1
 *
 * 演算法為Mersenne Twister MT19937(Matsumoto與Nishimura之mt19937ar.c)：以init_genrand播種，取genrand_int32之32位元無號整數，再依genrand_real2換算為int32 / 4294967296(解析度32位元，不含1)
 *
 * 種子之處理：只收'start1'、有限數字與字串。有限數字(含小數、負數與超出32位元者)取seed >>> 0(向0取整數後對2^32取餘)，0至4294967295之整數原值使用；字串經str2hint取雜湊後取低32位元(故字串'123'與數字123為不同種子，空字串之種子為0)；undefined視為未給(用預設'start1')；其他(null、布林、NaN、±Infinity、BigInt、Symbol、包裝物件、物件、陣列、函數、Date等)throw Error('invalid seed: must be a string or a valid number')，訊息不帶輸入值
 *
 * 逐值取數：returnFun為true時回傳產生函數，每次呼叫依序回傳該種子之下一個值；各產生函數各有獨立狀態，相同種子之序列相同(取較多個時前段不變)，第1個值等於pseudoRandom(seed)(seed為'start1'時每次呼叫自增，不在此限；省略或undefined即'start1')
 *
 * 非密碼學安全之亂數，不可用於產生密鑰、權杖等
 *
 * Fork: {@link https://gist.github.com/banksean/300494 MersenneTwister}
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pseudoRandom.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer|Number|String} [seed='start1'] 輸入種子seed，給予'start1'為使用初始值1並且隨呼叫次數自增，若為其他有限數字或字串則代表使用為指定seed(處理方式見上)，建議使用0至4294967295之整數或字串；undefined為未給，其他型別拋錯，預設'start1'
 * @param {Boolean} [returnFun=false] 輸入是否回傳產生函數布林值(以真假值判定)，預設false
 * @returns {Number|Function} 回傳[0,1)之隨機數字；returnFun為true時回傳產生函數
 * @throws {Error} seed給了而非字串亦非有限數字時throw Error('invalid seed: must be a string or a valid number')(訊息不帶值)
 * @example
 *
 * let r
 *
 * let f = pseudoRandom(5489, true)
 * console.log('generator', f() * 4294967296, f() * 4294967296, f() * 4294967296)
 * // => generator 3499211612 581869302 3890346734
 *
 * r = pseudoRandom()
 * console.log('pseudoRandom', r)
 * // => pseudoRandom [0,1)
 *
 * r = pseudoRandom(123)
 * console.log('seed=123', r)
 * // => seed=123 0.6964691872708499
 *
 * r = pseudoRandom(12.3)
 * console.log('seed=12.3', r)
 * // => seed=12.3 0.15416284161619842
 *
 * r = pseudoRandom('abc')
 * console.log('seed=abc', r)
 * // => seed=abc 0.37187377572990954
 *
 * r = pseudoRandom('abc')
 * console.log('seed=abc', r)
 * // => seed=abc 0.37187377572990954
 *
 * r = pseudoRandom('def')
 * console.log('seed=def', r)
 * // => seed=def 0.9743434484116733
 *
 * r = pseudoRandom('BH01S123')
 * console.log('seed=BH01S123', r)
 * // => seed=BH01S123 0.9867715470027179
 *
 * r = pseudoRandom('BH-01:S-123')
 * console.log('seed=BH-01:S-123', r)
 * // => seed=BH-01:S-123 0.9579511017072946
 *
 * try {
 *     pseudoRandom(null)
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid seed: must be a string or a valid number
 *
 */
function pseudoRandom(seed = 'start1', returnFun = false) {

    //seed, 決定可重現性之參數: 給了而非字串亦非有效數字(isenum之原始數字, 含小數與負數)即拋錯, 不改用預設(改用'start1'會使結果隨呼叫次數而異而呼叫端不知)
    if (seed === undefined) {
        seed = new Date().getTime()
    }
    else if (seed === 'start1') {
        _seed++
        seed = _seed
    }
    else if (!isstr(seed) && !isenum(seed)) {
        throw new Error('invalid seed: must be a string or a valid number')
    }

    /* Period parameters */
    let N = 624
    let M = 397
    let MATRIX_A = 0x9908b0df /* constant vector a */
    let UPPER_MASK = 0x80000000 /* most significant w-r bits */
    let LOWER_MASK = 0x7fffffff /* least significant r bits */

    let mt = new Array(N) /* the array for the state vector */
    let mti = N + 1 /* mti==N+1 means mt[N] is not initialized */

    /* initializes mt[N] with a seed */
    let init_genrand = (s) => {
        if (isnbr(s)) {
            mt[0] = s >>> 0
        }
        else {
            mt[0] = str2hint(s)
        }
        for (mti = 1; mti < N; mti++) {
            let s = mt[mti - 1] ^ (mt[mti - 1] >>> 30)
            mt[mti] = (((((s & 0xffff0000) >>> 16) * 1812433253) << 16) + (s & 0x0000ffff) * 1812433253) + mti
            /* See Knuth TAOCP Vol2. 3rd Ed. P.106 for multiplier. */
            /* In the previous versions, MSBs of the seed affect   */
            /* only MSBs of the array mt[].                        */
            /* 2002/01/09 modified by Makoto Matsumoto             */
            mt[mti] >>>= 0 /* for >32 bit machines */
        }
    }

    // /* initialize by an array with array-length */
    // /* init_key is the array for initializing keys */
    // /* key_length is its length */
    // /* slight change for C++, 2004/2/26 */
    // let init_by_array = (init_key, key_length) => {
    //     let i, j, k
    //     init_genrand(19650218)
    //     i = 1; j = 0
    //     k = (N > key_length ? N : key_length)
    //     for (; k; k--) {
    //         let s = mt[i - 1] ^ (mt[i - 1] >>> 30)
    //         mt[i] = (mt[i] ^ (((((s & 0xffff0000) >>> 16) * 1664525) << 16) + ((s & 0x0000ffff) * 1664525))) +
    //     init_key[j] + j /* non linear */
    //         mt[i] >>>= 0 /* for WORDSIZE > 32 machines */
    //         i++; j++
    //         if (i >= N) {
    //             mt[0] = mt[N - 1]; i = 1
    //         }
    //         if (j >= key_length) j = 0
    //     }
    //     for (k = N - 1; k; k--) {
    //         let s = mt[i - 1] ^ (mt[i - 1] >>> 30)
    //         mt[i] = (mt[i] ^ (((((s & 0xffff0000) >>> 16) * 1566083941) << 16) + (s & 0x0000ffff) * 1566083941)) - i /* non linear */
    //         mt[i] >>>= 0 /* for WORDSIZE > 32 machines */
    //         i++
    //         if (i >= N) {
    //             mt[0] = mt[N - 1]; i = 1
    //         }
    //     }
    //     mt[0] = 0x80000000 /* MSB is 1; assuring non-zero initial array */
    // }

    /* generates a random number on [0,0xffffffff]-interval */
    let genrand_int32 = () => {
        let y
        let mag01 = [0x0, MATRIX_A]
        /* mag01[x] = x * MATRIX_A  for x=0,1 */

        if (mti >= N) { /* generate N words at one time */
            let kk

            if (mti === N + 1) { /* if init_genrand() has not been called, */
                init_genrand(5489)
            } /* a default initial seed is used */

            for (kk = 0; kk < N - M; kk++) {
                y = (mt[kk] & UPPER_MASK) | (mt[kk + 1] & LOWER_MASK)
                mt[kk] = mt[kk + M] ^ (y >>> 1) ^ mag01[y & 0x1]
            }
            for (;kk < N - 1; kk++) {
                y = (mt[kk] & UPPER_MASK) | (mt[kk + 1] & LOWER_MASK)
                mt[kk] = mt[kk + (M - N)] ^ (y >>> 1) ^ mag01[y & 0x1]
            }
            y = (mt[N - 1] & UPPER_MASK) | (mt[0] & LOWER_MASK)
            mt[N - 1] = mt[M - 1] ^ (y >>> 1) ^ mag01[y & 0x1]

            mti = 0
        }

        y = mt[mti++]

        /* Tempering */
        y ^= (y >>> 11)
        y ^= (y << 7) & 0x9d2c5680
        y ^= (y << 15) & 0xefc60000
        y ^= (y >>> 18)

        return y >>> 0
    }

    // /* generates a random number on [0,0x7fffffff]-interval */
    // let genrand_int31 = () => {
    //     return (genrand_int32() >>> 1)
    // }

    // /* generates a random number on [0,1]-real-interval */
    // let genrand_real1 = () => {
    //     return genrand_int32() * (1.0 / 4294967295.0)
    // /* divided by 2^32-1 */
    // }

    /* generates a random number on [0,1)-real-interval */
    let genrand = () => {
        return genrand_int32() * (1.0 / 4294967296.0)
        /* divided by 2^32 */
    }

    // /* generates a random number on (0,1)-real-interval */
    // let genrand_real3 = () => {
    //     return (genrand_int32() + 0.5) * (1.0 / 4294967296.0)
    //     /* divided by 2^32 */
    // }

    // /* generates a random number on [0,1) with 53-bit resolution*/
    // let genrand_res53 = () => {
    //     let a = genrand_int32() >>> 5; let b = genrand_int32() >>> 6
    //     return (a * 67108864.0 + b) * (1.0 / 9007199254740992.0)
    // }

    init_genrand(seed)

    let r = null
    if (returnFun) {
        r = genrand
    }
    else {
        r = genrand()
    }

    return r
}


export default pseudoRandom
