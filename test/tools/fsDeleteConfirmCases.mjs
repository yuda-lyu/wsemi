//刪除後確認之案例(R-FS-SAFE-01規則20), 供test/fsDeleteConfirm.test.mjs執行: 以參數收被測函數, 每案為[案名, 函數({ dir, skip })], dir()建立並回傳該案專用之空資料夾
//  刪除與取狀態之異常一律以實體fs為底之替身造成, 每案只在專用資料夾內刪除
import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { mkErr, holdOpen } from './fsSafeKit.mjs'
import { makeLink, makeMountLink } from './linkSandbox.mjs'


//errOf, 結果物件之error摘要
let errOf = (r) => [r.success, r.error && r.error.message, r.error && r.error.code]


//STILL, 刪除之呼叫返回後項目仍在之error(R-FS-STATEERR-01: 固定訊息不帶路徑, 代碼可分辨)
let STILL = [undefined, 'not removed: the entry still exists', 'E_NOT_REMOVED']


//evs, 觀察事件之摘要
let evs = (es) => es.map((e) => {
    if (e.type === 'retry') {
        return `retry:${e.n}:${e.ms}:${e.code}`
    }
    return e.type === 'done' ? `done:${e.ok}:${e.reason}` : `${e.type}:${e.n}`
})


//fsWith, 以實體fs為底, lstat依序回應plan(第n次取標的fp之狀態: 錯誤碼字串即拋該碼, 其餘照實), noop為true者之刪除不做事而返回, hook於刪除之呼叫返回前執行; 記錄刪除之次數與取標的狀態之次數
function fsWith(fp, { plan = [], noop = false, hook = null } = {}) {
    let n = { lstat: 0, del: 0 }
    let del = (m) => (p, ...a) => {
        let isSelf = p === fp
        if (isSelf) {
            n.del++
        }
        if (!(noop && isSelf)) {
            fs[m](p, ...a)
        }
        if (isSelf && hook) {
            hook()
        }
    }
    let f = {
        ...fs,
        lstatSync: (p, ...a) => {
            if (p === fp) {
                n.lstat++
                let c = plan[n.lstat - 1]
                if (typeof c === 'string') {
                    throw mkErr(c)
                }
            }
            return fs.lstatSync(p, ...a)
        },
        unlinkSync: del('unlinkSync'),
        rmSync: del('rmSync'),
        rmdirSync: del('rmdirSync'),
    }
    return { fs: f, n }
}


