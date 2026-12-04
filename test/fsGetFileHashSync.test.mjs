import assert from 'assert'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import fsGetFileHashSync from '../src/fsGetFileHashSync.mjs'
import fsGetFileHashSyncCore from '../src/fsGetFileHashSyncCore.mjs'
import fsGetFileHash from '../src/fsGetFileHash.mjs'


describe(`fsGetFileHashSync (排程第895項B7)`, function() {

    let fd = './test/_tmp/fsGetFileHashSync'
    let fp = `${fd}/a.txt`
    let big = `${fd}/big.bin`
    let sha = (type, b) => crypto.createHash(type).update(b).digest('hex')
    let bigBuf = null

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(`${fd}/sub`, { recursive: true })
        fs.writeFileSync(fp, 'xyz', 'utf8')
        bigBuf = Buffer.alloc(3 * 1024 * 1024 + 17)
        for (let i = 0; i < bigBuf.length; i++) {
            bigBuf[i] = (i * 31 + (i >> 12)) & 255
        }
        fs.writeFileSync(big, bigBuf)
        fs.writeFileSync(`${fd}/empty`, '')
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    it(`should return the same hash as the async version, reading large files in chunks`, async function() {
        assert.strict.deepStrictEqual(fsGetFileHashSync(fp), sha('sha512', 'xyz'))
        assert.strict.deepStrictEqual(fsGetFileHashSync(fp, { type: 'sha256' }), '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282')
        for (let f of [fp, big, `${fd}/empty`]) {
            assert.strict.deepStrictEqual(fsGetFileHashSync(f, { type: 'sha256' }), await fsGetFileHash(f, { type: 'sha256' }), f)
        }
        assert.strict.deepStrictEqual(fsGetFileHashSync(big, { type: 'sha1' }), sha('sha1', bigBuf))
    })

    it(`should throw the same messages as the async version`, function() {
        for (let v of ['', null, 1]) {
            assert.throws(() => fsGetFileHashSync(v), { message: 'invalid fp: must be a non-empty string' })
        }
        assert.throws(() => fsGetFileHashSync('a\0b'), { message: 'invalid fp: must not contain a NUL character' })
        assert.throws(() => fsGetFileHashSync(`${fd}/none`), { message: 'invalid fp: must be an existing file' })
        assert.throws(() => fsGetFileHashSync(`${fd}/sub`), { message: 'invalid fp: must be an existing file' })
        for (let type of ['xxhash64', 'nope', '', 1]) {
            assert.throws(() => fsGetFileHashSync(fp, { type }), { message: 'invalid opt.type: must be one of crypto.getHashes()' }, String(type))
        }
        assert.throws(() => fsGetFileHashSyncCore(fp, {}), { message: 'invalid opt.fs: must be an object providing statSync, lstatSync, openSync, readSync, closeSync' })
        assert.throws(() => fsGetFileHashSyncCore(fp, { fs }), { message: 'invalid opt.crypto: must be an object providing createHash' })
    })

    //連結政策同非同步版: 只認一般檔案本身
    it(`should not follow a link to a file`, function() {
        let lk = path.resolve(fd, 'lk')
        try {
            fs.symlinkSync(path.resolve(fp), lk, 'file')
        }
        catch (e) {
            this.skip() //無建立檔案符號連結之權限
        }
        assert.throws(() => fsGetFileHashSync(lk), { message: 'invalid fp: must be an existing file' })
    })

    //無建立檔案符號連結之權限時以注入之lstatSync驗: 最後一段為連結者不開檔
    it(`should refuse a path whose lstat is a link, without opening it (injected fs)`, function() {
        let opened = 0
        let linkStat = { isFile: () => false, isDirectory: () => false, isSymbolicLink: () => true }
        let fakeFs = { statSync: fs.statSync, lstatSync: () => linkStat, openSync: () => ++opened, readSync: () => 0, closeSync: () => {} }
        assert.throws(() => fsGetFileHashSyncCore(fp, { fs: fakeFs, crypto }), { message: 'invalid fp: must be an existing file' })
        assert.strict.deepStrictEqual(opened, 0)
    })

    //原生錯誤改固定詞彙, 不帶路徑; fd關閉
    it(`should sanitize native errors and close the file descriptor`, function() {
        let closed = 0
        let fakeFs = {
            statSync: fs.statSync,
            lstatSync: fs.lstatSync,
            openSync: fs.openSync,
            readSync: () => {
                let e = new Error(`EIO: i/o error, read '${fp}'`)
                e.code = 'EIO'
                throw e
            },
            closeSync: (h) => {
                closed++
                fs.closeSync(h)
            },
        }
        assert.throws(() => fsGetFileHashSyncCore(fp, { fs: fakeFs, crypto }), (e) => e.message === 'operation failed (code EIO)' && e.code === 'EIO')
        assert.strict.deepStrictEqual(closed, 1)
        fakeFs.readSync = () => -1
        assert.throws(() => fsGetFileHashSyncCore(fp, { fs: fakeFs, crypto }), /readSync returning the number of bytes read/)
        assert.strict.deepStrictEqual(closed, 2)
    })

})
