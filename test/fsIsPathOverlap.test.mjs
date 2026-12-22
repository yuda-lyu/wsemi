/* eslint-disable no-new-wrappers */ //本檔刻意以包裝物件(new String)作為無效輸入
import assert from 'assert'
import path from 'path'
import fs from 'fs'
import { spawnSync } from 'child_process'
import fsIsPathOverlap from '../src/fsIsPathOverlap.mjs'
import fsIsPathOverlapCore from '../src/fsIsPathOverlapCore.mjs'
import isPathInside from '../src/isPathInside.mjs'
import { makeLink, makeMountLink, removeSandbox } from './tools/linkSandbox.mjs'


//規格: 排程第1461項 fsIsPathOverlap 之行為表(R-FS-PATHOVERLAP-01, sgud/rule/rulebook_fsentry.md); 每案標明對應之列(列1~列13)
//  列1 ['./a','./b'] → false
//  列2 ['./a','./a']、['./a','./a/']、['./a',<a之絕對路徑>] → true
//  列3 ['./a','./a/b']與其對調 → true
//  列4 ['./a','./ab']、['./a','./a/../b'] → false
//  列5 ['./A','./a'] → 依平台(Windows為true)
//  列6 ./c為連到./a/x之junction: ['./a','./c']與其對調 → true
//  列7 ./c為連到./a之junction: ['./a','./c']、['./a','./c/x'] → true
//  列8 兩個不同之junction指向同一資料夾 → true
//  列9 路徑尚不存在(任一或全部) → 以最長之既存上層之實際位置接上其餘各段判定, 不拋錯
//  列10 三個以上, 只有第一與最後重疊 → true
//  列11 []、只有一個有效路徑 → false
//  列12 給了而非陣列或任一元素非字串、空字串、含NUL → 拋 'invalid ps: must be an array of non-empty strings without NUL characters'
//  列13 任一路徑之實際位置無從判定(無權限、某段為懸空連結) → 拋 'invalid ps: must be paths whose real location can be read'
//  口徑 判定口徑與isPathInside(a, b, { includeSelf: true, real: true })逐案相同(\\?\前綴、8.3短名、UNC管理分享、具名管道、身分比對)
let win = process.platform === 'win32'

let MSG_PS = 'invalid ps: must be an array of non-empty strings without NUL characters'
let MSG_REAL = 'invalid ps: must be paths whose real location can be read'
let MSG_PATH = 'invalid opt.path: must be an object whose methods do not throw'
let MSG_FS = 'invalid opt.fs: must be an object providing statSync, realpathSync, lstatSync'
let MSG_PATHDEP = 'invalid opt.path: must be an object providing relative, isAbsolute, resolve, dirname, basename, sep'

let enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
let eperm = () => Object.assign(new Error(`EPERM: operation not permitted '/secret'`), { code: 'EPERM' })


