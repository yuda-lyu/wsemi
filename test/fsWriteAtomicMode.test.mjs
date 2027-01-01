import fs from 'fs'
import assert from 'assert'
import { fileURLToPath } from 'url'
import path, { dirname, join } from 'path'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteBufferAtomic from '../src/fsWriteBufferAtomic.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsWriteBufferAtomicCore from '../src/fsWriteBufferAtomicCore.mjs'
import { makeLink } from './tools/linkSandbox.mjs'


//原子寫入取代既有一般檔時沿用其權限位元(R-FS-ATOMIC-05)
//  真實檔案系統之案例只於非Windows執行(Windows之mode只反映唯讀屬性); 以path.posix與記錄呼叫之fs替身驗分支之案例於各平台皆執行


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'fsWriteAtomicMode') //測試夾具, after刪除
let isWin = process.platform === 'win32'

let nCase = 0
let newDir = () => {
    nCase++
    let d = join(fdFix, `c${nCase}`)
    fs.mkdirSync(d, { recursive: true })
    return d
}

//四個對外寫入函數, 各以同一組案例驗(Core須注入fs與path)
let WRITERS = [
    ['fsWriteTextAtomic', (fp, opt) => fsWriteTextAtomic(fp, 'new', opt)],
    ['fsWriteTextAtomicCore', (fp, opt) => fsWriteTextAtomicCore(fp, 'new', { fs, path, ...opt })],
    ['fsWriteBufferAtomic', (fp, opt) => fsWriteBufferAtomic(fp, new Uint8Array([110, 101, 119]), opt)],
    ['fsWriteBufferAtomicCore', (fp, opt) => fsWriteBufferAtomicCore(fp, new Uint8Array([110, 101, 119]), { fs, path, ...opt })],
]

let modeOf = (fp) => (fs.statSync(fp).mode & 0o7777).toString(8)

let mkFile = (d, name, mode) => {
    let fp = join(d, name)
    fs.writeFileSync(fp, 'old')
    fs.chmodSync(fp, mode)
    return fp
}

let fail = (code) => {
    throw Object.assign(new Error(code), { code })
}

//spyFs, 記錄暫存檔之建立、設定權限與就位之呼叫(constants固定含O_NOFOLLOW等旗標, Windows之fs.constants無之);
//  目標檔fpTar之lstat回報之mode改為modeTar(使各平台皆能驗非Windows之分支; null者回傳不帶mode之一般檔狀態), 暫存檔描述子之fstat回報之mode改為modeTmp(模擬umask拿掉位元; undefined者不改);
//  hooks[方法名](orig, args)可改寫行為
let CONSTANTS = { O_RDONLY: 0, O_WRONLY: 1, O_NOFOLLOW: fs.constants.O_NOFOLLOW || 0 }
let spyFs = (fpTar, modeTar, modeTmp, hooks = {}) => {
    let calls = []
    let f = { ...fs, constants: CONSTANTS }
    f.lstatSync = (p, o) => {
        let run = (q) => {
            let s = fs.lstatSync(q, o)
            if (q === fpTar) {
                if (modeTar === null) {
                    return { isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false, dev: s.dev, ino: s.ino, nlink: 1 }
                }
                s.mode = modeTar
            }
            return s
        }
        return hooks.lstatSync ? hooks.lstatSync(run, [p, o]) : run(p)
    }
    let fstat = (...a) => {
        let s = fs.fstatSync(...a)
        if (modeTmp !== undefined) {
            s.mode = BigInt(modeTmp)
        }
        return s
    }
    let origs = { openSync: fs.openSync, fstatSync: fstat, fchmodSync: fs.fchmodSync, writeFileSync: fs.writeFileSync, closeSync: fs.closeSync, renameSync: fs.renameSync, unlinkSync: fs.unlinkSync }
    for (let k of Object.keys(origs)) {
        f[k] = (...a) => {
            calls.push([k, ...a])
            return hooks[k] ? hooks[k](origs[k], a) : origs[k](...a)
        }
    }
    return { fs: f, calls }
}
let names = (calls) => calls.map((c) => c[0])


