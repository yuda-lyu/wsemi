import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import fsGetFileHash from '../src/fsGetFileHash.mjs'
import fsGetFileHashCore from '../src/fsGetFileHashCore.mjs'
import fsGetFileBasicHashCore from '../src/fsGetFileBasicHashCore.mjs'
import fsGetFileXxHashCore from '../src/fsGetFileXxHashCore.mjs'
import fsGetFilesWithHashInFolderCore from '../src/fsGetFilesWithHashInFolderCore.mjs'
import fsTreeFolderWithHashCore from '../src/fsTreeFolderWithHashCore.mjs'
import fsGetFolderBasicHashCore from '../src/fsGetFolderBasicHashCore.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'


//注入之fs沒有createReadStream而有openAsBlob者, 檔案雜湊改以Blob計算且不需opt.crypto; 有createReadStream者照原途徑
//  對照組: 同一份實體檔案以Node之fs與crypto走原途徑, 兩途徑之雜湊值須逐字相同
describe(`hash Cores with an injected fs that has openAsBlob instead of createReadStream`, function() {

    let fdt = path.resolve('./test/_tmp/fsGetFileHashBlob')
    let fp = (...n) => path.join(fdt, ...n)
    let types = ['md5', 'sha1', 'sha256', 'sha384', 'sha512']

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fp('d', 'sub'), { recursive: true })
        fs.mkdirSync(fp('d', 'emptyDir'))
        fs.mkdirSync(fp('e'))
        fs.writeFileSync(fp('d', 'zero.bin'), '')
        fs.writeFileSync(fp('d', 'a.txt'), 'abc 測試中文')
        fs.writeFileSync(fp('d', 'sub', 'b.bin'), Buffer.from(Array.from({ length: 100003 }, (v, i) => (i * 7 + (i >> 8)) % 256)))
        fs.writeFileSync(fp('d', 'sub', 'c.txt'), 'c')
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    let files = [['d', 'zero.bin'], ['d', 'a.txt'], ['d', 'sub', 'b.bin']]

    //mkFs, 判斷與列舉取自Node之fs(路徑與順序同對照組), 內容只能經openAsBlob取得
    let mkFs = (openAsBlob) => {
        let calls = []
        let { statSync, lstatSync, readdirSync, realpathSync } = fs
        return {
            calls,
            fs: {
                statSync,
                lstatSync,
                readdirSync,
                realpathSync,
                openAsBlob: (p) => {
                    calls.push(p)
                    return openAsBlob ? openAsBlob(p) : Promise.resolve(new Blob([fs.readFileSync(p)]))
                },
            },
        }
    }

    //msgOf, 取引數或相依無效之reject值(須為字串); 未reject者為測試失敗
    let msgOf = async (pm) => {
        let r
        try {
            r = await pm
        }
        catch (err) {
            assert.strict.strictEqual(typeof err, 'string', 'must reject with a string')
            return err
        }
        assert.fail(`must reject, got ${JSON.stringify(r)}`)
    }

    //shapeOf, 取reject之值之形狀(見fsErrExpect之errShape); 未reject者為測試失敗
    let shapeOf = async (pm) => {
        let r
        try {
            r = await pm
        }
        catch (err) {
            return errShape(err)
        }
        assert.fail(`must reject, got ${JSON.stringify(r)}`)
    }

    //======== 雜湊值與原途徑相同 ========

    for (let type of [undefined, ...types]) {
        for (let f of files) {
            it(`${f.join('/')}, type ${type}: fsGetFileHashCore and fsGetFileBasicHashCore give the hash of the stream path without opt.crypto`, async function() {
                let { fs: fsb, calls } = mkFs()
                let exp = await fsGetFileBasicHashCore(fp(...f), { fs, crypto, type })
                assert.strict.strictEqual(exp, crypto.createHash(type || 'sha512').update(fs.readFileSync(fp(...f))).digest('hex'))
                assert.strict.strictEqual(await fsGetFileBasicHashCore(fp(...f), { fs: fsb, type }), exp)
                assert.strict.strictEqual(await fsGetFileHashCore(fp(...f), { fs: fsb, type }), exp)
                assert.strict.deepStrictEqual(calls, [fp(...f), fp(...f)])
            })
        }
    }

    for (let f of files) {
        for (let chunkSize of [undefined, 1000]) {
            it(`${f.join('/')}, xxhash64, chunkSize ${chunkSize}: the hash of the stream path`, async function() {
                let exp = await fsGetFileXxHashCore(fp(...f), { fs })
                assert.strict.strictEqual(await fsGetFileXxHashCore(fp(...f), { fs: mkFs().fs, chunkSize }), exp)
                assert.strict.strictEqual(await fsGetFileHashCore(fp(...f), { fs: mkFs().fs, type: 'xxhash64', chunkSize }), exp)
            })
        }
    }

    for (let type of [undefined, ...types, 'xxhash64']) {
        it(`fsGetFilesWithHashInFolderCore, type ${type}: the list of the stream path`, async function() {
            let exp = await fsGetFilesWithHashInFolderCore(fp('d'), { fs, path, crypto, type })
            assert.strict.strictEqual(exp.length, 4)
            assert.strict.deepStrictEqual(await fsGetFilesWithHashInFolderCore(fp('d'), { fs: mkFs().fs, path, type }), exp)
        })
    }

    for (let type of [undefined, ...types]) {
        it(`fsTreeFolderWithHashCore and fsGetFolderBasicHashCore, type ${type}: the result of the stream path`, async function() {
            for (let o of [{}, { forFolder: true }, { forFile: false, forFolder: true }, { levelLimit: 1 }]) {
                let exp = await fsTreeFolderWithHashCore(fp('d'), { fs, path, crypto, type, ...o })
                assert.strict.ok(exp.length > 0)
                assert.strict.deepStrictEqual(await fsTreeFolderWithHashCore(fp('d'), { fs: mkFs().fs, path, type, ...o }), exp)
            }
            let exp = await fsGetFolderBasicHashCore(fp('d'), { fs, path, crypto, type })
            assert.strict.strictEqual(exp.split('|').length, 4)
            assert.strict.strictEqual(await fsGetFolderBasicHashCore(fp('d'), { fs: mkFs().fs, path, type }), exp)
        })
    }

    //forFolder之資料夾雜湊亦依opt.type: 上案之對照組為同一函數, type漏傳時兩邊同錯, 故另以crypto計算預期值
    for (let type of [undefined, ...types]) {
        it(`fsTreeFolderWithHashCore with forFolder, type ${type}: the folder hash is made of the hashes of its files in that type`, async function() {
            let hash = (...n) => crypto.createHash(type || 'md5').update(fs.readFileSync(fp(...n))).digest('hex')
            let exp = [`${hash('d', 'sub', 'b.bin')}|${hash('d', 'sub', 'c.txt')}`]
            for (let o of [{ fs: mkFs().fs }, { fs, crypto }]) {
                let rs = await fsTreeFolderWithHashCore(fp('d'), { ...o, path, type, forFolder: true })
                assert.strict.deepStrictEqual(rs.filter((v) => v.isFolder && path.basename(v.path) === 'sub').map((v) => v.hash), exp)
            }
        })
    }

    //雜湊值不因分塊大小而異, 故以實際切片之長度驗chunkSize有傳到
    it(`xxhash64: opt.chunkSize is the length of the slices read from the Blob`, async function() {
        let f = fp('d', 'sub', 'b.bin')
        for (let run of [
            (fsb) => fsGetFileXxHashCore(f, { fs: fsb, chunkSize: 1000 }),
            (fsb) => fsGetFileHashCore(f, { fs: fsb, type: 'xxhash64', chunkSize: 1000 }),
        ]) {
            let lens = []
            let b = new Blob([fs.readFileSync(f)])
            let slice = b.slice.bind(b)
            b.slice = (...args) => {
                let c = slice(...args)
                lens.push(c.size)
                return c
            }
            await run(mkFs(async () => b).fs)
            assert.strict.deepStrictEqual(lens, [...new Array(100).fill(1000), 3])
        }
    })

    it(`openAsBlob is called as a method of the injected fs`, async function() {
        for (let [k, run] of Object.entries({ ...runs, ...runsFd })) {
            let ths = []
            let { fs: fsb } = mkFs()
            let fsx = {
                ...fsb,
                openAsBlob(p) {
                    ths.push(this)
                    return fsb.openAsBlob(p)
                },
            }
            await run(fsx, runs[k] ? fp('d', 'a.txt') : fp('d'))
            assert.strict.ok(ths.length > 0 && ths.every((v) => v === fsx), k)
        }
    })

    //======== 有createReadStream者行為不變 ========

    it(`an fs with createReadStream still uses the stream and opt.crypto, openAsBlob is not called`, async function() {
        let { fs: fsb, calls } = mkFs()
        let n = 0
        let fsx = {
            ...fsb,
            createReadStream: (...args) => {
                n++
                return fs.createReadStream(...args)
            },
        }
        let f = fp('d', 'a.txt')
        assert.strict.strictEqual(await fsGetFileHashCore(f, { fs: fsx, crypto, type: 'md5' }), await fsGetFileBasicHashCore(f, { fs, crypto, type: 'md5' }))
        assert.strict.strictEqual(await fsGetFileHashCore(f, { fs: fsx, type: 'xxhash64' }), await fsGetFileXxHashCore(f, { fs }))
        assert.strict.strictEqual(n, 2)
        let msg = 'invalid opt.crypto: must be an object providing createHash'
        assert.strict.strictEqual(await msgOf(fsGetFileHashCore(f, { fs: fsx })), msg)
        assert.strict.strictEqual(await msgOf(fsGetFileBasicHashCore(f, { fs: fsx })), msg)
        assert.strict.strictEqual(await msgOf(fsGetFilesWithHashInFolderCore(fp('d'), { fs: fsx, path })), msg)
        assert.strict.strictEqual(await msgOf(fsTreeFolderWithHashCore(fp('d'), { fs: fsx, path })), msg)
        assert.strict.strictEqual(await msgOf(fsGetFolderBasicHashCore(fp('d'), { fs: fsx, path })), msg)
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`an fs with neither createReadStream nor openAsBlob: opt.crypto is still required first, as before`, async function() {
        let { statSync, lstatSync } = fs
        assert.strict.strictEqual(await msgOf(fsGetFileHashCore(fp('d', 'a.txt'), { fs: { statSync, lstatSync } })), 'invalid opt.crypto: must be an object providing createHash')
    })

    //以Blob計算者亦先檢查其餘相依(R-FS-DEPS-01): 指名所需之方法, 不取得Blob
    it(`an fs that has nothing but openAsBlob, or no opt.path: every function names the methods it needs, openAsBlob is not called`, async function() {
        let { fs: fsb, calls } = mkFs()
        let only = { openAsBlob: fsb.openAsBlob }
        let msgFile = 'invalid opt.fs: must be an object providing statSync, lstatSync'
        assert.strict.strictEqual(await msgOf(fsGetFileHashCore(fp('d', 'a.txt'), { fs: only, type: 'md5' })), msgFile)
        assert.strict.strictEqual(await msgOf(fsGetFileHashCore(fp('d', 'a.txt'), { fs: only, type: 'xxhash64' })), msgFile)
        assert.strict.strictEqual(await msgOf(fsGetFileBasicHashCore(fp('d', 'a.txt'), { fs: only })), msgFile)
        assert.strict.strictEqual(await msgOf(fsGetFileXxHashCore(fp('d', 'a.txt'), { fs: only })), msgFile)
        for (let f of [fsGetFilesWithHashInFolderCore, fsTreeFolderWithHashCore, fsGetFolderBasicHashCore]) {
            assert.strict.strictEqual(await msgOf(f(fp('d'), { fs: only, path })), 'invalid opt.fs: must be an object providing statSync, lstatSync, readdirSync', f.name)
            for (let p of [undefined, {}]) {
                assert.strict.strictEqual(await msgOf(f(fp('d'), { fs: fsb, path: p })), 'invalid opt.path: must be an object providing resolve, basename', f.name)
            }
        }
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`fsGetFilesWithHashInFolderCore with createReadStream: opt.crypto is not needed for xxhash64 and is required for md5`, async function() {
        let r = await fsGetFilesWithHashInFolderCore(fp('d'), { fs, path, type: 'xxhash64' })
        assert.strict.deepStrictEqual(r, await fsGetFilesWithHashInFolderCore(fp('d'), { fs, path, crypto, type: 'xxhash64' }))
        assert.strict.strictEqual(r.length, 4)
        assert.strict.strictEqual(await msgOf(fsGetFilesWithHashInFolderCore(fp('d'), { fs, path, type: 'md5' })), 'invalid opt.crypto: must be an object providing createHash')
    })

    //同步模式須以openSync等讀取(S6: 做不到即報錯, 不默默改用非同步)
    it(`fsGetFileHashCore with useSync true never uses openAsBlob: throws for the missing sync methods`, function() {
        let { fs: fsb, calls } = mkFs()
        assert.throws(() => fsGetFileHashCore(fp('d', 'a.txt'), { fs: fsb, type: 'md5', useSync: true }), { message: 'invalid opt.fs: must be an object providing statSync, lstatSync, openSync, readSync, closeSync' })
        assert.strict.deepStrictEqual(calls, [])
    })

    //同步模式之fs齊備而另有openAsBlob者亦照原途徑: 仍需opt.crypto, type仍以crypto.getHashes()為準
    it(`fsGetFileHashCore with useSync true and an fs that also has openAsBlob: still needs opt.crypto and hashes through it`, function() {
        let { fs: fsb, calls } = mkFs()
        let { openSync, readSync, closeSync } = fs
        let o = { fs: { ...fsb, openSync, readSync, closeSync }, useSync: true }
        let f = fp('d', 'a.txt')
        for (let type of [undefined, 'md5']) {
            assert.throws(() => fsGetFileHashCore(f, { ...o, type }), { message: 'invalid opt.crypto: must be an object providing createHash' })
        }
        for (let type of ['md5', 'sha224']) {
            assert.strict.strictEqual(fsGetFileHashCore(f, { ...o, crypto, type }), crypto.createHash(type).update(fs.readFileSync(f)).digest('hex'))
        }
        assert.strict.deepStrictEqual(calls, [])
    })

    //======== opt.type(安全相關opt, fail-closed: 給了而無效即拒絕, 先於列舉與讀檔, 不帶輸入值) ========

    let msgBasic = `invalid opt.type: must be one of 'md5', 'sha1', 'sha256', 'sha384', 'sha512'`
    let msgXx = `${msgBasic}, 'xxhash64'`
    //別名與sha224: 原途徑(crypto.getHashes())不收別名, 收sha224; 以Blob計算者只收兩途徑皆有之名稱
    for (let type of ['MD5', 'SHA-256', 'sha224', '', 5, 'constructor', new String('md5')]) { // eslint-disable-line no-new-wrappers
        it(`type ${typeof type} ${JSON.stringify(type)}: rejected before listing or reading, also for a folder without files`, async function() {
            let { fs: fsb, calls } = mkFs()
            assert.strict.strictEqual(await msgOf(fsGetFileHashCore(fp('d', 'a.txt'), { fs: fsb, type })), msgXx)
            assert.strict.strictEqual(await msgOf(fsGetFileBasicHashCore(fp('d', 'a.txt'), { fs: fsb, type })), msgBasic)
            assert.strict.strictEqual(await msgOf(fsGetFilesWithHashInFolderCore(fp('e'), { fs: fsb, path, type })), msgXx)
            assert.strict.strictEqual(await msgOf(fsTreeFolderWithHashCore(fp('e'), { fs: fsb, path, type })), msgBasic)
            assert.strict.strictEqual(await msgOf(fsGetFolderBasicHashCore(fp('e'), { fs: fsb, path, type })), msgBasic)
            assert.strict.deepStrictEqual(calls, [])
        })
    }

    //對外函數於opt.fs給只有openAsBlob之fs時亦以Blob計算, opt.type之允許集合隨之為固定集合
    it(`the public fsGetFileHash with such an fs: hashes through the Blob, sha224 is rejected with the fixed set`, async function() {
        let { fs: fsb, calls } = mkFs()
        let f = fp('d', 'a.txt')
        assert.strict.strictEqual(await fsGetFileHash(f, { fs: fsb, type: 'md5' }), crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex'))
        assert.strict.deepStrictEqual(calls, [f])
        assert.strict.strictEqual(await msgOf(fsGetFileHash(f, { fs: fsb, type: 'sha224' })), msgXx)
        assert.strict.strictEqual(await fsGetFileHash(f, { type: 'sha224' }), crypto.createHash('sha224').update(fs.readFileSync(f)).digest('hex'))
        assert.strict.deepStrictEqual(calls, [f])
    })

    it(`xxhash64 is rejected where it was not accepted before`, async function() {
        let { fs: fsb } = mkFs()
        assert.strict.strictEqual(await msgOf(fsGetFileBasicHashCore(fp('d', 'a.txt'), { fs: fsb, type: 'xxhash64' })), msgBasic)
        assert.strict.strictEqual(await msgOf(fsTreeFolderWithHashCore(fp('d'), { fs: fsb, path, type: 'xxhash64' })), msgBasic)
        assert.strict.strictEqual(await msgOf(fsGetFolderBasicHashCore(fp('d'), { fs: fsb, path, type: 'xxhash64' })), msgBasic)
    })

    //======== 失敗: 拒絕值同串流途徑(不帶路徑; 單檔者依R-FS-STATEERR-01) ========

    //runs, 會讀到檔案內容之各呼叫(6支)
    let runs = {
        'fsGetFileHashCore': (fsb, f) => fsGetFileHashCore(f, { fs: fsb }),
        'fsGetFileHashCore(xxhash64)': (fsb, f) => fsGetFileHashCore(f, { fs: fsb, type: 'xxhash64' }),
        'fsGetFileBasicHashCore': (fsb, f) => fsGetFileBasicHashCore(f, { fs: fsb }),
        'fsGetFileXxHashCore': (fsb, f) => fsGetFileXxHashCore(f, { fs: fsb }),
    }
    let runsFd = {
        fsGetFilesWithHashInFolderCore: (fsb, fd) => fsGetFilesWithHashInFolderCore(fd, { fs: fsb, path }),
        fsTreeFolderWithHashCore: (fsb, fd) => fsTreeFolderWithHashCore(fd, { fs: fsb, path }),
        fsGetFolderBasicHashCore: (fsb, fd) => fsGetFolderBasicHashCore(fd, { fs: fsb, path }),
    }

    it(`a missing file or a folder is still not an existing file, openAsBlob is not called`, async function() {
        let { fs: fsb, calls } = mkFs()
        for (let [k, f] of Object.entries(runs)) {
            assert.strict.deepStrictEqual(await shapeOf(f(fsb, fp('nope'))), stateShape('invalid fp: must be an existing file', 'ENOENT'), k)
            assert.strict.deepStrictEqual(await shapeOf(f(fsb, fp('d'))), stateShape('invalid fp: must be an existing file', 'EISDIR'), k)
        }
        for (let [k, f] of Object.entries(runsFd)) {
            assert.strict.deepStrictEqual(await shapeOf(f(fsb, fp('nope'))), stateShape('invalid fd: must be an existing folder', 'ENOENT'), k)
        }
        assert.strict.deepStrictEqual(calls, [])
    })

    let nativeErr = (p) => Object.assign(new Error(`EACCES: permission denied, open '${p}'`), { code: 'EACCES', path: p })
    //badBlob, 可取得而讀不出內容之Blob(如選入後檔案已被改寫)
    let badBlob = () => {
        let b = new Blob(['abc'])
        b.slice = () => ({ arrayBuffer: () => Promise.reject(new Error('The file could not be read')) })
        return b
    }
    //goneBlob, 選入後檔案已被刪除或清空者: 大小為0而讀取即reject, 分塊計算對大小0者不讀取, 不得回傳空內容之雜湊而當成功
    let goneBlob = () => {
        let b = new Blob([])
        b.arrayBuffer = () => Promise.reject(new Error('The file could not be found'))
        return b
    }
    //各列: [說明, openAsBlob, 單檔函數與列舉類函數之拒絕值之形狀]
    let fails = [
        ['openAsBlob rejects with a native error', async (p) => Promise.reject(nativeErr(p)), sysShape('EACCES')],
        ['openAsBlob throws synchronously', (p) => {
            throw nativeErr(p)
        }, sysShape('EACCES')],
        ['openAsBlob rejects with null', () => Promise.reject(null), ['string', 'null']], // eslint-disable-line prefer-promise-reject-errors
        ['openAsBlob gives something that is not a Blob', async () => new Uint8Array([1]), ['string', 'invalid opt.fs: must be an object providing openAsBlob returning a Blob']],
        ['the content can not be read', async () => badBlob(), ['Error', 'The file could not be read', null]],
        ['the Blob has size 0 and can not be read (the file is gone)', async () => goneBlob(), ['Error', 'The file could not be found', null]],
    ]
    for (let [lab, open, shape] of fails) {
        it(`${lab}: every function of a file or of a folder rejects with the same value`, async function() {
            for (let [k, f] of Object.entries(runs)) {
                assert.strict.deepStrictEqual(await shapeOf(f(mkFs(open).fs, fp('d', 'a.txt'))), shape, k)
            }
            for (let [k, f] of Object.entries(runsFd)) {
                assert.strict.deepStrictEqual(await shapeOf(f(mkFs(open).fs, fp('d'))), shape, k)
            }
        })
    }

})
