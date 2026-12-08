import assert from 'assert'
import vm from 'vm'
import { spawnSync } from 'child_process'
import isAbortSignal from '../src/isAbortSignal.mjs'
import { revoked, hostileValues } from './tools/hostileValues.mjs'


//isAbortSignal(排程第1025項): 以AbortSignal.prototype.aborted之存取器做內部槽判定, 永不拋錯; 鴨子物件、Object.create(AbortSignal.prototype)、已撤銷之Proxy皆false
//  判true者可addEventListener且中止時收到通知、可讀reason
//  Node之AbortSignal以實例之自有Symbol屬性判定(非內部槽, Node 24實測): Proxy包裝之真signal為true(可正常使用), 以真signal為原型之物件另行擋下(其addEventListener於中止時收不到)


//usable, 判true之值: 掛abort監聽、中止、讀reason; abortWith為中止該值之函數
let usable = (v, abortWith) => {
    let hit = 0
    v.addEventListener('abort', () => {
        hit += 1
    })
    abortWith('why')
    return [hit, v.reason, v.aborted]
}


describe(`isAbortSignal`, function() {

    it(`真signal(未中止、已中止、AbortSignal.abort、timeout、any)皆true`, function() {
        let ac = new AbortController()
        let aborted = new AbortController()
        aborted.abort('x')
        let vs = [ac.signal, aborted.signal, AbortSignal.abort(), AbortSignal.timeout(100000), AbortSignal.any([ac.signal])]
        assert.strict.deepStrictEqual(vs.map((v) => isAbortSignal(v)), [true, true, true, true, true])
    })

    it(`判true者可addEventListener且中止時收到通知、可讀reason與aborted`, function() {
        let ac = new AbortController()
        assert.strict.deepStrictEqual(isAbortSignal(ac.signal), true)
        assert.strict.deepStrictEqual(usable(ac.signal, (r) => ac.abort(r)), [1, 'why', true])
        let ac2 = new AbortController()
        let any = AbortSignal.any([ac2.signal])
        assert.strict.deepStrictEqual(usable(any, (r) => ac2.abort(r)), [1, 'why', true])
        let ac3 = new AbortController()
        let proxied = new Proxy(ac3.signal, {})
        assert.strict.deepStrictEqual(isAbortSignal(proxied), true)
        assert.strict.deepStrictEqual(usable(proxied, (r) => ac3.abort(r)), [1, 'why', true])
    })

    it(`鴨子物件、Object.create(AbortSignal.prototype)、AbortController、EventTarget皆false`, function() {
        let duck = { aborted: false, reason: undefined, addEventListener() {}, removeEventListener() {}, [Symbol.toStringTag]: 'AbortSignal' }
        let proto = Object.create(AbortSignal.prototype)
        for (let [name, v] of [['duck', duck], ['Object.create', proto], ['controller', new AbortController()], ['EventTarget', new EventTarget()]]) {
            assert.strict.deepStrictEqual([name, isAbortSignal(v)], [name, false])
        }
    })

    it(`已撤銷之Proxy(包真signal或一般物件)為false且不拋錯`, function() {
        for (let v of [revoked(new AbortController().signal), revoked({})]) {
            let r = null
            assert.doesNotThrow(() => {
                r = isAbortSignal(v)
            })
            assert.ok(r === false, 'revoked proxy must be false')
        }
    })

    it(`以真signal為原型之物件與把自有屬性複製到一般物件者為false(其監聽收不到中止通知或沒有監聽方法)`, function() {
        let ac = new AbortController()
        let created = Object.create(ac.signal)
        let copied = Object.assign({}, ac.signal)
        let nullProto = Object.assign(Object.create(null), ac.signal)
        assert.strict.deepStrictEqual([isAbortSignal(created), isAbortSignal(copied), isAbortSignal(nullProto)], [false, false, false])
    })

    it(`把真signal之自有屬性複製到函數者為false(只收物件)`, function() {
        let fn = Object.assign(function() {}, new AbortController().signal)
        assert.strict.deepStrictEqual(isAbortSignal(fn), false)
    })

    it(`執行環境無AbortSignal者一律為false`, function() {
        this.timeout(20000)
        //以子行程於載入前移除全域AbortSignal
        let dir = new URL('../src/', import.meta.url).href
        let code = [
            `delete globalThis.AbortSignal`,
            `let { default: isAbortSignal } = await import('${dir}isAbortSignal.mjs')`,
            `process.stdout.write(JSON.stringify([typeof globalThis.AbortSignal, isAbortSignal({}), isAbortSignal(null)]))`,
        ].join('\n')
        let o = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 10000, windowsHide: true })
        assert.strict.deepStrictEqual([o.status, o.stdout], [0, '["undefined",false,false]'])
    })

    it(`惡意值集合皆false且不拋錯`, function() {
        for (let h of hostileValues()) {
            let r = null
            assert.doesNotThrow(() => {
                r = isAbortSignal(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, false])
        }
    })

    it(`原始值與其他物件為false`, function() {
        for (let v of [undefined, null, 0, 1, '', 'AbortSignal', true, Symbol('s'), 10n, {}, [], () => {}]) {
            assert.ok(isAbortSignal(v) === false, typeof v)
        }
    })

    it(`讀取即拋錯之存取器物件為false且不呼叫其aborted`, function() {
        let hit = 0
        let o = {
            get aborted() {
                hit += 1
                throw new Error('boom')
            },
        }
        assert.strict.deepStrictEqual([isAbortSignal(o), hit], [false, 0])
    })

    it(`Node之vm新context沒有AbortController故無他realm之真signal(跨realm之真signal於瀏覽器測)`, function() {
        let ctx = vm.createContext({})
        let r = vm.runInContext('[typeof AbortController, typeof AbortSignal]', ctx)
        assert.strict.deepStrictEqual(Array.from(r), ['undefined', 'undefined'])
        //主realm之signal交給vm context之程式持有後再傳回, 仍為同一物件
        let ac = new AbortController()
        let back = vm.runInNewContext('(s) => s', {})(ac.signal)
        assert.strict.deepStrictEqual(isAbortSignal(back), true)
    })

})
