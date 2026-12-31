import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import fsChkFileTarget from '../src/fsChkFileTarget.mjs'
import fsChkFileTargetCore from '../src/fsChkFileTargetCore.mjs'
import chkPath from '../src/chkPath.mjs'
import fsWriteText from '../src/fsWriteText.mjs'
import { makeLink, rmLink, snapshot, removeSandbox } from './tools/linkSandbox.mjs'

let __dirname = path.dirname(fileURLToPath(import.meta.url))

let MSG_FILE = 'invalid fp: must be a file or not exist'
let MSG_UNDER = 'invalid fp: must be under a folder'
let MSG_LONG = 'invalid fp: file name too long'
let MSG_DEPS_FS = 'invalid opt.fs: must be an object providing statSync, lstatSync'
let MSG_DEPS_PATH = 'invalid opt.path: must be an object providing dirname, basename, sep'


//mkErr, Node原生風格之錯誤
let mkErr = (code) => Object.assign(new Error(`${code}: operation failed`), { code })


//statOf, 注入之fs所回之狀態: kind為'file'、'dir'、'other'(FIFO、socket、裝置檔)、'link'
let statOf = (kind) => ({ isFile: () => kind === 'file', isDirectory: () => kind === 'dir', isSymbolicLink: () => kind === 'link' })


//KINDS, 替身之項目: [statSync所得, lstatSync所得], 字串為狀態種類, 'E…'為拋出之錯誤碼
let KINDS = {
    file: ['file', 'file'],
    dir: ['dir', 'dir'],
    special: ['other', 'other'],
    linkFile: ['file', 'link'],
    linkDir: ['dir', 'link'],
    dangling: ['ENOENT', 'link'],
    loop: ['ELOOP', 'link'],
}


//fakeFs, 以路徑對項目之表模擬statSync、lstatSync, 表內沒有者為ENOENT; calls記錄被查詢之'方法 路徑'
let fakeFs = (table = {}) => {
    let calls = []
    let look = (i, name) => (p) => {
        calls.push(`${name} ${p}`)
        let e = table[p]
        let v = e === undefined ? 'ENOENT' : (Array.isArray(e) ? e : KINDS[e])[i]
        if (!['file', 'dir', 'other', 'link'].includes(v)) {
            throw mkErr(v)
        }
        return statOf(v)
    }
    return { calls, fs: { statSync: look(0, 'stat'), lstatSync: look(1, 'lstat') } }
}


//core, 以替身fs與posix語意之path呼叫Core
let core = (fp, table, opt = {}) => fsChkFileTargetCore(fp, 'fp', { fs: fakeFs(table).fs, path: path.posix, ...opt })


