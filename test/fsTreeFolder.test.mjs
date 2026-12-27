import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import _ from 'lodash-es'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsWriteText from '../src/fsWriteText.mjs'
import fsTreeFolder from '../src/fsTreeFolder.mjs'
import fsTreeFolderCore from '../src/fsTreeFolderCore.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import { isListedLink } from '../src/_fsLink.mjs'
import { makeLink, makeMountLink, removeSandbox } from './tools/linkSandbox.mjs'


describe(`fsTreeFolder`, function() {

    let test = () => {

        let ms = []

        let t = '_test_fsTreeFolder'
        let fdt = './_test_fsTreeFolder'
        fsCreateFolder(fdt) //創建臨時任務資料夾

        let ftpath = (v) => {
            // console.log(v, 'v.path', v.path)
            let ss = _.split(v.path, t)
            // console.log('ss', ss)
            let p = ss[1]
            p = p.replaceAll('\\', '/')
            p = `.${p}`
            // console.log('p', p)
            v.path = p
            return v
        }

        let ftpaths = (vs) => {
            return _.map(_.cloneDeep(vs), ftpath)
        }

        fsWriteText(`${fdt}/z1.txt`, 'z1')
        fsWriteText(`${fdt}/abc/z2.txt`, 'z2')
        fsWriteText(`${fdt}/def/ijk/z3.txt`, 'z3')
        fsCreateFolder(`${fdt}/mno/pqr`)

        let r1 = fsTreeFolder(fdt, { levelLimit: 1 })
        // console.log('fsTreeFolder(levelLimit=1)', ftpaths(r1))
        ms.push({ 'fsTreeFolder(evelLimit=1)': ftpaths(r1) })

        let rall = fsTreeFolder(fdt)
        // console.log('fsTreeFolder(levelLimit=unset)', ftpaths(rall))
        ms.push({ 'fsTreeFolder(evelLimit=unset)': ftpaths(rall) })

        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', JSON.stringify(ms))
        return ms
    }
    test()
    // fsTreeFolder(levelLimit=1) [
    //   { isFolder: true, level: 1, path: './abc', name: 'abc' },
    //   { isFolder: true, level: 1, path: './def', name: 'def' },
    //   { isFolder: true, level: 1, path: './mno', name: 'mno' },
    //   { isFolder: false, level: 1, path: './z1.txt', name: 'z1.txt' }
    // ]
    // fsTreeFolder(levelLimit=unset) [
    //   { isFolder: true, level: 1, path: './abc', name: 'abc' },
    //   { isFolder: false, level: 2, path: './abc/z2.txt', name: 'z2.txt' },
    //   { isFolder: true, level: 1, path: './def', name: 'def' },
    //   { isFolder: true, level: 2, path: './def/ijk', name: 'ijk' },
    //   {
    //     isFolder: false,
    //     level: 3,
    //     path: './def/ijk/z3.txt',
    //     name: 'z3.txt'
    //   },
    //   { isFolder: true, level: 1, path: './mno', name: 'mno' },
    //   { isFolder: true, level: 2, path: './mno/pqr', name: 'pqr' },
    //   { isFolder: false, level: 1, path: './z1.txt', name: 'z1.txt' }
    // ]
    let ms = [{ 'fsTreeFolder(evelLimit=1)': [{ 'isFolder': true, 'level': 1, 'path': './abc', 'name': 'abc' }, { 'isFolder': true, 'level': 1, 'path': './def', 'name': 'def' }, { 'isFolder': true, 'level': 1, 'path': './mno', 'name': 'mno' }, { 'isFolder': false, 'level': 1, 'path': './z1.txt', 'name': 'z1.txt' }] }, { 'fsTreeFolder(evelLimit=unset)': [{ 'isFolder': true, 'level': 1, 'path': './abc', 'name': 'abc' }, { 'isFolder': false, 'level': 2, 'path': './abc/z2.txt', 'name': 'z2.txt' }, { 'isFolder': true, 'level': 1, 'path': './def', 'name': 'def' }, { 'isFolder': true, 'level': 2, 'path': './def/ijk', 'name': 'ijk' }, { 'isFolder': false, 'level': 3, 'path': './def/ijk/z3.txt', 'name': 'z3.txt' }, { 'isFolder': true, 'level': 1, 'path': './mno', 'name': 'mno' }, { 'isFolder': true, 'level': 2, 'path': './mno/pqr', 'name': 'pqr' }, { 'isFolder': false, 'level': 1, 'path': './z1.txt', 'name': 'z1.txt' }] }]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsTreeFolder(opt.useLinkKind, 第1330項)`, function() {

    let root = path.resolve('./test/_tmp/fsTreeFolder1330')
    let fdTree = path.join(root, 'tree')
    let fdOut = path.join(root, 'out')
    let fpMtGone = path.join(fdTree, 'mtGone')
    let hasMtLive = false
    let hasMtGone = false

    //dropSandbox, 掛載點型懸空目錄連結須先逐一拆除(removeSandbox之走訪遇之即拋錯)
    let dropSandbox = () => {
        try {
            fs.rmdirSync(fpMtGone)
        }
        catch (err) {}
        removeSandbox(root)
    }

    before(function() {
        dropSandbox()
        fs.mkdirSync(path.join(fdTree, 'sub'), { recursive: true })
        fs.writeFileSync(path.join(fdTree, 'a.txt'), 'a')
        fs.writeFileSync(path.join(fdTree, 'sub', 'b.txt'), 'b')
        for (let n of ['dirTar', 'goneTar', 'mtTar', 'mtGoneTar']) {
            fs.mkdirSync(path.join(fdOut, n), { recursive: true })
            fs.writeFileSync(path.join(fdOut, n, 'c.txt'), 'c')
        }
        makeLink(path.join(fdOut, 'dirTar'), path.join(fdTree, 'lkDir'))
        makeLink(path.join(fdOut, 'goneTar'), path.join(fdTree, 'lkDangle'))
        hasMtLive = makeMountLink(path.join(fdOut, 'mtTar'), path.join(fdTree, 'mtLive'))
        hasMtGone = makeMountLink(path.join(fdOut, 'mtGoneTar'), fpMtGone)
        for (let n of ['goneTar', 'mtGoneTar']) {
            fs.unlinkSync(path.join(fdOut, n, 'c.txt'))
            fs.rmdirSync(path.join(fdOut, n))
        }
    })

    after(function() {
        dropSandbox()
    })

    //view, 以相對路徑排序(各平台之列舉順序不同), 僅取判定用之欄
    let view = (rs) => _.sortBy(rs.map((v) => ({ ...v, path: path.relative(fdTree, v.path).replaceAll('\\', '/') })), 'path')

    //expectView, 預期清單: [相對路徑, isFolder, level, linkKind]
    let expectView = (withKind) => {
        let rows = [
            ['a.txt', false, 1, 'none'],
            ['lkDangle', false, 1, 'dangling'],
            ['lkDir', true, 1, 'folder'],
            ...(hasMtGone ? [['mtGone', false, 1, 'dangling']] : []),
            ...(hasMtLive ? [['mtLive', true, 1, 'folder']] : []),
            ['sub', true, 1, 'none'],
            ['sub/b.txt', false, 2, 'none'],
        ]
        return rows.map(([p, isFolder, level, linkKind]) => ({
            isFolder,
            level,
            path: p,
            name: path.basename(p),
            ...(withKind ? { linkKind } : {}),
        }))
    }

    it(`should add linkKind 'none'|'folder'|'dangling' to every item when opt.useLinkKind is true, keeping the traversal unchanged`, function() {
        if (process.platform === 'win32') {
            assert.ok(hasMtLive && hasMtGone, '掛載點型目錄連結之夾具建立失敗')
        }
        let r = fsTreeFolder(fdTree, { useLinkKind: true })
        assert.deepStrictEqual(view(r), expectView(true))
    })

    it(`should keep the output value by value, without a linkKind key, when opt.useLinkKind is not true`, function() {
        let r0 = fsTreeFolder(fdTree)
        assert.deepStrictEqual(view(r0), expectView(false))
        for (let opt of [{}, { useLinkKind: false }, { useLinkKind: null }, { useLinkKind: undefined }, { useLinkKind: 'true' }, { useLinkKind: 1 }]) {
            let r = fsTreeFolder(fdTree, opt)
            assert.deepStrictEqual(r, r0)
            assert.ok(r.every((v) => !('linkKind' in v)))
        }
    })

    it(`should warn once for a non-boolean opt.useLinkKind only when opt.debug is true`, function() {
        parseNumOpt.resetWarned()
        let logs = []
        let funLog = (msg, info) => logs.push([msg, info])
        fsTreeFolder(fdTree, { useLinkKind: 'yes', funLog })
        fsTreeFolder(fdTree, { useLinkKind: true, debug: true, funLog })
        fsTreeFolder(fdTree, { useLinkKind: false, debug: true, funLog })
        assert.deepStrictEqual(logs, [])
        fsTreeFolder(fdTree, { useLinkKind: 'yes', debug: true, funLog })
        fsTreeFolder(fdTree, { useLinkKind: 'yes', debug: true, funLog })
        assert.deepStrictEqual(logs, [[
            '[wsemi fsTreeFolderCore] invalid opt.useLinkKind: must be a boolean, using default false',
            { fn: 'fsTreeFolderCore', reason: 'invalid', key: 'opt.useLinkKind' },
        ]])
        //去重鍵依本套件之'函數|原因|參數'慣例: 同鍵者不再警告
        parseNumOpt.warnOnce('fsTreeFolderCore|invalid|opt.useLinkKind', 'again', {}, funLog)
        assert.strictEqual(logs.length, 1)
        parseNumOpt.resetWarned()
    })

    //fakeLink, lstat判為連結之狀態(本機無建立檔案符號連結之權限, 以注入之fs代之)
    let fakeLink = { isSymbolicLink: () => true, isDirectory: () => false }

    //codeErr, 帶code之錯誤
    let codeErr = (code) => Object.assign(new Error(code), { code })

    //mkFs, 以實體fs為底, 覆寫指定名稱之lstatSync、statSync、realpathSync
    let mkFs = ({ lstat = {}, stat = {}, real = {} } = {}) => {
        let pick = (tb, fn) => (p, ...args) => {
            let h = tb[path.basename(p)]
            return h ? h() : fn(p, ...args)
        }
        let rp = pick(real, fs.realpathSync.native)
        rp.native = rp
        return {
            lstatSync: pick(lstat, fs.lstatSync),
            statSync: pick(stat, fs.statSync),
            readdirSync: fs.readdirSync,
            realpathSync: rp,
        }
    }

    //kinds, 以注入之fs列舉, 回傳{ 相對路徑: linkKind }; o為另給之opt
    let kinds = (fsx, o = {}) => Object.fromEntries(view(fsTreeFolderCore(fdTree, { path, fs: fsx, useLinkKind: true, ...o })).map((v) => [v.path, v.linkKind]))

    //第1369項⓪-4: opt.useLinkKindUnknown, 「是連結但判不出目標」(stat取不到且非ENOENT、ENOTDIR、ELOOP)回'unknown'; 預設仍'file'
    it(`should report 'unknown' for a link whose target cannot be determined when opt.useLinkKindUnknown is true, keeping the other kinds`, function() {
        let lk = () => fakeLink
        let thr = (code) => () => {
            throw codeErr(code)
        }
        let U = { useLinkKindUnknown: true }
        for (let code of ['EPERM', 'EACCES', 'UNKNOWN', 'EIO']) {
            assert.strictEqual(kinds(mkFs({ lstat: { 'a.txt': lk }, stat: { 'a.txt': thr(code) } }), U)['a.txt'], 'unknown', code)
            assert.strictEqual(kinds(mkFs({ lstat: { 'a.txt': lk }, stat: { 'a.txt': thr(code) } }))['a.txt'], 'file', code)
        }
        for (let code of ['ENOENT', 'ENOTDIR', 'ELOOP']) {
            assert.strictEqual(kinds(mkFs({ lstat: { 'a.txt': lk }, stat: { 'a.txt': thr(code) } }), U)['a.txt'], 'dangling', code)
        }
        assert.strictEqual(kinds(mkFs({ lstat: { 'a.txt': lk } }), U)['a.txt'], 'file') //判得出為檔案之連結照舊
        assert.strictEqual(kinds(mkFs({ stat: { 'a.txt': thr('EPERM') } }), U)['a.txt'], 'none') //非連結照舊
        let r = kinds(fs, U)
        assert.strictEqual(r.lkDir, 'folder')
        assert.strictEqual(r.lkDangle, 'dangling')
    })

    it(`should apply opt.useLinkKindUnknown only for the primitive true together with useLinkKind, warning for a non-boolean only when opt.debug is true`, function() {
        let lk = () => fakeLink
        let fsx = mkFs({
            lstat: { 'a.txt': lk },
            stat: {
                'a.txt': () => {
                    throw codeErr('EPERM')
                }
            }
        })
        for (let v of [false, null, undefined, 'true', 1, {}]) {
            assert.strictEqual(kinds(fsx, { useLinkKindUnknown: v })['a.txt'], 'file', String(v))
        }
        let r = fsTreeFolderCore(fdTree, { path, fs: fsx, useLinkKindUnknown: true })
        assert.ok(r.every((v) => !('linkKind' in v)))
        parseNumOpt.resetWarned()
        let logs = []
        let funLog = (msg) => logs.push(msg)
        kinds(fsx, { useLinkKindUnknown: 'yes', funLog })
        assert.deepStrictEqual(logs, [])
        kinds(fsx, { useLinkKindUnknown: 'yes', debug: true, funLog })
        kinds(fsx, { useLinkKindUnknown: 'yes', debug: true, funLog })
        assert.deepStrictEqual(logs, ['[wsemi fsTreeFolderCore] invalid opt.useLinkKindUnknown: must be a boolean, using default false'])
        parseNumOpt.resetWarned()
    })

    it(`should read opt.debug only when an option value is unexpected`, function() {
        let n = 0
        let mk = (o) => Object.defineProperty(o, 'debug', {
            enumerable: true,
            get: () => {
                n++
                return false
            },
        })
        fsTreeFolder(fdTree, mk({ useLinkKind: true, useLinkKindUnknown: false, levelLimit: 1 }))
        fsTreeFolder(fdTree, mk({}))
        assert.strictEqual(n, 0)
        fsTreeFolder(fdTree, mk({ useLinkKindUnknown: 'yes' }))
        assert.strictEqual(n, 1)
    })

    //真實環境: junction指向被拒絕存取之資料夾, stat回EPERM(只win32; 結束前還原ACL並拆除連結)
    it(`(win32) should report 'unknown' through fsTreeFolder for a junction to a folder that denies access`, function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let fdBase = path.join(root, 'acl')
        let fdDeny = path.join(fdBase, 'denied')
        let fdRoot = path.join(fdBase, 'tree')
        let fpLk = path.join(fdRoot, 'lk')
        let user = process.env.USERNAME
        let icacls = (...a) => spawnSync('icacls', a, { windowsHide: true }).status
        fs.mkdirSync(fdDeny, { recursive: true })
        fs.mkdirSync(fdRoot, { recursive: true })
        makeLink(fdDeny, fpLk)
        try {
            assert.strictEqual(icacls(fdDeny, '/deny', `${user}:(R)`), 0)
            assert.throws(() => fs.statSync(fpLk), { code: 'EPERM' }) //夾具前提
            let pick = (opt) => fsTreeFolder(fdRoot, opt).map((v) => [v.name, v.isFolder, v.linkKind])
            assert.deepStrictEqual(pick({ useLinkKind: true }), [['lk', false, 'file']])
            assert.deepStrictEqual(pick({ useLinkKind: true, useLinkKindUnknown: true }), [['lk', false, 'unknown']])
        }
        finally {
            icacls(fdDeny, '/reset')
            fs.rmdirSync(fpLk)
        }
    })

    it(`should report 'file' for a file link, also when the target cannot be checked, and 'dangling' for ELOOP or ENOTDIR targets`, function() {
        let lk = () => fakeLink
        assert.strictEqual(kinds(mkFs({ lstat: { 'a.txt': lk } }))['a.txt'], 'file')
        let thr = (code) => () => {
            throw codeErr(code)
        }
        assert.strictEqual(kinds(mkFs({ lstat: { 'a.txt': lk }, stat: { 'a.txt': thr('EPERM') } }))['a.txt'], 'file')
        for (let code of ['ENOENT', 'ENOTDIR', 'ELOOP']) {
            assert.strictEqual(kinds(mkFs({ lstat: { 'a.txt': lk }, stat: { 'a.txt': thr(code) } }))['a.txt'], 'dangling', code)
        }
    })

    //區分大小寫之檔案系統上同層可有'FOO'與'foo': 上層列舉須先取完全同名之目錄項, 無完全同名者(如Windows以另一大小寫指定)才不分大小寫比對
    it(`should match the parent listing entry by its exact name first when two entries differ only in case`, function() {
        let ent = (name, link) => ({ name, isSymbolicLink: () => link })
        let fsx = { readdirSync: () => [ent('FOO', true), ent('foo', false)] }
        assert.strictEqual(isListedLink('/d', 'foo', { fs: fsx }), false)
        assert.strictEqual(isListedLink('/d', 'FOO', { fs: fsx }), true)
        assert.strictEqual(isListedLink('/d', 'Foo', { fs: fsx }), true) //無完全同名者退回不分大小寫之第一項
    })

    it(`should skip listing entries that are not objects with a string name`, function() {
        let ent = (name, link) => ({ name, isSymbolicLink: () => link })
        let fsx = { readdirSync: () => [null, undefined, { name: 1 }, ent('a', true)] }
        assert.strictEqual(isListedLink('/d', 'a', { fs: fsx }), true)
    })

    //lstat取不到或實際路徑判不出(或在他處)時, 以上層列舉之Dirent核對; asLink令上層列舉把指定名稱回報為連結(null為照實體), failAt為取Dirent之列舉讀不到(EPERM)之資料夾名稱(null為皆讀得到)
    let withListing = (fsx, asLink, failAt = null) => {
        fsx.readdirSync = (p, o) => {
            if (!o || !o.withFileTypes) {
                return fs.readdirSync(p)
            }
            if (path.basename(p) === failAt) {
                throw codeErr('EPERM')
            }
            return fs.readdirSync(p, o).map((e) => (e.name === asLink ? { name: e.name, isSymbolicLink: () => true } : e))
        }
        return fsx
    }

    let enoent = () => {
        throw codeErr('ENOENT')
    }

    it(`should report 'none' when lstat fails and the parent listing cannot be read`, function() {
        assert.strictEqual(kinds(withListing(mkFs({ lstat: { 'b.txt': enoent } }), null, 'sub'))['sub/b.txt'], 'none')
    })

    //R-FS-LIST-01規則7、11: 取不到狀態而上層之列舉亦讀不到者, 判不出是消失或仍在, 以該錯誤失敗
    it(`should throw the listing error instead of omitting an entry when its state is missing and the parent listing cannot be read`, function() {
        let fsx = withListing(mkFs({ lstat: { 'a.txt': enoent }, stat: { 'a.txt': enoent } }), null, 'tree')
        assert.throws(() => kinds(fsx), (err) => err.message === 'operation failed (code EPERM)' && err.code === 'EPERM')
    })

    it(`should report 'folder' for a directory link whose lstat fails but which the parent listing shows as a link`, function() {
        assert.strictEqual(kinds(mkFs({ lstat: { 'lkDir': enoent } })).lkDir, 'folder')
    })

    it(`should report 'folder' for an entry lstat calls a folder whose real path is elsewhere, and for one whose real path cannot be resolved but which the parent listing shows as a link`, function() {
        assert.strictEqual(kinds(mkFs({ real: { 'sub': () => 'Z:\\elsewhere\\sub' } })).sub, 'folder')
        let thr = () => {
            throw codeErr('EPERM')
        }
        assert.strictEqual(kinds(withListing(mkFs({ real: { 'sub': thr } }), 'sub'), { levelLimit: 1 }).sub, 'folder') //讀不到實際位置之子資料夾須不進入才列出(R-FS-LIST-01)
    })

    it(`should report 'none' for an entry whose lstat fails and which the parent listing does not show as a link`, function() {
        let thr = () => {
            throw codeErr('ENOENT')
        }
        assert.strictEqual(kinds(mkFs({ lstat: { 'b.txt': thr } }))['sub/b.txt'], 'none')
    })

    it(`should report 'none' for a real folder whose real path cannot be resolved (not a link)`, function() {
        let thr = () => {
            throw codeErr('EPERM')
        }
        let r = kinds(mkFs({ real: { 'sub': thr } }), { levelLimit: 1 })
        assert.strictEqual(r.sub, 'none')
        assert.strictEqual(r.lkDir, 'folder')
        assert.throws(() => kinds(mkFs({ real: { 'sub': thr } })), (err) => err.message === 'operation failed (code EPERM)' && err.code === 'EPERM') //須進入者拋出, 不當成空資料夾(R-FS-LIST-01)
    })

    it(`should report 'none' for a plain file whose stat fails, and 'folder' only for links to folders`, function() {
        let thr = () => {
            throw codeErr('EPERM')
        }
        let r = kinds(mkFs({ stat: { 'a.txt': thr } }))
        assert.strictEqual(r['a.txt'], 'none')
        assert.strictEqual(r.lkDir, 'folder')
    })

})
