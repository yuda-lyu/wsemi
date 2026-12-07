import assert from 'assert'
import cp from 'child_process'
import getEnvValue from '../src/getEnvValue.mjs'


describe(`getEnvValue (排程第895項B15)`, function() {

    let env = { Path: 'p1', PATH: 'p2', HOME: '/h', EMPTY: '', Gone: undefined }

    it(`should ignore case on win32, taking the first matching key in lexicographic order`, function() {
        assert.strict.deepStrictEqual(getEnvValue(env, 'path', { platform: 'win32' }), { key: 'PATH', value: 'p2' })
        assert.strict.deepStrictEqual(getEnvValue({ PATH: 'p2', Path: 'p1' }, 'Path', { platform: 'win32' }), { key: 'PATH', value: 'p2' }) //與插入順序無關
        assert.strict.deepStrictEqual(getEnvValue({ Path: 'p1' }, 'PATH', { platform: 'win32' }), { key: 'Path', value: 'p1' })
        assert.strict.deepStrictEqual(getEnvValue(env, 'home', { platform: 'win32' }), { key: 'HOME', value: '/h' })
        assert.strict.deepStrictEqual(getEnvValue(env, 'EMPTY', { platform: 'win32' }), { key: 'EMPTY', value: '' })
        assert.strict.deepStrictEqual(getEnvValue(env, 'gone', { platform: 'win32' }), null)
        assert.strict.deepStrictEqual(getEnvValue({ a: 'x', A: undefined }, 'a', { platform: 'win32' }), null) //字典序第一個之值為undefined: 子行程收不到任何一個
    })

    it(`should return the same entry a child process receives on win32`, function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let e = { SystemRoot: process.env.SystemRoot, Zz_dup: 'mixed', ZZ_DUP: 'upper' }
        let r = cp.spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.env.ZZ_DUP))'], { env: e, encoding: 'utf8', windowsHide: true, timeout: 20000 })
        assert.strict.deepStrictEqual(getEnvValue(e, 'zz_dup'), { key: 'ZZ_DUP', value: r.stdout })
    })

    it(`should be case sensitive on other platforms`, function() {
        assert.strict.deepStrictEqual(getEnvValue(env, 'PATH', { platform: 'linux' }), { key: 'PATH', value: 'p2' })
        assert.strict.deepStrictEqual(getEnvValue(env, 'path', { platform: 'linux' }), null)
        assert.strict.deepStrictEqual(getEnvValue(env, 'Gone', { platform: 'linux' }), null)
        assert.strict.deepStrictEqual(getEnvValue(Object.create({ X: 'y' }), 'X', { platform: 'linux' }), null) //只認自有鍵
    })

    it(`should follow the current platform by default`, function() {
        let r = getEnvValue({ Zz: '1' }, 'ZZ')
        assert.strict.deepStrictEqual(r, process.platform === 'win32' ? { key: 'Zz', value: '1' } : null)
        assert.strict.deepStrictEqual(getEnvValue({ Zz: '1' }, 'ZZ', { platform: '' }), r)
        assert.strict.deepStrictEqual(getEnvValue({ Zz: '1' }, 'ZZ', { platform: 5 }), r)
        assert.strict.ok(getEnvValue(process.env, 'PATH') !== null)
    })

    it(`should return null instead of throwing on invalid input`, function() {
        for (let [e, k] of [[null, 'a'], [undefined, 'a'], ['abc', 'a'], [{}, ''], [{}, null], [{ a: '1' }, 5]]) {
            assert.strict.deepStrictEqual(getEnvValue(e, k), null)
        }
        let bad = new Proxy({}, {
            ownKeys: () => {
                throw new Error('x')
            }
        })
        assert.strict.deepStrictEqual(getEnvValue(bad, 'a', { platform: 'win32' }), null)
    })

})


describe(`getEnvValue之opt.keepUndefined(排程第917項b輪, 第912項)`, function() {

    //規格: getEnvValue之JSDoc「opt.keepUndefined: 相符之鍵其值為undefined時是否回傳{ key, value: undefined }, 預設false代表視為未設定而回傳null(同前版); 給true者可分辨『鍵在而值為undefined』與『無此鍵』(回傳null); 非布林值視為未給」

    it(`true時鍵在而值為undefined回{ key, value: undefined }, 無此鍵仍回null(兩平台)`, function() {
        let r1 = getEnvValue({ Gone: undefined, HOME: '/h' }, 'Gone', { platform: 'linux', keepUndefined: true })
        assert.strict.deepStrictEqual(r1, { key: 'Gone', value: undefined })
        assert.ok(Object.prototype.hasOwnProperty.call(r1, 'value'), 'value key present')
        assert.strict.deepStrictEqual(getEnvValue({ HOME: '/h' }, 'Gone', { platform: 'linux', keepUndefined: true }), null)
        assert.strict.deepStrictEqual(getEnvValue({ Gone: undefined }, 'gone', { platform: 'linux', keepUndefined: true }), null) //分大小寫
        assert.strict.deepStrictEqual(getEnvValue({ Gone: undefined }, 'GONE', { platform: 'win32', keepUndefined: true }), { key: 'Gone', value: undefined })
        //win32: 字典序第一個相符者之值為undefined時回該鍵(其餘大小寫變體子行程亦收不到)
        assert.strict.deepStrictEqual(getEnvValue({ a: 'x', A: undefined }, 'a', { platform: 'win32', keepUndefined: true }), { key: 'A', value: undefined })
        //有值者同前
        assert.strict.deepStrictEqual(getEnvValue({ a: 'x', A: undefined }, 'a', { platform: 'linux', keepUndefined: true }), { key: 'a', value: 'x' })
        //只認自有可列舉鍵
        assert.strict.deepStrictEqual(getEnvValue(Object.create({ X: undefined }), 'X', { platform: 'linux', keepUndefined: true }), null)
        let ne = {}
        Object.defineProperty(ne, 'X', { value: undefined, enumerable: false })
        assert.strict.deepStrictEqual(getEnvValue(ne, 'X', { platform: 'linux', keepUndefined: true }), null)
    })

    it(`預設(未給、false、非布林值)同前版: 值為undefined者回null, 且debug時警告非布林值`, function() {
        for (let o of [{}, { keepUndefined: false }, { keepUndefined: 'true' }, { keepUndefined: 1 }, { keepUndefined: null }, undefined]) {
            assert.strict.deepStrictEqual(getEnvValue({ Gone: undefined }, 'Gone', { platform: 'linux', ...(o || {}) }), null)
        }
        let msgs = []
        getEnvValue({ Gone: undefined }, 'Gone', { platform: 'linux', keepUndefined: 'yes', debug: true, funLog: (m) => msgs.push(m) })
        assert.ok(msgs.some((m) => m === '[wsemi getEnvValue] invalid opt.keepUndefined: must be a boolean, using default false'), JSON.stringify(msgs))
    })

})
