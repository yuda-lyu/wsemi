import assert from 'assert'
import path from 'path'
import fs from 'fs'
import { spawnSync } from 'child_process'
import fsIsSameFile from '../src/fsIsSameFile.mjs'
import fsIsSameFileCore from '../src/fsIsSameFileCore.mjs'
import { sameOfStats, sameFileOf, chkCopyTree } from '../src/_fsLink.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'


//規格: 排程第917項 fsIsSameFile 之行為表(R-FS-SAMEFILE-01, sgud/rule/rulebook_fssync.md); 每案標明對應之列(列1~列11)
//  列1 兩者皆存在且dev、ino(bigint)相同 → true(大小寫不同、相對或絕對、8.3短名、UNC管理分享、經junction之資料夾、硬連結; 另含\\?\前綴)
//  列2 兩者皆存在, dev:ino不同 → false
//  列3 兩路徑經path.resolve後字串相同 → true(不論是否存在)
//  列4 任一不存在(ENOENT、ENOTDIR) → false
//  列5 最末段為連結, followLink為true(預設) → 比對連結所指之檔
//  列6 最末段為連結, followLink為false → 比對連結本身
//  列7 無法判定(ino為0或缺、權限等其他錯誤) → opt.whenUnknown(預設false); 不拋錯、不回顯路徑
//  列8 Windows具名管道(\\.\pipe\…) → false, 不取狀態
//  列9 fpA/fpB非字串或空字串 → false
//  列10 opt非一般物件, 或followLink、whenUnknown非布林 → 視為未給, 取預設
//  列11 瀏覽器端不提供(僅Node; 本檔不適用)
let win = process.platform === 'win32'


