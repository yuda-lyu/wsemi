import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'


//規格(R-FS-TARGET-01規則8): fsChkFileTarget(Core)之opt.atomic為true者, 判定與原子寫入(fsWriteTextAtomic、fsWriteBufferAtomic)相同:
//  先檢測再以相同之opt.followLink、opt.createParent實寫, 兩者之成敗與錯誤碼逐一相同; opt.returnDetail回{ ok, msg, code, path }, path為可寫入之實際路徑(連結已解開)
//  未給opt.atomic者之判定不變(既有之案在fsChkFileTarget.test.mjs)
//WSEMI_CHKTARGET_SRC可指定src資料夾(供改前版驗證)
let __dirname = path.dirname(fileURLToPath(import.meta.url))
let fdSrc = process.env.WSEMI_CHKTARGET_SRC || path.resolve(__dirname, '../src')
let load = async (n) => (await import(pathToFileURL(path.join(fdSrc, `${n}.mjs`)).href)).default
let chk = await load('fsChkFileTarget')
let chkCore = await load('fsChkFileTargetCore')
let wText = await load('fsWriteTextAtomic')
let wBuf = await load('fsWriteBufferAtomic')
let wTextCore = await load('fsWriteTextAtomicCore')
let wBufCore = await load('fsWriteBufferAtomicCore')

let isWin = process.platform === 'win32'
let F = 'must be a file or not exist'
let P = 'must be a file path'
let U = 'must be under a folder'
let E = 'must be in an existing folder'
let N = 'must not contain a name that is reserved on Windows or ends with a dot or space'
let Q = 'must not contain a parent folder name with control characters or <>:"|?*'
let L = 'must not contain a lone surrogate'
let HALF = String.fromCharCode(0xd83d) //代理對之一半


//ofWrite, 寫入結果之代碼: 成功'ok', 帶code之Error為其code, 說明字串(字面不合)為該字串
let ofWrite = (r) => (r.error === undefined ? 'ok' : (typeof r.error === 'string' ? r.error : r.error.code))


//ofChk, 檢測明細換成同一形式
let ofChk = (d) => (d.ok ? 'ok' : (d.code === null ? d.msg : d.code))


//chkDetail, 明細之形狀: 可寫入者msg為''、code為null、path為字串; 不可者msg非空、path為null
let chkDetail = (d) => {
    assert.deepEqual(Object.keys(d), ['ok', 'msg', 'code', 'path'])
    assert.equal(d.ok, d.msg === '')
    if (d.ok) {
        assert.equal(d.code, null)
        assert.equal(typeof d.path, 'string')
    }
    else {
        assert.equal(d.path, null)
        assert.ok(d.msg.startsWith('invalid '), d.msg)
        assert.ok(d.code === null || typeof d.code === 'string')
    }
}