describe(`fsWriteAtomic mode`, function() {

    let umask0 = null

    this.timeout(120000)

    before(function() {
        fs.rmSync(fdFix, { recursive: true, force: true })
        fs.mkdirSync(fdFix, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdFix, { recursive: true, force: true })
    })

    describe(`真實檔案系統(非Windows)`, function() {

        before(function() {
            if (isWin) {
                this.skip()
            }
        })

        afterEach(function() {
            if (umask0 !== null) {
                process.umask(umask0)
                umask0 = null
            }
        })

        for (let [fn, write] of WRITERS) {
            for (let um of [0o077, 0o022, 0o000]) {
                for (let mode of [0o600, 0o640, 0o755, 0o444, 0o200, 0o000, 0o777]) {
                    it(`${fn}: should keep mode ${mode.toString(8)} of the replaced file under umask ${um.toString(8)}`, function() {
                        let d = newDir()
                        let fp = mkFile(d, 'a.txt', mode)
                        let ino = fs.statSync(fp).ino
                        umask0 = process.umask(um)
                        let r = write(fp)
                        assert.strict.deepStrictEqual(r, { success: fp })
                        assert.strict.deepStrictEqual(modeOf(fp), mode.toString(8))
                        assert.strict.notStrictEqual(fs.statSync(fp).ino, ino) //確實以新檔取代
                        fs.chmodSync(fp, 0o600)
                        assert.strict.deepStrictEqual(fs.readFileSync(fp, 'utf8'), 'new')
                    })
                }
            }

            it(`${fn}: should create a new file with the default mode (0666 without the umask bits)`, function() {
                let d = newDir()
                for (let um of [0o077, 0o022, 0o000]) {
                    let fp = join(d, `n${um}.txt`)
                    umask0 = process.umask(um)
                    assert.strict.deepStrictEqual(write(fp), { success: fp })
                    assert.strict.deepStrictEqual(modeOf(fp), (0o666 & ~um).toString(8))
                    process.umask(umask0)
                    umask0 = null
                }
            })

            it(`${fn}: should not carry setuid, setgid and sticky over to the new file`, function() {
                let d = newDir()
                for (let [before, after] of [[0o4755, '755'], [0o2750, '750'], [0o1644, '644'], [0o7777, '777']]) {
                    let fp = mkFile(d, `s${before}.txt`, before)
                    assert.strict.deepStrictEqual(modeOf(fp), before.toString(8)) //前提: 特殊位元確已設定
                    assert.strict.deepStrictEqual(write(fp), { success: fp })
                    assert.strict.deepStrictEqual(modeOf(fp), after)
                }
            })

            it(`${fn}: with opt.followLink should keep the mode of the file the link points to, and a dangling link creates that file with the default mode`, function() {
                let d = newDir()
                let fpReal = mkFile(d, 'real.txt', 0o600)
                let fpLink = join(d, 'link.txt')
                makeLink(fpReal, fpLink, 'file')
                umask0 = process.umask(0o022)
                assert.strict.deepStrictEqual(write(fpLink, { followLink: true }), { success: fpLink })
                assert.ok(fs.lstatSync(fpLink).isSymbolicLink())
                assert.strict.deepStrictEqual(modeOf(fpReal), '600')
                assert.strict.deepStrictEqual(fs.readFileSync(fpReal, 'utf8'), 'new')

                let fpNone = join(d, 'none.txt')
                let fpDang = join(d, 'dangling.txt')
                makeLink(fpNone, fpDang, 'file')
                assert.strict.deepStrictEqual(write(fpDang, { followLink: true }), { success: fpDang })
                assert.ok(fs.lstatSync(fpDang).isSymbolicLink())
                assert.strict.deepStrictEqual(modeOf(fpNone), '644')
            })
        }

        //擁有者無讀寫位元(如0044)而umask拿掉位元者, 非root無從開啟暫存檔補回: 照常寫入且權限只會較窄
        for (let [fn, write] of WRITERS) {
            it(`${fn}: should write and never widen when the replaced file gives its owner neither read nor write`, function() {
                for (let mode of [0o044, 0o004]) {
                    let d = newDir()
                    let fp = mkFile(d, 'a.txt', mode)
                    umask0 = process.umask(0o077)
                    assert.strict.deepStrictEqual(write(fp), { success: fp })
                    process.umask(umask0)
                    umask0 = null
                    assert.strict.deepStrictEqual(fs.statSync(fp).mode & 0o777 & ~mode, 0)
                    fs.chmodSync(fp, 0o600)
                    assert.strict.deepStrictEqual(fs.readFileSync(fp, 'utf8'), 'new')
                }
            })
        }

        //暫存名於建立後被換成他檔之連結或硬連結: 補權限位元時不得改到他檔(umask 077使暫存檔少位元而進入補位元之步驟)
        for (let [fn, write] of [WRITERS[1], WRITERS[3]]) {
            for (let kind of ['symlink', 'hardlink']) {
                it(`${fn}: should not change the mode of another file when a ${kind} to it takes the temp name right after the write`, function() {
                    let d = newDir()
                    let fp = mkFile(d, 'a.txt', 0o644)
                    let victim = mkFile(d, 'victim.txt', 0o600)
                    let f = { ...fs }
                    f.writeFileSync = (p, data, o) => {
                        fs.writeFileSync(p, data, o)
                        fs.unlinkSync(p)
                        if (kind === 'symlink') {
                            fs.symlinkSync(victim, p)
                        }
                        else {
                            fs.linkSync(victim, p)
                        }
                    }
                    umask0 = process.umask(0o077)
                    write(fp, { fs: f, path })
                    assert.strict.deepStrictEqual(modeOf(victim), '600')
                    assert.strict.deepStrictEqual(fs.readFileSync(victim, 'utf8'), 'old')
                })
            }
        }

    })

    describe(`分支(各平台, path.posix與記錄呼叫之fs替身)`, function() {

        for (let [fn, write] of [WRITERS[1], WRITERS[3]]) {

            let wopt = fn.includes('Text') ? { encoding: 'utf8', flag: 'wx' } : { flag: 'wx' }
            let run = (modeTar, modeTmp, hooks) => {
                let d = newDir()
                let fp = mkFile(d, 'a.txt', 0o666)
                let { fs: f, calls } = spyFs(fp, modeTar, modeTmp, hooks)
                let r = write(fp, { fs: f, path: path.posix })
                return { d, fp, r, calls }
            }
            let wrote = ({ r, fp, d }, msg) => {
                assert.strict.deepStrictEqual(r, { success: fp }, msg)
                fs.chmodSync(fp, 0o600) //所沿用之權限可不含擁有者讀取位元
                assert.strict.deepStrictEqual(fs.readFileSync(fp, 'utf8'), 'new', msg)
                assert.strict.deepStrictEqual(fs.readdirSync(d), ['a.txt'], msg)
            }

            it(`${fn}: should create the temp file exclusively with the mode of the replaced file in the writing call (never wider)`, function() {
                for (let mode of [0o640, 0o755, 0o777]) {
                    let o = run(0o100000 | mode, 0o100000 | mode)
                    wrote(o, mode.toString(8))
                    assert.ok(o.calls[0][0] === 'writeFileSync' && o.calls[0][1].startsWith(`${o.fp}.`) && o.calls[0][1].endsWith('.tmp'), 'the temp file is written first')
                    assert.strict.deepStrictEqual(o.calls[0][3], { ...wopt, mode }, mode.toString(8))
                    assert.ok(!names(o.calls).includes('fchmodSync'), mode.toString(8)) //已有全部位元(含他人之執行位元)者不再設定
                }
            })

            it(`${fn}: should restore on the descriptor the bits the umask removed, opening the temp file without following links`, function() {
                for (let [modeTar, flag] of [[0o100640, CONSTANTS.O_RDONLY], [0o100400, CONSTANTS.O_RDONLY], [0o100244, CONSTANTS.O_WRONLY], [0o100200, CONSTANTS.O_WRONLY], [0o100201, CONSTANTS.O_WRONLY]]) {
                    let o = run(modeTar, 0o100000)
                    wrote(o, modeTar.toString(8))
                    assert.strict.deepStrictEqual(names(o.calls), ['writeFileSync', 'openSync', 'fstatSync', 'fchmodSync', 'closeSync', 'renameSync'])
                    let [wr, open, fstat, chmod, close] = o.calls
                    assert.strict.deepStrictEqual([open[1], open[2]], [wr[1], CONSTANTS.O_NOFOLLOW | flag])
                    assert.strict.deepStrictEqual([chmod[2], typeof chmod[1]], [modeTar & 0o777, 'number'])
                    assert.strict.deepStrictEqual([fstat[1], close[1]], [chmod[1], chmod[1]])
                }
            })

            it(`${fn}: should not set the mode again when the temp file already has it`, function() {
                let o = run(0o100640, 0o100640)
                wrote(o)
                assert.strict.deepStrictEqual(names(o.calls), ['writeFileSync', 'openSync', 'fstatSync', 'closeSync', 'renameSync'])
            })

            it(`${fn}: should still write when the mode cannot be set`, function() {
                for (let code of ['ENOTSUP', 'EPERM', 'ENOSYS']) {
                    let o = run(0o100640, 0o100600, { fchmodSync: () => fail(code) })
                    wrote(o, code)
                    assert.strict.deepStrictEqual(names(o.calls), ['writeFileSync', 'openSync', 'fstatSync', 'fchmodSync', 'closeSync', 'renameSync'])
                }
                let o = run(0o100640, 0o100600, { openSync: () => fail('ELOOP') })
                wrote(o, 'ELOOP')
                assert.strict.deepStrictEqual(names(o.calls), ['writeFileSync', 'openSync', 'renameSync'])
                let c = run(0o100640, 0o100600, {
                    closeSync: (orig, a) => {
                        orig(...a)
                        fail('EIO')
                    }
                })
                wrote(c, 'EIO')
            })

            it(`${fn}: should set the mode only on the file it created (same identity and a single name)`, function() {
                let other = run(0o100640, 0o100600, {
                    fstatSync: (orig, a) => {
                        let s = orig(...a)
                        s.ino += 1n
                        return s
                    }
                })
                wrote(other, 'another file')
                let linked = run(0o100640, 0o100600, {
                    fstatSync: (orig, a) => {
                        let s = orig(...a)
                        s.nlink = 2n
                        return s
                    }
                })
                wrote(linked, 'two names')
                for (let o of [other, linked]) {
                    assert.strict.deepStrictEqual(names(o.calls), ['writeFileSync', 'openSync', 'fstatSync', 'closeSync', 'renameSync'])
                }
            })

            it(`${fn}: should not open the temp file when its identity cannot be read, and write when its state cannot be read from the descriptor`, function() {
                let n = 0
                let noId = run(0o100640, 0o100600, {
                    lstatSync: (go, [p, o]) => {
                        if (p.endsWith('.tmp') && o && o.bigint) {
                            n++
                            if (n === 1) {
                                fail('EACCES')
                            }
                        }
                        return go(p)
                    }
                })
                wrote(noId, 'no identity')
                assert.strict.deepStrictEqual(names(noId.calls), ['writeFileSync', 'renameSync'])
                let noState = run(0o100640, 0o100600, { fstatSync: () => fail('EACCES') })
                wrote(noState, 'no state')
                assert.strict.deepStrictEqual(names(noState.calls), ['writeFileSync', 'openSync', 'fstatSync', 'closeSync', 'renameSync'])
            })

            it(`${fn}: with an injected fs lacking constants, openSync, fstatSync, fchmodSync or closeSync should still pass the mode when creating and write`, function() {
                for (let k of ['constants', 'openSync', 'fstatSync', 'fchmodSync', 'closeSync']) {
                    let d = newDir()
                    let fp = mkFile(d, 'a.txt', 0o666)
                    let { fs: f, calls } = spyFs(fp, 0o100750, 0o100700)
                    delete f[k]
                    assert.strict.deepStrictEqual(write(fp, { fs: f, path: path.posix }), { success: fp }, k)
                    assert.strict.deepStrictEqual(calls[0][3], { ...wopt, mode: 0o750 }, k)
                    assert.ok(!names(calls).includes('fchmodSync'), k)
                    assert.strict.deepStrictEqual(names(calls).filter((v) => v === 'openSync').length, names(calls).filter((v) => v === 'closeSync').length, k) //開啟者皆關閉
                }
            })

            it(`${fn}: should remove the temp file and keep the target when writing fails, without opening it`, function() {
                let o = run(0o100600, 0o100600, { writeFileSync: () => fail('ENOSPC') })
                assert.strict.deepStrictEqual(o.r.error.code, 'ENOSPC')
                assert.strict.deepStrictEqual(names(o.calls), ['writeFileSync'])
                assert.strict.deepStrictEqual(fs.readFileSync(o.fp, 'utf8'), 'old')
            })

            it(`${fn}: should keep the writing call unchanged for a new file, for a state without mode, and with path.win32`, function() {
                let d = newDir()
                let cases = [
                    ['new', join(d, 'new.txt'), 0o100600, path.posix],
                    ['nomode', mkFile(d, 'nomode.txt', 0o666), null, path.posix],
                    ['win32', mkFile(d, 'win.txt', 0o666), 0o100600, path.win32],
                ]
                for (let [nm, fp, mode, p] of cases) {
                    let { fs: f, calls } = spyFs(fp, mode, 0o100000)
                    assert.strict.deepStrictEqual(write(fp, { fs: f, path: p }), { success: fp }, nm)
                    assert.strict.deepStrictEqual(names(calls), ['writeFileSync', 'renameSync'], nm)
                    assert.strict.deepStrictEqual(calls[0][3], wopt, nm)
                }
            })

            it(`${fn}: without opt.path should keep the mode by the platform it runs on`, function() {
                let d = newDir()
                let fp = mkFile(d, 'a.txt', 0o666)
                let { fs: f, calls } = spyFs(fp, 0o100640, 0o100640)
                assert.strict.deepStrictEqual(write(fp, { fs: f, path: undefined }), { success: fp })
                assert.strict.deepStrictEqual(calls[0][3], isWin ? wopt : { ...wopt, mode: 0o640 })
                assert.strict.deepStrictEqual(names(calls).includes('openSync'), !isWin)
            })

            it(`${fn}: should not take the mode of a target that is no longer a regular file when it is read for the mode`, function() {
                let n = 0
                let d = newDir()
                let fp = mkFile(d, 'a.txt', 0o666)
                let { fs: f, calls } = spyFs(fp, 0o100600, 0o100000, {
                    lstatSync: (go, [p]) => {
                        if (p === fp) {
                            n++
                            if (n === 2) {
                                return fs.lstatSync(d)
                            }
                        }
                        return go(p)
                    },
                })
                assert.strict.deepStrictEqual(write(fp, { fs: f, path: path.posix }), { success: fp })
                assert.strict.deepStrictEqual(names(calls), ['writeFileSync', 'renameSync'])
                assert.strict.deepStrictEqual(calls[0][3], wopt)
            })

            it(`${fn}: should report the error and write nothing when the state of the target cannot be read again`, function() {
                let n = 0
                let d = newDir()
                let fp = mkFile(d, 'a.txt', 0o666)
                let { fs: f, calls } = spyFs(fp, 0o100600, undefined, {
                    lstatSync: (go, [p]) => {
                        if (p === fp) {
                            n++
                            if (n === 2) {
                                fail('EACCES')
                            }
                        }
                        return go(p)
                    },
                })
                let r = write(fp, { fs: f, path: path.posix })
                assert.strict.deepStrictEqual(r.error.code, 'EACCES')
                assert.strict.deepStrictEqual(names(calls), [])
                assert.strict.deepStrictEqual(fs.readFileSync(fp, 'utf8'), 'old')
            })

        }

    })

})
