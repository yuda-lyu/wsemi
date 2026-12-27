import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsReadTextCore from '../src/fsReadTextCore.mjs'
import fsReadJsonCore from '../src/fsReadJsonCore.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsGetFileHash from '../src/fsGetFileHash.mjs'


//預設為同步(useSync預設true)之各函數讀取opt.useSync之逐輸入表(R-SYNC-ASYNC-01)
//  依規格〈同步與非同步模式之統一〉S2: 只讀一般物件之自有屬性, 須恰為原始布林才採用, 其餘(含讀取拋錯)取該函數之預設; S3: 預設值取原行為; 〈輸入參數之檢測機制〉V4: 繼承鍵與原型污染不影響
describe(`opt.useSync of the functions whose default is the sync mode`, function() {

    let fdt = path.resolve('./test/_tmp/fsUseSyncInputs')
    let fp = (...n) => path.join(fdt, ...n)

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fp('s'), { recursive: true })
        fs.writeFileSync(fp('s', 'a.json'), '{"a":1}')
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    class Opt {}
    let defGet = (get, more = {}) => (o) => Object.defineProperty(o, 'useSync', { get, enumerable: true, configurable: true, ...more })
    let boom = () => {
        throw new Error('boom')
    }

    //inputs, [說明, 由相依物件deps組成opt之函數, 模式, 是否為一般物件]; 非一般物件之opt各鍵一律未給, 故Core回報缺相依(R-FS-DEPS-01規則7), 對外函數則取內建之fs與path
    let inputs = [
        ['not given', (o) => o, 'sync'],
        ['true', (o) => ({ ...o, useSync: true }), 'sync'],
        ['false', (o) => ({ ...o, useSync: false }), 'async'],
        ['undefined', (o) => ({ ...o, useSync: undefined }), 'sync'],
        [`'false'`, (o) => ({ ...o, useSync: 'false' }), 'sync'],
        ['0', (o) => ({ ...o, useSync: 0 }), 'sync'],
        ['null', (o) => ({ ...o, useSync: null }), 'sync'],
        ['new Boolean(false)', (o) => ({ ...o, useSync: new Boolean(false) }), 'sync'], // eslint-disable-line no-new-wrappers
        ['a getter that gives false', defGet(() => false), 'async'],
        ['a getter that throws', defGet(boom), 'sync'],
        ['false, not enumerable', (o) => Object.defineProperty(o, 'useSync', { value: false, enumerable: false }), 'async'],
        ['false on an object without a prototype', (o) => Object.assign(Object.create(null), o, { useSync: false }), 'async'],
        ['false on an instance of a class', (o) => Object.assign(new Opt(), o, { useSync: false }), 'sync', false],
        ['false as a key of an array', (o) => Object.assign([], o, { useSync: false }), 'sync', false],
        ['false that is inherited', (o) => Object.assign(Object.create({ useSync: false }), o), 'sync', false],
    ]

    //funs, 各函數成功與失敗之呼叫; deps為Core須注入者(對外函數不需)
    let nCase = 0
    let tar = () => {
        nCase++
        return fp(`t${nCase}`)
    }
    let funs = {
        fsReadTextCore: {
            deps: { fs },
            ok: (opt) => fsReadTextCore(fp('s', 'a.json'), opt),
            good: (r) => assert.strict.deepStrictEqual(r, { success: '{"a":1}' }),
            bad: (opt) => fsReadTextCore('', opt),
            msgBad: 'invalid fp: must be a non-empty string',
        },
        fsReadJsonCore: {
            deps: { fs },
            ok: (opt) => fsReadJsonCore(fp('s', 'a.json'), opt),
            good: (r) => assert.strict.deepStrictEqual(r, { success: { a: 1 } }),
            bad: (opt) => fsReadJsonCore('', opt),
            msgBad: 'invalid fp: must be a non-empty string',
            moreBad: { state: 'unreadable' }, //失敗結果另有state(R-FS-JSON-STATE-01)
        },
        ...Object.fromEntries([['fsCopyFileCore', fsCopyFileCore, { fs, path }], ['fsCopyFile', fsCopyFile, {}]].map(([k, f, deps]) => [k, {
            deps,
            ok: (opt, t) => f(fp('s', 'a.json'), t, opt),
            good: (r, t) => {
                assert.strict.deepStrictEqual(r, { success: `done: ${t}` })
                assert.strict.strictEqual(fs.readFileSync(t, 'utf8'), '{"a":1}')
            },
            bad: (opt) => f('', fp('x'), opt),
            msgBad: 'invalid fpSrc: must be a non-empty string',
        }])),
        ...Object.fromEntries([['fsCopyFolderCore', fsCopyFolderCore, { fs, path }], ['fsCopyFolder', fsCopyFolder, {}]].map(([k, f, deps]) => [k, {
            deps,
            ok: (opt, t) => f(fp('s'), t, opt),
            good: (r, t) => {
                assert.strict.deepStrictEqual(Object.keys(r), ['success'])
                assert.strict.strictEqual(fs.readFileSync(path.join(t, 'a.json'), 'utf8'), '{"a":1}')
            },
            bad: (opt) => f('', fp('x'), opt),
            msgBad: 'invalid fpSrc: must be a non-empty string',
        }])),
    }

    //settle, 核對模式後取結果: 同步須直接回結果物件而不是Promise, 非同步須回Promise(不同步拋錯, 不reject)
    let settle = async (r, mode) => {
        assert.strict.strictEqual(r instanceof Promise ? 'async' : 'sync', mode)
        return await r
    }

    for (let [name, f] of Object.entries(funs)) {
        let isCore = name.endsWith('Core')

        describe(name, function() {

            for (let [lab, mk, mode, plain = true] of inputs) {
                it(`useSync ${lab}: ${mode} mode, for a success and for an invalid path`, async function() {
                    let t = tar()
                    let r = await settle(f.ok(mk({ ...f.deps }), t), mode)
                    if (isCore && !plain) {
                        assert.strict.match(r.error, /^invalid opt\.fs: must be an object providing /)
                    }
                    else {
                        f.good(r, t)
                    }
                    assert.strict.deepStrictEqual(await settle(f.bad(mk({ ...f.deps })), mode), { error: f.msgBad, ...f.moreBad })
                })
            }

            it(`useSync false from a polluted Object.prototype is not used`, async function() {
                let t = tar()
                let r
                Object.prototype.useSync = false // eslint-disable-line no-extend-native
                try {
                    r = f.ok({ ...f.deps }, t)
                }
                finally {
                    delete Object.prototype.useSync
                }
                f.good(await settle(r, 'sync'), t)
            })

            //模式只讀一次: 兩次讀取給不同值者, 執行之模式與回傳之形式不得不一致
            it(`useSync is read once`, async function() {
                let n = 0
                let t = tar()
                let opt = defGet(() => {
                    n++
                    return n % 2 === 0
                })({ ...f.deps })
                f.good(await settle(f.ok(opt, t), 'async'), t)
                assert.strict.strictEqual(n, 1)
            })

        })

    }

    //對外函數: useSync不可讀只使它視為未給, 其餘各鍵照常生效; 其他鍵不可讀者仍回{ error }, 形式依useSync
    for (let [name, f, src] of [['fsCopyFile', fsCopyFile, ['s', 'a.json']], ['fsCopyFolder', fsCopyFolder, ['s']]]) {

        it(`${name}: with a useSync getter that throws, the other keys of opt still work`, function() {
            let logs = []
            let fsx = {
                ...fs,
                copyFileSync: () => {
                    throw Object.assign(new Error('EACCES: denied'), { code: 'EACCES' })
                },
            }
            let opt = defGet(boom)({ fs: fsx, funLog: (label, safe) => logs.push([label, safe]) })
            let r = f(fp(...src), fp('no'), opt)
            assert.strict.strictEqual(r.error.message, 'operation failed (code EACCES)')
            assert.strict.strictEqual(logs.length, 1)
            assert.strict.deepStrictEqual(logs[0][1], { errType: 'Error', errCode: 'EACCES' })
        })

        it(`${name}: another getter that throws still gives { error }, in the mode of useSync`, async function() {
            for (let [useSync, mode] of [[true, 'sync'], [false, 'async']]) {
                let e = new Error('boom')
                let opt = Object.defineProperty({ useSync }, 'fs', {
                    enumerable: true,
                    get() {
                        throw e
                    },
                })
                let r = await settle(f(fp(...src), fp('no'), opt), mode)
                assert.strict.ok(r.error === e)
            }
        })

    }

    //剔除useSync後之其他鍵: 存取器之this與Proxy之陷阱同直接讀取原opt, 注入之fs不得靜默換成內建者
    it(`with useSync given, a getter that uses this and a Proxy still give their injected fs`, async function() {
        fs.rmSync(fp('no'), { recursive: true, force: true }) //前面各案可能留下名為no之資料夾: 目標為資料夾者於複製之前即回報(R-FS-STATEERR-01), 注入之fs不會用到
        for (let [name, f, src] of [['fsCopyFile', fsCopyFile, ['s', 'a.json']], ['fsCopyFolder', fsCopyFolder, ['s']], ['fsGetFileHash', fsGetFileHash, ['s', 'a.json']]]) {
            for (let useSync of [true, false]) {
                let nUsed = 0
                let used = () => {
                    nUsed++
                    throw Object.assign(new Error('EACCES: denied'), { code: 'EACCES' })
                }
                let fsx = { ...fs, copyFileSync: used, copyFile: used, promises: { ...fs.promises, copyFile: used }, openSync: used, createReadStream: used }
                let own = Object.defineProperty({
                    useSync,
                    get fs() {
                        return this.inner
                    },
                }, 'inner', { value: fsx })
                let proxy = new Proxy({ useSync, fs: null }, { get: (t, k) => (k === 'fs' ? fsx : t[k]) })
                for (let [lab, opt] of [['getter', own], ['Proxy', proxy]]) {
                    nUsed = 0
                    try {
                        await f(fp(...src), ...(f === fsGetFileHash ? [] : [fp('no')]), opt)
                    }
                    catch (err) {} //雜湊之同步模式拋錯, 非同步模式reject
                    assert.strict.ok(nUsed > 0, `${name} ${lab} ${useSync}`)
                    fs.rmSync(fp('no'), { recursive: true, force: true })
                }
            }
        }
    })

})
