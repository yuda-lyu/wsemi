import assert from 'assert'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import net from 'net'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsMergeFiles from '../src/fsMergeFiles.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import makeCapFs from './tools/capFs.mjs'
import treeBytes from './tools/treeBytes.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'


//規則: R-FS-SAMEFILE-01(sgud/rule/rulebook_fssync.md)之單一檔部分
//  1. 複製: 目標與來源為同一檔(字串相同, 或跟進連結後dev、ino相同)者回成功而不寫
//  2. 合併: 輸出與任一切片為同一檔者(含輸出與切片皆尚不存在而同一目錄項)於建立輸出與刪除切片之前拒收固定訊息; 途中某切片即輸出者同訊息中止
//  3. 取不到ino者只能判定字串相同之情形, 其餘沿原行為; ENOENT、ENOTDIR以外之判定錯誤即失敗
//實體fs案一律注入帶寫入上限之fs(makeCapFs): 舊版或改壞之版本寫入逾上限即失敗, 不寫滿磁碟
let ok = (tar) => ({ success: `done: ${tar}` })
let MSG = 'invalid fpOut: must not be the same file as any of fpsIn'
let run = (pm) => pm.then((r) => ({ state: 'resolved', value: r }), (e) => ({ state: 'rejected', value: e }))
let rejected = (value) => ({ state: 'rejected', value })
let inoOf = (fp) => fs.statSync(fp, { bigint: true }).ino


let root = path.resolve('./test/_tmp/fsSameFileSingle')
let n = 0
let box = () => {
    n++
    let b = path.join(root, `c${n}`)
    fs.mkdirSync(b, { recursive: true })
    return (...a) => path.join(b, ...a)
}
let w = (fp, c) => {
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, c)
}