describe('fsChkFileTarget opt.atomic: same result as the atomic write (R-FS-TARGET-01)', function() {

    let root = path.join(__dirname, '_tmp', 'fsChkFileTargetAtomic')
    let at = (s) => `${root}/${s}`

    let clear = () => {
        if (fs.existsSync(at('ro'))) {
            fs.chmodSync(at('ro'), 0o666)
        }
        removeSandbox(root)
    }

    //reset, 每次實寫前重建
    let reset = () => {
        clear()
        fs.mkdirSync(at('d'), { recursive: true })
        fs.writeFileSync(at('f'), 'x')
        fs.writeFileSync(at('ro'), 'x')
        fs.chmodSync(at('ro'), 0o444)
        makeLink(at('d'), at('jd')) //指向資料夾
        makeLink(at('gone'), at('jgone')) //懸空
        makeLink(at('j2'), at('j1')) //循環
        makeLink(at('j1'), at('j2'))
    }

    after(function() {
        clear()
        assert.ok(!fs.existsSync(root))
    })

    //同一批路徑先檢測再實寫: [說明, 路徑, 三種選項({}、followLink、createParent:false)之結果(Windows), 三者之說明]
    let long = (n) => 'a'.repeat(n)
    let rows = [
        ['a file', 'f', ['ok', 'ok', 'ok'], ['', '', '']],
        ['a new file', 'new', ['ok', 'ok', 'ok'], ['', '', '']],
        ['a new file in folders that do not exist', 'n1/n2/new', ['ok', 'ok', 'ENOENT'], ['', '', E]],
        ['a folder', 'd', ['EISDIR', 'EISDIR', 'EISDIR'], [F, F, F]],
        ['a link to a folder', 'jd', ['EINVAL', 'EISDIR', 'EINVAL'], [F, F, F]],
        ['a new file under a link to a folder', 'jd/new', ['ok', 'ok', 'ok'], ['', '', '']],
        ['a dangling link', 'jgone', ['EINVAL', 'ok', 'EINVAL'], [F, '', F]],
        ['a file under a dangling link', 'jgone/new', ['ENOENT', 'ENOENT', 'ENOENT'], [U, U, E]],
        ['links that point to each other', 'j1', ['EINVAL', 'EINVAL', 'EINVAL'], [F, F, F]],
        ['a file under links that point to each other', 'j1/new', ['ELOOP', 'ELOOP', 'ELOOP'], [U, U, U]],
        ['a parent that is a file', 'f/new', ['ENOTDIR', 'ENOTDIR', 'ENOTDIR'], [U, U, E]],
        ['a grandparent that is a file', 'f/n1/new', ['ENOTDIR', 'ENOTDIR', 'ENOENT'], [U, U, E]],
        ['a name of 255 characters', long(255), ['ok', 'ok', 'ok'], ['', '', '']],
        ['a name with half of a surrogate pair', `x${HALF}`, [L, L, L], [L, L, L]],
        ['a parent with half of a surrogate pair', `x${HALF}/new`, [L, L, L], [L, L, L]],
    ]
    let rowsWin = [
        ['a read-only file', 'ro', ['EPERM', 'EPERM', 'EPERM'], ['must not be read-only', 'must not be read-only', 'must not be read-only']],
        ['a reserved name', 'nul', [N, N, N], [N, N, N]],
        ['a reserved name with an extension', 'con.txt', ['ok', 'ok', 'ok'], ['', '', '']],
        ['a name that ends with a dot', 'a.', [N, N, N], [N, N, N]],
        ['a name that ends with a space', 'a ', [N, N, N], [N, N, N]],
        ['a parent that ends with a dot', 'x./a', [N, N, N], [N, N, N]],
        ['a name of 256 characters', long(256), ['ENOENT', 'ENOENT', 'ENOENT'], ['file name too long', 'file name too long', 'file name too long']],
        ['a parent name of 256 characters', `${long(256)}/a`, ['ENOENT', 'ENOENT', 'ENOENT'], [U, U, E]],
        ['a name with a character that Windows does not allow', 'a?b', [P, P, P], [P, P, P]],
        ['a name with a control character', 'a\u0001', [P, P, P], [P, P, P]],
        ['a parent with a character that Windows does not allow', 'a?b/c', [Q, Q, Q], [Q, Q, Q]],
        ['a parent that is removed by ..', 'a?b/../c', ['ok', 'ok', 'ok'], ['', '', '']],
        ['a data stream', 'f:s', [P, P, P], [P, P, P]],
        ['a data stream of a file that does not exist', 'g:s', [P, P, P], [P, P, P]],
        ['a name that starts with a colon', ':s', [P, P, P], [P, P, P]],
        ['a name with two colons', 'a:b:c', [P, P, P], [P, P, P]],
        ['a name that ends with a colon', 'f/a:', [P, P, P], [P, P, P]],
        ['a long name whose temporary name has no colon', `${long(250)}:s`, [P, P, P], [P, P, P]],
        ['a parent with a colon under a file', 'f/x:y/new', [Q, Q, Q], [Q, Q, Q]],
    ]
    let opts = [{}, { followLink: true }, { createParent: false }]

    for (let [label, p, codes, msgs] of [...rows, ...(isWin ? rowsWin : [])]) {
        it(`should agree with the write for ${label}`, function() {
            for (let i = 0; i < opts.length; i++) {
                for (let [w, c] of [[wText, 'y'], [wBuf, new Uint8Array([121])]]) {
                    reset()
                    let d = chk(at(p), 'fpOut', { atomic: true, returnDetail: true, ...opts[i] })
                    chkDetail(d)
                    //不給returnDetail者只回說明字串
                    assert.equal(chk(at(p), 'fpOut', { atomic: true, ...opts[i] }), d.msg)
                    let r = w(at(p), c, { retries: 0, name: 'fpOut', ...opts[i] })
                    assert.equal(ofChk(d), ofWrite(r), `${JSON.stringify(opts[i])}`)
                    //非Windows之代碼由上列之一致性確認, 固定值只於Windows核對
                    if (isWin) {
                        assert.equal(ofChk(d), codes[i].startsWith('must ') ? `invalid fpOut: ${codes[i]}` : codes[i]) //字面不合者沒有代碼
                        assert.equal(d.msg, msgs[i] === '' ? '' : `invalid fpOut: ${msgs[i]}`)
                    }
                    if (d.ok) {
                        //交回之path為實際寫入之處, 不是連結
                        assert.equal(fs.readFileSync(d.path, 'utf8'), 'y')
                        assert.ok(!fs.lstatSync(d.path).isSymbolicLink())
                    }
                }
            }
        })
    }

    //'\\?\'起首之路徑, Node仍先消去'..'才交給系統, 故其前之過長名稱不影響寫入
    ;(isWin ? it : it.skip)('should agree with the write for a name that is too long and removed by .. after the long path prefix', function() {
        for (let [p, code] of [[`${long(256)}\\..\\x`, 'ok'], [`d\\${long(256)}\\..\\x`, 'ok'], [`${long(256)}\\x`, 'ENOENT']]) {
            for (let head of ['\\\\?\\', '']) {
                reset()
                let fp = `${head}${root}\\${p}`
                let d = chk(fp, 'fp', { atomic: true, returnDetail: true })
                chkDetail(d)
                assert.equal(ofChk(d), code, `${head}${p.replace(/a+/, '<long>')}`)
                assert.equal(ofWrite(wText(fp, 'y', { retries: 0 })), code, `${head}${p.replace(/a+/, '<long>')}`)
            }
        }
    })

    it('should give the path itself when it is not a link, and the place a dangling link points to when it is', function() {
        reset()
        assert.equal(chk(at('new'), 'fp', { atomic: true, returnDetail: true }).path, at('new'))
        assert.equal(chk(at('new'), 'fp', { atomic: true, followLink: true, returnDetail: true }).path, at('new'))
        let r = chk(at('jgone'), 'fp', { atomic: true, followLink: true, returnDetail: true }).path
        assert.equal(path.resolve(r).toLowerCase(), path.resolve(at('gone')).toLowerCase())
    })

    it('should not create or change anything', function() {
        reset()
        let before = fs.readdirSync(root).sort()
        for (let [, p] of [...rows, ...(isWin ? rowsWin : [])]) {
            for (let o of opts) {
                chk(at(p), 'fp', { atomic: true, returnDetail: true, ...o })
            }
        }
        assert.deepEqual(fs.readdirSync(root).sort(), before)
        assert.equal(fs.readFileSync(at('f'), 'utf8'), 'x')
        assert.deepEqual(fs.readdirSync(at('d')), [])
    })

    //固定種子之隨機路徑: 由上列各類名稱組成一至三段
    it('should agree with the write for 300 paths from a fixed seed', function() {
        this.timeout(120000)
        let seed = 20261230
        //mulberry32
        let rnd = () => {
            seed = (seed + 0x6D2B79F5) | 0
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
        let pick = (a) => a[Math.floor(rnd() * a.length)]
        let segs = ['f', 'd', 'jd', 'jgone', 'j1', 'new', 'n1', 'g', '.', '\u4e2d\u6587', long(200), long(255), `x${HALF}`]
        if (isWin) {
            segs.push('ro', 'nul', 'con.txt', 'a.', 'a ', 'x:y', 'x:', 'd:s', 'a?b', 'a|b', 'a\u0001', long(256), long(300))
        }
        let nOk = 0
        for (let i = 0; i < 300; i++) {
            reset()
            let ps = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => pick(segs))
            let p = at(ps.join('/'))
            let o = { ...(rnd() < 0.5 ? { followLink: true } : {}), ...(rnd() < 0.3 ? { createParent: false } : {}) }
            let d = chk(p, 'fp', { atomic: true, returnDetail: true, ...o })
            chkDetail(d)
            let r = wText(p, 'y', { retries: 0, ...o })
            let label = JSON.stringify([ps.map((s) => (s.length > 30 ? `${s.length} chars` : s)), o])
            assert.equal(ofChk(d), ofWrite(r), label)
            nOk += d.ok ? 1 : 0
        }
        assert.ok(nOk >= 30 && nOk <= 270, `${nOk}`) //前提: 可寫入與不可寫入者皆有
    })

})


