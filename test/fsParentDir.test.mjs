import assert from 'assert'
import path from 'path'
import fs from 'fs'
import http from 'http'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import fsAppendLineCore from '../src/fsAppendLineCore.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsWriteBufferAtomicCore from '../src/fsWriteBufferAtomicCore.mjs'
import fsCreateFileCore from '../src/fsCreateFileCore.mjs'
import fsRenameFileCore from '../src/fsRenameFileCore.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import fsDownloadFileCore from '../src/fsDownloadFileCore.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'


//規則: R-FS-PARENT-01(sgud/rule/rulebook_fssync.md)
//  1. fs寫入類9個Core以平台之dirname語意推導上層資料夾: posix僅'/'為分隔字元(反斜線是合法之檔名字元); Windows之'/'與'\'皆是, 保留UNC之前置雙分隔字元
//  2. opt.path提供dirname函數者以之推導; 未給、不提供dirname或不可讀者依執行平台推導; 注入之dirname拋錯依各函數之失敗通道回報
//  3. 沒有要建立之資料夾(上層為本進程工作目錄、UNC共用根目錄、Windows之磁碟根與目前磁碟之根)時不建立任何資料夾; 磁碟根下之檔寫入成功
let px = path.posix
let wn = path.win32


//mkdirs, 記憶體fs之建資料夾紀錄
let mkdirs = (m) => m.ops.filter((v) => v.startsWith('mkdir '))


//withPlatform, 暫時改變process.platform(驗未注入path時依執行平台推導), 結束一律還原
async function withPlatform(platform, fn) {
    let desc = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    try {
        return await fn()
    }
    finally {
        Object.defineProperty(process, 'platform', desc)
    }
}


//cores, 各Core之呼叫(以to為要寫入或更名之目的路徑, 回傳{ ok, err }); extraFiles為該Core所需之前置檔案(位於p之根下)
let cores = [
    {
        name: 'fsAppendLineCore',
        call: (to, o) => fsAppendLineCore(to, 'c', o),
        tailSepMsg: 'invalid fp: must be a file path', //同fsWriteTextCore(R-FS-APPEND-LINE-01)
        content: 'c\n', //每列之後加換行
    },
    {
        name: 'fsWriteTextCore',
        call: (to, o) => fsWriteTextCore(to, 'c', o),
        //目標以分隔字元結尾者不查狀態即拒收(R-FS-PROTECTED-01之isProtectedFilePath, c774): 兩種分隔字元之解讀取聯集, posix名稱以反斜線結尾者亦拒收(已知限制)
        tailSepMsg: 'invalid fp: must be a file path',
    },
    {
        name: 'fsWriteTextAtomicCore',
        call: (to, o) => fsWriteTextAtomicCore(to, 'c', o),
        tailSepMsg: 'invalid fp: must be a file path', //同fsWriteTextCore(774b, R-FS-ATOMIC-01規則1)
    },
    {
        name: 'fsWriteBufferAtomicCore',
        call: (to, o) => fsWriteBufferAtomicCore(to, new Uint8Array([99]), o),
        tailSepMsg: 'invalid fp: must be a file path', //同fsWriteTextAtomicCore(R-FS-ATOMIC-02)
    },
    {
        name: 'fsCreateFileCore',
        call: (to, o) => fsCreateFileCore(to, 'c', o),
        tailSepMsg: 'invalid fp: must be a file path', //同fsWriteTextCore(c774)
    },
    {
        name: 'fsRenameFileCore',
        pre: (root) => ({ [`${root}from.txt`]: 'c' }),
        call: (to, o, root) => fsRenameFileCore(`${root}from.txt`, to, o),
        tailSepMsg: 'invalid fpNew: must be a file path', //同fsWriteTextCore(c774)
    },
    {
        name: 'fsRenameFolderCore',
        pre: (root) => ({ [`${root}fromdir${root.endsWith('/') ? '/' : '\\'}f`]: 'c' }),
        call: (to, o, root) => fsRenameFolderCore(`${root}fromdir`, to, o),
        isFolder: true,
        dirnames: ['/r/base/f', '/r/base/made', '/r/base/f'], //重疊判定先取新路徑既存之最近上層, 再取上層資料夾
    },
    {
        name: 'fsDownloadFileCore',
        call: (to, o) => fsDownloadFileCore(urlData, to, { ...o, Readable, pipeline }),
        tailSepMsg: 'invalid fpOut: must be a file path', //同fsWriteTextCore(c774)
    },
    {
        name: 'fsMergeFilesCore',
        pre: (root) => ({ [`${root}part1`]: 'c' }),
        call: (to, o, root) => fsMergeFilesCore([`${root}part1`], to, o),
        //輸出以分隔字元結尾者不查狀態即拒收(R-FS-PROTECTED-01之isProtectedFilePath, ws765d; c774起訊息為'invalid fpOut: must be a file path'): 兩種分隔字元之解讀取聯集, posix名稱以反斜線結尾者亦拒收(已知限制)
        tailSepMsg: 'invalid fpOut: must be a file path',
    },
]


