import assert from 'assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import net from 'net'
import path from 'path'
import { PassThrough, Readable, Writable } from 'stream'
import { pipeline } from 'stream/promises'
import fsBuildReadStreamText from '../src/fsBuildReadStreamText.mjs'
import fsBuildWriteStreamText from '../src/fsBuildWriteStreamText.mjs'
import fsGetBinManifestEntry from '../src/fsGetBinManifestEntry.mjs'
import fsDownloadFile from '../src/fsDownloadFile.mjs'
import fsDownloadFileCore from '../src/fsDownloadFileCore.mjs'
import fsGetFileBasicHash from '../src/fsGetFileBasicHash.mjs'
import fsGetFileBasicHashCore from '../src/fsGetFileBasicHashCore.mjs'
import fsGetFileHash from '../src/fsGetFileHash.mjs'
import fsGetFileHashCore from '../src/fsGetFileHashCore.mjs'
import fsGetFileXxHash from '../src/fsGetFileXxHash.mjs'
import fsGetFileXxHashCore from '../src/fsGetFileXxHashCore.mjs'
import fsMergeFiles from '../src/fsMergeFiles.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'
import downloadExcelFileFromData from '../src/downloadExcelFileFromData.mjs'
import { makeLink, removeSandbox, snapshot } from './tools/linkSandbox.mjs'
import { errShape, stateShape, sysShape, rejectShape } from './tools/fsErrExpect.mjs'


//以Promise reject或同步拋出回報失敗之檔案函數: 狀態不合、讀不到狀態、系統錯誤皆為帶code之Error, 引數無效與相依無效為說明字串(同步拋出者為沒有code之Error)
//  規則R-FS-STATE-01、R-FS-STATEERR-01; 夾具在test/_tmp/fsRejectState之下, 每案重建, after清除; 不連網(globalThis.fetch一律換替身並計次)
let fdBase = path.resolve('./test/_tmp/fsRejectState')
let J = (...a) => path.join(fdBase, ...a)
let isWin = process.platform === 'win32'


//CODES, 讀不到狀態之系統錯誤碼
let CODES = ['EPERM', 'EACCES', 'EBUSY', 'EMFILE', 'UNKNOWN', 'ELOOP', 'ENAMETOOLONG']


//MSG_FP, 「不是檔案」之固定訊息
let MSG_FP = 'invalid fp: must be an existing file'


//build, 重建夾具: 檔案f.txt、切片s1.txt與s2.txt、既有輸出out.bin、資料夾dir(內有k.txt)、指向dir之連結jd、懸空連結dg、互相指向之連結m1與m2
let build = () => {
    removeSandbox(fdBase)
    fs.mkdirSync(J('dir'), { recursive: true })
    fs.writeFileSync(J('dir', 'k.txt'), 'k')
    fs.writeFileSync(J('f.txt'), 'f')
    fs.writeFileSync(J('s1.txt'), '1')
    fs.writeFileSync(J('s2.txt'), '2')
    fs.writeFileSync(J('out.bin'), 'old')
    makeLink(J('dir'), J('jd'))
    fs.mkdirSync(J('gone'))
    makeLink(J('gone'), J('dg'))
    fs.rmdirSync(J('gone'))
    makeLink(J('m2'), J('m1'))
    makeLink(J('m1'), J('m2'))
}


//outcome, 執行並記其結果: ['throw'|'reject'|'result'|'ok', ...錯誤之形狀]; 分辨同步拋出與reject
let outcome = async (run) => {
    let r = null
    try {
        r = run()
    }
    catch (err) {
        return ['throw', ...errShape(err)]
    }
    try {
        r = await r
    }
    catch (err) {
        return ['reject', ...errShape(err)]
    }
    return r && r.error !== undefined ? ['result', ...errShape(r.error)] : ['ok']
}


//errOf, 帶系統錯誤碼之錯誤, 其訊息與path含路徑(不得外洩)
let errOf = (code) => Object.assign(new Error(`${code}: secret-path`), { code, path: 'secret-path' })


//hasPath, 錯誤形狀之訊息是否帶出路徑
let hasPath = (shape) => /secret-path|fsRejectState/.test(String(shape[2]))


//stubFs, 以真實fs為底之替身: bad為{ 方法名: (路徑) => 須拋出之值 }, 只對路徑fp拋出; n記各方法之呼叫次數, hit為拋出之次數
let stubFs = (fp, bad, more = {}) => {
    let n = {}
    let st = { hit: 0, n }
    let f = { ...fs, ...more }
    for (let k of Object.keys(f)) {
        let org = f[k]
        if (typeof org !== 'function' || /^[A-Z]/.test(k)) {
            continue
        }
        n[k] = 0
        f[k] = (...a) => {
            n[k]++
            if (bad[k] !== undefined && path.resolve(String(a[0])) === path.resolve(fp)) {
                st.hit++
                throw bad[k]()
            }
            return org(...a)
        }
    }
    delete f.realpathSync //資料夾之實際位置之核對不在此驗, 且包裝後之函數沒有native
    return [f, st]
}


//patchFs, 於執行期間暫時改寫內建fs之方法(供沒有opt.fs之函數), 結束即還原
let patchFs = async (o, run) => {
    let old = {}
    for (let k of Object.keys(o)) {
        old[k] = fs[k]
        fs[k] = o[k]
    }
    try {
        return await run()
    }
    finally {
        Object.assign(fs, old)
    }
}


