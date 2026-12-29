import assert from 'assert/strict'
import fs from 'fs'
import vm from 'vm'
import isThenable from '../src/isThenable.mjs'
import ispm from '../src/ispm.mjs'
import genPm from '../src/genPm.mjs'


//規則帳本: sgud/rule/rulebook_judge_nothrow.md R-THENABLE-01
describe(`isThenable(R-THENABLE-01)`, function() {

    class Query {
        then(resolve) {
            resolve('rows')
        }
    }

    //mkFun, 帶then之函數
    let mkFun = () => {
        let f = () => {}
        f.then = (resolve) => resolve(1)
        return f
    }

    //revoked, 已撤銷之Proxy
    let revoked = (target) => {
        let p = Proxy.revocable(target, {})
        p.revoke()
        return p.proxy
    }

    //yes, 以await會等待者; no, await得原值者
    let yes = {
        'Promise.resolve(1)': () => Promise.resolve(1),
        'async函數之回傳值': () => (async () => 1)(),
        'genPm()': () => {
            let pm = genPm()
            pm.resolve(1)
            return pm
        },
        '他領域之Promise': () => vm.runInNewContext('Promise.resolve(1)'),
        '他領域之thenable': () => vm.runInNewContext('({ then: (resolve) => resolve(1) })'),
        '{ then: 函數 }': () => ({ then: (resolve) => resolve(1) }),
        '類別實例(then在原型)': () => new Query(),
        '帶then之函數': mkFun,
        '原型為null而有then': () => Object.assign(Object.create(null), { then: (resolve) => resolve(1) }),
        '不可列舉之then': () => Object.defineProperty({}, 'then', { value: (resolve) => resolve(1) }),
        '另有subscribe之thenable': () => ({ subscribe: () => {}, then: (resolve) => resolve(1) }),
        '改過標籤之Promise': () => Object.defineProperty(Promise.resolve(1), Symbol.toStringTag, { value: 'X' }),
        '帶then之陣列': () => Object.assign([], { then: (resolve) => resolve(1) }),
        'Proxy包住之thenable': () => new Proxy({ then: (resolve) => resolve(1) }, {}),
    }
    let no = {
        '{ then: 1 }': () => ({ then: 1 }),
        '{ then: null }': () => ({ then: null }),
        '{ then: {} }': () => ({ then: {} }),
        '只有catch': () => ({ catch: () => {} }),
        '偽造Promise標籤而無then': () => ({ [Symbol.toStringTag]: 'Promise' }),
        '{}': () => ({}),
        '[]': () => [],
        '[Promise]': () => [Promise.resolve(1)],
        '函數': () => () => {},
        'async函數本身': () => async () => {},
        '類別': () => Query,
        'Date': () => new Date(0),
        'Map': () => new Map([['then', () => {}]]),
        '\'abc\'': () => 'abc',
        '\'\'': () => '',
        '\'then\'': () => 'then',
        '0': () => 0,
        '1.25': () => 1.25,
        'NaN': () => NaN,
        'true': () => true,
        'false': () => false,
        '1n': () => 1n,
        'Symbol': () => Symbol('then'),
        'null': () => null,
        'undefined': () => undefined,
    }

    //waited, 語言之await是否等待該值: 得到原值者為未等待(各案thenable所交出者皆非其本身)
    let waited = async (v) => {
        let r = await v
        return !Object.is(r, v)
    }

    for (let [name, mk] of Object.entries(yes)) {
        it(`${name}: 為true, 且await會等待`, async function() {
            assert.equal(isThenable(mk()), true)
            assert.equal(await waited(mk()), true)
        })
    }

    for (let [name, mk] of Object.entries(no)) {
        it(`${name}: 為false, 且await得原值`, async function() {
            let v = mk()
            assert.equal(isThenable(v), false)
            assert.equal(await waited(v), false)
        })
    }

    it(`讀取即拋錯者: 為false而不拋錯`, function() {
        assert.equal(isThenable(revoked({})), false)
        assert.equal(isThenable(revoked(() => {})), false)
        assert.equal(isThenable(Object.defineProperty({}, 'then', {
            get() {
                throw new Error('x')
            },
        })), false)
        assert.equal(isThenable(new Proxy({}, {
            get() {
                throw new Error('x')
            },
        })), false)
    })

    it(`then只讀一次且不呼叫, 不讀其他屬性`, function() {
        let keys = []
        let called = 0
        let v = new Proxy({
            then: () => {
                called++
            },
        }, {
            get: (o, k) => {
                keys.push(k)
                return o[k]
            },
        })
        assert.equal(isThenable(v), true)
        assert.deepEqual(keys, ['then'])
        assert.equal(called, 0)
    })

    it(`原始值不看原型上之then(同await)`, function() {
        let ps = [String.prototype, Number.prototype, Boolean.prototype, Symbol.prototype, BigInt.prototype]
        let rs = []
        try {
            for (let p of ps) {
                Object.defineProperty(p, 'then', { value: () => {}, configurable: true })
            }
            rs = ['abc', 1, true, Symbol('a'), 1n].map(isThenable)
        }
        finally {
            for (let p of ps) {
                delete p.then
            }
        }
        assert.deepEqual(rs, [false, false, false, false, false])
    })

    it(`與ispm之分別: ispm只認原生Promise之標籤與帶then之函數`, function() {
        assert.deepEqual([Promise.resolve(1), mkFun()].map((v) => [ispm(v), isThenable(v)]), [[true, true], [true, true]])
        assert.deepEqual([{ then: (resolve) => resolve(1) }, new Query()].map((v) => [ispm(v), isThenable(v)]), [[false, true], [false, true]])
    })

    it(`由套件入口匯出(src/index.mjs由toolg/gPackageIndex.mjs產生)`, function() {
        let lines = fs.readFileSync('./src/index.mjs', 'utf8').split(/\r?\n/).filter((l) => /isThenable\b/.test(l))
        assert.deepEqual(lines, [`export { default as isThenable } from './isThenable.mjs'`])
    })

})
