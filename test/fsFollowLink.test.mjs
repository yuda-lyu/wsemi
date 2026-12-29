import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import * as w from './tools/fsFollowLinkFns.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, makeMountLink, removeSandbox } from './tools/linkSandbox.mjs'
import { errShape, stateShape } from './tools/fsErrExpect.mjs'


//規格: 目標為連結時之選項
//  R-FS-ENTRYKIND-01 fsGetEntryKind之opt.followLink: 以所指判定, 懸空為'none', 其餘讀取錯誤照既有之錯誤通道, 不會得'link'
//  R-FS-ATOMIC-03 fsWriteTextAtomic、fsWriteBufferAtomic、fsRenameFileSafe之opt.followLink: 寫入其所指之檔而連結保留; 懸空者寫到其所指之位置; 循環、指向資料夾者拒收; 預設仍拒收連結
//  R-FS-ATOMIC-03 opt.name(檔案改名為opt.nameOld、opt.nameNew): 訊息所用之參數名稱, 不影響判定
//  R-FS-DELETE-LINK-01 fsDeleteFile之opt.deleteLink: 目標為連結時只移除連結本身, 不動其所指
//  連結以記憶體fs驗(posix語意, 不依平台與權限); 真實之junction於Windows驗, 真實之檔案符號連結於可建立者驗(無權限者略過)
let P = path.posix
let MSG_KIND = 'must be a file or not exist'


//mem, 記憶體fs: /real/a.txt為既有檔, /lk各為連結
let mem = () => makeMemFs(P, {
    files: { '/real/a.txt': 'old', '/src.txt': 'new' },
    dirs: ['/real', '/lk', '/real/sub'],
    links: {
        '/lk/file': '/real/a.txt',
        '/lk/rel': '../real/a.txt',
        '/lk/chain': '/lk/file',
        '/lk/gone': '/real/none.txt',
        '/lk/deep': '/nofd/x/none.txt',
        '/lk/dir': '/real/sub',
        '/lk/m1': '/lk/m2',
        '/lk/m2': '/lk/m1',
    },
})


describe('fsGetEntryKind opt.followLink', function() {

    let kind = (m, fp, opt = {}) => w.fsGetEntryKindCore(fp, { fs: m.fs, ...opt })

    //規格: 依目標判定; 懸空者為'none'; 循環照既有之錯誤通道
    for (let [fp, plain, follow] of [
        ['/real/a.txt', 'file', 'file'],
        ['/real/sub', 'folder', 'folder'],
        ['/real/none.txt', 'none', 'none'],
        ['/real/a.txt/x', 'none', 'none'],
        ['/lk/file', 'link', 'file'],
        ['/lk/rel', 'link', 'file'],
        ['/lk/chain', 'link', 'file'],
        ['/lk/dir', 'link', 'folder'],
        ['/lk/gone', 'link', 'none'],
    ]) {
        it(`should give ${plain} without the option and ${follow} with it for ${fp}`, function() {
            assert.deepEqual(kind(mem(), fp), { success: plain })
            assert.deepEqual(kind(mem(), fp, { followLink: true }), { success: follow })
        })
    }

    it('should return the error, not a kind, for links that point to each other and for other failures', function() {
        let bad = (code) => ({
            lstatSync: () => assert.fail('lstatSync must not be used'),
            statSync: () => {
                throw Object.assign(new Error('x'), { code })
            },
        })
        for (let code of ['ELOOP', 'EPERM', 'EACCES', 'ENAMETOOLONG']) {
            let r = w.fsGetEntryKindCore('/x', { fs: bad(code), followLink: true })
            assert.deepEqual([Object.keys(r), errShape(r.error)], [['error'], ['Error', `operation failed (code ${code})`, code]])
        }
        //規格: opt.tooLongAsNone於跟進連結時同樣有效, 只對過長者
        assert.deepEqual(w.fsGetEntryKindCore('/x', { fs: bad('ENAMETOOLONG'), followLink: true, tooLongAsNone: true }), { success: 'none' })
        assert.equal(w.fsGetEntryKindCore('/x', { fs: bad('EPERM'), followLink: true, tooLongAsNone: true }).error.code, 'EPERM')
    })

    it('should be enabled only by the boolean true', function() {
        for (let v of [undefined, null, false, 'true', 1, {}, [true]]) {
            assert.deepEqual(kind(mem(), '/lk/file', { followLink: v }), { success: 'link' })
        }
    })

    it('should give other for an entry that is neither a file nor a folder, and need only statSync', function() {
        let s = { isFile: () => false, isDirectory: () => false }
        assert.deepEqual(w.fsGetEntryKindCore('/fifo', { fs: { statSync: () => s }, followLink: true }), { success: 'other' })
        assert.throws(() => w.fsGetEntryKindCore('/fifo', { fs: { lstatSync: () => s }, followLink: true }), { message: 'invalid opt.fs: must be an object providing statSync' })
        assert.throws(() => w.fsGetEntryKindCore('/fifo', { fs: { statSync: () => s } }), { message: 'invalid opt.fs: must be an object providing lstatSync' })
    })

})


