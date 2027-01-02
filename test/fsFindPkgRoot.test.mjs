import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import fsFindPkgRoot from '../src/fsFindPkgRoot.mjs'
import getOptReader from '../src/_getOptReaderBase.mjs'


//規格: src/fsFindPkgRoot.mjs之JSDoc; 規則帳本R-FS-PKGROOT-01(sgud/rule/rulebook_fspath.md)
describe(`fsFindPkgRoot`, function() {

    let root = path.resolve('./test/_tmp/fsFindPkgRoot')
    let P = (...s) => path.join(root, ...s)

    //pkg, 建立套件資料夾, text為package.json之內容(預設為其名稱)
    let pkg = (name, fd, text) => {
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(path.join(fd, 'package.json'), text === undefined ? JSON.stringify({ name, version: '1.0.0' }) : text)
        return fd
    }

    beforeEach(function() {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
    })
    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    let test = () => {

        let ms = []

        //一個專案, 其node_modules內有套件x-a, 執行該專案打包後之檔案
        let fdt = './_test_fsFindPkgRoot'
        fs.mkdirSync(`${fdt}/proj/dist`, { recursive: true })
        fs.writeFileSync(`${fdt}/proj/package.json`, '{"name":"x-proj"}')
        fs.mkdirSync(`${fdt}/proj/node_modules/x-a`, { recursive: true })
        fs.writeFileSync(`${fdt}/proj/node_modules/x-a/package.json`, '{"name":"x-a"}')
        let fdFrom = pathToFileURL(path.resolve(`${fdt}/proj/dist/app.mjs`)).href //同import.meta.url

        for (let name of ['x-a', 'x-proj', 'x-none']) {
            let r = fsFindPkgRoot(name, { fdFrom })
            // console.log(name, r)
            ms.push({ [name]: r === null ? null : path.relative(fdt, r).split(path.sep).join('/') })
        }

        fs.rmSync(fdt, { recursive: true, force: true }) //刪除臨時任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // x-a D:\...\_test_fsFindPkgRoot\proj\node_modules\x-a
    // x-proj D:\...\_test_fsFindPkgRoot\proj
    // x-none null
    let ms = [
        { 'x-a': 'proj/node_modules/x-a' },
        { 'x-proj': 'proj' },
        { 'x-none': null },
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, function() {
        assert.deepEqual(test(), ms)
    })

    it(`every form of opt.fdFrom: a folder, a file, a path that does not exist, a file: URL, a relative path, with '#', '%' and Chinese characters`, function() {
        let fd = pkg('x-a', P('a#b 100%', '套件'))
        fs.mkdirSync(path.join(fd, 'src', 'in'), { recursive: true })
        let fp = path.join(fd, 'src', 'in', 'a.mjs')
        fs.writeFileSync(fp, '')
        for (let v of [fd, path.join(fd, 'src'), `${path.join(fd, 'src')}${path.sep}`, fp, path.join(fd, 'no', 'such', 'b.mjs'), pathToFileURL(fp).href, pathToFileURL(fp).href.replace('file:', 'FILE:'), pathToFileURL(fd).href, path.relative(process.cwd(), fp)]) {
            assert.deepEqual([v, fsFindPkgRoot('x-a', { fdFrom: v })], [v, fd])
        }
    })

    it(`the nearest one is found: the own folder before node_modules, an inner level before an outer one`, function() {
        let outer = pkg('x-a', P('node_modules', 'x-a'))
        let inner = pkg('x-a', P('p', 'node_modules', 'x-a'))
        let nested = pkg('x-a', path.join(inner, 'node_modules', 'x-a'))
        let find = (v) => fsFindPkgRoot('x-a', { fdFrom: v })
        assert.deepEqual([find(P('q')), find(P('p', 'dist')), find(path.join(inner, 'src')), find(path.join(nested, 'src'))], [outer, inner, inner, nested])
    })

    it(`a folder whose package.json has another name, does not exist, is damaged or is not an object is skipped and the search goes on upwards`, function() {
        let fd = pkg('x-a', P('up'))
        let texts = ['{"name":"other"}', '{}', '', '{', 'null', '5', '"x-a"', '["x-a"]', '{"name":["x-a"]}', '{"name":"X-A"}', undefined]
        for (let [i, text] of texts.entries()) {
            let sub = path.join(fd, `k${i}`)
            fs.mkdirSync(path.join(sub, 'src'), { recursive: true })
            if (text !== undefined) {
                fs.writeFileSync(path.join(sub, 'package.json'), text)
                pkg('x-a', path.join(sub, 'src', 'node_modules', 'x-a'), text) //node_modules內同名資料夾而內容不符者亦略過
            }
            assert.deepEqual([i, fsFindPkgRoot('x-a', { fdFrom: path.join(sub, 'src') })], [i, fd])
        }
        fs.mkdirSync(path.join(fd, 'kd', 'package.json'), { recursive: true }) //package.json為資料夾
        assert.equal(fsFindPkgRoot('x-a', { fdFrom: path.join(fd, 'kd') }), fd)
    })

    it(`a package.json with a BOM is read`, function() {
        let fd = pkg('x-a', P('b'), `\uFEFF${JSON.stringify({ name: 'x-a' })}`)
        assert.equal(fsFindPkgRoot('x-a', { fdFrom: fd }), fd)
    })

    it(`a scoped name; the folder name alone does not count`, function() {
        let fd = pkg('@sc/x-a', P('node_modules', '@sc', 'x-a'))
        pkg('x-real', P('node_modules', 'x-alias')) //以別名安裝
        assert.deepEqual(['@sc/x-a', 'x-a', 'x-alias', 'x-real'].map((v) => fsFindPkgRoot(v, { fdFrom: P('dist') })), [fd, null, null, null])
    })

    it(`a package installed as a link is found under node_modules; the path is the one of the link`, function() {
        let real = pkg('x-a', P('real'))
        fs.mkdirSync(P('p', 'node_modules'), { recursive: true })
        fs.symlinkSync(real, P('p', 'node_modules', 'x-a'), 'junction')
        assert.equal(fsFindPkgRoot('x-a', { fdFrom: P('p', 'dist') }), P('p', 'node_modules', 'x-a'))
    })

    it(`not found above opt.fdFrom: the working directory is searched, also when opt.fdFrom is not given or invalid`, function() {
        let script = `import f from ${JSON.stringify(pathToFileURL(path.resolve('./src/fsFindPkgRoot.mjs')).href)}
            let opts = [undefined, null, {}, { fdFrom: ${JSON.stringify(P('else'))} }, ...[null, '', 5, 'a\\0b', 'http://127.0.0.1/a.mjs', 'file://%', 'data:text/javascript,1', {}].map((fdFrom) => ({ fdFrom }))]
            console.log(JSON.stringify(opts.map((o) => f('x-a', o))))`
        let fd = pkg('x-a', P('w', 'node_modules', 'x-a'))
        fs.mkdirSync(P('w', 'sub'), { recursive: true })
        fs.mkdirSync(P('else'), { recursive: true })
        let run = (cwd) => {
            let r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd, encoding: 'utf8', windowsHide: true })
            assert.equal(r.status, 0, r.stderr)
            return JSON.parse(r.stdout)
        }
        let rs = run(P('w', 'sub'))
        assert.deepEqual(rs, new Array(12).fill(fd))
        assert.deepEqual(run(P('else')), new Array(12).fill(null))
    })

    it(`a name that is not a package name returns null and looks at no file`, function() {
        pkg('x-a', P('node_modules', 'x-a'))
        pkg('x-a', P('x-a'))
        let org = fs.readFileSync
        let n = 0
        fs.readFileSync = (...a) => {
            n++
            return org(...a)
        }
        try {
            for (let v of [undefined, null, 5, '', ' ', '.', '..', '../x-a', '..\\x-a', 'x-a/', 'x-a/src', '/x-a', '@sc', '@sc/', '@/x-a', '@sc/../x-a', '@../x-a', '.x-a', '_x-a', 'x a', 'x-a\0', 'C:x-a', ['x-a'], {}]) {
                assert.equal(fsFindPkgRoot(v, { fdFrom: P('dist') }), null, String(v))
            }
            assert.equal(n, 0)
            assert.equal(fsFindPkgRoot('x-a', { fdFrom: P('dist') }), P('node_modules', 'x-a'))
            assert.ok(n > 0)
        }
        finally {
            fs.readFileSync = org
        }
    })

    it(`an opt.fdFrom that is invalid gives one warning when opt.debug is true; a valid one gives none`, function() {
        let warn = (fdFrom) => {
            getOptReader.resetWarned()
            let msgs = []
            fsFindPkgRoot('x-none', { fdFrom, debug: true, funLog: (m) => msgs.push(m) })
            return msgs.length
        }
        assert.deepEqual([5, '', 'https://example.com/a.mjs', P('dist'), undefined].map(warn), [1, 1, 1, 0, 0])
    })

    it(`the text of the warnings: an invalid opt.fdFrom, and a name of an option that is not known`, function() {
        getOptReader.resetWarned()
        let msgs = []
        for (let opt of [{ fdFrom: 5 }, { fdfrom: '.' }]) {
            fsFindPkgRoot('x-none', { ...opt, debug: true, funLog: (m) => msgs.push(m) })
        }
        assert.deepEqual(msgs, [
            '[fsFindPkgRoot] invalid opt.fdFrom: must be a folder path, a file path or a file: URL, using default the working directory',
            '[fsFindPkgRoot] invalid opt.fdfrom: unknown option, ignored',
        ])
    })

    it(`an opt.fdFrom with a NUL character is invalid: the folders above it are not searched either`, function() {
        pkg('x-a', P())
        assert.equal(fsFindPkgRoot('x-a', { fdFrom: P('dist') }), P())
        assert.equal(fsFindPkgRoot('x-a', { fdFrom: P('dist', 'a\0b') }), null)
    })

    it(`an opt that can not be read, or a working directory that does not exist, does not throw`, function() {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        assert.equal(fsFindPkgRoot('x-none', proxy), null)
        let org = process.cwd
        process.cwd = () => {
            throw new Error('ENOENT: uv_cwd')
        }
        try {
            assert.equal(fsFindPkgRoot('x-none', { fdFrom: P('dist') }), null)
            assert.equal(fsFindPkgRoot('x-none'), null)
            assert.equal(fsFindPkgRoot('x-none', { fdFrom: 'rel' }), null)
        }
        finally {
            process.cwd = org
        }
    })

    it(`this package finds itself from its own file`, function() {
        assert.equal(fsFindPkgRoot('wsemi', { fdFrom: import.meta.url }), path.resolve('.'))
    })

})
