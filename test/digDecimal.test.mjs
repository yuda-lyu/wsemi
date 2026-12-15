import assert from 'assert'
import round from 'lodash-es/round.js'
import dig from '../src/dig.mjs'
import digExp from '../src/digExp.mjs'
import cfinancial from '../src/cfinancial.mjs'


//第1081項⑪(ws1215c第7項): dig以decimal.js展開lodash round之結果(new Decimal(round(v, idig)).toFixed(idig)),
//  修前以round(v, idig).toFixed(idig)輸出: 有效位數超過約16位時印出二進位浮點殘差(dig(0.1, 20)得'0.10000000000000000555'),
//  絕對值大於等於1e21時改為指數形(dig(1e21, 2)得'1e+21'); 取位規則(lodash round)不變, 負數之半數處置照舊(dig(-1.005, 2)為'-1.00')


//oldDig, 修前之算式(凍結之參考實作, 僅供對拍)
let oldDig = (v, idig) => {
    return round(Number(v), idig).toFixed(idig)
}


//expandPlain, 獨立於decimal.js之十進位展開(只用字串運算): 取Number之最短十進位表示(toExponential()), 依指數移動小數點, 補零至idig位小數
//  輸入須為已經lodash round之有限數字; -0與0一律無負號(同toFixed對-0之處置)
let expandPlain = (n, idig) => {
    if (n === 0) {
        return idig > 0 ? '0.' + '0'.repeat(idig) : '0'
    }
    let neg = n < 0
    let [m, e] = Math.abs(n).toExponential().split('e')
    let digits = m.replace('.', '')
    let ex = Number(e) //小數點在digits之第(ex + 1)位之後
    let ip = ''
    let fp = ''
    if (ex >= 0) {
        if (digits.length <= ex + 1) {
            ip = digits + '0'.repeat(ex + 1 - digits.length)
        }
        else {
            ip = digits.slice(0, ex + 1)
            fp = digits.slice(ex + 1)
        }
    }
    else {
        ip = '0'
        fp = '0'.repeat(-ex - 1) + digits
    }
    if (fp.length > idig) {
        throw new Error('expandPlain: more decimals than idig, the input was not rounded')
    }
    fp = fp + '0'.repeat(idig - fp.length)
    return (neg ? '-' : '') + ip + (idig > 0 ? '.' + fp : '')
}


//lcg, 確定性亂數(固定種子)
let lcg = (seed) => {
    let st = seed >>> 0
    return () => {
        st = (Math.imul(st, 1664525) + 1013904223) >>> 0
        return st / 4294967296
    }
}


