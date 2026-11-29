import fs from 'fs'
import net from 'net'
import http from 'http'
import path from 'path'
import assert from 'assert'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { fileURLToPath } from 'url'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsDownloadFile from '../src/fsDownloadFile.mjs'
import fsDownloadFileCore from '../src/fsDownloadFileCore.mjs'
import fsWriteText from '../src/fsWriteText.mjs'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsMergeFiles from '../src/fsMergeFiles.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'

let __dirname = path.dirname(fileURLToPath(import.meta.url))


//規格: fsCopyFileCore、fsDownloadFileCore之JSDoc; 規則帳本R-FS-HARDLINK-01(單一路徑寫入): 目標為他檔之硬連結者先移除該名稱再寫; 下載之固定名暫存檔既存(殘留、連結、硬連結)者先移除該名稱再以排他方式建立, 不經連結寫到他檔
describe(`單一路徑寫入不經連結改到他檔(R-FS-HARDLINK-01)`, function() {

    let root = path.join(__dirname, '_tmp', 'fsSingleWriteLink')
    let n = 0
    let mk = () => {
        n++
        let d = path.join(root, `c${n}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    let rmRoot = () => {
        let rr = path.resolve(root)
        assert.ok(rr.endsWith(`${path.sep}test${path.sep}_tmp${path.sep}fsSingleWriteLink`))
        fs.rmSync(rr, { recursive: true, force: true })
        assert.ok(!fs.existsSync(rr))
    }
    before(rmRoot)
    after(rmRoot)

    describe(`fsCopyFile: 目標為他檔之硬連結`, function() {

        for (let useSync of [true, false]) {

            it(`useSync=${useSync}: should write a new file at the target and leave the other hard link (victim) unchanged`, async function() {
                let d = mk()
                let src = path.join(d, 'src.txt')
                let victim = path.join(d, 'victim.txt')
                let tar = path.join(d, 'tar.txt')
                fs.writeFileSync(src, 'NEW')
                fs.writeFileSync(victim, 'VICTIM')
                fs.linkSync(victim, tar)
                assert.strict.strictEqual(fs.statSync(victim).nlink, 2) //前提
                let r = await fsCopyFile(src, tar, { useSync })
                assert.ok(r.success, String(r.error))
                assert.strict.strictEqual(fs.readFileSync(tar, 'utf8'), 'NEW')
                assert.strict.strictEqual(fs.readFileSync(victim, 'utf8'), 'VICTIM')
                assert.strict.strictEqual(fs.statSync(victim).nlink, 1)
                assert.strict.strictEqual(fs.statSync(tar).nlink, 1)
            })

            it(`useSync=${useSync}: should not write when the target is a hard link of the source itself (same file, unchanged)`, async function() {
                let d = mk()
                let src = path.join(d, 'src.txt')
                let tar = path.join(d, 'tar.txt')
                fs.writeFileSync(src, 'SRC')
                fs.linkSync(src, tar)
                let r = await fsCopyFile(src, tar, { useSync })
                assert.ok(r.success, String(r.error))
                assert.strict.strictEqual(fs.statSync(src).nlink, 2) //未移除
                assert.strict.strictEqual(fs.readFileSync(src, 'utf8'), 'SRC')
            })

            it(`useSync=${useSync}: should overwrite in place a target whose link count is 1 (control)`, async function() {
                let d = mk()
                let src = path.join(d, 'src.txt')
                let tar = path.join(d, 'tar.txt')
                fs.writeFileSync(src, 'NEW')
                fs.writeFileSync(tar, 'OLD')
                let ino = fs.statSync(tar, { bigint: true }).ino
                let r = await fsCopyFile(src, tar, { useSync })
                assert.ok(r.success, String(r.error))
                assert.strict.strictEqual(fs.readFileSync(tar, 'utf8'), 'NEW')
                assert.strict.strictEqual(fs.statSync(tar, { bigint: true }).ino, ino) //就地覆寫
            })

            it(`useSync=${useSync} (memory fs): should return the deps message for unlinkSync and write nothing when the target is a hard link and unlinkSync is missing`, async function() {
                let m = makeMemFs(path.posix, { files: { '/w/src.txt': 'NEW', '/w/victim.txt': 'VICTIM' }, hardLinks: { '/w/tar.txt': '/w/victim.txt' } })
                let fsNo = { ...m.fs }
                delete fsNo.unlinkSync
                let r = await fsCopyFileCore('/w/src.txt', '/w/tar.txt', { fs: fsNo, path: path.posix, useSync })
                assert.strict.strictEqual(r.error, 'invalid opt.fs: must be an object providing unlinkSync')
                assert.strict.strictEqual(m.read('/w/victim.txt'), 'VICTIM')
                assert.strict.strictEqual(m.read('/w/tar.txt'), 'VICTIM')
            })

            it(`useSync=${useSync} (memory fs): should unlink then write, leaving the victim unchanged`, async function() {
                let m = makeMemFs(path.posix, { files: { '/w/src.txt': 'NEW', '/w/victim.txt': 'VICTIM' }, hardLinks: { '/w/tar.txt': '/w/victim.txt' } })
                let r = await fsCopyFileCore('/w/src.txt', '/w/tar.txt', { fs: m.fs, path: path.posix, useSync })
                assert.ok(r.success, String(r.error))
                assert.strict.strictEqual(m.read('/w/victim.txt'), 'VICTIM')
                assert.strict.strictEqual(m.read('/w/tar.txt'), 'NEW')
                assert.ok(m.ops.indexOf('unlink /w/tar.txt') < m.ops.indexOf('write /w/tar.txt'))
            })

        }

    })

    describe(`fsWriteText、fsWriteTextAtomic(退回覆寫)、fsMergeFiles: 目標為他檔之硬連結(ws725b)`, function() {

        it(`fsWriteText should write a new file at the target and leave the other hard link (victim) unchanged`, function() {
            let d = mk()
            let victim = path.join(d, 'victim.txt')
            let tar = path.join(d, 'tar.txt')
            fs.writeFileSync(victim, 'VICTIM')
            fs.linkSync(victim, tar)
            assert.strict.strictEqual(fs.statSync(victim).nlink, 2) //前提
            let r = fsWriteText(tar, 'NEW')
            assert.strict.strictEqual(r.success, tar, String(r.error))
            assert.strict.strictEqual(fs.readFileSync(tar, 'utf8'), 'NEW')
            assert.strict.strictEqual(fs.readFileSync(victim, 'utf8'), 'VICTIM')
            assert.strict.strictEqual(fs.statSync(victim).nlink, 1)
        })

        it(`fsWriteText should overwrite in place a target whose link count is 1 (control)`, function() {
            let d = mk()
            let tar = path.join(d, 'tar.txt')
            fs.writeFileSync(tar, 'OLD')
            let ino = fs.statSync(tar, { bigint: true }).ino
            let r = fsWriteText(tar, 'NEW')
            assert.strict.strictEqual(r.success, tar)
            assert.strict.strictEqual(fs.readFileSync(tar, 'utf8'), 'NEW')
            assert.strict.strictEqual(fs.statSync(tar, { bigint: true }).ino, ino)
        })

        it(`fsWriteTextCore (memory fs) should unlink then write, and return the deps message without writing when unlinkSync is missing`, function() {
            let m = makeMemFs(path.posix, { files: { '/w/victim.txt': 'VICTIM' }, hardLinks: { '/w/tar.txt': '/w/victim.txt' } })
            let fsNo = { ...m.fs }
            delete fsNo.unlinkSync
            let r0 = fsWriteTextCore('/w/tar.txt', 'NEW', { fs: fsNo, path: path.posix })
            assert.strict.strictEqual(r0.error, 'invalid opt.fs: must be an object providing unlinkSync')
            assert.strict.strictEqual(m.read('/w/victim.txt'), 'VICTIM')
            assert.strict.strictEqual(m.read('/w/tar.txt'), 'VICTIM')
            let r = fsWriteTextCore('/w/tar.txt', 'NEW', { fs: m.fs, path: path.posix })
            assert.strict.strictEqual(r.success, '/w/tar.txt')
            assert.strict.strictEqual(m.read('/w/victim.txt'), 'VICTIM')
            assert.strict.strictEqual(m.read('/w/tar.txt'), 'NEW')
            assert.ok(m.ops.indexOf('unlink /w/tar.txt') < m.ops.indexOf('write /w/tar.txt'))
        })

        it(`fsWriteTextCore (memory fs) should still write through a target that is a symbolic link (unchanged)`, function() {
            let m = makeMemFs(path.posix, { files: { '/w/victim.txt': 'VICTIM' }, links: { '/w/tar.txt': '/w/victim.txt' } })
            let r = fsWriteTextCore('/w/tar.txt', 'NEW', { fs: m.fs, path: path.posix })
            assert.strict.strictEqual(r.success, '/w/tar.txt')
            assert.strict.strictEqual(m.read('/w/victim.txt'), 'NEW')
            assert.ok(m.isLink('/w/tar.txt'))
        })

        it(`fsWriteTextAtomic should leave the other hard link unchanged on the normal path (rename replaces the entry; control)`, function() {
            let d = mk()
            let victim = path.join(d, 'victim.txt')
            let tar = path.join(d, 'tar.txt')
            fs.writeFileSync(victim, 'VICTIM')
            fs.linkSync(victim, tar)
            let r = fsWriteTextAtomic(tar, 'NEW')
            assert.strict.strictEqual(r.success, tar, String(r.error))
            assert.strict.strictEqual(fs.readFileSync(tar, 'utf8'), 'NEW')
            assert.strict.strictEqual(fs.readFileSync(victim, 'utf8'), 'VICTIM')
        })

        //busyRename, 記憶體fs之renameSync恆回占用類錯誤(EBUSY), 使fsWriteTextAtomicCore走退回覆寫
        let busyRename = (m) => ({
            ...m.fs,
            renameSync: () => {
                throw Object.assign(new Error('busy'), { code: 'EBUSY' })
            },
        })

        it(`fsWriteTextAtomicCore fallbackOverwrite should unlink a hard-linked target before overwriting in place (victim unchanged)`, function() {
            let m = makeMemFs(path.posix, { files: { '/w/victim.txt': 'VICTIM' }, hardLinks: { '/w/tar.txt': '/w/victim.txt' } })
            let r = fsWriteTextAtomicCore('/w/tar.txt', 'NEW', { fs: busyRename(m), path: path.posix, retries: 0, fallbackOverwrite: true })
            assert.strict.strictEqual(r.success, '/w/tar.txt', String(r.error))
            assert.strict.strictEqual(r.overwritten, true)
            assert.strict.strictEqual(m.read('/w/victim.txt'), 'VICTIM')
            assert.strict.strictEqual(m.read('/w/tar.txt'), 'NEW')
        })

        it(`fsWriteTextAtomicCore fallbackOverwrite should return the deps message without overwriting when lstatSync is missing`, function() {
            let m = makeMemFs(path.posix, { files: { '/w/victim.txt': 'VICTIM' }, hardLinks: { '/w/tar.txt': '/w/victim.txt' } })
            let fsx = busyRename(m)
            delete fsx.lstatSync
            let r = fsWriteTextAtomicCore('/w/tar.txt', 'NEW', { fs: fsx, path: path.posix, retries: 0, fallbackOverwrite: true })
            assert.ok(r.error, 'must fail')
            assert.ok(String(r.error).includes('invalid opt.fs: must be an object providing lstatSync'), String(r.error))
            assert.strict.strictEqual(m.read('/w/victim.txt'), 'VICTIM')
            assert.strict.strictEqual(m.read('/w/tar.txt'), 'VICTIM')
        })

        it(`fsMergeFiles should write the merged content to a new output file and leave the other hard link of the output unchanged`, async function() {
            let d = mk()
            let p1 = path.join(d, 'p1')
            let p2 = path.join(d, 'p2')
            let victim = path.join(d, 'victim.txt')
            let out = path.join(d, 'out.bin')
            fs.writeFileSync(p1, 'A')
            fs.writeFileSync(p2, 'B')
            fs.writeFileSync(victim, 'VICTIM')
            fs.linkSync(victim, out)
            await fsMergeFiles([p1, p2], out)
            assert.strict.strictEqual(fs.readFileSync(out, 'utf8'), 'AB')
            assert.strict.strictEqual(fs.readFileSync(victim, 'utf8'), 'VICTIM')
            assert.strict.strictEqual(fs.statSync(victim).nlink, 1)
        })

        it(`fsWriteText to a Windows named pipe path should not take its status first (the pipe sees one connection with the data)`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //具名管道路徑只存在於Windows
            }
            let p = `\\\\.\\pipe\\wsemi-fsSingleWriteLink-${process.pid}`
            let conns = 0
            let data = ''
            let ended = null
            let pmEnd = new Promise((resolve) => {
                ended = resolve
            })
            let srv = net.createServer((c) => {
                conns++
                c.on('data', (b) => {
                    data += b.toString()
                })
                c.on('end', () => {
                    if (data !== '') {
                        ended()
                    }
                })
                c.on('error', () => {})
            })
            await new Promise((resolve) => srv.listen(p, resolve))
            try {
                fsWriteText(p, 'X')
                let guard = null
                await Promise.race([pmEnd, new Promise((resolve) => {
                    guard = setTimeout(resolve, 10000)
                })])
                clearTimeout(guard)
                await new Promise((resolve) => setTimeout(resolve, 200)) //否定斷言之觀察窗: 其後無第二個連線
                assert.strict.strictEqual(data, 'X')
                assert.strict.strictEqual(conns, 1)
            }
            finally {
                await new Promise((resolve) => srv.close(resolve))
            }
        })

        it(`fsMergeFilesCore (memory fs) should still write through an output that is a symbolic link (unchanged)`, async function() {
            let m = makeMemFs(path.posix, { files: { '/w/p1': 'A', '/w/p2': 'B', '/w/victim.txt': 'VICTIM' }, links: { '/w/out.bin': '/w/victim.txt' } })
            await fsMergeFilesCore(['/w/p1', '/w/p2'], '/w/out.bin', { fs: m.fs, path: path.posix })
            assert.strict.strictEqual(m.read('/w/victim.txt'), 'AB')
        })

    })

    describe(`fsDownloadFile: 固定名暫存檔既存`, function() {

        let server = null
        let url = ''
        before(async function() {
            server = http.createServer((req, res) => {
                res.writeHead(200, { 'content-type': 'application/octet-stream' })
                res.end('DOWNLOADED')
            })
            await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)) //作業系統配發埠, 不連外部服務
            url = `http://127.0.0.1:${server.address().port}/f`
        })
        after(async function() {
            server.closeAllConnections() //未讀完回應之連線(相依無效之案)不使close懸置
            await new Promise((resolve) => server.close(resolve))
        })

        it(`should not write through a temp name that is a hard link of another file (victim unchanged)`, async function() {
            let d = mk()
            let fpOut = path.join(d, 'out.bin')
            let victim = path.join(d, 'victim.txt')
            fs.writeFileSync(victim, 'VICTIM')
            fs.linkSync(victim, `${fpOut}.download`)
            let r = await fsDownloadFile(url, fpOut)
            assert.strict.strictEqual(r, fpOut)
            assert.strict.strictEqual(fs.readFileSync(fpOut, 'utf8'), 'DOWNLOADED')
            assert.strict.strictEqual(fs.readFileSync(victim, 'utf8'), 'VICTIM')
            assert.strict.strictEqual(fs.statSync(victim).nlink, 1)
            assert.ok(!fs.existsSync(`${fpOut}.download`))
        })

        it(`should replace a leftover temp file of a previous interrupted download`, async function() {
            let d = mk()
            let fpOut = path.join(d, 'out.bin')
            fs.writeFileSync(`${fpOut}.download`, 'PARTIAL')
            let r = await fsDownloadFile(url, fpOut)
            assert.strict.strictEqual(r, fpOut)
            assert.strict.strictEqual(fs.readFileSync(fpOut, 'utf8'), 'DOWNLOADED')
            assert.ok(!fs.existsSync(`${fpOut}.download`))
        })

        it(`should reject and leave the folder untouched when the temp name is a folder`, async function() {
            let d = mk()
            let fpOut = path.join(d, 'out.bin')
            fs.mkdirSync(`${fpOut}.download`)
            fs.writeFileSync(path.join(`${fpOut}.download`, 'keep.txt'), 'K')
            let err = await fsDownloadFile(url, fpOut).then(() => null, (e) => e)
            assert.ok(typeof err === 'string' && err.startsWith('failed to download: '), String(err))
            assert.strict.strictEqual(fs.readFileSync(path.join(`${fpOut}.download`, 'keep.txt'), 'utf8'), 'K')
            assert.ok(!fs.existsSync(fpOut))
        })

        it(`should create the temp file exclusively: a hard link re-created at the temp name right after its removal (another process) makes it reject, victim unchanged`, async function() {
            let d = mk()
            let fpOut = path.join(d, 'out.bin')
            let victim = path.join(d, 'victim.txt')
            fs.writeFileSync(victim, 'VICTIM')
            fs.linkSync(victim, `${fpOut}.download`)
            let n = 0
            let fsx = {
                ...fs,
                unlinkSync: (fp) => {
                    fs.unlinkSync(fp)
                    n++
                    if (n === 1) {
                        fs.linkSync(victim, fp) //移除後、建立前被他行程再建為硬連結
                    }
                },
            }
            let err = await fsDownloadFileCore(url, fpOut, { fs: fsx, Readable, pipeline }).then(() => null, (e) => e)
            assert.ok(typeof err === 'string' && err.startsWith('failed to download: '), String(err))
            assert.strict.strictEqual(fs.readFileSync(victim, 'utf8'), 'VICTIM')
            assert.ok(!fs.existsSync(fpOut))
        })

        it(`(memory fs) should remove a temp name that is a symbolic link to another file before writing (victim unchanged)`, async function() {
            let m = makeMemFs(path.posix, { files: { '/w/victim.txt': 'VICTIM' }, links: { '/w/out.bin.download': '/w/victim.txt' } })
            let r = await fsDownloadFileCore(url, '/w/out.bin', { fs: m.fs, Readable, pipeline, path: path.posix })
            assert.strict.strictEqual(r, '/w/out.bin')
            assert.strict.strictEqual(m.read('/w/victim.txt'), 'VICTIM')
            assert.strict.strictEqual(m.read('/w/out.bin'), 'DOWNLOADED')
            assert.ok(!m.isLink('/w/out.bin.download'))
            assert.ok(m.ops.indexOf('unlink /w/out.bin.download') < m.ops.indexOf('write /w/out.bin.download'))
        })

        it(`(memory fs) should reject the deps message when the temp name exists and unlinkSync is missing, writing nothing`, async function() {
            let m = makeMemFs(path.posix, { files: { '/w/victim.txt': 'VICTIM' }, hardLinks: { '/w/out.bin.download': '/w/victim.txt' } })
            let fsNo = { ...m.fs }
            delete fsNo.unlinkSync
            let err = await fsDownloadFileCore(url, '/w/out.bin', { fs: fsNo, Readable, pipeline, path: path.posix }).then(() => null, (e) => e)
            assert.strict.strictEqual(err, 'failed to download: invalid opt.fs: must be an object providing unlinkSync')
            assert.strict.strictEqual(m.read('/w/victim.txt'), 'VICTIM')
            assert.ok(!m.ops.some((o) => o.startsWith('write')))
        })

    })

})
