import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import getFileHash from '../src/getFileHash.mjs'
import getFileBasicHash from '../src/getFileBasicHash.mjs'
import getFileXxHash from '../src/getFileXxHash.mjs'
import fsGetFileHashCore from '../src/fsGetFileHashCore.mjs'
import fsGetFileBasicHashCore from '../src/fsGetFileBasicHashCore.mjs'
import fsGetFileXxHashCore from '../src/fsGetFileXxHashCore.mjs'
import fsGetFilesWithHashInFolderCore from '../src/fsGetFilesWithHashInFolderCore.mjs'
import fsTreeFolderWithHashCore from '../src/fsTreeFolderWithHashCore.mjs'
import fsGetFolderBasicHashCore from '../src/fsGetFolderBasicHashCore.mjs'
import { errShape, stateShape } from './tools/fsErrExpect.mjs'


//Blob與File之雜湊須取自完整內容: 讀不到或讀不全者reject, 不得以空內容或前段之雜湊當成功(逐塊讀取之單一擁有者為src/_blobChunks.mjs)
//  情境: 瀏覽器內使用者選入檔案後, 該檔被刪除、清空或改寫(其大小可變為0, 讀取則拒絕)
describe(`hash of a Blob or File whose content can not be read completely`, function() {

    let fdt = path.resolve('./test/_tmp/getFileHashUnread')
    let fp = (...n) => path.join(fdt, ...n)

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fp('d'), { recursive: true })
        fs.writeFileSync(fp('d', 'a.txt'), 'abc')
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    let expPart = stateShape('can not read the whole content: the file may have been changed or removed', 'E_SIZE_MISMATCH') //本庫判定內容不完整者: 固定訊息, 且帶code供使用端判斷原因(R-FS-STATEERR-01)

    //空內容之固定雜湊值(md5、sha512由crypto算得, xxhash64為公開之測試向量XXH64(空內容, seed 0))
    let empty = (type) => (type === 'xxhash64' ? 'ef46db3751d8e999' : crypto.createHash(type).update('').digest('hex'))

    //funs3, 直接收Blob之3支(getFileHash兩種途徑)
    let funs3 = {
        'getFileHash(md5)': [(b, o) => getFileHash(b, { type: 'md5', ...o }), 'md5'],
        'getFileHash(xxhash64)': [(b, o) => getFileHash(b, { type: 'xxhash64', ...o }), 'xxhash64'],
        'getFileBasicHash': [(b, o) => getFileBasicHash(b, o), 'sha512'],
        'getFileXxHash': [(b, o) => getFileXxHash(b, o), 'xxhash64'],
    }

    //funs6, 以注入之openAsBlob取得Blob之6支Core
    let mkFs = (b) => {
        let { statSync, lstatSync, readdirSync, realpathSync } = fs
        return { statSync, lstatSync, readdirSync, realpathSync, openAsBlob: async () => b }
    }
    let funs1 = {
        'fsGetFileHashCore(md5)': [(b) => fsGetFileHashCore(fp('d', 'a.txt'), { fs: mkFs(b), type: 'md5' }), 'md5'],
        'fsGetFileHashCore(xxhash64)': [(b) => fsGetFileHashCore(fp('d', 'a.txt'), { fs: mkFs(b), type: 'xxhash64' }), 'xxhash64'],
        'fsGetFileBasicHashCore': [(b) => fsGetFileBasicHashCore(fp('d', 'a.txt'), { fs: mkFs(b) }), 'sha512'],
        'fsGetFileXxHashCore': [(b) => fsGetFileXxHashCore(fp('d', 'a.txt'), { fs: mkFs(b) }), 'xxhash64'],
    }
    let funs6 = {
        ...funs1,
        'fsGetFilesWithHashInFolderCore': [async (b) => (await fsGetFilesWithHashInFolderCore(fp('d'), { fs: mkFs(b), path }))[0].hash, 'md5'],
        'fsTreeFolderWithHashCore': [async (b) => (await fsTreeFolderWithHashCore(fp('d'), { fs: mkFs(b), path }))[0].hash, 'md5'],
        'fsGetFolderBasicHashCore': [(b) => fsGetFolderBasicHashCore(fp('d'), { fs: mkFs(b), path }), 'md5'],
    }

    //reasonOf, 取reject之值; 未reject者為測試失敗
    let reasonOf = async (pm) => {
        let r
        try {
            r = await pm
        }
        catch (err) {
            return err
        }
        assert.fail(`must reject, got ${JSON.stringify(r)}`)
    }

    //zero, 大小為0之Blob, 讀取由read決定並計次
    let zero = (read) => {
        let st = { n: 0 }
        let b = new Blob([])
        b.arrayBuffer = () => {
            st.n++
            return read()
        }
        return { b, st }
    }

    for (let [name, [f]] of Object.entries(funs3)) {

        it(`${name}: a Blob of size 0 that can not be read: rejects with the original error object`, async function() {
            let e = new DOMException('The requested file could not be read', 'NotReadableError')
            let { b, st } = zero(() => Promise.reject(e))
            assert.strict.ok((await reasonOf(f(b))) === e)
            assert.strict.strictEqual(st.n, 1)
        })

        it(`${name}: a Blob of size 0 whose content is not empty when read: rejects with the fixed message`, async function() {
            let r = await reasonOf(f(zero(async () => new ArrayBuffer(3)).b))
            assert.strict.deepStrictEqual(errShape(r), expPart)
        })

        //真實情境: 以真實檔案取得之Blob, 檔案隨後被刪除
        for (let [lab, c] of [['an empty file', ''], ['a file with content', 'abc']]) {
            it(`${name}: the Blob of fs.openAsBlob for ${lab} that is deleted afterwards: rejects`, async function() {
                fs.writeFileSync(fp('gone.txt'), c)
                let b = await fs.openAsBlob(fp('gone.txt'))
                fs.unlinkSync(fp('gone.txt'))
                assert.strict.strictEqual(b.size, c.length)
                let r = await reasonOf(f(b))
                assert.strict.strictEqual(r.name, 'NotReadableError')
            })
        }

        //大小於第1塊讀完後變為0(瀏覽器於檔案被刪除後之行為), 其後之讀取拒絕: 不得回傳前1000位元組之雜湊
        it(`${name}: the size becomes 0 after the first chunk and the later reads reject: rejects, not the hash of the first chunk`, async function() {
            let e = new DOMException('The requested file could not be read', 'NotReadableError')
            let b = new Blob([new Uint8Array(3000).fill(7)])
            let slice = b.slice.bind(b)
            let gone = false
            Object.defineProperty(b, 'size', { get: () => (gone ? 0 : 3000) })
            b.slice = (...args) => {
                if (gone) {
                    return { arrayBuffer: () => Promise.reject(e) }
                }
                gone = true
                return slice(...args)
            }
            b.arrayBuffer = () => Promise.reject(e)
            assert.strict.ok((await reasonOf(f(b, { chunkSize: 1000 }))) === e)
        })

        //任一塊(首、中、末)之位元組數不足或過多皆拒絕
        for (let [i, d] of [[0, -1], [1, -1], [3, -1], [3, 1], [1, 1]]) {
            it(`${name}: chunk ${i + 1} of 4 gives ${d > 0 ? 'one byte more' : 'one byte less'}: rejects with the fixed message`, async function() {
                let b = new Blob([new Uint8Array(3500).fill(7)])
                let slice = b.slice.bind(b)
                let k = -1
                b.slice = (...args) => {
                    k++
                    let c = slice(...args)
                    return k === i ? { arrayBuffer: async () => new ArrayBuffer(c.size + d) } : c
                }
                let r = await reasonOf(f(b, { chunkSize: 1000 }))
                assert.strict.deepStrictEqual(errShape(r), expPart)
            })
        }

        //大小恰為塊長之整數倍: 恰讀3塊, 不另讀一個空塊
        it(`${name}: a content of exactly 3 chunks is read in 3 slices, with the hash of the whole content`, async function() {
            let b = new Blob([new Uint8Array(3000).fill(7)])
            let want = await f(new Blob([new Uint8Array(3000).fill(7)]))
            let slice = b.slice.bind(b)
            let ns = []
            b.slice = (...args) => {
                ns.push(args)
                return slice(...args)
            }
            assert.strict.strictEqual(await f(b, { chunkSize: 1000 }), want)
            assert.strict.deepStrictEqual(ns, [[0, 1000], [1000, 2000], [2000, 3000]])
        })

    }

    for (let [name, [f, type]] of Object.entries({ ...funs3, ...funs6 })) {
        it(`${name}: an empty Blob and an empty File give the hash of no content`, async function() {
            assert.strict.strictEqual(await f(new Blob([])), empty(type))
            assert.strict.strictEqual(await f(new File([], 'a.txt')), empty(type))
        })
    }

    for (let [name, [f]] of Object.entries(funs1)) {
        it(`${name}: a Blob of size 0 that can not be read: rejects with the same Error (it has no code) after reading exactly once`, async function() {
            let e = new Error('The file could not be found')
            let { b, st } = zero(() => Promise.reject(e))
            assert.strict.ok((await reasonOf(f(b))) === e)
            assert.strict.strictEqual(st.n, 1)
        })
    }

    for (let [name, [f]] of Object.entries(funs6)) {
        it(`${name}: a slice with fewer bytes than asked for: rejects with an Error with code E_SIZE_MISMATCH, not with a string`, async function() {
            let b = new Blob(['abc'])
            b.slice = () => new Blob(['ab'])
            assert.strict.deepStrictEqual(errShape(await reasonOf(f(b))), expPart)
        })
    }

})