describe(`同一檔: fsCopyFile不寫到來源本身(R-FS-SAMEFILE-01)`, function() {

    before(function() {
        removeSandbox(root)
    })

    after(function() {
        removeSandbox(root)
    })

    for (let useSync of [true, false]) {

        let copy = (fpSrc, fpTar, fsx) => fsCopyFile(fpSrc, fpTar, { useSync, fs: fsx || makeCapFs() })

        it(`useSync=${useSync}: 目標即來源(同一字串、相對路徑、尾端點段、經目錄連結): 回成功且來源逐位元組不變(規則1)`, async function() {
            let J = box()
            w(J('p', 'a'), crypto.randomBytes(200000))
            makeLink(J('p'), J('alias'))
            let b0 = treeBytes(J())
            for (let tar of [J('p', 'a'), path.relative(process.cwd(), J('p', 'a')), `${J('p')}${path.sep}.${path.sep}a`, J('alias', 'a')]) {
                assert.deepStrictEqual(await copy(J('p', 'a'), tar), ok(tar), tar)
                assert.deepStrictEqual(treeBytes(J()), b0, tar)
            }
        })

        it(`useSync=${useSync}: Windows上大小寫不同之同一路徑: 回成功且來源不變(規則1)`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let J = box()
            w(J('a'), crypto.randomBytes(200000))
            let b0 = treeBytes(J())
            assert.deepStrictEqual(await copy(J('a'), J('A')), ok(J('A')))
            assert.deepStrictEqual(treeBytes(J()), b0)
        })

        it(`useSync=${useSync}: 目標為來源之硬連結: 回成功, 內容不變且仍為同一檔(規則1)`, async function() {
            let J = box()
            w(J('a'), crypto.randomBytes(200000))
            fs.linkSync(J('a'), J('b'))
            let b0 = treeBytes(J())
            assert.deepStrictEqual(await copy(J('a'), J('b')), ok(J('b')))
            assert.deepStrictEqual(treeBytes(J()), b0)
            assert.strictEqual(inoOf(J('b')), inoOf(J('a')))
        })

        it(`useSync=${useSync}: 內容相同之不同檔照常覆寫, 目標不存在照常建立(規則3)`, async function() {
            let J = box()
            w(J('a'), 'SAME-TEXT')
            w(J('b'), 'SAME-TEXT')
            fs.utimesSync(J('b'), new Date(0), new Date(0))
            let ino = inoOf(J('b'))
            assert.deepStrictEqual(await copy(J('a'), J('b')), ok(J('b')))
            assert.strictEqual(inoOf(J('b')), ino)
            assert.ok(fs.statSync(J('b')).mtimeMs > 1000)
            assert.deepStrictEqual(await copy(J('a'), J('new', 'c')), ok(J('new', 'c')))
            assert.strictEqual(fs.readFileSync(J('new', 'c'), 'utf8'), 'SAME-TEXT')
        })

        it(`useSync=${useSync}: 目標為指向來源之符號連結(記憶體fs): 回成功, 不寫任何檔(規則1)`, async function() {
            let m = makeMemFs(path.posix, { files: { '/r/a': 'A' }, links: { '/r/l': '/r/a' } })
            assert.deepStrictEqual(await fsCopyFileCore('/r/a', '/r/l', { fs: m.fs, path: path.posix, useSync }), ok('/r/l'))
            assert.deepStrictEqual(m.ops, [])
        })

        it(`useSync=${useSync}: 取不到ino: 字串相同仍不寫, 硬連結目標先移除該名稱再寫(規則3; R-FS-HARDLINK-01之單一路徑寫入, 來源不變)`, async function() {
            let strip = (m) => {
                let cut = (s) => ({ ...s, ino: undefined })
                return { ...m.fs, statSync: (fp, o) => cut(m.fs.statSync(fp, o)), lstatSync: (fp, o) => cut(m.fs.lstatSync(fp, o)) }
            }
            let m = makeMemFs(path.posix, { files: { '/r/a': 'A' }, hardLinks: { '/r/b': '/r/a' } })
            assert.deepStrictEqual(await fsCopyFileCore('/r/a', '/r/a', { fs: strip(m), path: path.posix, useSync }), ok('/r/a'))
            assert.deepStrictEqual(m.ops, [])
            assert.deepStrictEqual(await fsCopyFileCore('/r/a', '/r/b', { fs: strip(m), path: path.posix, useSync }), ok('/r/b'))
            assert.deepStrictEqual(m.ops, ['unlink /r/b', 'write /r/b'])
            assert.strictEqual(m.read('/r/a'), 'A')
            assert.strictEqual(m.read('/r/b'), 'A')
        })

        it(`useSync=${useSync}: 判定目標時讀取出錯(非ENOENT、ENOTDIR): 回錯誤且不寫; 來源不存在而字串相同仍回來源錯誤(規則3)`, async function() {
            let m = makeMemFs(path.posix, { files: { '/r/a': 'A', '/r/b': 'B' } })
            let fsx = {
                ...m.fs,
                statSync: (fp, o) => {
                    if (fp === '/r/b') {
                        throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
                    }
                    return m.fs.statSync(fp, o)
                },
            }
            let r = await fsCopyFileCore('/r/a', '/r/b', { fs: fsx, path: path.posix, useSync })
            assert.strictEqual(r.error && r.error.code, 'EPERM')
            assert.deepStrictEqual(m.ops, [])
            assert.strictEqual(m.read('/r/b'), 'B')
            assert.deepStrictEqual(await fsCopyFileCore('/r/x', '/r/x', { fs: m.fs, path: path.posix, useSync }), { error: 'invalid fpSrc: must be an existing file' })
        })

    }

})


