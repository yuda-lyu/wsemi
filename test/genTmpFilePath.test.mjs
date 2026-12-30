import assert from 'assert'
import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import genTmpFilePath from '../src/genTmpFilePath.mjs'
import { tmpPathWith, PREFIX_MAX, N_RAND, N_RESERVE } from '../src/_tmpPath.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { hostileValues } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第920項b輪 genTmpFilePath(ext, opt) 之行為表(R-TMP-PATH-01, sgud/rule/rulebook_helper.md); 每案標明對應之列
//  列1 檔名 = prefix(截至150個UTF-8位元組, 不拆多位元組字元與代理對) + pid + '.' + 8碼英數 + ('.' + ext); 無ext者不含最末之點
//  列2 ext可帶一個開頭之點; 未給(undefined、null、'')無副檔名; 給了而無效(非字串、非點分隔之英數_-段、超過32字元)拋Error(固定訊息)
//  列3 prefix非預期(非字串、含'/'、'\'、Windows檔名禁用字元'<>:"|?*'(不分平台)、控制字元) → 視為未給(K3), 不拋錯
//  列4 本機(預設): 資料夾為opt.fd(未給為os.tmpdir()), 回傳path.resolve之絕對路徑(相對之fd以工作目錄解析)
//  列5 opt.fd給了而無效(非字串、空字串、含NUL)、opt非一般物件 → 拋Error(寫入目標之鍵, K3例外)
//  列6 posix:true → path.posix.join(fd, 名稱), 不解析為本機路徑、不碰檔案系統; 未給fd或同時reserve:true → 拋Error
//  列7 reserve:true → openSync(路徑, 'wx')建立空檔並關閉; EEXIST換名重試至多5次; 其他錯誤即拋(訊息'operation failed (code X)', 不帶路徑); 關閉失敗刪除本次建立之檔後拋
//  列8 亂數: 8碼英數(62種), 拒絕取樣(位元組 >= 248 捨棄); 連續呼叫不重複
let win = process.platform === 'win32'
let reRand = '[0-9A-Za-z]{8}'


//escRe, 字串轉正則之字面
function escRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}


//fakeDeps, 以替身fs記錄呼叫; openPlan為各次openSync之結果('ok'或錯誤碼字串)
function fakeDeps(openPlan = [], opt = {}) {
    let calls = []
    let iOpen = 0
    let fsFake = {
        openSync(fp, flag) {
            calls.push(['open', fp, flag])
            let p = openPlan[iOpen++] || 'ok'
            if (p !== 'ok') {
                let e = new Error(`${p}: fake open '${fp}'`)
                e.code = p
                e.path = fp
                throw e
            }
            return 77
        },
        closeSync(h) {
            calls.push(['close', h])
            if (opt.closeErr) {
                let e = new Error(`${opt.closeErr}: fake close`)
                e.code = opt.closeErr
                throw e
            }
        },
        unlinkSync(fp) {
            calls.push(['unlink', fp])
            if (opt.unlinkErr) {
                throw new Error('unlink failed')
            }
        },
    }
    let deps = { fs: fsFake, path, os: { tmpdir: () => path.resolve('/fake-tmp-ws920b') }, randomBytes: opt.randomBytes || crypto.randomBytes, pid: 4321 }
    return { deps, calls }
}


