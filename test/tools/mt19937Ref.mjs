//獨立之MT19937參考實作(測試用oracle): 依Matsumoto與Nishimura之mt19937ar.c(2002/1/26)以BigInt逐式寫成,
//  全程以0xffffffff遮罩, 不使用JavaScript之32位元位元運算, 與src/pseudoRandom.mjs之寫法彼此獨立
//  提供init_genrand、init_by_array、genrand_int32、genrand_real2([0,1), int32 / 2^32)
//  本檔之正確性由公開參考值驗(test/pseudoRandom.test.mjs): init_genrand(5489)前10個輸出與第10000個輸出(ISO C++ [rand.predef]對mt19937之要求值)、mt19937ar.out之init_by_array輸出

const N = 624
const M = 397
const MATRIX_A = 0x9908b0dfn
const UPPER_MASK = 0x80000000n
const LOWER_MASK = 0x7fffffffn
const MASK32 = 0xffffffffn


function initGenrand(s) {
    let mt = new Array(N)
    mt[0] = BigInt(s) & MASK32
    for (let i = 1; i < N; i++) {
        mt[i] = (1812433253n * (mt[i - 1] ^ (mt[i - 1] >> 30n)) + BigInt(i)) & MASK32
    }
    return mt
}


function initByArray(key) {
    let mt = initGenrand(19650218)
    let i = 1
    let j = 0
    for (let k = (N > key.length ? N : key.length); k > 0; k--) {
        mt[i] = ((mt[i] ^ ((mt[i - 1] ^ (mt[i - 1] >> 30n)) * 1664525n)) + BigInt(key[j]) + BigInt(j)) & MASK32
        i++
        j++
        if (i >= N) {
            mt[0] = mt[N - 1]
            i = 1
        }
        if (j >= key.length) {
            j = 0
        }
    }
    for (let k = N - 1; k > 0; k--) {
        //BigInt之減法可得負值, 以2^32之餘數收回無號32位元
        mt[i] = ((mt[i] ^ ((mt[i - 1] ^ (mt[i - 1] >> 30n)) * 1566083941n)) - BigInt(i)) & MASK32
        i++
        if (i >= N) {
            mt[0] = mt[N - 1]
            i = 1
        }
    }
    mt[0] = 0x80000000n
    return mt
}


//withoutMatrixA: 扭轉不與MATRIX_A互斥或, 只供統計粗查之負對照(重現src/pseudoRandom.mjs修前之缺陷), 非MT19937
function genFrom(mt, opt = {}) {
    let matrixA = opt.withoutMatrixA === true ? 0n : MATRIX_A
    let mti = N

    let int32 = () => {
        if (mti >= N) {
            for (let kk = 0; kk < N; kk++) {
                let y = (mt[kk] & UPPER_MASK) | (mt[(kk + 1) % N] & LOWER_MASK)
                mt[kk] = mt[(kk + M) % N] ^ (y >> 1n) ^ ((y & 1n) === 1n ? matrixA : 0n)
            }
            mti = 0
        }
        let y = mt[mti++]
        y ^= y >> 11n
        y ^= (y << 7n) & 0x9d2c5680n
        y &= MASK32
        y ^= (y << 15n) & 0xefc60000n
        y &= MASK32
        y ^= y >> 18n
        return Number(y)
    }

    let real2 = () => int32() / 4294967296

    return { int32, real2 }
}


//以32位元無號整數種子建立(init_genrand); 超出範圍者取模2^32
export function mtRef(seed, opt = {}) {
    return genFrom(initGenrand(seed), opt)
}


//以32位元無號整數陣列建立(init_by_array)
export function mtRefByArray(key) {
    return genFrom(initByArray(key))
}


//取前n個[0,1)亂數
export function mtRefReals(seed, n) {
    let g = mtRef(seed)
    let rs = []
    for (let i = 0; i < n; i++) {
        rs.push(g.real2())
    }
    return rs
}
