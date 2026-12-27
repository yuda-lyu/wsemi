import assert from 'assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { pathToFileURL } from 'url'
import fsTreeFolder from '../src/fsTreeFolder.mjs'
import fsTreeFolderCore from '../src/fsTreeFolderCore.mjs'
import fsGetFilesInFolderCore from '../src/fsGetFilesInFolderCore.mjs'
import fsGetFoldersInFolderCore from '../src/fsGetFoldersInFolderCore.mjs'
import fsTreeFolderWithHashCore from '../src/fsTreeFolderWithHashCore.mjs'
import fsGetFilesWithHashInFolder from '../src/fsGetFilesWithHashInFolder.mjs'
import fsGetFilesWithHashInFolderCore from '../src/fsGetFilesWithHashInFolderCore.mjs'
import fsGetFolderBasicHashCore from '../src/fsGetFolderBasicHashCore.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import { makeLink, makeMountLink, removeSandbox, snapshot } from './tools/linkSandbox.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'
import { CODES, nativeErr, faultFs } from './tools/fsFaultKit.mjs'


//列舉、雜湊與同步資料夾之函數遇讀不到者即失敗, 不回傳不完整之清單; 途中消失者: 列舉與雜湊類略過而於回傳前核對, fsSyncFolder一律失敗(規則R-FS-STATE-01、R-FS-LIST-01)
//  以實體檔案系統加替身驗; 夾具在test/_tmp/fsListUnreadable之下, 每案重建, after清除
let fdBase = path.resolve('./test/_tmp/fsListUnreadable')
let J = (...a) => path.join(fdBase, ...a)
let R = (rel) => J(...rel.split('/'))


//FILES, 三層之來源資料夾src內之檔案(相對路徑: 內容); ENTS, 其全部項目(資料夾以'/'結尾)
let FILES = { 'a.txt': 'a', 'b1/x.txt': 'x', 's1/b.txt': 'b', 's1/s2/c.txt': 'c', 'z.txt': 'z' }
let ENTS = ['a.txt', 'b1/', 'b1/x.txt', 's1/', 's1/b.txt', 's1/s2/', 's1/s2/c.txt', 'z.txt']


//build, 重建夾具: 來源src, 同結構而內容不同且有多出項目之同步目標tar, 檔案f.txt, 指向src之連結lk
let build = () => {
    removeSandbox(fdBase)
    let put = (rel, c) => {
        fs.mkdirSync(path.dirname(R(rel)), { recursive: true })
        fs.writeFileSync(R(rel), c)
    }
    for (let [rel, c] of Object.entries(FILES)) {
        put(`src/${rel}`, c)
        put(`tar/${rel}`, `old ${c}`)
    }
    put('tar/s1/s2/more.txt', 'more')
    put('tar/extra.txt', 'extra')
    put('f.txt', 'f')
    makeLink(J('src'), J('lk'))
}


let md5 = (s) => crypto.createHash('md5').update(s).digest('hex')


//viewOf, 列舉結果轉為排序後之相對路徑(資料夾以'/'結尾, 有hash鍵者附'=雜湊'); asFolder為true者各項皆為資料夾(項目不含isFolder者)
let viewOf = (vs, asFolder = false) => vs.map((v) => {
    let rel = path.relative(J('src'), v.path).replaceAll('\\', '/')
    return `${rel}${v.isFolder === true || asFolder ? '/' : ''}${v.hash === undefined ? '' : `=${v.hash}`}`
}).sort()


//isFd、hashOf, ENTS形式之項目是否為資料夾, 及其在ents之範圍內應有之雜湊(資料夾為其內全部檔案之雜湊以'|'相接)
let isFd = (e) => e.endsWith('/')
let hashOf = (e, ents) => (isFd(e) ? ents.filter((v) => !isFd(v) && v.startsWith(e)).map((v) => md5(FILES[v])).join('|') : md5(FILES[e]))


//LIST, 七個函數: [名稱, (替身fs, 其他opt) => 執行並回傳可比對之結果, (應有之項目) => 應有之結果]; 同步者之結果為是否有同步與目標之全部項目
let extra = (f, o) => ({ fs: f, path, crypto, ...o })
let syncView = (ents) => ents.map((e) => (isFd(e) ? `d ${e.slice(0, -1)}` : `f ${e}=${FILES[e]}`)).sort()
let LIST = [
    ['fsTreeFolder', (f, o) => viewOf(fsTreeFolderCore(J('src'), extra(f, o))), (ents) => [...ents].sort()],
    ['fsGetFilesInFolder', (f, o) => viewOf(fsGetFilesInFolderCore(J('src'), extra(f, o))), (ents) => ents.filter((e) => !isFd(e)).sort()],
    ['fsGetFoldersInFolder', (f, o) => viewOf(fsGetFoldersInFolderCore(J('src'), extra(f, o)), true), (ents) => ents.filter(isFd).sort()],
    ['fsTreeFolderWithHash', async (f, o) => viewOf(await fsTreeFolderWithHashCore(J('src'), extra(f, o))), (ents) => ents.map((e) => `${e}=${isFd(e) ? '' : hashOf(e)}`).sort()],
    ['fsGetFilesWithHashInFolder', async (f, o) => viewOf(await fsGetFilesWithHashInFolderCore(J('src'), extra(f, o))), (ents) => ents.filter((e) => !isFd(e)).map((e) => `${e}=${hashOf(e)}`).sort()],
    ['fsGetFolderBasicHash', (f, o) => fsGetFolderBasicHashCore(J('src'), extra(f, o)), (ents) => ents.filter((e) => !isFd(e)).map((e) => hashOf(e)).join('|')],
    ['fsSyncFolder', async (f, o) => [await fsSyncFolderCore(J('src'), J('tar'), extra(f, o)), snapshot(J('tar')).sort()], (ents) => [true, syncView(ents)]],
]
let WITH_LEVEL = ['fsTreeFolder', 'fsGetFilesInFolder', 'fsGetFoldersInFolder', 'fsTreeFolderWithHash', 'fsGetFilesWithHashInFolder']
let HASHED = ['fsTreeFolderWithHash', 'fsGetFilesWithHashInFolder', 'fsGetFolderBasicHash', 'fsSyncFolder']
let isSync = (name) => name === 'fsSyncFolder'

//MSG_CHANGED, fsSyncFolder於來源在同步途中變動時之固定訊息
let MSG_CHANGED = 'invalid fdSrc: must not change during the sync'


//outcome, 執行並回傳: 成功者['ok', 結果], 拋出或reject者為錯誤之形狀
let outcome = async (run) => {
    try {
        return ['ok', await run()]
    }
    catch (err) {
        return errShape(err)
    }
}


//MODES, 資料夾讀不到之方式
let MODES = { 'lstat': ['lstatSync'], 'lstat and stat': ['lstatSync', 'statSync'], 'the real location': ['realpathSync'], 'reading it': ['readdirSync'] }


//isListedAsFile, 逐項之lstat與stat皆ELOOP者(互相指向之連結之代碼)列為檔案而不進入, 不屬讀不到
let isListedAsFile = (rel, methods, code) => rel.includes('/') && methods.length === 2 && code === 'ELOOP'


//hookFs, 真fs之替身: 首次以路徑rel呼叫fs之name方法時, 於該呼叫之前(before)或之後(after)執行act一次; rec.n為執行次數
let hookFs = (name, rel, { before = null, after = null }) => {
    let rec = { n: 0 }
    let hit = (p) => rec.n === 0 && path.resolve(String(p)) === R(rel)
    let call = (p, ...a) => {
        if (!hit(p)) {
            return fs[name](p, ...a)
        }
        rec.n++
        if (before) {
            before()
        }
        let r = fs[name](p, ...a)
        if (after) {
            after()
        }
        return r
    }
    return { fs: { ...fs, [name]: call }, rec }
}