describe(`fsIsSameFile: 實體檔案系統(行為表列1~列6、列8)`, function() {

    let root = path.resolve('./test/_tmp/fsIsSameFile')
    let R = (...a) => path.join(root, ...a)
    let fa = R('longfoldername_abcdef', 'sub', 'a.txt')

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(R('longfoldername_abcdef', 'sub'), { recursive: true })
        fs.writeFileSync(fa, 'SAME')
        fs.writeFileSync(R('b.txt'), 'SAME') //內容相同之不同檔
        fs.linkSync(fa, R('h.txt')) //硬連結
        makeLink(R('longfoldername_abcdef'), R('j')) //Windows為junction, 其他平台為目錄符號連結
    })

    after(function() {
        removeSandbox(root)
    })

    it(`列1: 同一檔之各種寫法皆true(同字串、大小寫不同、相對與絕對、硬連結、經連結之資料夾)`, function() {
        assert.strict.strictEqual(fsIsSameFile(fa, fa), true)
        assert.strict.strictEqual(fsIsSameFile(fa, path.relative(process.cwd(), fa)), true)
        assert.strict.strictEqual(fsIsSameFile(R('h.txt'), fa), true)
        assert.strict.strictEqual(fsIsSameFile(R('j', 'sub', 'a.txt'), fa), true)
        if (win) {
            assert.strict.strictEqual(fsIsSameFile(fa.toUpperCase(), fa), true)
        }
    })

    //Windows之寫法各為一案(各自之略過條件只影響該案, 排程第917項外審: 原合為一案時前段已驗之項目隨後段之略過而被標為pending)
    it(`列1: Windows之\\\\?\\前綴為true(非Windows略過)`, function() {
        if (!win) {
            this.skip()
        }
        assert.strict.strictEqual(fsIsSameFile('\\\\?\\' + fa, fa), true)
        assert.strict.strictEqual(fsIsSameFile(fa, '\\\\?\\' + fa.toLowerCase()), true)
    })

    it(`列1: Windows之UNC管理分享(\\\\localhost\\C$\\…、\\\\?\\UNC\\…)為true(非Windows、管理分享不可用者略過)`, function() {
        if (!win) {
            this.skip()
        }
        let unc = `\\\\localhost\\${fa[0]}$` + fa.slice(2)
        if (!fs.existsSync(unc)) {
            this.skip() //管理分享不可用(未啟用或無權限)
        }
        assert.strict.strictEqual(fsIsSameFile(unc, fa), true)
        assert.strict.strictEqual(fsIsSameFile(fa, '\\\\?\\UNC\\localhost\\' + fa[0] + '$' + fa.slice(2)), true)
    })

    it(`列1: Windows之8.3短名為true(非Windows、此磁碟區停用8.3者略過)`, function() {
        if (!win) {
            this.skip()
        }
        //8.3短名: 以cmd之%~snxI取得(此磁碟區停用8.3時與原名相同, 略過)
        let r = spawnSync('cmd.exe', ['/d', '/s', '/c', 'for %I in (longfoldername_abcdef) do @echo %~snxI'], { cwd: root, windowsHide: true, encoding: 'utf8', windowsVerbatimArguments: true })
        let short = String(r.stdout || '').trim()
        if (short === '' || short.toLowerCase() === 'longfoldername_abcdef') {
            this.skip()
        }
        assert.strict.strictEqual(fsIsSameFile(R(short, 'sub', 'a.txt'), fa), true)
    })

    it(`列2: 內容相同之不同檔、檔與資料夾為false`, function() {
        assert.strict.strictEqual(fsIsSameFile(R('b.txt'), fa), false)
        assert.strict.strictEqual(fsIsSameFile(R('longfoldername_abcdef'), fa), false)
    })

    it(`列3: 經path.resolve後字串相同者true, 不論是否存在`, function() {
        assert.strict.strictEqual(fsIsSameFile(R('nope.txt'), R('x', '..', 'nope.txt')), true)
        assert.strict.strictEqual(fsIsSameFile(R('nope.txt'), path.relative(process.cwd(), R('nope.txt'))), true)
    })

    it(`列4: 任一不存在(ENOENT)或上層不是資料夾(ENOTDIR)為false, 兩側對稱`, function() {
        assert.strict.strictEqual(fsIsSameFile(fa, R('nope.txt')), false)
        assert.strict.strictEqual(fsIsSameFile(R('nope.txt'), fa), false)
        assert.strict.strictEqual(fsIsSameFile(fa, R('b.txt', 'x')), false)
        assert.strict.strictEqual(fsIsSameFile(R('b.txt', 'x'), fa), false)
        assert.strict.strictEqual(fsIsSameFile(R('nope1.txt'), R('nope2.txt')), false)
    })

    it(`列5、列6: 最末段為連結者, 預設(followLink: true)比對所指之資料夾而為true, followLink: false比對連結本身而為false`, function() {
        assert.strict.strictEqual(fsIsSameFile(R('j'), R('longfoldername_abcdef')), true)
        assert.strict.strictEqual(fsIsSameFile(R('j'), R('longfoldername_abcdef'), { followLink: true }), true)
        assert.strict.strictEqual(fsIsSameFile(R('j'), R('longfoldername_abcdef'), { followLink: false }), false)
        //連結本身與經另一寫法到達之同一連結: followLink為false亦true
        assert.strict.strictEqual(fsIsSameFile(R('j'), R('x', '..', 'j'), { followLink: false }), true)
        //硬連結不是連結, followLink為false仍為同一檔
        assert.strict.strictEqual(fsIsSameFile(R('h.txt'), fa, { followLink: false }), true)
    })

    it(`列5、列6: 指向檔案之符號連結(建立需權限, 無權限者略過)`, function() {
        try {
            fs.symlinkSync(fa, R('s.txt'), 'file')
        }
        catch (err) {
            this.skip() //EPERM: 未啟用開發人員模式且非系統管理員, 無法建立檔案符號連結(未測)
        }
        assert.strict.strictEqual(fsIsSameFile(R('s.txt'), fa), true)
        assert.strict.strictEqual(fsIsSameFile(R('s.txt'), fa, { followLink: false }), false)
    })

    it(`列8: Windows具名管道為false且不阻塞(不連上管道); whenUnknown: true亦false`, function() {
        for (let p of ['\\\\.\\pipe\\wsemi-ws917a-none', '//./pipe/wsemi-ws917a-none', '\\\\?\\pipe\\wsemi-ws917a-none']) {
            assert.strict.strictEqual(fsIsSameFile(p, fa), false, p)
            assert.strict.strictEqual(fsIsSameFile(fa, p, { whenUnknown: true }), false, p)
        }
    })

    it(`對外函數不讀opt.fs、opt.path(固定使用內建fs、path)`, function() {
        assert.strict.strictEqual(fsIsSameFile(R('h.txt'), fa, { fs: {}, path: {} }), true)
    })

})