//規格(使用者2026-12-16裁定之介面; 規則帳本R-FS-TARGET-01): fsChkFileTarget(fp, name, opt)回''(可寫入)或固定訊息, 判定依下列之表
describe(`fsChkFileTarget、fsChkFileTargetCore(R-FS-TARGET-01)`, function() {

    let root = path.join(__dirname, '_tmp', 'fsChkFileTarget')
    let at = (...a) => path.join(root, ...a)
    let both = [
        ['公開版', (...a) => fsChkFileTarget(...a)],
        ['Core', (fp, name = 'fp', opt = {}) => fsChkFileTargetCore(fp, name, { fs, path, ...opt })],
    ]

    //chkBoth, 公開版與Core(注入Node之fs、path)同一結果
    let chkBoth = (fp, exp) => {
        for (let [label, f] of both) {
            assert.strict.strictEqual(f(fp), exp, `${label}: ${fp}`)
        }
    }

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(at('d', 'sub'), { recursive: true })
        fs.writeFileSync(at('a.txt'), 'A')
        fs.linkSync(at('a.txt'), at('hard.txt'))
        makeLink(at('d'), at('jd')) //指向資料夾之連結
        makeLink(at('gone'), at('jx')) //懸空連結
        makeLink(at('loopB'), at('loopA')) //連結循環
        makeLink(at('loopA'), at('loopB'))
        makeLink(at('self'), at('self')) //指向自己之連結
        makeLink(at('a.txt'), at('jf')) //指向檔案之目錄連結(Windows之junction跟進不到; 其他平台為指向檔案之符號連結)
    })

    after(function() {
        removeSandbox(root)
        assert.ok(!fs.existsSync(root))
    })

    describe(`字面不合: 回chkPath(fp, name, { nonBlank: true, file: true })之訊息, 不查檔案系統`, function() {

        let bads = [
            undefined, null, 1, {}, [], '', '   ', '\u3000', 'a\0b', 'x/', 'x\\', '.', '..', 'd/..', '/', 'C:\\', 'C:',
            '\\\\.\\NUL', '\\\\.\\pipe\\x', '\\\\srv\\share', '\\\\srv\\pipe\\x', 'nul', 'dir/con.txt', 'a<b', 'dir/a:b', 'a.', 'a ', 'a/ /b.txt', './  /b.txt',
        ]

        it(`各類字面不合之訊息同chkPath(公開版與Core), 且不以任何fs方法查詢`, function() {
            let n = 0
            for (let v of bads) {
                for (let name of ['fp', 'opt.fpOut']) {
                    let exp = chkPath(v, name, { nonBlank: true, file: true })
                    assert.ok(exp !== '', `chkPath應拒: ${String(v)}`)
                    let f = fakeFs({})
                    assert.strict.strictEqual(fsChkFileTarget(v, name), exp, String(v))
                    assert.strict.strictEqual(fsChkFileTargetCore(v, name, { fs: f.fs, path }), exp, String(v))
                    assert.strict.deepStrictEqual(f.calls, [])
                    n++
                }
            }
            assert.strict.strictEqual(n, bads.length * 2)
        })

        it(`固定字面(列舉): 純空白、含NUL、以分隔字元結尾、非合法檔名、裝置命名空間`, function() {
            assert.strict.strictEqual(fsChkFileTarget('   '), 'invalid fp: must be a non-blank string')
            assert.strict.strictEqual(fsChkFileTarget('a/ /b.txt'), 'invalid fp: must not contain a blank path segment')
            assert.strict.strictEqual(fsChkFileTarget('a\0b'), 'invalid fp: must not contain a NUL character')
            assert.strict.strictEqual(fsChkFileTarget('x/'), 'invalid fp: must be a file path')
            assert.strict.strictEqual(fsChkFileTarget('nul'), 'invalid fp: must be a file path')
            assert.strict.strictEqual(fsChkFileTarget('\\\\.\\NUL'), 'invalid fp: must be a file path')
            assert.strict.strictEqual(fsChkFileTarget(1), 'invalid fp: must be a non-empty string')
        })

    })

    describe(`Windows上其他程式無法開啟或刪除之名稱(R-FS-WINNAME-01)`, function() {

        let msg = 'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'
        let names = ['CON', 'nul', 'c.', 'c ']

        it(`win32語意: 上層任一段為此類名稱者拒收, 先於取狀態, 既存者亦同; 含副檔名之保留名作為上層者可`, function() {
            for (let nm of names) {
                for (let fp of [`/d/${nm}/a.txt`, `/d/${nm}/e/a.txt`, `${nm}/a.txt`]) {
                    let f = fakeFs({ '/d': 'dir', [`/d/${nm}`]: 'dir', [fp]: 'file', '.': 'dir' })
                    assert.strict.strictEqual(fsChkFileTargetCore(fp, 'fpOut', { fs: f.fs, path: path.win32 }), msg, fp)
                    assert.strict.deepStrictEqual(f.calls, [], fp)
                }
            }
            assert.strict.strictEqual(fsChkFileTargetCore('/d/con.txt/a.txt', 'fpOut', { fs: fakeFs({ '/d': 'dir' }).fs, path: path.win32 }), '')
        })

        it(`posix語意: 此類名稱為合法之上層, 照常依狀態判定`, function() {
            for (let nm of names) {
                assert.strict.strictEqual(fsChkFileTargetCore(`/d/${nm}/a.txt`, 'fpOut', { fs: fakeFs({ '/d': 'dir' }).fs, path: path.posix }), '', nm)
            }
        })

        it(`與寫入函數一致: 執行平台上寫入函數拒收者, 公開版回同一訊息`, async function() {
            for (let nm of names) {
                let fp = `./test/_tmp/fsChkFileTargetName/${nm}/a.txt`
                let r = fsChkFileTarget(fp, 'fp')
                if (process.platform !== 'win32') {
                    assert.strict.strictEqual(r, '')
                    continue
                }
                assert.strict.deepStrictEqual(fsWriteText(fp, 'x'), { error: r })
            }
            assert.strict.strictEqual(fs.existsSync('./test/_tmp/fsChkFileTargetName'), false)
        })

    })

    describe(`最末段檔名之長度上限(opt.nameMax)`, function() {

        //long, 以替身fs: 上層'/d'為資料夾而檔案不存在, 只看長度之判定
        let long = (name, p, opt = {}) => fsChkFileTargetCore(`/d/${name}`, 'fp', { fs: fakeFs({ '/d': 'dir' }).fs, path: p, ...opt })

        it(`Windows(sep為反斜線)以UTF-16碼元計: 255可、256拒; 多位元組字元以碼元數計`, function() {
            assert.strict.strictEqual(long('a'.repeat(255), path.win32), '')
            assert.strict.strictEqual(long('a'.repeat(256), path.win32), MSG_LONG)
            assert.strict.strictEqual(long('é'.repeat(255), path.win32), '')
            assert.strict.strictEqual(long('é'.repeat(256), path.win32), MSG_LONG)
            assert.strict.strictEqual(long('𠀀'.repeat(127), path.win32), '') //254個碼元
            assert.strict.strictEqual(long('𠀀'.repeat(128), path.win32), MSG_LONG) //256個碼元
        })

        it(`其他平台(sep為斜線)以UTF-8位元組計: 255可、256拒`, function() {
            assert.strict.strictEqual(long('a'.repeat(255), path.posix), '')
            assert.strict.strictEqual(long('a'.repeat(256), path.posix), MSG_LONG)
            assert.strict.strictEqual(long('é'.repeat(127) + 'a', path.posix), '') //255位元組
            assert.strict.strictEqual(long('é'.repeat(128), path.posix), MSG_LONG) //256位元組
            assert.strict.strictEqual(long('中'.repeat(85), path.posix), '') //255位元組
            assert.strict.strictEqual(long('中'.repeat(85) + 'a', path.posix), MSG_LONG)
            assert.strict.strictEqual(long('𠀀'.repeat(63), path.posix), '') //252位元組
            assert.strict.strictEqual(long('𠀀'.repeat(64), path.posix), MSG_LONG) //256位元組
        })

        it(`只計最末段: 上層各段之長度不檢查`, function() {
            let fdLong = '/' + 'a'.repeat(400)
            assert.strict.strictEqual(core(`${fdLong}/b.txt`, { [fdLong]: 'dir' }), '')
        })

        it(`長度先於狀態: 既存之過長檔名仍拒; opt.nameMax為false時依狀態判定`, function() {
            let fp = '/d/' + 'a'.repeat(256)
            let table = { '/d': 'dir', [fp]: 'file' }
            assert.strict.strictEqual(core(fp, table), MSG_LONG)
            assert.strict.strictEqual(core(fp, table, { nameMax: false }), '')
            assert.strict.strictEqual(core(fp, { '/d': 'dir', [fp]: 'dir' }, { nameMax: false }), MSG_FILE)
        })

        it(`本機檔案系統: 255個字元之檔名可寫入, 256個寫入失敗, 與判定一致`, function() {
            let ok = at('d', 'a'.repeat(255))
            let ng = at('d', 'a'.repeat(256))
            chkBoth(ok, '')
            chkBoth(ng, MSG_LONG)
            fs.writeFileSync(ok, 'x')
            chkBoth(ok, '')
            fs.unlinkSync(ok)
            assert.throws(() => fs.writeFileSync(ng, 'x'))
        })

        it(`opt.nameMax只有原始布林false關閉; 非布林、非一般物件、讀取拋錯之opt取預設true(K3)`, function() {
            let ng = at('d', 'a'.repeat(256))
            //關閉後不檢查長度, 只依目前之狀態判定: Windows對過長之名稱回不存在(可寫入之判定), 其他平台取狀態即得ENAMETOOLONG(取不到狀態者為種類不合之說明)
            assert.strict.strictEqual(fsChkFileTarget(ng, 'fp', { nameMax: false }), process.platform === 'win32' ? '' : MSG_FILE)
            for (let v of [true, undefined, null, 0, '', 'false', new Boolean(false)]) { // eslint-disable-line no-new-wrappers
                assert.strict.strictEqual(fsChkFileTarget(ng, 'fp', { nameMax: v }), MSG_LONG, String(v))
            }
            let arr = Object.assign([], { nameMax: false })
            class O {
                constructor() {
                    this.nameMax = false
                }
            }
            let thrown = Object.defineProperty({}, 'nameMax', {
                enumerable: true,
                get: () => {
                    throw new Error('x')
                }
            })
            let rv = Proxy.revocable({}, {})
            rv.revoke()
            for (let opt of [arr, new O(), thrown, rv.proxy, 1, 'x', null, undefined, Object.create({ nameMax: false })]) {
                assert.strict.strictEqual(fsChkFileTarget(ng, 'fp', opt), MSG_LONG)
            }
        })

        it(`opt.debug為true時非預期之nameMax另經opt.funLog警告, 不含輸入值`, function() {
            let msgs = []
            let ng = at('d', 'a'.repeat(256))
            assert.strict.strictEqual(fsChkFileTarget(ng, 'fp', { nameMax: 'SECRET-1', debug: true, funLog: (m) => msgs.push(m) }), MSG_LONG)
            //警告只含程式常數(標籤、鍵名、種類、預設值), 不含輸入值
            assert.strict.deepStrictEqual(msgs, ['[wsemi fsChkFileTarget] invalid opt.nameMax: must be a boolean, using default true'])
        })

    })

    describe(`既存之一般檔、跟進後為一般檔之連結: ''`, function() {

        it(`一般檔與硬連結`, function() {
            chkBoth(at('a.txt'), '')
            chkBoth(at('hard.txt'), '')
        })

        it(`指向檔案之符號連結(本機無建立權限者略過)`, function() {
            let fp = at('slf')
            try {
                fs.symlinkSync(at('a.txt'), fp, 'file')
            }
            catch (err) {
                assert.strict.strictEqual(err.code, 'EPERM')
                this.skip()
            }
            chkBoth(fp, '')
            fs.unlinkSync(fp)
        })

        it(`跟進後為一般檔之連結(替身: statSync得檔案、lstatSync得連結)`, function() {
            assert.strict.strictEqual(core('/d/ln', { '/d': 'dir', '/d/ln': 'linkFile' }), '')
        })

        it(`判定為一般檔即不再查其他項目`, function() {
            let f = fakeFs({ '/d/a': 'file' })
            assert.strict.strictEqual(fsChkFileTargetCore('/d/a', 'fp', { fs: f.fs, path: path.posix }), '')
            assert.strict.deepStrictEqual(f.calls, ['stat /d/a'])
        })

    })

    describe(`既存而非一般檔: 'must be a file or not exist'`, function() {

        it(`資料夾、指向資料夾之連結`, function() {
            chkBoth(at('d'), MSG_FILE)
            chkBoth(root, MSG_FILE)
            chkBoth(at('jd'), MSG_FILE)
        })

        it(`懸空連結、連結循環(含指向自己)`, function() {
            chkBoth(at('jx'), MSG_FILE)
            chkBoth(at('loopA'), MSG_FILE)
            chkBoth(at('loopB'), MSG_FILE)
            chkBoth(at('self'), MSG_FILE)
        })

        it(`指向檔案之目錄連結: Windows之junction跟進不到, 拒; 其他平台跟進為檔案而可`, function() {
            chkBoth(at('jf'), process.platform === 'win32' ? MSG_FILE : '')
        })

        it(`跟進後即知為資料夾或特殊項目者不再查其他項目`, function() {
            for (let kind of ['dir', 'special']) {
                let f = fakeFs({ '/d/p': kind })
                assert.strict.strictEqual(fsChkFileTargetCore('/d/p', 'fp', { fs: f.fs, path: path.posix }), MSG_FILE)
                assert.strict.deepStrictEqual(f.calls, ['stat /d/p'], kind)
            }
        })

        it(`FIFO、socket、裝置檔(替身), 及跟進不到之連結`, function() {
            assert.strict.strictEqual(core('/d/p', { '/d': 'dir', '/d/p': 'special' }), MSG_FILE)
            assert.strict.strictEqual(core('/d/p', { '/d': 'dir', '/d/p': 'dangling' }), MSG_FILE)
            assert.strict.strictEqual(core('/d/p', { '/d': 'dir', '/d/p': 'loop' }), MSG_FILE)
            assert.strict.strictEqual(core('/d/p', { '/d': 'dir', '/d/p': 'linkDir' }), MSG_FILE)
            //statSync拋ENOENT或ENOTDIR而目錄項仍在
            assert.strict.strictEqual(core('/d/p', { '/d': 'dir', '/d/p': ['ENOTDIR', 'link'] }), MSG_FILE)
        })

    })

    describe(`不存在而最近之既存上層(跟進連結)為資料夾: ''`, function() {

        it(`上層存在、上層多層不存在、上層為指向資料夾之連結`, function() {
            chkBoth(at('nope.txt'), '')
            chkBoth(at('d', 'sub', 'x.txt'), '')
            chkBoth(at('n1', 'n2', 'n3', 'x.txt'), '')
            chkBoth(at('jd', 'x.txt'), '')
            chkBoth(at('jd', 'n1', 'x.txt'), '')
        })

        it(`相對路徑(純檔名、多層)以目前工作目錄為上層`, function() {
            chkBoth('nope-fsChkFileTarget.txt', '')
            chkBoth('n', '')
            chkBoth('nope-fsChkFileTarget/n2/x.txt', '')
            assert.strict.strictEqual(core('a', { '.': 'dir' }), '')
            assert.strict.strictEqual(core('a/b', { '.': 'dir' }), '')
        })

        it(`上層逐一往上查, 至第一個既存者即停`, function() {
            let f = fakeFs({ '/r': 'dir' })
            assert.strict.strictEqual(fsChkFileTargetCore('/r/s/t', 'fp', { fs: f.fs, path: path.posix }), '')
            assert.strict.deepStrictEqual(f.calls, ['stat /r/s/t', 'lstat /r/s/t', 'stat /r/s', 'lstat /r/s', 'stat /r'])
        })

        it(`不建立任何檔案或資料夾`, function() {
            let before = snapshot(root)
            chkBoth(at('n1', 'n2', 'x.txt'), '')
            chkBoth(at('a.txt', 'x.txt'), MSG_UNDER)
            assert.strict.deepStrictEqual(snapshot(root), before)
        })

    })

    //第1350項: '\\?\C:\'之類磁碟根之命名空間寫法, Node之statSync回EISDIR, 上層檢查走到磁碟根時不得當成取不到狀態; 寫入判定同不帶前綴之磁碟根
    //只查狀態而不建立任何檔案或資料夾(磁碟根下之名稱取不存在者)
    describe(`磁碟根之命名空間寫法(第1350項; Windows)`, function() {

        let drive = path.parse(process.cwd()).root //例: 'C:\'
        let ns = (pre, p) => `${pre}${p}`
        let noName = 'fsChkFileTarget-no-such-1350'

        before(function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            assert.ok(!fs.existsSync(path.join(drive, noName)), '磁碟根下之名稱應不存在')
            assert.ok(!fs.existsSync(path.join(drive, `${noName}.txt`)), '磁碟根下之名稱應不存在')
        })

        it(`'\\\\?\\'、'//?/'、'\\\\.\\'之磁碟根下之檔名及不存在之夾內: ''`, function() {
            for (let pre of ['\\\\?\\', '//?/', '\\\\.\\']) {
                chkBoth(ns(pre, `${drive}${noName}.txt`), '')
                chkBoth(ns(pre, `${drive}${noName}\\a.txt`), '')
                chkBoth(ns(pre, `${drive}${noName}\\n2\\a.txt`), '')
            }
            assert.ok(!fs.existsSync(path.join(drive, noName)), '不得建立任何資料夾')
        })

        it(`上層經'.'、'..'化簡後為磁碟根之命名空間寫法: ''(Node於呼叫前先化簡, 不得落入'\\\\?\\C:'之EISDIR)`, function() {
            for (let pre of ['\\\\?\\', '\\\\.\\']) {
                chkBoth(ns(pre, `${drive}.\\${noName}.txt`), '')
                chkBoth(ns(pre, `${drive}${noName}\\..\\${noName}.txt`), '')
                chkBoth(ns(pre, `${drive}${noName}\\..\\${noName}\\a.txt`), '')
            }
            assert.ok(!fs.existsSync(path.join(drive, noName)), '不得建立任何資料夾')
        })

        it(`上層有既存夾或檔者之結果不變`, function() {
            chkBoth(ns('\\\\?\\', at('nope-1350.txt')), '')
            chkBoth(ns('\\\\?\\', at('d', 'n1', 'x.txt')), '')
            chkBoth(ns('\\\\?\\', at('a.txt', 'x.txt')), MSG_UNDER)
            chkBoth(ns('\\\\?\\', at('a.txt', 'n1', 'x.txt')), MSG_UNDER)
        })

        it(`不帶前綴之磁碟根寫法結果不變: ''`, function() {
            chkBoth(`${drive}${noName}.txt`, '')
            chkBoth(`${drive}${noName}\\a.txt`, '')
        })

        it(`不存在之磁碟: 'must be under a folder'(命名空間寫法與一般寫法同)`, function() {
            let letter = 'ZYXWVUTSRQPONM'.split('').find((c) => !fs.existsSync(`${c}:\\`))
            assert.ok(letter, '須有未使用之磁碟代號')
            chkBoth(`${letter}:\\a.txt`, MSG_UNDER)
            chkBoth(`\\\\?\\${letter}:\\a.txt`, MSG_UNDER)
        })

    })

    it(`命名空間寫法只有化簡後為磁碟根者改寫查詢: 根下一層之檔仍照所給查而回'must be under a folder'(第1350項)`, function() {
        let f = fakeFs({ '\\\\?\\C:\\f': 'file', 'C:\\': 'dir' })
        assert.strict.strictEqual(fsChkFileTargetCore('\\\\?\\C:\\f\\x', 'fp', { fs: f.fs, path: path.win32 }), MSG_UNDER)
    })

    it(`注入posix語意之path者, 路徑照所給查詢, 不改寫磁碟根寫法(第1350項)`, function() {
        let f = fakeFs({ '//?/C:': 'dir' })
        assert.strict.strictEqual(fsChkFileTargetCore('//?/C:/x', 'fp', { fs: f.fs, path: path.posix }), '')
        assert.strict.deepStrictEqual(f.calls, ['stat //?/C:/x', 'lstat //?/C:/x', 'stat //?/C:'])
    })

    describe(`不存在而上層不合: 'must be under a folder'`, function() {

        it(`上層為檔案(直接與間接)`, function() {
            chkBoth(at('a.txt', 'x.txt'), MSG_UNDER)
            chkBoth(at('a.txt', 'n1', 'n2', 'x.txt'), MSG_UNDER)
        })

        it(`上層為懸空連結、連結循環(直接與間接)`, function() {
            for (let fd of ['jx', 'loopA', 'self']) {
                chkBoth(at(fd, 'x.txt'), MSG_UNDER)
                chkBoth(at(fd, 'n1', 'x.txt'), MSG_UNDER)
            }
        })

        it(`上層為指向檔案之目錄連結`, function() {
            chkBoth(at('jf', 'x.txt'), MSG_UNDER)
        })

        it(`上層為特殊項目; 上層之lstat回ELOOP(替身)`, function() {
            assert.strict.strictEqual(core('/p/x', { '/p': 'special' }), MSG_UNDER)
            assert.strict.strictEqual(core('/p/x', { '/p': 'file' }), MSG_UNDER)
            assert.strict.strictEqual(core('/p/x', { '/p': ['ENOENT', 'ELOOP'] }), MSG_UNDER)
            assert.strict.strictEqual(core('/p/x', { '/p/x': ['ELOOP', 'ELOOP'] }), MSG_UNDER)
            assert.strict.strictEqual(core('/p/x', { '/p/x': ['ENOENT', 'ELOOP'], '/p': 'dir' }), MSG_UNDER)
            //本身statSync拋ELOOP而目錄項不存在者(只有替身造得出): 非ENOENT之跟進失敗不放行, 視同上層為連結循環
            assert.strict.strictEqual(core('/p/x', { '/p/x': ['ELOOP', 'ENOENT'], '/p': 'dir' }), MSG_UNDER)
        })

        it(`往上到根皆無既存項目(替身); 上層狀態回ENOTDIR視為不存在而續往上`, function() {
            assert.strict.strictEqual(core('/a/b/c', {}), MSG_UNDER)
            assert.strict.strictEqual(core('a/b', {}), MSG_UNDER)
            assert.strict.strictEqual(core('/f/s/x', { '/f': 'file', '/f/s': ['ENOTDIR', 'ENOTDIR'], '/f/s/x': ['ENOTDIR', 'ENOTDIR'] }), MSG_UNDER)
            assert.strict.strictEqual(core('/a/b/c', { '/': 'dir' }), '')
        })

        it(`到根(dirname回原值或非字串)即停: 根只查一次, 不以非字串查詢`, function() {
            let f = fakeFs({})
            assert.strict.strictEqual(fsChkFileTargetCore('/a/b', 'fp', { fs: f.fs, path: path.posix }), MSG_UNDER)
            assert.strict.deepStrictEqual(f.calls, ['stat /a/b', 'lstat /a/b', 'stat /a', 'lstat /a', 'stat /', 'lstat /'])
            let g = fakeFs({})
            assert.strict.strictEqual(fsChkFileTargetCore('/a/b', 'fp', { fs: g.fs, path: { ...path.posix, dirname: () => null } }), MSG_UNDER)
            assert.strict.deepStrictEqual(g.calls, ['stat /a/b', 'lstat /a/b'])
        })

        it(`注入之path之dirname不收斂或回非字串時亦停止(視同到根)`, function() {
            let f = fakeFs({})
            let n = 0
            let p = {
                ...path.posix,
                dirname: (c) => {
                    n++
                    if (n > 1000) {
                        throw new Error('not terminating')
                    }
                    return c === '/a' ? '/b' : '/a'
                }
            }
            assert.strict.strictEqual(fsChkFileTargetCore('/x/y', 'fp', { fs: f.fs, path: p }), MSG_UNDER)
            assert.ok(n <= '/x/y'.length + 1, String(n))
            assert.strict.strictEqual(fsChkFileTargetCore('/x/y', 'fp', { fs: f.fs, path: { ...path.posix, dirname: () => null } }), MSG_UNDER)
        })

    })

    describe(`連結而跟進之stat失敗: 不論錯誤碼皆拒收(原則1: 判不出即不放行)`, function() {

        for (let code of ['EACCES', 'EPERM', 'ELOOP', 'EBUSY', 'UNKNOWN']) {
            it(`本身為連結而stat拋${code}: 'must be a file or not exist'`, function() {
                assert.strict.strictEqual(core('/d/ln', { '/d': 'dir', '/d/ln': [code, 'link'] }), MSG_FILE)
            })
        }

        it(`上層為連結而stat拋錯: 'must be under a folder'`, function() {
            for (let code of ['EACCES', 'EPERM', 'ELOOP', 'EBUSY', 'UNKNOWN']) {
                assert.strict.strictEqual(core('/d/x', { '/d': [code, 'link'] }), MSG_UNDER, code)
                assert.strict.strictEqual(core('/d/n/x', { '/d': [code, 'link'] }), MSG_UNDER, code)
            }
        })

    })

    describe(`判不出(跟進之stat、lstat拋ENOENT、ENOTDIR、ELOOP以外之錯誤, 或回傳不合): 拒收`, function() {

        it(`本身之statSync、lstatSync拋權限不足、被占用等: 'must be a file or not exist'`, function() {
            for (let code of ['EPERM', 'EACCES', 'EBUSY', 'UNKNOWN', 'ENAMETOOLONG']) {
                assert.strict.strictEqual(core('/d/x', { '/d': 'dir', '/d/x': [code, code] }), MSG_FILE, code)
                assert.strict.strictEqual(core('/d/x', { '/d': 'dir', '/d/x': [code, 'ENOENT'] }), MSG_FILE, code)
                assert.strict.strictEqual(core('/d/x', { '/d': 'dir', '/d/x': ['ENOENT', code] }), MSG_FILE, code)
                assert.strict.strictEqual(core('/d/x', { '/d': 'file', '/d/x': ['ELOOP', code] }), MSG_FILE, code)
            }
        })

        it(`上層之statSync、lstatSync拋錯: 'must be under a folder'`, function() {
            for (let code of ['EPERM', 'EACCES', 'EBUSY']) {
                assert.strict.strictEqual(core('/d/x', { '/d': [code, code] }), MSG_UNDER, code)
                assert.strict.strictEqual(core('/d/x', { '/d': ['ENOENT', code] }), MSG_UNDER, code)
            }
        })

        it(`注入之fs回傳不合或拋出無code之值: 'must be a file or not exist'`, function() {
            let p = path.posix
            for (let statSync of [() => ({}), () => {
                throw new TypeError('boom')
            }, () => {
                throw null // eslint-disable-line no-throw-literal
            }, () => {
                let r = Proxy.revocable({}, {})
                r.revoke()
                throw r.proxy
            }]) {
                assert.strict.strictEqual(fsChkFileTargetCore('/d/x', 'fp', { fs: { statSync, lstatSync: () => statOf('file') }, path: p }), MSG_FILE)
            }
            let gone = () => {
                throw mkErr('ENOENT')
            }
            assert.strict.strictEqual(fsChkFileTargetCore('/d/x', 'fp', { fs: { statSync: gone, lstatSync: () => null }, path: p }), MSG_FILE)
        })

        it(`注入之path拋錯時(非檔案狀態查詢之失敗)回''`, function() {
            let boom = () => {
                throw new Error('boom')
            }
            let f = fakeFs({ '/d': 'dir' })
            assert.strict.strictEqual(fsChkFileTargetCore('/d/x', 'fp', { fs: f.fs, path: { ...path.posix, basename: boom } }), '')
            assert.strict.strictEqual(fsChkFileTargetCore('/d/x', 'fp', { fs: f.fs, path: { ...path.posix, dirname: boom } }), '')
        })

    })

    describe(`字面相同、狀態不同(不是只看字面)`, function() {

        it(`同一fp: 不存在→資料夾→檔案→懸空連結, 結果隨狀態改變`, function() {
            let fp = at('pair')
            chkBoth(fp, '')
            fs.mkdirSync(fp)
            chkBoth(fp, MSG_FILE)
            fs.rmdirSync(fp)
            fs.writeFileSync(fp, 'x')
            chkBoth(fp, '')
            fs.unlinkSync(fp)
            makeLink(at('gone2'), fp)
            chkBoth(fp, MSG_FILE)
            fs.mkdirSync(at('gone2'))
            chkBoth(fp, MSG_FILE) //連結指向資料夾
            fs.rmdirSync(at('gone2'))
            removeSandbox(fp)
            fs.rmSync(fp, { force: true })
            chkBoth(fp, '')
        })

        it(`同一fp之上層: 不存在→檔案→資料夾→懸空連結→指向資料夾之連結`, function() {
            let fd = at('pairParent')
            let fp = at('pairParent', 'x.txt')
            chkBoth(fp, '')
            fs.writeFileSync(fd, 'x')
            chkBoth(fp, MSG_UNDER)
            fs.unlinkSync(fd)
            fs.mkdirSync(fd)
            chkBoth(fp, '')
            fs.rmdirSync(fd)
            makeLink(at('pairTo'), fd)
            chkBoth(fp, MSG_UNDER)
            fs.mkdirSync(at('pairTo'))
            chkBoth(fp, '')
            fs.rmdirSync(at('pairTo'))
            rmLink(fd)
            chkBoth(fp, '')
        })

    })

    describe(`參數name`, function() {

        it(`預設'fp'; 自訂名稱用於各訊息; 訊息不回顯fp`, function() {
            let fp = at('SECRET-dir')
            fs.mkdirSync(fp)
            assert.strict.strictEqual(fsChkFileTarget(fp), MSG_FILE)
            assert.strict.strictEqual(fsChkFileTarget(fp, 'opt.fpOut'), 'invalid opt.fpOut: must be a file or not exist')
            assert.strict.strictEqual(fsChkFileTarget(at('a.txt', 'SECRET'), 'fpOut'), 'invalid fpOut: must be under a folder')
            assert.strict.strictEqual(fsChkFileTarget(at('SECRET' + 'a'.repeat(260)), 'fpOut'), 'invalid fpOut: file name too long')
            assert.strict.strictEqual(fsChkFileTarget('SECRET/', 'fpOut'), 'invalid fpOut: must be a file path')
            assert.strict.strictEqual(fsChkFileTargetCore(fp, 'fpOut', { fs, path }), 'invalid fpOut: must be a file or not exist')
            assert.strict.strictEqual(fsChkFileTargetCore(fp, undefined, { fs, path }), MSG_FILE)
            fs.rmdirSync(fp)
        })

        it(`淨化同chkPath: 控制字元換成?, 至多64字元`, function() {
            let fp = at('d')
            assert.strict.strictEqual(fsChkFileTarget(fp, 'a\nb'), 'invalid a?b: must be a file or not exist')
            assert.strict.strictEqual(fsChkFileTarget(fp, 'n'.repeat(70)), `invalid ${'n'.repeat(64)}: must be a file or not exist`)
        })

        it(`給了而非非空字串時視為未給, 用預設'fp'(dspec輸入參數之檢測機制K3): 各類訊息皆然`, function() {
            let fp = at('d')
            let under = at('a.txt', 'x')
            let long = at('d', 'a'.repeat(256))
            for (let name of [null, '', 1, true, {}, [], new String('x')]) { // eslint-disable-line no-new-wrappers
                let label = String(name)
                assert.strict.strictEqual(fsChkFileTarget(fp, name), MSG_FILE, label)
                assert.strict.strictEqual(fsChkFileTarget(under, name), MSG_UNDER, label)
                assert.strict.strictEqual(fsChkFileTarget(long, name), MSG_LONG, label)
                assert.strict.strictEqual(fsChkFileTarget('', name), 'invalid fp: must be a non-empty string', label)
                assert.strict.strictEqual(fsChkFileTargetCore(fp, name, { fs, path }), MSG_FILE, label)
            }
        })

    })

    describe(`相依與opt(R-FS-DEPS-01)`, function() {

        it(`公開版固定使用內建fs、path, 不讀opt.fs、opt.path`, function() {
            let n = 0
            let opt = {}
            for (let k of ['fs', 'path']) {
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    get: () => {
                        n++
                        return fakeFs({}).fs
                    }
                })
            }
            assert.strict.strictEqual(fsChkFileTarget(at('d'), 'fp', opt), MSG_FILE)
            assert.strict.strictEqual(n, 0)
        })

        it(`Core缺fs或path(含缺成員、非一般物件之opt)同步拋出Error, 不回''`, function() {
            let fp = at('a.txt')
            let cases = [
                [undefined, MSG_DEPS_FS],
                [{}, MSG_DEPS_FS],
                [{ fs: null, path }, MSG_DEPS_FS],
                [{ fs: {}, path }, MSG_DEPS_FS],
                [{ fs: { statSync: fs.statSync }, path }, MSG_DEPS_FS],
                [{ fs: { lstatSync: fs.lstatSync }, path }, MSG_DEPS_FS],
                [{ fs }, MSG_DEPS_PATH],
                [{ fs, path: {} }, MSG_DEPS_PATH],
                [{ fs, path: { ...path, dirname: null } }, MSG_DEPS_PATH],
                [{ fs, path: { ...path, basename: null } }, MSG_DEPS_PATH],
                [{ fs, path: { ...path, sep: '' } }, MSG_DEPS_PATH],
                [Object.assign([], { fs, path }), MSG_DEPS_FS],
            ]
            for (let [opt, msg] of cases) {
                assert.throws(() => fsChkFileTargetCore(fp, 'fp', opt), (err) => err instanceof Error && err.message === msg)
            }
            //字面不合者先回訊息, 不因缺相依而拋錯
            assert.strict.strictEqual(fsChkFileTargetCore('x/', 'fp'), 'invalid fp: must be a file path')
        })

    })

})