function casesOf(fn) {
    let cases = []
    let add = (name, f) => cases.push([name, f])

    //四組: 非Safe與Safe之檔案版、資料夾版; mk建立標的並回傳其路徑
    let mkFile = (d) => {
        let fp = path.join(d, 'a.txt')
        fs.writeFileSync(fp, 'A')
        return fp
    }
    let mkDir = (d) => {
        let fd = path.join(d, 'w')
        fs.mkdirSync(path.join(fd, 's'), { recursive: true })
        fs.writeFileSync(path.join(fd, 's', 'x.txt'), 'X')
        return fd
    }
    let KINDS = [
        { name: 'fsDeleteFile', core: fn.fsDeleteFileCore, pub: fn.fsDeleteFile, mk: mkFile, word: 'file', safe: false, del: 'unlinkSync' },
        { name: 'fsDeleteFolder', core: fn.fsDeleteFolderCore, pub: fn.fsDeleteFolder, mk: mkDir, word: 'folder', safe: false, del: 'rmSync' },
        { name: 'fsDeleteFileSafe', core: fn.fsDeleteFileSafeCore, pub: fn.fsDeleteFileSafe, mk: mkFile, word: 'file', safe: true, del: 'unlinkSync' },
        { name: 'fsDeleteFolderSafe', core: fn.fsDeleteFolderSafeCore, pub: fn.fsDeleteFolderSafe, mk: mkDir, word: 'folder', safe: true, del: 'rmSync' },
    ]

    for (let k of KINDS) {

        add(`${k.name}Core: should return an error with code E_NOT_REMOVED when the delete returns without removing the entry`, ({ dir }) => {
            let fp = k.mk(dir())
            let s = fsWith(fp, { noop: true })
            let r = k.core(fp, { fs: s.fs, path, retries: 0 })
            //規格: 刪除之呼叫返回後以一次lstat確認, 仍在者回error; 訊息不含路徑
            assert.deepStrictEqual({ e: errOf(r), del: s.n.del, exists: fs.existsSync(fp) }, { e: STILL, del: 1, exists: true })
        })

        add(`${k.name}Core: should return the system error code when the state can not be read after the delete (not taken as removed)`, ({ dir }) => {
            let fp = k.mk(dir())
            //第1次取狀態(判種類)照實, 其後(確認)讀不到
            let s = fsWith(fp, { plan: [null, 'EIO', 'EIO', 'EIO', 'EIO', 'EIO'] })
            let r = k.core(fp, { fs: s.fs, path })
            //EIO非占用類: Safe版亦不重試
            assert.deepStrictEqual({ e: errOf(r), del: s.n.del, lstat: s.n.lstat }, { e: [undefined, 'operation failed (code EIO)', 'EIO'], del: 1, lstat: 2 })
        })

        add(`${k.name}Core: should confirm a missing entry with one more lstat and keep the same success result`, ({ dir }) => {
            let fp = path.join(dir(), 'nope')
            let s = fsWith(fp)
            let r = k.core(fp, { fs: s.fs, path })
            //規格: 刪除前判為不存在者亦經同一確認(只多一次狀態查詢)
            assert.deepStrictEqual({ r, n: s.n }, { r: { success: `${k.word} does not exist: ${fp}`, ...(k.safe ? { absent: true } : {}) }, n: { lstat: 2, del: 0 } })
        })

        add(`${k.name}Core: should take ENOTDIR of the confirmation as removed and use exactly two lstat calls for a delete`, ({ dir }) => {
            let fp = k.mk(dir())
            let s = fsWith(fp, { plan: [null, 'ENOTDIR'] })
            let r = k.core(fp, { fs: s.fs, path })
            //R-FS-STATE-01: 只有ENOENT、ENOTDIR算不存在
            assert.deepStrictEqual({ r, n: s.n, exists: fs.existsSync(fp) }, { r: { success: 'done: ' + fp }, n: { lstat: 2, del: 1 }, exists: false })
        })

        add(`${k.name}: should report E_NOT_REMOVED through the public function when the built-in ${k.del} does nothing`, ({ dir }) => {
            let fp = k.mk(dir())
            let orig = fs[k.del]
            let r = null
            fs[k.del] = () => {}
            try {
                r = k.pub(fp, { retries: 0 })
            }
            finally {
                fs[k.del] = orig
            }
            assert.deepStrictEqual([errOf(r), fs.existsSync(fp)], [STILL, true])
        })

        if (!k.safe) {

            add(`${k.name}Core: should return E_NOT_REMOVED, without deleting, when the first state query wrongly reports ENOENT`, ({ dir }) => {
                let fp = k.mk(dir())
                let s = fsWith(fp, { plan: ['ENOENT'] })
                let r = k.core(fp, { fs: s.fs, path })
                assert.deepStrictEqual({ e: errOf(r), n: s.n, exists: fs.existsSync(fp) }, { e: STILL, n: { lstat: 2, del: 0 }, exists: true })
            })
            continue
        }

        add(`${k.name}Core: should judge and delete again when the first state query wrongly reports ENOENT (nothing was deleted yet)`, ({ dir }) => {
            let fp = k.mk(dir())
            let s = fsWith(fp, { plan: ['ENOENT'] })
            let es = []
            let r = k.core(fp, { fs: s.fs, path, onTrace: (e) => es.push(e) })
            //規格: 判為不存在而確認仍在者尚未刪除過, 下次嘗試照常判種類與刪除; 不帶absent
            assert.deepStrictEqual({ r, del: s.n.del, es: evs(es), exists: fs.existsSync(fp) }, { r: { success: 'done: ' + fp }, del: 1, es: ['attempt:1', 'retry:2:50:E_NOT_REMOVED', 'attempt:2', 'done:true:deleted'], exists: false })
        })

        add(`${k.name}Core: should only confirm again, not delete again, until the entry is gone (pending delete)`, ({ dir }) => {
            let fp = k.mk(dir())
            let s = fsWith(fp, { noop: true })
            let es = []
            let onTrace = (e) => {
                es.push(e)
                if (e.type === 'attempt' && e.n === 3) {
                    fs.rmSync(fp, { recursive: true }) //持有者關閉後項目才消失
                }
            }
            let r = k.core(fp, { fs: s.fs, path, onTrace })
            assert.deepStrictEqual({ r, del: s.n.del, es: evs(es) }, { r: { success: 'done: ' + fp }, del: 1, es: ['attempt:1', 'retry:2:50:E_NOT_REMOVED', 'attempt:2', 'retry:3:100:E_NOT_REMOVED', 'attempt:3', 'done:true:deleted'] })
        })

        add(`${k.name}Core: should keep an entry created by another program right after the delete, and report E_NOT_REMOVED when retries run out`, ({ dir }) => {
            let fp = k.mk(dir())
            let s = fsWith(fp, { hook: () => fs.writeFileSync(fp, 'OTHER') })
            let es = []
            let r = k.core(fp, { fs: s.fs, path, retries: 1, onTrace: (e) => es.push(e) })
            //規格(已知限制): 刪除與確認之間同名者被重建時判不出, 回error; 不得因重試而刪除他方新建者
            assert.deepStrictEqual({ e: errOf(r), del: s.n.del, es: evs(es), text: fs.readFileSync(fp, 'utf8') }, { e: STILL, del: 1, es: ['attempt:1', 'retry:2:50:E_NOT_REMOVED', 'attempt:2', 'done:false:delete'], text: 'OTHER' })
        })

        add(`${k.name}Core: should retry the confirmation for a busy code and report that code when retries run out`, ({ dir }) => {
            let fp = k.mk(dir())
            let s = fsWith(fp, { plan: [null, 'EACCES'] })
            let r = k.core(fp, { fs: s.fs, path })
            assert.deepStrictEqual({ r, n: s.n }, { r: { success: 'done: ' + fp }, n: { lstat: 3, del: 1 } })
            let fp2 = k.mk(dir())
            let s2 = fsWith(fp2, { plan: [null, 'EACCES', 'EACCES'] })
            let r2 = k.core(fp2, { fs: s2.fs, path, retries: 1 })
            assert.deepStrictEqual({ e: errOf(r2), n: s2.n }, { e: [undefined, 'operation failed (code EACCES)', 'EACCES'], n: { lstat: 3, del: 1 } })
        })

    }

    add(`fsDeleteFileCore: opt.deleteLink should confirm the removal of the link itself and keep its target`, ({ dir }) => {
        let d = dir()
        fs.mkdirSync(path.join(d, 't'))
        fs.writeFileSync(path.join(d, 't', 'k.txt'), 'K')
        let lk = path.join(d, 'lk')
        makeLink(path.join(d, 't'), lk)
        let s = fsWith(lk, { noop: true })
        let r = fn.fsDeleteFileCore(lk, { fs: s.fs, deleteLink: true })
        assert.deepStrictEqual([errOf(r), s.n.del, fs.lstatSync(lk).isSymbolicLink()], [STILL, 1, true])
        let s2 = fsWith(lk)
        let r2 = fn.fsDeleteFileCore(lk, { fs: s2.fs, deleteLink: true })
        assert.deepStrictEqual([r2, s2.n.del, fs.existsSync(lk), fs.readFileSync(path.join(d, 't', 'k.txt'), 'utf8')], [{ success: 'done: ' + lk }, 1, false, 'K'])
    })

    add(`fsDeleteFileCore: opt.deleteLink should confirm a mount-point type link removed by rmdirSync (Windows)`, ({ dir, skip }) => {
        let d = dir()
        fs.mkdirSync(path.join(d, 't'))
        fs.writeFileSync(path.join(d, 't', 'k.txt'), 'K')
        let lk = path.join(d, 'mn')
        if (process.platform !== 'win32' || !makeMountLink(path.join(d, 't'), lk)) {
            return skip()
        }
        let s = fsWith(lk, { noop: true })
        assert.deepStrictEqual([errOf(fn.fsDeleteFileCore(lk, { fs: s.fs, deleteLink: true })), fs.existsSync(lk)], [STILL, true])
        assert.deepStrictEqual([fn.fsDeleteFileCore(lk, { fs, deleteLink: true }), fs.existsSync(lk), fs.readFileSync(path.join(d, 't', 'k.txt'), 'utf8')], [{ success: 'done: ' + lk }, false, 'K'])
    })

    add(`should still succeed at once for a file another process keeps open with shared delete (Windows local disk)`, async ({ dir, skip }) => {
        if (process.platform !== 'win32') {
            return skip()
        }
        for (let k of KINDS) {
            let d = dir()
            let fp = k.mk(d)
            let held = k.word === 'file' ? fp : path.join(fp, 's', 'x.txt')
            let h = await holdOpen(held, path.join(d, 'flag'))
            let es = []
            let r = null
            try {
                r = k.pub(fp, { onTrace: (e) => es.push(e) })
            }
            finally {
                h.release()
            }
            await h.exited
            //規格: 原本成功者不因確認而失敗; 首次確認即通過(Safe版無retry事件)
            assert.deepStrictEqual([k.name, r, es.filter((e) => e.type === 'retry').length, fs.existsSync(fp)], [k.name, { success: 'done: ' + fp }, 0, false])
        }
    })

    return cases
}


export default casesOf