describe('fsChkFileTargetCore opt.atomic with links to files (in-memory file system)', function() {

    //真實之檔案符號連結需要權限, 以記憶體fs驗; 兩種路徑語意
    let mk = (p) => {
        let R = (s) => (p === path.win32 ? `C:${s.replace(/\//g, '\\')}` : s)
        let links = {
            '/lk/file': '/real/a.txt',
            '/lk/chain': '/lk/file',
            '/lk/gone': '/real/none.txt',
            '/lk/deep': '/nofd/x/none.txt',
            '/lk/dir': '/real/sub',
            '/lk/under': '/real/a.txt/none.txt',
            '/lk/toNul': '/real/nul',
            '/lk/toCon': '/real/con.txt',
            '/lk/m1': '/lk/m2',
            '/lk/m2': '/lk/m1',
        }
        let m = makeMemFs(p, {
            files: { [R('/real/a.txt')]: 'old' },
            dirs: [R('/real/sub'), R('/lk')],
            links: Object.fromEntries(Object.entries(links).map(([k, v]) => [R(k), R(v)])),
        })
        return { m, R }
    }

    for (let [sem, p] of [['posix', path.posix], ['win32', path.win32]]) {
        for (let [fp, plain, follow, noParent, to] of [
            ['/lk/file', 'EINVAL', 'ok', 'ok', '/real/a.txt'],
            ['/lk/chain', 'EINVAL', 'ok', 'ok', '/real/a.txt'],
            ['/lk/gone', 'EINVAL', 'ok', 'ok', '/real/none.txt'],
            ['/lk/deep', 'EINVAL', 'ok', 'ENOENT', '/nofd/x/none.txt'],
            ['/lk/dir', 'EINVAL', 'EISDIR', 'EISDIR', null],
            ['/lk/m1', 'EINVAL', 'EINVAL', 'EINVAL', null],
            ['/lk/toCon', 'EINVAL', 'ok', 'ok', '/real/con.txt'],
            ['/lk/toNul', 'EINVAL', sem === 'win32' ? `invalid fp: ${N}` : 'ok', sem === 'win32' ? `invalid fp: ${N}` : 'ok', '/real/nul'],
            ['/real/a.txt', 'ok', 'ok', 'ok', '/real/a.txt'],
            ['/real/sub', 'EISDIR', 'EISDIR', 'EISDIR', null],
        ]) {
            it(`should agree with the write for ${fp} (${sem})`, function() {
                for (let [o, want] of [[{}, plain], [{ followLink: true }, follow], [{ followLink: true, createParent: false }, noParent]]) {
                    for (let [w, c] of [[wTextCore, 'new'], [wBufCore, new Uint8Array([110, 101, 119])]]) {
                        let { m, R } = mk(p)
                        let snap = m.snapshot()
                        let d = chkCore(R(fp), 'fp', { fs: m.fs, path: p, atomic: true, returnDetail: true, ...o })
                        chkDetail(d)
                        assert.deepEqual(m.snapshot(), snap) //檢測不改動任何項目
                        let r = w(R(fp), c, { fs: m.fs, path: p, retries: 0, ...o })
                        assert.equal(ofChk(d), want, JSON.stringify(o))
                        assert.equal(ofWrite(r), want, JSON.stringify(o))
                        if (d.ok) {
                            assert.equal(d.path, R(to))
                            assert.equal(m.read(d.path), 'new')
                        }
                    }
                }
            })
        }
    }

    it('should refuse to write through the returned path when it was replaced by a link after the check', function() {
        let { m, R } = mk(path.posix)
        let d = chkCore('/lk/file', 'fp', { fs: m.fs, path: path.posix, atomic: true, followLink: true, returnDetail: true })
        assert.equal(d.path, '/real/a.txt')
        m.setLink(R('/real/a.txt'), '/real/sub/other.txt')
        //以交回之path寫入而不給opt.followLink: 拒收, 不寫到連結所指之處
        let r = wTextCore(d.path, 'new', { fs: m.fs, path: path.posix, retries: 0 })
        assert.equal(ofWrite(r), 'EINVAL')
        assert.equal(m.has('/real/sub/other.txt'), false)
        assert.equal(m.isLink('/real/a.txt'), true)
    })

    it('should ask for the functions that follow links only when they are needed', function() {
        let { m } = mk(path.posix)
        let { realpathSync, ...part } = m.fs
        assert.equal(typeof realpathSync, 'function')
        let call = (o) => chkCore('/real/a.txt', 'fp', { fs: part, path: path.posix, ...o })
        assert.equal(call({ atomic: true }), '')
        assert.equal(call({ followLink: true }), '') //未給atomic者followLink無效, 不檢查
        assert.throws(() => call({ atomic: true, followLink: true }), { message: 'invalid opt.fs: must be an object providing statSync, lstatSync, realpathSync, readlinkSync' })
        assert.throws(() => chkCore('/real/a.txt', 'fp', { fs: m.fs, path: { dirname: path.dirname, basename: path.basename, sep: '/' }, atomic: true, followLink: true }), { message: 'invalid opt.path: must be an object providing dirname, basename, resolve, join, sep' })
    })

    it('should give the code of a state that cannot be read', function() {
        for (let [code, msg] of [['EACCES', F], ['EIO', F], ['ENAMETOOLONG', 'file name too long'], ['ELOOP', U]]) {
            let boom = () => {
                throw Object.assign(new Error('x'), { code })
            }
            let o = { fs: { ...mk(path.posix).m.fs, lstatSync: boom, statSync: boom }, path: path.posix }
            assert.deepEqual(chkCore('/real/a.txt', 'fp', { ...o, atomic: true, returnDetail: true }), { ok: false, msg: `invalid fp: ${msg}`, code, path: null })
            assert.equal(ofWrite(wTextCore('/real/a.txt', 'y', { ...o, retries: 0 })), code)
        }
        //上層取不到狀態(本身不存在): 同為該代碼
        let { m } = mk(path.posix)
        let stat = (f) => (p, o) => {
            if (p === '/real/q') {
                throw Object.assign(new Error('x'), { code: 'EACCES' })
            }
            return f(p, o)
        }
        let o = { fs: { ...m.fs, statSync: stat(m.fs.statSync) }, path: path.posix }
        assert.deepEqual(chkCore('/real/q/a.txt', 'fp', { ...o, atomic: true, returnDetail: true }), { ok: false, msg: `invalid fp: ${U}`, code: 'EACCES', path: null })
        //錯誤沒有代碼, 或再查時已取得到狀態: 仍不放行, 代碼為UNKNOWN
        for (let times of [Infinity, 1]) {
            let n = 0
            let statSync = (p, op) => {
                if (p === '/real/q' && n < times) {
                    n++
                    throw times === 1 ? Object.assign(new Error('x'), { code: 'EACCES' }) : new Error('x')
                }
                return p === '/real/q' ? m.fs.statSync('/real', op) : m.fs.statSync(p, op)
            }
            assert.deepEqual(chkCore('/real/q/a.txt', 'fp', { fs: { ...m.fs, statSync }, path: path.posix, atomic: true, returnDetail: true }), { ok: false, msg: `invalid fp: ${U}`, code: 'UNKNOWN', path: null })
        }
    })

    it('should not refuse an existing file only because the injected state has no permission bits', function() {
        let { m, R } = mk(path.win32)
        assert.equal(chkCore(R('/real/a.txt'), 'fp', { fs: m.fs, path: path.win32, atomic: true }), '')
        //未給atomic而給chkReadOnly者照既有之判定: 沒有權限位元即當成唯讀
        assert.equal(chkCore(R('/real/a.txt'), 'fp', { fs: m.fs, path: path.win32, chkReadOnly: true }), 'invalid fp: must not be read-only')
        //有權限位元而全無寫入位者, 只有Windows語意拒收
        for (let [p, want] of [[path.win32, 'invalid fp: must not be read-only'], [path.posix, '']]) {
            let k = mk(p)
            let ro = (f) => (...a) => Object.assign(f(...a), { mode: 0o100444 })
            let o = { fs: { ...k.m.fs, statSync: ro(k.m.fs.statSync), lstatSync: ro(k.m.fs.lstatSync) }, path: p }
            assert.equal(chkCore(k.R('/real/a.txt'), 'fp', { ...o, atomic: true }), want)
        }
    })

})