describe(`fsChkFileTarget opt.chkReadOnly(R-FS-TARGET-01)`, function() {

    //規格: 預設不檢查; 為true時既存之一般檔(跟進連結)全無寫入位者拒收, 其餘情形之訊息與次序不變
    let mk = (mode, o = {}) => {
        let st = (big) => ({ isFile: () => !o.dir, isDirectory: () => o.dir === true, isSymbolicLink: () => false, mode: big ? BigInt(mode) : mode })
        let get = (fp, opt) => {
            if (o.none) {
                throw Object.assign(new Error('x'), { code: 'ENOENT' })
            }
            return st(opt && opt.bigint)
        }
        return { statSync: get, lstatSync: get }
    }
    let core = (mode, opt, o) => fsChkFileTargetCore('/d/a.txt', 'fpOut', { fs: mk(mode, o), path: path.posix, ...opt })
    let msg = 'invalid fpOut: must not be read-only'

    it(`should refuse a file without any write bit only when the option is true`, function() {
        for (let [mode, r] of [[0o100444, msg], [0o100555, msg], [0o100000, msg], [0o100644, ''], [0o100464, ''], [0o100446, ''], [0o100200, '']]) {
            assert.strict.equal(core(mode, { chkReadOnly: true }), r, mode.toString(8))
            for (let v of [undefined, null, false, 'true', 1, {}]) {
                assert.strict.equal(core(mode, { chkReadOnly: v }), '')
            }
        }
    })

    it(`should not change the results of the other checks`, function() {
        assert.strict.equal(core(0o040555, { chkReadOnly: true }, { dir: true }), 'invalid fpOut: must be a file or not exist')
        assert.strict.equal(fsChkFileTargetCore('/d/', 'fpOut', { fs: mk(0o100444), path: path.posix, chkReadOnly: true }), 'invalid fpOut: must be a file path')
        assert.strict.equal(core(0o100444, { chkReadOnly: true }, { none: true }), core(0o100444, {}, { none: true }))
    })

    it(`should see the real read-only state through the public function`, function() {
        let fd = path.resolve('./test/_tmp/fsChkFileTargetReadOnly')
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
        let fp = path.join(fd, 'a.txt')
        fs.writeFileSync(fp, 'a')
        try {
            assert.strict.equal(fsChkFileTarget(fp, 'fpOut', { chkReadOnly: true }), '')
            fs.chmodSync(fp, 0o444)
            assert.strict.deepStrictEqual([fsChkFileTarget(fp, 'fpOut'), fsChkFileTarget(fp, 'fpOut', { chkReadOnly: true })], ['', msg])
            assert.strict.equal(fsChkFileTarget(path.join(fd, 'new.txt'), 'fpOut', { chkReadOnly: true }), '')
        }
        finally {
            fs.chmodSync(fp, 0o666)
            fs.rmSync(fd, { recursive: true, force: true })
        }
    })

})
