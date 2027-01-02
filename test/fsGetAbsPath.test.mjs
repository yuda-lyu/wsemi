import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawnSync } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'
import fsGetAbsPath from '../src/fsGetAbsPath.mjs'
import fsChkFileTarget from '../src/fsChkFileTarget.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'


//fsGetAbsPath(fp, opt): 呼叫當下轉為絕對路徑, 指向之項目與系統解析原字串者相同


let __dirname = path.dirname(fileURLToPath(import.meta.url))
let isWin = process.platform === 'win32'
let cwd = process.cwd()
let SRC = pathToFileURL(path.join(__dirname, '..', 'src', 'fsGetAbsPath.mjs')).href

//join, posix之接法(不正規化)
let join = (base, fp) => (base.endsWith('/') ? `${base}${fp}` : `${base}/${fp}`)

//statKey, 以{ bigint: true }取同一項目之識別; 不存在等錯誤為錯誤碼
let statKey = (p) => {
    try {
        let s = fs.statSync(p, { bigint: true })
        return `${s.dev}:${s.ino}`
    }
    catch (err) {
        return err.code
    }
}


describe(`fsGetAbsPath`, function() {

    describe(`輸入檢測`, function() {

        it(`非字串、空字串、只有空白者原樣回傳(同一參照), 不因此變成工作目錄`, function() {
            let o = {}
            let a = []
            let b = Buffer.from('a')
            let s = Symbol('s')
            let r = Proxy.revocable({}, {})
            r.revoke()
            for (let v of [undefined, null, 0, 1, NaN, true, o, a, b, s, r.proxy, '', ' ', '   ', '\t', '\r\n', '\u3000', '\u00a0']) {
                assert.ok(Object.is(fsGetAbsPath(v), v))
                assert.ok(Object.is(fsGetAbsPath(v, { cwd: isWin ? 'C:\\x' : '/x' }), v))
            }
        })

        it(`含NUL字元者比照一般字串轉換, 不拋錯也不原樣回傳`, function() {
            let r = fsGetAbsPath('a\u0000b')
            assert.ok(r.endsWith('a\u0000b'))
            assert.notEqual(r, 'a\u0000b')
        })

        it(`opt非一般物件或不可讀者同未給, 不拋錯`, function() {
            let r = Proxy.revocable({}, {})
            r.revoke()
            let want = fsGetAbsPath('a')
            for (let opt of [undefined, null, 5, 'x', [], r.proxy, Object.defineProperty({}, 'cwd', {
                get() {
                    throw new Error('x')
                }
            })]) {
                assert.equal(fsGetAbsPath('a', opt), want)
            }
        })

        it(`opt.cwd無效者視為未給; opt.debug為true時警告`, function() {
            let bad = isWin ? ['', ' ', 'rel', '\\a', 'C:a', '//a', 5, {}, 'C:\\a\u0000b'] : ['', ' ', 'rel', './a', 5, {}, '/a\u0000b']
            let want = fsGetAbsPath('a')
            for (let v of bad) {
                assert.equal(fsGetAbsPath('a', { cwd: v }), want, String(v))
            }
            let msgs = []
            let r = fsGetAbsPath('a', { cwd: 'rel', debug: true, funLog: (m) => msgs.push(m) })
            assert.equal(r, want)
            assert.deepEqual(msgs, ['[wsemi fsGetAbsPath] invalid opt.cwd: must be an absolute path, using default the current working folder'])
        })

        it(`沒有path模組之環境(瀏覽器)原樣回傳`, function() {
            let orig = process.getBuiltinModule
            let r
            process.getBuiltinModule = () => {
                throw new Error('no builtin modules')
            }
            try {
                r = fsGetAbsPath('a/b')
            }
            finally {
                process.getBuiltinModule = orig
            }
            assert.equal(r, 'a/b')
        })

    })

    describe(`Windows`, function() {

        before(function() {
            if (!isWin) {
                this.skip()
            }
        })

        it(`完整路徑原樣回傳: 不改分隔字元、不消去'..'`, function() {
            for (let p of ['C:\\a', 'C:/a', 'C:\\', 'c:\\a\\..\\b\\', 'C:/a/./b//', '\\\\host\\share', '\\\\host\\share\\a\\..', '//host/share/a', '//host//share', '\\\\?\\C:\\a\\..\\b', '\\\\.\\pipe\\x']) {
                assert.equal(fsGetAbsPath(p), p)
                assert.equal(fsGetAbsPath(p, { cwd: 'D:\\base' }), p)
            }
        })

        it(`其餘依目前資料夾解析, 尾端分隔字元保留`, function() {
            let drive = path.parse(cwd).root
            let cases = [
                ['a', path.resolve(cwd, 'a')],
                ['..\\a', path.resolve(cwd, '..', 'a')],
                ['.', cwd],
                [`${drive.slice(0, 2)}a`, path.resolve(cwd, 'a')],
                ['\\a', path.join(drive, 'a')],
                ['a\\', `${path.resolve(cwd, 'a')}\\`],
                ['a/', `${path.resolve(cwd, 'a')}\\`],
                ['a\\b\\..\\', `${path.resolve(cwd, 'a')}\\`],
                ['/', drive],
                ['\\', drive],
            ]
            for (let [fp, want] of cases) {
                assert.equal(fsGetAbsPath(fp), want, fp)
            }
        })

        it(`兩個以上分隔字元起首而無分享名者不是完整路徑, 依目前磁碟定案(同Node之解析)`, function() {
            let drv = path.parse(cwd).root.slice(0, 2)
            let cases = [
                ['//a', `${drv}\\a`],
                ['\\\\a', `${drv}\\a`],
                ['\\\\a\\', `${drv}\\a\\`],
                ['///a/b', `${drv}\\a\\b`],
                ['//', `${drv}\\`],
            ]
            for (let [fp, want] of cases) {
                assert.equal(fsGetAbsPath(fp), want, fp)
            }
            //作基準資料夾者同樣不算完整路徑
            assert.equal(fsGetAbsPath('b', { cwd: '//a' }), path.resolve(cwd, 'b'))
        })

        it(`工作目錄取不到者原樣回傳`, function() {
            let orig = process.cwd
            let r
            process.cwd = () => {
                throw Object.assign(new Error('ENOENT: uv_cwd'), { code: 'ENOENT' })
            }
            try {
                r = fsGetAbsPath('a')
            }
            finally {
                process.cwd = orig
            }
            assert.equal(r, 'a')
        })

        it(`opt.cwd: 相對者接於其下, 只給根者取其磁碟或分享`, function() {
            let cases = [
                ['a', 'C:\\base\\a'],
                ['..\\a', 'C:\\a'],
                ['\\a', 'C:\\a'],
                ['a\\', 'C:\\base\\a\\'],
                ['C:a', 'C:\\base\\a'],
            ]
            for (let [fp, want] of cases) {
                assert.equal(fsGetAbsPath(fp, { cwd: 'C:\\base' }), want, fp)
            }
            assert.equal(fsGetAbsPath('a', { cwd: '\\\\host\\share\\x' }), '\\\\host\\share\\x\\a')
            assert.equal(fsGetAbsPath('\\a', { cwd: '\\\\host\\share\\x' }), '\\\\host\\share\\a')
            assert.equal(fsGetAbsPath('a', { cwd: 'C:/base/' }), 'C:\\base\\a')
        })

    })

    describe(`Linux、macOS`, function() {

        before(function() {
            if (isWin) {
                this.skip()
            }
        })

        it(`絕對路徑原樣回傳`, function() {
            for (let p of ['/', '/a', '/a/../b/', '//a', '/a//b/.']) {
                assert.equal(fsGetAbsPath(p), p)
                assert.equal(fsGetAbsPath(p, { cwd: '/base' }), p)
            }
        })

        it(`相對路徑接於工作目錄之後, 不正規化, '..'保留`, function() {
            for (let p of ['a', './a', '../a', 'a/', 'a//b', '.', '..', 'a\\b', 'C:\\a', ' a', 'a/../..']) {
                assert.equal(fsGetAbsPath(p), join(cwd, p), p)
            }
        })

        it(`opt.cwd: 基準為'/'時不產生起首之'//'`, function() {
            assert.equal(fsGetAbsPath('a', { cwd: '/' }), '/a')
            assert.equal(fsGetAbsPath('./a', { cwd: '/' }), '/./a')
            assert.equal(fsGetAbsPath('a', { cwd: '/base' }), '/base/a')
            assert.equal(fsGetAbsPath('a', { cwd: '/base/' }), '/base/a')
        })

        it(`工作目錄為'/'時不產生起首之'//'; 改名後接於新名; 已刪除者原樣回傳`, function() {
            let root = path.join(__dirname, '_tmp', 'fsGetAbsPathCwd')
            removeSandbox(root)
            fs.mkdirSync(path.join(root, 'w'), { recursive: true })
            try {
                let code = `
                    import fs from 'fs'
                    import fsGetAbsPath from ${JSON.stringify(SRC)}
                    let root = ${JSON.stringify(root)}
                    let out = []
                    process.chdir('/')
                    out.push(fsGetAbsPath('a'))
                    process.chdir(root + '/w')
                    process.cwd()
                    fs.renameSync(root + '/w', root + '/w2')
                    out.push(fsGetAbsPath('a'))
                    fs.rmdirSync(root + '/w2')
                    out.push(fsGetAbsPath('a'))
                    out.push(fsGetAbsPath('../a'))
                    console.log(JSON.stringify(out))
                `
                let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true })
                assert.equal(r.status, 0, r.stderr)
                assert.deepEqual(JSON.parse(r.stdout.trim()), ['/a', `${root}/w2/a`, 'a', '../a'])
            }
            finally {
                removeSandbox(root)
            }
        })

    })

    describe(`指向之項目與系統解析原字串者相同(真實檔案系統)`, function() {

        let root = path.join(__dirname, '_tmp', 'fsGetAbsPath')
        let rel = (p) => path.relative(cwd, p)

        before(function() {
            removeSandbox(root)
            fs.mkdirSync(path.join(root, 'd', 'e'), { recursive: true })
            fs.mkdirSync(path.join(root, 'o', 'inner'), { recursive: true })
            fs.writeFileSync(path.join(root, 'o', 'x'), 'x')
            fs.writeFileSync(path.join(root, 'd', 'f'), 'f')
            makeLink(path.join(root, 'o', 'inner'), path.join(root, 'lk'))
        })

        after(function() {
            removeSandbox(root)
        })

        it(`各寫法之stat與原字串相同`, function() {
            let r = rel(root)
            let s = path.sep
            let list = [
                'd', 'd/f', 'd/e/../f', './d/./f', 'd/', 'd/e/', 'd/nope', 'nope/../d/f', 'lk', 'lk/', 'lk/..', 'lk/../x', 'lk/../o/x', 'd/f/', '.', '..', './',
            ]
            let n = 0
            for (let tail of list) {
                let fp = `${r}/${tail}`.replace(/\//g, s)
                let abs = fsGetAbsPath(fp)
                assert.ok(path.isAbsolute(abs), fp)
                assert.equal(statKey(abs), statKey(fp), `${fp} => ${abs}`)
                n++
            }
            assert.equal(n, list.length)
        })

    })

    //JSDoc之說明: 轉換後字面可能已改變, 寫檔者須先以原字串判定再轉換
    describe(`先以fsChkFileTarget判定原字串再轉換(JSDoc範例)`, function() {

        let toTarget = (fp) => {
            let msg = fsChkFileTarget(fp, 'fp')
            return msg === '' ? { success: fsGetAbsPath(fp) } : { error: msg }
        }

        it(`可寫入者回傳絕對路徑`, function() {
            assert.deepEqual(toTarget('./tags_none.json'), { success: isWin ? path.join(cwd, 'tags_none.json') : join(cwd, './tags_none.json') })
        })

        for (let fp of ['./tags_none.json/.', './tags_none.json/', ...(isWin ? ['\\\\a', 'a.json.', 'a.json '] : [])]) {
            it(`不是檔案之寫法於轉換前即拒收: ${JSON.stringify(fp)}`, function() {
                assert.deepEqual(toTarget(fp), { error: 'invalid fp: must be a file path' })
            })
        }

        if (isWin) {
            it(`Windows: 轉換後才判定者已看不出(對照)`, function() {
                assert.equal(fsChkFileTarget(fsGetAbsPath('./tags_none.json/.'), 'fp'), '')
                assert.equal(fsGetAbsPath('\\\\a'), `${path.parse(cwd).root}a`)
            })
        }

    })

})
