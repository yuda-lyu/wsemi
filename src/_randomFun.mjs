//本檔為內部使用, 不由index匯出: 隨機函數之opt.random(使用端給予之產生[0,1)之函數)之讀取與取值(排程第917項b輪, 第956項§5)
//
//readRandom(tag, opt): 讀opt.random, undefined或null(未給)回null, 函數原樣回傳, 其他拋Error('invalid opt.random: must be a function')(dspec〈輸入參數之檢測機制〉K3例外: 決定可重現性之opt給了而無效即拒絕, 不改用預設, 同使用端既有之opt.random慣例);
//  以getOptReader之rd.strict讀取, 故opt給了而非一般物件(陣列、字串、數字、類別實例等)或不可讀(已撤銷之Proxy)拋Error('invalid opt: must be a readable object'); 訊息不含輸入值
//intOf(pr, lo, hi): [0,1)之值pr換算為[lo,hi]內整數, floor(pr * (hi - lo + 1) + lo), 大於hi時鉗制至hi(randomIntRange之換算式, 未給與給了opt.random共用之單一實作; 運算之次序同前版, 故未給時逐位不變)
//intsNdpOf(fr, lo, hi, n, sparseMax): 以fr取[lo,hi]內min(n, 個數)個不重複整數(順序亦隨機), 部分Fisher-Yates: 第i步(i由0起)取j = i + intOf(fr(), 0, m - 1 - i)並交換第i與第j位, 共呼叫fr恰min(n, m)次(只剩一個候選之步亦呼叫)
//  記憶體為O(min(n, m)): 個數m不超過取出數之2倍時以陣列存放, 否則只記被換入之位置(Map: 第i步只記第j位換入之值, 第i位於本步之後不再被讀故不記, 至多取出數之筆數), 兩者之結果相同(fr之回傳值皆在[0,1)時; 回傳NaN等不在[0,1)者兩路之結果可能不同, 外審ws917b-sol#12);
//  Map之筆數上限(V8為2^24, 實測)使取出數超過SPARSE_MAX(2^23, 留一倍餘裕)者一律以陣列存放全部候選(記憶體為O(m); 個數超過陣列長度上限2^32 - 1時new Array拋RangeError); sparseMax只供測試指定門檻, 未給用SPARSE_MAX
//fr之回傳值不檢測(同使用端既有之慣例): 回傳不在[0,1)時結果不保證在範圍內或不重複
//換算為floor(pr * 個數 + lo), 不另求精確之均勻: fr之解析度(如pseudoRandom為2^-32)與浮點捨入使個數甚大(超過2^32)或lo之絕對值甚大時各值之機率不完全相等, 部分值可能取不到(外審ws917b-sol#6); 未給時之換算須逐位同前版, 給了時共用同一式(intOf), 故不改
import isfun from './isfun.mjs'
import getOptReader from './_getOptReaderBase.mjs'


//SPARSE_MAX, 以Map記被換入之位置時之取出數上限(Map至多取出數之筆數, V8之Map上限為2^24筆, 取其半)
let SPARSE_MAX = 8388608


function readRandom(tag, opt) {
    let rd = getOptReader(tag, opt)
    return rd.strict('random', null, isfun, 'a function')
}


function intOf(pr, lo, hi) {
    let rng = hi - lo + 1 //要額外+1才能使取floor時讓各整數出現機率一致
    let r = pr * rng + lo
    r = Math.floor(r)

    //lo、hi位於安全整數邊界時, pr * rng + lo超過2^53而捨入, 可能大於hi, 故鉗制至hi, 使結果恆在[lo, hi]
    if (r > hi) {
        r = hi
    }

    return r
}


function intsNdpOf(fr, lo, hi, n, sparseMax = SPARSE_MAX) {
    let m = hi - lo + 1
    let k = Math.min(n, m)
    let out = new Array(k)

    //dense, 個數不超過取出數之2倍(或取出數超過sparseMax): 陣列存放全部候選
    if (m <= k * 2 || k > sparseMax) {
        let a = new Array(m)
        for (let i = 0; i < m; i++) {
            a[i] = lo + i
        }
        for (let i = 0; i < k; i++) {
            let j = i + intOf(fr(), 0, m - 1 - i)
            let t = a[i]
            a[i] = a[j]
            a[j] = t
            out[i] = a[i]
        }
        return out
    }

    //sparse, 只記被換入之位置(未記者之值為lo加其位置); 第i位於本步之後不再被讀(其後各步之i與j皆大於i), 故只記第j位
    let moved = new Map()
    let at = (x) => {
        return moved.has(x) ? moved.get(x) : lo + x
    }
    for (let i = 0; i < k; i++) {
        let j = i + intOf(fr(), 0, m - 1 - i)
        let vi = at(i)
        let vj = at(j)
        moved.set(j, vi)
        out[i] = vj
    }
    return out
}


export { SPARSE_MAX, readRandom, intOf, intsNdpOf }