//HASHES, 計算單一檔案雜湊之全部呼叫方式: [說明, 失敗之呈現, (路徑, opt) => 執行]; Core之fs未給者為真實fs
let HASHES = [
    ['fsGetFileHash', 'reject', (p, o) => fsGetFileHash(p, o)],
    ['fsGetFileHash xxhash64', 'reject', (p, o) => fsGetFileHash(p, { type: 'xxhash64', ...o })],
    ['fsGetFileHash useSync', 'throw', (p, o) => fsGetFileHash(p, { useSync: true, ...o })],
    ['fsGetFileHashCore', 'reject', (p, o) => fsGetFileHashCore(p, { fs, crypto, ...o })],
    ['fsGetFileHashCore xxhash64', 'reject', (p, o) => fsGetFileHashCore(p, { fs, crypto, type: 'xxhash64', ...o })],
    ['fsGetFileHashCore useSync', 'throw', (p, o) => fsGetFileHashCore(p, { fs, crypto, useSync: true, ...o })],
    ['fsGetFileBasicHash', 'reject', (p, o) => fsGetFileBasicHash(p, o)],
    ['fsGetFileBasicHashCore', 'reject', (p, o) => fsGetFileBasicHashCore(p, { fs, crypto, ...o })],
    ['fsGetFileXxHash', 'reject', (p, o) => fsGetFileXxHash(p, o)],
    ['fsGetFileXxHashCore', 'reject', (p, o) => fsGetFileXxHashCore(p, { fs, ...o })],
]


//MERGES, 合併之兩種呼叫方式
let MERGES = [
    ['fsMergeFiles', (fps, t, o) => fsMergeFiles(fps, t, o)],
    ['fsMergeFilesCore', (fps, t, o) => fsMergeFilesCore(fps, t, { fs, path, ...o })],
]


//dl, 以Core下載(可換相依); writeText, 以串流寫入一列
let dl = (t, o) => fsDownloadFileCore('http://fake.invalid/x', t, { fs, Readable, pipeline, path, ...o })
let writeText = (t) => {
    let b = fsBuildWriteStreamText()
    let pm = b.create(t)
    b.write('x')
    b.end()
    return pm
}


