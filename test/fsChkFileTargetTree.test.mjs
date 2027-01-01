import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'


//規格(R-FS-TARGET-01規則10): 路徑含重複之分隔字元、'.'、'..', 且各段混有不存在者、檔案、資料夾與連結時, 檢測與實際寫入之結果仍一致(寫入時建立上層資料夾)
//  opt.atomic為true者與fsWriteTextAtomic之成敗與錯誤碼逐一相同; 未給者與fsWriteText之成敗相同, 惟最末段為跟進不到之連結者不論能否寫入一律拒收(規則2)
//WSEMI_CHKTARGET_SRC可指定src資料夾(供改前版驗證)
let __dirname = path.dirname(fileURLToPath(import.meta.url))
let fdSrc = process.env.WSEMI_CHKTARGET_SRC || path.resolve(__dirname, '../src')
let load = async (n) => (await import(pathToFileURL(path.join(fdSrc, `${n}.mjs`)).href)).default
let chk = await load('fsChkFileTarget')
let chkCore = await load('fsChkFileTargetCore')
let writeAtomic = await load('fsWriteTextAtomic')
let writeText = await load('fsWriteText')

let isWin = process.platform === 'win32'
let F = 'invalid fp: must be a file or not exist'
let U = 'invalid fp: must be under a folder'
let P = 'invalid fp: must be a file path'


//rng, 固定種子之亂數(線性同餘), 失敗時可重現
let rng = (seed) => {
    let s = seed
    let next = () => {
        s = (s * 1664525 + 1013904223) % 4294967296
        return s / 4294967296
    }
    return { next, pick: (vs) => vs[Math.floor(next() * vs.length)] }
}


//codeOf, 寫入結果: 成功'ok', Error為其code, 說明字串(字面不合)為null
let codeOf = (r) => (r.error === undefined ? 'ok' : (typeof r.error === 'string' ? null : r.error.code))


