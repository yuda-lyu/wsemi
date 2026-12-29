import assert from 'assert/strict'
import { inspect } from 'node:util'
import maskDiagErr from '../src/maskDiagErr.mjs'


//maskDiagErr: ①toJSON之回傳內容含錯誤者, 檢查時不呼叫該錯誤自帶之toJSON而逐欄檢查 ②結果不隨可用之堆疊而異
//  規格: maskDiagErr之JSDoc, sgud/rule/rulebook_diag.md之R-DIAG-01規則6


let ss = ['pw1234']


describe(`maskDiagErr: an error inside the result of toJSON`, function() {

    let n = 0
    class EJ extends Error {
        toJSON() {
            n++
            return { m: this.message }
        }
    }
    let mk = {
        'as a value': (e) => ({ toJSON: () => ({ err: e }) }),
        'as an item': (e) => ({ toJSON: () => [e] }),
        'returned itself': (e) => ({ toJSON: () => e }),
        'deep inside': (e) => ({ toJSON: () => ({ a: { b: [{ e }] } }) }),
        'as the cause of another error': (e) => ({ toJSON: () => ({ err: new Error('ok', { cause: e }) }) }),
        'as an item of errors': (e) => ({ toJSON: () => new AggregateError([e], 'ok') }),
        'inside the result of an inner toJSON': (e) => ({ toJSON: () => ({ x: { toJSON: () => ({ e }) } }) }),
    }

    for (let k of Object.keys(mk)) {
        it(`should check the fields of the error without calling its toJSON: ${k}`, function() {
            n = 0
            let clean = mk[k](new EJ('clean'))
            assert.ok(maskDiagErr(clean, ss) === clean)
            let r = maskDiagErr(mk[k](new EJ('x pw1234')), ss)
            assert.deepStrictEqual([inspect(r, { depth: 9 }).includes('pw1234'), typeof r.toJSON, n], [false, 'string', 0])
        })
    }

    //spec: 含不可列舉之message、stack, 只在原型存取器上之name、message、code、cause、errors, 與自有欄位; 憑證鍵名之值與存取器視為需處理, 原型存取器讀取拋錯與欄位數逾上限而無從確認者亦同
    it(`should find a secret in any field of the error`, function() {
        class Acc extends Error {
            get code() {
                return 'pw1234'
            }
        }
        class Thr extends Error {
            get code() {
                throw new Error('t')
            }
        }
        let many = new Error('x')
        for (let i = 0; i < 5001; i++) {
            many[`k${i}`] = 1
        }
        let es = [
            Object.defineProperty(new Error('x'), 'message', { value: 'pw1234', enumerable: false }),
            Object.defineProperty(new Error('x'), 'stack', { value: 'at pw1234', enumerable: false }),
            Object.assign(new Error('x'), { detail: { a: ['pw1234'] } }),
            Object.assign(new Error('x'), { pw1234: 1 }),
            Object.assign(new Error('x'), { password: 'zz' }),
            Object.defineProperty(new Error('x'), 'info', { get: () => 'a', enumerable: true }),
            new DOMException('pw1234', 'AbortError'),
            new Acc('x'),
            new Thr('x'),
            many,
        ]
        for (let e of es) {
            let v = { toJSON: () => ({ e }) }
            let r = maskDiagErr(v, ss)
            assert.deepStrictEqual([r === v, typeof r.toJSON], [false, 'string'])
        }
        for (let e of [new Error('x'), Object.assign(new Error('x'), { detail: { a: ['b'] }, password: '' }), new DOMException('m', 'AbortError')]) {
            let v = { toJSON: () => ({ e }) }
            assert.ok(maskDiagErr(v, ss) === v)
        }
    })

    //spec: 循環之錯誤可走訪完畢
    it(`should finish on errors that refer to each other or to the object itself`, function() {
        let a = new Error('a')
        let b = new Error('b', { cause: a })
        a.cause = b
        let v = { toJSON: () => ({ a, b }) }
        a.owner = v
        assert.ok(maskDiagErr(v, ss) === v)
        b.x = 'pw1234'
        assert.ok(maskDiagErr(v, ss) !== v)
    })

})


describe(`maskDiagErr: the result does not depend on the remaining stack`, function() {

    let at = (d, f) => (d === 0 ? f() : at(d - 1, f))
    let show = (v) => inspect(v, { depth: 60, breakLength: Infinity })
    let shapes = {
        'a cycle through a plain object': () => {
            let e = new Error('x pw1234')
            e.cause = { x: e }
            return e
        },
        'six errors in a ring': () => {
            let es = Array.from({ length: 6 }, (_, i) => new Error(`e${i} pw1234`))
            es.forEach((e, i) => {
                e.cause = { n: es[(i + 1) % 6], p: es[(i + 5) % 6], l: [es[(i + 2) % 6]] }
            })
            return es[0]
        },
        'nested causes with Map and Set': () => {
            let e = new Error('x pw1234')
            let o = e
            for (let i = 0; i < 5; i++) {
                o.cause = new Error(`l${i} pw1234`)
                o = o.cause
            }
            o.cause = new Map([['a', new Map([['b', new Set([new Map([['c', ['pw1234']]])])]])]])
            return e
        },
    }

    //lim, 遞迴至幾乎用盡堆疊之層數
    let lim = 0
    before(function() {
        for (let d = 1000; d < 200000; d += 100) {
            try {
                at(d, () => 0)
                lim = d
            }
            catch (err) {
                break
            }
        }
    })

    for (let k of Object.keys(shapes)) {
        it(`should give the full copy or the fixed error, never a partly truncated copy: ${k}`, function() {
            //spec: 剩餘之堆疊不足以完成處理者回傳固定之new Error('***'), 不交出部分截斷之副本
            let v = shapes[k]()
            let full = show(maskDiagErr(v, ss))
            let c = { full: 0, fixed: 0, other: 0 }
            for (let d = lim - 1200; d < lim + 100; d += 11) {
                let r = null
                try {
                    r = at(d, () => maskDiagErr(v, ss))
                }
                catch (err) {
                    continue //連呼叫本函數之堆疊亦不足
                }
                let isFixed = r instanceof Error && r.message === '***' && r.cause === undefined && Object.keys(r).length === 0
                c[isFixed ? 'fixed' : (show(r) === full ? 'full' : 'other')]++
            }
            assert.deepStrictEqual([c.full > 20, c.fixed > 0, c.other], [true, true, 0])
        })
    }

    //spec: 循環處為'[Circular]'(經一般物件), 只經錯誤與陣列之循環指向副本
    it(`should cut the cycle through a plain object with '[Circular]' and point back to the copy for a cycle of errors`, function() {
        let r = maskDiagErr(shapes['a cycle through a plain object'](), ss)
        assert.deepStrictEqual([r.message, r.cause.x.message, r.cause.x.cause], ['x ***', 'x ***', '[Circular]'])
        let e = new Error('x pw1234')
        e.errors = [e]
        let r2 = maskDiagErr(e, ss)
        assert.ok(r2.errors[0] === r2)
    })

})