describe(`fsIsPathOverlap: 行為表(實體檔案系統)`, function() {

    let root = path.resolve('./test/_tmp/fsIsPathOverlap')
    let R = (...a) => path.join(root, ...a)
    //rel, 沙盒內路徑之'./…'相對寫法(同行為表之書寫形式)
    let rel = (p) => './' + path.relative(process.cwd(), R(p)).split(path.sep).join('/')
    let mount = false

    before(function() {
        removeSandbox(root)
        for (let p of ['a/x', 'a/b', 'ab', 'b', 'd', 't', 'longfoldername_abcdef/sub']) {
            fs.mkdirSync(R(...p.split('/')), { recursive: true })
        }
        fs.writeFileSync(R('a', 'f.txt'), 'A')
        fs.linkSync(R('a', 'f.txt'), R('d', 'h.txt')) //硬連結
        makeLink(R('a', 'x'), R('cx')) //列6之./c
        makeLink(R('a'), R('ca')) //列7之./c
        makeLink(R('t'), R('j1'))
        makeLink(R('t'), R('j2'))
        mount = makeMountLink(R('longfoldername_abcdef'), R('m'))
        fs.mkdirSync(R('gone'))
        makeLink(R('gone'), R('dl')) //懸空連結
        fs.rmdirSync(R('gone'))
    })

    after(function() {
        removeSandbox(root)
    })

    it(`列1: 兩個互不包含之資料夾為false`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('b')]), false)
    })

    it(`列2: 同一路徑、尾端分隔字元、絕對與相對寫法為true`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('a')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('a') + '/']), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), R('a')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([R('a'), rel('a')]), true)
    })

    it(`列3: 父子資料夾兩個方向皆true(子存在或不存在)`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('a/b')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a/b'), rel('a')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('a/new')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a/new'), rel('a')]), true)
    })

    it(`列4: 名稱為前綴之兄弟與經'..'離開者為false`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('ab')]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('ab'), rel('a')]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('a') + '/../b']), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a') + '/../b', rel('a')]), false)
    })

    it(`列5: 只大小寫不同依平台(Windows為true, Linux為false; macOS依檔案系統不斷言)`, function() {
        if (process.platform === 'darwin') {
            this.skip()
        }
        assert.strict.strictEqual(fsIsPathOverlap([rel('A'), rel('a')]), win)
        assert.strict.strictEqual(fsIsPathOverlap([rel('NEW'), rel('new')]), win) //兩者皆不存在
    })

    it(`列6: junction指向a之子資料夾: 與a兩個方向皆true, 與b為false`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('cx')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('cx'), rel('a')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('b'), rel('cx')]), false)
    })

    it(`列7: junction指向a: 與a為true(含經連結之子路徑), 與b為false`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('ca')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('ca/x')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('ca/x'), rel('a')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('b'), rel('ca')]), false)
    })

    it(`列8: 兩個不同之junction指向同一資料夾為true`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('j1'), rel('j2')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('j2'), rel('j1')]), true)
    })

    it(`列9: 不存在之路徑以最長之既存上層之實際位置接上其餘各段判定, 不拋錯`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('n1'), rel('n2')]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('n1/x'), rel('n2/x')]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('n1'), rel('n1/x/y')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('n1/x/y'), rel('n1')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('ca/new/deep'), rel('a/new')]), true) //既存上層為junction
        assert.strict.strictEqual(fsIsPathOverlap([rel('ca/new'), rel('b/new')]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('j1/new'), rel('j2/new')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a/f.txt/sub'), rel('a/f.txt')]), true) //上層為檔案(ENOTDIR)
    })

    it(`列10: 三個以上只有第一與最後重疊為true, 皆不重疊為false`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('b'), rel('d'), rel('a/x')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a/x'), rel('b'), rel('d'), rel('a')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('b'), rel('d'), rel('cx')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), rel('b'), rel('d'), rel('t')]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('b'), rel('a'), rel('d'), rel('cx'), rel('t')]), true) //中間兩者重疊
    })

    it(`列11: 空陣列與只有一個有效路徑為false`, function() {
        assert.strict.strictEqual(fsIsPathOverlap([]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a')]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('cx')]), false)
        assert.strict.strictEqual(fsIsPathOverlap([rel('n1')]), false)
    })

    it(`列13: 某段為懸空連結即拋固定訊息, 與其他路徑已重疊無關(fail-closed)`, function() {
        assert.throws(() => fsIsPathOverlap([rel('a'), rel('dl')]), { message: MSG_REAL })
        assert.throws(() => fsIsPathOverlap([rel('dl/x'), rel('b')]), { message: MSG_REAL })
        assert.throws(() => fsIsPathOverlap([rel('a'), rel('a'), rel('dl')]), { message: MSG_REAL })
        assert.throws(() => fsIsPathOverlap([rel('dl')]), { message: MSG_REAL }) //只有一個路徑而無從判定
    })

    it(`口徑: 硬連結之兩檔名為同一檔(true; 與isPathInside同)`, function() {
        let ps = [rel('a/f.txt'), rel('d/h.txt')]
        assert.strict.strictEqual(isPathInside(ps[0], ps[1], { includeSelf: true, real: true }), true)
        assert.strict.strictEqual(fsIsPathOverlap(ps), true)
    })

    it(`口徑: Windows之\\\\?\\前綴為true(非Windows略過)`, function() {
        if (!win) {
            this.skip()
        }
        assert.strict.strictEqual(fsIsPathOverlap(['\\\\?\\' + R('a'), rel('a')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a/x'), '\\\\?\\' + R('ca')]), true)
        assert.strict.strictEqual(fsIsPathOverlap(['\\\\?\\' + R('a'), '\\\\?\\' + R('b')]), false)
    })

    it(`口徑: Windows之掛載點型junction(指向磁碟區GUID路徑)為true(非Windows、無法建立者略過)`, function() {
        if (!win || !mount) {
            this.skip()
        }
        assert.strict.strictEqual(fsIsPathOverlap([rel('longfoldername_abcdef/sub'), rel('m')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('m/sub'), rel('longfoldername_abcdef')]), true)
    })

    it(`口徑: Windows之UNC管理分享(\\\\localhost\\C$\\…)依身分判定為true(非Windows、管理分享不可用者略過)`, function() {
        let unc = win ? `\\\\localhost\\${root[0]}$` + root.slice(2) : ''
        if (!win || !fs.existsSync(unc)) {
            this.skip()
        }
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), unc + '\\a\\x']), true)
        assert.strict.strictEqual(fsIsPathOverlap([unc + '\\a', rel('a/new')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([unc + '\\b', rel('a')]), false)
    })

    it(`口徑: Windows之磁碟機相對寫法(C:x)以path.resolve解析, 與isPathInside同(非Windows略過)`, function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let drive = path.parse(process.cwd()).root.slice(0, 2)
        let a = `${drive}test/_tmp/fsIsPathOverlapNone`
        let b = './test/_tmp/fsIsPathOverlapNone'
        assert.strict.strictEqual(isPathInside(a, b, { includeSelf: true, real: true }), true)
        assert.strict.strictEqual(fsIsPathOverlap([a, b]), true)
        assert.strict.strictEqual(fsIsPathOverlap([b, a]), true)
        //junction(ca→a)之下尚不存在之段: 未先以path.resolve解析'C:x'者, 往上爬層時取不到junction之實際位置
        let inLink = `${drive}test/_tmp/fsIsPathOverlap/ca/new`
        assert.strict.strictEqual(isPathInside(rel('a/new'), inLink, { includeSelf: true, real: true }), true)
        assert.strict.strictEqual(isPathInside(inLink, rel('a/new'), { includeSelf: true, real: true }), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a/new'), inLink]), true)
    })

    it(`口徑: Windows之8.3短名為true(非Windows、此磁碟區停用8.3者略過)`, function() {
        if (!win) {
            this.skip()
        }
        let r = spawnSync('cmd.exe', ['/d', '/s', '/c', 'for %I in (longfoldername_abcdef) do @echo %~snxI'], { cwd: root, windowsHide: true, encoding: 'utf8', windowsVerbatimArguments: true })
        let short = String(r.stdout || '').trim()
        if (short === '' || short.toLowerCase() === 'longfoldername_abcdef') {
            this.skip()
        }
        assert.strict.strictEqual(fsIsPathOverlap([R(short, 'new'), rel('longfoldername_abcdef')]), true)
        assert.strict.strictEqual(fsIsPathOverlap([rel('a'), R(short)]), false)
    })

    it(`口徑: 亂數路徑組(含連結、不存在、大小寫、'..')之結果與兩兩呼叫isPathInside(includeSelf, real)逐組相同`, function() {
        this.timeout(120000)

        //rnd, 固定種子之亂數(mulberry32), 使失敗可重現
        let seed = 1461
        let rnd = () => {
            seed = (seed + 0x6D2B79F5) | 0
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
        let pick = (arr) => arr[Math.floor(rnd() * arr.length)]

        let anchors = ['', '', 'a', 'a/x', 'a/b', 'ca', 'cx', 'j1', 't', 'b', 'ab', 'd', 'longfoldername_abcdef']
        if (mount) {
            anchors.push('m')
        }
        let segs = ['a', 'x', 'b', 'ab', 't', 'f.txt', 'h.txt', 'ca', 'cx', 'j2', 'new', 'sub', '..', '..', '.', '']
        let unc = win ? `\\\\localhost\\${root[0]}$` + root.slice(2) : ''
        let hasUnc = win && fs.existsSync(unc)

        let genPath = () => {
            let parts = [pick(anchors)].filter((v) => v !== '')
            let n = Math.floor(rnd() * 3)
            for (let i = 0; i < n; i++) {
                parts.push(pick(segs))
            }
            if (rnd() < 0.04) {
                parts = ['dl', ...parts.slice(0, 1)]
            }
            let tail = parts.join('/')
            let form = rnd()
            let p = ''
            if (form < 0.5) {
                p = './' + path.relative(process.cwd(), root).split(path.sep).join('/') + '/' + tail
            }
            else if (form < 0.7) {
                p = root + path.sep + tail
            }
            else if (form < 0.8) {
                p = (root + path.sep + tail + '/').toUpperCase()
            }
            else if (form < 0.9 && win) {
                p = '\\\\?\\' + root + '\\' + tail.split('/').join('\\')
            }
            else if (form < 0.95 && hasUnc) {
                p = unc + '\\' + tail.split('/').join('\\')
            }
            else {
                p = root + path.sep + tail + path.sep
            }
            return p
        }

        //ref, 規格之口徑: 任兩個(任一方向)經isPathInside為true即重疊; 任一呼叫拋錯即為拋錯
        let ref = (ps) => {
            let hit = false
            for (let i = 0; i < ps.length; i++) {
                for (let j = 0; j < ps.length; j++) {
                    if (i === j) {
                        continue
                    }
                    try {
                        if (isPathInside(ps[i], ps[j], { includeSelf: true, real: true })) {
                            hit = true
                        }
                    }
                    catch (err) {
                        return 'throw'
                    }
                }
            }
            return hit
        }
        let act = (ps) => {
            try {
                return fsIsPathOverlap(ps)
            }
            catch (err) {
                assert.strict.strictEqual(err.message, MSG_REAL)
                return 'throw'
            }
        }

        let groups = 500
        let diffs = []
        let count = { true: 0, false: 0, throw: 0 }
        for (let k = 0; k < groups; k++) {
            let size = pick([2, 2, 2, 2, 2, 3, 3, 3, 4, 5])
            let ps = []
            for (let i = 0; i < size; i++) {
                ps.push(genPath())
            }
            let e = ref(ps)
            let a = act(ps)
            count[String(e)]++
            if (e !== a) {
                diffs.push({ k, ps, expected: e, actual: a })
            }
        }
        assert.strict.deepStrictEqual(diffs, [])
        //分布下限: 三種結果皆有足量樣本, 對拍才有鑑別力
        assert.ok(count.true >= 100 && count.false >= 100 && count.throw >= 15, JSON.stringify(count))
        console.log(`        亂數對拍 ${groups} 組: ${JSON.stringify(count)}, 差異 0`)
    })

})


describe(`fsIsPathOverlap: 輸入無效(列12)`, function() {

    let p = './test/_tmp/fsIsPathOverlapNone' //不需存在

    it(`列12: ps給了而非陣列(含未給)拋固定訊息`, function() {
        let rev = Proxy.revocable(['a', 'b'], {})
        rev.revoke()
        let args = (function() {
            return arguments
        })(p, p)
        let vs = [undefined, null, '', p, 0, 1, true, {}, { length: 0 }, { 0: p, 1: p, length: 2 }, new Set([p, p]), new Map(), () => [], args, new Uint8Array(2), rev.proxy]
        vs.forEach((v, i) => {
            assert.throws(() => fsIsPathOverlap(v), { message: MSG_PS }, `#${i}`)
            assert.throws(() => fsIsPathOverlapCore(v), { message: MSG_PS }, `core #${i}`)
        })
        assert.throws(() => fsIsPathOverlap(), { message: MSG_PS })
    })

    it(`列12: 任一元素非字串、空字串、含NUL拋固定訊息(只有一個元素時亦同; 其他路徑已重疊亦同)`, function() {
        let rev = Proxy.revocable({}, {})
        rev.revoke()
        let bads = [1, 0, NaN, true, null, undefined, {}, [], [p], new String('a'), Symbol('s'), () => 'a', rev.proxy, '', '\0', 'a\0', `${p}\0b`]
        bads.forEach((v, i) => {
            assert.throws(() => fsIsPathOverlap([v]), { message: MSG_PS }, `[v] #${i}`)
            assert.throws(() => fsIsPathOverlap([p, p, v]), { message: MSG_PS }, `[p, p, v] #${i}`)
            assert.throws(() => fsIsPathOverlap([v, p]), { message: MSG_PS }, `[v, p] #${i}`)
        })
    })

    it(`列12: 稀疏陣列之空位、元素讀取拋錯(存取器)拋固定訊息`, function() {
        let holes = [p]
        holes.length = 3
        assert.throws(() => fsIsPathOverlap(holes), { message: MSG_PS })
        let getter = [p, p]
        Object.defineProperty(getter, 1, {
            get: () => {
                throw new Error('secret-value')
            },
            enumerable: true
        })
        assert.throws(() => fsIsPathOverlap(getter), { message: MSG_PS })
    })

    it(`列12: length不可信(陣列Proxy之少報、NaN)或讀取拋錯拋固定訊息, 不以false略過其後之路徑`, function() {
        let mk = (len) => new Proxy([p, p], { get: (t, k) => (k === 'length' ? len : t[k]) })
        assert.throws(() => fsIsPathOverlap(mk(1)), { message: MSG_PS })
        assert.throws(() => fsIsPathOverlap(mk(0)), { message: MSG_PS })
        assert.throws(() => fsIsPathOverlap(mk(NaN)), { message: MSG_PS })
        assert.throws(() => fsIsPathOverlap(mk(-1)), { message: MSG_PS })
        let boom = new Proxy([p, p], {
            get: (t, k) => {
                if (k === 'length') {
                    throw new Error('secret-value')
                }
                return t[k]
            }
        })
        assert.throws(() => fsIsPathOverlap(boom), { message: MSG_PS })
    })

    it(`列12: length與每個元素各只讀一次(結果依第一次讀得之值)`, function() {
        let reads = {}
        let ps = new Proxy([p, `${p}/x`, `${p}2`], {
            get: (t, k) => {
                reads[k] = (reads[k] || 0) + 1
                return t[k]
            }
        })
        assert.strict.strictEqual(fsIsPathOverlap(ps), true)
        assert.strict.deepStrictEqual(reads, { length: 1, 0: 1, 1: 1, 2: 1 })
        let n = 0
        let flip = [p, `${p}2`]
        Object.defineProperty(flip, 1, {
            get: () => {
                n++
                return n === 1 ? `${p}2` : p
            },
            enumerable: true
        })
        assert.strict.strictEqual(fsIsPathOverlap(flip), false)
        assert.strict.strictEqual(n, 1)
    })

})


describe(`fsIsPathOverlapCore: 相依、取用次數與無法判定(注入)`, function() {

    //fakeFs(posix語意): realpath依對照表轉換, 不在表者拋ENOENT; stat依身分表; calls記錄每次呼叫; bad之鍵('realpath <p>'、'stat <p>'、'lstat <p>')拋指定錯誤
    let fakeFs = ({ real = {}, ids = {}, bad = {}, calls = [] } = {}) => {
        let hit = (name, p) => {
            calls.push(`${name} ${p}`)
            if (bad[`${name} ${p}`] !== undefined) {
                throw bad[`${name} ${p}`]
            }
        }
        return {
            realpathSync: (p) => {
                hit('realpath', p)
                if (real[p] !== undefined) {
                    return real[p]
                }
                throw enoent()
            },
            statSync: (p) => {
                hit('stat', p)
                if (ids[p] !== undefined) {
                    return ids[p]
                }
                throw enoent()
            },
            lstatSync: (p) => {
                hit('lstat', p)
                if (real[p] !== undefined) {
                    return {}
                }
                throw enoent()
            },
        }
    }
    let identity = (ps) => Object.fromEntries(ps.map((p) => [p, p]))
    let inos = (ps) => Object.fromEntries(ps.map((p, i) => [p, { dev: 1n, ino: BigInt(i + 1) }]))
    let px = path.posix

    it(`相依缺漏(未給opt、非一般物件、缺少方法、繼承、讀取拋錯)拋固定訊息, 且先檢查ps`, function() {
        let ok = fakeFs()
        let rev = Proxy.revocable({ fs: ok, path: px }, {})
        rev.revoke()
        let inherit = Object.create({ fs: ok, path: px })
        for (let opt of [undefined, null, 1, [], rev.proxy, inherit, new (class O {
            constructor() {
                this.fs = ok; this.path = px
            }
        })()]) {
            assert.throws(() => fsIsPathOverlapCore(['/a', '/b'], opt), { message: MSG_FS })
        }
        for (let k of ['statSync', 'realpathSync', 'lstatSync']) {
            let f = fakeFs()
            delete f[k]
            assert.throws(() => fsIsPathOverlapCore(['/a', '/b'], { fs: f, path: px }), { message: MSG_FS }, k)
        }
        for (let k of ['relative', 'isAbsolute', 'resolve', 'dirname', 'basename', 'sep']) {
            let pm = { ...px }
            delete pm[k]
            assert.throws(() => fsIsPathOverlapCore(['/a', '/b'], { fs: ok, path: pm }), { message: MSG_PATHDEP }, k)
        }
        assert.throws(() => fsIsPathOverlapCore(['/a', '/b'], { fs: ok }), { message: MSG_PATHDEP })
        //ps先於相依檢查
        assert.throws(() => fsIsPathOverlapCore(['']), { message: MSG_PS })
        //即使只有一個或零個路徑, 缺相依仍拋(不回false)
        assert.throws(() => fsIsPathOverlapCore([]), { message: MSG_FS })
        assert.throws(() => fsIsPathOverlapCore(['/a']), { message: MSG_FS })
    })

    it(`對外函數固定用內建fs與path且不提供real選項(opt之fs、path、real皆不影響)`, function() {
        let ps = ['./test/_tmp/fsIsPathOverlapNone', './test/_tmp/fsIsPathOverlapNone/x']
        assert.strict.strictEqual(fsIsPathOverlap(ps, { fs: {}, path: {} }), true)
        assert.strict.strictEqual(fsIsPathOverlap(ps, { real: false }), true)
        assert.strict.strictEqual(fsIsPathOverlap(ps, null), true)
    })

    it(`path之方法於判定中拋錯或sep讀取拋錯者拋固定訊息(不回false)`, function() {
        let real = identity(['/a', '/b'])
        for (let k of ['relative', 'isAbsolute', 'resolve']) {
            let pm = {
                ...px,
                [k]: () => {
                    throw new Error('secret-value')
                }
            }
            assert.throws(() => fsIsPathOverlapCore(['/a', '/b'], { fs: fakeFs({ real }), path: pm }), { message: MSG_PATH }, k)
        }
        //sep於相依檢查(型別與空字串, 兩次讀取)之後之讀取拋錯
        let n = 0
        let pm = { ...px }
        Object.defineProperty(pm, 'sep', {
            get: () => {
                n++
                if (n > 2) {
                    throw new Error('secret-value')
                }
                return '/'
            },
            enumerable: true
        })
        assert.throws(() => fsIsPathOverlapCore(['/a', '/b'], { fs: fakeFs({ real }), path: pm }), { message: MSG_PATH })
    })

    it(`列13: realpath、lstat、stat拋出不存在以外之錯誤者拋固定訊息(不帶路徑與原訊息)`, function() {
        let real = identity(['/a', '/b'])
        let ids = inos(['/a', '/b'])
        let cases = [
            ['realpath /secret', ['/a', '/secret']],
            ['lstat /secret', ['/a', '/secret']],
            ['stat /b', ['/a', '/b']],
        ]
        for (let [key, ps] of cases) {
            let f = fakeFs({ real, ids, bad: { [key]: eperm() } })
            assert.throws(() => fsIsPathOverlapCore(ps, { fs: f, path: px }), { message: MSG_REAL }, key)
        }
        //後面之路徑無從判定而前兩個已重疊: 仍拋
        let f = fakeFs({ real: identity(['/a']), bad: { 'realpath /secret': eperm() } })
        assert.throws(() => fsIsPathOverlapCore(['/a', '/a', '/secret'], { fs: f, path: px }), { message: MSG_REAL })
    })

    it(`列13: 身分判定之stat拋錯者不論陣列順序皆拋固定訊息(結果與順序無關; 另一對已重疊亦然)`, function() {
        let real = identity(['/a', '/a/b', '/c'])
        let ids = inos(['/a', '/a/b', '/c', '/'])
        let cases = [
            ['stat /a/b', ['/a', '/a/b']], //父在前: 字串規則先得一向為true, 另一向須取/a/b之狀態
            ['stat /a/b', ['/a/b', '/a']],
            ['stat /c', ['/a', '/a', '/c']], //前一對已重疊
            ['stat /c', ['/a', '/c', '/a']],
            ['stat /c', ['/c', '/a', '/a']],
        ]
        for (let [key, ps] of cases) {
            let f = fakeFs({ real, ids, bad: { [key]: eperm() } })
            assert.throws(() => fsIsPathOverlapCore(ps, { fs: f, path: px }), { message: MSG_REAL }, ps.join())
        }
    })

    it(`每個路徑之實際位置只取一次(不隨配對數重複), 同一路徑之statSync只取一次`, function() {
        let ps = ['/p/1', '/p/2', '/p/3', '/p/4', '/p/5', '/p/6']
        let calls = []
        let f = fakeFs({ real: identity(ps), ids: inos([...ps, '/p', '/']), calls })
        assert.strict.strictEqual(fsIsPathOverlapCore(ps, { fs: f, path: px }), false)
        assert.strict.deepStrictEqual(calls.filter((c) => c.startsWith('realpath ')), ps.map((p) => `realpath ${p}`))
        let stats = calls.filter((c) => c.startsWith('stat '))
        assert.strict.deepStrictEqual([...new Set(stats)], stats)
        assert.strict.strictEqual(stats.length, ps.length + 2) //各路徑與其上層'/p'、'/'
    })

    it(`身分判定: 實際路徑字串不同而dev、ino相同者重疊; statSync拋出之不存在亦只取一次`, function() {
        let calls = []
        let f = fakeFs({ real: identity(['/m1', '/m2', '/n']), ids: { '/m1': { dev: 1n, ino: 9n }, '/m2': { dev: 1n, ino: 9n } }, calls })
        assert.strict.strictEqual(fsIsPathOverlapCore(['/m1', '/n', '/m2/new'], { fs: f, path: px }), true)
        let stats = calls.filter((c) => c.startsWith('stat '))
        assert.strict.deepStrictEqual([...new Set(stats)], stats)
    })

    it(`身分判定以{ bigint: true }取狀態: 超出Number精度之ino不誤判為同一項目`, function() {
        let inos64 = { '/m1': 9007199254740992n, '/m2': 9007199254740993n }
        let f = fakeFs({ real: identity(['/m1', '/m2']) })
        f.statSync = (p, o) => {
            if (inos64[p] === undefined) {
                throw enoent()
            }
            //未要求bigint者給Number(兩ino捨入後相等), 同libuv之行為
            return o && o.bigint ? { dev: 1n, ino: inos64[p] } : { dev: 1, ino: Number(inos64[p]) }
        }
        assert.strict.strictEqual(fsIsPathOverlapCore(['/m1', '/m2'], { fs: f, path: px }), false)
    })

    it(`以實體fs計數: 存在之路徑各一次realpathSync.native`, function() {
        let ps = ['./src', './test', './sgud', './toolg', './package.json', './README.md']
        let calls = []
        let rec = {
            statSync: fs.statSync,
            lstatSync: fs.lstatSync,
            realpathSync: Object.assign((p) => fs.realpathSync(p), {
                native: (p) => {
                    calls.push(p)
                    return fs.realpathSync.native(p)
                }
            }),
        }
        assert.strict.strictEqual(fsIsPathOverlapCore(ps, { fs: rec, path }), false)
        assert.strict.strictEqual(calls.length, ps.length)
    })

    it(`口徑: Windows具名管道不取實際位置與狀態(path.win32), 結果與isPathInside同`, function() {
        let calls = []
        let f = fakeFs({ real: identity(['C:\\b']), ids: { 'C:\\b': { dev: 1n, ino: 3n } }, calls })
        let opt = { fs: f, path: path.win32 }
        let pipes = ['\\\\.\\pipe\\x', '\\\\?\\pipe\\x', '//./pipe/x', '\\\\srv\\pipe\\x', '\\\\?\\UNC\\srv\\pipe\\x']
        for (let fp of pipes) {
            assert.strict.strictEqual(fsIsPathOverlapCore(['C:\\b', fp], opt), false, fp)
        }
        assert.strict.deepStrictEqual(calls.filter((c) => /pipe/i.test(c)), [])
        for (let fp of pipes) {
            let e = isPathInside(fp, fp, { ...opt, real: true, includeSelf: true })
            assert.strict.strictEqual(fsIsPathOverlapCore([fp, fp], opt), e, fp)
        }
    })

    it(`口徑: posix語意之'..'由實際位置解析(連結之後之'..'為所指處之上層), 結果與isPathInside同`, function() {
        let real = { '/a/link/..': '/t', '/t': '/t', '/t/x': '/t/x' }
        let f = fakeFs({ real })
        let opt = { fs: f, path: px }
        let ps = ['/a/link/..', '/t/x']
        assert.strict.strictEqual(isPathInside(ps[0], ps[1], { ...opt, real: true, includeSelf: true }), true)
        assert.strict.strictEqual(fsIsPathOverlapCore(ps, opt), true)
    })

})