//settle, 統一結果: 各Core之成功回{ ok: true }, 失敗回{ ok: false, err }
async function settle(fn) {
    try {
        let r = await fn()
        if (r && typeof r === 'object' && 'error' in r) {
            return { ok: false, err: r.error }
        }
        return { ok: true }
    }
    catch (err) {
        return { ok: false, err }
    }
}


let server = null
let urlData = ''


describe(`fs寫入類Core之上層資料夾推導(R-FS-PARENT-01)`, function() {

    before(async function() {
        server = http.createServer((req, res) => res.end('c'))
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
        urlData = `http://127.0.0.1:${server.address().port}/d`
    })

    after(async function() {
        await new Promise((resolve) => server.close(resolve))
    })

    for (let c of cores) {

        //run, 建立記憶體fs(根下含前置檔案)並呼叫, 回傳{ m, r, before }
        let run = async (p, root, to, { opt = {}, dirs = [] } = {}) => {
            let m = makeMemFs(p, { files: c.pre ? c.pre(root) : {}, dirs: [root, ...dirs] })
            let before = m.snapshot()
            let r = await settle(() => c.call(to, { fs: m.fs, ...opt }, root))
            return { m, r, before }
        }

        //written, 目的路徑已寫入(資料夾更名者為其下之檔)
        let written = (m, p, to) => m.read(c.isFolder ? p.join(to, 'f') : to)
        let content = c.content || 'c'

        describe(c.name, function() {

            it(`posix(注入path.posix): 檔名含反斜線: 寫到該名稱, 不建立任何資料夾(規則1)`, async function() {
                for (let name of ['a\\b', '..\\victim', 'sub\\\\x', '\\x', 'x:', 'a:\\']) {
                    let to = `/r/base/${name}`
                    let { m, r } = await run(px, '/r/', to, { opt: { path: px }, dirs: ['/r/base'] })
                    if (c.tailSepMsg && /\\$/.test(name)) {
                        assert.deepStrictEqual({ r, ops: m.ops }, { r: { ok: false, err: c.tailSepMsg }, ops: [] }, name)
                        continue
                    }
                    assert.deepStrictEqual(r, { ok: true }, name)
                    assert.deepStrictEqual(mkdirs(m), [], name)
                    assert.strictEqual(written(m, px, to), content, name)
                }
            })

            it(`posix(注入path.posix): 檔名全由反斜線組成: 不在目標資料夾外建立任何資料夾(規則1)`, async function() {
                for (let name of ['\\', '\\\\', '\\\\\\\\']) {
                    let to = `/r/base/${name}`
                    let { m, r, before } = await run(px, '/r/', to, { opt: { path: px }, dirs: ['/r/base'] })
                    if (c.tailSepMsg) {
                        assert.deepStrictEqual({ r, ops: m.ops }, { r: { ok: false, err: c.tailSepMsg }, ops: [] }, name)
                        continue
                    }
                    assert.deepStrictEqual(r, { ok: true }, name)
                    assert.deepStrictEqual(mkdirs(m), [], name)
                    let outside = (s) => s.filter((v) => !v.includes('/r/base/') && !v.includes('/r/from') && !v.includes('/r/part'))
                    assert.deepStrictEqual(outside(m.snapshot()), outside(before), name)
                }
            })

            it(`posix(注入path.posix): 上層不存在而檔名含反斜線: 只建立真正之上層(規則1)`, async function() {
                let to = '/r/base/new/s\\f'
                let { m, r } = await run(px, '/r/', to, { opt: { path: px }, dirs: ['/r/base'] })
                assert.deepStrictEqual(r, { ok: true })
                assert.deepStrictEqual(mkdirs(m), ['mkdir /r/base/new'])
                assert.strictEqual(written(m, px, to), content)
            })

            it(`posix(未注入path, 執行平台為linux): 檔名含反斜線同樣依posix推導(規則2)`, async function() {
                await withPlatform('linux', async () => {
                    let to = '/r/base/new/s\\f'
                    let { m, r } = await run(px, '/r/', to, { dirs: ['/r/base'] })
                    assert.deepStrictEqual(r, { ok: true })
                    assert.deepStrictEqual(mkdirs(m), ['mkdir /r/base/new'])
                })
            })

            it(`Windows(注入path.win32): UNC之上層為同一共用之資料夾, 不推成本機路徑(規則1)`, async function() {
                let to = '\\\\srv\\share\\dir\\sub\\f.txt'
                let { m, r } = await run(wn, 'C:\\r\\', to, { opt: { path: wn }, dirs: ['\\\\srv\\share\\'] })
                assert.deepStrictEqual(r, { ok: true })
                assert.deepStrictEqual(mkdirs(m), ['mkdir \\\\srv\\share\\dir\\sub'])
                assert.strictEqual(written(m, wn, to), content)
                assert.deepStrictEqual(m.snapshot().filter((v) => /^d C:\\srv/.test(v)), [])
            })

            it(`Windows(注入path.win32): UNC共用根目錄下之檔: 不建立任何資料夾(規則3)`, async function() {
                for (let to of ['\\\\srv\\share\\f.txt', '//srv/share/f.txt']) {
                    let { m, r } = await run(wn, 'C:\\r\\', to, { opt: { path: wn }, dirs: ['\\\\srv\\share\\'] })
                    assert.deepStrictEqual(r, { ok: true }, to)
                    assert.deepStrictEqual(mkdirs(m), [], to)
                }
            })

            it(`Windows(未注入path, 執行平台為win32): UNC同樣依win32推導(規則2)`, async function() {
                await withPlatform('win32', async () => {
                    let to = '\\\\srv\\share\\dir\\f.txt'
                    let { m, r } = await run(wn, 'C:\\r\\', to, { dirs: ['\\\\srv\\share\\'] })
                    assert.deepStrictEqual(r, { ok: true })
                    assert.deepStrictEqual(mkdirs(m), ['mkdir \\\\srv\\share\\dir'])
                })
            })

            it(`Windows(注入path.win32): 一般路徑('/'與'\\'皆為分隔字元)之上層照常建立(行為保持)`, async function() {
                let to = 'C:\\r\\base/n1\\f'
                let { m, r } = await run(wn, 'C:\\r\\', to, { opt: { path: wn }, dirs: ['C:\\r\\base'] })
                assert.deepStrictEqual(r, { ok: true })
                assert.deepStrictEqual(mkdirs(m), ['mkdir C:\\r\\base\\n1'])
                assert.strictEqual(written(m, wn, to), content)
            })

            it(`Windows(注入path.win32與未注入而執行平台為win32): 磁碟根下之檔寫入成功, 不對任何路徑呼叫mkdirSync(規則3)`, async function() {
                for (let inject of [true, false]) {
                    for (let to of ['C:\\f', 'C:/f', 'C:\\\\f', '/f', '\\f', 'D:\\f', 'D:/f']) {
                        await withPlatform('win32', async () => {
                            //'/f'、'\\f'為目前磁碟之根下, 依執行行程之工作目錄所在磁碟解析(path.win32.resolve; 第742項: 工作目錄不在C、D槽時原缺該根而7個Core皆紅), 故記憶體fs須含該磁碟根; 非Windows之執行平台以'\\'為根
                            let rootCwd = wn.parse(wn.resolve('\\')).root
                            let m = makeMemFs(wn, { files: c.pre ? c.pre('C:\\r\\') : {}, dirs: ['C:\\r\\', 'D:\\', rootCwd], rootMkdirError: true })
                            let called = []
                            let fs2 = {
                                ...m.fs,
                                mkdirSync: (fd, ...args) => {
                                    called.push(fd)
                                    return m.fs.mkdirSync(fd, ...args)
                                },
                            }
                            let r = await settle(() => c.call(to, inject ? { fs: fs2, path: wn } : { fs: fs2 }, 'C:\\r\\'))
                            let tag = `${inject ? '注入' : '未注入'} ${to}`
                            assert.deepStrictEqual(r, { ok: true }, tag)
                            assert.deepStrictEqual(called, [], tag)
                            assert.strictEqual(written(m, wn, to), content, tag)
                        })
                    }
                }
            })

            it(`Windows(注入path.win32): 不存在之磁碟根下之檔仍回錯誤, 不建立任何項目(規則3)`, async function() {
                let m = makeMemFs(wn, { files: c.pre ? c.pre('C:\\r\\') : {}, dirs: ['C:\\r\\'], rootMkdirError: true })
                let s = m.snapshot()
                let r = await settle(() => c.call('Q:\\f', { fs: m.fs, path: wn }, 'C:\\r\\'))
                assert.strictEqual(r.ok, false)
                assert.deepStrictEqual(m.snapshot(), s)
            })

            it(`opt.path不提供dirname(含讀取拋錯)視為未給, 依執行平台推導(規則2)`, async function() {
                let bad = {
                    get dirname() {
                        throw new Error('boom')
                    }
                }
                for (let p of [{}, { dirname: 'x' }, 'str', 5, bad, null]) {
                    await withPlatform('linux', async () => {
                        let { m, r } = await run(px, '/r/', '/r/base/new/s\\f', { opt: { path: p }, dirs: ['/r/base'] })
                        assert.deepStrictEqual(r, { ok: true })
                        assert.deepStrictEqual(mkdirs(m), ['mkdir /r/base/new'])
                    })
                }
                //opt.path本身為讀取即拋錯之存取器
                await withPlatform('linux', async () => {
                    let m = makeMemFs(px, { files: c.pre ? c.pre('/r/') : {}, dirs: ['/r/', '/r/base'] })
                    let o = { fs: m.fs }
                    Object.defineProperty(o, 'path', {
                        enumerable: false,
                        get() {
                            throw new Error('boom')
                        }
                    })
                    let r = await settle(() => c.call('/r/base/f', o, '/r/'))
                    assert.deepStrictEqual(r, { ok: true })
                })
            })

            it(`注入之path.dirname被使用(規則2)`, async function() {
                let seen = []
                let p = {
                    ...px,
                    dirname: (fp) => {
                        seen.push(fp)
                        return '/r/base/made'
                    }
                }
                let { m } = await run(px, '/r/', '/r/base/f', { opt: { path: p }, dirs: ['/r/base'] })
                assert.deepStrictEqual(seen, c.dirnames || ['/r/base/f'])
                assert.deepStrictEqual(mkdirs(m), ['mkdir /r/base/made'])
            })

            it(`注入之path.dirname拋錯: 依該函數之失敗通道回報, 不寫入(規則2)`, async function() {
                let p = {
                    dirname: () => {
                        throw new Error('dirname boom')
                    }
                }
                let { m, r } = await run(px, '/r/', '/r/base/f', { opt: { path: p }, dirs: ['/r/base'] })
                assert.strictEqual(r.ok, false)
                assert.ok(String(r.err).includes('dirname boom'), String(r.err))
                assert.deepStrictEqual(m.ops, [])
            })

        })

    }

    describe(`推導之判定同Node之dirname`, function() {

        let mod = null
        before(async function() {
            mod = await import('../src/_fsParentDir.mjs')
        })

        it(`fsPathKey: Windows語意者不分大小寫而不誤併磁碟上之兩檔, 其餘原樣`, function() {
            let key = (fp, p) => mod.fsPathKey(fp, { path: p })
            assert.strictEqual(key('C:\\Temp\\報告.DOCX', path.win32), key('c:\\temp\\報告.docx', path.win32))
            assert.notStrictEqual(key('C:\\\u00df', path.win32), key('C:\\SS', path.win32))
            assert.notStrictEqual(key('C:\\\u0131', path.win32), key('C:\\i', path.win32))
            //foldFileName相同而磁碟為兩檔者亦不誤併
            for (let [a, b] of [['k', '\u212a'], ['K', '\u212a'], ['\u00e5', '\u212b'], ['\u03c9', '\u2126'], ['\u00df', '\u1e9e'], ['\u03b8', '\u03f4']]) {
                assert.notStrictEqual(key(`C:\\${a}`, path.win32), key(`C:\\${b}`, path.win32), a)
            }
            //磁碟為同一檔者皆相同
            for (let [a, b] of [['\u00e4', '\u00c4'], ['\u03c3', '\u03a3'], ['\u1fb3', '\u1fbc'], ['\u0436', '\u0416'], ['\u00ff', '\u0178']]) {
                assert.strictEqual(key(`C:\\${a}`, path.win32), key(`C:\\${b}`, path.win32), a)
            }
            assert.strictEqual(key('/Temp/A', path.posix), '/Temp/A')
        })

        //gen, 固定種子之隨機路徑
        let gen = (frags, n, seed) => {
            let rnd = (k) => {
                seed = (seed * 1103515245 + 12345) % 2147483648
                return Math.floor((seed / 2147483648) * k)
            }
            let out = []
            for (let i = 0; i < n; i++) {
                let s = ''
                let m = rnd(10)
                for (let j = 0; j < m; j++) {
                    s += frags[rnd(frags.length)]
                }
                out.push(s)
            }
            return out
        }

        it(`注入之path有dirname而無sep者依執行平台(規則2): 上層資料夾、比較鍵、最末段與名稱之限制皆同`, async function() {
            let { default: chkFsWinName } = await import('../src/_chkFsWinName.mjs')
            let desc = Object.getOwnPropertyDescriptor(process, 'platform')
            let run = (platform, pm) => {
                Object.defineProperty(process, 'platform', { ...desc, value: platform })
                try {
                    let opt = { path: pm }
                    return [mod.getRule(opt).win32, mod.default('C:\\a.txt', opt), mod.fsPathKey('A', opt) === mod.fsPathKey('a', opt), mod.fsLastName('x\\y', opt), chkFsWinName('a/con', 'fp', opt) !== null]
                }
                finally {
                    Object.defineProperty(process, 'platform', desc)
                }
            }
            let W = [true, '', true, 'y', true]
            let P = [false, '', false, 'x\\y', false]
            for (let sep of [undefined, null, 1]) { //不是字串者同未提供
                assert.deepStrictEqual([sep, run('win32', { dirname: wn.dirname, sep })], [sep, W])
                assert.deepStrictEqual([sep, run('linux', { dirname: px.dirname, sep })], [sep, P])
            }
            for (let platform of ['win32', 'linux']) { //有sep者依其sep, 不看執行平台
                assert.deepStrictEqual(run(platform, { dirname: wn.dirname, sep: '\\' }), W)
                assert.deepStrictEqual(run(platform, { dirname: px.dirname, sep: '/' }), P)
            }
        })

        it(`dirnamePosix與path.posix.dirname、dirnameWin32與path.win32.dirname於隨機路徑逐一相同`, function() {
            let frags = ['a', 'b', '.', '..', '/', '/', '\\', '\\', ':', 'C:', ' ', '?', 'UNC', 'srv', '中']
            let diff = []
            for (let s of gen(frags, 60000, 20261129)) {
                if (mod.dirnamePosix(s) !== px.dirname(s)) {
                    diff.push(['posix', s])
                }
                if (mod.dirnameWin32(s) !== wn.dirname(s)) {
                    diff.push(['win32', s])
                }
            }
            assert.deepStrictEqual(diff.slice(0, 5), [])
        })

        it(`rootWin32與path.win32.parse之root於根之各種寫法及隨機路徑逐一相同`, function() {
            let heads = ['', '/', '\\', '//', '\\\\', '//a', '//a/', '\\\\a\\', '\\\\a\\b', '\\\\a\\b\\', '//a//b', '\\\\?\\', '//./pipe/', 'C:', 'C:\\', 'c:/', 'C', ':']
            let vs = heads.flatMap((h) => ['', 'x', 'x/y', '/', ':', '.'].map((t) => h + t)).filter((s) => s !== '')
            vs = [...vs, ...gen(['a', 'b', '.', '/', '/', '\\', '\\', ':', 'C:', ' ', '?', 'UNC'], 20000, 20261227).filter((s) => s !== '')]
            let diff = vs.filter((s) => mod.rootWin32(s) !== wn.parse(s).root).map((s) => [s, mod.rootWin32(s), wn.parse(s).root])
            assert.deepStrictEqual(diff.slice(0, 5), [])
        })

        it(`沒有要建立之資料夾(含磁碟根)時回'', 其餘沿推導值(規則3)`, function() {
            let d = mod.default
            let cases = [
                [px, 'f', ''], [px, './f', ''], [px, '..', ''], [px, '/f', '/'], [px, '/a/f', '/a'], [px, 'a/b/', 'a'], [px, '\\a', ''], [px, 'a\\/f', 'a\\'],
                [wn, 'f', ''], [wn, 'C:f', ''], [wn, 'C:a\\f', 'C:a'], [wn, 'C:\\f', ''], [wn, 'C:/f', ''], [wn, 'D:\\\\f', ''], [wn, '\\f', ''], [wn, '/f', ''], [wn, 'C:\\a\\f', 'C:\\a'], [wn, 'C:/a/f', 'C:/a'],
                [wn, '\\\\srv\\share\\f', ''], [wn, '\\\\srv\\share', ''], [wn, '//srv/share/f', ''], [wn, '\\\\srv\\share\\d\\f', '\\\\srv\\share\\d'],
                [wn, '\\\\?\\C:\\f', ''], [wn, '\\\\?\\C:\\d\\f', '\\\\?\\C:\\d'], [wn, '\\\\?\\UNC\\srv\\share\\f', ''], [wn, '\\\\?\\UNC\\srv\\share\\d\\f', '\\\\?\\UNC\\srv\\share\\d'],
                [px, '/a/x:', '/a'], [px, 'a:', ''], [wn, 'a\\x:', 'a\\x:\\'], [wn, 'x:', 'x:\\'], [wn, 'ab:', 'ab:\\'], [wn, 'a/x:/', ''], [wn, 'C:\\d\\x:', 'C:\\d\\x:\\'], [wn, 'C:', 'C:\\'], [wn, 'C:\\', 'C:\\'], [wn, 'C:/', ''], [wn, 'x:/', ''], [wn, 'x:\\/', ''],
            ]
            for (let [p, fp, want] of cases) {
                assert.strictEqual(d(fp, { path: p }), want, `${p.sep} ${JSON.stringify(fp)}`)
            }
        })

        it(`真實fs(Windows): 末段以冒號結尾之路徑(替代資料流語法): 回錯誤且不建立任何檔案與資料夾(同原行為)`, function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let fd = path.resolve('./test/_tmp/fsParentDirColon')
            fs.rmSync(fd, { recursive: true, force: true })
            fs.mkdirSync(fd, { recursive: true })
            for (let rel of ['x:', 'a/x:', 'a\\b\\x:', 'a/x:/']) {
                for (let f of [fsWriteTextCore, fsWriteTextAtomicCore, fsCreateFileCore]) {
                    let r = f(`${fd}/${rel}`, 'c', { fs })
                    assert.ok(r.error, rel)
                    assert.deepStrictEqual(fs.readdirSync(fd), [], rel)
                }
            }
            fs.rmSync(fd, { recursive: true, force: true })
        })

        it(`真實fs: 本平台之一般路徑(純檔名、./、巢狀、含尾端分隔)寫入結果同原行為`, function() {
            let fd = path.resolve('./test/_tmp/fsParentDir')
            fs.rmSync(fd, { recursive: true, force: true })
            let rel = path.relative(process.cwd(), fd).replaceAll(path.sep, '/')
            for (let to of [`${rel}/a/b/f1`, `./${rel}/a//c/f2`, path.join(fd, 'x', 'y', 'f3')]) {
                assert.deepStrictEqual(fsWriteTextAtomicCore(to, 'c', { fs }), { success: to })
                assert.strictEqual(fs.readFileSync(to, 'utf8'), 'c')
            }
            fs.rmSync(fd, { recursive: true, force: true })
        })

    })

})