describe(`fsIsSameFileCore: 注入之fs(行為表列3、列4、列7~列10)`, function() {

    let st = (dev, ino) => ({ dev, ino })
    //mk, 依路徑回傳狀態或拋錯之fs替身, 並記錄呼叫
    let mk = (map) => {
        let calls = []
        let f = (kind) => (fp, o) => {
            calls.push(`${kind} ${fp} ${o && o.bigint === true ? 'bigint' : ''}`.trim())
            let v = map[fp]
            if (v instanceof Error) {
                throw v
            }
            if (v === undefined) {
                throw Object.assign(new Error(`ENOENT: no such file, ${kind} '${fp}'`), { code: 'ENOENT' })
            }
            return v
        }
        return { fs: { statSync: f('stat'), lstatSync: f('lstat') }, calls }
    }
    let errOf = (code) => Object.assign(new Error(`${code}: operation failed, stat 'C:\\secret\\a.txt'`), { code })

    it(`列1、列2: 以{ bigint: true }取狀態, dev、ino皆同為true, 其一不同為false; 預設以statSync(跟進連結)`, function() {
        let m = mk({ '/a': st(1n, 9007199254740993n), '/b': st(1n, 9007199254740993n), '/c': st(1n, 9007199254740992n), '/d': st(2n, 9007199254740993n) })
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m.fs, path: path.posix }), true)
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/c', { fs: m.fs, path: path.posix }), false) //超過2^53之ino亦能分辨(bigint)
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/d', { fs: m.fs, path: path.posix }), false)
        assert.strict.deepStrictEqual(m.calls.slice(0, 2), ['stat /a bigint', 'stat /b bigint'])
    })

    it(`列6: followLink: false以lstatSync({ bigint: true })取狀態`, function() {
        let m = mk({ '/a': st(1n, 5n), '/b': st(1n, 5n) })
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m.fs, path: path.posix, followLink: false }), true)
        assert.strict.deepStrictEqual(m.calls, ['lstat /a bigint', 'lstat /b bigint'])
    })

    it(`列3: 經path.resolve後字串相同者true, 不取狀態`, function() {
        let m = mk({})
        assert.strict.strictEqual(fsIsSameFileCore('/x/../a', '/a', { fs: m.fs, path: path.posix }), true)
        assert.strict.strictEqual(fsIsSameFileCore('C:\\A\\b', 'C:/A/b', { fs: m.fs, path: path.win32 }), true)
        assert.strict.deepStrictEqual(m.calls, [])
    })

    it(`列7: ino為0或缺者無法判定, 回opt.whenUnknown(預設false)`, function() {
        for (let [a, b] of [[st(1n, 0n), st(1n, 0n)], [st(1n, 5n), st(1n, 0n)], [st(1n, 0n), st(1n, 5n)], [{ dev: 1n }, { dev: 1n }], [st(1n, 5n), { dev: 1n }]]) {
            let m = mk({ '/a': a, '/b': b })
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m.fs, path: path.posix }), false)
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m.fs, path: path.posix, whenUnknown: true }), true)
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m.fs, path: path.posix, whenUnknown: false }), false)
        }
    })

    it(`列7: 取狀態拋出ENOENT、ENOTDIR以外之錯誤(含無code、非Error之拋出值、已撤銷之Proxy)者無法判定, 不拋錯; 兩側對稱`, function() {
        let revoked = (() => {
            let p = Proxy.revocable({}, {})
            p.revoke()
            return p.proxy
        })()
        for (let bad of [errOf('EPERM'), errOf('EACCES'), errOf('EBUSY'), new Error('no code')]) {
            for (let [ka, kb] of [['bad', 'ok'], ['ok', 'bad'], ['bad', 'bad']]) {
                let map = { '/ok': st(1n, 5n), '/bad': bad, '/bad2': bad }
                let pa = ka === 'bad' ? '/bad' : '/ok'
                let pb = kb === 'bad' ? '/bad2' : '/ok'
                if (pa === pb) {
                    continue
                }
                let m = mk(map)
                assert.strict.strictEqual(fsIsSameFileCore(pa, pb, { fs: m.fs, path: path.posix }), false)
                assert.strict.strictEqual(fsIsSameFileCore(pa, pb, { fs: m.fs, path: path.posix, whenUnknown: true }), true)
            }
        }
        //非Error之拋出值、已撤銷之Proxy(讀code即拋錯)
        for (let thrown of ['str', null, revoked]) {
            let f = {
                statSync: () => {
                    throw thrown
                },
                lstatSync: () => {
                    throw thrown
                }
            }
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: f, path: path.posix }), false)
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: f, path: path.posix, whenUnknown: true }), true)
        }
    })

    it(`列4優先於列7: 一側無法判定而另一側不存在(ENOENT、ENOTDIR)者為false(不存在者不可能被覆寫), whenUnknown: true亦同`, function() {
        for (let code of ['ENOENT', 'ENOTDIR']) {
            for (let [pa, pb] of [['/bad', '/gone'], ['/gone', '/bad']]) {
                let m = mk({ '/bad': errOf('EPERM'), '/gone': errOf(code) })
                assert.strict.strictEqual(fsIsSameFileCore(pa, pb, { fs: m.fs, path: path.posix, whenUnknown: true }), false)
            }
        }
        //ino為0者與不存在者: false
        let m = mk({ '/z': st(1n, 0n) })
        assert.strict.strictEqual(fsIsSameFileCore('/z', '/gone', { fs: m.fs, path: path.posix, whenUnknown: true }), false)
    })

    it(`列7: statSync回傳非物件(undefined、null)、opt.path.resolve拋錯或回非字串者無法判定, 不拋錯`, function() {
        for (let ret of [undefined, null]) {
            let f = { statSync: () => ret, lstatSync: () => ret }
            //statSync回傳undefined、null視為不存在(同內部statFollowOrNull)
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: f, path: path.posix, whenUnknown: true }), false)
        }
        let m = mk({ '/a': st(1n, 5n), '/b': st(1n, 5n) })
        let pBad = {
            resolve: () => {
                throw new Error('resolve boom')
            }
        }
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m.fs, path: pBad }), false)
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m.fs, path: pBad, whenUnknown: true }), true)
        //opt.path.resolve回非字串(undefined、數字、物件; 兩側同值亦然)者無法判定, 不以「兩側相同」判為同一檔、不取狀態(排程第917項外審)
        for (let ret of [undefined, 1, null]) {
            let m2 = mk({ '/a': st(1n, 5n), '/b': st(1n, 6n) })
            let pN = { resolve: () => ret }
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m2.fs, path: pN }), false, String(ret))
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m2.fs, path: pN, whenUnknown: true }), true, String(ret))
            assert.strict.deepStrictEqual(m2.calls, [], String(ret))
        }
        //只有一側回非字串者亦無法判定(不以另一側之字串續取狀態)
        let m4 = mk({ '/a': st(1n, 5n), '/b': st(1n, 6n) })
        let pOne = { resolve: (x) => (x === '/a' ? undefined : x) }
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m4.fs, path: pOne, whenUnknown: true }), true)
        assert.strict.strictEqual(fsIsSameFileCore('/b', '/a', { fs: m4.fs, path: pOne, whenUnknown: true }), true)
        assert.strict.deepStrictEqual(m4.calls, [])
        let pObj = { resolve: (x) => ({ x }) }
        let m3 = mk({ '/a': st(1n, 5n), '/b': st(1n, 6n) })
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m3.fs, path: pObj }), false)
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/a', { fs: m3.fs, path: pObj, whenUnknown: true }), true)
        assert.strict.deepStrictEqual(m3.calls, [])
        //lstat回傳之狀態缺ino屬性讀取即拋錯者(getter)
        let f2 = {
            statSync: () => ({
                dev: 1n,
                get ino() {
                    throw new Error('ino boom')
                }
            }),
            lstatSync: () => ({})
        }
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: f2, path: path.posix, whenUnknown: true }), true)
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: f2, path: path.posix }), false)
    })

    it(`列7: 無法判定時不拋錯亦不回顯路徑(回傳值恰為布林)`, function() {
        let m = mk({ '/a': errOf('EPERM'), '/b': errOf('EPERM') })
        let r = fsIsSameFileCore('/a', '/b', { fs: m.fs, path: path.posix })
        assert.strict.strictEqual(typeof r, 'boolean')
    })

    it(`列8: Windows具名管道(\\\\.\\pipe\\、\\\\?\\pipe\\、'/'寫法、大小寫不分)為false, 不呼叫注入之fs, whenUnknown: true亦false`, function() {
        let m = mk({ '/a': st(1n, 5n) })
        for (let p of ['\\\\.\\pipe\\x', '\\\\?\\pipe\\x', '//./pipe/x', '\\\\.\\PIPE\\x']) {
            assert.strict.strictEqual(fsIsSameFileCore(p, '/a', { fs: m.fs, path: path.win32, whenUnknown: true }), false, p)
            assert.strict.strictEqual(fsIsSameFileCore('/a', p, { fs: m.fs, path: path.win32, whenUnknown: true }), false, p)
        }
        assert.strict.deepStrictEqual(m.calls, [])
    })

    it(`列9: fpA、fpB非字串、空字串或含NUL者為false, 先於相依檢查(未給fs亦不拋錯)、不呼叫fs`, function() {
        let m = mk({ '/a': st(1n, 5n) })
        for (let v of [undefined, null, 1, true, {}, [], '', 'a\0b', new String('/a')]) { // eslint-disable-line no-new-wrappers
            assert.strict.strictEqual(fsIsSameFileCore(v, '/a', { fs: m.fs, path: path.posix, whenUnknown: true }), false)
            assert.strict.strictEqual(fsIsSameFileCore('/a', v, { fs: m.fs, path: path.posix, whenUnknown: true }), false)
            assert.strict.strictEqual(fsIsSameFileCore(v, '/a'), false)
            assert.strict.strictEqual(fsIsSameFile(v, '/a'), false)
            assert.strict.strictEqual(fsIsSameFile('/a', v), false)
        }
        assert.strict.deepStrictEqual(m.calls, [])
    })

    it(`列10: opt非一般物件者followLink、whenUnknown取預設(Core此時缺fs而拋相依無效; 對外函數照常判定)`, function() {
        for (let opt of [null, 'x', 1, [], new Map()]) {
            assert.throws(() => fsIsSameFileCore('/a', '/b', opt), /^Error: invalid opt\.fs: must be an object providing statSync, lstatSync$/)
            assert.strict.strictEqual(fsIsSameFile('./test/_tmp/fsIsSameFile-none-a', './test/_tmp/fsIsSameFile-none-b', opt), false)
        }
    })

    it(`列10: followLink、whenUnknown非原始布林('false'、0、1、包裝物件、null)視為未給: followLink取true(statSync)、whenUnknown取false; debug: true時以固定詞彙警告且不含輸入值`, function() {
        for (let v of ['false', 0, 1, new Boolean(false), null, 'true']) { // eslint-disable-line no-new-wrappers
            let m = mk({ '/a': st(1n, 5n), '/b': st(1n, 5n) })
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m.fs, path: path.posix, followLink: v }), true)
            assert.strict.deepStrictEqual(m.calls, ['stat /a bigint', 'stat /b bigint'])
            let m2 = mk({ '/a': st(1n, 0n), '/b': st(1n, 0n) })
            assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', { fs: m2.fs, path: path.posix, whenUnknown: v }), false)
        }
        let logs = []
        let m = mk({ '/a': st(1n, 0n), '/b': st(1n, 0n) })
        let r = fsIsSameFileCore('/a', '/b', { fs: m.fs, path: path.posix, whenUnknown: 'SECRET-VALUE', followLink: 'SECRET-VALUE', debug: true, funLog: (msg, info) => logs.push([msg, info]) })
        assert.strict.strictEqual(r, false)
        assert.strict.deepStrictEqual(logs.map((x) => x[1].key).sort(), ['followLink', 'whenUnknown'])
        assert.ok(logs.every((x) => !String(x[0]).includes('SECRET-VALUE') && x[1].fn === 'wsemi fsIsSameFile'), JSON.stringify(logs))
        //警告全文(getOptReader規則7之格式'[tag] invalid opt.key: must be desc, using default defDesc'; 預設值描述為true、false)
        assert.strict.deepStrictEqual(logs.map((x) => x[0]).sort(), [
            '[wsemi fsIsSameFile] invalid opt.followLink: must be a boolean, using default true',
            '[wsemi fsIsSameFile] invalid opt.whenUnknown: must be a boolean, using default false',
        ])
    })

    it(`列10: followLink、whenUnknown於入口快照(getOptReader之keys預讀, 每鍵只讀一次): 其後讀取opt.debug時改寫此二鍵不影響本次判定`, function() {
        let m = mk({ '/a': st(1n, 0n), '/b': st(1n, 0n) })
        let opt = {
            fs: m.fs,
            path: path.posix,
            followLink: true,
            whenUnknown: false,
            get debug() {
                this.followLink = false
                this.whenUnknown = true
                return false
            },
        }
        assert.strict.strictEqual(fsIsSameFileCore('/a', '/b', opt), false) //whenUnknown仍為入口之false
        assert.strict.deepStrictEqual(m.calls, ['stat /a bigint', 'stat /b bigint']) //followLink仍為入口之true(statSync)
    })

    it(`相依: 注入之fs缺statSync或lstatSync、path缺resolve為相依無效, 同步拋出固定訊息(不帶輸入值)`, function() {
        let okFs = { statSync: () => st(1n, 5n), lstatSync: () => st(1n, 5n) }
        for (let bad of [undefined, null, 1, {}, { statSync: okFs.statSync }, { lstatSync: okFs.lstatSync }]) {
            assert.throws(() => fsIsSameFileCore('/a', '/b', { fs: bad, path: path.posix }), /^Error: invalid opt\.fs: must be an object providing statSync, lstatSync$/)
        }
        for (let bad of [undefined, null, {}, { relative: path.posix.relative }]) {
            assert.throws(() => fsIsSameFileCore('/a', '/b', { fs: okFs, path: bad }), /^Error: invalid opt\.path: must be an object providing resolve$/)
        }
    })

})