describe('opt.followLink of the atomic writes and the safe rename', function() {

    //calls, 三個函數以同一形式呼叫: (記憶體fs, 目標, opt) → 結果; 內容為'new'
    let calls = {
        fsWriteTextAtomic: (m, fp, opt) => w.fsWriteTextAtomicCore(fp, 'new', { fs: m.fs, path: P, ...opt }),
        fsWriteBufferAtomic: (m, fp, opt) => w.fsWriteBufferAtomicCore(fp, Buffer.from('new'), { fs: m.fs, path: P, ...opt }),
        fsRenameFileSafe: (m, fp, opt) => w.fsRenameFileSafeCore('/src.txt', fp, { fs: m.fs, path: P, overwrite: true, ...opt }),
    }
    let nm = { fsWriteTextAtomic: 'fp', fsWriteBufferAtomic: 'fp', fsRenameFileSafe: 'fpNew' }
    let tmps = (m) => m.ops.filter((o) => JSON.stringify(o).includes('.tmp'))

    for (let [name, call] of Object.entries(calls)) {

        //規格: 預設仍拒絕連結目標; 只有原始布林true才啟用
        it(`${name}: should refuse a link without the option, for every kind of link`, function() {
            for (let fp of ['/lk/file', '/lk/gone', '/lk/dir', '/lk/m1']) {
                for (let v of [undefined, false, 'true', 1]) {
                    let m = mem()
                    let r = call(m, fp, { followLink: v })
                    assert.deepEqual(errShape(r.error), stateShape(`invalid ${nm[name]}: ${MSG_KIND}`, 'EINVAL'))
                    assert.equal(m.read('/real/a.txt'), 'old')
                    assert.equal(m.isLink(fp), true)
                }
            }
        })

        //規格: 寫入其所指之檔, 連結本身保留, success仍為所給之路徑
        for (let fp of ['/lk/file', '/lk/rel', '/lk/chain']) {
            it(`${name}: should write the file behind ${fp} and keep the link`, function() {
                let m = mem()
                let r = call(m, fp, { followLink: true })
                assert.deepEqual(r, { success: name === 'fsRenameFileSafe' ? `done: ${fp}` : fp })
                assert.equal(m.read('/real/a.txt'), 'new')
                assert.equal(m.isLink(fp), true)
                if (name !== 'fsRenameFileSafe') {
                    assert.ok(tmps(m).length > 0)
                    assert.ok(tmps(m).every((o) => !JSON.stringify(o).includes('/lk/')), 'the temporary file must be next to the real file')
                }
            })
        }

        //規格: 懸空者寫到其所指之位置(同一般寫入), 連結保留, 不留暫存檔
        it(`${name}: should create the file a dangling link points to, also in a folder that does not exist yet`, function() {
            for (let [fp, real] of [['/lk/gone', '/real/none.txt'], ['/lk/deep', '/nofd/x/none.txt']]) {
                let m = mem()
                assert.equal(call(m, fp, { followLink: true }).error, undefined)
                assert.equal(m.read(real), 'new')
                assert.equal(m.isLink(fp), true)
            }
        })

        //規格: 循環為種類不合(EINVAL), 指向資料夾者EISDIR; 皆不寫入
        it(`${name}: should refuse links that point to each other or to a folder`, function() {
            for (let [fp, code] of [['/lk/m1', 'EINVAL'], ['/lk/dir', 'EISDIR']]) {
                let m = mem()
                let r = call(m, fp, { followLink: true })
                assert.deepEqual(errShape(r.error), stateShape(`invalid ${nm[name]}: ${MSG_KIND}`, code))
                assert.equal(m.isLink(fp), true)
                assert.deepEqual([m.read('/real/a.txt'), m.read('/src.txt')], ['old', 'new'])
                assert.deepEqual(tmps(m), [])
            }
        })

        //規格: 不是連結者與未給選項相同
        it(`${name}: should behave the same for a plain file, a new file and a folder`, function() {
            for (let fp of ['/real/a.txt', '/real/b.txt', '/n1/n2/b.txt', '/real/sub']) {
                let one = (opt) => {
                    let m = mem()
                    let r = call(m, fp, opt)
                    return [r.success, r.error === undefined ? null : errShape(r.error), m.read(fp)]
                }
                assert.deepEqual(one({ followLink: true }), one({}))
            }
        })

        //規格: 啟用時須由呼叫端提供解析連結之方法與path, 缺者為相依無效(R-FS-DEPS-01), 未啟用時不要求
        it(`${name}: should ask for realpathSync and readlinkSync, and a path object, only when enabled`, function() {
            for (let k of ['realpathSync', 'readlinkSync']) {
                let m = mem()
                m.fs = { ...m.fs, [k]: undefined }
                assert.match(call(m, '/lk/file', { followLink: true }).error, new RegExp(`^invalid opt\\.fs: must be an object providing .*${k}`))
                assert.equal(call(m, '/real/a.txt', {}).error, undefined)
            }
            let m = mem()
            assert.match(call(m, '/lk/file', { followLink: true, path: undefined }).error, /^invalid opt\.path: must be an object providing resolve, dirname, basename, join/)
        })

        //規格: 名稱與上層資料夾依所給之path判定(R-FS-WINNAME-01、R-FS-PARENT-01), 不依執行平台: posix語意下nul為一般名稱, 反斜線為檔名之一部分而非分隔字元
        it(`${name}: should judge the name and the parent folder by the given path, not by the platform`, function() {
            let one = (fp, real, opt) => {
                let m = makeMemFs(P, {
                    files: { '/src.txt': 'new' },
                    dirs: ['/real'],
                    links: { '/lk/toNul': '/real/nul', '/lk/toBack': '/real/a\\b.txt' },
                })
                assert.equal(call(m, fp, opt).error, undefined, fp)
                assert.equal(m.read(real), 'new', fp)
                assert.equal(m.has('/real/a'), false, fp)
            }
            one('/real/nul', '/real/nul', {})
            one('/real/a\\b.txt', '/real/a\\b.txt', {})
            one('/lk/toNul', '/real/nul', { followLink: true })
            one('/lk/toBack', '/real/a\\b.txt', { followLink: true })
        })

    }

    it('fsWriteTextAtomic: should not create the folder of a dangling link when createParent is false', function() {
        let m = mem()
        let r = calls.fsWriteTextAtomic(m, '/lk/deep', { followLink: true, createParent: false })
        assert.deepEqual(errShape(r.error), stateShape('invalid fp: must be in an existing folder', 'ENOENT'))
        assert.equal(m.has('/nofd'), false)
    })

    it('fsWriteTextAtomic: should check the name of the place a link points to', function() {
        //規格: 所指之位置同樣不得為Windows保留之名稱(R-FS-WINNAME-01)
        let W = path.win32
        let m = makeMemFs(W, { files: {}, dirs: ['C:\\d'], links: { 'C:\\d\\lk.txt': 'C:\\d\\nul' } })
        let r = w.fsWriteTextAtomicCore('C:\\d\\lk.txt', 'x', { fs: m.fs, path: W, followLink: true, name: 'fpOut' })
        assert.equal(r.error, 'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space')
        assert.equal(m.has('C:\\d\\nul'), false)
        let m2 = makeMemFs(W, { files: { 'C:\\s.txt': 's' }, dirs: ['C:\\d'], links: { 'C:\\d\\lk.txt': 'C:\\d\\nul' } })
        let r2 = w.fsRenameFileSafeCore('C:\\s.txt', 'C:\\d\\lk.txt', { fs: m2.fs, path: W, followLink: true, overwrite: true, nameNew: 'to' })
        assert.equal(r2.error, 'invalid to: must not contain a name that is reserved on Windows or ends with a dot or space')
        assert.equal(m2.read('C:\\s.txt'), 's')
    })

    //規格: 僅於opt.overwrite為true時有作用: 未同意取代者目標已存在即拒收
    it('fsRenameFileSafe: should not follow the link unless overwrite is true', function() {
        for (let fp of ['/lk/file', '/lk/gone']) {
            let m = mem()
            let r = w.fsRenameFileSafeCore('/src.txt', fp, { fs: m.fs, path: P, followLink: true })
            assert.deepEqual(errShape(r.error), stateShape('invalid fpNew: must not already exist', 'EEXIST'))
            assert.deepEqual([m.read('/src.txt'), m.read('/real/a.txt'), m.has('/real/none.txt')], ['new', 'old', false])
        }
    })

    //規格: 所指即fpOld者拒收(改名會使連結懸空後又接回, 內容不變而無意義)
    it('fsRenameFileSafe: should refuse a link that points to fpOld itself', function() {
        let m = mem()
        let r = w.fsRenameFileSafeCore('/real/a.txt', '/lk/file', { fs: m.fs, path: P, followLink: true, overwrite: true })
        assert.deepEqual(errShape(r.error), stateShape('invalid fpNew: must not be the same file as fpOld', 'EINVAL'))
        assert.equal(m.read('/real/a.txt'), 'old')
    })

    //規格: 經連結解出者不屬「同一目錄項之另一寫法」(只差大小寫之改名), 照同一檔拒收
    it('fsRenameFileSafe: should not treat a link to fpOld as a change of letter case', function() {
        let W = path.win32
        let m = makeMemFs(W, { files: { 'C:\\d\\a.txt': 'a' }, dirs: ['C:\\d', 'C:\\lk'], links: { 'C:\\lk\\l.txt': 'C:\\d\\a.txt' } })
        //不分大小寫: 記憶體fs區分大小寫, 故以包裝把A.TXT視為a.txt
        let f = Object.fromEntries(Object.entries(m.fs).map(([k, v]) => [k, typeof v !== 'function' ? v : (...a) => v(...a.map((x) => (typeof x === 'string' ? x.replace('A.TXT', 'a.txt') : x)))]))
        let r = w.fsRenameFileSafeCore('C:\\d\\A.TXT', 'C:\\lk\\l.txt', { fs: f, path: W, followLink: true, overwrite: true })
        assert.deepEqual(errShape(r.error), stateShape('invalid fpNew: must not be the same file as fpOld', 'EINVAL'))
        assert.equal(m.read('C:\\d\\a.txt'), 'a')
    })

    //規格: fpOld為連結者不受本鍵影響
    it('fsRenameFileSafe: should still refuse a link as fpOld', function() {
        let m = mem()
        let r = w.fsRenameFileSafeCore('/lk/file', '/real/c.txt', { fs: m.fs, path: P, followLink: true, overwrite: true })
        assert.deepEqual(errShape(r.error), stateShape('invalid fpOld: must be an existing file', 'EINVAL'))
        assert.equal(m.isLink('/lk/file'), true)
    })

    //規格: 覆蓋退路(opt.useBackupFallback)於所指之檔之資料夾進行, 連結保留, 舊檔不留下
    it('fsRenameFileSafe: should run the backup fallback next to the real file', function() {
        let m = mem()
        let n = 0
        let rename = m.fs.renameSync
        let named = []
        m.fs.renameSync = (a, b) => {
            n += 1
            if (n === 1) {
                throw Object.assign(new Error('x'), { code: 'EPERM' })
            }
            return rename(a, b)
        }
        let r = w.fsRenameFileSafeCore('/src.txt', '/lk/file', {
            fs: m.fs,
            path: P,
            followLink: true,
            overwrite: true,
            retries: 0,
            useBackupFallback: true,
            backupName: (fp) => {
                named.push(fp)
                return 'bak.txt'
            },
        })
        assert.deepEqual(r, { success: 'done: /lk/file' })
        assert.deepEqual(named, ['/real/a.txt'])
        assert.deepEqual([m.read('/real/a.txt'), m.isLink('/lk/file'), m.has('/real/bak.txt'), m.has('/src.txt')], ['new', true, false, false])
    })

})


