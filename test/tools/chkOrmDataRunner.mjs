//chkOrmDataRunner.mjs: chkOrmData之極大輸入子行程執行器(經runChildCase, 以--max-old-space-size限制堆積, 各案之上限見test/chkOrmData.test.mjs)
//  node chkOrmDataRunner.mjs <案例名> -> 輸出一行@@R@@{ ok, clean, dirty, ms, cpuSmall, cpuBig, cpuBigs }
//  clean為合格輸入之結果(須為null), dirty為同形狀但末端含孤立代理之結果({ reason, path }), 皆取第1輪者; cpuBigs為全規模3輪各自之微秒數, cpuBig為其最小
import chkOrmData from '../../src/chkOrmData.mjs'


let H = String.fromCharCode(0xD800)

//各案回傳[合格輸入, 不合格輸入]之產生函數(逐一建構, 不同時持有兩份, 以免堆積加倍)
//  第167項: f為規模比例(1為全規模; 小規模量測用), 各案之規模皆乘以f
let makers = {
    //一百萬元素之陣列(同一字串重複引用, 陣列本身約8MB)
    array: (bad, f) => {
        let n = Math.round(1000000 * f)
        let a = new Array(n).fill('v')
        if (bad) {
            a[n - 1] = H
        }
        return a
    },
    //三十萬個鍵之物件
    wide: (bad, f) => {
        let o = {}
        let n = Math.round(300000 * f)
        for (let i = 0; i < n; i++) {
            o[`k${i}`] = 'v'
        }
        if (bad) {
            o.zlast = H
        }
        return o
    },
    //二十萬層巢狀物件
    deep: (bad, f) => {
        let o = { z: bad ? H : 'ok' }
        let n = Math.round(200000 * f)
        for (let i = 0; i < n; i++) {
            o = { c: o }
        }
        return o
    },
    //六十層共享參照(展開為2^60)
    dag: (bad, f) => {
        let n = { v: bad ? H : 'leaf' }
        let d = Math.round(60 * f)
        for (let i = 0; i < d; i++) {
            n = { l: n, r: n }
        }
        return n
    },
    //六十萬項之Map(首項之值不合格; 逐項迭代故不因項目數耗盡堆積)
    map: (bad, f) => {
        let m = new Map()
        m.set(0, bad ? H : 'ok')
        let n = Math.round(600000 * f)
        for (let i = 1; i < n; i++) {
            m.set(i, 1)
        }
        return m
    },
    //六十萬元素之Set(首元素不合格)
    set: (bad, f) => {
        let s = new Set()
        s.add(bad ? H : 'ok')
        let n = Math.round(600000 * f)
        for (let i = 1; i < n; i++) {
            s.add(i)
        }
        return s
    },
    //length為2^32-1之稀疏陣列
    sparse: (bad, f) => {
        let a = []
        a.length = Math.round(4294967295 * f)
        a[5] = 'ok'
        a[Math.round(4000000000 * f)] = bad ? H : 'ok'
        return a
    },
}

//小規模之比例: 線性者1/10(比約10); dag為層數之1/2(共用走一次比約2, 展開者為2^30倍); sparse為length之1/100(正確實作只依實際元素數, 比約1; 依length走訪者比約100)
let smallFrac = { array: 0.1, wide: 0.1, deep: 0.1, dag: 0.5, map: 0.1, set: 0.1, sparse: 0.01 }

//cpuOf, 以規模比例f建構輸入(不計入)後, 量chkOrmData一次之行程CPU時間(微秒, user+system)與結果
let cpuOf = (bad, f) => {
    let inp = mk(bad, f)
    let c = process.cpuUsage()
    let r = chkOrmData(inp)
    let d = process.cpuUsage(c)
    return { r, us: d.user + d.system }
}

//rounds, 以規模比例f量3輪, 每輪為合格與不合格各一之和; 回傳{ clean, dirty, us }, clean與dirty為第1輪之結果, us為各輪微秒數之陣列
let rounds = (f) => {
    let clean = null
    let dirty = null
    let us = []
    for (let i = 0; i < 3; i++) {
        let a = cpuOf(false, f)
        let b = cpuOf(true, f)
        if (i === 0) {
            clean = a.r
            dirty = b.r
        }
        us.push(a.us + b.us)
    }
    return { clean, dirty, us }
}

let name = process.argv[2]
let mk = makers[name]
//管線輸出為非同步, 寫畢才結束(否則結果行可能被截斷)
let finish = (obj, code) => {
    process.stdout.write(`@@R@@${JSON.stringify(obj)}
`, () => process.exit(code))
}
if (!mk) {
    finish({ ok: false, err: `unknown case ${name}` }, 1)
}
else {
    let t0 = Date.now()
    //第167項: 同一行程內先量小規模(cpuSmall)再量全規模(cpuBig)之CPU時間; 不以牆鐘門檻(ms含造輸入, 僅供參考)
    //第1522項: 兩規模皆取3輪之最小(全規模原只量1輪, 全機忙碌造成之膨脹只進分子)
    let small = rounds(smallFrac[name])
    let big = rounds(1)
    finish({ ok: true, clean: big.clean, dirty: big.dirty, ms: Date.now() - t0, cpuSmall: Math.min(...small.us), cpuBig: Math.min(...big.us), cpuBigs: big.us }, 0)
}
