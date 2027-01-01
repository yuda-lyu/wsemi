import assert from 'assert/strict'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import makeMemFs, { tmpOps } from './tools/memPathFs.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'


//規則: R-FS-SYNC-ATOMIC-01(sgud/rule/rulebook_fssync.md)
//  1. 寫入目標檔: 先寫至同夾之暫存檔, 關檔後才改名就位; 任一步失敗者目標之前次內容逐位元組不變, 暫存檔清除, reject帶code; 兩分支(差異同步、整份複製)皆然
//  2. 改名遇占用類錯誤(EPERM、EBUSY、EACCES)共試4次, 其餘立即失敗; 不改為直接覆寫; 重試之等待不阻塞事件迴圈(同一行程內之讀取者得以於期間關檔)
//  3. 目標檔一律成為新檔; 其他硬連結不變
//  4. 暫存名不與來源同層之項目同名; 強制終止所留者由下一次差異同步移除
//  5. opt.keepNames: 目標第1層中名稱在清單而來源沒有者不刪除、不列舉其內; 無效即拒絕
let WIN = process.platform === 'win32'
let px = path.posix
let wn = path.win32
let root = path.resolve('./test/_tmp/fsSyncFolderAtomic')
let nBox = 0
let OLD = Buffer.from('OLD-CONTENT\r\n\u0000\u00ff', 'latin1')
let NEW = Buffer.alloc(200 * 1024, 'n')


//box, 每案專屬資料夾(位於root之下, 先經path.resolve核對); viaLink者tar為指向tar-real之目錄連結(使fsSyncFolder走整份複製)
let box = (viaLink = false) => {
    nBox++
    let b = path.resolve(root, `c${nBox}`)
    assert.ok(b.startsWith(root + path.sep))
    let J = (...a) => path.join(b, ...a)
    let real = viaLink ? J('tar-real') : J('tar')
    fs.mkdirSync(J('src'), { recursive: true })
    fs.mkdirSync(real, { recursive: true })
    if (viaLink) {
        makeLink(real, J('tar'))
    }
    return { J, src: J('src'), tar: J('tar'), real }
}


//settle, 落定之形狀: 成功為['resolve', 值], 失敗為errShape
let settle = (pm) => pm.then((v) => ['resolve', v], errShape)
let ino = (fp) => fs.lstatSync(fp, { bigint: true }).ino


//cont, 檔案內容: 與OLD、NEW逐位元組相同者為其名, 其餘為長度與雜湊(不直接以deepEqual比對Buffer: 不同時須產生逐元素之差異, 200KB者即耗用大量記憶體)
let cont = (fp) => {
    let b = fs.readFileSync(fp)
    return b.equals(OLD) ? 'OLD' : (b.equals(NEW) ? 'NEW' : `other ${b.length} ${crypto.createHash('sha256').update(b).digest('hex').slice(0, 12)}`)
}


let mkErr = (code, fp) => Object.assign(new Error(`${code}: injected, '${fp}'`), { code, path: fp })


//allNames, 資料夾下全部項目之相對路徑
let allNames = (fd) => fs.readdirSync(fd, { recursive: true }).map((v) => v.split(path.sep).join('/')).sort()


//faulty, 於複製階段之某一步失敗之fs: step為'open'(來源開檔)、'read'(來源第2次讀取)、'write'(暫存檔第2次寫入)、'close'(暫存檔關檔)、'rename'(就位); nHash為複製之前來源檔被開啟之次數(差異同步先計算雜湊); rec記各步命中次數
let faulty = (step, code, fpSrc, nHash) => {
    let rec = { hits: 0, renames: 0 }
    let nOpen = 0
    let f = { ...fs }
    f.createReadStream = (fp, o) => {
        let use = path.resolve(fp) === fpSrc && nOpen++ >= nHash
        let nRead = 0
        return fs.createReadStream(fp, {
            ...o,
            fs: {
                open: (...a) => {
                    if (use && step === 'open') {
                        rec.hits++
                        a.at(-1)(mkErr(code, fp))
                        return
                    }
                    fs.open(...a)
                },
                read: (...a) => {
                    if (use && step === 'read' && ++nRead === 2) {
                        rec.hits++
                        a.at(-1)(mkErr(code, fp))
                        return
                    }
                    fs.read(...a)
                },
                close: fs.close,
            },
        })
    }
    f.createWriteStream = (fp, o) => {
        let nWrite = 0
        return fs.createWriteStream(fp, {
            ...o,
            fs: {
                open: fs.open,
                write: (...a) => {
                    if (step === 'write' && ++nWrite === 2) {
                        rec.hits++
                        a.at(-1)(mkErr(code, fp))
                        return
                    }
                    fs.write(...a)
                },
                close: (fd, cb) => {
                    fs.close(fd, (err) => {
                        if (step === 'close') {
                            rec.hits++
                            cb(mkErr(code, fp))
                            return
                        }
                        cb(err)
                    })
                },
            },
        })
    }
    f.renameSync = (...a) => {
        rec.renames++
        if (step === 'rename') {
            rec.hits++
            throw mkErr(code, a[0])
        }
        return fs.renameSync(...a)
    }
    return { fs: f, rec }
}


