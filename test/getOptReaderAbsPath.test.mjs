import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import getOptReader from '../src/getOptReader.mjs'
import chkPath from '../src/chkPath.mjs'


//rd.strictPath之spec.abs(規格: src/getOptReader.mjs之JSDoc規則18; sgud/rule/rulebook_optreader_ext.md之R-OPT-READER-01規則18)
//  A1 恰為true時, 給了且有效者回傳呼叫rd.strictPath當下之工作目錄所定之絕對路徑(path.resolve); 未給abs或非true者原樣回傳
//  A2 檢測與訊息以原字串, 同未給abs時
//  A3 未給者原樣回傳def, 不轉換
//  A4 與segment同給、執行環境無path模組, 為程式誤用: 於呼叫當下拋錯而不論該鍵有無給
//  A5 path.resolve拋錯(工作目錄已不存在)者拋錯, 不交出相對路徑


let msgOf = (f) => {
    try {
        f()
    }
    catch (err) {
        return err.message
    }
    return null
}


describe('getOptReader之rd.strictPath之spec.abs', function() {

    let cwd = process.cwd()
    let base = path.resolve('test/_tmp/getOptReaderAbsPath')
    let [A, B] = [path.join(base, 'A'), path.join(base, 'B')]

    before(function() {
        for (let d of [A, B]) {
            fs.mkdirSync(d, { recursive: true })
        }
    })

    afterEach(function() {
        process.chdir(cwd)
    })

    after(function() {
        fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    it('A1 以呼叫當下之工作目錄定案, 其後切換不影響', function() {
        process.chdir(A)
        let rd = getOptReader('t', { fd: './data', fp: 'x/../b.txt', q: 'keep/' })
        let r = ['fd', 'fp', 'q'].map((k) => rd.strictPath(k, null, { abs: true }))
        process.chdir(B)
        assert.deepEqual(r, [path.join(A, 'data'), path.join(A, 'b.txt'), path.join(A, 'keep')])
        assert.equal(rd.strictPath('fd', null, { abs: true }), path.join(B, 'data')) //逐次以當下者
        assert.equal(rd.strictPath('fd', null, {}), './data')
    })

    it('A1 絕對路徑為path.resolve之結果', function() {
        for (let fp of [A, `${A}${path.sep}`, A.replace(/\\/g, '/'), path.join(A, 'a.txt')]) {
            assert.equal(getOptReader('t', { fp }).strictPath('fp', null, { abs: true }), path.resolve(fp))
        }
    })

    it('A1 abs不恰為true者原樣回傳', function() {
        let rd = getOptReader('t', { fd: './data' })
        for (let spec of [undefined, null, {}, { abs: false }, { abs: 1 }, { abs: 'true' }, { abs: null }, [], 'abs', Object.create({ abs: true })]) {
            assert.equal(rd.strictPath('fd', null, spec), './data')
        }
    })

    it('A2 檢測與訊息以原字串, 同未給abs時', function() {
        let vs = ['', 0, 12, true, {}, 'a\0b', 'a/ /b', 'C:\\', 'a/', '..', 'a/nul', 'a<b', './out/a.json', 'a/con.txt']
        for (let spec of [{}, { nonBlank: true }, { file: true }, { file: true, winName: true, platform: 'win32' }]) {
            for (let v of vs) {
                let m0 = msgOf(() => getOptReader('t', { p: v }).strictPath('p', null, spec))
                let m1 = msgOf(() => getOptReader('t', { p: v }).strictPath('p', null, { ...spec, abs: true }))
                assert.equal(m1, m0, `${JSON.stringify(v)} ${JSON.stringify(spec)}`)
                assert.equal(m0, chkPath(v, 'opt.p', spec) || null)
            }
        }
        assert.equal(msgOf(() => getOptReader('t', null, {}).strictPath(3, null, { abs: true })), 'invalid opt.?: must be a non-empty string')
        assert.equal(msgOf(() => getOptReader('t', []).strictPath('p', null, { abs: true })), 'invalid opt: must be a readable object')
        let name = 'folder'.repeat(20) //較長之name不使鍵名被截去
        for (let abs of [true, false]) {
            assert.equal(msgOf(() => getOptReader('t', { fdData: '' }, { name }).strictPath('fdData', null, { abs })), `invalid ${name}.fdData: must be a non-empty string`)
        }
    })

    it('A1 spec.debug為true而abs不是布林值者警告(不含值), 視為未給', function() {
        let got = []
        assert.equal(getOptReader('t', { fd: './data' }).strictPath('fd', null, { debug: true, funLog: (m) => got.push(m), abs: 'yes' }), './data')
        assert.deepEqual(got, ['[wsemi chkPath] invalid opt.abs: must be a boolean, using default false'])
    })

    it('A3 未給者原樣回傳def', function() {
        for (let opt of [undefined, null, {}, { fd: undefined }, { fd: null }]) {
            for (let def of ['./data', '', null, undefined, 7]) {
                assert.equal(getOptReader('t', opt).strictPath('fd', def, { abs: true }), def)
            }
        }
    })

    it('A4 與segment同給為程式誤用, 不論該鍵有無給', function() {
        let m = 'invalid spec.abs: must not be used with spec.segment'
        for (let opt of [{ n: 'a.json' }, {}, null, [], { n: '' }]) {
            assert.equal(msgOf(() => getOptReader('t', opt).strictPath('n', 'x', { abs: true, segment: true })), m)
        }
        assert.equal(getOptReader('t', { n: 'a.json' }).strictPath('n', 'x', { abs: false, segment: true }), 'a.json')
        assert.equal(getOptReader('t', { n: 'a.json' }).strictPath('n', 'x', { abs: true, segment: false }), path.resolve('a.json'))
    })

    it('A4 執行環境無path模組(瀏覽器)為程式誤用; 未給abs者照常', function() {
        let desc = Object.getOwnPropertyDescriptor(process, 'getBuiltinModule')
        let rs = []
        try {
            for (let value of [undefined, () => undefined]) {
                Object.defineProperty(process, 'getBuiltinModule', { value, configurable: true, writable: true })
                rs.push(msgOf(() => getOptReader('t', { fd: 'a' }).strictPath('fd', null, { abs: true })), msgOf(() => getOptReader('t', {}).strictPath('fd', null, { abs: true })), getOptReader('t', { fd: 'a' }).strictPath('fd', null, {}))
            }
        }
        finally {
            if (desc === undefined) {
                delete process.getBuiltinModule
            }
            else {
                Object.defineProperty(process, 'getBuiltinModule', desc)
            }
        }
        let m = 'invalid spec.abs: must be used where the path module of Node.js is available'
        assert.deepEqual(rs, [m, m, 'a', m, m, 'a'])
    })

    it('A5 工作目錄讀取拋錯者拋錯而不交出相對路徑; 訊息不帶路徑, 前綴照加', function() {
        let desc = Object.getOwnPropertyDescriptor(process, 'cwd')
        let rs = []
        try {
            Object.defineProperty(process, 'cwd', {
                value: () => {
                    throw Object.assign(new Error('ENOENT: no such file or directory, uv_cwd'), { code: 'ENOENT' })
                },
                configurable: true,
                writable: true,
            })
            rs.push(msgOf(() => getOptReader('t', { fd: 'a' }).strictPath('fd', null, { abs: true })), msgOf(() => getOptReader('t', { fd: 'a' }, { prefix: 'run', name: 'cfg' }).strictPath('fd', null, { abs: true })), msgOf(() => getOptReader('t', { fd: '' }).strictPath('fd', null, { abs: true })))
        }
        finally {
            Object.defineProperty(process, 'cwd', desc)
        }
        assert.deepEqual(rs, [
            'invalid opt.fd: must be an absolute path when the working folder can not be read',
            'run: invalid cfg.fd: must be an absolute path when the working folder can not be read',
            'invalid opt.fd: must be a non-empty string',
        ])
    })
})
