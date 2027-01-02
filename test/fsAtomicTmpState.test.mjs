import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsWriteBufferAtomicCore from '../src/fsWriteBufferAtomicCore.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import { mkRoot, rmRoot, mkErr, tmpsIn } from './tools/fsSafeKit.mjs'
import { errShape, sysShape } from './tools/fsErrExpect.mjs'


//規格: R-FS-SAFE-01(commitTmp)與R-FS-ATOMIC-01: 以改名就位之前須確認暫存檔仍為本次所建; 取不到其狀態者視同無法確認
//  ①占用類(EPERM、EBUSY、EACCES)重試至多opt.retries次, 其間取得者照常就位; 仍取不到者失敗, 目標不變, 不改名
//  ②其他錯誤碼立即失敗
//  ③檔案系統不提供ino者無從比對, 照常就位(不變)
//  ④未能確認為本次所建之暫存檔不刪除, 記入結果之leftovers
//改前: 建立後第一次取狀態失敗者(無識別可比)略過核對而照樣就位
let NAME = 'atomicTmpState'
let OLD = 'old content'
let NEW = 'new content, longer than the old one'


describe(`the temporary file is confirmed before it is put in place (R-FS-SAFE-01)`, function() {

    let root = ''
    let nCase = 0

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
    })

    //funs, 三支之呼叫方式: 將NEW寫入fp
    let funs = {
        fsWriteTextAtomicCore: (fp, o) => fsWriteTextAtomicCore(fp, NEW, o),
        fsWriteBufferAtomicCore: (fp, o) => fsWriteBufferAtomicCore(fp, new Uint8Array(Buffer.from(NEW)), o),
        fsCopyFileSafeCore: (fp, o) => {
            let src = path.join(path.dirname(fp), 'src.txt')
            fs.writeFileSync(src, NEW)
            return fsCopyFileSafeCore(src, fp, o)
        },
    }

    //run, 於新夾執行; bad(n)決定對暫存檔之第n次取狀態(由1起)之結果: null為照常, 字串為拋出該錯誤碼, 'noino'為照常而ino為0; 回傳{ r, now(目標之內容), nRename, tmps(殘留之暫存檔數) }
    let run = (f, bad, { exists = true, retries = 2, over = {} } = {}) => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d)
        let fp = path.join(d, 't.txt')
        if (exists) {
            fs.writeFileSync(fp, OLD)
        }
        let n = 0
        let nRename = 0
        let rfs = {
            ...fs,
            lstatSync: (p, ...a) => {
                if (!/\.tmp$/.test(String(p))) {
                    return fs.lstatSync(p, ...a)
                }
                n++
                let v = bad(n)
                if (v !== null && v !== 'noino') {
                    throw mkErr(v)
                }
                let s = fs.lstatSync(p, ...a)
                if (v === 'noino') {
                    s.ino = typeof s.ino === 'bigint' ? 0n : 0
                }
                return s
            },
            renameSync: (...a) => {
                nRename++
                return fs.renameSync(...a)
            },
            ...over,
        }
        let r = f(fp, { fs: rfs, path, retries })
        return { r, fp, now: fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : null, nRename, tmps: tmpsIn(d).length }
    }

    for (let [name, f] of Object.entries(funs)) {

        it(`${name}: the state of the temporary file can never be read: fails with the code after the retries, the target is unchanged and nothing is renamed`, function() {
            for (let code of ['EPERM', 'EBUSY', 'EACCES', 'EIO']) {
                for (let exists of [true, false]) {
                    let x = run(f, () => code, { exists })
                    assert.deepEqual([code, exists, errShape(x.r.error), x.now, x.nRename, x.tmps], [code, exists, sysShape(code), exists ? OLD : null, 0, 1])
                    assert.deepEqual(x.r.leftovers.map((v) => path.dirname(v.fp)), [path.dirname(x.fp)]) //無法確認為本次所建: 不刪, 交呼叫端處置
                }
            }
        })

        it(`${name}: a busy state that can be read again within the retries is put in place; one time more is a failure`, function() {
            //建立後取識別1次, 就位之嘗試共retries+1次
            for (let retries of [0, 1, 3]) {
                let ok = run(f, (n) => (n <= retries + 1 ? 'EBUSY' : null), { retries })
                assert.deepEqual([retries, ok.r.error, ok.now, ok.nRename, ok.tmps], [retries, undefined, NEW, 1, 0])
                let ng = run(f, (n) => (n <= retries + 2 ? 'EBUSY' : null), { retries })
                assert.deepEqual([retries, errShape(ng.r.error), ng.now, ng.nRename], [retries, sysShape('EBUSY'), OLD, 0])
            }
        })

        it(`${name}: another code at the moment of putting in place fails at once, without a retry`, function() {
            let ns = []
            let x = run(f, (n) => {
                ns.push(n)
                return n === 2 ? 'EIO' : null
            }, { retries: 3 })
            assert.deepEqual([errShape(x.r.error), x.now, x.nRename, x.tmps, ns.slice(0, 2)], [sysShape('EIO'), OLD, 0, 0, [1, 2]]) //已有識別者於失敗後照常清除
        })

        it(`${name}: a file system without ino, and one that gives every state, are put in place as before`, function() {
            for (let v of ['noino', null]) {
                let x = run(f, () => v)
                assert.deepEqual([v, x.r.error, x.now, x.nRename, x.tmps], [v, undefined, NEW, 1, 0])
            }
        })

        it(`${name}: the temporary file is deleted once after a failure: the success that the system reports is not checked again`, function() {
            //僅刪除函數(deleteSafe)於刪除後確認項目已不存在(R-FS-SAFE-01規則20); 清除暫存檔不確認
            let dels = []
            let x = run(f, () => null, {
                over: {
                    renameSync: () => {
                        throw mkErr('EIO')
                    },
                    unlinkSync: (p) => dels.push(path.extname(p)), //回報成功而項目仍在(如網路分享上被他行程開著者)
                },
            })
            assert.deepEqual([errShape(x.r.error), x.r.leftovers, dels, x.now, x.tmps], [sysShape('EIO'), undefined, ['.tmp'], OLD, 1])
        })

    }

})