describe(`fsRejectState`, function() {

    let fetchOld = null
    let nFetch = 0
    let resp = null //本案之回應(函數), 未給者為200加內容'abc'

    before(function() {
        fetchOld = globalThis.fetch
        globalThis.fetch = async () => {
            nFetch++
            return resp === null ? new Response('abc') : resp()
        }
    })

    beforeEach(function() {
        nFetch = 0
        resp = null
        build()
    })

    after(function() {
        globalThis.fetch = fetchOld
        removeSandbox(fdBase)
    })

    describe(`來源不是檔案: 固定訊息加種類代碼, 各種呼叫方式相同`, function() {

        //SRC, [說明, 路徑, 以連結本身判定者之代碼, 跟進連結者(fsGetBinManifestEntry)之期望]
        let SRC = [
            ['missing', 'none.txt', 'ENOENT', sysShape('ENOENT')],
            ['a folder', 'dir', 'EISDIR', stateShape(MSG_FP, 'EISDIR')],
            ['a link to a folder', 'jd', 'EINVAL', stateShape(MSG_FP, 'EISDIR')],
            ['a broken link', 'dg', 'EINVAL', sysShape('ENOENT')],
            ['one of two links pointing at each other', 'm1', 'EINVAL', sysShape('ELOOP')],
            ['below a file', 'f.txt/x', 'ENOENT', sysShape(isWin ? 'ENOENT' : 'ENOTDIR')],
        ]

        it(`the fixture has the kinds that the table names`, function() {
            assert.throws(() => fs.lstatSync(J('none.txt')), { code: 'ENOENT' })
            assert.equal(fs.lstatSync(J('dir')).isDirectory(), true)
            assert.deepEqual(['jd', 'dg', 'm1'].map((v) => fs.lstatSync(J(v)).isSymbolicLink()), [true, true, true])
            assert.equal(fs.statSync(J('jd')).isDirectory(), true)
            assert.throws(() => fs.statSync(J('dg')), { code: 'ENOENT' })
            assert.throws(() => fs.statSync(J('m1')), { code: 'ELOOP' })
        })

        for (let [name, how, call] of HASHES) {
            it(`${name}: ${SRC.map(([what, , code]) => `${what} ${code}`).join(', ')}`, async function() {
                let old = snapshot(fdBase)
                let rs = []
                for (let [what, p] of SRC) {
                    rs.push([what, ...await outcome(() => call(J(...p.split('/')), {}))])
                }
                assert.deepEqual(rs, SRC.map(([what, , code]) => [what, how, ...stateShape(MSG_FP, code)]))
                assert.deepEqual(snapshot(fdBase), old)
                //對照: 一般檔案成功
                assert.deepEqual(await outcome(() => call(J('f.txt'), {})), ['ok'])
            })
        }

        it(`fsBuildReadStreamText throws an Error with the same message and code`, async function() {
            let rs = []
            for (let [what, p] of SRC) {
                rs.push([what, ...await outcome(() => fsBuildReadStreamText(J(...p.split('/'))))])
            }
            assert.deepEqual(rs, SRC.map(([what, , code]) => [what, 'throw', ...stateShape(MSG_FP, code)]))
        })

        it(`fsGetBinManifestEntry follows a link: ${SRC.map(([what, , , e]) => `${what} ${e[2]}`).join(', ')}`, async function() {
            let rs = []
            for (let [what, p] of SRC) {
                rs.push([what, ...await outcome(() => fsGetBinManifestEntry(J(...p.split('/'))))])
            }
            assert.deepEqual(rs, SRC.map(([what, , , e]) => [what, 'reject', ...e]))
        })

        for (let [name, call] of MERGES) {
            it(`${name}: the message names the slice; the output and all slices keep their content`, async function() {
                let old = snapshot(fdBase)
                let rs = []
                for (let [what, p] of SRC) {
                    rs.push([what, ...await outcome(() => call([J('s1.txt'), J(...p.split('/')), J('s2.txt')], J('out.bin'), {}))])
                }
                assert.deepEqual(rs, SRC.map(([what, , code]) => [what, 'reject', ...stateShape('invalid fpsIn[1]: must be an existing file', code)]))
                assert.deepEqual(snapshot(fdBase), old)
            })
        }

    })

    describe(`寫入目標之種類`, function() {

        //TAR, 寫入目標: [說明, 路徑]; WANT, 各函數之期望代碼(依TAR之次序); ok為成功
        let TAR = [
            ['a folder', 'dir'],
            ['a link to a folder', 'jd'],
            ['a broken link', 'dg'],
            ['one of two links pointing at each other', 'm1'],
            ['below a file', 'f.txt/x'],
        ]
        let F = 'failed to download: '
        let OUTS = [
            ['fsMergeFiles', 'reject', '', (t) => fsMergeFiles([J('s1.txt'), J('s2.txt')], t), ['EISDIR', 'EISDIR', 'ENOENT', 'ELOOP', 'ENOTDIR']],
            ['fsMergeFilesCore', 'reject', '', (t) => fsMergeFilesCore([J('s1.txt'), J('s2.txt')], t, { fs, path }), ['EISDIR', 'EISDIR', 'ENOENT', 'ELOOP', 'ENOTDIR']],
            ['fsBuildWriteStreamText', 'reject', '', writeText, ['EISDIR', 'EISDIR', 'ENOENT', 'ELOOP', 'ENOENT']],
            ['downloadExcelFileFromData', 'result', '', (t) => downloadExcelFileFromData(t, 'data', [[1]]), ['EISDIR', 'EISDIR', 'ENOENT', 'ELOOP', 'ENOENT']],
            ['fsDownloadFile', 'reject', F, (t) => fsDownloadFile('http://fake.invalid/x', t), ['EISDIR', 'EISDIR', 'EPERM', 'EPERM', 'ENOTDIR']],
            ['fsDownloadFileCore', 'reject', F, (t) => dl(t), ['EISDIR', 'EISDIR', 'EPERM', 'EPERM', 'ENOTDIR']],
        ]

        for (let [name, how, prefix, call, codes] of OUTS) {
            it(`${name}: ${TAR.map(([what], i) => `${what} ${codes[i]}`).join(', ')}; an Error with code, nothing changed`, async function() {
                if (!isWin) {
                    this.skip() //代碼為Windows之系統結果
                }
                let old = snapshot(fdBase)
                let rs = []
                for (let [what, p] of TAR) {
                    rs.push([what, ...await outcome(() => call(J(...p.split('/'))))])
                    assert.deepEqual(snapshot(fdBase), old, what)
                }
                assert.deepEqual(rs, TAR.map(([what], i) => [what, how, 'Error', `${prefix}operation failed (code ${codes[i]})`, codes[i]]))
            })
        }

        it(`fsBuildWriteStreamText and downloadExcelFileFromData do not create the parent folder: ENOENT`, async function() {
            let old = snapshot(fdBase)
            let t = J('none', 'x')
            assert.deepEqual(await outcome(() => writeText(t)), ['reject', ...sysShape('ENOENT')])
            assert.deepEqual(await outcome(() => downloadExcelFileFromData(t, 'data', [[1]])), ['result', ...sysShape('ENOENT')])
            assert.deepEqual(snapshot(fdBase), old)
        })

    })

    describe(`引數無效與相依無效: 以Promise回報者為說明字串, 同步拋出者為沒有code之Error, 訊息相同`, function() {

        //BAD, [無效之路徑, 訊息之後半]
        let BAD = [
            [{}, 'must be a non-empty string'],
            ['', 'must be a non-empty string'],
            ['a\u0000b', 'must not contain a NUL character'],
        ]
        let SEP = [['a.txt/', 'must be a file path'], ['C:/', 'must be a file path'], ['a/..', 'must be a file path']]

        it(`hash functions`, async function() {
            for (let [name, how, call] of HASHES) {
                for (let [v, m] of BAD) {
                    let want = how === 'throw' ? ['throw', 'Error', `invalid fp: ${m}`, null] : ['reject', 'string', `invalid fp: ${m}`]
                    assert.deepEqual(await outcome(() => call(v, {})), want, name)
                }
            }
        })

        it(`fsMergeFiles, fsDownloadFile, fsBuildWriteStreamText, downloadExcelFileFromData, fsGetBinManifestEntry and fsBuildReadStreamText`, async function() {
            let rows = [
                ['fpOut', 'reject', [...BAD, ...SEP], (v) => fsMergeFiles([J('s1.txt')], v)],
                ['fpsIn[1]', 'reject', [...BAD, ...SEP], (v) => fsMergeFiles([J('s1.txt'), v], J('out.bin'))],
                ['fpOut', 'reject', [...BAD, ...SEP], (v) => fsDownloadFile('http://fake.invalid/x', v)],
                ['fp', 'reject', [...BAD, ...SEP], writeText],
                ['fileName', 'result', [...BAD, ...SEP], (v) => downloadExcelFileFromData(v, 'data', [[1]])],
                ['fp', 'reject', BAD, (v) => fsGetBinManifestEntry(v)],
            ]
            let old = snapshot(fdBase)
            for (let [arg, how, bads, call] of rows) {
                for (let [v, m] of bads) {
                    let msg = `invalid ${arg}: ${m}`
                    assert.deepEqual(await outcome(() => call(v)), call === writeText ? ['reject', 'Error', msg, 'EINVAL'] : [how, 'string', msg]) //fsBuildWriteStreamText之拒絕值恆為Error
                }
            }
            for (let [v, m] of BAD) {
                assert.deepEqual(await outcome(() => fsBuildReadStreamText(v)), ['throw', 'Error', `invalid fp: ${m}`, null])
            }
            assert.deepEqual(snapshot(fdBase), old)
            assert.equal(nFetch, 0)
        })

        it(`a missing dependency of the Core functions`, async function() {
            for (let call of [
                () => fsGetFileHashCore(J('f.txt'), {}),
                () => fsGetFileBasicHashCore(J('f.txt'), {}),
                () => fsGetFileXxHashCore(J('f.txt'), {}),
                () => fsMergeFilesCore([J('s1.txt')], J('out.bin'), {}),
                () => fsDownloadFileCore('http://fake.invalid/x', J('n.bin'), {}),
            ]) {
                let r = await outcome(call)
                assert.deepEqual([r[0], r[1], /^invalid opt\.fs: must be an object providing /.test(r[2])], ['reject', 'string', true], String(r))
            }
            //建立上層資料夾才用到之方法缺漏(相依無效): 加前綴之說明字串, 不送請求
            let r = await outcome(() => dl(J('sub', 'n.bin'), { fs: { ...fs, mkdirSync: undefined } }))
            assert.deepEqual([r[0], r[1], r[2].startsWith('failed to download: '), nFetch], ['reject', 'string', true, 0], String(r))
        })

        it(`fsGetBinManifestEntry: the messages of the arguments have no 'Error: ' in front`, async function() {
            let f = J('f.txt')
            let rows = [
                [{ name: 1 }, 'invalid opt.name: must be a non-empty string or null'],
                [{ name: '' }, 'invalid opt.name: must be a non-empty string or null'],
                [{ path: 1 }, 'invalid opt.path: must be a non-empty string'],
                [{ url: '' }, 'invalid opt.url: must be a non-empty string'],
                [{ path: 'a', url: 'b' }, 'invalid opt.url: must not be given together with opt.path (an entry has exactly one source)'],
                [{ path: '../a' }, 'invalid opt.path: must be a relative path that fsEnsureBins accepts (/ separators, letters, digits, spaces and ._+-)'],
                [{ name: 'a b' }, 'invalid opt.name: must be a file name that fsEnsureBins accepts (letters, digits and ._+-, not a reserved device name), give opt.name'],
            ]
            for (let [o, msg] of rows) {
                assert.deepEqual(await outcome(() => fsGetBinManifestEntry(f, o)), ['reject', 'string', msg])
            }
            let r = await outcome(() => fsGetBinManifestEntry(f, { url: 'http://fake.invalid/x' }))
            assert.deepEqual([r[0], r[1], /^invalid opt\.url: .+ \(the url that fsEnsureBins accepts\)$/.test(r[2])], ['reject', 'string', true], String(r))
        })

        it(`an opt that can not be read: an Error with a system code keeps the code, another Error is returned as is, any other value is a string`, async function() {
            let mk = (v) => Object.defineProperty({}, 'fs', {
                enumerable: true,
                get: () => {
                    throw v
                },
            })
            for (let v of [errOf('EPERM'), new Error('boom'), null, 'text']) {
                for (let call of [
                    (o) => fsGetFileHash(J('f.txt'), o),
                    (o) => fsGetFileBasicHash(J('f.txt'), o),
                    (o) => fsGetFileXxHash(J('f.txt'), o),
                    (o) => fsMergeFiles([J('s1.txt')], J('out.bin'), o),
                ]) {
                    assert.deepEqual(await outcome(() => call(mk(v))), ['reject', ...rejectShape(v)])
                }
            }
        })

    })

    describe(`讀不到狀態: 帶該系統碼之Error, 不當成不存在, 不讀不寫(R-FS-STATE-01)`, function() {

        for (let [name, how, call] of HASHES) {
            it(`${name}: the code of lstatSync (also when statSync fails too); the file is not opened`, async function() {
                let f = J('f.txt')
                for (let code of CODES) {
                    for (let ks of [['lstatSync'], ['lstatSync', 'statSync']]) {
                        let [g, st] = stubFs(f, Object.fromEntries(ks.map((k) => [k, () => errOf(code)])))
                        let r = await outcome(() => call(f, { fs: g }))
                        assert.deepEqual(r, [how, ...sysShape(code)])
                        assert.deepEqual([st.hit > 0, st.n.createReadStream, st.n.openSync], [true, 0, 0])
                    }
                }
                //不存在之兩碼仍為不存在
                for (let code of ['ENOENT', 'ENOTDIR']) {
                    let [g, st] = stubFs(f, { lstatSync: () => errOf(code) })
                    assert.deepEqual(await outcome(() => call(f, { fs: g })), [how, ...stateShape(MSG_FP, 'ENOENT')])
                    assert.ok(st.hit > 0)
                }
                //對照: 同一替身不拋錯者成功
                assert.deepEqual(await outcome(() => call(f, { fs: stubFs(f, {})[0] })), ['ok'])
            })

            it(`${name}: a value without a code from the injected fs (an Error is kept, another value gives its text)`, async function() {
                let f = J('f.txt')
                for (let v of [new Error('boom'), null, 'text', { message: 42 }]) {
                    let [g] = stubFs(f, { lstatSync: () => v })
                    let want = rejectShape(v)
                    if (how === 'throw') {
                        want = errShape(v) //同步模式原樣拋出
                    }
                    assert.deepEqual(await outcome(() => call(f, { fs: g })), [how, ...want])
                }
            })
        }

        it(`fsBuildReadStreamText and fsGetBinManifestEntry`, async function() {
            let f = J('f.txt')
            for (let code of CODES) {
                let bad = (org) => (p, ...a) => {
                    if (p === f) {
                        throw errOf(code)
                    }
                    return org(p, ...a)
                }
                let n = 0
                let createReadStream = () => {
                    n++
                    throw new Error('the file must not be opened')
                }
                let r1 = await patchFs({ lstatSync: bad(fs.lstatSync), createReadStream }, () => outcome(() => fsBuildReadStreamText(f)))
                let r2 = await patchFs({ statSync: bad(fs.statSync), createReadStream }, () => outcome(() => fsGetBinManifestEntry(f)))
                assert.deepEqual([r1, r2, n], [['throw', ...sysShape(code)], ['reject', ...sysShape(code)], 0])
            }
        })

        for (let [name, call] of MERGES) {
            it(`${name}, the second slice: lstatSync fails (also with statSync) -> the message names the slice and the code; only statSync fails -> operation failed; nothing is opened, created or deleted`, async function() {
                let p = J('s2.txt')
                let old = snapshot(fdBase)
                for (let code of CODES) {
                    for (let [ks, msg] of [
                        [['lstatSync'], `invalid fpsIn[1]: must be an existing file (code ${code})`],
                        [['lstatSync', 'statSync'], `invalid fpsIn[1]: must be an existing file (code ${code})`],
                        [['statSync'], `operation failed (code ${code})`],
                    ]) {
                        let [g, st] = stubFs(p, Object.fromEntries(ks.map((k) => [k, () => errOf(code)])))
                        let r = await outcome(() => call([J('s1.txt'), p], J('sub', 'n.bin'), { fs: g }))
                        assert.deepEqual(r, ['reject', 'Error', msg, code], ks.join(' '))
                        assert.deepEqual([st.hit > 0, st.n.mkdirSync, st.n.createWriteStream, st.n.unlinkSync], [true, 0, 0, 0], ks.join(' '))
                    }
                }
                for (let code of ['ENOENT', 'ENOTDIR']) {
                    let [g] = stubFs(p, { lstatSync: () => errOf(code) })
                    assert.deepEqual(await outcome(() => call([J('s1.txt'), p], J('out.bin'), { fs: g })), ['reject', ...stateShape('invalid fpsIn[1]: must be an existing file', 'ENOENT')])
                }
                //注入之相依拋出沒有代碼之值: 固定訊息之字串
                for (let v of [new Error('boom'), null]) {
                    let [g] = stubFs(p, { lstatSync: () => v })
                    assert.deepEqual(await outcome(() => call([J('s1.txt'), p], J('out.bin'), { fs: g })), ['reject', 'string', 'invalid fpsIn[1]: must be an existing file'])
                }
                assert.deepEqual(snapshot(fdBase), old)
                //對照: 同一替身不拋錯者成功
                assert.deepEqual(await outcome(() => call([J('s1.txt'), p], J('out.bin'), { fs: stubFs(p, {})[0] })), ['ok'])
            })

            it(`${name}, the output: operation failed with the code; the output and all slices keep their content`, async function() {
                let t = J('out.bin')
                let old = snapshot(fdBase)
                for (let code of CODES) {
                    for (let ks of [['statSync'], ['lstatSync'], ['lstatSync', 'statSync']]) {
                        let [g, st] = stubFs(t, Object.fromEntries(ks.map((k) => [k, () => errOf(code)])))
                        assert.deepEqual(await outcome(() => call([J('s1.txt'), J('s2.txt')], t, { fs: g })), ['reject', ...sysShape(code)], ks.join(' '))
                        assert.deepEqual([st.hit > 0, st.n.createWriteStream, st.n.unlinkSync], [true, 0, 0], ks.join(' '))
                    }
                }
                //沒有代碼之值: Error原樣, 其餘為其文字(一般物件不取其message)
                for (let v of [new Error('boom'), null, { message: 'x' }]) {
                    let [g] = stubFs(t, { statSync: () => v })
                    assert.deepEqual(await outcome(() => call([J('s1.txt')], t, { fs: g })), ['reject', ...rejectShape(v)])
                }
                assert.deepEqual(snapshot(fdBase), old)
            })
        }

        it(`fsDownloadFileCore, the target: fails before the request and before the parent folder is created`, async function() {
            let t = J('sub', 'n.bin')
            let link = { isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false }
            let old = snapshot(fdBase)
            for (let code of CODES) {
                let [g, st] = stubFs(t, { lstatSync: () => errOf(code) })
                assert.deepEqual(await outcome(() => dl(t, { fs: g })), ['reject', 'Error', `failed to download: operation failed (code ${code})`, code])
                assert.deepEqual([st.hit, st.n.mkdirSync, nFetch], [1, 0, 0])
                //目標為連結而其所指讀不到(互相指向者ELOOP與懸空者另為照常下載)
                if (code !== 'ELOOP') {
                    let [g2, st2] = stubFs(t, { statSync: () => errOf(code) }, { lstatSync: (p, ...a) => (p === t ? link : fs.lstatSync(p, ...a)) })
                    assert.deepEqual(await outcome(() => dl(t, { fs: g2 })), ['reject', 'Error', `failed to download: operation failed (code ${code})`, code])
                    assert.deepEqual([st2.hit, st2.n.mkdirSync, nFetch], [1, 0, 0])
                }
            }
            assert.deepEqual(snapshot(fdBase), old)

            //沒有系統錯誤碼者: Error不設code, 其餘為說明字串
            for (let [v, want] of [
                [new Error('boom'), ['Error', 'failed to download: Error: boom', null]],
                [null, ['string', 'failed to download: null']],
            ]) {
                assert.deepEqual(await outcome(() => dl(t, { fs: stubFs(t, { lstatSync: () => v })[0] })), ['reject', ...want])
            }
            assert.deepEqual([snapshot(fdBase), nFetch], [old, 0])

            //不存在之兩碼與只有上層讀不到者照常下載
            for (let code of ['ENOENT', 'ENOTDIR']) {
                assert.deepEqual(await outcome(() => dl(t, { fs: stubFs(t, { lstatSync: () => errOf(code) })[0] })), ['ok'])
            }
            let [g3, st3] = stubFs(J('sub'), { lstatSync: () => errOf('EPERM') })
            assert.deepEqual([await outcome(() => dl(t, { fs: g3 })), st3.hit > 0, nFetch], [['ok'], true, 3])
            assert.equal(fs.readFileSync(t, 'utf8'), 'abc')
        })

    })

    describe(`Windows具名管道之路徑: 不取狀態、不連線`, function() {

        //count, 執行期間內建fs對該路徑取狀態之次數
        let count = async (fp, run) => {
            let n = 0
            let o = {}
            for (let k of ['lstatSync', 'statSync', 'realpathSync']) {
                let org = fs[k]
                o[k] = (p, ...a) => {
                    n += p === fp ? 1 : 0
                    return org(p, ...a)
                }
                o[k].native = org.native
            }
            let r = await patchFs(o, () => outcome(run))
            return [r, n]
        }

        it(`hash functions, fsBuildReadStreamText and fsGetBinManifestEntry: the fixed message with EINVAL; an existing pipe gets no connection`, async function() {
            let fp = `\\\\.\\pipe\\wsemi-fsRejectState-${process.pid}`
            let nConn = 0
            let server = null
            if (isWin) {
                server = net.createServer((s) => {
                    nConn++
                    s.destroy()
                })
                await new Promise((resolve) => server.listen(fp, resolve))
            }
            try {
                for (let [name, how, call] of HASHES) {
                    assert.deepEqual(await count(fp, () => call(fp, {})), [[how, ...stateShape(MSG_FP, 'EINVAL')], 0], name)
                }
                assert.deepEqual(await count(fp, () => fsBuildReadStreamText(fp)), [['throw', ...stateShape(MSG_FP, 'EINVAL')], 0])
                assert.deepEqual(await count(fp, () => fsGetBinManifestEntry(fp)), [['reject', ...stateShape(MSG_FP, 'EINVAL')], 0])
                if (isWin) {
                    //對照: 取狀態即連線一次
                    assert.equal(nConn, 0)
                    await new Promise((resolve) => {
                        server.once('connection', resolve)
                        fs.stat(fp, () => {})
                    })
                    assert.equal(nConn, 1)
                }
            }
            finally {
                if (server) {
                    await new Promise((resolve) => server.close(resolve))
                }
            }
        })

        it(`fsMergeFiles to a pipe that does not exist: the system code, no state is taken, the slices are kept`, async function() {
            if (!isWin) {
                this.skip()
            }
            let old = snapshot(fdBase)
            let fp = `\\\\.\\pipe\\wsemi-fsRejectState-none-${process.pid}`
            for (let [, call] of MERGES) {
                assert.deepEqual(await count(fp, () => call([J('s1.txt')], fp, {})), [['reject', ...sysShape('ENOENT')], 0])
            }
            assert.deepEqual(snapshot(fdBase), old)
        })

    })

    describe(`fsMergeFiles之核對次序與代碼`, function() {

        for (let [name, call] of MERGES) {

            it(`${name}: a slice that is missing is reported before a slice that is the output or that repeats another one`, async function() {
                let old = snapshot(fdBase)
                let [s1, s2, none, out] = [J('s1.txt'), J('s2.txt'), J('none.txt'), J('out.bin')]
                let miss = (i) => ['reject', ...stateShape(`invalid fpsIn[${i}]: must be an existing file`, 'ENOENT')]
                assert.deepEqual(await outcome(() => call([out, none], out, {})), miss(1))
                assert.deepEqual(await outcome(() => call([s1, s1, none], out, {})), miss(2))
                assert.deepEqual(await outcome(() => call([none, none], none, {})), miss(0))
                //切片皆存在者依序為與輸出同一檔、重複
                assert.deepEqual(await outcome(() => call([s1, s1, out], out, {})), ['reject', ...stateShape('invalid fpOut: must not be the same file as any of fpsIn', 'EINVAL')])
                assert.deepEqual(await outcome(() => call([s1, s2, s1], out, {})), ['reject', ...stateShape('invalid fpsIn[2]: must not repeat another item', 'EINVAL')])
                assert.deepEqual(snapshot(fdBase), old)
            })

            it(`${name}: statSync is not called before every slice is known to be a file`, async function() {
                let [g, st] = stubFs(J('none.txt'), {})
                await outcome(() => call([J('s1.txt'), J('s2.txt'), J('none.txt')], J('out.bin'), { fs: g }))
                assert.deepEqual([st.n.lstatSync, st.n.statSync], [3, 0])
            })

            it(`${name}: a slice that can not be opened gives its code, a slice that disappears after the check gives ENOENT`, async function() {
                let old = snapshot(fdBase)
                for (let k of ['openSync', 'closeSync']) {
                    let f = { ...fs }
                    f[k] = () => {
                        throw errOf('EBUSY')
                    }
                    if (k === 'closeSync') {
                        f.openSync = () => 1
                    }
                    assert.deepEqual(await outcome(() => call([J('s1.txt')], J('out.bin'), { fs: f })), ['reject', 'Error', 'invalid fpsIn[0]: must be an existing file (code EBUSY)', 'EBUSY'], k)
                }
                assert.deepEqual(await outcome(() => call([J('s1.txt')], J('out.bin'), { fs: { ...fs, openSync: () => { throw new Error('boom') } } })), ['reject', 'string', 'invalid fpsIn[0]: must be an existing file']) // eslint-disable-line
                assert.deepEqual(snapshot(fdBase), old)

                //種類核對之後、取識別之前消失
                let f1 = { ...fs, statSync: (p, ...a) => (p === J('s2.txt') ? fs.statSync(J('none.txt'), ...a) : fs.statSync(p, ...a)) }
                assert.deepEqual(await outcome(() => call([J('s1.txt'), J('s2.txt')], J('out.bin'), { fs: f1 })), ['reject', ...stateShape('invalid fpsIn[1]: must be an existing file', 'ENOENT')])
                assert.deepEqual(snapshot(fdBase), old)

                //全部核對之後、輪到之前消失或讀不到: 第1片已併入
                for (let [act, want] of [
                    [() => fs.unlinkSync(J('s2.txt')), stateShape('invalid fpsIn[1]: must be an existing file', 'ENOENT')],
                    [(g) => { g.bad = true }, ['Error', 'invalid fpsIn[1]: must be an existing file (code EPERM)', 'EPERM']], // eslint-disable-line
                ]) {
                    build()
                    let g = { bad: false }
                    let f2 = {
                        ...fs,
                        createReadStream: (p, ...a) => {
                            act(g)
                            return fs.createReadStream(p, ...a)
                        },
                        lstatSync: (p, ...a) => {
                            if (g.bad && p === J('s2.txt')) {
                                throw errOf('EPERM')
                            }
                            return fs.lstatSync(p, ...a)
                        },
                    }
                    assert.deepEqual(await outcome(() => call([J('s1.txt'), J('s2.txt')], J('out.bin'), { fs: f2 })), ['reject', ...want])
                    assert.equal(fs.existsSync(J('s1.txt')), false)
                }
            })

            it(`${name}: the errors of the streams: a system error has its code, a value that is not an Error gives its text`, async function() {
                for (let v of [errOf('ENOSPC'), new Error('boom'), null, { message: 'x' }, { message: 42 }]) {
                    build()
                    let createWriteStream = () => {
                        let s = new PassThrough()
                        s.destroy = () => s //只發出下方之錯誤
                        s.closed2 = true
                        setImmediate(() => s.emit('error', v))
                        s.write = () => false //不呼叫callback, 失敗只由error事件得知
                        setImmediate(() => s.emit('close'))
                        return s
                    }
                    let r = await outcome(() => call([J('s1.txt')], J('n.bin'), { fs: { ...fs, createWriteStream } }))
                    assert.deepEqual(r, ['reject', ...rejectShape(v)])
                    assert.equal(hasPath(r), false)
                    assert.equal(fs.existsSync(J('s1.txt')), true)
                }
            })

        }

        it(`an item that gives another path when it is read again and that is not a file path: the string of the argument`, async function() {
            let n = 0
            let fps = [J('s1.txt')]
            Object.defineProperty(fps, 0, { enumerable: true, get: () => (++n > 6 ? J('s1.txt') + '/' : J('s1.txt')) })
            let r = null
            //讀取次數依實作而異: 由少而多逐一改變切換之時點, 其結果只能是成功或該字串
            let seen = new Set()
            for (let k = 1; k <= 12; k++) {
                build()
                n = 6 - k
                r = await outcome(() => fsMergeFiles(fps, J('n.bin')))
                seen.add(JSON.stringify(r))
                assert.ok(r[0] === 'ok' || (r[1] === 'string' && /^invalid fpsIn\[0\]: must be a(n existing)? file/.test(r[2])) || (r[1] === 'Error' && r[3] !== null), String(r))
            }
            assert.ok(seen.has(JSON.stringify(['reject', 'string', 'invalid fpsIn[0]: must be a file path'])), [...seen].join(' '))
        })

    })

    describe(`fsDownloadFile之代碼`, function() {

        let t = J('n.bin')

        it(`before the request: a folder and a link to a folder give EISDIR, a special entry gives EINVAL; no request, no folder is created, the target is unchanged`, async function() {
            let old = snapshot(fdBase)
            for (let p of ['dir', 'jd']) {
                let [g, st] = stubFs(J(p), {})
                assert.deepEqual(await outcome(() => dl(J(p), { fs: g })), ['reject', 'Error', 'failed to download: operation failed (code EISDIR)', 'EISDIR'])
                assert.deepEqual([st.n.mkdirSync, st.n.createWriteStream, st.n.renameSync], [0, 0, 0])
                assert.deepEqual(await outcome(() => fsDownloadFile('http://fake.invalid/x', J(p))), ['reject', 'Error', 'failed to download: operation failed (code EISDIR)', 'EISDIR'])
            }
            let other = { isSymbolicLink: () => false, isDirectory: () => false, isFile: () => false }
            let [g, st] = stubFs(J('sub', 'x'), {}, { lstatSync: (p, ...a) => (p === J('sub', 'x') ? other : fs.lstatSync(p, ...a)) })
            assert.deepEqual(await outcome(() => dl(J('sub', 'x'), { fs: g })), ['reject', 'Error', 'failed to download: operation failed (code EINVAL)', 'EINVAL'])
            assert.deepEqual([st.n.mkdirSync, nFetch, snapshot(fdBase)], [0, 0, old])
        })

        it(`the parent folder can not be created: the system code, no request`, async function() {
            let [g] = stubFs(J('sub'), { mkdirSync: () => errOf('EPERM') })
            assert.deepEqual(await outcome(() => dl(J('sub', 'x'), { fs: g })), ['reject', 'Error', 'failed to download: operation failed (code EPERM)', 'EPERM'])
            //注入之path.dirname拋出沒有代碼之錯誤: 不設code
            let bad = { ...path, dirname: () => { throw new Error('boom') } } // eslint-disable-line
            assert.deepEqual(await outcome(() => dl(J('sub', 'x'), { path: bad })), ['reject', 'Error', 'failed to download: Error: boom', null])
            assert.equal(nFetch, 0)
        })

        it(`after the request: E_HTTP, E_SIZE_MISMATCH, E_NETWORK or the system code of the error itself; no file is left`, async function() {
            let old = snapshot(fdBase)
            let body = (o) => new Response('abc', o)
            let failStream = (err) => () => new Writable({
                write(c, e, cb) {
                    cb(err)
                },
            })
            let fetchFail = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND secret-path'), { code: 'ENOTFOUND' }) })
            let rows = [
                ['404', () => body({ status: 404, statusText: 'Not Found' }), {}, 'status[404] Not Found', 'E_HTTP'],
                ['500', () => body({ status: 500, statusText: 'x' }), {}, 'status[500] x', 'E_HTTP'],
                ['204, no body', () => new Response(null, { status: 204, statusText: 'No Content' }), {}, 'status[204] No Content', 'E_HTTP'],
                ['200, no body', () => new Response(null, { status: 200, statusText: 'OK' }), {}, 'status[200] OK', 'E_HTTP'],
                ['too short', () => body({ headers: { 'content-length': '10' } }), {}, 'size mismatch, content-length[10] received[3]', 'E_SIZE_MISMATCH'],
                ['the code is only in the cause', () => { throw fetchFail }, {}, 'TypeError: fetch failed (code ENOTFOUND)', 'E_NETWORK'], // eslint-disable-line
                ['no code at all', () => { throw new TypeError('terminated') }, {}, 'TypeError: terminated', 'E_NETWORK'], // eslint-disable-line
                ['not an Error', null, { pipeline: () => Promise.reject(null) }, 'null', 'E_NETWORK'], // eslint-disable-line
                //錯誤本身之代碼不是系統錯誤名者(Node之ERR_*、undici之UND_ERR_*): 字樣保留於訊息, code為E_NETWORK
                ...['ERR_STREAM_PREMATURE_CLOSE', 'ERR_INVALID_ARG_TYPE', 'UND_ERR_SOCKET'].map((c) => [c, null, { pipeline: () => Promise.reject(errOf(c)) }, `operation failed (code ${c})`, 'E_NETWORK']), // eslint-disable-line
                ['a system error from the connection', null, { pipeline: () => Promise.reject(errOf('ECONNRESET')) }, 'operation failed (code ECONNRESET)', 'ECONNRESET'], // eslint-disable-line
                ['no space', null, { fs: { ...fs, createWriteStream: failStream(errOf('ENOSPC')) } }, 'operation failed (code ENOSPC)', 'ENOSPC'],
                ['the temporary file can not be opened', null, { fs: { ...fs, createWriteStream: () => { throw errOf('EMFILE') } } }, 'operation failed (code EMFILE)', 'EMFILE'], // eslint-disable-line
                ['the rename fails', null, { fs: { ...fs, renameSync: () => { throw errOf('EPERM') } } }, 'operation failed (code EPERM)', 'EPERM'], // eslint-disable-line
            ]
            for (let [what, rp, o, msg, code] of rows) {
                resp = rp
                nFetch = 0
                assert.deepEqual(await outcome(() => dl(t, o)), ['reject', 'Error', `failed to download: ${msg}`, code], what)
                assert.equal(nFetch, 1, what)
                assert.deepEqual(snapshot(fdBase), old, what)
            }
        })

    })

    describe(`其他出口`, function() {

        it(`fsBuildWriteStreamText: createWriteStream throws; the error has the code, write and end do not throw`, async function() {
            for (let v of [errOf('EMFILE'), new Error('boom'), null]) {
                let createWriteStream = () => {
                    throw v
                }
                let [kind, msg, code = null] = rejectShape(v)
                assert.notEqual(msg, undefined)
                assert.deepEqual([kind, await patchFs({ createWriteStream }, () => outcome(() => writeText(J('n.txt'))))], [v === null ? 'string' : 'Error', ['reject', 'Error', msg, code]]) //拒絕值恆為Error, 拋出之值非Error者以其文字建立
            }
        })

        it(`fsBuildReadStreamText: the file disappears before it is opened: the event error has a message without the path, and the code`, async function() {
            let f = J('f.txt')
            let org = fs.createReadStream
            let createReadStream = (p, ...a) => {
                fs.unlinkSync(p)
                return org(p, ...a)
            }
            let rs = await patchFs({ createReadStream }, () => new Promise((resolve) => {
                let evs = []
                let e = fsBuildReadStreamText(f)
                e.on('error', (m) => evs.push(m))
                e.on('close', () => resolve(evs))
            }))
            assert.deepEqual(rs.map((m) => [Object.keys(m), m.fun, errShape(m.msg)]), [[['fun', 'msg'], 'stream', sysShape('ENOENT')]])
            assert.deepEqual([rs[0].msg.path, /f\.txt|fsRejectState/.test(rs[0].msg.stack.split('\n')[0])], [undefined, false])
        })

        it(`fsGetBinManifestEntry: the file can not be read after the check`, async function() {
            for (let v of [errOf('EPERM'), new Error('boom')]) {
                let createReadStream = () => {
                    throw v
                }
                assert.deepEqual(await patchFs({ createReadStream }, () => outcome(() => fsGetBinManifestEntry(J('f.txt')))), ['reject', ...rejectShape(v)])
            }
        })

        it(`hash functions: a read error after the check has the code`, async function() {
            for (let [name, how, call] of HASHES) {
                let bad = () => {
                    throw errOf('EBUSY')
                }
                assert.deepEqual(await outcome(() => call(J('f.txt'), { fs: { ...fs, createReadStream: bad, openSync: bad } })), [how, ...sysShape('EBUSY')], name)
            }
        })

    })

    describe(`靜態: 狀態不合之固定訊息不以字串直接交出`, function() {

        //reState, 狀態不合之固定訊息以reject('…')、error: '…'、return '…'或new Error('…')直接交出; 原為1.9.127之寫法
        let reState = /(?:reject\(|error: |return |msg: |new Error\()\s*['"`]invalid [^'"`]*(?:must be an existing file|must not repeat another item|must not be the same file)|reject\(MSG_MERGE_SAME\)/g
        let FILES = ['_fsGetFileHashRun', 'fsGetFileBasicHashCore', 'fsGetFileXxHashCore', 'fsMergeFilesCore', 'fsDownloadFileCore', 'fsBuildWriteStreamText', 'fsGetBinManifestEntry', 'fsBuildReadStreamText', 'downloadExcelFileFromData']

        it(`0 sites in the functions of this file; the pattern finds the old forms`, function() {
            let hits = []
            for (let f of FILES) {
                let s = fs.readFileSync(new URL(`../src/${f}.mjs`, import.meta.url), 'utf8').split(/\r?\n/).filter((v) => !/^\s*(?:\*|\/\/)/.test(v)).join('\n')
                for (let m of s.matchAll(reState)) {
                    hits.push(`${f}: ${m[0]}`)
                }
            }
            assert.deepEqual(hits, [])
            for (let s of [`pm.reject('invalid fp: must be an existing file')`, 'return `invalid fpsIn[${i}]: must not repeat another item`', `throw new Error('invalid fp: must be an existing file')`, 'Promise.reject(MSG_MERGE_SAME)', `msg: 'invalid fp: must be an existing file'`]) { // eslint-disable-line
                assert.equal([...s.matchAll(reState)].length, 1, s)
            }
        })

    })

})
