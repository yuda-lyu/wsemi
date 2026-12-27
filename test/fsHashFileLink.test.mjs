import assert from 'assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import fsGetFileHashCore from '../src/fsGetFileHashCore.mjs'
import fsGetFileBasicHashCore from '../src/fsGetFileBasicHashCore.mjs'
import fsGetFileXxHashCore from '../src/fsGetFileXxHashCore.mjs'
import fsGetFilesWithHashInFolderCore from '../src/fsGetFilesWithHashInFolderCore.mjs'
import fsGetFolderBasicHashCore from '../src/fsGetFolderBasicHashCore.mjs'
import fsTreeFolderWithHashCore from '../src/fsTreeFolderWithHashCore.mjs'
import { mkRoot, rmRoot } from './tools/fsSafeKit.mjs'
import { errShape } from './tools/fsErrExpect.mjs'


//規格: R-FS-LIST-01規則13
//  ①列舉並計算雜湊之函數把指向檔案之連結列為檔案, 其雜湊以所指檔案之內容計算, 其餘檔案不受影響
//  ②懸空之連結無從計算, 使整次失敗(code 'EINVAL', 同前版)
//  ③單一檔案之雜湊函數照舊不收連結
//Windows一般帳號無法建立檔案連結: 以注入之fs使路徑l.txt之lstatSync為連結(statSync與讀取照真檔案, 同作業系統跟進連結之結果); 可建立者另以真連結驗同一組案例
let NAME = 'hashFileLink'


describe(`functions that list files and calculate hashes, with a link to a file (R-FS-LIST-01)`, function() {

    let root = ''
    before(function() {
        root = mkRoot(NAME)
    })
    after(function() {
        rmRoot(NAME)
    })

    let h = (type, s) => crypto.createHash(type).update(s).digest('hex')

    //fake, 使fpLink之項目本身為連結; isBroken為true者其標的不存在
    let fake = (fpLink, isBroken) => {
        let is = (p) => path.resolve(String(p)) === path.resolve(fpLink)
        let gone = () => Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' })
        let o = { ...fs }
        o.lstatSync = (p, ...a) => {
            let s = fs.lstatSync(p, ...a)
            return is(p) ? Object.assign(Object.create(s), { isSymbolicLink: () => true, isFile: () => false, isDirectory: () => false }) : s
        }
        o.statSync = (p, ...a) => {
            if (is(p) && isBroken) {
                throw gone()
            }
            return fs.statSync(p, ...a)
        }
        return o
    }

    //KINDS, 連結之作法: [名稱, 於資料夾d內建立l.txt(內容T, isBroken為其標的不存在)並回傳所用之fs], 無法建立者回null
    let KINDS = [
        ['injected fs', (d, isBroken) => {
            fs.writeFileSync(path.join(d, 'l.txt'), 'T')
            return fake(path.join(d, 'l.txt'), isBroken)
        }],
        ['real link, skipped where creating one needs a privilege', (d, isBroken) => {
            let to = `${d}-target.txt`
            fs.writeFileSync(to, 'T')
            try {
                fs.symlinkSync(to, path.join(d, 'l.txt'), 'file')
            }
            catch (err) {
                return null
            }
            if (isBroken) {
                fs.unlinkSync(to)
            }
            return fs
        }],
    ]

    let nCase = 0
    for (let [kind, make] of KINDS) {

        //mk, 案例資料夾: a.txt(內容A)、s/b.txt(內容B)與連結l.txt
        let mk = (ctx, isBroken = false) => {
            nCase++
            let d = path.join(root, `c${nCase}`)
            fs.mkdirSync(path.join(d, 's'), { recursive: true })
            fs.writeFileSync(path.join(d, 'a.txt'), 'A')
            fs.writeFileSync(path.join(d, 's', 'b.txt'), 'B')
            let f = make(d, isBroken)
            if (f === null) {
                ctx.skip()
            }
            return { d, opt: { fs: f, path, crypto } }
        }

        for (let type of ['md5', 'xxhash64']) {
            it(`fsGetFilesWithHashInFolderCore, ${type}: the content of the file that the link points to (${kind})`, async function() {
                let { d, opt } = mk(this)
                let vs = await fsGetFilesWithHashInFolderCore(d, { ...opt, type })
                let want = async (s) => {
                    let fp = path.join(root, `want-${type}-${s}`)
                    fs.writeFileSync(fp, s)
                    return await fsGetFileHashCore(fp, { fs, crypto, type })
                }
                assert.deepEqual(vs.map((v) => [v.name, v.hash]).sort(), [['a.txt', await want('A')], ['b.txt', await want('B')], ['l.txt', await want('T')]])
            })
        }

        it(`fsTreeFolderWithHashCore: files and folders have the hash of the linked content (${kind})`, async function() {
            let { d, opt } = mk(this)
            let vs = await fsTreeFolderWithHashCore(d, { ...opt, forFile: true, forFolder: true, type: 'md5' })
            assert.deepEqual(vs.map((v) => [v.name, v.isFolder, v.hash]).sort(), [['a.txt', false, h('md5', 'A')], ['b.txt', false, h('md5', 'B')], ['l.txt', false, h('md5', 'T')], ['s', true, h('md5', 'B')]])
        })

        it(`fsGetFolderBasicHashCore: the same as a folder with a copy of the file in place of the link (${kind})`, async function() {
            let { d, opt } = mk(this)
            let d2 = `${d}-copy`
            fs.cpSync(d, d2, { recursive: true, dereference: true })
            assert.equal(await fsGetFolderBasicHashCore(d, opt), await fsGetFolderBasicHashCore(d2, { fs, path, crypto }))
        })

        it(`a link whose target does not exist: the whole call fails as before (${kind})`, async function() {
            let { d, opt } = mk(this, true)
            for (let f of [fsGetFilesWithHashInFolderCore, fsGetFolderBasicHashCore, (p, o) => fsTreeFolderWithHashCore(p, { ...o, forFile: true })]) {
                assert.deepEqual(await f(d, opt).then(() => null, errShape), ['Error', 'invalid fp: must be an existing file', 'EINVAL'])
            }
        })

        it(`functions for one file still refuse a link (${kind})`, async function() {
            let { d, opt } = mk(this)
            let fp = path.join(d, 'l.txt')
            for (let f of [fsGetFileHashCore, (p, o) => fsGetFileHashCore(p, { ...o, type: 'xxhash64' }), fsGetFileBasicHashCore, fsGetFileXxHashCore]) {
                assert.deepEqual(await f(fp, opt).then(() => null, errShape), ['Error', 'invalid fp: must be an existing file', 'EINVAL'])
            }
            assert.throws(() => fsGetFileHashCore(fp, { ...opt, useSync: true }), { code: 'EINVAL', message: 'invalid fp: must be an existing file' })
        })

    }

})
