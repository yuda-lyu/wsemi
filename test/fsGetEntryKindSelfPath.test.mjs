import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import fsGetEntryKind from '../src/fsGetEntryKind.mjs'
import fsGetEntryKindCore from '../src/fsGetEntryKindCore.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'


//opt.useSelfPath(R-FS-ENTRYKIND-01): 判定寫法所指之項目本身: 尾端之分隔字元與'.'段不使連結被跟進; '..'段依作業系統之實際位置


let __dirname = path.dirname(fileURLToPath(import.meta.url))
let isWin = process.platform === 'win32'
let TAILS = ['', '/', '///', '/.', '/./', '/.//.', ...(isWin ? ['\\', '\\.', '\\.\\'] : [])]


//spy, 只提供lstatSync之fs替身, 記錄查詢之路徑
let spy = () => {
    let calls = []
    return {
        calls,
        fs: {
            lstatSync: (p) => {
                calls.push(p)
                return { isSymbolicLink: () => false, isDirectory: () => false, isFile: () => true }
            }
        }
    }
}


describe(`fsGetEntryKind opt.useSelfPath`, function() {

    let root = path.join(__dirname, '_tmp', 'fsGetEntryKindSelfPath')
    let fd = (...a) => path.join(root, ...a)
    let on = (p) => fsGetEntryKind(p, { useSelfPath: true })
    let onCore = (p) => fsGetEntryKindCore(p, { fs, useSelfPath: true })

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(fd('tgt'), { recursive: true })
        fs.mkdirSync(fd('other', 'inner'), { recursive: true })
        fs.writeFileSync(fd('a.txt'), 'A')
        fs.writeFileSync(fd('other', 'x.txt'), 'X')
        makeLink(fd('tgt'), fd('lnk'))
        makeLink(fd('other', 'inner'), fd('deep'))
        makeLink(fd('gone'), fd('dangling'))
    })

    after(function() {
        removeSandbox(root)
    })

    it(`指向資料夾之連結(含懸空者)加任何尾端寫法皆為'link'`, function() {
        for (let tail of TAILS) {
            for (let name of ['lnk', 'dangling']) {
                for (let f of [on, onCore]) {
                    assert.deepEqual(f(fd(name) + tail), { success: 'link' }, `${name}${JSON.stringify(tail)}`)
                }
            }
        }
    })

    it(`【對照】未給選項時行為不變: posix之尾端寫法跟進指向資料夾之連結`, function() {
        if (isWin) {
            this.skip()
        }
        for (let tail of ['/', '///', '/.', '/./']) {
            assert.deepEqual(fsGetEntryKind(fd('lnk') + tail), { success: 'folder' }, JSON.stringify(tail))
        }
        assert.deepEqual(fsGetEntryKind(fd('lnk')), { success: 'link' })
    })

    it(`實體資料夾加任何尾端寫法為'folder', 檔案加尾端寫法為'file', 不存在為'none'`, function() {
        for (let tail of TAILS) {
            assert.deepEqual(on(fd('tgt') + tail), { success: 'folder' }, `folder ${JSON.stringify(tail)}`)
            assert.deepEqual(on(fd('a.txt') + tail), { success: 'file' }, `file ${JSON.stringify(tail)}`)
            assert.deepEqual(on(fd('nope') + tail), { success: 'none' }, `none ${JSON.stringify(tail)}`)
        }
    })

    it(`根保留原樣`, function() {
        let r = path.parse(root).root
        for (let p of isWin ? [r, r + '.', r + '\\', r.replace('\\', '/')] : ['/', '///', '/.', '/./']) {
            assert.deepEqual(on(p), { success: 'folder' }, JSON.stringify(p))
        }
    })

    it(`'.'與'./'為目前工作目錄('folder'); 'C:'不改寫為根`, function() {
        for (let p of ['.', './', './.', './//']) {
            assert.deepEqual(on(p), { success: 'folder' }, JSON.stringify(p))
        }
    })

    it(`'..'段依上層之實際位置(同fsRealPath): posix之連結之後之'..'為所指處之上層, 尚不存在之段依字面退回`, function() {
        if (isWin) {
            this.skip()
        }
        //deep指向other/inner: deep/..為other, 其下之x.txt存在; 字面消去則為root/x.txt(不存在)
        assert.deepEqual(on(`${fd('deep')}/../x.txt`), { success: 'file' })
        assert.deepEqual(on(`${fd('deep')}/../x.txt/.`), { success: 'file' })
        assert.deepEqual(on(`${fd('deep')}/..`), { success: 'folder' })
        assert.deepEqual(on(`${fd('deep')}/../inner/`), { success: 'folder' })
        assert.deepEqual(on(`${fd('deep')}/../nope/x.txt`), { success: 'none' })
        assert.deepEqual(on(`${root}/nope/../a.txt`), { success: 'file' })
        assert.deepEqual(on(`${root}/nope/../lnk/.`), { success: 'link' })
        assert.deepEqual(fsGetEntryKind(`${root}/nope/../a.txt`), { success: 'none' }) //對照: 未給者照系統解析
    })

    it(`posix之上層含'..'而注入之fs未提供realpathSync或readlinkSync者照寫法交給fs`, function() {
        if (isWin) {
            this.skip()
        }
        let s = spy()
        fsGetEntryKindCore('p/q/../x/', { fs: s.fs, useSelfPath: true })
        assert.deepEqual(s.calls, ['p/q/../x'])
        for (let k of ['realpathSync', 'readlinkSync']) { //只提供其一者亦同: 不展開, 不因缺另一者回{ error }
            let s1 = spy()
            s1.fs[k] = () => '/elsewhere'
            assert.deepEqual(fsGetEntryKindCore('p/q/../x/', { fs: s1.fs, useSelfPath: true }), { success: 'file' }, k)
            assert.deepEqual(s1.calls, ['p/q/../x'], k)
        }
        let s2 = spy() //上層不含'..'者不展開, 即使注入之fs三者俱全
        s2.fs.realpathSync = () => '/elsewhere'
        s2.fs.readlinkSync = () => '/elsewhere'
        fsGetEntryKindCore('p/q/x/', { fs: s2.fs, useSelfPath: true })
        assert.deepEqual(s2.calls, ['p/q/x'])
    })

    it(`Windows之junction後接'..'依字面消去(Win32之路徑正規化), 正斜線寫法亦同`, function() {
        if (!isWin) {
            this.skip()
        }
        assert.deepEqual(on(`${fd('deep')}\\..\\a.txt`), { success: 'file' })
        assert.deepEqual(on(`${fd('deep').replace(/\\/g, '/')}/../a.txt`), { success: 'file' })
        assert.deepEqual(on(`${fd('deep').replace(/\\/g, '/')}/../a.txt/.`), { success: 'file' })
    })

    it(`沒有path模組之環境(瀏覽器): 注入之fs仍只去掉尾端之'/'與'.'段, 含'..'者不展開`, function() {
        let orig = process.getBuiltinModule
        let s = spy()
        s.fs.realpathSync = () => {
            throw new Error('must not be called')
        }
        s.fs.readlinkSync = s.fs.realpathSync
        let cases = [['p/q/', 'p/q'], ['p/q/.', 'p/q'], ['./', '.'], ['.', '.'], ['/', '/'], ['///', '/'], ['/.', '/'], ['/a/', '/a'], ['p/../x/', 'p/../x'], ['a\\', 'a\\']]
        let results = []
        process.getBuiltinModule = () => {
            throw new Error('no builtin modules')
        }
        try {
            for (let [fp] of cases) {
                results.push(fsGetEntryKindCore(fp, { fs: s.fs, useSelfPath: true }))
            }
        }
        finally {
            process.getBuiltinModule = orig
        }
        assert.deepEqual(results, cases.map(() => ({ success: 'file' })))
        assert.deepEqual(s.calls, cases.map(([, want]) => want))
    })

    it(`與followLink併用時無作用, 結果同只給followLink`, function() {
        for (let p of [fd('lnk'), `${fd('lnk')}/`, `${fd('a.txt')}/`, fd('dangling'), `${fd('tgt')}/.`]) {
            let a = fsGetEntryKind(p, { followLink: true })
            let b = fsGetEntryKind(p, { followLink: true, useSelfPath: true })
            assert.deepEqual(b, a, p)
        }
    })

    it(`須恰為true才生效: 其他值視為未給`, function() {
        for (let v of [undefined, null, false, 'true', 1, {}]) {
            let s = spy()
            fsGetEntryKindCore('p/q/.', { fs: s.fs, useSelfPath: v })
            assert.deepEqual(s.calls, ['p/q/.'], String(v))
        }
    })

    it(`生效時交給fs之路徑只去掉尾端之分隔字元與'.'段, '..'照寫法保留(注入之fs只有lstatSync, 不展開)`, function() {
        let cases = [
            ['p/q', 'p/q'], ['p/q/', 'p/q'], ['p/q///', 'p/q'], ['p/q/.', 'p/q'], ['p/q/./', 'p/q'], ['p/q/.//.', 'p/q'],
            ['p/q/..', 'p/q/..'], ['p/q/../', 'p/q/..'], ['p/q/../.', 'p/q/..'], ['p/..q', 'p/..q'], ['p/q.', 'p/q.'], ['..', '..'], ['.', '.'], ['./', '.'], ['./.', '.'], ['./a', './a'],
            ['/', '/'], ['///', '/'], ['/.', '/'], ['/a', '/a'], ['/a/./b', '/a/./b'], ['/a/b/..', '/a/b/..'],
            ...(isWin ? [['p\\q\\', 'p\\q'], ['p\\q\\.', 'p\\q'], ['C:\\', 'C:\\'], ['C:\\.', 'C:\\'], ['C:', 'C:'], ['C:.', 'C:.'], ['\\\\srv\\share\\', '\\\\srv\\share\\'], ['\\\\?\\C:\\', '\\\\?\\C:\\'], ['\\\\srv\\.', '\\\\srv\\.']] : [['a\\', 'a\\'], ['a/b\\/', 'a/b\\']]),
        ]
        for (let [fp, want] of cases) {
            let s = spy()
            let r = fsGetEntryKindCore(fp, { fs: s.fs, useSelfPath: true })
            assert.deepEqual(r, { success: 'file' }, JSON.stringify(fp))
            assert.deepEqual(s.calls, [want], JSON.stringify(fp))
        }
    })

})