describe('fsChkFileTarget with paths of mixed segments (R-FS-TARGET-01)', function() {
    this.timeout(120000)

    let root = path.join(__dirname, '_tmp', 'fsChkFileTargetTree')
    let base = `${root.split(path.sep).join('/')}/t/a1/a2/a3` //'..'至多3段, 不離開t

    //build, 重建資料夾樹: 資料夾d、d/s, 檔案f、d/f、上層之f, 目錄連結l(→d)、d/ls(→d/s); 非Windows另有檔案連結lf(→f)、懸空g、循環o
    let build = () => {
        removeSandbox(path.join(root, 't'))
        fs.mkdirSync(`${base}/d/s`, { recursive: true })
        fs.writeFileSync(`${base}/f`, 'F')
        fs.writeFileSync(`${base}/d/f`, 'DF')
        fs.writeFileSync(`${base}/../f`, 'UF')
        makeLink(`${base}/d`, `${base}/l`)
        makeLink(`${base}/d/s`, `${base}/d/ls`)
        if (!isWin) {
            fs.symlinkSync('f', `${base}/lf`)
            fs.symlinkSync('none', `${base}/g`)
            fs.symlinkSync('o', `${base}/o`)
        }
    }

    before(function() {
        removeSandbox(root)
        fs.mkdirSync(root, { recursive: true })
    })

    after(function() {
        removeSandbox(root)
    })

    //gen, 隨機路徑: 1至5段後接檔名, 分隔字元可重複
    let gen = ({ next, pick }) => {
        let links = isWin ? [] : ['lf', 'g', 'o']
        let n = 1 + Math.floor(next() * 5)
        let ups = 0
        let r = ''
        for (let i = 0; i < n; i++) {
            let s = pick(['d', 's', 'f', 'l', 'ls', 'n', 'n2', 'n', 'f', '..', '..', '..', '.', ...links])
            if (s === '..' && ++ups > 3) {
                s = 'n'
            }
            r += s + pick(['/', '/', '/', '//', '///'])
        }
        return r + pick(['x.log', 'x.log', 'x.log', 'f', 'd', 's', 'l', ...links.slice(0, 2)])
    }

    //isLost, 最末段為跟進不到之連結(懸空、循環); 先同寫入時建立上層資料夾, 否則'不存在/../g'查不到g
    let isLost = (fp) => {
        try {
            fs.mkdirSync(path.dirname(fp), { recursive: true })
        }
        catch (err) {}
        try {
            if (!fs.lstatSync(fp).isSymbolicLink()) {
                return false
            }
        }
        catch (err) {
            return false
        }
        return !fs.existsSync(fp)
    }

    it(`should agree with the atomic write and the direct write on a random folder tree (${isWin ? 250 : 1500} paths each)`, function() {
        let r = rng(20261231)
        let count = { atomicOk: 0, atomicNo: 0, directOk: 0, directNo: 0, lost: 0 }
        for (let i = 0; i < (isWin ? 250 : 1500); i++) {
            let rel = gen(r)
            let fp = `${base}/${rel}`
            let opt = { followLink: r.next() < 0.3, createParent: r.next() < 0.8 }

            build()
            let d = chk(fp, 'fp', { ...opt, atomic: true, returnDetail: true })
            let w = codeOf(writeAtomic(fp, 'x', { ...opt, retries: 0 }))
            assert.equal(d.ok ? 'ok' : d.code, w, `atomic ${rel} ${JSON.stringify(opt)} ${d.msg}`)
            count[d.ok ? 'atomicOk' : 'atomicNo']++

            build()
            let msg = chk(fp, 'fp')
            if (isLost(fp)) {
                assert.notEqual(msg, '', `direct ${rel}`)
                count.lost++
                continue
            }
            build() //isLost已建立上層資料夾, 重建後才驗寫入
            let ok = codeOf(writeText(fp, 'x')) === 'ok'
            assert.equal(msg === '', ok, `direct ${rel} ${msg}`)
            count[ok ? 'directOk' : 'directNo']++
        }
        //前提: 兩種結果皆有足夠案數, 否則恆回同一結果者亦通過
        for (let k of ['atomicOk', 'atomicNo', 'directOk', 'directNo']) {
            assert.ok(count[k] > 30, `${k} ${count[k]}`)
        }
    })

    //固定案: 記憶體fs而路徑由左而右逐段解析(posix之作業系統): '..'之前之段不存在者ENOENT、為檔案者ENOTDIR, 以分隔字元結尾者須為資料夾; 與執行平台無關. cwd為相對路徑之起點, 空字串不存在
    let mem = (cwd = '/') => {
        let m = makeMemFs(path.posix, { files: { '/r/f': 'F', '/r/d/f': 'DF', '/q/x/f2': 'Q' }, dirs: ['/r/d/s', '/q/x/y'], links: { '/r/lnk': '/q/x/y', '/r/bad': '/r/nowhere' } })
        let dirOf = (p) => {
            if (!m.fs.statSync(p).isDirectory()) {
                throw Object.assign(new Error('ENOTDIR'), { code: 'ENOTDIR' })
            }
            return m.fs.realpathSync(p)
        }
        let phys = (p) => {
            if (p === '') {
                throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
            }
            let segs = p.split('/').filter((s) => s !== '' && s !== '.')
            let last = p.endsWith('/') ? segs.length : segs.length - 1
            return segs.reduce((cur, s, i) => (s === '..' ? path.posix.dirname(cur) : (i < last ? dirOf(path.posix.join(cur, s)) : path.posix.join(cur, s))), p.startsWith('/') ? '/' : cwd)
        }
        return Object.fromEntries(Object.entries(m.fs).map(([k, f]) => [k, ['statSync', 'lstatSync', 'realpathSync', 'readlinkSync'].includes(k) ? (p, ...a) => f(phys(p), ...a) : f]))
    }

    let rows = [
        //路徑, 未給opt.atomic者之訊息, opt.atomic為true者之code(null為可寫入), 說明
        ['/r/f//x.log', U, 'ENOTDIR', 'a file followed by repeated separators'],
        ['/r//f///x.log', U, 'ENOTDIR', 'a file between repeated separators'],
        ['/r/d//n///x.log', '', null, 'a missing folder between repeated separators'],
        ['/r/none/../f/x.log', U, 'ENOTDIR', `a file after 'missing/..'`],
        ['/none/../r/f/x.log', U, 'ENOTDIR', `a file after 'missing/..' at the start`],
        ['/r/none/../d', F, 'EISDIR', `a folder after 'missing/..'`],
        ['/r/none/../f', '', null, `a file after 'missing/..'`],
        ['/r/none/../n/x.log', '', null, `a missing folder after 'missing/..'`],
        ['/r/none/n2/../../d/x.log', '', null, `two missing parts removed by two '..'`],
        ['/r/none/../none', F, 'EISDIR', 'the part that is created first, as the last part'],
        ['/r/f/../x.log', U, 'ENOTDIR', `a file before '..'`],
        ['/r/none/../x:y.', P, null, `a name that only Windows does not allow, after 'missing/..'`], //未給opt.atomic者於各平台皆拒收(chkPath之opt.file)
        ['/r/bad/../x.log', U, 'ENOENT', `a link to a missing target before '..'`],
        ['/r/lnk/../f2', '', null, `a file next to the target of a link before '..'`],
        ['/r/lnk/../d', '', null, `a missing name next to the target of a link before '..'`],
        ['/r/lnk/../y', F, 'EISDIR', `a folder next to the target of a link before '..'`],
        ['/r/none/../lnk/../y', F, 'EISDIR', `'missing/..' followed by a link and '..'`],
    ]
    //規格: R-FS-TARGET-01規則7、10: 唯讀之判定與種類之判定看同一處(寫入時'missing/..'之missing先被建立, 其後為既存之唯讀檔)
    it(`posix: opt.chkReadOnly finds a read-only file after 'missing/..'`, function() {
        let fs0 = mem()
        let chk = (p, mode) => chkCore(p, 'fp', {
            path: path.posix,
            chkReadOnly: true,
            fs: { ...fs0, statSync: (...a) => Object.assign(fs0.statSync(...a), { mode }) },
        })
        let RO = 'invalid fp: must not be read-only'
        for (let p of ['/r/f', '/r/none/../f', '/r/none/n2/../../f', '/r//none/.././f']) {
            assert.deepEqual([p, chk(p, 0o100444), chk(p, 0o100644)], [p, RO, ''])
        }
        assert.equal(chk('/r/none/../n', 0o100444), '') //不存在者不是唯讀
    })

    for (let [p, msg, code, label] of rows) {
        it(`posix: ${label} (${p})`, function() {
            let o = { fs: mem(), path: path.posix }
            assert.equal(chkCore(p, 'fp', o), msg)
            let d = chkCore(p, 'fpOut', { ...o, atomic: true, returnDetail: true })
            assert.deepEqual([d.ok, d.code, d.msg], [code === null, code, code === null ? '' : msg.replace('fp', 'fpOut')])
            if (d.ok) {
                assert.equal(d.path, p) //回傳之路徑仍為所給之寫法
            }
        })
    }

    it(`posix: a relative path that starts with '..' keeps it`, function() {
        let o = { fs: mem('/r/d/s'), path: path.posix }
        assert.equal(chkCore('../f//x.log', 'fp', o), U) // /r/d/f為檔案
        assert.equal(chkCore('../f//x.log', 'fp', { ...o, atomic: true, returnDetail: true }).code, 'ENOTDIR')
        assert.equal(chkCore('../../d//x.log', 'fp', o), '') // /r/d
        assert.equal(chkCore('../../none/../f//x.log', 'fp', o), U) // /r/f為檔案
        assert.equal(chkCore('../none/../none', 'fp', o), F) //照留之'..'之後, 「不存在之段/..」仍消去
    })

    it(`posix: opt.createParent false should not remove 'missing/..'`, function() {
        let o = { fs: mem(), path: path.posix, atomic: true, returnDetail: true, createParent: false }
        assert.deepEqual(chkCore('/r/none/../f', 'fp', o).code, 'ENOENT')
        assert.equal(chkCore('/r/d/../f', 'fp', o).ok, true)
    })

    it(`Windows: 'missing/..' and repeated separators are removed by the system, as before`, function() {
        let m = makeMemFs(path.win32, { files: { 'C:/r/f': 'F' }, dirs: ['C:/r/d'] })
        let o = { fs: m.fs, path: path.win32 }
        assert.equal(chkCore('C:/r/none/../f', 'fp', o), '')
        assert.equal(chkCore('C:/r/none/../d', 'fp', o), F)
        assert.equal(chkCore('C:/r/none/../f/x.log', 'fp', o), U)
        assert.equal(chkCore('C:/r//f//x.log', 'fp', o), U)
        //系統先依字面消去, 該段不會先被建立, 故最末段與其同名者可寫入(posix為資料夾而不可)
        assert.equal(chkCore('C:/r/none/../none', 'fp', o), '')
        assert.equal(chkCore('C:/r/none/../none', 'fp', { ...o, atomic: true }), '')
    })

})
