//pseudoRandom*系測試之oracle: 以獨立之MT19937參考實作(mt19937Ref.mjs)推得應有值
//  種子之有效值依pseudoRandom之JSDoc: Number取seed>>>0; 字串取str2hint>>>0(str2hint另有自身之測試); 只收此兩型, 其他型別之處理於pseudoRandom.test.mjs以固定之有效種子驗
import str2hint from '../../src/str2hint.mjs'
import { mtRefReals } from './mt19937Ref.mjs'


//ISO C++與mt19937ar.c之公開參考值: init_genrand(5489)之前10個32位元輸出
export const MT5489_FIRST10 = [3499211612, 581869302, 3890346734, 3586334585, 545404204, 4161255391, 3922919429, 949333985, 2715962298, 1323567403]


export function seedOf(seed) {
    if (typeof seed === 'number') {
        return seed >>> 0
    }
    if (typeof seed !== 'string') {
        throw new Error('seedOf: seed must be a number or a string')
    }
    return str2hint(seed) >>> 0
}


//該種子應有之前n個[0,1)值
export function refReals(seed, n) {
    return mtRefReals(seedOf(seed), n)
}


//整數範圍之應有值: floor(u * (vend - vstart + 1) + vstart), 超出vend者鉗制
export function refInts(vstart, vend, n, seed) {
    return refReals(seed, n).map((u) => Math.min(Math.floor(u * (vend - vstart + 1) + vstart), vend))
}


//不重複整數之應有值: 依floor(u_i * size)由小到大(同鍵依i)排列索引0~size-1, 取前n個後加vstart
export function refIntsNdp(vstart, vend, n, seed) {
    let size = vend - vstart + 1
    return refReals(seed, size)
        .map((u, i) => ({ key: Math.floor(u * size), i }))
        .sort((a, b) => (a.key - b.key) || (a.i - b.i))
        .slice(0, n)
        .map((v) => v.i + vstart)
}