describe(`dig(decimal.js展開, 第1081項⑪)`, function() {

    describe(`修前紅之三例(有效位數超過約16位、絕對值大於等於1e21)`, function() {

        it(`dig(0.1, 20)為'0.10000000000000000000'(修前為殘差'0.10000000000000000555')`, function() {
            assert.strict.deepStrictEqual(dig(0.1, 20), '0.10000000000000000000')
        })

        it(`dig(1234567.1, 12)為'1234567.100000000000'(修前為'1234567.100000000093')`, function() {
            assert.strict.deepStrictEqual(dig(1234567.1, 12), '1234567.100000000000')
        })

        it(`dig(1e21, 2)為'1000000000000000000000.00'(修前為指數形'1e+21')`, function() {
            assert.strict.deepStrictEqual(dig(1e21, 2), '1000000000000000000000.00')
        })

    })

    describe(`其餘舊說明所列之殘差與指數形例`, function() {

        it(`0.1之17位、0.1+0.2之17位與18位`, function() {
            assert.strict.deepStrictEqual(dig(0.1, 17), '0.10000000000000000')
            assert.strict.deepStrictEqual(dig(0.1 + 0.2, 17), '0.30000000000000004') //最短十進位表示為0.30000000000000004, 17位時原樣
            assert.strict.deepStrictEqual(dig(0.1 + 0.2, 18), '0.300000000000000040') //修前為'0.300000000000000044'
        })

        it(`整數部分超過約15位: 取最短十進位表示補零(修前末位為二進位近似值)`, function() {
            assert.strict.deepStrictEqual(dig(123456789012345680000, 2), '123456789012345680000.00') //修前為'123456789012345683968.00'
            assert.strict.deepStrictEqual(dig(2 ** 60, 0), '1152921504606847000') //2^60=1152921504606846976, 最短十進位表示為1152921504606847000
        })

        it(`絕對值大於等於1e21不再為指數形(正負、0位與2位)`, function() {
            assert.strict.deepStrictEqual(dig(1e25, 0), '10000000000000000000000000')
            assert.strict.deepStrictEqual(dig(-1e21, 2), '-1000000000000000000000.00')
            assert.strict.deepStrictEqual(dig(1e20, 2), '100000000000000000000.00') //1e21以下修前即為一般寫法, 不變
            assert.strict.deepStrictEqual(dig('1000000000000000000000', 1), '1000000000000000000000.0') //數字字串
        })

        it(`idig為100(上限)時補零至100位, 不含殘差`, function() {
            assert.strict.deepStrictEqual(dig(1.25, 100), '1.25' + '0'.repeat(98))
            assert.strict.deepStrictEqual(dig(0.1, 100), '0.1' + '0'.repeat(99))
        })

    })

    describe(`取位規則不變(lodash round), 負數之半數處置照舊`, function() {

        it(`正數半數進位、負數半數朝零(同lodash round)`, function() {
            assert.strict.deepStrictEqual(dig(1.005, 2), '1.01')
            assert.strict.deepStrictEqual(dig(-1.005, 2), '-1.00')
            assert.strict.deepStrictEqual(dig(0.5, 0), '1')
            assert.strict.deepStrictEqual(dig(-0.5, 0), '0')
            assert.strict.deepStrictEqual(dig(2.5, 0), '3')
            assert.strict.deepStrictEqual(dig(-2.5, 0), '-2')
        })

        it(`-0與捨入為0之負數不帶負號`, function() {
            assert.strict.deepStrictEqual(dig(-0, 0), '0')
            assert.strict.deepStrictEqual(dig(-0.4, 0), '0')
            assert.strict.deepStrictEqual(dig(-0.001, 2), '0.00')
            assert.strict.deepStrictEqual(dig('-0.001', 2), '0.00')
        })

        it(`字串型數字(去頭尾空白)與小數位預設0不變`, function() {
            assert.strict.deepStrictEqual(dig(' 1.005 ', 2), '1.01')
            assert.strict.deepStrictEqual(dig('1234567.89'), '1234568')
            assert.strict.deepStrictEqual(dig(1.25, Infinity), '1') //idig無效改用預設0
        })

        it(`極小值: 取最短十進位表示補零(修前為二進位展開)`, function() {
            assert.strict.deepStrictEqual(dig(1e-7, 8), '0.00000010')
            assert.strict.deepStrictEqual(dig(1e-7, 10), '0.0000001000')
        })

    })

    describe(`digExp與cfinancial經dig一併改變`, function() {

        it(`digExp: 大於等於1e21不再為指數形; 小於等於1e-6之指數形不變`, function() {
            assert.strict.deepStrictEqual(digExp(1e21, 2), '1000000000000000000000.00')
            assert.strict.deepStrictEqual(digExp(0.1, 20), '0.10000000000000000000')
            assert.strict.deepStrictEqual(digExp(0.000000123456789, 2), '1.23e-7')
            assert.strict.deepStrictEqual(digExp(0), '0')
        })

        it(`cfinancial: 大於等於1e21不再為'1e+21', 整數部分加千分位逗號`, function() {
            assert.strict.deepStrictEqual(cfinancial(1e21), '1,000,000,000,000,000,000,000')
            assert.strict.deepStrictEqual(cfinancial(1e21, 2), '1,000,000,000,000,000,000,000.00')
            assert.strict.deepStrictEqual(cfinancial(1234567.89, 1), '1,234,567.9')
        })

    })

    describe(`隨機對拍: 對修前算式與獨立之十進位展開`, function() {

        //語料: 量級10^-8～10^27(含1e21以上)、小數位0～21, 固定種子
        let genCases = (n, seed) => {
            let rnd = lcg(seed)
            let cs = []
            for (let i = 0; i < n; i++) {
                let v = (rnd() - 0.5) * 10 ** Math.floor(rnd() * 36 - 8)
                let d = Math.floor(rnd() * 22)
                cs.push([v, d])
            }
            return cs
        }

        let cases = genCases(30000, 20261215)

        //修前算式之結果可信之判準(同主控之對拍): 有效位數(整數位數加小數位數)小於16
        let sigOf = (v, d) => {
            return Math.max(0, Math.floor(Math.log10(Math.abs(v) || 1))) + 1 + d
        }

        it(`語料之鑑別力: 修前算式有殘差或指數形者、有效位數小於16者、大於等於1e21者各至少1000筆`, function() {
            let nDiff = 0
            let nLow = 0
            let nBig = 0
            for (let [v, d] of cases) {
                let a = oldDig(v, d)
                let b = expandPlain(round(v, d), d)
                if (a !== b) {
                    nDiff++
                }
                if (sigOf(v, d) < 16) {
                    nLow++
                }
                if (Math.abs(v) >= 1e21) {
                    nBig++
                }
            }
            assert.ok(nDiff >= 1000, `修前與獨立展開有差異者僅${nDiff}筆, 語料不足以鑑別`)
            assert.ok(nLow >= 1000, `有效位數小於16者僅${nLow}筆`)
            assert.ok(nBig >= 1000, `大於等於1e21者僅${nBig}筆`)
        })

        it(`全部案例: 輸出等於獨立之十進位展開(逐位, 不含殘差與指數形)`, function() {
            let bad = []
            for (let [v, d] of cases) {
                let r = dig(v, d)
                let e = expandPlain(round(v, d), d)
                if (r !== e) {
                    bad.push([v, d, r, e])
                }
            }
            assert.ok(bad.length === 0, `與獨立展開不同共${bad.length}筆, 首筆: ${JSON.stringify(bad[0])}`)
        })

        it(`全部案例: Number(輸出)等於Number(修前輸出)`, function() {
            let bad = []
            for (let [v, d] of cases) {
                let r = dig(v, d)
                let o = oldDig(v, d)
                if (Number(r) !== Number(o)) {
                    bad.push([v, d, r, o])
                }
            }
            assert.ok(bad.length === 0, `數值不同共${bad.length}筆, 首筆: ${JSON.stringify(bad[0])}`)
        })

        it(`有效位數小於16者: 文字與修前輸出逐位相同`, function() {
            let bad = []
            for (let [v, d] of cases) {
                if (sigOf(v, d) >= 16) {
                    continue
                }
                let r = dig(v, d)
                let o = oldDig(v, d)
                if (r !== o) {
                    bad.push([v, d, r, o])
                }
            }
            assert.ok(bad.length === 0, `文字不同共${bad.length}筆, 首筆: ${JSON.stringify(bad[0])}`)
        })

        it(`全部案例: 輸出為一般十進位寫法(無指數)且恰有idig位小數`, function() {
            let re = /^-?\d+(\.\d+)?$/
            let bad = []
            for (let [v, d] of cases) {
                let r = dig(v, d)
                let dec = r.includes('.') ? r.split('.')[1].length : 0
                if (!re.test(r) || dec !== d) {
                    bad.push([v, d, r])
                }
            }
            assert.ok(bad.length === 0, `格式不符共${bad.length}筆, 首筆: ${JSON.stringify(bad[0])}`)
        })

    })

})