describe('opt.name of the atomic writes and opt.nameOld, opt.nameNew of the safe rename', function() {

    let write = {
        fsWriteTextAtomic: (fp, opt, m = mem()) => w.fsWriteTextAtomicCore(fp, 'new', { fs: m.fs, path: P, ...opt }),
        fsWriteBufferAtomic: (fp, opt, m = mem()) => w.fsWriteBufferAtomicCore(fp, Buffer.from('new'), { fs: m.fs, path: P, ...opt }),
    }
    let msgOf = (r) => (typeof r.error === 'string' ? r.error : r.error.message)

    //規格: 只換訊息內之參數名稱; 每一種與路徑有關之訊息皆以所給之名稱呈現
    let rows = [
        ['', {}, 'must be a non-empty string'],
        ['a\0b', {}, 'must not contain a NUL character'],
        ['/real/', {}, 'must be a file path'],
        ['/real/sub', {}, MSG_KIND],
        ['/lk/m1', { followLink: true }, MSG_KIND],
        ['/none/a.txt', { createParent: false }, 'must be in an existing folder'],
    ]
    for (let [name, call] of Object.entries(write)) {
        it(`${name}: should use the given name in every message about the path`, function() {
            for (let [fp, opt, tail] of rows) {
                assert.equal(msgOf(call(fp, opt)), `invalid fp: ${tail}`)
                assert.equal(msgOf(call(fp, { ...opt, name: 'fpOut' })), `invalid fpOut: ${tail}`)
            }
        })
        it(`${name}: should use the given name when the target becomes a folder just before the rename`, function() {
            //規格: 就位前重判目標種類之訊息同樣以所給之名稱呈現
            let m = mem()
            let trace = (e) => {
                if (e.type === 'attempt' && e.step === 'commit') {
                    m.fs.mkdirSync('/real/late.txt')
                }
            }
            let r = call('/real/late.txt', { name: 'fpOut', onTrace: trace }, m)
            assert.deepEqual(errShape(r.error), stateShape(`invalid fpOut: ${MSG_KIND}`, 'EISDIR'))
        })
    }

    it('fsRenameFileSafe: should use the given names in every message about the two paths', function() {
        let call = (a, b, opt) => w.fsRenameFileSafeCore(a, b, { fs: mem().fs, path: P, ...opt })
        let names = { nameOld: 'from', nameNew: 'to' }
        for (let [a, b, opt, old, now] of [
            ['', '/x', {}, 'invalid fpOld: must be a non-empty string', 'invalid from: must be a non-empty string'],
            ['/src.txt', '', {}, 'invalid fpNew: must be a non-empty string', 'invalid to: must be a non-empty string'],
            ['/real/', '/x', {}, 'invalid fpOld: must be a file path', 'invalid from: must be a file path'],
            ['/src.txt', '/real/', {}, 'invalid fpNew: must be a file path', 'invalid to: must be a file path'],
            ['/none', '/x', {}, 'invalid fpOld: must be an existing file', 'invalid from: must be an existing file'],
            ['/src.txt', '/real/a.txt', {}, 'invalid fpNew: must not already exist', 'invalid to: must not already exist'],
            ['/src.txt', '/real/sub', { overwrite: true }, `invalid fpNew: ${MSG_KIND}`, `invalid to: ${MSG_KIND}`],
            ['/src.txt', '/lk/m1', { overwrite: true, followLink: true }, `invalid fpNew: ${MSG_KIND}`, `invalid to: ${MSG_KIND}`],
            ['/src.txt', '/src.txt', { overwrite: true }, 'invalid fpNew: must not be the same file as fpOld', 'invalid to: must not be the same file as from'],
        ]) {
            assert.equal(msgOf(call(a, b, opt)), old)
            assert.equal(msgOf(call(a, b, { ...opt, ...names })), now)
        }
    })

    it('fsRenameFileSafe: should use the given name when the backup fallback finds the target occupied', function() {
        for (let [make, tail, code] of [
            [(m) => m.fs.writeFileSync('/real/a.txt', 'other'), 'must not already exist', 'EEXIST'],
            [(m) => m.fs.mkdirSync('/real/a.txt'), MSG_KIND, 'EISDIR'],
        ]) {
            let m = mem()
            let rename = m.fs.renameSync
            let n = 0
            m.fs.renameSync = (a, b) => {
                n += 1
                if (n === 1) {
                    throw Object.assign(new Error('x'), { code: 'EPERM' })
                }
                rename(a, b)
                if (n === 2) {
                    make(m) //舊目標移開之後, 他方於原處放入項目
                }
            }
            let r = w.fsRenameFileSafeCore('/src.txt', '/real/a.txt', { fs: m.fs, path: P, overwrite: true, retries: 0, useBackupFallback: true, nameNew: 'to' })
            assert.deepEqual(errShape(r.error), stateShape(`invalid to: ${tail}`, code))
        }
    })

    it('should clean the name and fall back to the default for anything that is not a non-empty string', function() {
        //規格: 淨化同chkPath; 非非空字串者視為未給
        for (let v of [undefined, null, '', 0, 1, {}, ['fpOut'], () => 'x']) {
            assert.equal(msgOf(write.fsWriteTextAtomic('', { name: v })), 'invalid fp: must be a non-empty string')
        }
        assert.equal(msgOf(write.fsWriteTextAtomic('', { name: 'a\nb' })), 'invalid a?b: must be a non-empty string')
        assert.equal(msgOf(write.fsWriteTextAtomic('', { name: 'n'.repeat(80) })), `invalid ${'n'.repeat(64)}: must be a non-empty string`)
        assert.equal(msgOf(w.fsRenameFileSafeCore('', '/x', { fs: mem().fs, path: P, nameOld: 1 })), 'invalid fpOld: must be a non-empty string')
    })

})