describe(`fsSyncFolder 先寫暫存檔再改名就位(R-FS-SYNC-ATOMIC-01)`, function() {

    before(function() {
        removeSandbox(root)
    })

    after(function() {
        removeSandbox(root)
    })

    for (let viaLink of [false, true]) {
        let way = viaLink ? '整份複製(目標為連結)' : '差異同步'

        for (let step of ['open', 'read', 'write', 'close', 'rename']) {
            for (let code of ['EBUSY', 'EPERM', 'ENOENT', 'ENOSPC']) {

                it(`${way}: ${step}失敗(${code}): 目標之前次內容逐位元組不變且仍為同一檔, 無殘留, reject帶code(規則1、2)`, async function() {
                    let { src, tar, real } = box(viaLink)
                    fs.writeFileSync(path.join(src, 'f'), NEW)
                    fs.writeFileSync(path.join(real, 'f'), OLD)
                    let i = ino(path.join(real, 'f'))
                    let { fs: f, rec } = faulty(step, code, path.join(src, 'f'), viaLink ? 0 : 1)
                    let r = await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto }))
                    let busy = code === 'EBUSY' || code === 'EPERM'
                    assert.deepEqual([r, rec.hits], [sysShape(code), step === 'rename' && busy ? 4 : 1])
                    assert.equal(cont(path.join(real, 'f')), 'OLD')
                    assert.equal(ino(path.join(real, 'f')), i)
                    assert.deepEqual(allNames(real), ['f'])
                })

            }
        }

        it(`${way}: 目標沒有該檔而來源讀到一半失敗: 不留下半份之目標檔(規則1)`, async function() {
            let { src, tar, real } = box(viaLink)
            fs.mkdirSync(path.join(src, 'd'))
            fs.writeFileSync(path.join(src, 'd', 'f'), NEW)
            let { fs: f } = faulty('read', 'EIO', path.join(src, 'd', 'f'), viaLink ? 0 : 1)
            assert.deepEqual(await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto })), sysShape('EIO'))
            assert.deepEqual(allNames(real).filter((v) => v !== 'd'), [])
        })

        it(`${way}: 成功者目標檔成為新檔, 內容完整, 無暫存檔; 其內之他檔不動(規則3)`, async function() {
            let { src, tar, real } = box(viaLink)
            fs.mkdirSync(path.join(src, 'd'))
            fs.writeFileSync(path.join(src, 'd', 'f'), NEW)
            fs.writeFileSync(path.join(src, 'e'), '')
            fs.mkdirSync(path.join(real, 'd'))
            fs.writeFileSync(path.join(real, 'd', 'f'), OLD)
            let i = ino(path.join(real, 'd', 'f'))
            assert.deepEqual(await settle(fsSyncFolder(src, tar)), ['resolve', true])
            assert.equal(cont(path.join(real, 'd', 'f')), 'NEW')
            assert.notEqual(ino(path.join(real, 'd', 'f')), i)
            assert.deepEqual(allNames(real), ['d', 'd/f', 'e'])
        })

        it(`${way}: 改名前2次遇占用、第3次可改名: 成功(規則2)`, async function() {
            let { src, tar, real } = box(viaLink)
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(path.join(real, 'f'), OLD)
            let n = 0
            let f = {
                ...fs,
                renameSync: (...a) => {
                    if (++n < 3) {
                        throw mkErr('EPERM', a[0])
                    }
                    return fs.renameSync(...a)
                },
            }
            assert.deepEqual(await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto })), ['resolve', true])
            assert.deepEqual([cont(path.join(real, 'f')), allNames(real), n], ['NEW', ['f'], 3])
        })

        it(`${way}: 同一行程內之讀取者於第1次改名失敗後才關檔: 重試後成功(規則2: 等待不阻塞)`, async function() {
            let { src, tar, real } = box(viaLink)
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(path.join(real, 'f'), OLD)
            let h = fs.openSync(path.join(real, 'f'), 'r')
            let closed = false
            let close = () => {
                if (!closed) {
                    closed = true
                    fs.closeSync(h)
                }
            }
            let n = 0
            let f = {
                ...fs,
                renameSync: (...a) => {
                    n++
                    if (!closed) {
                        setImmediate(close) //須待事件迴圈轉動才執行
                        throw mkErr('EPERM', a[0]) //其他平台之改名不受開檔影響, 以注入代之
                    }
                    return fs.renameSync(...a)
                },
            }
            try {
                assert.deepEqual([await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto })), n], [['resolve', true], 2])
            }
            finally {
                close()
            }
            assert.equal(cont(path.join(real, 'f')), 'NEW')
            assert.deepEqual(allNames(real), ['f'])
        })

        it(`${way}: 複製期間目標檔換成別種項目: 資料夾得EISDIR, 連結得EINVAL, 特殊項目得EINVAL; 不改名就位, 該項目不動, 無殘留(規則1)`, async function() {
            for (let kind of ['dir', 'link', 'other']) {
                let { J, src, tar, real } = box(viaLink)
                let fpTar = path.join(real, 'f')
                fs.writeFileSync(path.join(src, 'f'), NEW)
                fs.writeFileSync(fpTar, OLD)
                fs.mkdirSync(J('elsewhere'))
                let done = false
                let renames = 0
                let f = {
                    ...fs,
                    createWriteStream: (fp, o) => {
                        let ws = fs.createWriteStream(fp, o)
                        ws.once('close', () => { //暫存檔寫畢、就位之前
                            done = true
                            fs.unlinkSync(fpTar)
                            if (kind === 'dir') {
                                fs.mkdirSync(fpTar)
                            }
                            if (kind === 'link') {
                                makeLink(J('elsewhere'), fpTar)
                            }
                        })
                        return ws
                    },
                    lstatSync: (fp, ...o) => {
                        if (kind === 'other' && done && path.basename(fp) === 'f' && path.resolve(fp) !== path.join(src, 'f')) {
                            let no = () => false
                            return { isFile: no, isDirectory: no, isSymbolicLink: no, isFIFO: () => true, dev: 1n, ino: 1n, size: 0n, nlink: 1n, mode: 0n }
                        }
                        return fs.lstatSync(fp, ...o)
                    },
                    renameSync: () => {
                        renames++
                    },
                }
                let r = await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto }))
                let code = kind === 'dir' ? 'EISDIR' : 'EINVAL'
                assert.deepEqual([kind, r, done, renames], [kind, stateShape(kind === 'link' ? 'invalid sync target: must not be or cross a link inside fdTar' : `operation failed (code ${code})`, code), true, 0])
                assert.deepEqual([kind, allNames(real)], [kind, kind === 'other' ? [] : ['f']])
            }
        })

        it(`${way}: 目標檔被開著(Windows不能改名取代): reject, 內容不變, 不改為直接覆寫(規則2; 其他平台可取代)`, async function() {
            let { src, tar, real } = box(viaLink)
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(path.join(real, 'f'), OLD)
            let fd = fs.openSync(path.join(real, 'f'), 'r')
            try {
                let r = await settle(fsSyncFolder(src, tar))
                assert.deepEqual(r, WIN ? sysShape('EPERM') : ['resolve', true])
                assert.deepEqual([cont(path.join(real, 'f')), allNames(real)], [WIN ? 'OLD' : 'NEW', ['f']])
            }
            finally {
                fs.closeSync(fd)
            }
        })

        it(`${way}: 目標檔為唯讀(連結數1): Windows為reject而內容不變(對照: 同直接寫入時), 其他平台取代之`, async function() {
            let { src, tar, real } = box(viaLink)
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(path.join(real, 'f'), OLD)
            fs.chmodSync(path.join(real, 'f'), 0o444)
            try {
                let r = await settle(fsSyncFolder(src, tar))
                assert.deepEqual(r, WIN ? sysShape('EPERM') : ['resolve', true])
                assert.deepEqual([cont(path.join(real, 'f')), allNames(real)], [WIN ? 'OLD' : 'NEW', ['f']])
            }
            finally {
                fs.chmodSync(path.join(real, 'f'), 0o666)
            }
        })

        it(`${way}: 目標檔為可寫入之硬連結: 只改名一次, 該名稱不先移開; 另一名稱之內容不變(規則1、3)`, async function() {
            let { J, src, tar, real } = box(viaLink)
            let fp = path.join(real, 'f')
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(J('other'), OLD)
            fs.linkSync(J('other'), fp)
            let tars = []
            let f = {
                ...fs,
                renameSync: (a, b) => {
                    tars.push([path.basename(a) === 'f', path.basename(b)])
                    return fs.renameSync(a, b)
                },
            }
            assert.deepEqual(await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto })), ['resolve', true])
            assert.deepEqual([tars, cont(fp), cont(J('other')), allNames(real)], [[[false, 'f']], 'NEW', 'OLD', ['f']])
        })

        it(`${way}: 目標檔為唯讀之硬連結而就位失敗: 移開者移回, 兩名稱仍為同一檔且內容不變, 無殘留(規則1、3)`, async function() {
            let { J, src, tar, real } = box(viaLink)
            let fp = path.join(real, 'f')
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(J('other'), OLD)
            fs.linkSync(J('other'), fp)
            fs.chmodSync(fp, 0o444)
            try {
                let f = {
                    ...fs,
                    renameSync: (a, b) => {
                        if (path.basename(b) === 'f' && fs.statSync(a).size === NEW.length) {
                            throw mkErr('ENOSPC', a)
                        }
                        return fs.renameSync(a, b)
                    },
                }
                assert.deepEqual(await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto })), sysShape('ENOSPC'))
                assert.deepEqual([cont(fp), allNames(real), ino(fp) === ino(J('other'))], ['OLD', ['f'], true])
            }
            finally {
                fs.chmodSync(fp, 0o666)
            }
        })

        it(`${way}: 暫存檔於就位前被他方換成別的檔案: reject E_REPLACED, 目標不變, 他方之檔案不刪(規則1)`, async function() {
            let { src, tar, real } = box(viaLink)
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(path.join(real, 'f'), OLD)
            let swapped = ''
            let n = 0
            let f = {
                ...fs,
                lstatSync: (fp, ...a) => {
                    if (/\.tmp$/.test(fp) && path.dirname(fs.realpathSync(path.dirname(fp))) !== src && fs.existsSync(fp) && ++n === 2) {
                        swapped = fp
                        fs.renameSync(fp, `${fp}.moved`)
                        fs.writeFileSync(fp, 'FOREIGN')
                    }
                    return fs.lstatSync(fp, ...a)
                },
            }
            let r = await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto }))
            assert.deepEqual(r, stateShape('not committed: the temporary file was replaced by another entry', 'E_REPLACED'))
            assert.deepEqual([cont(path.join(real, 'f')), fs.readFileSync(swapped, 'utf8')], ['OLD', 'FOREIGN'])
        })

        it(`${way}: 暫存名已為他方占用(EEXIST): reject EEXIST, 該檔不覆寫亦不刪除, 目標不變(規則1、4)`, async function() {
            let { src, tar, real } = box(viaLink)
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(path.join(real, 'f'), OLD)
            let taken = ''
            let f = {
                ...fs,
                createWriteStream: (fp, o) => {
                    taken = fp
                    fs.writeFileSync(fp, 'FOREIGN')
                    return fs.createWriteStream(fp, o)
                },
            }
            assert.deepEqual(await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto })), sysShape('EEXIST'))
            assert.deepEqual([cont(path.join(real, 'f')), fs.readFileSync(taken, 'utf8')], ['OLD', 'FOREIGN'])
        })

    }

    it(`強制終止所留之暫存檔: 下一次差異同步當成目標多出之項目移除, 回true; 再同步回false(規則4)`, async function() {
        let { src, tar } = box()
        fs.mkdirSync(path.join(src, 'd'))
        fs.writeFileSync(path.join(src, 'd', 'f'), 'same')
        fs.mkdirSync(path.join(tar, 'd'))
        fs.writeFileSync(path.join(tar, 'd', 'f'), 'same')
        fs.writeFileSync(path.join(tar, 'd', 'f.4321-mabc123-x9y8.tmp'), 'half')
        assert.deepEqual(await settle(fsSyncFolder(src, tar)), ['resolve', true])
        assert.deepEqual(allNames(tar), ['d', 'd/f'])
        assert.deepEqual(await settle(fsSyncFolder(src, tar)), ['resolve', false])
    })

    it(`5個暫存名皆與來源同層之項目同名: reject EEXIST, 目標不變, 不建立暫存檔(規則4)`, async function() {
        for (let viaLink of [false, true]) {
            let { src, tar, real } = box(viaLink)
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(path.join(real, 'f'), OLD)
            let names = []
            let nOpen = 0
            let f = {
                ...fs,
                lstatSync: (fp, ...o) => {
                    if (path.dirname(path.resolve(fp)) === src && fp.endsWith('.tmp')) {
                        names.push(path.basename(fp))
                        return fs.lstatSync(path.join(src, 'f'), ...o)
                    }
                    return fs.lstatSync(fp, ...o)
                },
                createWriteStream: (...a) => {
                    nOpen++
                    return fs.createWriteStream(...a)
                },
            }
            assert.deepEqual(await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto })), sysShape('EEXIST'))
            assert.deepEqual([names.length, new Set(names).size, nOpen, cont(path.join(real, 'f')), allNames(real)], [5, 5, 0, 'OLD', ['f']])
        }
    })

    for (let [name, p, SRC, TAR] of [['posix', px, '/r/src', '/r/tar'], ['win32', wn, 'C:\\r\\src', 'C:\\r\\tar']]) {

        //syncClash, 來源有檔案base及與其第1個暫存名同名之項目時同步: vs為依序給出之亂數, 用盡後為last; 回傳[結果, 該兩檔於目標之內容, 首次寫入之路徑]與以亂數r組成之暫存名
        let syncClash = async (base, vs, last) => {
            let now = Date.now
            let random = Math.random
            let nameOf = (r) => `${base}.${process.pid}-${(1700000000000).toString(36)}-${r.toString(36).slice(2, 6)}.tmp`
            let clash = nameOf(vs[0])
            let m = makeMemFs(p, { files: { [p.join(SRC, base)]: 'F', [p.join(SRC, clash)]: 'CLASH' }, dirs: [TAR] })
            let rs = [...vs]
            Date.now = () => 1700000000000
            Math.random = () => (rs.length > 0 ? rs.shift() : last)
            try {
                let r = await settle(fsSyncFolderCore(SRC, TAR, { fs: m.fs, path: p, crypto }))
                return { got: [r, m.read(p.join(TAR, base)), m.read(p.join(TAR, clash)), m.ops.find((v) => v.startsWith('write '))], nameOf }
            }
            finally {
                Date.now = now
                Math.random = random
            }
        }

        it(`${name}: 暫存名與來源同層之項目同名者換名, 兩檔皆得來源之內容(規則4)`, async function() {
            for (let base of name === 'posix' ? ['f', 'd\\f'] : ['f']) { //posix之反斜線為檔名字元
                let { got, nameOf } = await syncClash(base, [0.123456789], 0.987654321)
                assert.deepEqual(got, [['resolve', true], 'F', 'CLASH', `write ${p.join(TAR, nameOf(0.987654321))}`])
            }
        })

        it(`${name}: 換名時不再試已知同名者: 其後5次亂數皆相同仍取得他名(規則4)`, async function() {
            let { got, nameOf } = await syncClash('f', Array(6).fill(0.123456789), 0.987654321)
            assert.deepEqual(got, [['resolve', true], 'F', 'CLASH', `write ${p.join(TAR, nameOf(0.987654321))}`])
        })

        it(`${name}: 整份複製(目標不存在)與差異同步之寫入皆為「寫暫存檔→改名」, 不直接寫目標檔(規則1)`, async function() {
            for (let dirs of [[], [TAR]]) {
                let m = makeMemFs(p, { files: { [p.join(SRC, 'f')]: 'F' }, dirs })
                assert.deepEqual(await settle(fsSyncFolderCore(SRC, TAR, { fs: m.fs, path: p, crypto })), ['resolve', true])
                let t = p.join(TAR, 'f')
                assert.deepEqual(tmpOps(m.ops).filter((v) => !v.startsWith('mkdir ')), [`write ${t}.TMP`, `rename ${t}.TMP -> ${t}`])
            }
        })
    }

    it(`取不到暫存檔之狀態: 就位前仍取不到者reject而不就位; 重試後取得者照常(規則1)`, async function() {
        for (let [nBad, want] of [[Infinity, sysShape('EPERM')], [2, ['resolve', true]]]) {
            let { src, tar } = box()
            fs.writeFileSync(path.join(src, 'f'), NEW)
            fs.writeFileSync(path.join(tar, 'f'), OLD)
            let n = 0
            let f = {
                ...fs,
                lstatSync: (fp, ...a) => {
                    if (/\.tmp$/.test(fp) && path.dirname(fp) === tar && ++n <= nBad) {
                        throw mkErr('EPERM', fp)
                    }
                    return fs.lstatSync(fp, ...a)
                },
            }
            assert.deepEqual(await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto })), want)
            assert.equal(cont(path.join(tar, 'f')), nBad === 2 ? 'NEW' : 'OLD')
        }
    })

    it(`注入之fs缺renameSync: 於任何刪除與寫入之前以說明字串reject`, async function() {
        let { src, tar } = box()
        fs.writeFileSync(path.join(src, 'f'), NEW)
        fs.writeFileSync(path.join(tar, 'x'), OLD)
        let r = await settle(fsSyncFolderCore(src, tar, { fs: { ...fs, renameSync: undefined }, path, crypto }))
        assert.equal(r[0], 'string')
        assert.match(r[1], /^invalid opt\.fs: must be an object providing (\w+, )*renameSync(, \w+)*$/)
        assert.deepEqual(allNames(tar), ['x'])
    })

    it(`移除目標多出之項目時取狀態或列舉失敗: 皆reject帶code, 不回報成功(對照)`, async function() {
        let nReject = 0
        for (let target of ['xf', 'xd', 'xd/in', 'xd/in/y']) {
            for (let method of ['lstatSync', 'readdirSync']) {
                for (let k = 1; k <= 14; k++) {
                    let { src, tar } = box()
                    fs.mkdirSync(path.join(tar, 'xd', 'in'), { recursive: true })
                    fs.writeFileSync(path.join(tar, 'xd', 'in', 'y'), 'y')
                    fs.writeFileSync(path.join(tar, 'xf'), 'x')
                    let fpBad = path.join(tar, target)
                    let n = 0
                    let f = {
                        ...fs,
                        [method]: (fp, ...a) => {
                            if (path.resolve(String(fp)) === fpBad && ++n === k) {
                                throw mkErr('EPERM', fp)
                            }
                            return fs[method](fp, ...a)
                        },
                    }
                    let r = await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto }))
                    if (n < k) {
                        break
                    }
                    nReject++
                    assert.deepEqual([target, method, k, r], [target, method, k, sysShape('EPERM')])
                }
            }
        }
        assert.ok(nReject >= 15, String(nReject))
    })

    it(`計算雜湊時來源已換成資料夾: 訊息以fdSrc稱呼(對照)`, async function() {
        let { src, tar } = box()
        let fp = path.join(src, 'f')
        fs.writeFileSync(fp, NEW)
        fs.writeFileSync(path.join(tar, 'f'), OLD)
        let f = {
            ...fs,
            createReadStream: (p, ...a) => {
                if (path.resolve(p) === fp && fs.statSync(fp).isFile()) {
                    fs.unlinkSync(fp)
                    fs.mkdirSync(fp)
                }
                return fs.createReadStream(p, ...a)
            },
        }
        let r = await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto }))
        assert.deepEqual(r, stateShape('invalid fdSrc: must not change during the sync', 'EISDIR'))
        assert.equal(cont(path.join(tar, 'f')), 'OLD')
    })

})