describe('fsChkFileTarget options (R-FS-TARGET-01)', function() {

    let { m } = (() => ({ m: makeMemFs(path.posix, { files: { '/d/a.txt': 'a' }, dirs: ['/d/sub'], links: { '/d/lk': '/d/a.txt', '/d/gone': '/d/none' } }) }))()
    let core = (fp, o) => chkCore(fp, 'fp', { fs: m.fs, path: path.posix, ...o })

    it('should give the detail without opt.atomic, with the same message and no code', function() {
        for (let fp of ['/d/a.txt', '/d/new', '/d/lk', '/d/gone', '/d/sub', '/d/a.txt/x', '', 'a?b', '/d/nul']) {
            let msg = core(fp, {})
            assert.equal(typeof msg, 'string')
            assert.deepEqual(core(fp, { returnDetail: true }), { ok: msg === '', msg, code: null, path: msg === '' ? fp : null }, fp)
        }
    })

    it('should ignore followLink and createParent without opt.atomic', function() {
        for (let fp of ['/d/a.txt', '/d/lk', '/d/gone', '/d/n1/new', '/d/sub']) {
            assert.equal(core(fp, { followLink: true, createParent: false }), core(fp, {}), fp)
        }
    })

    it('should take anything but true as not given, and only false turns createParent off', function() {
        for (let v of [undefined, null, false, 1, 'true', {}]) {
            assert.equal(core('/d/con?.txt', { atomic: v }), core('/d/con?.txt', {})) //仍為預設之判定
            assert.equal(core('/d/lk', { atomic: true, followLink: v }), `invalid fp: ${F}`)
            assert.equal(core('/d/a.txt', { atomic: true, returnDetail: v }), '')
        }
        for (let v of [undefined, null, true, 0, 'false', {}]) {
            assert.equal(core('/d/n1/new', { atomic: true, createParent: v }), '')
        }
        assert.equal(core('/d/n1/new', { atomic: true, createParent: false }), `invalid fp: ${E}`)
    })

    it('should tell once with opt.debug that an invalid value is replaced by the default', function() {
        let ms = []
        let funLog = (msg) => ms.push(msg)
        for (let i = 0; i < 2; i++) {
            core('/d/a.txt', { atomic: 1, followLink: 1, createParent: 0, returnDetail: 1, debug: true, funLog })
        }
        assert.deepEqual(ms.sort(), ['atomic', 'createParent', 'followLink', 'returnDetail'].map((k) => `[wsemi fsChkFileTarget] invalid opt.${k}: must be a boolean, using default ${k === 'createParent'}`))
    })

    //注入之path沒有sep者不知其平台語意, 字面判定依執行平台, 其後才以相依無效拋錯
    it('should judge the text by the current platform when the injected path has no sep', function() {
        for (let sep of [undefined, null, 1, '']) {
            let call = () => chkCore('/d/a?b/c.txt', 'fp', { fs: m.fs, path: { dirname: path.posix.dirname, basename: path.posix.basename, sep } })
            if (isWin) {
                assert.equal(call(), 'invalid fp: must not contain a parent folder name with control characters or <>:"|?*')
            }
            else {
                assert.throws(call, { message: 'invalid opt.path: must be an object providing dirname, basename, sep' })
            }
        }
    })

    it('should not apply opt.nameMax and opt.chkReadOnly with opt.atomic', function() {
        let long = `/d/${'a'.repeat(300)}`
        assert.equal(core(long, {}), 'invalid fp: file name too long')
        assert.equal(core(long, { atomic: true }), '') //注入之fs自行回報長度; 記憶體fs沒有上限, 實寫亦成功
        assert.equal(core('/d/a.txt', { atomic: true, chkReadOnly: true }), '')
    })

    //一段之上限為255個UTF-16碼元(NTFS); 上層資料夾之名稱過長者建立不了, 不論其在根之下第幾層
    it('should refuse a parent folder name that is too long for Windows, also right under the root', function() {
        let kw = makeMemFs(path.win32, { dirs: ['C:\\d'] })
        let chk = (fp) => chkCore(fp, 'fp', { atomic: true, fs: kw.fs, path: path.win32 })
        for (let up of ['C:\\', 'C:\\d\\', 'C:\\d\\e\\']) {
            assert.equal(chk(`${up}${'a'.repeat(255)}\\x.txt`), '', up)
            assert.equal(chk(`${up}${'a'.repeat(256)}\\x.txt`), 'invalid fp: must be under a folder', up)
            assert.equal(chk(`${up}${'a'.repeat(256)}\\b\\x.txt`), 'invalid fp: must be under a folder', up)
        }
    })

    it('should give the same text checks as the write, before asking for fs and path', function() {
        for (let v of [undefined, null, 1, {}, [], '', 'a\0b', 'a/', 'a\\', '.', '..', '/', '\\\\.\\NUL']) {
            let e = wTextCore(v, 'x', { fs: m.fs, path: path.posix }).error
            assert.equal(typeof e, 'string', String(v))
            assert.equal(chkCore(v, 'fp', { atomic: true }), e, String(v))
        }
        assert.throws(() => chkCore('/d/a.txt', 'fp', { atomic: true }), { message: 'invalid opt.fs: must be an object providing statSync, lstatSync' })
    })

    //P1之平台語意依注入之path: posix之上層段含Windows不允許之字元者可, 與執行平台無關
    it('should use the platform of the injected path for the characters of the parents', function() {
        let k = makeMemFs(path.posix, { dirs: ['/d/a?b:c'] })
        assert.equal(chkCore('/d/a?b:c/x.txt', 'fp', { fs: k.fs, path: path.posix }), '')
        let kw = makeMemFs(path.win32, { dirs: ['C:\\d'] })
        assert.equal(chkCore('C:\\d\\a?b\\x.txt', 'fp', { fs: kw.fs, path: path.win32 }), 'invalid fp: must not contain a parent folder name with control characters or <>:"|?*')
    })

})