describe('fsDeleteFile opt.deleteLink', function() {

    let del = (m, fp, opt = {}) => w.fsDeleteFileCore(fp, { fs: m.fs, ...opt })

    //規格: 只移除連結本身, 不動其所指(含懸空、循環、指向資料夾者)
    for (let fp of ['/lk/file', '/lk/chain', '/lk/gone', '/lk/dir', '/lk/m1']) {
        it(`should remove only the link ${fp}`, function() {
            let m = mem()
            assert.deepEqual(errShape(del(m, fp).error), stateShape(`invalid fp: ${MSG_KIND}`, 'EINVAL'))
            assert.equal(m.isLink(fp), true)
            assert.deepEqual(del(m, fp, { deleteLink: true }), { success: `done: ${fp}` })
            assert.equal(m.isLink(fp), false)
            assert.deepEqual([m.read('/real/a.txt'), m.has('/real/sub'), m.isLink('/lk/file'), m.isLink('/lk/m2')], ['old', true, fp !== '/lk/file', true])
        })
    }

    it('should be enabled only by the boolean true', function() {
        for (let v of [undefined, null, false, 'true', 1, {}]) {
            let m = mem()
            assert.equal(del(m, '/lk/file', { deleteLink: v }).error.code, 'EINVAL')
            assert.equal(m.isLink('/lk/file'), true)
        }
    })

    it('should not change the result for a file, a missing path and a folder', function() {
        let m = mem()
        assert.deepEqual(del(m, '/real/none.txt', { deleteLink: true }), { success: 'file does not exist: /real/none.txt' })
        assert.deepEqual(errShape(del(m, '/real/sub', { deleteLink: true }).error), stateShape(`invalid fp: ${MSG_KIND}`, 'EISDIR'))
        assert.deepEqual(del(m, '/real/a.txt', { deleteLink: true }), { success: 'done: /real/a.txt' })
        assert.deepEqual([m.has('/real/a.txt'), m.has('/real/sub')], [false, true])
    })

    it('should return the error when the link can not be removed', function() {
        let m = mem()
        m.fs.unlinkSync = () => {
            throw Object.assign(new Error('x'), { code: 'EPERM' })
        }
        assert.deepEqual(errShape(del(m, '/lk/file', { deleteLink: true }).error), ['Error', 'operation failed (code EPERM)', 'EPERM'])
    })

    it('should ask for rmdirSync only when enabled', function() {
        let m = mem()
        m.fs = { ...m.fs, rmdirSync: undefined }
        assert.match(del(m, '/lk/file', { deleteLink: true }).error, /^invalid opt\.fs: must be an object providing .*rmdirSync/)
        assert.equal(del(m, '/real/a.txt').error, undefined)
    })

})


