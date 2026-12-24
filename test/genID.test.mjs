import assert from 'assert'
import { spawnSync } from 'child_process'
import genID from '../src/genID.mjs'
import randStr from '../src/_randStr.mjs'


describe(`genID`, function() {

    it(`should length eq. 32 return true when no input`, function() {
        let r = genID()
        assert.strict.deepStrictEqual(r.length, 32)
    })

    it(`should return '' when input '100abc'`, function() {
        let r = genID('100abc')
        assert.strict.deepStrictEqual(r.length, 32)
    })

    it(`should return '' when input ''`, function() {
        let r = genID('')
        assert.strict.deepStrictEqual(r.length, 32)
    })

    it(`should return '' when input []`, function() {
        let r = genID([])
        assert.strict.deepStrictEqual(r.length, 32)
    })

    it(`should return '' when input {}`, function() {
        let r = genID({})
        assert.strict.deepStrictEqual(r.length, 32)
    })

    it(`should return '' when input null`, function() {
        let r = genID(null)
        assert.strict.deepStrictEqual(r.length, 32)
    })

    it(`should length eq. 32 return true when input undefined`, function() {
        let r = genID(undefined)
        assert.strict.deepStrictEqual(r.length, 32)
    })

    it(`should length eq. 32 return true when input NaN`, function() {
        let r = genID(NaN)
        assert.strict.deepStrictEqual(r.length, 32)
    })

    //亂數來源為globalThis.crypto.getRandomValues(取代Math.random), 各字元機率相同(拒絕取樣)
    describe(`random source`, function() {

        let desc = null

        beforeEach(function() {
            desc = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
        })

        afterEach(function() {
            Object.defineProperty(globalThis, 'crypto', desc)
        })

        //useCrypto, 以替身取代globalThis.crypto(afterEach還原)
        let useCrypto = (v) => {
            Object.defineProperty(globalThis, 'crypto', { value: v, configurable: true, enumerable: true, writable: true })
        }

        it(`should not use Math.random: two ids differ and Math.random is not called when it is replaced with a fixed value`, function() {
            let orig = Math.random
            let n = 0
            let rs = []
            Math.random = () => {
                n++
                return 0.5
            }
            try {
                rs = [genID(), genID()]
            }
            finally {
                Math.random = orig
            }
            assert.strict.deepStrictEqual(n, 0)
            assert.strict.notStrictEqual(rs[0], rs[1])
            assert.strict.deepStrictEqual(rs.map((r) => /^[0-9A-Za-z]{32}$/.test(r)), [true, true])
        })

        it(`should map each byte to one of 62 characters with equal probability by discarding bytes from 248`, function() {
            //替身依序給0至255: 0至247恰為每字元4次, 248至255捨棄
            let k = 0
            useCrypto({
                getRandomValues: (u) => {
                    for (let i = 0; i < u.length; i++) {
                        u[i] = k % 256
                        k++
                    }
                    return u
                }
            })
            let chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
            let r = genID(248)
            assert.strict.deepStrictEqual(r, chars.repeat(4)) //0對'0', 61對'z', 62對'0'
            k = 240 //240至247, 其後8個捨棄, 再自0起
            assert.strict.deepStrictEqual(genID(10), `${chars.slice(240 % 62, 240 % 62 + 8)}01`)
        })

        it(`should ask getRandomValues for at most 65536 bytes at a time and give the exact length for a long id`, function() {
            let lens = []
            let c = globalThis.crypto
            useCrypto({
                getRandomValues: (u) => {
                    lens.push(u.length)
                    return c.getRandomValues(u)
                }
            })
            for (let len of [1, 32, 32768, 32769, 200000]) {
                lens = []
                let r = genID(len)
                assert.strict.deepStrictEqual([r.length, /^[0-9A-Za-z]+$/.test(r)], [len, true])
                assert.strict.deepStrictEqual(Math.max(...lens) <= 65536, true, `${len}: ${Math.max(...lens)}`)
            }
            assert.strict.deepStrictEqual(lens.length > 1, true) //最後一種長度分次取
        })

        it(`should take crypto at each call, not when the module is loaded`, function() {
            useCrypto({ getRandomValues: (u) => u.fill(1) })
            assert.strict.deepStrictEqual(genID(5), '11111')
            useCrypto({ getRandomValues: (u) => u.fill(2) })
            assert.strict.deepStrictEqual(genID(5), '22222')
        })

        it(`should throw a fixed message instead of falling back to Math.random when crypto.getRandomValues is not available`, function() {
            for (let v of [undefined, null, {}, { getRandomValues: null }]) {
                useCrypto(v)
                assert.strict.throws(() => genID(), { message: 'crypto.getRandomValues is not available' })
            }
            //子行程內連crypto此屬性亦移除
            let url = new URL('../src/genID.mjs', import.meta.url).href
            let code = `
                delete globalThis.crypto
                let genID = (await import('${url}')).default
                let msg = ''
                try { genID() } catch (err) { msg = err.message }
                console.log(JSON.stringify(['crypto' in globalThis, msg]))
            `
            let p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000, windowsHide: true })
            assert.strict.deepStrictEqual([p.status, String(p.stdout).trim()], [0, JSON.stringify([false, 'crypto.getRandomValues is not available'])], p.stderr)
        })

        it(`randStr should keep asking until enough characters are kept, even when fewer bytes than asked are given`, function() {
            let asks = []
            let batches = [[250, 1], [255], [2, 3, 4]]
            let r = randStr(3, (m) => {
                asks.push(m)
                return batches[asks.length - 1]
            })
            assert.strict.deepStrictEqual([r, asks], ['123', [6, 6, 6]])
        })

    })

})