describe(`genTmpFilePath`, function() {

    let root = path.resolve('./test/_tmp/genTmpFilePath')

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
    })

    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
        assert.strict.deepStrictEqual(fs.existsSync(root), false)
    })

    it(`列8: 產名於有限時間內結束(子行程限時10秒; 亂數取樣迴圈若不終止, 於此轉為失敗而非使整檔停住)`, function() {
        //置於首案: 其後各案於同一行程呼叫產名, 取樣迴圈不終止時會同步停住而無從判定
        this.timeout(60000)
        let u = (f) => JSON.stringify(pathToFileURL(path.resolve(f)).href)
        let code = [
            `import genTmpFilePath from ${u('./src/genTmpFilePath.mjs')}`,
            `import { tmpPathWith } from ${u('./src/_tmpPath.mjs')}`,
            `import path from 'path'`,
            `let re = /^4321\\.[0-9A-Za-z]{8}$/`,
            `let ok = true`,
            `for (let i = 0; i < 200; i++) { ok = ok && /^[0-9A-Za-z]{8}$/.test(path.basename(genTmpFilePath('')).split('.')[1]) }`,
            //先整批捨棄、再有效之替身(取樣須跨批)、及有效位元組只在批尾者
            `let mk = (bs) => { let n = 0; return { fs: {}, path, os: { tmpdir: () => path.resolve('/fake-tmp-ws920b') }, randomBytes: () => Buffer.from(bs[Math.min(n++, bs.length - 1)]), pid: 4321 } }`,
            `let all248 = Array(16).fill(250)`,
            `let valid = Array(16).fill(0).map((x, i) => i)`,
            `let tail = Array(16).fill(255).map((x, i) => (i >= 8 ? i : 255))`,
            `for (let bs of [[all248, valid], [tail], [all248, all248, tail]]) { ok = ok && re.test(path.basename(tmpPathWith('', {}, mk(bs)))) }`,
            `console.log(ok ? 'ok' : 'bad')`,
        ].join('\n')
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 10000, windowsHide: true })
        assert.strict.deepStrictEqual([r.status, String(r.stdout).trim()], [0, 'ok'], String(r.stderr))
    })

    it(`列1、列4: 預設位於os.tmpdir(), 檔名為pid.亂數.副檔名, 不建檔`, function() {
        let fp = genTmpFilePath('png', { prefix: 'shot-' })
        assert.strict.deepStrictEqual(path.dirname(fp), path.resolve(os.tmpdir()))
        assert.strict.ok(path.isAbsolute(fp))
        assert.strict.match(path.basename(fp), new RegExp(`^shot-${process.pid}\\.${reRand}\\.png$`))
        assert.strict.deepStrictEqual(fs.existsSync(fp), false)
        //無prefix、無副檔名
        let fp2 = genTmpFilePath()
        assert.strict.match(path.basename(fp2), new RegExp(`^${process.pid}\\.${reRand}$`))
    })

    it(`列2: ext之寫法(開頭之點、多段、未給)`, function() {
        let { deps } = fakeDeps()
        let nameOf = (ext) => path.basename(tmpPathWith(ext, {}, deps))
        assert.strict.match(nameOf('png'), new RegExp(`^4321\\.${reRand}\\.png$`))
        assert.strict.match(nameOf('.png'), new RegExp(`^4321\\.${reRand}\\.png$`))
        assert.strict.match(nameOf('tar.gz'), new RegExp(`^4321\\.${reRand}\\.tar\\.gz$`))
        assert.strict.match(nameOf('.tar.gz'), new RegExp(`^4321\\.${reRand}\\.tar\\.gz$`))
        assert.strict.match(nameOf('a_b-C9'), new RegExp(`^4321\\.${reRand}\\.a_b-C9$`))
        assert.strict.match(nameOf('x'.repeat(32)), new RegExp(`^4321\\.${reRand}\\.x{32}$`))
        for (let e of [undefined, null, '']) {
            assert.strict.match(nameOf(e), new RegExp(`^4321\\.${reRand}$`))
        }
    })

    it(`列2: ext給了而無效 → 拋固定訊息之Error(不帶值)`, function() {
        let msg = 'invalid ext: must be a file extension of letters, digits, _ or - parts separated by dots, at most 32 characters'
        let { deps, calls } = fakeDeps()
        for (let e of ['.', '..', '..png', 'a..b', 'a.', '.a.', 'a/b', 'a\\b', '../x', 'a b', 'a:b', 'ü', '中', 'x'.repeat(33), 'a\u0000', 0, 123, true, {}, [], ['png'], new String('png'), () => 'png', Symbol('png'), 1n]) {
            assert.strict.throws(() => tmpPathWith(e, {}, deps), (err) => err instanceof Error && err.message === msg, String(typeof e === 'symbol' ? 'symbol' : e))
            assert.strict.throws(() => genTmpFilePath(e), { message: msg })
        }
        for (let h of hostileValues()) {
            assert.strict.throws(() => genTmpFilePath(h.value), { message: msg }, h.name)
        }
        //ext無效時不碰檔案系統
        assert.strict.throws(() => tmpPathWith('a/b', { reserve: true }, deps), { message: msg })
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`列1: prefix截至150個UTF-8位元組, 不拆多位元組字元與代理對`, function() {
        let { deps } = fakeDeps()
        let cases = [
            ['a'.repeat(300), 'a'.repeat(150)],
            ['a'.repeat(150), 'a'.repeat(150)],
            ['a'.repeat(149), 'a'.repeat(149)],
            ['é'.repeat(100), 'é'.repeat(75)], //2位元組 × 75 = 150
            ['a' + 'é'.repeat(100), 'a' + 'é'.repeat(74)], //1 + 148, 下一字將為151
            ['中'.repeat(60), '中'.repeat(50)], //3 × 50 = 150
            ['a' + '中'.repeat(60), 'a' + '中'.repeat(49)], //1 + 147, 下一字將為151
            ['ab' + '中'.repeat(60), 'ab' + '中'.repeat(49)], //2 + 147 = 149, 下一字將為152
            ['😀'.repeat(40), '😀'.repeat(37)], //4 × 37 = 148, 下一字將為152
            ['aa' + '😀'.repeat(40), 'aa' + '😀'.repeat(37)], //2 + 148 = 150
            ['aaa' + '😀'.repeat(40), 'aaa' + '😀'.repeat(36)], //3 + 144 = 147, 下一字將為151
        ]
        for (let [prefix, want] of cases) {
            let name = path.basename(tmpPathWith('part', { prefix }, deps))
            let got = name.slice(0, name.length - `4321.xxxxxxxx.part`.length)
            assert.strict.deepStrictEqual(got, want, `prefix長${Buffer.byteLength(prefix)}位元組`)
            assert.strict.ok(Buffer.byteLength(got) <= PREFIX_MAX)
            //不含半個代理對, 經UTF-8往返不變
            assert.strict.ok(got.isWellFormed())
            assert.strict.deepStrictEqual(Buffer.from(got, 'utf8').toString('utf8'), got)
        }
    })

    it(`列1: 檔名一段不超過255位元組(最長prefix、最長副檔名、10位數pid)`, function() {
        let { deps } = fakeDeps()
        deps.pid = 4294967295
        let name = path.basename(tmpPathWith('x'.repeat(32), { prefix: '中'.repeat(100) }, deps))
        assert.strict.ok(Buffer.byteLength(name) <= 255, String(Buffer.byteLength(name)))
        assert.strict.deepStrictEqual(Buffer.byteLength(name), 150 + 10 + 1 + N_RAND + 1 + 32)
    })

    it(`列3: prefix非預期之輸入視為未給, 不拋錯`, function() {
        let { deps } = fakeDeps()
        for (let p of ['a/b', 'a\\b', 'C:x', 'a:b', 'a<b', 'a>b', 'a"b', 'a|b', 'a?b', 'a*b', 'hi<>*?|', 'a\u0000b', 'a\nb', 'a\tb', '\u007f', 123, true, {}, [], ['x'], new String('x'), () => 'x', Symbol('x')]) {
            let name = path.basename(tmpPathWith('png', { prefix: p }, deps))
            assert.strict.match(name, new RegExp(`^4321\\.${reRand}\\.png$`), String(typeof p === 'symbol' ? 'symbol' : p))
        }
        //可含空白、點、減號與其他Unicode字元
        let name = path.basename(tmpPathWith('png', { prefix: 'my report v1.0 (草稿)-' }, deps))
        assert.strict.match(name, new RegExp(`^${escRe('my report v1.0 (草稿)-')}4321\\.${reRand}\\.png$`))
    })

    it(`列4: opt.fd為相對路徑時以工作目錄解析; 絕對路徑原樣; 尾端分隔字元`, function() {
        let { deps } = fakeDeps()
        let fp = tmpPathWith('png', { fd: './test/_tmp/genTmpFilePath' }, deps)
        assert.strict.deepStrictEqual(path.dirname(fp), root)
        let fp2 = tmpPathWith('png', { fd: root + path.sep }, deps)
        assert.strict.deepStrictEqual(path.dirname(fp2), root)
        let fp3 = tmpPathWith('png', {}, deps)
        assert.strict.deepStrictEqual(path.dirname(fp3), path.resolve('/fake-tmp-ws920b'))
    })

    it(`列5: opt.fd給了而無效、opt非一般物件 → 拋固定訊息之Error`, function() {
        let { deps, calls } = fakeDeps()
        let msgFd = 'invalid opt.fd: must be a non-empty string without NUL'
        for (let fd of ['', 'a\u0000b', '\u0000', '\u0000x', 'x\u0000', 0, 1, true, {}, [], ['C:/x'], new String('C:/x'), () => 'x', Symbol('x'), 1n]) {
            assert.strict.throws(() => tmpPathWith('png', { fd }, deps), (e) => e instanceof Error && e.message === msgFd)
            assert.strict.throws(() => genTmpFilePath('png', { fd, reserve: true }), { message: msgFd })
        }
        //fd為null、undefined為未給
        assert.strict.deepStrictEqual(path.dirname(tmpPathWith('png', { fd: null }, deps)), path.resolve('/fake-tmp-ws920b'))
        assert.strict.deepStrictEqual(path.dirname(tmpPathWith('png', { fd: undefined }, deps)), path.resolve('/fake-tmp-ws920b'))
        //opt非一般物件
        for (let o of [1, 'x', true, [], ['x'], () => {}, new Date(0), new Map()]) {
            assert.strict.throws(() => tmpPathWith('png', o, deps), { message: 'invalid opt: must be a readable object' })
        }
        //opt為undefined、null為未給
        assert.strict.doesNotThrow(() => tmpPathWith('png', undefined, deps))
        assert.strict.doesNotThrow(() => tmpPathWith('png', null, deps))
        //惡意之opt: 回傳路徑或拋兩種固定訊息之一, 不拋其他錯
        for (let h of hostileValues()) {
            try {
                let fp = genTmpFilePath('png', h.value)
                assert.strict.deepStrictEqual(path.dirname(fp), path.resolve(os.tmpdir()), h.name)
            }
            catch (e) {
                assert.strict.ok(['invalid opt: must be a readable object', msgFd].includes(e.message), `${h.name}: ${e.message}`)
            }
        }
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`列6: posix → path.posix.join(fd, 名稱), 不解析為本機路徑、不碰檔案系統`, function() {
        let { deps, calls } = fakeDeps()
        let fp = tmpPathWith('part', { fd: '/upload/2026', prefix: 'report.xlsx.', posix: true }, deps)
        assert.strict.match(fp, new RegExp(`^/upload/2026/report\\.xlsx\\.4321\\.${reRand}\\.part$`))
        assert.strict.match(tmpPathWith('part', { fd: '/upload/2026/', posix: true }, deps), new RegExp(`^/upload/2026/4321\\.${reRand}\\.part$`))
        assert.strict.match(tmpPathWith('part', { fd: 'upload', posix: true }, deps), new RegExp(`^upload/4321\\.${reRand}\\.part$`))
        assert.strict.match(tmpPathWith('part', { fd: '/', posix: true }, deps), new RegExp(`^/4321\\.${reRand}\\.part$`))
        assert.strict.match(tmpPathWith('part', { fd: '/a/../b', posix: true }, deps), new RegExp(`^/b/4321\\.${reRand}\\.part$`))
        //經對外函數亦同(不經本機之path.resolve)
        assert.strict.match(genTmpFilePath('part', { fd: '/upload/2026', posix: true }), new RegExp(`^/upload/2026/${process.pid}\\.${reRand}\\.part$`))
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`列6: posix未給fd或同時reserve → 拋固定訊息之Error; posix非布林視為未給`, function() {
        let { deps, calls } = fakeDeps()
        assert.strict.throws(() => tmpPathWith('part', { posix: true }, deps), { message: 'invalid opt.fd: must be given when opt.posix is true' })
        assert.strict.throws(() => tmpPathWith('part', { posix: true, fd: '/up', reserve: true }, deps), { message: 'invalid opt.reserve: must not be true when opt.posix is true' })
        assert.strict.throws(() => tmpPathWith('part', { posix: true, reserve: true }, deps), { message: 'invalid opt.reserve: must not be true when opt.posix is true' })
        //posix為'true'、1等: 視為未給(本機路徑)
        for (let pv of ['true', 1, {}, new Boolean(true)]) {
            let fp = tmpPathWith('part', { posix: pv, fd: '/up' }, deps)
            assert.strict.deepStrictEqual(fp, path.resolve('/up', path.basename(fp)))
        }
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`列7: reserve建立空檔(實體檔案系統), 連續預留不同名`, function() {
        let fps = []
        for (let i = 0; i < 20; i++) {
            let fp = genTmpFilePath('json', { fd: root, reserve: true, prefix: 'r-' })
            assert.strict.deepStrictEqual(path.dirname(fp), root)
            assert.strict.deepStrictEqual(fs.statSync(fp).size, 0)
            fps.push(fp)
        }
        assert.strict.deepStrictEqual(new Set(fps).size, 20)
        assert.strict.deepStrictEqual(fs.readdirSync(root).length, 20)
        for (let fp of fps) {
            fs.unlinkSync(fp)
        }
    })

    it(`列7: reserve之資料夾不存在 → 拋'operation failed (code ENOENT)', 不帶路徑, 不建資料夾`, function() {
        let fd = path.join(root, 'nope-ws920b')
        assert.strict.throws(() => genTmpFilePath('json', { fd, reserve: true }), (e) => {
            return e instanceof Error && e.message === 'operation failed (code ENOENT)' && e.code === 'ENOENT' && String(e.stack).indexOf('nope-ws920b') < 0 && e.path === undefined
        })
        assert.strict.deepStrictEqual(fs.existsSync(fd), false)
    })

    it(`列7: reserve遇EEXIST換名重試(替身), 第5次成功`, function() {
        let { deps, calls } = fakeDeps(['EEXIST', 'EEXIST', 'EEXIST', 'EEXIST', 'ok'])
        let fp = tmpPathWith('part', { fd: '/up', reserve: true }, deps)
        let opens = calls.filter((c) => c[0] === 'open')
        assert.strict.deepStrictEqual(opens.length, N_RESERVE)
        assert.strict.deepStrictEqual(opens.map((c) => c[2]), ['wx', 'wx', 'wx', 'wx', 'wx'])
        //每次嘗試換名
        assert.strict.deepStrictEqual(new Set(opens.map((c) => c[1])).size, N_RESERVE)
        assert.strict.deepStrictEqual(fp, opens[4][1])
        assert.strict.deepStrictEqual(calls[calls.length - 1], ['close', 77])
    })

    it(`列7: reserve連續5次EEXIST → 拋'operation failed (code EEXIST)', 不再試第6次`, function() {
        let { deps, calls } = fakeDeps(['EEXIST', 'EEXIST', 'EEXIST', 'EEXIST', 'EEXIST', 'ok'])
        assert.strict.throws(() => tmpPathWith('part', { fd: '/up', reserve: true }, deps), (e) => e.message === 'operation failed (code EEXIST)' && e.code === 'EEXIST' && e.path === undefined)
        assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'open').length, 5)
        assert.strict.deepStrictEqual(calls.filter((c) => c[0] === 'close').length, 0)
    })

    it(`列7: reserve遇EEXIST以外之錯誤即拋(不重試), 訊息不帶路徑`, function() {
        for (let code of ['EACCES', 'ENOENT', 'EPERM', 'ENOTDIR', 'EISDIR', 'EMFILE']) {
            let { deps, calls } = fakeDeps([code])
            assert.strict.throws(() => tmpPathWith('part', { fd: '/up', reserve: true }, deps), (e) => e.message === `operation failed (code ${code})` && e.code === code && String(e.stack).indexOf('fake open') < 0)
            assert.strict.deepStrictEqual(calls.length, 1)
        }
        //先EEXIST後EACCES
        let { deps, calls } = fakeDeps(['EEXIST', 'EACCES'])
        assert.strict.throws(() => tmpPathWith('part', { fd: '/up', reserve: true }, deps), { message: 'operation failed (code EACCES)' })
        assert.strict.deepStrictEqual(calls.length, 2)
    })

    it(`列7: reserve之openSync拋無code之值 → 原樣拋出(不重試)`, function() {
        let { deps } = fakeDeps()
        let thrown = new Error('plain')
        deps.fs.openSync = () => {
            throw thrown
        }
        assert.strict.throws(() => tmpPathWith('part', { fd: '/up', reserve: true }, deps), (e) => e === thrown)
        //code讀取拋錯之值
        let weird = {}
        Object.defineProperty(weird, 'code', {
            get() {
                throw new Error('boom')
            }
        })
        deps.fs.openSync = () => {
            throw weird
        }
        let n = 0
        try {
            tmpPathWith('part', { fd: '/up', reserve: true }, deps)
        }
        catch (e) {
            n++
            assert.strict.ok(e === weird || e instanceof Error)
        }
        assert.strict.deepStrictEqual(n, 1)
    })

    it(`列7: 關閉失敗 → 刪除本次建立之檔後拋(去除路徑); 刪除亦失敗仍拋關閉之錯誤`, function() {
        let { deps, calls } = fakeDeps(['ok'], { closeErr: 'EIO' })
        assert.strict.throws(() => tmpPathWith('part', { fd: '/up', reserve: true }, deps), { message: 'operation failed (code EIO)' })
        let fpOpen = calls[0][1]
        assert.strict.deepStrictEqual(calls.map((c) => c[0]), ['open', 'close', 'unlink'])
        assert.strict.deepStrictEqual(calls[2][1], fpOpen)
        let r2 = fakeDeps(['ok'], { closeErr: 'EBADF', unlinkErr: true })
        assert.strict.throws(() => tmpPathWith('part', { fd: '/up', reserve: true }, r2.deps), { message: 'operation failed (code EBADF)' })
    })

    //規格: R-FS-WINNAME-01規則8, 預留即於fd內建立空檔: 孤立之代理碼元各平台皆拒; 控制字元與<>:"|?*只在Windows拒; 只產生路徑(不預留)者不判定
    it(`列7: reserve之fd含孤立之代理碼元或Windows不允許之字元 → 建檔前拋固定訊息之Error; 不預留者不判定`, function() {
        let lone = 'invalid opt.fd: must not contain a lone surrogate'
        let bad = 'invalid opt.fd: must not contain a parent folder name with control characters or <>:"|?*'
        let table = [
            ['/up/x\u{d800}', lone, lone],
            ['/up/\u{dc00}y/z', lone, lone],
            ['/up/a|b', bad, null],
            ['/up/a?b/c', bad, null],
            ['/up/a\u{1}b', bad, null],
            ['/up/a\u{1f600}b', null, null], //成對之代理碼元可用
        ]
        for (let [fd, msgWin32, msgPosix] of table) {
            for (let [p, msg] of [[path.win32, msgWin32], [path.posix, msgPosix]]) {
                let name = `${JSON.stringify(fd)} ${p === path.win32 ? 'win32' : 'posix'}`
                let { deps, calls } = fakeDeps()
                deps = { ...deps, path: p }
                if (msg === null) {
                    assert.strict.strictEqual(p.dirname(tmpPathWith('part', { fd, reserve: true }, deps)), p.resolve(fd), name)
                    assert.strict.deepStrictEqual(calls.map((c) => c[0]), ['open', 'close'], name)
                }
                else {
                    assert.strict.throws(() => tmpPathWith('part', { fd, reserve: true }, deps), (e) => e instanceof Error && e.message === msg, name)
                    assert.strict.deepStrictEqual(calls, [], name)
                }
                calls.length = 0
                assert.strict.strictEqual(p.dirname(tmpPathWith('part', { fd }, deps)), p.resolve(fd), name)
                assert.strict.deepStrictEqual(calls, [], name)
            }
        }
        //未給fd而預留: 資料夾為系統之暫存夾, 不判定
        let { deps, calls } = fakeDeps()
        assert.strict.strictEqual(path.dirname(tmpPathWith('part', { reserve: true }, deps)), path.resolve('/fake-tmp-ws920b'))
        assert.strict.deepStrictEqual(calls.map((c) => c[0]), ['open', 'close'])
    })

    it(`列8: 亂數之拒絕取樣(位元組 >= 248 捨棄)與字元對映`, function() {
        //第一批全為248~255(全捨棄), 第二批為0~61 → '0'~'z'之前8個
        let batches = [Buffer.from(Array(16).fill(0).map((x, i) => 248 + (i % 8))), Buffer.from(Array(16).fill(0).map((x, i) => i))]
        let n = 0
        let { deps } = fakeDeps([], {
            randomBytes: (k) => {
                assert.strict.deepStrictEqual(k, N_RAND * 2)
                return batches[Math.min(n++, 1)]
            }
        })
        let name = path.basename(tmpPathWith('', {}, deps))
        assert.strict.deepStrictEqual(name, '4321.01234567')
        assert.strict.deepStrictEqual(n, 2)
        //61 → 'z', 62 → '0'(62 % 62), 247 → 247 % 62 = 61 → 'z'
        let n2 = 0
        let r2 = fakeDeps([], {
            randomBytes: () => {
                n2++
                return Buffer.from([61, 62, 247, 248, 255, 10, 36, 35, 0, 0, 0, 0, 0, 0, 0, 0])
            }
        })
        assert.strict.deepStrictEqual(path.basename(tmpPathWith('', {}, r2.deps)), '4321.z0zAaZ00')
        assert.strict.deepStrictEqual(n2, 1)
    })

    it(`列8: 連續2000次不重複, 且62種字元皆出現`, function() {
        let names = new Set()
        let chars = new Set()
        for (let i = 0; i < 2000; i++) {
            let name = path.basename(genTmpFilePath('png'))
            names.add(name)
            for (let c of name.split('.')[1]) {
                chars.add(c)
            }
        }
        assert.strict.deepStrictEqual(names.size, 2000)
        assert.strict.deepStrictEqual(chars.size, 62)
    })

    it(`其他: reserve、prefix非布林或非預期時debug警告為固定詞彙(不含輸入值)`, function() {
        getOptReader.resetWarned() //同一tag、key每行程只警告一次, 先重設
        let logs = []
        let { deps } = fakeDeps()
        tmpPathWith('png', { prefix: 'a/secret-ws920b', posix: 'secret-ws920b', reserve: 'secret-ws920b', debug: true, funLog: (m) => logs.push(String(m)) }, deps)
        assert.strict.deepStrictEqual(logs.length, 3, JSON.stringify(logs))
        for (let m of logs) {
            assert.strict.ok(m.indexOf('secret-ws920b') < 0, m)
        }
        //逐字: 函數名、鍵、應為之種類與所用之預設
        assert.strict.deepStrictEqual(logs, [
            '[wsemi genTmpFilePath] invalid opt.prefix: must be a string without path separators, characters <>:"|?* or control characters, that makes a valid file name on every platform, using default \'\'',
            '[wsemi genTmpFilePath] invalid opt.posix: must be a boolean, using default false',
            '[wsemi genTmpFilePath] invalid opt.reserve: must be a boolean, using default false',
        ])
    })

    it(`其他: prefix、fd、posix、reserve於入口快照(getOptReader之keys預讀): 其後讀取opt.debug時改寫不影響本次結果`, function() {
        let { deps, calls } = fakeDeps()
        let opt = {
            prefix: 'a-',
            fd: '/up',
            posix: true,
            get debug() {
                this.prefix = 'zz-'
                this.fd = 123
                this.posix = false
                this.reserve = true
                return false
            },
        }
        let fp = tmpPathWith('txt', opt, deps)
        assert.strict.match(fp, new RegExp(`^/up/a-4321\\.${reRand}\\.txt$`))
        assert.strict.deepStrictEqual(calls, [])
    })

    it(`其他: 本機路徑在Windows與POSIX皆為該平台之絕對路徑`, function() {
        let fp = genTmpFilePath('png', { fd: root })
        assert.strict.ok(path.isAbsolute(fp))
        if (win) {
            assert.strict.match(fp, /^[A-Za-z]:\\/)
        }
        else {
            assert.strict.match(fp, /^\//)
        }
    })

})


describe(`genTmpFilePath opt.prefix依檔名規則檢查`, function() {

    let deps = (pid) => ({ fs, path, os, randomBytes: crypto.randomBytes, pid })
    let base = (prefix, pid = 77, opt = {}) => path.posix.basename(tmpPathWith('txt', { prefix, fd: '/u', posix: true, ...opt }, deps(pid)))

    //規格: 前綴與其後之pid等組成之檔名須於各平台皆可用(isFileName之Windows嚴格規則); 不合者同其他非預期之輸入, 整個前綴視為未給
    for (let [prefix, pid] of [['con.', 77], ['NUL.x.', 77], ['com', 1], ['LPT', 9], ['x\u{d800}', 77], ['\u{dc00}x', 77], ['x\u{7f}', 77], ['a:b', 77], ['a/b', 77]]) {
        it(`should leave out the prefix ${JSON.stringify(prefix)} with pid ${pid}, with a warning only when debug is true`, function() {
            assert.strict.match(base(prefix, pid), new RegExp(`^${pid}\\.[A-Za-z0-9]{8}\\.txt$`))
            let calls = []
            getOptReader.resetWarned() //同一tag、key每行程只警告一次, 先重設
            base(prefix, pid, { debug: true, funLog: (...a) => calls.push(a[0]) })
            assert.strict.equal(calls.length, 1)
            assert.strict.equal(calls[0].includes('prefix') && !calls[0].includes(prefix), true)
        })
    }

    it(`should keep every prefix that makes a valid name`, function() {
        for (let prefix of ['', 'a-', 'con', 'com', 'aux-', 'report.xlsx.', ' lead', '.', '..', '.hidden.', '\u{e9}\u{6f22}-', '\u{1f600}']) {
            assert.strict.equal(base(prefix).startsWith(`${prefix}77.`), true, JSON.stringify(prefix))
        }
        //規格: 過長者先截短才判定
        assert.strict.equal(base('x'.repeat(400)).startsWith(`${'x'.repeat(PREFIX_MAX)}77.`), true)
        assert.strict.equal(base(`${'x'.repeat(PREFIX_MAX)}\u{d800}`).startsWith(`${'x'.repeat(PREFIX_MAX)}77.`), true) //孤立之代理碼元在截去之部分, 不進檔名
    })

})