describe(`fsListUnreadable`, function() {

    beforeEach(function() {
        build()
    })

    after(function() {
        removeSandbox(fdBase)
    })

    describe(`讀不到根資料夾或要進入之子資料夾: 以該錯誤碼失敗, 不回傳少列之結果`, function() {

        for (let [name, run, want] of LIST) {

            for (let top of name === 'fsSyncFolder' ? ['src', 'tar'] : ['src']) {

                it(`${name}: ${top === 'tar' ? 'the target' : 'the folder'}, its subfolder or a third level can not be read (${Object.keys(MODES).join('; ')}): every code is reported, nothing is written; without the fault the result is complete`, async function() {
                    this.timeout(60000)
                    let old = snapshot(fdBase)
                    for (let rel of [top, `${top}/s1`, `${top}/s1/s2`]) {
                        for (let [what, methods] of Object.entries(MODES)) {
                            for (let code of CODES) {
                                if (isListedAsFile(rel, methods, code)) {
                                    continue
                                }
                                let { fs: f, rec } = faultFs(R(rel), methods, () => nativeErr(code))
                                assert.deepEqual([await outcome(() => run(f)), rec.writes], [sysShape(code), 0], `${rel} ${what} ${code}`)
                                assert.ok(rec.hits > 0, `${rel} ${what} ${code}: the fault was not reached`)
                                assert.deepEqual(snapshot(fdBase), old, `${rel} ${what} ${code}`)
                            }
                        }
                    }
                    let { fs: f } = faultFs(J('src'), [], () => null)
                    assert.deepEqual(await outcome(() => run(f)), ['ok', want(ENTS)])
                })

            }

            it(`${name}: a failure that happens only once is reported too`, async function() {
                for (let methods of [['lstatSync'], ['realpathSync'], ['readdirSync']]) {
                    let n = 0
                    let { fs: f, rec } = faultFs(R('src/s1'), methods, () => (++n === 1 ? nativeErr('EBUSY') : null))
                    assert.deepEqual([await outcome(() => run(f)), rec.hits], [sysShape('EBUSY'), 1], String(methods))
                }
            })

            it(`${name}: the folder is missing (ENOENT), a file or a link to a folder (ENOTDIR): the fixed message with that code`, async function() {
                let p = name === 'fsSyncFolder' ? 'fdSrc' : 'fd'
                for (let [rel, code] of [['none', 'ENOENT'], ['f.txt/x', 'ENOENT'], ['f.txt', 'ENOTDIR'], ['lk', 'ENOTDIR']]) {
                    //以對src之呼叫改指到該路徑: 替身之各讀取類方法把src換成該路徑
                    let at = (fn) => (q, ...a) => fn(path.resolve(String(q)) === J('src') ? R(rel) : q, ...a)
                    let f = { ...fs, lstatSync: at(fs.lstatSync), statSync: at(fs.statSync), readdirSync: at(fs.readdirSync) }
                    assert.deepEqual(await outcome(() => run(f)), stateShape(`invalid ${p}: must be an existing folder`, code), rel)
                }
            })

        }

        it(`opt.levelLimit keeps the subfolder from being entered: no error, it is listed as a folder`, async function() {
            for (let [name, run, want] of LIST.filter(([name]) => WITH_LEVEL.includes(name))) {
                for (let methods of Object.values(MODES)) {
                    for (let code of CODES) {
                        if (isListedAsFile('src/s1', methods, code)) {
                            continue
                        }
                        let { fs: f, rec } = faultFs(R('src/s1'), methods, () => nativeErr(code))
                        assert.deepEqual(await outcome(() => run(f, { levelLimit: 1 })), ['ok', want(['a.txt', 'b1/', 's1/', 'z.txt'])], `${name} ${methods} ${code}`)
                        assert.equal(rec.hits > 0, methods.length === 2, `${name} ${methods} ${code}`)
                    }
                }
            }
        })

        it(`opt.excludeNames leaves the subfolder out before it is entered: no error`, async function() {
            for (let [name, run, want] of LIST.filter(([name]) => ['fsTreeFolder', 'fsGetFilesInFolder'].includes(name))) {
                for (let methods of Object.values(MODES)) {
                    let { fs: f, rec } = faultFs(R('src/s1'), methods, () => nativeErr('EPERM'))
                    assert.deepEqual(await outcome(() => run(f, { excludeNames: ['s1'] })), ['ok', want(['a.txt', 'b1/', 'b1/x.txt', 'z.txt'])], `${name} ${methods}`)
                    assert.equal(rec.hits > 0, methods.length === 2, `${name} ${methods}`)
                    assert.deepEqual(await outcome(() => run(f, { excludeNames: ['z.txt'] })), sysShape('EPERM')) //對照: 沒有排除該資料夾者失敗
                }
            }
        })

    })

    describe(`列舉所得之一項取不到狀態(statSync): 依lstat, 再依上層之列舉判定種類`, function() {

        let [, tree, wantTree] = LIST[0]

        //countRead, 記下以withFileTypes列舉src之次數; change改寫其結果
        let countRead = (f, change = (ents) => ents) => {
            let rec = { n: 0 }
            let readdirSync = f.readdirSync
            f.readdirSync = (p, ...a) => {
                let ents = readdirSync(p, ...a)
                if (path.resolve(String(p)) === J('src') && a[0] && a[0].withFileTypes === true) {
                    rec.n++
                    return change(ents)
                }
                return ents
            }
            return rec
        }

        it(`only stat fails: a folder is entered and a file is listed, as if stat had not failed; the listing of the parent is not read again`, async function() {
            for (let rel of ['src/s1', 'src/a.txt']) {
                let { fs: f, rec } = faultFs(R(rel), ['statSync'], () => nativeErr('EPERM'))
                let rd = countRead(f)
                assert.deepEqual(await outcome(() => tree(f)), ['ok', wantTree(ENTS)], rel)
                assert.deepEqual([rec.hits > 0, rd.n], [true, 0], rel)
            }
        })

        it(`stat and lstat fail for files: they are listed as files by the listing of the parent, which is read once`, async function() {
            for (let code of CODES) {
                let { fs: f, rec } = faultFs([R('src/a.txt'), R('src/z.txt')], ['lstatSync', 'statSync'], () => nativeErr(code))
                let rd = countRead(f)
                assert.deepEqual(await outcome(() => tree(f)), ['ok', wantTree(ENTS)], code)
                assert.deepEqual([rec.hits, rd.n], code === 'ELOOP' ? [2, 0] : [4, 1], code) //ELOOP即非資料夾, 不再判定
            }
        })

        it(`stat and lstat fail and the listing of the parent does not tell the kind (it fails, gives only names, or lacks the item): the code of lstat is reported, the listing is read once`, async function() {
            let fail = () => {
                throw nativeErr('EMFILE')
            }
            for (let change of [fail, (ents) => ents.map((v) => v.name), () => [], () => null]) {
                for (let rel of ['src/a.txt', 'src/s1']) {
                    let { fs: f } = faultFs(R(rel), ['lstatSync', 'statSync'], () => nativeErr('EACCES'))
                    let rd = countRead(f, change)
                    assert.deepEqual([await outcome(() => tree(f)), rd.n], [sysShape('EACCES'), 1], `${rel} ${change}`)
                }
            }
        })

        it(`stat fails and lstat says that the item is gone, a file or a link: it is listed as a file`, async function() {
            for (let lstat of [
                () => {
                    throw nativeErr('ENOENT')
                },
                () => ({ isDirectory: () => false, isSymbolicLink: () => false }),
                () => ({ isDirectory: () => false, isSymbolicLink: () => true }),
            ]) {
                let { fs: f } = faultFs(R('src/s1'), ['statSync'], () => nativeErr('EPERM'))
                let lstatSync = f.lstatSync
                f.lstatSync = (p, ...a) => (path.resolve(String(p)) === R('src/s1') ? lstat() : lstatSync(p, ...a))
                assert.deepEqual(await outcome(() => tree(f)), ['ok', wantTree(['a.txt', 'b1/', 'b1/x.txt', 's1', 'z.txt'])])
            }
        })

        it(`opt.useLinkKind: an item that is not entered keeps its kind ('none' for a folder that can not be read); one that has to be entered fails`, async function() {
            let kinds = (f, o) => Object.fromEntries(fsTreeFolderCore(J('src'), { fs: f, path, useLinkKind: true, ...o }).map((v) => [v.name, [v.isFolder, v.linkKind]]))
            for (let methods of Object.values(MODES)) {
                for (let useLinkKindUnknown of [true, false]) {
                    let { fs: f } = faultFs(R('src/s1'), methods, () => nativeErr('EPERM'))
                    assert.deepEqual(kinds(f, { levelLimit: 1, useLinkKindUnknown }), { 'a.txt': [false, 'none'], 'b1': [true, 'none'], 's1': [true, 'none'], 'z.txt': [false, 'none'] }, String(methods))
                    assert.deepEqual(await outcome(() => kinds(f, { useLinkKindUnknown })), sysShape('EPERM'), String(methods))
                }
            }
        })

        it(`C:/ with opt.levelLimit 1 (read only): a system file whose state can not be read is listed as a file`, function() {
            let failed = false
            try {
                fs.lstatSync('C:/pagefile.sys')
            }
            catch (err) {
                failed = err.code !== 'ENOENT'
            }
            if (process.platform !== 'win32' || !failed) {
                this.skip() //本機取得到該檔之狀態, 或沒有該檔
            }
            let v = fsTreeFolder('C:/', { levelLimit: 1 }).filter((v) => v.name === 'pagefile.sys')
            assert.deepEqual(v.map((v) => v.isFolder), [false])
        })

    })

    describe(`途中消失之子資料夾: 列舉與雜湊類略過其內容而不失敗, fsSyncFolder失敗而目標不變`, function() {

        let gone = () => fs.rmSync(R('src/s1'), { recursive: true })

        for (let [name, run, want] of LIST) {

            for (let [when, hook] of [
                ['before it is entered', () => hookFs('statSync', 'src/s1', { after: gone })],
                ['after it was entered, before it is read', () => hookFs('readdirSync', 'src/s1', { before: gone })],
            ]) {
                it(`${name}: the subfolder disappears ${when}: ${isSync(name) ? 'ENOENT, the target is unchanged' : 'it is listed without its content, the rest is complete'}`, async function() {
                    let { fs: f, rec } = hook()
                    let old = snapshot(J('tar'))
                    assert.deepEqual([await outcome(() => run(f)), rec.n], [isSync(name) ? sysShape('ENOENT') : ['ok', want(['a.txt', 'b1/', 'b1/x.txt', 's1/', 'z.txt'])], 1])
                    assert.equal(fs.existsSync(R('src/s1')), false)
                    if (isSync(name)) {
                        assert.deepEqual(snapshot(J('tar')), old)
                    }
                })
            }

        }

        it(`reading the subfolder fails with ENOTDIR and it is gone: left out; it fails with ENOENT or ENOTDIR and it is still there: reported`, async function() {
            let [, tree, want] = LIST[0]
            for (let code of ['ENOENT', 'ENOTDIR']) {
                build()
                let { fs: f1 } = faultFs(R('src/s1'), ['readdirSync'], () => nativeErr(code))
                assert.deepEqual(await outcome(() => tree(f1)), sysShape(code), code)
                let { fs: f2 } = faultFs(R('src/s1'), ['readdirSync'], () => {
                    gone()
                    return nativeErr(code)
                })
                assert.deepEqual(await outcome(() => tree(f2)), ['ok', want(['a.txt', 'b1/', 'b1/x.txt', 's1/', 'z.txt'])], code)
            }
        })

        it(`another code, or a state that can not be read again, is reported although the subfolder is gone`, async function() {
            let [, tree] = LIST[0]
            let { fs: f1 } = faultFs(R('src/s1'), ['readdirSync'], () => {
                gone()
                return nativeErr('EPERM')
            })
            assert.deepEqual(await outcome(() => tree(f1)), sysShape('EPERM'))
            build()
            let n = 0
            let { fs: f2 } = faultFs(R('src/s1'), ['readdirSync', 'lstatSync'], (...a) => (++n === 1 ? null : nativeErr(n === 2 ? 'ENOENT' : 'EPERM')))
            assert.deepEqual(await outcome(() => tree(f2)), sysShape('ENOENT'))
        })

        it(`the folder itself disappears before it is read: reported, not an empty list`, async function() {
            for (let [name, run] of LIST) {
                build()
                let { fs: f } = hookFs('readdirSync', 'src', { before: () => fs.rmSync(J('src'), { recursive: true }) })
                assert.deepEqual(await outcome(() => run(f)), sysShape('ENOENT'), name)
            }
        })

    })

    describe(`列舉之後、計算雜湊之前之變動`, function() {

        //onHash, 開始讀取b1/x.txt(列舉已完成)時執行act一次之替身
        let onHash = (act) => hookFs('createReadStream', 'src/b1/x.txt', { before: act })

        for (let [name, run, want] of LIST.filter(([name]) => HASHED.includes(name))) {

            it(`${name}: a file that disappears, alone or with its folder, ${isSync(name) ? 'is reported with ENOENT, the target is unchanged' : 'is left out'}`, async function() {
                for (let [act, ents] of [
                    [() => fs.unlinkSync(R('src/s1/b.txt')), ENTS.filter((e) => e !== 's1/b.txt')],
                    [() => fs.rmSync(R('src/s1'), { recursive: true }), ENTS.filter((e) => isFd(e) || !e.startsWith('s1/'))],
                ]) {
                    build()
                    let { fs: f, rec } = onHash(act)
                    let old = snapshot(J('tar'))
                    assert.deepEqual([await outcome(() => run(f)), rec.n], [isSync(name) ? stateShape(MSG_CHANGED, 'ENOENT') : ['ok', want(ents)], 1])
                    if (isSync(name)) {
                        assert.deepEqual(snapshot(J('tar')), old)
                    }
                }
            })

            it(`${name}: a file that was replaced by a folder, or that is still there and can not be read, is reported${isSync(name) ? ' with the name of the parameter of this function' : ''}`, async function() {
                //規則5、8: 不存在、上層不是資料夾而其實仍在者, 由回傳前之核對判為清單不完整('ENOENT'); 同步以fdSrc稱呼
                let { fs: f1, rec } = onHash(() => {
                    fs.unlinkSync(R('src/s1/b.txt'))
                    fs.mkdirSync(R('src/s1/b.txt'))
                })
                assert.deepEqual([await outcome(() => run(f1)), rec.n], [isSync(name) ? stateShape(MSG_CHANGED, 'EISDIR') : stateShape('invalid fp: must be an existing file', 'EISDIR'), 1])
                for (let code of ['EPERM', 'EBUSY', 'ENOENT', 'ENOTDIR']) {
                    build()
                    let f2 = {
                        ...fs,
                        createReadStream: (p, ...a) => {
                            if (path.resolve(String(p)) === R('src/s1/b.txt')) {
                                throw nativeErr(code)
                            }
                            return fs.createReadStream(p, ...a)
                        },
                    }
                    let isMiss = ['ENOENT', 'ENOTDIR'].includes(code)
                    assert.deepEqual(await outcome(() => run(f2)), isMiss && isSync(name) ? stateShape(MSG_CHANGED, 'ENOENT') : sysShape(isMiss ? 'ENOENT' : code), code)
                }
            })

            it(`${name}: a file that is away when its state is read for the hash and is back right after it: ENOENT, the message does not name a parameter of another function`, async function() {
                for (let code of ['ENOENT', 'ENOTDIR']) {
                    build()
                    let old = snapshot(J('tar'))
                    let started = false
                    let n = 0
                    let f = {
                        ...fs,
                        createReadStream: (p, ...a) => {
                            started = started || path.resolve(String(p)) === R('src/b1/x.txt')
                            return fs.createReadStream(p, ...a)
                        },
                        lstatSync: (p, ...a) => {
                            if (started && path.resolve(String(p)) === R('src/s1/b.txt') && ++n === 1) {
                                throw nativeErr(code)
                            }
                            return fs.lstatSync(p, ...a)
                        },
                    }
                    assert.deepEqual([await outcome(() => run(f)), n > 0], [isSync(name) ? stateShape(MSG_CHANGED, 'ENOENT') : sysShape('ENOENT'), true], code)
                    assert.deepEqual(snapshot(J('tar')), old, code)
                }
            })

        }

        it(`fsSyncFolder: a file that disappears from the target while it is hashed is copied again`, async function() {
            let { fs: f, rec } = hookFs('createReadStream', 'tar/b1/x.txt', { before: () => fs.rmSync(R('tar/s1'), { recursive: true }) })
            assert.deepEqual([await outcome(() => LIST[6][1](f)), rec.n], [['ok', LIST[6][2](ENTS)], 1])
        })

        //資料夾之雜湊(opt.forFolder): 消失者自結果略去, 連同其內之項目(不計算檔案雜湊時亦然)
        let folderHash = (ents, forFile) => ents.map((e) => `${e}=${isFd(e) || forFile ? hashOf(e, ents) : ''}`).sort()
        for (let forFile of [true, false]) {
            it(`fsTreeFolderWithHash with opt.forFolder true and opt.forFile ${forFile}: a subfolder that disappears during the listing or before it is hashed is left out with everything in it; without opt.forFolder it stays`, async function() {
                let run = (f, forFolder) => outcome(async () => viewOf(await fsTreeFolderWithHashCore(J('src'), { fs: f, path, crypto, forFile, forFolder })))
                assert.deepEqual(await run(fs, true), ['ok', folderHash(ENTS, forFile)])
                let del = () => fs.rmSync(R('src/s1'), { recursive: true })
                let kept = ['a.txt', 'b1/', 'b1/x.txt', 'z.txt']
                for (let [when, hook] of [
                    ['before it is entered', () => hookFs('statSync', 'src/s1', { after: del })],
                    ['before it is read', () => hookFs('readdirSync', 'src/s1', { before: del })],
                    ['before it is hashed', () => onHash(del)],
                ]) {
                    build()
                    let { fs: f, rec } = hook()
                    assert.deepEqual([await run(f, true), rec.n], [['ok', folderHash(kept, forFile)], 1], when)
                }
                for (let del2 of [del, () => fs.rmSync(R('src/s1/s2'), { recursive: true })]) { //對照: 沒有給forFolder者, 該資料夾仍列出
                    build()
                    let { fs: f } = hookFs('readdirSync', del2 === del ? 'src/s1' : 'src/s1/s2', { before: del2 })
                    let ents = del2 === del ? [...kept, 's1/'] : ENTS.filter((e) => e !== 's1/s2/c.txt')
                    assert.deepEqual(await run(f, false), ['ok', ents.map((e) => `${e}=${!isFd(e) && forFile ? hashOf(e) : ''}`).sort()])
                }
            })
        }

        it(`fsTreeFolderWithHash with opt.forFolder true: only the content of the subfolder that disappeared is left out; one that is replaced by a file is not left out: ENOENT`, async function() {
            let run = (f) => outcome(async () => viewOf(await fsTreeFolderWithHashCore(J('src'), { fs: f, path, crypto, forFolder: true })))
            let { fs: f1 } = onHash(() => fs.rmSync(R('src/s1/s2'), { recursive: true }))
            assert.deepEqual(await run(f1), ['ok', folderHash(ENTS.filter((e) => !e.startsWith('s1/s2/')), true)])
            build()
            let { fs: f3 } = hookFs('createReadStream', 'src/a.txt', { before: () => fs.rmSync(R('src/b1'), { recursive: true }) }) //其後同層之資料夾連同其內容照列
            assert.deepEqual(await run(f3), ['ok', folderHash(ENTS.filter((e) => !e.startsWith('b1/')), true)])
            build()
            let { fs: f2 } = onHash(() => {
                fs.rmSync(R('src/s1/s2'), { recursive: true })
                fs.writeFileSync(R('src/s1/s2'), 'x')
            })
            assert.deepEqual(await run(f2), sysShape('ENOENT'))
        })

        //規則5: opt.forFolder之雜湊另行列舉該資料夾, 其略去之項目與所納入之檔案須與清單相符
        let withFolder = (f, o = {}) => outcome(async () => viewOf(await fsTreeFolderWithHashCore(J('src'), { fs: f, path, crypto, forFolder: true, ...o })))

        it(`fsTreeFolderWithHash with opt.forFolder true: a file or a subfolder that is away only while the hash of its folder is made: ENOENT, not a hash of a part of the files`, async function() {
            for (let forFile of [true, false]) {
                for (let [what, make] of [
                    ['the file can not be found when it is read', () => {
                        let n = 0
                        return {
                            ...fs,
                            createReadStream: (p, ...a) => {
                                if (path.resolve(String(p)) === R('src/s1/b.txt') && ++n === 1) {
                                    throw nativeErr('ENOENT')
                                }
                                return fs.createReadStream(p, ...a)
                            },
                        }
                    }],
                    ['the listing for the hash does not have the file', () => {
                        let n = 0
                        return {
                            ...fs,
                            readdirSync: (p, ...a) => {
                                let vs = fs.readdirSync(p, ...a)
                                return path.resolve(String(p)) === R('src/s1') && ++n === 2 ? vs.filter((v) => v !== 'b.txt') : vs //第1次為清單之列舉
                            },
                        }
                    }],
                    ['the listing for the hash does not have the subfolder', () => {
                        let n = 0
                        return {
                            ...fs,
                            readdirSync: (p, ...a) => {
                                let vs = fs.readdirSync(p, ...a)
                                return path.resolve(String(p)) === R('src/s1') && ++n === 2 ? vs.filter((v) => v !== 's2') : vs
                            },
                        }
                    }],
                    ['the folder itself can not be found when its hash is made', () => {
                        let started = false
                        let n = 0
                        return {
                            ...fs,
                            createReadStream: (p, ...a) => {
                                started = true
                                return fs.createReadStream(p, ...a)
                            },
                            lstatSync: (p, ...a) => {
                                if (started && path.resolve(String(p)) === R('src/s1') && ++n === 1) {
                                    throw nativeErr('ENOENT')
                                }
                                return fs.lstatSync(p, ...a)
                            },
                        }
                    }],
                ]) {
                    assert.deepEqual(await withFolder(make(), { forFile }), sysShape('ENOENT'), `${what} ${forFile}`)
                }
            }
        })

        it(`fsTreeFolderWithHash with opt.forFolder true: a file that is added after the listing and before the hash of its folder is made: ENOENT; a file deeper than opt.levelLimit is part of the hash and is not a difference`, async function() {
            let add = () => fs.writeFileSync(R('src/s1/s2/new.txt'), 'new')
            assert.deepEqual(await withFolder(onHash(add).fs), sysShape('ENOENT'))
            for (let levelLimit of [1, 2, '2', 3]) {
                build()
                let ents = ENTS.filter((e) => e.split('/').filter((v) => v !== '').length <= Number(levelLimit))
                assert.deepEqual(await withFolder(fs, { levelLimit }), ['ok', ents.map((e) => `${e}=${hashOf(e, ENTS)}`).sort()], String(levelLimit))
            }
            for (let [levelLimit, isOk] of [[2, true], [3, false]]) {
                build()
                let r = await withFolder(onHash(add).fs, { levelLimit })
                assert.deepEqual(isOk ? r[0] : r, isOk ? 'ok' : sysShape('ENOENT'), String(levelLimit))
            }
        })

        it(`fsTreeFolderWithHash with opt.forFolder true and opt.levelLimit: a file deeper than the list that is away while the hash of its folder is made and is back before the return: ENOENT, not a hash without it`, async function() {
            //規則10: 資料夾之雜湊所略去之項目不在清單內者, 亦轉交外層核對
            fs.mkdirSync(R('away'))
            let st = 0
            let f = {
                ...fs,
                createReadStream: (p, ...a) => {
                    let rel = path.relative(J('src'), String(p)).replaceAll('\\', '/')
                    if (st === 0 && rel === 's1/s2/c.txt') {
                        st = 1
                        fs.renameSync(R('src/s1/s2/c.txt'), R('away/c.txt'))
                    }
                    if (st === 1 && rel === 'z.txt') {
                        st = 2
                        fs.renameSync(R('away/c.txt'), R('src/s1/s2/c.txt'))
                    }
                    return fs.createReadStream(p, ...a)
                },
            }
            assert.deepEqual([await withFolder(f, { levelLimit: 1 }), st], [sysShape('ENOENT'), 2])
        })

        it(`fsTreeFolderWithHash with opt.forFolder true: a directory link in the folder fails with ENOTDIR every time, not with a code that asks for another attempt`, async function() {
            makeLink(J('tar'), R('src/lk'))
            for (let i = 0; i < 2; i++) {
                assert.deepEqual(await withFolder(fs), stateShape('invalid fd: must be an existing folder', 'ENOTDIR'))
            }
            assert.deepEqual((await withFolder(fs, { forFolder: false }))[0], 'ok')
        })

        it(`fsTreeFolderWithHash with opt.forFolder true: a folder that disappears after its own hash was made, while its files are hashed, is left out with everything in it`, async function() {
            let n = 0
            let f = {
                ...fs,
                createReadStream: (p, ...a) => {
                    if (path.resolve(String(p)) === R('src/s1/b.txt') && ++n === 2) { //第1次為計算s1之雜湊, 第2次為計算該檔本身
                        fs.rmSync(R('src/s1'), { recursive: true })
                    }
                    return fs.createReadStream(p, ...a)
                },
            }
            let r = await outcome(async () => viewOf(await fsTreeFolderWithHashCore(J('src'), { fs: f, path, crypto, forFolder: true })))
            assert.deepEqual([r, n], [['ok', folderHash(ENTS.filter((e) => !e.startsWith('s1/')), true)], 2])
        })

        it(`fsTreeFolderWithHash with opt.forFolder true: a folder that disappears after some of its files were hashed is left out, not listed with the hash of a part of its files`, async function() {
            for (let forFile of [true, false]) {
                build()
                let run = (f) => outcome(async () => viewOf(await fsTreeFolderWithHashCore(J('src'), { fs: f, path, crypto, forFile, forFolder: true })))
                let { fs: f, rec } = hookFs('createReadStream', 'src/s1/s2/c.txt', { before: () => fs.rmSync(R('src/s1'), { recursive: true }) }) //計算s1之雜湊時b.txt已算完
                assert.deepEqual([await run(f), rec.n], [['ok', folderHash(ENTS.filter((e) => !e.startsWith('s1/')), forFile)], 1], String(forFile))
            }
        })

    })

    describe(`有略去者於回傳前核對: 清單不完整者以ENOENT失敗(R-FS-LIST-01規則7)`, function() {

        let LISTS = LIST.filter(([name]) => !isSync(name))

        //moveAway, 於readdirSync(fpAt)之前或開始讀取fpAt時, 把fpMove改名移開(真的改名); back於其後第一次對fpBack呼叫lstatSync或statSync之前放回(null者不放回); rec記是否移開與放回
        let moveAway = (name, relAt, relMove, back = null) => {
            let rec = { away: 0, back: 0 }
            let from = R(relMove)
            let to = J('away')
            let f = { ...fs }
            f[name] = (p, ...a) => {
                if (rec.away === 0 && path.resolve(String(p)) === R(relAt)) {
                    rec.away++
                    fs.renameSync(from, to)
                }
                return fs[name](p, ...a)
            }
            for (let k of ['lstatSync', 'statSync']) {
                f[k] = (p, ...a) => {
                    if (back !== null && rec.away === 1 && rec.back === 0 && back(path.resolve(String(p)), k)) {
                        rec.back++
                        fs.renameSync(to, from)
                    }
                    return fs[k](p, ...a)
                }
            }
            return { fs: f, rec }
        }

        for (let [name, run] of LISTS) {

            it(`${name}: a subfolder that is moved away while it is read and is back before the return: ENOENT, not a list without its content`, async function() {
                let { fs: f, rec } = moveAway('readdirSync', 'src/s1', 'src/s1', (p) => p === R('src/z.txt')) //其後處理下一項時放回
                assert.deepEqual([await outcome(() => run(f)), rec], [sysShape('ENOENT'), { away: 1, back: 1 }])
            })

            it(`${name}: an item that can not be found when its state is read and is back right after it: ENOENT, a subfolder is not listed as a file`, async function() {
                for (let rel of ['src/s1', 'src/z.txt', 'src/s1/s2']) {
                    for (let code of ['ENOENT', 'ENOTDIR']) {
                        let n = 0
                        let { fs: f } = faultFs(R(rel), ['statSync'], () => (++n === 1 ? nativeErr(code) : null))
                        assert.deepEqual([await outcome(() => run(f)), n > 0], [sysShape('ENOENT'), true], `${rel} ${code}`)
                    }
                }
            })

            it(`${name}: an item that disappears before its kind is known is not listed, the rest is complete`, async function() {
                for (let [rel, ents] of [
                    ['s1', ENTS.filter((e) => !e.startsWith('s1/'))],
                    ['s1/s2', ENTS.filter((e) => !e.startsWith('s1/s2/'))],
                    ['z.txt', ENTS.filter((e) => e !== 'z.txt')],
                ]) {
                    build()
                    let { fs: f, rec } = hookFs('statSync', `src/${rel}`, { before: () => fs.rmSync(R(`src/${rel}`), { recursive: true }) })
                    assert.deepEqual([await outcome(() => run(f)), rec.n], [['ok', LIST.find((v) => v[0] === name)[2](ents)], 1], rel)
                }
            })

            it(`${name}: the folder itself is moved away during the listing and stays away, or is replaced by a file: the message of the folder, ENOENT or ENOTDIR`, async function() {
                let { fs: f, rec } = moveAway('readdirSync', 'src/s1', 'src')
                assert.deepEqual([await outcome(() => run(f)), rec.away], [stateShape('invalid fd: must be an existing folder', 'ENOENT'), 1])
                fs.rmSync(J('away'), { recursive: true })
                build()
                let { fs: f2 } = hookFs('readdirSync', 'src/s1', {
                    before: () => {
                        fs.rmSync(J('src'), { recursive: true })
                        fs.writeFileSync(J('src'), 'x')
                    },
                })
                assert.deepEqual(await outcome(() => run(f2)), stateShape('invalid fd: must be an existing folder', 'ENOTDIR'))
            })

            it(`${name}: the folder is back while the items are checked: the items are found again, ENOENT; it is gone after that check: the message of the folder`, async function() {
                let gone = () => fs.rmSync(R('src/s1'), { recursive: true })
                //略去s1之後, 核對時依序取根、s1、根之狀態: 於核對之第2次取根之前移開根
                let n = 0
                let started = false
                let f = {
                    ...fs,
                    readdirSync: (p, ...a) => {
                        if (path.resolve(String(p)) === R('src/s1') && !started) {
                            gone()
                            started = true
                        }
                        return fs.readdirSync(p, ...a)
                    },
                    lstatSync: (p, ...a) => {
                        if (started && path.resolve(String(p)) === J('src') && ++n === 2) {
                            fs.renameSync(J('src'), J('away'))
                        }
                        return fs.lstatSync(p, ...a)
                    },
                }
                let r = await outcome(() => run(f))
                assert.deepEqual([r, n], [stateShape('invalid fd: must be an existing folder', 'ENOENT'), 2])
                fs.rmSync(J('away'), { recursive: true })
            })

            it(`${name}: the state of an item that was left out can not be read any more: the code is reported`, async function() {
                for (let code of CODES) {
                    build()
                    let n = 0
                    let f = {
                        ...fs,
                        readdirSync: (p, ...a) => {
                            if (path.resolve(String(p)) === R('src/s1') && n === 0) {
                                n = 1
                                fs.rmSync(R('src/s1'), { recursive: true })
                            }
                            return fs.readdirSync(p, ...a)
                        },
                        lstatSync: (p, ...a) => {
                            if (n > 0 && path.resolve(String(p)) === R('src/s1') && ++n > 2) { //第1次為讀取失敗後之重取
                                throw nativeErr(code)
                            }
                            return fs.lstatSync(p, ...a)
                        },
                    }
                    assert.deepEqual([await outcome(() => run(f)), n > 2], [sysShape(code), true], code)
                }
            })

        }

        for (let [name, run] of LISTS.filter(([name]) => HASHED.includes(name))) {

            it(`${name}: a file, its folder or the folder itself that is moved away while a file is hashed and is back before the return: ENOENT`, async function() {
                for (let rel of ['src/s1/b.txt', 'src/s1', 'src']) { //根移開者, 開始讀取之檔亦取不到
                    build()
                    let { fs: f, rec } = moveAway('createReadStream', 'src/b1/x.txt', rel, (p, k) => k === 'lstatSync' && p === J('src')) //核對之第1步取根時放回: 根仍在而略去之項目已存在
                    assert.deepEqual([await outcome(() => run(f)), rec], [sysShape('ENOENT'), { away: 1, back: 1 }], rel)
                }
            })

        }

        it(`opt.excludeNames: an excluded subfolder whose state can not be found at first is left out without ENOENT`, function() {
            let n = 0
            let { fs: f } = faultFs(R('src/s1'), ['statSync'], () => (++n === 1 ? nativeErr('ENOENT') : null))
            let r = viewOf(fsTreeFolderCore(J('src'), { fs: f, path, excludeNames: ['s1'] }))
            assert.deepEqual([r, n], [['a.txt', 'b1/', 'b1/x.txt', 'z.txt'], 1])
        })

        it(`nothing is left out: the folder's state is not read again; something is left out: twice more`, async function() {
            for (let [name, run] of LISTS) {
                let count = async (act) => {
                    build()
                    let n = 0
                    let done = false
                    let f = {
                        ...fs,
                        lstatSync: (p, ...a) => {
                            n += path.resolve(String(p)) === J('src') ? 1 : 0
                            return fs.lstatSync(p, ...a)
                        },
                        readdirSync: (p, ...a) => {
                            if (act && !done && path.resolve(String(p)) === R('src/s1')) {
                                done = true
                                fs.rmSync(R('src/s1'), { recursive: true })
                            }
                            return fs.readdirSync(p, ...a)
                        },
                    }
                    await run(f)
                    return n
                }
                let n0 = await count(false)
                assert.equal(await count(true) - n0, 2, name)
            }
        })

    })

    describe(`名稱無法以字串還原之項目: 取不到狀態而上層之列舉仍有該名者不得靜默漏列(R-FS-LIST-01規則11)`, function() {

        //makeBad, 於資料夾fd內建立名稱不是有效Unicode之項目(Windows為孤立代理碼元, 其他平台為無效之UTF-8位元組), 資料夾者內含一檔: Node以U+FFFD代替該部分, 故以所列之名稱取狀態恆為不存在; 回傳{ name, remove }, 檔案系統不接受此種名稱者回null
        let makeBad = (fd, isFolder = false) => {
            let fp = Buffer.concat([Buffer.from(`${fd}${path.sep}n`), Buffer.from(process.platform === 'win32' ? [0xed, 0xa0, 0x80] : [0xff])])
            let fpIn = Buffer.concat([fp, Buffer.from(`${path.sep}in.txt`)])
            try {
                if (isFolder) {
                    fs.mkdirSync(fp)
                    fs.writeFileSync(fpIn, 'in')
                }
                else {
                    fs.writeFileSync(fp, 'bad')
                }
            }
            catch (err) {
                return null
            }
            let name = fs.readdirSync(fd).find((v) => v.includes(String.fromCharCode(0xfffd)))
            assert.throws(() => fs.lstatSync(path.join(fd, name)), { code: 'ENOENT' }) //前提
            return {
                name,
                remove: () => {
                    if (isFolder) {
                        fs.unlinkSync(fpIn)
                        fs.rmdirSync(fp)
                    }
                    else {
                        fs.unlinkSync(fp)
                    }
                },
            }
        }

        //withBad, 於fd內有此種項目時執行fun(名稱), 其後移除該項目; 檔案系統不接受此種名稱者略過該案
        let withBad = async (t, fd, isFolder, fun) => {
            let bad = makeBad(fd, isFolder)
            if (bad === null) {
                t.skip()
            }
            try {
                await fun(bad.name)
            }
            finally {
                bad.remove()
            }
        }

        let run = (name, f, o) => outcome(() => LIST.find((v) => v[0] === name)[1](f, o))
        let want = (name, ents) => ['ok', LIST.find((v) => v[0] === name)[2](ents)]
        let LISTING = ['fsTreeFolder', 'fsGetFilesInFolder', 'fsGetFoldersInFolder']
        let HASHING = HASHED.filter((name) => !isSync(name))

        it(`a file with such a name: it is listed as a file that is not a link; the functions that hash fail with ENOENT`, async function() {
            await withBad(this, J('src'), false, async (bad) => {
                for (let name of LISTING) {
                    assert.deepEqual(await run(name, fs), want(name, [...ENTS, bad]), name)
                }
                let v = fsTreeFolderCore(J('src'), { fs, path, useLinkKind: true }).find((v) => v.name === bad)
                assert.deepEqual([v.isFolder, v.linkKind], [false, 'none'])
                for (let name of HASHING) {
                    assert.deepEqual(await run(name, fs), sysShape('ENOENT'), name)
                }
                assert.deepEqual(await run('fsTreeFolderWithHash', fs, { forFolder: true }), sysShape('ENOENT'))
            })
        })

        it(`a folder with such a name: its content can not be read, ENOENT; it is listed as a folder when opt.levelLimit does not reach its content`, async function() {
            await withBad(this, J('src'), true, async (bad) => {
                for (let name of [...LISTING, ...HASHING]) {
                    assert.deepEqual(await run(name, fs), sysShape('ENOENT'), name)
                }
                for (let name of LISTING) {
                    assert.deepEqual(await run(name, fs, { levelLimit: 1 }), want(name, ['a.txt', 'b1/', 's1/', 'z.txt', `${bad}/`]), name)
                }
            })
        })

        it(`fsSyncFolder: such a file in the source or in the target: ENOENT, nothing is deleted or written`, async function() {
            let old = snapshot(J('tar'))
            await withBad(this, J('src'), false, async () => {
                assert.deepEqual(await run('fsSyncFolder', fs), stateShape(MSG_CHANGED, 'ENOENT'))
            })
            assert.deepEqual(snapshot(J('tar')), old)
            await withBad(this, R('tar/s1'), false, async () => {
                assert.deepEqual(await outcome(() => fsSyncFolderCore(J('src'), J('tar'), { fs, path, crypto })), sysShape('ENOENT'))
            })
            assert.deepEqual(snapshot(J('tar')), old)
        })

        //以替身重現(不依檔案系統): 該項目之狀態恆為不存在, 而上層之列舉仍有該名
        it(`the state of an item can never be found and the folder still lists its name: a file is listed as a file, a folder that has to be entered and the functions that hash fail with ENOENT`, async function() {
            for (let rel of ['src/z.txt', 'src/s1/b.txt', 'src/s1', 'src/s1/s2']) {
                for (let code of ['ENOENT', 'ENOTDIR']) {
                    let { fs: f } = faultFs(R(rel), ['statSync', 'lstatSync', 'readdirSync'], () => nativeErr(code))
                    let isFolder = !rel.endsWith('.txt')
                    for (let name of LISTING) {
                        assert.deepEqual(await run(name, f), isFolder ? sysShape('ENOENT') : want(name, ENTS), `${name} ${rel} ${code}`)
                    }
                    for (let name of HASHING) {
                        assert.deepEqual(await run(name, f), sysShape('ENOENT'), `${name} ${rel} ${code}`)
                    }
                }
            }
        })

        it(`the state of an item can not be found twice and the item is back at the next look: ENOENT, also when the item is a folder`, async function() {
            for (let rel of ['src/z.txt', 'src/s1']) {
                for (let name of [...LISTING, ...HASHING]) {
                    let n = 0
                    let { fs: f } = faultFs(R(rel), ['statSync', 'lstatSync'], () => (++n <= 2 ? nativeErr('ENOENT') : null)) //逐項之statSync與緊接之lstatSync
                    assert.deepEqual([await run(name, f), n > 2], [sysShape('ENOENT'), true], `${name} ${rel}`)
                }
            }
        })

        it(`an item that was left out is found neither by its state nor in its folder: the folder is listed once more for all items of the same folder, not at all when nothing was left out`, async function() {
            for (let name of [...LISTING, ...HASHING]) {
                let ns = []
                for (let rels of [[], ['src/a.txt', 'src/z.txt']]) {
                    build()
                    let n = 0
                    let done = false
                    let f = {
                        ...fs,
                        statSync: (p, ...a) => {
                            if (!done && path.resolve(String(p)) === R('src/a.txt')) {
                                done = true
                                rels.forEach((rel) => fs.unlinkSync(R(rel)))
                            }
                            return fs.statSync(p, ...a)
                        },
                        readdirSync: (p, ...a) => {
                            n += path.resolve(String(p)) === J('src') ? 1 : 0
                            return fs.readdirSync(p, ...a)
                        },
                    }
                    assert.deepEqual(await run(name, f), want(name, ENTS.filter((e) => !rels.includes(`src/${e}`))), name)
                    ns.push(n)
                }
                assert.deepEqual(ns, [1, 3], name) //有略去者: 判定時一次(同一資料夾共用), 回傳前之核對一次
            }
        })

        it(`an item was left out and its folder can not be listed at the check: the system error code, not a list without the item`, async function() {
            for (let name of [...LISTING, ...HASHING]) {
                build()
                let n = 0
                let f = {
                    ...fs,
                    statSync: (p, ...a) => {
                        if (path.resolve(String(p)) === R('src/z.txt')) {
                            fs.rmSync(R('src/z.txt'), { force: true })
                        }
                        return fs.statSync(p, ...a)
                    },
                    readdirSync: (p, ...a) => {
                        if (path.resolve(String(p)) === J('src') && ++n === 3) { //第3次為回傳前之核對
                            throw nativeErr('EPERM')
                        }
                        return fs.readdirSync(p, ...a)
                    },
                }
                assert.deepEqual([await run(name, f), n], [sysShape('EPERM'), 3], name)
            }
        })

    })

    describe(`fsSyncFolder: 刪除之前重新列舉來源(R-FS-LIST-01規則8)`, function() {

        let [, sync, want] = LIST[6]

        //listed, 列舉src(不含withFileTypes)之第n次之結果以change(n, 名稱清單)改寫; rec.n為次數
        let listed = (change, more = {}) => {
            let rec = { n: 0, writes: 0 }
            let f = {
                ...fs,
                ...more,
                readdirSync: (p, ...a) => {
                    let vs = fs.readdirSync(p, ...a)
                    return path.resolve(String(p)) === J('src') && !(a[0] && a[0].withFileTypes) ? change(++rec.n, vs) : vs
                },
            }
            for (let k of ['unlinkSync', 'rmSync', 'rmdirSync', 'createWriteStream', 'copyFileSync', 'mkdirSync']) {
                let g = f[k]
                f[k] = (...a) => {
                    rec.writes++
                    return g(...a)
                }
            }
            return { fs: f, rec }
        }

        it(`an item that is not in the first listing and is in the second or the third one: EBUSY, nothing is deleted or written; a file and a folder with its content`, async function() {
            for (let name of ['z.txt', 's1']) {
                for (let at of [2, 3]) {
                    build()
                    let old = snapshot(fdBase)
                    let { fs: f, rec } = listed((n, vs) => (n < at ? vs.filter((v) => v !== name) : vs))
                    assert.deepEqual([await outcome(() => sync(f)), rec], [stateShape(MSG_CHANGED, 'EBUSY'), { n: at, writes: 0 }], `${name} ${at}`)
                    assert.deepEqual(snapshot(fdBase), old, name)
                }
            }
        })

        it(`an item that is not in the first listing, and is in a later one with another letter case than in the target: EBUSY, nothing is deleted or written`, async function() {
            //不分大小寫之檔案系統上, 二者為同一項目; 刪除之即刪掉有效之檔
            for (let [from, to] of [['z.txt', 'Z.txt'], ['s1', 'S1']]) {
                build()
                fs.renameSync(R(`src/${from}`), R(`src/${to}`))
                let old = snapshot(fdBase)
                let { fs: f, rec } = listed((n, vs) => (n === 1 ? vs.filter((v) => v !== to) : vs))
                assert.deepEqual([await outcome(() => sync(f)), rec], [stateShape(MSG_CHANGED, 'EBUSY'), { n: 2, writes: 0 }], to)
                assert.deepEqual(snapshot(fdBase), old, to)
            }
        })

        it(`the source is listed again only after 30 ms, twice, and the target is changed after that`, async function() {
            //以次序與所給之毫秒驗, 不量經過之時間(機器忙碌時, 沒有等待者亦可能相隔30毫秒以上)
            let seq = []
            let { fs: f } = listed((n, vs) => {
                seq.push('list')
                return vs
            })
            for (let k of ['unlinkSync', 'rmSync', 'createWriteStream']) {
                let g = f[k]
                f[k] = (...a) => {
                    seq.push('change')
                    return g(...a)
                }
            }
            let t = globalThis.setTimeout
            globalThis.setTimeout = (fun, ms, ...a) => {
                let run = () => {
                    if (ms === 30) {
                        seq.push('30 ms')
                    }
                    fun(...a)
                }
                return t(run, ms)
            }
            let r = null
            try {
                r = await outcome(() => sync(f))
            }
            finally {
                globalThis.setTimeout = t
            }
            assert.deepEqual([r[0], seq.slice(0, 6)], ['ok', ['list', '30 ms', 'list', '30 ms', 'list', 'change']])
        })

        it(`an item that is new in a later listing and that the target does not have: not a failure; the next sync copies it`, async function() {
            let { fs: f, rec } = listed((n, vs) => {
                if (n === 2) {
                    fs.writeFileSync(R('src/new.txt'), 'new')
                }
                return fs.readdirSync(J('src'))
            })
            assert.deepEqual([await outcome(() => sync(f)), rec.n], [['ok', want(ENTS)], 3])
            assert.deepEqual([(await outcome(() => sync(fs)))[0], fs.readFileSync(R('tar/new.txt'), 'utf8')], ['ok', 'new'])
        })

        it(`a folder of the target that becomes a link while the source is listed again: EINVAL, the folder that it points to is unchanged`, async function() {
            fs.mkdirSync(R('tar/xd'))
            fs.writeFileSync(R('tar/xd/q.txt'), 'q')
            fs.mkdirSync(R('other'))
            fs.writeFileSync(R('other/q.txt'), 'other')
            let { fs: f, rec } = listed((n, vs) => {
                if (n === 3) {
                    fs.rmSync(R('tar/xd'), { recursive: true })
                    fs.symlinkSync(J('other'), R('tar/xd'), 'junction')
                }
                return vs
            })
            assert.deepEqual([await outcome(() => sync(f)), rec], [stateShape('invalid sync target: must not be or cross a link inside fdTar', 'EINVAL'), { n: 3, writes: 0 }])
            assert.deepEqual([fs.readFileSync(R('other/q.txt'), 'utf8'), fs.existsSync(R('tar/extra.txt'))], ['other', true])
            fs.unlinkSync(R('tar/xd'))
        })

        it(`an item that disappears while the source is listed again: ENOENT at once when it is, contains or is inside an item that is about to be deleted, otherwise that listing does not count`, async function() {
            for (let [what, rel, isBad] of [
                ['another subfolder', 'b1', false],
                ['another file', 'tmp.txt', false],
                ['the folder that contains the item to delete', 's1', true], //目標多出s1/s2/more.txt
                ['a file whose name only begins with the name of the item to delete', 'extra.txt2', false],
                ['the item to delete', 'extra.txt', true],
                ['the item to delete, with another letter case', 'EXTRA.txt', true],
                ['a folder to delete, with another letter case', 'XD', true],
                ['an item below a folder to delete', 'xd/sub', true],
                ['an item that the target does not have, below a folder to delete', 'xd/new', true],
            ]) {
                for (let at of [2, 3]) {
                    build()
                    fs.writeFileSync(R('tar/b1/x.txt'), 'x') //內容同來源, 不需複製
                    fs.mkdirSync(R('tar/xd/sub'), { recursive: true })
                    let old = snapshot(J('tar'))
                    let { fs: f, rec } = listed((n, vs) => {
                        if (n !== at) {
                            return vs
                        }
                        fs.rmSync(R(`src/${rel}`), { recursive: true, force: true })
                        return [...new Set([...vs, rel])] //列舉所得而取狀態時已不在
                    })
                    let r = await outcome(() => sync(f))
                    assert.deepEqual([isBad ? r : r[0], rec.n], [isBad ? sysShape('ENOENT') : 'ok', isBad ? at : 4], `${what} ${at}`)
                    if (isBad) {
                        assert.deepEqual([snapshot(J('tar')), rec.writes], [old, 0], what)
                    }
                    else {
                        assert.deepEqual([fs.existsSync(R('tar/extra.txt')), fs.readFileSync(R('tar/b1/x.txt'), 'utf8')], [false, 'x'], what) //以首次列舉為準
                    }
                }
            }
        })

        it(`a listing in which an item disappears does not count and the source is listed again, five times at most after the first one; without two listings that count: ENOENT, nothing is deleted or written`, async function() {
            for (let [bads, n, isOk] of [
                [[2], 4, true],
                [[3], 4, true],
                [[2, 4], 5, true],
                [[2, 3, 4], 6, true],
                [[2, 3, 4, 5], 6, false],
                [[3, 4, 5, 6], 6, false],
                [[2, 3, 4, 5, 6], 6, false],
            ]) {
                build()
                let old = snapshot(J('tar'))
                let { fs: f, rec } = listed((k, vs) => (bads.includes(k) ? [...vs, 'tmp.txt'] : vs)) //列舉所得而取狀態時已不在
                let r = await outcome(() => sync(f))
                assert.deepEqual([r, rec.n], [isOk ? ['ok', want(ENTS)] : sysShape('ENOENT'), n], bads.join(','))
                if (!isOk) {
                    assert.deepEqual([snapshot(J('tar')), rec.writes], [old, 0], bads.join(','))
                }
            }
        })

        it(`a file to write that is not in the last listing: ENOENT before anything is deleted or written; one that is back in the last listing, or that does not have to be written, is not a failure`, async function() {
            for (let [name, at, isBad] of [
                ['z.txt', [3], true],
                ['z.txt', [2, 3], true],
                ['s1', [3], true], //其內之檔將寫入
                ['z.txt', [2], false],
                ['b1', [3], false], //其內之檔內容相同
            ]) {
                build()
                fs.writeFileSync(R('tar/b1/x.txt'), 'x')
                fs.rmSync(R('tar/s1/s2/more.txt'))
                let old = snapshot(J('tar'))
                let { fs: f, rec } = listed((n, vs) => (at.includes(n) ? vs.filter((v) => v !== name) : vs))
                assert.deepEqual([await outcome(() => sync(f)), rec.n], [isBad ? stateShape(MSG_CHANGED, 'ENOENT') : ['ok', want(ENTS)], 3], `${name} ${at}`)
                if (isBad) {
                    assert.deepEqual([snapshot(J('tar')), rec.writes], [old, 0], name)
                }
            }
        })

        it(`the names of the target differ in letter case only and a source file is moved away before the source is listed again: ENOENT, the target keeps its files`, async function() {
            fs.renameSync(R('tar/a.txt'), R('tar/A.TXT'))
            fs.renameSync(R('tar/z.txt'), R('tar/Z.TXT'))
            let old = snapshot(J('tar'))
            let { fs: f, rec } = listed((n, vs) => {
                if (n === 2) {
                    fs.unlinkSync(R('src/a.txt'))
                }
                return fs.readdirSync(J('src'))
            })
            assert.deepEqual([await outcome(() => sync(f)), rec], [stateShape(MSG_CHANGED, 'ENOENT'), { n: 3, writes: 0 }])
            assert.deepEqual(snapshot(J('tar')), old)
        })

        it(`another program saves a file as "remove the old file, rename the temporary file" while each listing reads the folder: the file is seen in a later listing, EBUSY, the target keeps it`, async function() {
            fs.writeFileSync(R('tar/z.txt'), 'z')
            let old = snapshot(J('tar'))
            let { fs: f, rec } = listed((n, vs) => {
                let up = vs.filter((v) => v !== 'z.txt')
                return n === 1 ? up : (n <= 3 ? [...up, 'z.tmp'] : vs) //第1次於舊檔移除後而暫存檔寫出前, 其後兩次於讀取後暫存檔即改名(取狀態時已不在)
            })
            assert.deepEqual([await outcome(() => sync(f)), rec], [stateShape(MSG_CHANGED, 'EBUSY'), { n: 4, writes: 0 }])
            assert.deepEqual(snapshot(J('tar')), old)
        })

        it(`the listings agree: the additional items of the target are deleted; without an item to delete the source is listed once, otherwise three times`, async function() {
            let { fs: f, rec } = listed((n, vs) => vs)
            assert.deepEqual([await outcome(() => sync(f)), rec.n], [['ok', want(ENTS)], 3])
            fs.writeFileSync(R('src/a.txt'), 'a2') //只有變更而沒有多出者
            let { fs: f2, rec: r2 } = listed((n, vs) => vs)
            assert.deepEqual([(await outcome(() => sync(f2)))[0], r2.n, fs.readFileSync(R('tar/a.txt'), 'utf8')], ['ok', 1, 'a2'])
            let { fs: f3, rec: r3 } = listed((n, vs) => vs) //完全相同
            assert.deepEqual([(await outcome(() => sync(f3)))[1][0], r3.n, r3.writes], [false, 1, 0])
        })

        it(`a file of the target that is moved away before it is hashed and is back before the source is copied: not a failure, the target becomes the same as the source`, async function() {
            let rec = []
            let f = {
                ...fs,
                createReadStream: (p, ...a) => {
                    let at = path.resolve(String(p))
                    if (rec.length === 0 && at === R('tar/b1/x.txt')) {
                        rec.push('away')
                        fs.renameSync(R('tar/s1/b.txt'), J('away'))
                    }
                    else if (rec.length === 1 && at === R('tar/z.txt')) {
                        rec.push('back')
                        fs.renameSync(J('away'), R('tar/s1/b.txt'))
                    }
                    return fs.createReadStream(p, ...a)
                },
            }
            assert.deepEqual([await outcome(() => sync(f)), rec], [['ok', want(ENTS)], ['away', 'back']])
        })

        it(`a later listing fails: its error, nothing is deleted or written`, async function() {
            for (let [what, second, shape] of [
                ['the source can not be read', () => {
                    throw nativeErr('EPERM')
                }, sysShape('EPERM')],
                ['the source is gone', () => {
                    fs.rmSync(J('src'), { recursive: true })
                    return fs.readdirSync(J('src'))
                }, sysShape('ENOENT')],
            ]) {
                for (let at of [2, 3]) {
                    build()
                    let old = snapshot(J('tar'))
                    let { fs: f, rec } = listed((n, vs) => (n === at ? second(vs) : vs))
                    assert.deepEqual([await outcome(() => sync(f)), rec], [shape, { n: at, writes: 0 }], what)
                    assert.deepEqual(snapshot(J('tar')), old, what)
                }
            }
        })

        it(`a later listing has the same name as another kind: it does not keep the item of the target`, async function() {
            //來源於首次列舉之後以同名之資料夾出現: 目標多出之檔照刪
            let { fs: f, rec } = listed((n, vs) => {
                if (n === 2) {
                    fs.mkdirSync(R('src/extra.txt'))
                }
                return fs.readdirSync(J('src'))
            })
            assert.deepEqual([await outcome(() => sync(f)), rec.n], [['ok', want(ENTS)], 3])
        })

        it(`a file or a folder that was renamed in letter case only: the sync succeeds and the target has the new name`, async function() {
            fs.renameSync(R('src/z.txt'), R('src/Z.txt'))
            fs.renameSync(R('src/b1'), R('src/B1'))
            assert.deepEqual(await outcome(async () => {
                let b = await fsSyncFolderCore(J('src'), J('tar'), { fs, path, crypto })
                return [b, fs.readdirSync(J('tar')).sort(), fs.readFileSync(R('tar/Z.txt'), 'utf8'), fs.readdirSync(R('tar/B1'))]
            }), ['ok', [true, ['B1', 'Z.txt', 'a.txt', 's1'], 'z', ['x.txt']]])
        })

        it(`Windows: a mount-point junction in the source whose target was deleted: ENOENT, the target is unchanged; the listing contains it`, async function() {
            //lstat與stat對此種目錄連結皆拋ENOENT(與途中消失者同): 同步不得視同來源沒有而刪除目標之同名項目
            fs.mkdirSync(J('mt'))
            if (!makeMountLink(J('mt'), R('src/lk'))) {
                this.skip()
            }
            try {
                fs.rmdirSync(J('mt'))
                assert.throws(() => fs.lstatSync(R('src/lk/.')), { code: 'ENOENT' })
                fs.mkdirSync(R('tar/lk'))
                fs.writeFileSync(R('tar/lk/x.txt'), 'x')
                let old = snapshot(J('tar'))
                assert.deepEqual(await outcome(() => sync(fs)), sysShape('ENOENT'))
                assert.deepEqual(snapshot(J('tar')), old)
                assert.deepEqual(await outcome(() => LIST[0][1](fs)), ['ok', LIST[0][2]([...ENTS, 'lk'])])
            }
            finally {
                fs.rmdirSync(R('src/lk')) //懸空者須先拆, removeSandbox之走訪遇之即拋錯
            }
        })

        it(`a source file that is replaced by a folder, or disappears, while the files are copied: the message names fdSrc`, async function() {
            for (let [act, code] of [
                [() => {
                    fs.unlinkSync(R('src/z.txt'))
                    fs.mkdirSync(R('src/z.txt'))
                }, 'EISDIR'],
                [() => fs.unlinkSync(R('src/z.txt')), 'ENOENT'],
            ]) {
                build()
                let done = false
                let f = {
                    ...fs,
                    createWriteStream: (...a) => {
                        if (!done) {
                            done = true
                            act()
                        }
                        return fs.createWriteStream(...a)
                    },
                }
                assert.deepEqual([await outcome(() => sync(f)), done], [stateShape(MSG_CHANGED, code), true], code)
            }
        })

    })

    describe(`另一行程連續改寫資料夾內之檔案`, function() {

        it(`another process rewrites a file of the folder with fsWriteTextAtomic about every 8 ms: 60 rounds of fsGetFilesWithHashInFolder without a rejection`, async function() {
            this.timeout(120000)
            let flag = J('stop')
            let code = [
                `import fs from 'fs'`,
                `import w from ${JSON.stringify(pathToFileURL(path.resolve('./src/fsWriteTextAtomic.mjs')).href)}`,
                `let t = Date.now()`,
                `let n = 0`,
                `let iv = setInterval(() => {`,
                `    if (fs.existsSync(${JSON.stringify(flag)}) || Date.now() - t > 90000) {`,
                `        clearInterval(iv)`,
                `        process.stdout.write('\\nEND ' + n + '\\n')`,
                `        return`,
                `    }`,
                `    if (w(${JSON.stringify(R('src/a.txt'))}, 'r' + n).error === undefined && ++n === 1) {`,
                `        process.stdout.write('OPEN\\n')`,
                `    }`,
                `}, 8)`,
            ].join('\n')
            let c = spawn(process.execPath, ['--input-type=module', '-e', code], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
            let buf = ''
            let exited = new Promise((resolve) => c.on('exit', resolve))
            await new Promise((resolve, reject) => {
                c.stdout.on('data', (b) => {
                    buf += String(b)
                    if (buf.includes('OPEN')) {
                        resolve()
                    }
                })
                c.on('exit', () => reject(new Error('the writer ended before the first write')))
            })
            let rs = []
            try {
                for (let i = 0; i < 60; i++) {
                    let r = await outcome(() => fsGetFilesWithHashInFolder(J('src')))
                    rs.push(r[0] === 'ok' ? 'ok' : JSON.stringify(r))
                }
            }
            finally {
                fs.writeFileSync(flag, '')
                await exited
            }
            assert.deepEqual(rs.filter((v) => v !== 'ok'), [])
            assert.ok(Number(/END (\d+)/.exec(buf)[1]) > 1, buf) //其間確有改寫
        })

    })

})