describe(`同一檔: fsMergeFiles拒收輸出即切片(R-FS-SAMEFILE-01)`, function() {

    let rootM = path.resolve('./test/_tmp/fsSameFileSingle')

    before(function() {
        removeSandbox(rootM)
    })

    after(function() {
        removeSandbox(rootM)
    })

    //fill, 三個大小不一之切片
    let fill = (J) => {
        for (let [i, name] of ['a', 'b', 'c'].entries()) {
            w(J('p', name), crypto.randomBytes(20000 + i * 1000))
        }
        return [J('p', 'a'), J('p', 'b'), J('p', 'c')]
    }

    let merge = (fps, fpOut) => run(fsMergeFiles(fps, fpOut, { fs: makeCapFs() }))

    it(`輸出為任一切片(同一字串、相對路徑、經目錄連結、Windows大小寫): 拒收固定訊息, 各切片逐位元組不變, 無新增項目(規則2)`, async function() {
        let J = box()
        let fps = fill(J)
        makeLink(J('p'), J('alias'))
        let b0 = treeBytes(J())
        let outs = [fps[0], fps[1], fps[2], path.relative(process.cwd(), fps[1]), J('alias', 'c')]
        if (process.platform === 'win32') {
            outs.push(J('p', 'B'))
        }
        for (let out of outs) {
            assert.deepStrictEqual(await merge(fps, out), rejected(MSG), out)
            assert.deepStrictEqual(treeBytes(J()), b0, out)
        }
    })

    it(`輸出為切片之硬連結: 拒收, 切片與該連結皆不變(規則2)`, async function() {
        let J = box()
        let fps = fill(J)
        fs.mkdirSync(J('q'))
        fs.linkSync(fps[1], J('q', 'hl'))
        let b0 = treeBytes(J())
        assert.deepStrictEqual(await merge(fps, J('q', 'hl')), rejected(MSG))
        assert.deepStrictEqual(treeBytes(J()), b0)
        assert.strictEqual(inoOf(J('q', 'hl')), inoOf(fps[1]))
    })

    it(`輸出尚不存在而列為切片(同一字串、相對路徑、經目錄連結、Windows大小寫): 拒收, 不建立輸出、不刪除任何切片(規則2)`, async function() {
        let J = box()
        let fps = fill(J)
        makeLink(J('p'), J('alias'))
        let b0 = treeBytes(J())
        let pairs = [
            [J('p', 'new'), J('p', 'new')],
            [path.relative(process.cwd(), J('p', 'new')), J('p', 'new')],
            [J('alias', 'new'), J('p', 'new')],
        ]
        if (process.platform === 'win32') {
            pairs.push([J('p', 'NEW'), J('p', 'new')])
        }
        for (let [part, out] of pairs) {
            assert.deepStrictEqual(await merge([fps[0], part], out), rejected(MSG), part)
            assert.deepStrictEqual(treeBytes(J()), b0, part)
        }
        assert.deepStrictEqual(await merge([fps[0], J('nofd', 'new')], J('nofd', 'new')), rejected(MSG))
        assert.deepStrictEqual(treeBytes(J()), b0, '上層不存在而字串相同者亦不建立資料夾')
    })

    it(`輸出與其上層皆尚不存在而以不同寫法列為切片(相對路徑、'.'段、連續分隔字元、Windows之'/'與上層大小寫): 拒收, 不建立輸出、不刪除任何切片(規則2)`, async function() {
        let J = box()
        let fps = fill(J)
        let out = J('nofd', 'sub', 'new')
        let sep = path.sep
        let parts = [path.relative(process.cwd(), out), `${J('nofd')}${sep}.${sep}sub${sep}new`, `${J('nofd')}${sep}${sep}sub${sep}new`]
        if (process.platform === 'win32') {
            parts.push(out.replaceAll('\\', '/'), J('NOFD', 'SUB', 'new'))
        }
        let b0 = treeBytes(J('p'))
        for (let part of parts) {
            fs.rmSync(J('nofd'), { recursive: true, force: true })
            assert.deepStrictEqual(await merge([fps[0], fps[1], part], out), rejected(MSG), part)
            assert.strictEqual(fs.existsSync(out), false, part)
            assert.deepStrictEqual(treeBytes(J('p')), b0, part)
        }
    })

    it(`輸出為Windows具名管道: 不取其狀態(只連線一次), 照常合併(規則3)`, async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let J = box()
        let fps = fill(J)
        let want = Buffer.concat(fps.map((v) => fs.readFileSync(v)))
        let got = []
        let nConn = 0
        let done = null
        let pmEnd = new Promise((resolve) => {
            done = resolve
        })
        let server = net.createServer((sock) => {
            nConn++
            sock.on('data', (b) => got.push(b))
            sock.on('error', done)
            sock.on('close', done)
        })
        let name = `\\\\.\\pipe\\wsemi-test-merge-${process.pid}`
        await new Promise((resolve) => server.listen(name, resolve))
        try {
            let r = await merge(fps, name)
            assert.strictEqual(r.state, 'resolved', String(r.value))
            await pmEnd
        }
        finally {
            await new Promise((resolve) => server.close(resolve))
        }
        assert.strictEqual(nConn, 1)
        assert.deepStrictEqual(Buffer.concat(got), want)
    })

    it(`合併途中判定出錯(輸出建立後屬性不可讀)視為無法判定, 照常合併(規則3)`, async function() {
        let m = makeMemFs(path.posix, { files: { '/r/a': 'A', '/r/b': 'B' } })
        let made = false
        let fsx = {
            ...m.fs,
            createWriteStream: (fp, o) => {
                made = true
                return m.fs.createWriteStream(fp, o)
            },
            statSync: (v, o) => {
                if (made && v === '/r/out') {
                    throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
                }
                return m.fs.statSync(v, o)
            },
        }
        let r = await run(fsMergeFilesCore(['/r/a', '/r/b'], '/r/out', { fs: fsx, path: path.posix }))
        assert.strictEqual(r.state, 'resolved', String(r.value))
        assert.strictEqual(m.read('/r/out'), 'AB')
    })

    it(`輸出尚不存在、切片名稱相同但在他夾: 非同一目錄項, 沿原行為(切片不存在之訊息)(規則2)`, async function() {
        let J = box()
        let fps = fill(J)
        fs.mkdirSync(J('q'))
        let r = await merge([fps[0], J('q', 'new')], J('p', 'new'))
        assert.deepStrictEqual(r, rejected('invalid fpsIn[1]: must be an existing file'))
    })

    it(`合併途中某切片即輸出本身(輸出建立後才成為別名): 同訊息中止, 不讀輸出; 已併入之切片保留於輸出(規則2)`, async function() {
        let J = box()
        let fps = fill(J)
        let out = J('p', 'out')
        let alias = J('q', 'alias')
        let cap = makeCapFs()
        let to = (fp) => (fp === alias && fs.existsSync(out) ? out : fp)
        let fsx = {
            ...cap,
            statSync: (fp, o) => cap.statSync(to(fp), o),
            lstatSync: (fp, o) => cap.lstatSync(to(fp), o),
            createReadStream: (fp, o) => cap.createReadStream(to(fp), o),
        }
        let a = fs.readFileSync(fps[0])
        assert.deepStrictEqual(await run(fsMergeFilesCore([fps[0], alias], out, { fs: fsx })), rejected(MSG))
        assert.deepStrictEqual(fs.readFileSync(out), a)
    })

    it(`輸出為既有之非切片檔照常覆寫, 切片合併後刪除(規則3)`, async function() {
        let J = box()
        let fps = fill(J)
        let want = Buffer.concat(fps.map((v) => fs.readFileSync(v)))
        w(J('p', 'out'), 'OLD')
        let r = await merge(fps, J('p', 'out'))
        assert.strictEqual(r.state, 'resolved')
        assert.deepStrictEqual(fs.readFileSync(J('p', 'out')), want)
        assert.deepStrictEqual(Object.keys(treeBytes(J('p'))), ['out'])
    })

    it(`記憶體fs(posix與win32語意): 輸出為切片(含符號連結)拒收且零操作; 取不到ino者只擋字串相同(規則2、3)`, async function() {
        for (let [p, R] of [[path.posix, '/r/'], [path.win32, 'C:\\r\\']]) {
            let fp = (s) => R + s
            let m = makeMemFs(p, { files: { [fp('a')]: 'A', [fp('b')]: 'B' }, links: { [fp('l')]: fp('b') } })
            for (let out of [fp('a'), fp('b'), fp('l')]) {
                assert.deepStrictEqual(await run(fsMergeFilesCore([fp('a'), fp('b')], out, { fs: m.fs, path: p })), rejected(MSG), out)
                assert.deepStrictEqual(m.ops, [], out)
            }
            let cut = (s) => ({ ...s, ino: 0 })
            let fsx = { ...m.fs, statSync: (v, o) => cut(m.fs.statSync(v, o)), lstatSync: (v, o) => cut(m.fs.lstatSync(v, o)) }
            assert.deepStrictEqual(await run(fsMergeFilesCore([fp('a'), fp('b')], fp('a'), { fs: fsx, path: p })), rejected(MSG))
            assert.deepStrictEqual(m.ops, [])
            assert.strictEqual((await run(fsMergeFilesCore([fp('a')], fp('c'), { fs: fsx, path: p }))).state, 'resolved') //不同路徑且取不到ino: 照常合併
        }
    })

    it(`記憶體fs posix: 名稱僅大小寫不同、或反斜線為檔名字元者為不同目錄項, 沿原行為(規則2)`, async function() {
        for (let [part, out] of [['/r/NEW', '/r/new'], ['/r/new', '/r/q\\new']]) {
            let m = makeMemFs(path.posix, { files: { '/r/a': 'A' } })
            let r = await run(fsMergeFilesCore(['/r/a', part], out, { fs: m.fs, path: path.posix }))
            assert.deepStrictEqual(r, rejected('invalid fpsIn[1]: must be an existing file'), out)
        }
    })

    it(`記憶體fs win32: 名稱之大小寫比對同NTFS(含依詞尾變化之字母): 同一尚不存在目錄項拒收零操作(規則2)`, async function() {
        let m = makeMemFs(path.win32, { files: { 'C:\\r\\a': 'A' } })
        assert.deepStrictEqual(await run(fsMergeFilesCore(['C:\\r\\a', 'C:\\r\\ασ'], 'C:\\r\\ΑΣ', { fs: m.fs, path: path.win32 })), rejected(MSG))
        assert.deepStrictEqual(m.ops, [])
    })

    it(`記憶體fs win32: 磁碟代號相對('C:new')與名稱大小寫不同之同一尚不存在目錄項: 拒收零操作(規則2)`, async function() {
        let m = makeMemFs(path.win32, { files: { 'C:\\r\\a': 'A' } })
        let cwd = path.win32.resolve('C:')
        let m2 = makeMemFs(path.win32, { files: { 'C:\\r\\a': 'A' }, dirs: [cwd] })
        assert.deepStrictEqual(await run(fsMergeFilesCore(['C:\\r\\a', 'C:\\r\\NEW'], 'C:\\r\\new', { fs: m.fs, path: path.win32 })), rejected(MSG))
        assert.deepStrictEqual(m.ops, [])
        //輸出以分隔字元結尾者於入口先以R-FS-PROTECTED-01拒收(不查狀態; ws765d起, 原經上句之同一目錄項判定以MSG拒收; c774起訊息為'invalid fpOut: must be a file path'), 同為零操作
        assert.deepStrictEqual(await run(fsMergeFilesCore(['C:\\r\\a', 'C:\\r\\NEW'], 'C:\\r\\new\\', { fs: m.fs, path: path.win32 })), rejected('invalid fpOut: must be a file path'))
        assert.deepStrictEqual(m.ops, [])
        assert.deepStrictEqual(await run(fsMergeFilesCore(['C:\\r\\a', 'C:new'], 'C:NEW', { fs: m2.fs, path: path.win32 })), rejected(MSG))
        assert.deepStrictEqual(await run(fsMergeFilesCore(['C:\\r\\a', path.win32.join(cwd, 'new')], 'C:NEW', { fs: m2.fs, path: path.win32 })), rejected(MSG))
        assert.deepStrictEqual(m2.ops, [])
    })

    it(`判定輸出時讀取出錯: reject固定詞彙加錯誤碼, 不開啟輸出(規則3)`, async function() {
        let m = makeMemFs(path.posix, { files: { '/r/a': 'A', '/r/out': 'O' } })
        let fsx = {
            ...m.fs,
            statSync: (fp, o) => {
                if (fp === '/r/out') {
                    throw Object.assign(new Error('EPERM: /r/out'), { code: 'EPERM' })
                }
                return m.fs.statSync(fp, o)
            },
        }
        assert.deepStrictEqual(await run(fsMergeFilesCore(['/r/a'], '/r/out', { fs: fsx, path: path.posix })), rejected('operation failed (code EPERM)'))
        assert.deepStrictEqual(m.ops, [])
    })

})