describe(`內部單一實作(R-FS-SAMEFILE-01): sameOfStats、sameFileOf與chkCopyTree之硬連結判定之契約`, function() {

    //規格: src/_fsLink.mjs 之 sameOfStats、sameFileOf 註解(R-FS-SAMEFILE-01規則1): 任一無狀態為'diff', 任一取不到ino為'unknown', dev與ino皆同為'same';
    //  sameFileOf之strict為false者, 取狀態拋出不存在以外之錯誤記為無法判定而續取另一者(另一者不存在為'diff', 否則'unknown'), 不拋錯; strict為true者照拋
    let st = (dev, ino) => ({ dev, ino })
    let eperm = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })
    let mkFs = (map) => {
        let f = (fp) => {
            let v = map[fp]
            if (v instanceof Error) {
                throw v
            }
            if (v === undefined) {
                throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' })
            }
            return v
        }
        return { statSync: f, lstatSync: f }
    }

    it(`sameOfStats: 任一為null為'diff'; 任一取不到ino(0或缺)為'unknown'; dev、ino皆同為'same', 否則'diff'`, function() {
        assert.strict.strictEqual(sameOfStats(null, st(1n, 5n)), 'diff')
        assert.strict.strictEqual(sameOfStats(st(1n, 5n), null), 'diff')
        assert.strict.strictEqual(sameOfStats(null, null), 'diff')
        assert.strict.strictEqual(sameOfStats(st(1n, 0n), st(1n, 0n)), 'unknown')
        assert.strict.strictEqual(sameOfStats(st(1n, 0n), st(1n, 5n)), 'unknown')
        assert.strict.strictEqual(sameOfStats(st(1n, 5n), { dev: 1n }), 'unknown')
        assert.strict.strictEqual(sameOfStats({ dev: 1n }, st(1n, 5n)), 'unknown')
        assert.strict.strictEqual(sameOfStats(st(1n, 5n), st(1n, 5n)), 'same')
        assert.strict.strictEqual(sameOfStats(st(1n, 5n), st(2n, 5n)), 'diff')
        assert.strict.strictEqual(sameOfStats(st(1n, 5n), st(1n, 6n)), 'diff')
    })

    it(`sameFileOf: strict為false者其他錯誤記為無法判定而續取另一者(另一者不存在為'diff', 否則'unknown'), 不拋錯; strict為true者照拋`, function() {
        let f = mkFs({ '/a': eperm, '/a2': eperm, '/b': st(1n, 5n) })
        for (let follow of [false, true]) {
            let o = { fs: f, follow, strict: false }
            assert.strict.strictEqual(sameFileOf('/a', '/b', o), 'unknown')
            assert.strict.strictEqual(sameFileOf('/b', '/a', o), 'unknown')
            assert.strict.strictEqual(sameFileOf('/a', '/a2', o), 'unknown')
            assert.strict.strictEqual(sameFileOf('/a', '/none', o), 'diff')
            assert.strict.strictEqual(sameFileOf('/none', '/a', o), 'diff')
            assert.throws(() => sameFileOf('/a', '/b', { fs: f, follow, strict: true }), (e) => e === eperm)
            assert.throws(() => sameFileOf('/b', '/a', { fs: f, follow, strict: true }), (e) => e === eperm)
        }
    })

    it(`chkCopyTree: 將覆寫之目標檔連結數大於1時以不跟進連結之同一檔判定(strict), 取來源狀態拋出不存在以外之錯誤者照拋(不當成非同一檔)`, function() {
        let fst = { isDirectory: () => false, isSymbolicLink: () => false, nlink: 2, dev: 1n, ino: 5n }
        let f = {
            readdirSync: (fd) => (fd === '/s' ? ['f'] : []),
            lstatSync: (fp, o) => {
                if (fp === '/s/f' && o && o.bigint === true) {
                    throw eperm
                }
                return fst
            },
        }
        assert.throws(() => chkCopyTree('/s', '/t', { fs: f, join: path.posix.join }), (e) => e === eperm)
        //對照: 可取得狀態者依同一檔判定(同一檔不計, 非同一檔計為hardLink)
        let g = (inoTar) => ({ readdirSync: f.readdirSync, lstatSync: (fp) => (fp === '/t/f' ? { ...fst, ino: inoTar } : fst) })
        assert.strict.deepStrictEqual(chkCopyTree('/s', '/t', { fs: g(5n), join: path.posix.join }), { link: '', hardLink: false })
        assert.strict.deepStrictEqual(chkCopyTree('/s', '/t', { fs: g(6n), join: path.posix.join }), { link: '', hardLink: true })
    })

})
