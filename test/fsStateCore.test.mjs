import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import vm from 'vm'
import fsErrMsg, * as em from '../src/_fsErrMsg.mjs'
import toResultError, * as tre from '../src/_toResultError.mjs'
import { fsDiagCtx, toResultErrorDiag, withCause } from '../src/_fsDiag.mjs'
import * as lk from '../src/_fsLink.mjs'
import * as sf from '../src/_fsSafe.mjs'
import * as pr from '../src/_pathRealOf.mjs'
import * as rec from '../src/_fsRecord.mjs'
import { errShape, stateShape, sysShape } from './tools/fsErrExpect.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'


//檔案函數之狀態判定與錯誤形狀之共用內部函數(規則R-FS-STATE-01、R-FS-STATEERR-01): _fsErrMsg、_toResultError、_fsLink、_fsSafe、_pathRealOf、_fsRecord
//  種類判定以替身fs驗(路徑一律為Windows寫法, 與執行測試之平台無關); chkRecordFolder用實體檔案系統, 夾具在test/_tmp/fsStateCore之下
let fdBase = path.resolve('./test/_tmp/fsStateCore')


//sysErr, 帶路徑之Node原生錯誤之仿製
let sysErr = (code, p = 'C:\\secret\\x') => Object.assign(new Error(`${code}: some text, lstat '${p}'`), { code, path: p, syscall: 'lstat' })


//statOf, 狀態物件之替身: k為'dir'、'file'、'link'、'other'
let statOf = (k, more = {}) => ({ isDirectory: () => k === 'dir', isFile: () => k === 'file', isSymbolicLink: () => k === 'link', nlink: 1, ino: 5, dev: 1, ...more })


//stub, 替身fs: 各鍵為依序取用之結果(陣列, 用盡則重複末項)或單一結果; 結果為Error者拋出, 字串者依statOf轉狀態(real之字串照回), 其餘照回
//  calls記錄各方法之呼叫次數
let stub = ({ lstat = 'dir', stat = 'dir', real = null, list = [] } = {}) => {
    let calls = { lstat: 0, stat: 0, real: 0, list: 0 }
    let pick = (name, v) => {
        let n = calls[name]++
        let r = Array.isArray(v) ? v[Math.min(n, v.length - 1)] : v
        if (r instanceof Error) {
            throw r
        }
        return r
    }
    let toStat = (r) => (typeof r === 'string' ? statOf(r) : r)
    let o = {
        lstatSync: () => toStat(pick('lstat', lstat)),
        statSync: () => toStat(pick('stat', stat)),
        realpathSync: (p) => {
            let r = pick('real', real)
            return r === null ? p : r
        },
        readdirSync: () => {
            pick('list', null)
            return list
        },
    }
    return { fs: o, calls }
}


//CODES, 讀不到狀態之代表錯誤碼(ENOENT、ENOTDIR以外)
let CODES = ['EPERM', 'EACCES', 'EBUSY', 'EMFILE', 'UNKNOWN', 'ELOOP', 'ENAMETOOLONG']


//thrown, 執行fun並回傳其拋出值, 未拋者回{ returned }
let thrown = (fun) => {
    try {
        return { returned: fun() }
    }
    catch (err) {
        return err
    }
}