describe('fsChkFileTarget and the atomic write use one implementation (R-FS-TARGET-01)', function() {

    it('should import the checks from _fsWriteAtomic and define none of them again', function() {
        let code = fs.readFileSync(path.join(fdSrc, 'fsChkFileTargetCore.mjs'), 'utf8')
        let flow = fs.readFileSync(path.join(fdSrc, '_fsWriteAtomic.mjs'), 'utf8')
        assert.match(code, /import \{ fpMsgOf, resolveTar, parentErrOf \} from '\.\/_fsWriteAtomic\.mjs'/)
        for (let n of ['fpMsgOf', 'resolveTar', 'parentErrOf']) {
            let count = (s, re) => (s.match(re) || []).length
            assert.equal(count(flow, new RegExp(`^function ${n}\\(`, 'gm')), 1, n)
            //寫入流程呼叫一次
            assert.equal(count(flow, new RegExp(`= ${n}\\(`, 'g')), 1, `write: ${n}`)
            //  檢測之resolveTar另有一次: 將建立上層資料夾者, 目標之種類以化簡後之寫法再判一次(規則10), 仍為同一實作
            assert.equal(count(code, new RegExp(`[=?:] ${n}\\(`, 'g')), n === 'resolveTar' ? 2 : 1, `check: ${n}`)
            assert.ok(!code.includes(`function ${n}(`), n)
        }
    })

})