describe(`fsSyncFolder opt.keepNames(R-FS-SYNC-ATOMIC-01規則5)`, function() {

    before(function() {
        removeSandbox(root)
    })

    after(function() {
        removeSandbox(root)
    })

    //tree, 建立檔案(以'/'分隔之相對路徑: 內容)
    let tree = (fd, o) => {
        for (let [k, v] of Object.entries(o)) {
            let fp = path.join(fd, k)
            fs.mkdirSync(path.dirname(fp), { recursive: true })
            fs.writeFileSync(fp, v)
        }
    }

    it(`清單內而來源沒有者(資料夾含其內全部、檔案)不刪除, 其餘多出者照刪; 較深層之同名者照刪`, async function() {
        let { src, tar } = box()
        tree(src, { 'a': 'a', 'sub/b': 'b' })
        tree(tar, { 'a': 'a', 'sub/b': 'b', 'data/x/y': 'keep', 'conf.json': 'keep', 'old/z': 'z', 'sub/data/q': 'q' })
        assert.deepEqual(await settle(fsSyncFolder(src, tar, { keepNames: ['data', 'conf.json', 'none'] })), ['resolve', true])
        assert.deepEqual(allNames(tar), ['a', 'conf.json', 'data', 'data/x', 'data/x/y', 'sub', 'sub/b'])
        assert.equal(fs.readFileSync(path.join(tar, 'data/x/y'), 'utf8'), 'keep')
    })

    it(`只有清單內之多出項目: 回false; 未給者照刪而回true(對照)`, async function() {
        for (let [opt, want, names] of [[{ keepNames: ['data'] }, false, ['a', 'data', 'data/x']], [{}, true, ['a']], [{ keepNames: [] }, true, ['a']], [{ keepNames: undefined }, true, ['a']], [{ keepNames: null }, true, ['a']]]) {
            let { src, tar } = box()
            tree(src, { 'a': 'a' })
            tree(tar, { 'a': 'a', 'data/x': 'x' })
            assert.deepEqual(await settle(fsSyncFolder(src, tar, opt)), ['resolve', want])
            assert.deepEqual(allNames(tar), names)
        }
    })

    it(`來源有同名者照常同步: 其內多出者刪除, 新增與變更者寫入; 種類不同者換成來源之種類`, async function() {
        let { src, tar } = box()
        tree(src, { 'data/new': 'n', 'data/chg': 'c2', 'kind': 'file' })
        tree(tar, { 'data/chg': 'c1', 'data/extra': 'e', 'kind/in': 'folder' })
        assert.deepEqual(await settle(fsSyncFolder(src, tar, { keepNames: ['data', 'kind'] })), ['resolve', true])
        assert.deepEqual(allNames(tar), ['data', 'data/chg', 'data/new', 'kind'])
        assert.equal(fs.readFileSync(path.join(tar, 'data/chg'), 'utf8'), 'c2')
    })

    it(`Windows不分大小寫, 其他平台逐字元; 來源同名之判定亦同`, async function() {
        let go = async (p, SRC, TAR, keepNames, src = 'a') => {
            let m = makeMemFs(p, { files: { [p.join(SRC, src)]: 'a', [p.join(TAR, 'a')]: 'a', [p.join(TAR, 'Data', 'x')]: 'x' } })
            await settle(fsSyncFolderCore(SRC, TAR, { fs: m.fs, path: p, crypto, keepNames }))
            return m.has(p.join(TAR, 'Data', 'x'))
        }
        assert.deepEqual([await go(wn, 'C:\\r\\s', 'C:\\r\\t', ['dATA']), await go(px, '/r/s', '/r/t', ['dATA']), await go(px, '/r/s', '/r/t', ['Data'])], [true, false, true])
        //清單之名稱與目標之名稱只是整串轉大寫相同、磁碟上為兩個目錄項者: 不在清單內
        let goName = async (name, keep) => {
            let m = makeMemFs(wn, { files: { 'C:\\r\\s\\a': 'a', [`C:\\r\\t\\${name}\\x`]: 'x' } })
            await settle(fsSyncFolderCore('C:\\r\\s', 'C:\\r\\t', { fs: m.fs, path: wn, crypto, keepNames: [keep] }))
            return m.has(`C:\\r\\t\\${name}\\x`)
        }
        assert.deepEqual([await goName('\u00df', 'SS'), await goName('\u0131', 'I'), await goName('\u00c4', '\u00e4')], [false, false, true])

        //來源另有名稱只在不分大小寫時相近、磁碟上為另一項者('k'與U+212A、'ß'與'SS'): 清單所列之項目不因此刪除
        for (let [src, keep] of [['k', '\u212a'], ['\u00e5', '\u212b'], ['SS', '\u00df'], ['\u00df', '\u1e9e']]) {
            let m = makeMemFs(wn, { files: { [`C:\\r\\s\\${src}\\a`]: 'a', [`C:\\r\\t\\${keep}\\x`]: 'x' } })
            await fsSyncFolderCore('C:\\r\\s', 'C:\\r\\t', { fs: m.fs, path: wn, crypto, keepNames: [keep] })
            assert.deepEqual([src, m.has(`C:\\r\\t\\${keep}\\x`), m.has(`C:\\r\\t\\${src}\\a`)], [src, true, true])
        }
        //來源有只差大小寫之同名者: Windows為同名而照常同步, 其他平台為不同名而保留
        assert.deepEqual([await go(wn, 'C:\\r\\s', 'C:\\r\\t', ['Data'], 'DATA'), await go(px, '/r/s', '/r/t', ['Data'], 'DATA')], [false, true])
    })

    it(`保留者不列舉其內、不取其狀態: 其內讀不到或含連結者不影響同步`, async function() {
        let { J, src, tar } = box()
        tree(src, { 'a': 'a2' })
        tree(tar, { 'a': 'a1', 'data/x': 'x' })
        fs.mkdirSync(J('outside'))
        makeLink(J('outside'), path.join(tar, 'data', 'ln'))
        makeLink(J('outside'), path.join(tar, 'ln'))
        let touched = []
        let f = { ...fs }
        for (let k of ['lstatSync', 'statSync', 'readdirSync', 'createReadStream', 'unlinkSync', 'rmSync']) {
            f[k] = (fp, ...a) => {
                if (/[\\/](data|ln)([\\/]|$)/.test(String(fp))) {
                    touched.push(`${k} ${path.basename(fp)}`)
                }
                return fs[k](fp, ...a)
            }
        }
        assert.deepEqual(await settle(fsSyncFolderCore(src, tar, { fs: f, path, crypto, keepNames: ['data', 'ln'] })), ['resolve', true])
        assert.deepEqual([touched, fs.readFileSync(path.join(tar, 'a'), 'utf8'), fs.existsSync(path.join(tar, 'data', 'x'))], [[], 'a2', true])
        //對照: 未給者因目標含連結而拒收
        assert.equal((await settle(fsSyncFolder(src, tar)))[0], 'Error')
    })

    let D1 = `must be a single name without path separators, not '.' or '..'`
    let D0 = 'must be an array of names'
    let bads = [
        ['data', D0], [5, D0], [{ 0: 'data', length: 1 }, D0], [true, D0], [new Set(['data']), D0],
        [[''], `[0]: ${D1}`], [['a', '.'], `[1]: ${D1}`], [['..'], `[0]: ${D1}`], [['a/b'], `[0]: ${D1}`], [['a\u0000'], `[0]: ${D1}`],
        [[null], `[0]: ${D1}`], [[5], `[0]: ${D1}`], [[Object('a')], `[0]: ${D1}`], [[/a/], `[0]: ${D1}`], [new Array(1), `[0]: ${D1}`],
    ]

    for (let viaLink of [false, true]) {

        it(`${viaLink ? '整份複製' : '差異同步'}: 給了而無效者以說明字串reject, 不做任何刪除與寫入(${bads.length}種)`, async function() {
            for (let [v, tail] of bads) {
                let { src, tar, real } = box(viaLink)
                tree(src, { 'n': 'n' })
                tree(real, { 'data/x': 'x' })
                let msg = `invalid opt.keepNames${tail.startsWith('[') ? tail : `: ${tail}`}`
                assert.deepEqual(await settle(fsSyncFolder(src, tar, { keepNames: v })), ['string', msg])
                assert.deepEqual(allNames(real), ['data', 'data/x'])
            }
        })
    }

    it(`反斜線: Windows為分隔字元而拒收, 其他平台為合法之名稱`, async function() {
        let go = async (p, SRC, TAR) => {
            let m = makeMemFs(p, { files: { [p.join(SRC, 'a')]: 'a', [`${TAR}${p.sep}k`]: 'k' } })
            return settle(fsSyncFolderCore(SRC, TAR, { fs: m.fs, path: p, crypto, keepNames: ['a\\b', 'k'] }))
        }
        assert.deepEqual(await go(wn, 'C:\\r\\s', 'C:\\r\\t'), ['string', `invalid opt.keepNames[0]: ${D1}`])
        assert.deepEqual(await go(px, '/r/s', '/r/t'), ['resolve', true])
    })

    it(`讀取拋錯者拒收; 只讀一次且取快照, 其後改寫清單無效; 不讀debug、funLog`, async function() {
        let { src, tar } = box()
        tree(src, { 'a': 'a' })
        tree(tar, { 'data/x': 'x' })
        let bad = Object.defineProperty({ fs, path, crypto }, 'keepNames', {
            enumerable: true,
            get: () => {
                throw new Error('SECRET')
            },
        })
        assert.deepEqual(await settle(fsSyncFolderCore(src, tar, bad)), ['string', `invalid opt.keepNames: ${D0}`])
        assert.deepEqual(allNames(tar), ['data', 'data/x'])
        let names = ['data']
        let n = { keepNames: 0, debug: 0, funLog: 0 }
        let opt = { fs, path, crypto }
        for (let k of Object.keys(n)) {
            Object.defineProperty(opt, k, {
                enumerable: true,
                get: () => {
                    n[k]++
                    return k === 'keepNames' ? names : undefined
                },
            })
        }
        let pm = settle(fsSyncFolderCore(src, tar, opt))
        names.length = 0
        assert.deepEqual([await pm, n], [['resolve', true], { keepNames: 1, debug: 0, funLog: 0 }])
        assert.deepEqual(allNames(tar), ['a', 'data', 'data/x'])
    })

    it(`整份複製(目標為連結)者本不刪除: 給了有效之清單亦同`, async function() {
        let { src, tar, real } = box(true)
        tree(src, { 'a': 'a' })
        tree(real, { 'data/x': 'x', 'other': 'o' })
        assert.deepEqual(await settle(fsSyncFolder(src, tar, { keepNames: ['data'] })), ['resolve', true])
        assert.deepEqual(allNames(real), ['a', 'data', 'data/x', 'other'])
    })

})