describe('real links', function() {

    let root = path.resolve('./test/_tmp/fsFollowLink')
    let R = (...a) => path.join(root, ...a)

    beforeEach(function() {
        removeSandbox(root)
        fs.mkdirSync(R('real'), { recursive: true })
        fs.writeFileSync(R('real', 'a.txt'), 'old')
        fs.writeFileSync(R('src.txt'), 'new')
    })

    after(function() {
        removeSandbox(root)
    })

    //linkFile, 建立檔案符號連結; 無權限者略過該案
    let linkFile = (ctx, to, name) => {
        try {
            fs.symlinkSync(to, R(name), 'file')
        }
        catch (err) {
            ctx.skip() //EPERM: 本機無建立檔案符號連結之權限(未測)
        }
    }

    it('should judge and delete a junction (or folder link), leaving the folder it points to', function() {
        makeLink(R('real'), R('j'))
        assert.deepEqual([w.fsGetEntryKind(R('j')), w.fsGetEntryKind(R('j'), { followLink: true })], [{ success: 'link' }, { success: 'folder' }])
        assert.equal(w.fsWriteTextAtomic(R('j'), 'x', { followLink: true }).error.code, 'EISDIR')
        assert.equal(w.fsDeleteFile(R('j')).error.code, 'EINVAL')
        assert.deepEqual(w.fsDeleteFile(R('j'), { deleteLink: true }), { success: `done: ${R('j')}` })
        assert.deepEqual([fs.existsSync(R('j')), fs.readFileSync(R('real', 'a.txt'), 'utf8')], [false, 'old'])
    })

    it('should judge and delete a dangling junction', function() {
        fs.mkdirSync(R('gone'))
        makeLink(R('gone'), R('j'))
        fs.rmdirSync(R('gone'))
        assert.deepEqual(w.fsGetEntryKind(R('j'), { followLink: true }), { success: 'none' })
        assert.deepEqual(w.fsDeleteFile(R('j'), { deleteLink: true }), { success: `done: ${R('j')}` })
        assert.throws(() => fs.lstatSync(R('j')), { code: 'ENOENT' })
    })

    it('should delete a junction to a volume path, which lstat reports as a folder', function() {
        if (process.platform !== 'win32' || !makeMountLink(R('real'), R('mj'))) {
            this.skip() //只Windows; 取不到磁碟區GUID者未測
        }
        assert.equal(w.fsDeleteFile(R('mj')).error.code, 'EINVAL')
        assert.deepEqual(w.fsDeleteFile(R('mj'), { deleteLink: true }), { success: `done: ${R('mj')}` })
        assert.deepEqual([fs.readdirSync(root).includes('mj'), fs.readFileSync(R('real', 'a.txt'), 'utf8')], [false, 'old'])
    })

    it('should write, replace and delete through real file links', function() {
        linkFile(this, R('real', 'a.txt'), 'l1')
        linkFile(this, path.join('real', 'none.txt'), 'l2')
        assert.deepEqual([w.fsGetEntryKind(R('l1'), { followLink: true }), w.fsGetEntryKind(R('l2'), { followLink: true })], [{ success: 'file' }, { success: 'none' }])
        assert.deepEqual(w.fsWriteTextAtomic(R('l1'), 't1', { followLink: true }), { success: R('l1') })
        assert.deepEqual([fs.readFileSync(R('real', 'a.txt'), 'utf8'), fs.lstatSync(R('l1')).isSymbolicLink()], ['t1', true])
        assert.deepEqual(w.fsWriteBufferAtomic(R('l2'), Buffer.from('t2'), { followLink: true }), { success: R('l2') })
        assert.deepEqual([fs.readFileSync(R('real', 'none.txt'), 'utf8'), fs.lstatSync(R('l2')).isSymbolicLink()], ['t2', true])
        assert.deepEqual(w.fsRenameFileSafe(R('src.txt'), R('l1'), { followLink: true, overwrite: true }), { success: `done: ${R('l1')}` })
        assert.deepEqual([fs.readFileSync(R('real', 'a.txt'), 'utf8'), fs.lstatSync(R('l1')).isSymbolicLink()], ['new', true])
        assert.deepEqual(fs.readdirSync(R('real')).sort(), ['a.txt', 'none.txt'])
        assert.deepEqual(w.fsDeleteFile(R('l1'), { deleteLink: true }), { success: `done: ${R('l1')}` })
        assert.equal(fs.readFileSync(R('real', 'a.txt'), 'utf8'), 'new')
    })

    it('should refuse real file links that point to each other', function() {
        linkFile(this, R('m2'), 'm1')
        linkFile(this, R('m1'), 'm2')
        assert.equal(w.fsGetEntryKind(R('m1'), { followLink: true }).error.code, 'ELOOP')
        assert.equal(w.fsWriteTextAtomic(R('m1'), 'x', { followLink: true }).error.code, 'EINVAL')
    })

    it('should pass the options through the public functions', function() {
        assert.equal(w.fsWriteTextAtomic(R('real'), 'x', { name: 'fpOut' }).error.message, `invalid fpOut: ${MSG_KIND}`)
        assert.equal(w.fsWriteBufferAtomic(R('real'), Buffer.from('x'), { name: 'fpOut' }).error.message, `invalid fpOut: ${MSG_KIND}`)
        assert.equal(w.fsRenameFileSafe(R('src.txt'), R('real', 'a.txt'), { nameNew: 'fpOut' }).error.message, 'invalid fpOut: must not already exist')
    })

})
