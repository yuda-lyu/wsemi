import assert from 'assert'
import isb64 from '../src/isb64.mjs'
import b642u8arr from '../src/b642u8arr.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { hostileValues } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第920項b輪 isb64(v, { padded }) 之行為表(R-B64-01, sgud/rule/rulebook_helper.md); 每案標明對應之列
//  列1 非原始字串(含String包裝物件、數字、null、物件、惡意值) → false, 不拋錯
//  列2 只含標準字母表(A-Z a-z 0-9 + /)且長度模4為0 → true; 空字串 → true(RFC 4648 §10)
//  列3 未補齊之末段2或3字元 → 預設true(loose, 同b642u8arr與Uint8Array.fromBase64預設); padded:true → false
//  列4 末段僅1字元(長度模4為1, 無論有無補齊字元) → false
//  列5 補齊字元: 只可在末端、至多2個; 1個時末段3字元、2個時末段2字元, 否則false
//  列6 空白(含換行)、URL安全字母表(- _)、其他字元 → false
//  列7 opt非一般物件或讀取拋錯 → 視為未給; padded須恰為true才生效
//  列8 與b642u8arr同一規則: 不含空白之字串s, isb64(s)為true若且唯若b642u8arr(s)之state為'success'


//oracle, 依RFC 4648逐字寫出之正則(與實作不同寫法): 預設(loose)允許末段2或3字元未補齊, padded要求長度為4之倍數
let reLoose = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2,3}|[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
let rePadded = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/


//allStrs, 以字元集chars組出長度0~nMax之全部字串
function allStrs(chars, nMax) {
    let r = ['']
    let layer = ['']
    for (let n = 1; n <= nMax; n++) {
        let next = []
        for (let s of layer) {
            for (let c of chars) {
                next.push(s + c)
            }
        }
        for (let s of next) {
            r.push(s)
        }
        layer = next
    }
    return r
}


describe(`isb64`, function() {

    it(`列2: 標準寫法(長度模4為0)為true, 空字串為true`, function() {
        assert.strict.deepStrictEqual(isb64('YWJj'), true)
        assert.strict.deepStrictEqual(isb64('YWI='), true)
        assert.strict.deepStrictEqual(isb64('YQ=='), true)
        assert.strict.deepStrictEqual(isb64('+/+/'), true)
        assert.strict.deepStrictEqual(isb64('AAAAAAAA'), true)
        assert.strict.deepStrictEqual(isb64(''), true)
        assert.strict.deepStrictEqual(isb64('', { padded: true }), true)
        assert.strict.deepStrictEqual(isb64('YWI=', { padded: true }), true)
        assert.strict.deepStrictEqual(isb64('YQ==', { padded: true }), true)
    })

    it(`列3: 末段2或3字元未補齊, 預設true、padded:true為false`, function() {
        assert.strict.deepStrictEqual(isb64('YWI'), true)
        assert.strict.deepStrictEqual(isb64('YQ'), true)
        assert.strict.deepStrictEqual(isb64('YWJjYWI'), true)
        assert.strict.deepStrictEqual(isb64('YWI', { padded: true }), false)
        assert.strict.deepStrictEqual(isb64('YQ', { padded: true }), false)
        assert.strict.deepStrictEqual(isb64('YWJjYWI', { padded: true }), false)
    })

    it(`列4: 末段僅1字元為false(有無補齊字元皆然)`, function() {
        for (let s of ['Y', 'YWJjZ', 'Y=', 'Y==', 'Y===', 'YWJjZ=', 'YWJjZ==']) {
            assert.strict.deepStrictEqual([s, isb64(s)], [s, false])
            assert.strict.deepStrictEqual([s, isb64(s, { padded: true })], [s, false])
        }
    })

    it(`列5: 補齊字元之位置與個數`, function() {
        //在中段、多於2個、與末段長度不配對
        for (let s of ['YW=I', '=YWI', 'Y=WI', 'YQ===', 'YWJj====', 'YWI==', 'YQ=', 'YWJj=', 'YWJj==', '=', '==', '====']) {
            assert.strict.deepStrictEqual([s, isb64(s)], [s, false])
            assert.strict.deepStrictEqual([s, isb64(s, { padded: true })], [s, false])
        }
    })

    it(`列6: 空白、URL安全字母表與其他字元為false`, function() {
        for (let s of ['YW Jj', ' YWJj', 'YWJj ', 'YWJj\n', 'YW\r\nJj', '\tYWJj', 'YWJj ', 'YWJj　', '-_8', 'YW-j', 'YW_j', 'YWJ!', 'YWJ.', 'ＹＷＪｊ', 'YWJ\u0000', 'YW%3D']) {
            assert.strict.deepStrictEqual([s, isb64(s)], [s, false])
        }
    })

    it(`列1: 非原始字串為false且不拋錯(含String包裝物件、惡意值)`, function() {
        for (let v of [undefined, null, 0, 123, NaN, true, {}, [], ['YWJj'], () => 'YWJj', Symbol('YWJj'), 1n, new String('YWJj'), new Uint8Array([1, 2]), new Date(0)]) {
            assert.strict.deepStrictEqual(isb64(v), false)
            assert.strict.deepStrictEqual(isb64(v, { padded: true }), false)
        }
        for (let h of hostileValues()) {
            let r
            assert.strict.doesNotThrow(() => {
                r = isb64(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, false])
        }
    })

    it(`列7: opt非一般物件或讀取拋錯視為未給; padded須恰為true`, function() {
        //'YWI'於padded生效時為false, 故可鑑別opt是否被採用
        for (let o of [undefined, null, 1, 'padded', [], [true], () => {}, new Date(0)]) {
            assert.strict.deepStrictEqual(isb64('YWI', o), true)
        }
        for (let pv of [false, 'true', 1, 0, null, undefined, {}, [true], new Boolean(true)]) {
            assert.strict.deepStrictEqual([String(pv), isb64('YWI', { padded: pv })], [String(pv), true])
        }
        //繼承之padded不讀(只讀自有屬性)
        let inherited = Object.create({ padded: true })
        assert.strict.deepStrictEqual(isb64('YWI', inherited), true)
        //Object.create(null)之一般物件可用
        let bare = Object.create(null)
        bare.padded = true
        assert.strict.deepStrictEqual(isb64('YWI', bare), false)
        //惡意之opt: 不拋錯且同未給
        for (let h of hostileValues()) {
            let r
            assert.strict.doesNotThrow(() => {
                r = isb64('YWI', h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, true])
        }
        //padded讀取拋錯 → 同未給, 不拋錯
        let o = {}
        Object.defineProperty(o, 'padded', {
            get() {
                throw new Error('boom')
            },
            enumerable: true
        })
        assert.strict.deepStrictEqual(isb64('YWI', o), true)
    })

    it(`列7: padded於入口快照(getOptReader之keys預讀): 其後讀取opt.debug時改寫padded不影響本次判定`, function() {
        //'YWI'於padded生效時為false, 未生效時為true
        let optOn = {
            padded: true,
            get debug() {
                this.padded = false
                return false
            },
        }
        assert.strict.deepStrictEqual(isb64('YWI', optOn), false)
        let optOff = {
            padded: false,
            get debug() {
                this.padded = true
                return false
            },
        }
        assert.strict.deepStrictEqual(isb64('YWI', optOff), true)
    })

    it(`列7: padded為非預期之值時, debug警告為固定詞彙(不含輸入值)`, function() {
        getOptReader.resetWarned() //同一tag、key每行程只警告一次, 先重設
        let logs = []
        let r = isb64('YWI', { padded: 'secret-value', debug: true, funLog: (m) => logs.push(String(m)) })
        assert.strict.deepStrictEqual(r, true)
        assert.strict.ok(logs.length >= 1, JSON.stringify(logs))
        for (let m of logs) {
            assert.strict.ok(m.indexOf('secret-value') < 0, m)
            assert.strict.ok(m.indexOf('isb64') >= 0, m)
        }
        //逐字: 函數名、鍵、應為之種類與所用之預設
        assert.strict.deepStrictEqual(logs, ['[wsemi isb64] invalid opt.padded: must be a boolean, using default false'])
    })

    it(`列2~列6: 小字母表窮舉(長度0~8)對RFC 4648逐字之正則一致(預設與padded)`, function() {
        //字元集含: 字母表內2種(A、/)、補齊字元、URL安全字元、空白; 共5^0+…+5^8筆
        let n = 0
        for (let s of allStrs(['A', '/', '=', '-', ' '], 8)) {
            let want = reLoose.test(s)
            let wantP = rePadded.test(s)
            if (isb64(s) !== want || isb64(s, { padded: true }) !== wantP) {
                assert.strict.fail(`s=${JSON.stringify(s)} loose=${isb64(s)}/${want} padded=${isb64(s, { padded: true })}/${wantP}`)
            }
            n++
        }
        assert.strict.deepStrictEqual(n, 488281)
    })

    it(`列8: 與b642u8arr同一規則(不含空白之字串窮舉長度0~7)`, function() {
        let nTrue = 0
        let nFalse = 0
        for (let s of allStrs(['Q', '+', '=', '_'], 7)) {
            let st = b642u8arr(s, { returnWithStateAndMsg: true }).state
            let want = st === 'success'
            assert.strict.deepStrictEqual([s, isb64(s)], [s, want])
            if (want) {
                nTrue++
            }
            else {
                nFalse++
            }
        }
        //前提: 兩類皆有足量之樣本(否則窮舉無鑑別力)
        assert.strict.ok(nTrue >= 100 && nFalse >= 100, `${nTrue} ${nFalse}`)
    })

    it(`列8: 含空白之字串, isb64為false而b642u8arr剝除空白後可成功(兩者分工)`, function() {
        assert.strict.deepStrictEqual(isb64('YW Jj'), false)
        assert.strict.deepStrictEqual(b642u8arr('YW Jj', { returnWithStateAndMsg: true }).state, 'success')
        assert.strict.deepStrictEqual(isb64('YW Jj'.replace(/[\t\n\f\r ]/g, '')), true)
    })

    it(`不檢查末段未用之位元(同b642u8arr): 'YR=='與'YQ=='皆為true`, function() {
        assert.strict.deepStrictEqual(isb64('YR=='), true)
        assert.strict.deepStrictEqual(isb64('YWJ='), true)
    })

    it(`長字串不受影響(1MB之合法base64為true, 單點改壞為false)`, function() {
        let s = 'QUJD'.repeat(262144)
        assert.strict.deepStrictEqual(isb64(s), true)
        assert.strict.deepStrictEqual(isb64(s, { padded: true }), true)
        assert.strict.deepStrictEqual(isb64(s.slice(0, 500000) + '-' + s.slice(500001)), false)
        assert.strict.deepStrictEqual(isb64(s + 'Q'), false)
    })

})