describe(`fsStateCore`, function() {

    describe(`_fsErrMsg: 狀態不合與改碼之錯誤(R-FS-STATEERR-01)`, function() {

        it(`fsStateErr: an Error with the given message and an own code; isStateErr is true only for errors made by fsStateErr or fsPlainErr`, function() {
            let e = em.fsStateErr('invalid fp: must be an existing file', 'ENOENT')
            assert.deepEqual(errShape(e), stateShape('invalid fp: must be an existing file', 'ENOENT'))
            assert.equal(Object.hasOwn(e, 'code'), true)
            assert.equal(em.isStateErr(e), true)
            assert.equal(em.isStateErr(em.fsPlainErr('m')), true)
            //不以形狀判別: 同訊息同code之其他Error、原始值、null皆否; 已撤銷之Proxy不拋錯
            let p = Proxy.revocable({}, {})
            p.revoke()
            for (let v of [Object.assign(new Error(e.message), { code: 'ENOENT' }), e.message, null, undefined, 5, {}, p.proxy, em.fsErrAs(e, 'EINVAL')]) {
                assert.equal(em.isStateErr(v), false)
            }
        })

        it(`a state error is not a system error: fsErrCode is null, fsErrSan and toResultError return the very object, no diagnostics and no cause`, function() {
            let e = em.fsStateErr('m', 'ENOTDIR')
            assert.equal(em.fsErrCode(e), null)
            assert.equal(em.fsErrSan(e), e)
            assert.equal(toResultError(e), e)
            let logs = []
            let dctx = fsDiagCtx({ funLog: (...a) => logs.push(a) }, 'fsX', 'do x')
            let res = withCause({ error: toResultErrorDiag(e, dctx) })
            assert.equal(res.error, e)
            assert.equal('cause' in res, false)
            assert.equal(logs.length, 0)
            //對照: 同一出口收到系統錯誤者出一則診斷並附cause
            let s = sysErr('ENOTDIR')
            let res2 = withCause({ error: toResultErrorDiag(s, dctx) })
            assert.deepEqual([errShape(res2.error), res2.cause === s, logs.length], [sysShape('ENOTDIR'), true, 1])
        })

        it(`the text of a state error is its message in every string channel (fsErrMsg, fsErrMsgNet: no 'Error: ' prefix, no code), and fsErrCause keeps the message and the code`, function() {
            let e = em.fsStateErr('invalid fp: must be an existing file', 'EISDIR')
            assert.equal(fsErrMsg(e), e.message)
            assert.equal(em.fsErrMsgNet(e), e.message)
            let c = em.fsErrCause(e)
            assert.notEqual(c, e)
            assert.deepEqual(errShape(c), stateShape(e.message, 'EISDIR'))
            //無code之固定訊息Error(fsPlainErr): 同文字, 不設code
            let q = em.fsPlainErr('invalid fp: must be a file path')
            assert.equal(em.fsErrMsgNet(q), q.message)
            assert.deepEqual(errShape(em.fsErrCause(q)), ['Error', q.message, null])
            //對照(不變): 原生錯誤與一般Error
            assert.equal(em.fsErrMsgNet(sysErr('EPERM')), 'operation failed (code EPERM)')
            assert.deepEqual(errShape(em.fsErrCause(sysErr('EPERM'))), sysShape('EPERM'))
            assert.equal(em.fsErrMsgNet(new TypeError('fetch failed')), 'TypeError: fetch failed')
        })

        it(`fsErrAs: the public code replaces the system code, while the diagnostics and the cause still give the innermost original error`, function() {
            let s = sysErr('EEXIST')
            for (let inner of [s, em.fsErrSan(s), em.fsErrAs(s, 'EINVAL')]) { //內層已淨化或已改碼者接回最內層之原錯誤
                let e = em.fsErrAs(inner, 'ENOTDIR')
                assert.deepEqual(errShape(e), sysShape('ENOTDIR'))
                assert.equal(em.fsErrOrig(e), s)
                let logs = []
                let res = withCause({ error: toResultErrorDiag(e, fsDiagCtx({ funLog: (label, safe) => logs.push(safe.errCode) }, 'fsX', 'do x')) })
                assert.deepEqual(errShape(res.error), sysShape('ENOTDIR'))
                assert.equal(res.cause, s)
                assert.deepEqual(logs, ['EEXIST'])
            }
            assert.equal(JSON.stringify(em.fsErrAs(s, 'ENOTDIR')).includes('secret'), false)
        })

    })

    describe(`_toResultError: fsErrRej(R-FS-STATEERR-01)`, function() {

        it(`gives the string of an error without code made by fsPlainErr, and otherwise the same value as toResultError`, function() {
            assert.equal(tre.fsErrRej(em.fsPlainErr('invalid opt.fs: must be an object')), 'invalid opt.fs: must be an object')
            let e = em.fsStateErr('m', 'ENOENT')
            assert.equal(tre.fsErrRej(e), e)
            assert.deepEqual(errShape(tre.fsErrRej(sysErr('EBUSY'))), sysShape('EBUSY'))
            let own = new Error('own')
            assert.equal(tre.fsErrRej(own), own)
            for (let [v, s] of [['text', 'text'], ['', 'unknown error'], [null, 'null'], [undefined, 'undefined'], [{ message: 42 }, '[object Object]']]) {
                assert.equal(tre.fsErrRej(v), s)
            }
            //跨realm之Error同為Error
            let far = vm.runInNewContext(`Object.assign(new Error('EPERM: x'), { code: 'EPERM' })`)
            assert.deepEqual(errShape(tre.fsErrRej(far)), sysShape('EPERM'))
        })

    })

    describe(`_fsLink: dirKind(R-FS-STATE-01)`, function() {

        let D = 'C:\\w\\d'

        it(`'dir' at its own place, 'link' when it is really elsewhere, without another lstat`, function() {
            let a = stub()
            assert.equal(lk.dirKind(D, a), 'dir')
            let b = stub({ real: ['C:\\other\\d', 'C:\\w'] })
            assert.equal(lk.dirKind(D, b), 'link')
            assert.deepEqual([a.calls.lstat, b.calls.lstat], [0, 0])
        })

        it(`an error of the check (realpath, readdir) is thrown as is, not reported as a link`, function() {
            for (let code of CODES) {
                let err = sysErr(code)
                let a = stub({ real: err })
                assert.equal(thrown(() => lk.dirKind(D, a)), err, code)
                assert.equal(a.calls.lstat, 0)
            }
            //列舉上層出錯(實際路徑之最末段與名稱不同者才列舉)
            let e = sysErr('EACCES')
            let b = stub({ real: ['C:\\w\\e', 'C:\\w'] })
            b.fs.readdirSync = () => {
                throw e
            }
            assert.equal(thrown(() => lk.dirKind(D, b)), e)
            //無錯誤碼者(注入之realpathSync回傳非字串)原樣
            let c = thrown(() => lk.dirKind(D, stub({ real: 5 })))
            assert.deepEqual([c instanceof TypeError, c.message], [true, 'invalid realpathSync result: must be a string'])
        })

        it(`ENOENT, ENOTDIR, EISDIR of the check: lstat is read once more; 'none' when the folder is gone, otherwise code EINVAL with the original error registered`, function() {
            for (let code of ['ENOENT', 'ENOTDIR', 'EISDIR']) {
                let err = sysErr(code)
                let gone = stub({ real: err, lstat: sysErr('ENOENT') })
                assert.equal(lk.dirKind(D, gone), 'none', code)
                let here = stub({ real: err })
                let e = thrown(() => lk.dirKind(D, here))
                assert.deepEqual(errShape(e), sysShape('EINVAL'), code)
                assert.equal(em.fsErrOrig(e), err)
                assert.deepEqual([gone.calls.lstat, here.calls.lstat], [1, 1])
                //再取時讀不到者拋該錯誤
                let e2 = sysErr('EPERM')
                assert.equal(thrown(() => lk.dirKind(D, stub({ real: err, lstat: e2 }))), e2)
            }
        })

    })

    describe(`_fsLink: copyFileErr`, function() {

        let F = 'C:\\w\\t.txt'

        it(`EPERM and EACCES with a broken link as the target become ENOENT (original error registered); every other case returns the very error`, function() {
            for (let code of ['EPERM', 'EACCES']) {
                let err = sysErr(code)
                let e = lk.copyFileErr(err, F, stub({ lstat: 'link', stat: sysErr('ENOENT') }))
                assert.deepEqual(errShape(e), sysShape('ENOENT'))
                assert.equal(em.fsErrOrig(e), err)
                for (let s of [
                    stub({ lstat: 'file' }),
                    stub({ lstat: 'dir' }),
                    stub({ lstat: sysErr('ENOENT') }),
                    stub({ lstat: 'link', stat: 'file' }), //指向既存項目
                    stub({ lstat: 'link', stat: sysErr('ELOOP') }), //互相指向: 狀態取不到
                    stub({ lstat: sysErr('EBUSY') }), //狀態取不到
                ]) {
                    assert.equal(lk.copyFileErr(err, F, s), err)
                }
            }
            for (let err of [sysErr('ENOSPC'), sysErr('EBUSY'), new Error('own'), 'text', null]) {
                let s = stub({ lstat: 'link', stat: sysErr('ENOENT') })
                assert.equal(lk.copyFileErr(err, F, s), err)
                assert.deepEqual([s.calls.lstat, s.calls.stat], [0, 0])
            }
        })

        it(`a Windows named pipe as the target: the state is not read`, function() {
            let err = sysErr('EPERM')
            let s = stub({ lstat: 'link', stat: sysErr('ENOENT') })
            assert.equal(lk.copyFileErr(err, '\\\\.\\pipe\\x', s), err)
            assert.deepEqual([s.calls.lstat, s.calls.stat], [0, 0])
        })

    })

    describe(`_fsLink: detachHardLink`, function() {

        let S = 'C:\\w\\s.txt'
        let T = 'C:\\w\\t.txt'

        it(`a folder, or a link to a folder, as the target throws a state error with code EISDIR; other targets are as before`, function() {
            for (let o of [{ lstat: 'dir' }, { lstat: 'link', stat: 'dir' }]) {
                let e = thrown(() => lk.detachHardLink(S, T, stub(o)))
                assert.deepEqual(errShape(e), sysShape('EISDIR'))
                assert.equal(em.isStateErr(e), true)
            }
            for (let o of [{ lstat: sysErr('ENOENT') }, { lstat: 'link', stat: 'file' }, { lstat: 'link', stat: sysErr('ENOENT') }]) {
                assert.equal(lk.detachHardLink(S, T, stub(o)), false)
            }
            let loop = sysErr('ELOOP')
            assert.equal(thrown(() => lk.detachHardLink(S, T, stub({ lstat: 'link', stat: loop }))), loop)
            let p = stub({ lstat: 'dir' })
            assert.equal(lk.detachHardLink(S, '\\\\.\\pipe\\x', p), false)
            assert.equal(p.calls.lstat, 0)
        })

        it(`a source that is no longer a file throws a state error (link EINVAL, folder EISDIR)`, function() {
            let hard = statOf('file', { nlink: 2 })
            for (let [k, msg, code] of [['link', 'invalid fpSrc: must not contain a link', 'EINVAL'], ['dir', 'invalid fpSrc: must be an existing file', 'EISDIR']]) {
                let src = statOf(k, { ino: 6 })
                let e = thrown(() => lk.detachHardLink(S, T, stub({ lstat: [hard, src] })))
                assert.deepEqual(errShape(e), stateShape(msg, code))
                assert.equal(em.isStateErr(e), true)
            }
        })

    })

    //規格: src/_fsLink.mjs之copyTarOf說明(R-FS-HARDLINK-01、R-FS-SYNC-ATOMIC-01規則3)
    describe(`_fsLink: copyTarOf`, function() {

        let S = 'C:\\w\\s.txt'
        let T = 'C:\\w\\t.txt'

        it(`readOnly is true only for a hard-linked target without any write permission; a target with one name has all flags false`, function() {
            let of = (more) => {
                let { same, hard, readOnly } = lk.copyTarOf(S, T, stub({ lstat: [statOf('file', more), statOf('file', { ino: 6 })] }))
                return [same, hard, readOnly]
            }
            let modes = [0o100444, 0o100555, 0o100644, 0o100464, 0o100446, 0o100666, undefined]
            assert.deepEqual(modes.map((mode) => of({ nlink: 2, mode })), [true, true, false, false, false, false, false].map((v) => [false, true, v]))
            assert.deepEqual(of({ nlink: 1, mode: 0o100444 }), [false, false, false])
            assert.deepEqual(of({ nlink: 2, ino: 6, mode: 0o100444 }), [true, false, false]) //目標即來源本身
        })

        it(`a Windows named pipe as the target: all flags are false and the state is not read`, function() {
            let p = stub({ lstat: 'dir' })
            assert.deepEqual(lk.copyTarOf(S, '\\\\.\\pipe\\x', p), { same: false, hard: false, readOnly: false, id: null })
            assert.equal(p.calls.lstat, 0)
        })

    })

    describe(`_fsSafe: entryOf(R-FS-STATE-01)`, function() {

        let P = 'C:\\w\\p'

        //rows, [說明, 替身, followLink, 期望種類, 期望次數{ lstat, stat }]
        let rows = [
            ['missing (ENOENT)', { lstat: sysErr('ENOENT') }, false, 'none', [1, 0]],
            ['missing (ENOTDIR)', { lstat: sysErr('ENOTDIR') }, false, 'none', [1, 0]],
            ['file', { lstat: 'file' }, false, 'file', [1, 0]],
            ['folder', {}, false, 'dir', [1, 0]],
            ['link', { lstat: 'link' }, false, 'link', [1, 0]],
            ['special entry', { lstat: 'other' }, false, 'other', [1, 0]],
            ['folder really elsewhere (mount type link)', { real: ['C:\\other\\p', 'C:\\w'] }, false, 'link', [1, 0]],
            ['folder gone during the check', { lstat: ['dir', sysErr('ENOENT')], real: sysErr('ENOENT') }, false, 'none', [2, 0]],
            ['followLink: missing', { lstat: sysErr('ENOENT') }, true, 'none', [1, 0]],
            ['followLink: file', { lstat: 'file' }, true, 'file', [1, 0]],
            ['followLink: folder', {}, true, 'dir', [1, 0]],
            ['followLink: special entry', { lstat: 'other' }, true, 'other', [1, 0]],
            ['followLink: link to a folder', { lstat: 'link', stat: 'dir' }, true, 'dir', [1, 1]],
            ['followLink: link to a file', { lstat: 'link', stat: 'file' }, true, 'file', [1, 1]],
            ['followLink: link to a special entry', { lstat: 'link', stat: 'other' }, true, 'other', [1, 1]],
            ['followLink: broken link (ENOENT)', { lstat: 'link', stat: sysErr('ENOENT') }, true, 'link', [1, 1]],
            ['followLink: broken link (ENOTDIR)', { lstat: 'link', stat: sysErr('ENOTDIR') }, true, 'link', [1, 1]],
            ['followLink: links pointing at each other (ELOOP)', { lstat: 'link', stat: sysErr('ELOOP') }, true, 'link', [1, 1]],
        ]

        for (let [name, o, followLink, kind, n] of rows) {
            it(`${name}: '${kind}', lstatSync ${n[0]}, statSync ${n[1]}`, function() {
                let s = stub(o)
                assert.deepEqual(sf.entryOf(P, { fs: s.fs, followLink }), { kind, err: null })
                assert.deepEqual([s.calls.lstat, s.calls.stat], n)
            })
        }

        it(`followLink: a folder is not checked for its real place, and only the boolean true follows a link`, function() {
            let s = stub({ real: sysErr('EPERM') })
            assert.deepEqual(sf.entryOf(P, { fs: s.fs, followLink: true }), { kind: 'dir', err: null })
            assert.equal(s.calls.real, 0)
            for (let v of ['true', 1, {}]) {
                assert.equal(sf.entryOf(P, { fs: stub({ lstat: 'link' }).fs, followLink: v }).kind, 'link')
            }
        })

        it(`a state that can not be read is 'unknown' with the very error, never 'none' or another kind; it does not throw`, function() {
            for (let code of CODES) {
                let err = sysErr(code)
                let cases = [
                    [{ lstat: err }, false],
                    [{ lstat: err }, true],
                    [{ real: err }, false],
                ]
                if (code !== 'ELOOP') {
                    cases.push([{ lstat: 'link', stat: err }, true])
                }
                for (let [o, followLink] of cases) {
                    let r = sf.entryOf(P, { fs: stub(o).fs, followLink })
                    assert.deepEqual([r.kind, r.err === err], ['unknown', true], code)
                }
            }
            //存在之資料夾其實際位置解析不出: 不以ENOENT等碼回報
            let r = sf.entryOf(P, { fs: stub({ real: sysErr('ENOENT') }).fs })
            assert.deepEqual([r.kind, r.err.code], ['unknown', 'EINVAL'])
            //無錯誤碼者(注入之lstatSync回傳null、拋出非Error之值)
            let r2 = sf.entryOf(P, { fs: stub({ lstat: null }).fs })
            assert.deepEqual([r2.kind, r2.err.message], ['unknown', 'invalid lstatSync result: must be an object'])
            let lstatSync = () => {
                throw null // eslint-disable-line no-throw-literal
            }
            let r3 = sf.entryOf(P, { fs: { lstatSync } })
            assert.deepEqual(r3, { kind: 'unknown', err: null })
        })

        it(`a Windows named pipe is 'other' and no state is read`, function() {
            for (let p of ['\\\\.\\pipe\\x', '\\\\?\\pipe\\a\\b', '//./pipe/x', '\\\\srv\\pipe\\x']) {
                for (let followLink of [false, true]) {
                    let s = stub()
                    assert.deepEqual(sf.entryOf(p, { fs: s.fs, followLink }), { kind: 'other', err: null })
                    assert.deepEqual(s.calls, { lstat: 0, stat: 0, real: 0, list: 0 })
                }
            }
        })

    })

    describe(`_fsSafe: wantErr、removeEntry`, function() {

        it(`wantErr: the code for each kind; 'unknown' gives the very error of the state`, function() {
            let exp = {
                file: { none: 'ENOENT', dir: 'EISDIR', link: 'EINVAL', other: 'EINVAL' },
                folder: { none: 'ENOENT', file: 'ENOTDIR', link: 'ENOTDIR', other: 'ENOTDIR' },
            }
            for (let [want, kinds] of Object.entries(exp)) {
                for (let [kind, code] of Object.entries(kinds)) {
                    let e = sf.wantErr({ kind, err: null }, want, 'msg')
                    assert.deepEqual(errShape(e), stateShape('msg', code), `${want} ${kind}`)
                    assert.equal(em.isStateErr(e), true)
                }
                let err = sysErr('EMFILE')
                assert.equal(sf.wantErr({ kind: 'unknown', err }, want, 'msg'), err)
            }
        })

        it(`removeEntry: returns { out, kind }, kind only when the kind does not fit`, function() {
            let run = (o, isDir) => {
                let s = stub(o)
                let dels = 0
                s.fs.unlinkSync = () => {
                    dels++
                }
                return [sf.removeEntry('C:\\w\\p', { isDir, fs: s.fs, join: null, retries: 0, trace: null, step: 'delete' }), dels]
            }
            assert.deepEqual(run({ lstat: 'dir' }, false), [{ out: 'kind', kind: 'dir' }, 0])
            assert.deepEqual(run({ lstat: 'link' }, false), [{ out: 'kind', kind: 'link' }, 0])
            assert.deepEqual(run({ lstat: 'other' }, true), [{ out: 'kind', kind: 'other' }, 0])
            assert.deepEqual(run({ lstat: sysErr('ENOENT') }, false), [{ out: 'absent', kind: '' }, 0])
            assert.deepEqual(run({ lstat: 'file' }, false), [{ out: 'deleted', kind: '' }, 1])
        })

    })

    describe(`_pathRealOf: isFsFail`, function() {

        let pm = path.win32
        let P = 'C:\\w\\p'

        it(`a failure of fs carries the original error and its code; a broken link has code EINVAL and no original error`, function() {
            let err = sysErr('EPERM')
            let a = thrown(() => pr.realOf(P, stub({ real: err }).fs, pm))
            assert.deepEqual([pr.isFsFail(a), a.err === err, a.code], [true, true, 'EPERM'])
            //實際路徑不存在而項目存在: 懸空連結
            let b = thrown(() => pr.realOf(P, stub({ real: sysErr('ENOENT'), lstat: 'link' }).fs, pm))
            assert.deepEqual([pr.isFsFail(b), b.err, b.code], [true, null, 'EINVAL'])
            //核對項目是否存在時出錯
            let e2 = sysErr('EBUSY')
            let c = thrown(() => pr.realOf(P, stub({ real: sysErr('ENOENT'), lstat: e2 }).fs, pm))
            assert.deepEqual([pr.isFsFail(c), c.err === e2, c.code], [true, true, 'EBUSY'])
            //身分判定取狀態時出錯
            let e3 = sysErr('EACCES')
            let d = thrown(() => pr.insideReal('C:\\a', 'C:\\b', true, stub({ stat: e3 }).fs, pm))
            assert.deepEqual([pr.isFsFail(d), d.err === e3, d.code], [true, true, 'EACCES'])
            //注入之相依所拋之無錯誤碼者, code為null
            let f = thrown(() => pr.realOf(P, stub({ real: new Error('own') }).fs, pm))
            assert.deepEqual([pr.isFsFail(f), f.code], [true, null])
        })

        it(`other values, also a revoked Proxy and a copy of the marker, are not a failure of fs`, function() {
            let p = Proxy.revocable({}, {})
            p.revoke()
            let mark = thrown(() => pr.realOf(P, stub({ real: sysErr('EPERM') }).fs, pm))
            for (let v of [null, undefined, 'x', new Error('x'), {}, p.proxy, { ...mark }]) {
                assert.equal(pr.isFsFail(v), false)
            }
        })

    })

    describe(`_fsRecord: chkRecordFolder(R-FS-RECORD-01)`, function() {

        let J = (...a) => path.join(fdBase, ...a)
        let MSG = 'x: the folder can not be created or used'

        before(function() {
            removeSandbox(fdBase)
            fs.mkdirSync(J('real'), { recursive: true })
            fs.writeFileSync(J('real', 'a.json'), '{}')
            fs.mkdirSync(J('bad', 'b.json'), { recursive: true })
            fs.writeFileSync(J('f.txt'), 'f')
            makeLink(J('real'), J('lk'))
            fs.mkdirSync(J('loop'))
            makeLink(J('loop', 'l2'), J('loop', 'l1'))
            makeLink(J('loop', 'l1'), J('loop', 'l2'))
            fs.mkdirSync(J('gone'))
            fs.mkdirSync(J('dangling'))
            makeLink(J('gone'), J('dangling', 'a.json'))
            fs.rmdirSync(J('gone'))
        })

        after(function() {
            removeSandbox(fdBase)
        })

        it(`creates a missing folder and accepts an existing one, also through a link; a missing record file and a broken link are accepted`, function() {
            rec.chkRecordFolder(J('new', 'sub'), ['a.json'], MSG)
            assert.equal(fs.statSync(J('new', 'sub')).isDirectory(), true)
            rec.chkRecordFolder(J('real'), ['a.json', 'none.json'], MSG)
            rec.chkRecordFolder(J('lk'), ['a.json'], MSG)
            rec.chkRecordFolder(J('dangling'), ['a.json'], MSG)
        })

        it(`throws the fixed message with the code of the reason: the folder is a file (ENOTDIR), a record file is a folder (EISDIR) or can not be read (ELOOP)`, function() {
            let run = (...a) => errShape(thrown(() => rec.chkRecordFolder(...a)))
            assert.deepEqual(run(J('f.txt'), ['a.json'], MSG), stateShape(MSG, 'ENOTDIR'))
            assert.deepEqual(run(J('f.txt', 'sub'), ['a.json'], MSG), stateShape(MSG, 'ENOTDIR'))
            assert.deepEqual(run(J('bad'), ['a.json', 'b.json'], MSG), stateShape(MSG, 'EISDIR'))
            //鑑別前提: 該項目之狀態確實取不到
            assert.throws(() => fs.statSync(J('loop', 'l1')), { code: 'ELOOP' })
            assert.deepEqual(run(J('loop'), ['l1'], MSG), stateShape(MSG, 'ELOOP'))
            //路徑無效(說明字串)者沒有錯誤碼
            assert.deepEqual(run('', ['a.json'], MSG), ['Error', MSG, null])
        })

        it(`a record file that is neither a file nor a folder (a device, a pipe): EINVAL`, function() {
            let statSync = fs.statSync
            let n = 0
            fs.statSync = (fp, ...a) => {
                if (path.resolve(String(fp)) === J('real', 'a.json')) {
                    n++
                    return { isFile: () => false, isDirectory: () => false }
                }
                return statSync(fp, ...a)
            }
            try {
                let err = thrown(() => rec.chkRecordFolder(J('real'), ['a.json'], MSG))
                assert.deepEqual(errShape(err), stateShape(MSG, 'EINVAL'))
            }
            finally {
                fs.statSync = statSync
            }
            assert.ok(n > 0) //鑑別前提: 替身命中
            rec.chkRecordFolder(J('real'), ['a.json'], MSG) //還原後即通過: 失敗只來自替身
        })

    })

})
