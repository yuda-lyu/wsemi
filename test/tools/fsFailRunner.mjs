//fsFailRunner.mjs: R-FS-REJECT-01(fs系Promise之拒絕值一律為字串、不同步拋出、不偽成功、不懸置、不殘留資源)與R-FS-RESULT-01之5、7(結果物件之error恆為truthy、不同步拋出)之子行程執行器
//  範圍: fsMergeFiles(Core)、fsDownloadFile(Core)、fsBuildWriteStreamText、fsCopyFile(Core)、fsCopyFolder(Core)、fsSrlog、fsWriteJson、fsReadTextCore、fsWriteTextCore、fsCreateFileCore、fsCreateFolderCore、fsDeleteFileCore、fsDeleteFolderCore、fsRenameFileCore、fsRenameFolderCore、fsCleanFolderCore
//  每個案例於獨立子行程執行(不污染mocha之worker), 預設掛unhandledRejection與uncaughtException記錄器與看門狗(settle逾時回{ s: 'pending' }, 整案逾時以watchdog結果行結束)
//  被測實作固定為本檔往上兩層之src/(由本檔位置推得); 夾具一律建於本檔往上一層之_tmp/fsFail-<案名>/, 用到才建(mkFx), 結束(finally)先執行登記之清理(解除ACL拒絕、銷毀攔得之串流)再刪除該案資料夾, 不動_tmp根目錄
//  結果以一行'@@R@@'開頭之JSON({ out, unhandled, uncaught, cleanupError })輸出至stdout, 由test/tools/fsFailRun.mjs之runFsFail剖析
//用法: node test/tools/fsFailRunner.mjs <caseName> [exitMode]
//  exitMode=nohandler: 不掛記錄器; 未處理之rejection使行程以離開碼1結束(無結果行), 用於驗證fsSrlog之內部Promise不致無處理器之行程崩潰
/* eslint-disable no-throw-literal */ //本執行器刻意拋出非Error之值(null、undefined、字串、一般物件)作為注入物之受測輸入
import fs from 'fs'
import path from 'path'
import { EventEmitter } from 'events'
import { execFileSync } from 'child_process'
import { pathToFileURL, fileURLToPath } from 'url'
import { safeStr, revoked, showValue } from './caseKit.mjs'

let implDir = fileURLToPath(new URL('../../src/', import.meta.url))
let fdTmp = fileURLToPath(new URL('../_tmp/', import.meta.url))
let [caseName, exitMode] = process.argv.slice(2)
let fx = path.join(fdTmp, 'fsFail-' + caseName) //本案夾具資料夾, 需要夾具之案例以mkFx()建立
let user = process.env.USERNAME

async function imp(name) {
    return (await import(pathToFileURL(path.join(implDir, name + '.mjs')).href)).default
}

let unhandled = []
let uncaught = []
if (exitMode !== 'nohandler') {
    process.on('unhandledRejection', (r) => {
        unhandled.push(safeStr(r))
    })
    process.on('uncaughtException', (e) => {
        uncaught.push(safeStr(e))
    })
}

//sleep, 等待ms毫秒
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
}

//kind, 值之類別: 'string'、'null'、'undefined'、'Error'、'exotic'(instanceof即拋錯者)或typeof
function kind(v) {
    if (v === null) {
        return 'null'
    }
    if (typeof v === 'string') {
        return 'string'
    }
    try {
        if (v instanceof Error) {
            return 'Error'
        }
    }
    catch (e) {
        return 'exotic'
    }
    return typeof v
}

//dv, 值轉為可JSON化之描述: 字串為{ k: 'string', v }; Error為{ k: 'Error', v: String(err) }; 一般物件(結果物件)為{ k: 'result', keys, error?, success? }; 其餘為{ k, v: showValue }
//  斷言時可分辨「以字串reject」與「以Error物件reject」, 及結果物件之error為null/undefined(falsy); 結果物件之error為帶錯誤碼之Error者另附code(R-FS-STATEERR-01、R-FS-STATE-01), 無自有code者不附
function dv(v) {
    let k = kind(v)
    if (k === 'string') {
        return { k, v }
    }
    if (k === 'null' || k === 'undefined') {
        return { k }
    }
    if (k === 'Error') {
        let s = ''
        try {
            s = String(v)
        }
        catch (e) {
            s = '<String() throws>'
        }
        return { k, v: s }
    }
    if (k === 'object') {
        let proto = null
        try {
            proto = Object.getPrototypeOf(v)
        }
        catch (e) {}
        if (proto === Object.prototype) {
            let o = { k: 'result', keys: Object.keys(v).sort() }
            if (Object.prototype.hasOwnProperty.call(v, 'error')) {
                let code = codeOf(v.error).code
                o.error = { ...dv(v.error), ...(code === null || code === undefined ? {} : { code }) }
            }
            if (Object.prototype.hasOwnProperty.call(v, 'success')) {
                o.success = dv(v.success)
            }
            return o
        }
    }
    return { k, v: showValue(v) }
}

//run, 呼叫fn並記錄結果: 同步拋出為{ s: 'syncThrow', ... }、回傳非Promise為{ s: 'return', ... }、Promise為settle之結果
//  分辨「同步拋出」與「reject」(R-FS-REJECT-01之2), 及「回傳結果物件」與「回傳Promise」
function run(fn, ms = 3000) {
    let p
    try {
        p = fn()
    }
    catch (e) {
        return Promise.resolve({ s: 'syncThrow', ...dv(e) })
    }
    if (!(p instanceof Promise)) {
        return Promise.resolve({ s: 'return', ...dv(p) })
    }
    return settle(p, ms)
}

//codeOf, 拒絕值為Error者附其code({ code }, 無自有code者為null; R-FS-STATEERR-01), 其餘為{}
function codeOf(v) {
    if (kind(v) !== 'Error') {
        return {}
    }
    return { code: Object.prototype.hasOwnProperty.call(v, 'code') ? v.code : null }
}

//settle, 等待p之結果, 逾時回{ s: 'pending' }(R-FS-REJECT-01之5不得懸置), resolve/reject之值經dv, 以Error拒絕者另附code
function settle(p, ms = 3000) {
    return new Promise((resolve) => {
        let t = setTimeout(() => resolve({ s: 'pending' }), ms)
        p.then((v) => {
            clearTimeout(t)
            resolve({ s: 'resolve', ...dv(v) })
        }, (e) => {
            clearTimeout(t)
            resolve({ s: 'reject', ...dv(e), ...codeOf(e) })
        })
    })
}

//thrower, 回傳呼叫即拋出v之函數
function thrower(v) {
    return () => {
        throw v
    }
}

//清理登記: 案例於finally刪除夾具前依登記之逆序執行(解除ACL、銷毀串流), 失敗記入cleanupError
let cleanups = []
function onCleanup(fn) {
    cleanups.push(fn)
}

//mkFx, 建立本案夾具資料夾(先清除殘留)並回傳其路徑
function mkFx() {
    fs.mkdirSync(fdTmp, { recursive: true })
    fs.rmSync(fx, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    fs.mkdirSync(fx, { recursive: true })
    return fx
}

//fxp, 夾具內之路徑
function fxp(...p) {
    return path.join(fx, ...p)
}

//denyRD, 以icacls拒絕目前使用者讀取(檔案: stat成功而開檔EPERM; 資料夾: readdir EPERM), 並登記解除
function denyRD(p) {
    execFileSync('icacls', [p, '/deny', `${user}:(RD)`], { stdio: 'pipe' })
    onCleanup(() => {
        execFileSync('icacls', [p, '/remove:d', user], { stdio: 'pipe' })
    })
}

//captureFs, 以fs代理攔截createReadStream、createWriteStream取得串流實例, 供斷言失敗後是否destroy(fd是否釋放, R-FS-REJECT-01之6); 清理時一律銷毀
//  fpWrite非null時寫入流一律改開該路徑: 給既有資料夾即得真實之開檔失敗(EISDIR); 目標本身為資料夾者於開串流前即拒收(R-FS-STATEERR-01), 無從使寫入流失敗
function captureFs(ext = {}, fpWrite = null) {
    let streams = []
    let fsP = {
        ...fs,
        createReadStream: (...a) => {
            let s = fs.createReadStream(...a)
            streams.push({ t: 'read', s })
            return s
        },
        createWriteStream: (fp, ...a) => {
            let s = fs.createWriteStream(fpWrite === null ? fp : fpWrite, ...a)
            streams.push({ t: 'write', s })
            return s
        },
        ...ext,
    }
    onCleanup(async () => {
        streams.forEach(({ s }) => s.destroy())
        await sleep(50)
    })
    return { fsP, streams }
}

//streamState, 串流之狀態: destroyed與fd(null代表已關閉)
function streamState(streams) {
    return streams.map(({ t, s }) => ({ t, destroyed: s.destroyed, fdClosed: s.fd === null || s.fd === undefined }))
}

//closedState, 等被攔得之串流各自關閉('close'事件, 已關閉者即成立)後回傳其狀態(同streamState); 取代結果回傳後固定sleep再取s.fd與activeFs
//  被destroy之串流須待開檔(open)完成才發關閉請求, 開檔與關閉皆為threadpool非同步: 固定時間內未完成者, 其FSReqCallback仍在進行而使active非空(誤判), 且fd於「尚未開啟」與「已關閉」時皆為null無法分辨; 'close'事件才代表開檔(若有)與關閉皆已完成
//  三種狀態: 串流從未被建立者不在streams內(由斷言比對串流清單); 已關閉者(s.closed)直接成立; 永遠不會close者(如被測函數未destroy而fd殘留)於ms毫秒(真實計時器, 防懸置上限)後標closeTimeout:true並以其當時狀態(fdClosed為false)回傳, 使斷言明確失敗
//  各串流並行等待, 全部關閉後再讓出一次事件迴圈(setImmediate), 使關閉請求(FSReqCallback)之收尾完成才取activeFs
async function closedState(streams, ms = 8000) {
    let timedOut = new Set()
    await Promise.all(streams.map(({ s }, i) => new Promise((resolve) => {
        if (s.closed === true) {
            resolve()
            return
        }
        let t = setTimeout(() => {
            timedOut.add(i)
            resolve()
        }, ms)
        s.once('close', () => {
            clearTimeout(t)
            resolve()
        })
    })))
    await new Promise((resolve) => setImmediate(resolve))
    return streamState(streams).map((st, i) => (timedOut.has(i) ? { ...st, closeTimeout: true } : st))
}

//activeFs, 迄今仍存活之fs類資源(FSReqCallback、FileHandle)
function activeFs() {
    return process.getActiveResourcesInfo().filter((n) => n === 'FSReqCallback' || n === 'FileHandle' || n === 'FSReqPromise')
}

//fakeErrStream, 可由案例控制之事件串流(EventEmitter), 支援pipe/destroy之最小介面, ms毫秒後以v發出error; destroy之後發出close(R-FS-STREAM-DONE-01)
function fakeErrStream(v, ms = 20) {
    let s = new EventEmitter()
    s.pipe = (d) => d
    s.destroy = () => setImmediate(() => s.emit('close'))
    setTimeout(() => s.emit('error', v), ms)
    return s
}

//statFile, 使fsIsFileCore之前置檢查視為檔案之lstat結果
let statFile = { isDirectory: () => false, isSymbolicLink: () => false, isFile: () => true }

//withFetch, 暫時替換globalThis.fetch
async function withFetch(fake, f) {
    let orig = globalThis.fetch
    globalThis.fetch = fake
    try {
        return await f()
    }
    finally {
        globalThis.fetch = orig
    }
}

//lstatBoom, 對外函數經opt.fs覆蓋內建fs: statSync正常、lstatSync拋Error('lstat boom')
function lstatBoom() {
    return { ...fs, statSync: () => ({}), lstatSync: thrower(new Error('lstat boom')) }
}

//sliceOk, 使切片'x'之lstatSync回報為既存檔案且可開啟讀取(通過合併之事前核對; 'x'不存在於磁碟, 開關不經真實fs), 其餘路徑照原替身
function sliceOk(f) {
    return { ...f, openSync: () => 3, closeSync: () => {}, lstatSync: (p) => (p === 'x' ? { isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false } : f.lstatSync(p)) }
}

let cases = {

    //======== fsMergeFiles(Core) ========
    MG01: async () => {
        let f = await imp('fsMergeFiles')
        return { res: await run(() => f('x', fxp('o.bin'))) }
    },
    MG02: async () => {
        let f = await imp('fsMergeFiles')
        return { res: await run(() => f([], fxp('o.bin'))) }
    },
    MG03: async () => {
        mkFx()
        let p = fxp('nope.bin')
        let f = await imp('fsMergeFiles')
        return { p, res: await run(() => f([p], fxp('o.bin'))) }
    },
    MG04: async () => {
        mkFx()
        fs.writeFileSync(fxp('s0'), 'A')
        fs.mkdirSync(fxp('out'))
        let f = await imp('fsMergeFiles')
        let res = await run(() => f([fxp('s0')], fxp('out')))
        return { res, sliceKept: fs.existsSync(fxp('s0')) }
    },
    MG05: async () => {
        let f = await imp('fsMergeFiles')
        return { res: await run(() => f(['x'], fxp('o.bin'), { fs: sliceOk(lstatBoom()) })) }
    },
    //MG06: 對外函數+opt.fs之lstatSync拋message非字串之一般物件({ message: 42 }、{ message: null }; 外審 opus F15)
    MG06: async () => {
        let f = await imp('fsMergeFiles')
        let res = {}
        for (let [k, v] of [['message42', { message: 42 }], ['messageNull', { message: null }]]) {
            res[k] = await run(() => f(['x'], fxp('o.bin'), { fs: sliceOk({ ...fs, statSync: () => ({}), lstatSync: thrower(v) }) }))
        }
        return { res }
    },
    //MG07: 同一不可讀之opt(fs之getter拋出各值)分別給對外fsMergeFiles(展開即拋, fsopt ⑦-1)與fsMergeFilesCore(相依讀取拋錯同缺漏, R-FS-DEPS-01 規則7)之拒絕值; 路徑為本案夾具資料夾內不存在之路徑(不建夾具)
    MG07: async () => {
        let fo = await imp('fsMergeFiles')
        let fc = await imp('fsMergeFilesCore')
        let vals = {
            Error: new Error('getter boom'),
            null: null,
            string: 'str',
            message42: { message: 42 },
            plainMsg: { message: 'pm' },
            noProtoMsg: Object.assign(Object.create(null), { message: 'np' }),
        }
        let res = {}
        for (let [k, v] of Object.entries(vals)) {
            let mk = () => Object.defineProperty({}, 'fs', { enumerable: true, get: thrower(v) })
            res[k] = {
                outer: await run(() => fo([fxp('s0')], fxp('o.bin'), mk())),
                core: await run(() => fc([fxp('s0')], fxp('o.bin'), mk())),
            }
        }
        return { res }
    },

    //======== fsDownloadFile(Core) ========
    DL01: async () => {
        let f = await imp('fsDownloadFile')
        return { res: await run(() => f('', fxp('x.bin'))) }
    },
    DL02: async () => {
        let f = await imp('fsDownloadFile')
        return { res: await run(() => f('http://127.0.0.1:1/x', '')) }
    },
    DL03: async () => {
        let f = await imp('fsDownloadFileCore')
        let { Readable } = await import('stream') //第492項第2批: 相依檢查依序fs、Readable、pipeline, 本案專驗pipeline缺漏, 故補齊fs與Readable
        return { res: await run(() => f('http://127.0.0.1:1/x', fxp('x.bin'), { fs, Readable })) }
    },
    DL04: async () => {
        mkFx()
        let f = await imp('fsDownloadFile')
        let p = fxp('x.bin')
        let res = await withFetch(async () => new Response('nf', { status: 404, statusText: 'Not Found' }), () => run(() => f('http://fake.invalid/x', p)))
        return { p, res }
    },
    DL05: async () => {
        mkFx()
        let f = await imp('fsDownloadFile')
        let p = fxp('x.bin')
        return { p, res: await run(() => f('http://127.0.0.1:1/x', p), 10000) }
    },
    DL06: async () => {
        mkFx()
        fs.writeFileSync(fxp('fileP.txt'), 'p')
        let f = await imp('fsDownloadFile')
        let p = fxp('fileP.txt', 'x.bin')
        let res = await withFetch(async () => new Response('abc', { status: 200 }), () => run(() => f('http://fake.invalid/x', p)))
        return { p, res }
    },
    DL07: async () => {
        mkFx()
        let f = await imp('fsDownloadFileCore')
        let { pipeline } = await import('stream/promises')
        let p = fxp('x.bin')
        let res = await withFetch(async () => new Response('abc', { status: 200 }), () => run(() => f('http://fake.invalid/x', p, { fs, pipeline })))
        return { p, res, leftover: [fs.existsSync(p), fs.existsSync(p + '.download')] }
    },
    DL08: async () => {
        mkFx()
        let f = await imp('fsDownloadFileCore')
        let { pipeline } = await import('stream/promises')
        let { Readable } = await import('stream') //第492項第2批: 相依須齊全才走到輸出夾之檢查(缺Readable於其前即以相依無效reject)
        let p = fxp('x.bin')
        //排程第917項第3項: 輸出夾之判定不再因lstatSync拋錯而中止, 其後即fetch, 故以替身記錄並回應(不連網路; 原未替換fetch, 改版後會對保留網域發出查詢)
        //  parent: 只對上層資料夾拋錯; target: 只對下載目標拋錯(讀不到目標之狀態, R-FS-STATE-01)
        let out = {}
        for (let [k, hit] of [['target', (q) => q === p], ['parent', (q) => q !== p]]) {
            let urls = []
            let boom = lstatBoom()
            let fsx = { ...boom, statSync: fs.statSync, lstatSync: (q, o) => (hit(q) ? boom.lstatSync(q) : fs.lstatSync(q, o)) }
            let res = await withFetch(async (u) => {
                urls.push(String(u))
                return new Response('abc', { status: 200 })
            }, () => run(() => f('http://fake.invalid/x', p, { fs: fsx, Readable, pipeline })))
            out[k] = { res, urls, content: fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null, names: fs.readdirSync(fx).sort() }
        }
        return { p, ...out }
    },

    //======== fsBuildWriteStreamText ========
    WS01: async () => {
        mkFx()
        fs.mkdirSync(fxp('dir'))
        let b = (await imp('fsBuildWriteStreamText'))()
        return { res: await run(() => b.create(fxp('dir'))) }
    },
    WS02: async () => {
        mkFx()
        fs.writeFileSync(fxp('fileP.txt'), 'p')
        let b = (await imp('fsBuildWriteStreamText'))()
        return { res: await run(() => b.create(fxp('fileP.txt', 'x.txt'))) }
    },
    WS03: async () => {
        let b = (await imp('fsBuildWriteStreamText'))()
        return { res: await run(() => b.create(undefined)) }
    },
    WS05: async () => {
        mkFx()
        fs.mkdirSync(fxp('dir'))
        let b = (await imp('fsBuildWriteStreamText'))()
        let create = await run(() => b.create(fxp('dir')))
        await sleep(100)
        let end = await run(() => b.end(), 1500)
        return { create: create.s, end }
    },
    WS06: async () => {
        let b = (await imp('fsBuildWriteStreamText'))()
        return { end: await run(() => b.end(), 1500) }
    },
    WS07: async () => {
        mkFx()
        let b = (await imp('fsBuildWriteStreamText'))()
        let pm = b.create(fxp('t.txt'))
        b.write('abc')
        let end = await run(() => b.end())
        let create = await settle(pm)
        return { create, end, content: fs.readFileSync(fxp('t.txt'), 'utf8') }
    },
    //WS08: JSDoc範例之流程(create→write→write→end→await pm)整段包try, fp為undefined(create同步失敗; 外審 opus F14); stage為拋出時之步驟, caught為所捕捉之值
    WS08: () => docFlowCase(undefined, false),
    //WS09: create(fp為undefined)後呼叫端未接其Promise(不await、不catch)
    WS09: async () => {
        let b = (await imp('fsBuildWriteStreamText'))()
        let syncThrow = null
        try {
            b.create(undefined)
        }
        catch (e) {
            syncThrow = safeStr(e)
        }
        await sleep(100)
        return { syncThrow }
    },
    //WS10: 同WS08之流程, fp為既有資料夾(開檔EISDIR, 非同步'error'), end之後(串流已出錯)再write一次
    WS10: async () => {
        mkFx()
        fs.mkdirSync(fxp('dir'))
        return docFlowCase(fxp('dir'), true)
    },
    //WS11: 未呼叫create即write
    WS11: async () => {
        let b = (await imp('fsBuildWriteStreamText'))()
        return { res: await run(() => b.write('x')) }
    },

    //======== fsCopyFile(Core) ========
    CF01: async () => {
        let f = await imp('fsCopyFile')
        let p = fxp('nope.txt')
        return { p, res: await run(() => f(p, fxp('x.txt'), { useSync: false })) }
    },
    CF02: async () => {
        //寫入流開啟失敗(EISDIR, 於讀取流與寫入流皆已建立之後): 寫入流改開既有資料夾(見captureFs); 目標本身為資料夾者不開串流, 見CF02P
        mkFx()
        fs.writeFileSync(fxp('a.txt'), 'abc'.repeat(1000))
        fs.mkdirSync(fxp('dir'))
        let { fsP, streams } = captureFs({}, fxp('dir'))
        let f = await imp('fsCopyFileCore')
        let res = await run(() => f(fxp('a.txt'), fxp('x.txt'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },
    CF02P: async () => {
        //目標為既有資料夾: 事前核對即回報, 不開任何串流(R-FS-STATEERR-01)
        mkFx()
        fs.writeFileSync(fxp('a.txt'), 'abc'.repeat(1000))
        fs.mkdirSync(fxp('tarDir'))
        let { fsP, streams } = captureFs()
        let f = await imp('fsCopyFileCore')
        let res = await run(() => f(fxp('a.txt'), fxp('tarDir'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },
    CF03: async () => {
        mkFx()
        fs.writeFileSync(fxp('a.txt'), 'a')
        fs.writeFileSync(fxp('fileP.txt'), 'p')
        let f = await imp('fsCopyFile')
        return { res: await run(() => f(fxp('a.txt'), fxp('fileP.txt', 'x.txt'), { useSync: false })) }
    },
    CF04: async () => {
        mkFx()
        fs.writeFileSync(fxp('a.txt'), 'a')
        fs.writeFileSync(fxp('fileP.txt'), 'p')
        let f = await imp('fsCopyFile')
        return { res: await run(() => f(fxp('a.txt'), fxp('fileP.txt', 'x.txt'))) }
    },
    CF05: async () => {
        let f = await imp('fsCopyFile')
        return { res: await run(() => f('x', fxp('x.txt'), { useSync: false, fs: lstatBoom() })) }
    },
    CF06: async () => {
        let f = await imp('fsCopyFile')
        return { res: await run(() => f('x', fxp('x.txt'), { fs: lstatBoom() })) }
    },
    CF07: async () => {
        mkFx()
        let { fsP, streams } = captureFs({
            statSync: () => ({}),
            lstatSync: () => statFile,
        })
        fsP.createReadStream = () => fakeErrStream(null)
        let f = await imp('fsCopyFileCore')
        let res = await run(() => f('x', fxp('y.txt'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts }
    },
    CF08: async () => {
        mkFx()
        fs.writeFileSync(fxp('deny.txt'), 'abc')
        denyRD(fxp('deny.txt'))
        let { fsP, streams } = captureFs()
        let f = await imp('fsCopyFileCore')
        let res = await run(() => f(fxp('deny.txt'), fxp('out.txt'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },
    CF09: async () => {
        mkFx()
        fs.writeFileSync(fxp('a.txt'), 'a')
        let f = await imp('fsCopyFile')
        return { res: await run(() => f(fxp('a.txt'), undefined, { useSync: false })) }
    },
    CF10: async () => {
        mkFx()
        fs.writeFileSync(fxp('a.txt'), 'a')
        let f = await imp('fsCopyFileCore')
        let o = {}
        for (let [k, v] of [['null', null], ['undefined', undefined], ['empty', '']]) {
            o[k] = await run(() => f(fxp('a.txt'), fxp('b.txt'), { path, fs: { ...fs, copyFileSync: thrower(v) } }))
        }
        return o
    },
    CF11: async () => {
        //寫入流之建構子同步拋錯(注入之createWriteStream拋Error; 原以fpTar含NUL觸發, 現無效路徑已於入口拒收而不建立讀取流, R-FS-INVALID-PATH-01): 已建立之讀取流須銷毀(外審 opus F01)
        mkFx()
        fs.writeFileSync(fxp('a.txt'), 'abc'.repeat(1000))
        let { fsP, streams } = captureFs({
            createWriteStream: () => {
                throw new Error('ws ctor boom')
            },
        })
        let f = await imp('fsCopyFileCore')
        let res = await run(() => f(fxp('a.txt'), fxp('x.txt'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },

    //======== fsCopyFolder(Core) ========
    CD01: async () => {
        let f = await imp('fsCopyFolder')
        let p = fxp('nopeDir')
        return { p, res: await run(() => f(p, fxp('tar'), { useSync: false })) }
    },
    CD02: async () => {
        //寫入流開啟失敗(EISDIR, 於讀取流與寫入流皆已建立之後): 寫入流改開既有資料夾(見captureFs); 目標之上層為檔案、目標檔名已是資料夾者皆不開串流, 見CD02P、CD02Q
        mkFx()
        fs.mkdirSync(fxp('src'))
        fs.writeFileSync(fxp('src', 'a.txt'), 'abc'.repeat(1000))
        fs.mkdirSync(fxp('dir'))
        let { fsP, streams } = captureFs({}, fxp('dir'))
        let f = await imp('fsCopyFolderCore')
        let res = await run(() => f(fxp('src'), fxp('tar'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },
    CD02P: async () => {
        //目標之上層為檔案: 建立目標資料夾即失敗(原生錯誤), 不開任何串流(R-FS-MKDIR-CHK-01)
        mkFx()
        fs.mkdirSync(fxp('src'))
        fs.writeFileSync(fxp('src', 'a.txt'), 'abc'.repeat(1000))
        fs.writeFileSync(fxp('fileP.txt'), 'p')
        let { fsP, streams } = captureFs()
        let f = await imp('fsCopyFolderCore')
        let res = await run(() => f(fxp('src'), fxp('fileP.txt', 'sub'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },
    CD02Q: async () => {
        //目標檔名已是資料夾: 開啟寫入流之前即回報, 不開任何串流(R-FS-STATEERR-01)
        mkFx()
        fs.mkdirSync(fxp('src'))
        fs.writeFileSync(fxp('src', 'a.txt'), 'abc'.repeat(1000))
        fs.mkdirSync(fxp('tar', 'a.txt'), { recursive: true })
        let { fsP, streams } = captureFs()
        let f = await imp('fsCopyFolderCore')
        let res = await run(() => f(fxp('src'), fxp('tar'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },
    CD03: async () => {
        mkFx()
        fs.mkdirSync(fxp('src'))
        fs.writeFileSync(fxp('src', 'a.txt'), 'a')
        fs.writeFileSync(fxp('fileP.txt'), 'p')
        let f = await imp('fsCopyFolder')
        return { res: await run(() => f(fxp('src'), fxp('fileP.txt', 'sub'))) }
    },
    CD04: async () => {
        let f = await imp('fsCopyFolder')
        return { res: await run(() => f('x', fxp('tar'), { useSync: false, fs: lstatBoom() })) }
    },
    CD05: async () => {
        mkFx()
        fs.mkdirSync(fxp('src'))
        denyRD(fxp('src'))
        let f = await imp('fsCopyFolder')
        return { res: await run(() => f(fxp('src'), fxp('tar'), { useSync: false })) }
    },
    CD06: async () => {
        let f = await imp('fsCopyFolder')
        return { res: await run(() => f('x', fxp('tar'), { fs: lstatBoom() })) }
    },
    CD07: async () => {
        mkFx()
        fs.mkdirSync(fxp('src'))
        fs.writeFileSync(fxp('src', 'deny.txt'), 'abc')
        denyRD(fxp('src', 'deny.txt'))
        let { fsP, streams } = captureFs()
        let f = await imp('fsCopyFolderCore')
        let res = await run(() => f(fxp('src'), fxp('tar'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },
    CD08: async () => {
        mkFx()
        fs.mkdirSync(fxp('src'))
        fs.writeFileSync(fxp('src', 'a.txt'), 'a')
        let { fsP, streams } = captureFs()
        fsP.createReadStream = () => fakeErrStream(null)
        let f = await imp('fsCopyFolderCore')
        let res = await run(() => f(fxp('src'), fxp('tar'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts }
    },
    CD09: async () => {
        mkFx()
        fs.mkdirSync(fxp('src'))
        let f = await imp('fsCopyFolderCore')
        let o = {}
        for (let [k, v] of [['null', null], ['undefined', undefined]]) {
            o[k] = await run(() => f(fxp('src'), fxp('tar'), { path, fs: { ...fs, readdirSync: thrower(v) } }))
        }
        return o
    },
    CD10: async () => {
        //寫入流之建構子同步拋錯(注入之createWriteStream拋Error; 原以目標夾名含NUL觸發, 現無效路徑已於入口拒收): 已建立之讀取流須銷毀(外審 opus F01, CF11 對稱)
        mkFx()
        fs.mkdirSync(fxp('src'))
        fs.writeFileSync(fxp('src', 'a.txt'), 'abc'.repeat(1000))
        let { fsP, streams } = captureFs({
            createWriteStream: () => {
                throw new Error('ws ctor boom')
            },
        })
        let f = await imp('fsCopyFolderCore')
        let res = await run(() => f(fxp('src'), fxp('tar'), { path, fs: fsP, useSync: false }))
        let sts = await closedState(streams)
        return { res, streams: sts, active: activeFs() }
    },

    //======== fsSrlog ========
    EV02: async () => {
        mkFx()
        let f = (await imp('fsSrlog'))({ fdLog: fxp('log'), useLoc: false })
        let o = { a: 1 }
        o.self = o
        let res = await run(() => f('x', o))
        await sleep(200)
        return { res }
    },
    EV03: async () => {
        mkFx()
        fs.writeFileSync(fxp('fileP.txt'), 'p')
        let f = (await imp('fsSrlog'))({ fdLog: fxp('fileP.txt', 'log'), useLoc: false })
        let res = await run(() => f('x'))
        await sleep(200)
        return { res }
    },
    //EV04: useLoc=true而呼叫堆疊中無呼叫端之file:位置(以setImmediate直接排程呼叫log函數): 同步拋Error('can not parse stackLines')(JSDoc), 其前之診斷經getDiag出口(twsm1b: 只出label, 堆疊行不輸出)
    EV04: async () => {
        mkFx()
        let f = (await imp('fsSrlog'))({ fdLog: fxp('log'), useLoc: true })
        setImmediate(f, 'x')
        await sleep(200)
        return { done: true }
    },

    //======== fsWriteJson ========
    RO17: async () => {
        mkFx()
        let f = await imp('fsWriteJson')
        let o = {}
        let e = new Error('boom')
        o.error = await run(() => f(fxp('e.json'), { toJSON: thrower(e) }))
        o.errorSame = null
        try {
            o.errorSame = f(fxp('e2.json'), { toJSON: thrower(e) }).error === e
        }
        catch (err) {}
        o.str = await run(() => f(fxp('s.json'), { toJSON: thrower('str') }))
        return o
    },
    RO18: async () => {
        mkFx()
        let f = await imp('fsWriteJson')
        let p = fxp('x.json')
        let res = await run(() => f(p, { toJSON: thrower(null) }))
        return { res, written: fs.existsSync(p) }
    },
    RO19: async () => {
        mkFx()
        let f = await imp('fsWriteJson')
        let p = fxp('x.json')
        let res = await run(() => f(p, { toJSON: thrower(undefined) }))
        return { res, written: fs.existsSync(p) }
    },
    RO19b: async () => {
        mkFx()
        let f = await imp('fsWriteJson')
        let p = fxp('x.json')
        let res = await run(() => f(p, { toJSON: thrower('') }))
        return { res, written: fs.existsSync(p) }
    },

    //======== fsReadTextCore、fsWriteTextCore、fsCreateFileCore ========
    RO22: async () => {
        let f = await imp('fsReadTextCore')
        let o = {}
        for (let [k, v] of [['null', null], ['undefined', undefined]]) {
            o[k] = await run(() => f('x', { fs: { readFileSync: thrower(v) } }))
        }
        return o
    },
    RO23: async () => {
        mkFx()
        let f = await imp('fsWriteTextCore')
        let o = {}
        for (let [k, v] of [['null', null], ['undefined', undefined]]) {
            o[k] = await run(() => f(fxp(k + '.txt'), 'x', { fs: { ...fs, writeFileSync: thrower(v) } }))
        }
        return o
    },
    RO24: async () => {
        mkFx()
        let f = await imp('fsCreateFileCore')
        let o = {}
        for (let [k, v] of [['null', null], ['undefined', undefined]]) {
            o[k] = await run(() => f(fxp(k + '.txt'), 'x', { fs: { ...fs, writeFileSync: thrower(v) } }))
        }
        return o
    },

    //======== R-FS-RESULT-01之5補齊(fso2): 實際操作之fs函數拋出null、undefined、Error ========
    RO25: () => opThrowCase('fsDeleteFileCore', 'unlinkSync', (k) => [mkFile(k + '.txt')]),
    RO26: () => opThrowCase('fsDeleteFolderCore', 'rmSync', (k) => [mkDir(k)], true), //ws765c起另需opt.path(rmTree之join)
    RO27: () => opThrowCase('fsCreateFolderCore', 'mkdirSync', (k) => [fxp(k)]),
    RO28: () => opThrowCase('fsRenameFileCore', 'renameSync', (k) => [mkFile(k + '.txt'), fxp(k + '-new.txt')]),
    RO29: () => opThrowCase('fsRenameFolderCore', 'renameSync', (k) => [mkDir(k), fxp(k + '-new')]),
    RO30: () => opThrowCase('fsCleanFolderCore', 'readdirSync', (k) => [mkDir(k)], true),
    RO39: async () => {
        //真Error(跨realm、無原型)之判定(外審 opus F03): 以_isRealError判定, 同R-CODEC-ERR-01規則1之真Error; 帶字串code者(crossRealm, ENOENT)為Node原生錯誤, 回新建之Error(固定訊息, 只保留code, R-FS-ERRMSG-01), 不得轉成字串而失去code; 無code者(nullProto)原樣
        mkFx()
        let vm = await import('vm')
        let f = await imp('fsDeleteFileCore')
        let cross = vm.runInNewContext('let e = new Error("x"); e.code = "ENOENT"; e')
        let nullProto = Object.setPrototypeOf(new Error('np'), null)
        let o = {}
        for (let [k, v] of [['crossRealm', cross], ['nullProto', nullProto]]) {
            let r = f(mkFile(k + '.txt'), { fs: { ...fs, unlinkSync: thrower(v) } })
            let isObj = typeof r.error === 'object' && r.error !== null
            o[k] = { same: r.error === v, code: isObj ? r.error.code : undefined, message: isObj ? r.error.message : undefined }
        }
        return o
    },
    RO30b: async () => {
        //目標不存在而自動建立時mkdirSync拋null: fsCreateFolderCore之error須truthy, 否則fsCleanFolderCore之if (r.error)不成立而回success
        mkFx()
        let f = await imp('fsCleanFolderCore')
        let p = fxp('create-null')
        let res = await run(() => f(p, { path, fs: { ...fs, mkdirSync: thrower(null) } }))
        return { res, created: fs.existsSync(p) }
    },

    //======== R-FS-RESULT-01之7(fso2): 前置檢查之lstatSync拋錯時不同步拋出而回{ error } ========
    RO31: () => lstatThrowCase('fsDeleteFileCore', (k) => [mkFile(k + '.txt')]),
    RO32: () => lstatThrowCase('fsDeleteFolderCore', (k) => [mkDir(k)], true),
    RO33: () => lstatThrowCase('fsCreateFolderCore', (k) => [mkDir(k)]),
    RO34: () => lstatThrowCase('fsRenameFileCore', (k) => [mkFile(k + '.txt'), fxp(k + '-new.txt')]),
    RO35: () => lstatThrowCase('fsRenameFolderCore', (k) => [mkDir(k), fxp(k + '-new')]),
    RO36: () => lstatThrowCase('fsCleanFolderCore', (k) => [mkDir(k)], true),
    RO37: () => lstatThrowCase('fsWriteTextCore', (k) => [fxp(k + '.txt'), 'x']),
    RO38: () => lstatThrowCase('fsCreateFileCore', (k) => [fxp(k + '.txt'), 'x']),
}

//mkFile、mkDir, 於夾具內建立檔案或資料夾並回傳其路徑(前置檢查以真實statSync通過)
function mkFile(name) {
    let p = fxp(name)
    fs.writeFileSync(p, 'x')
    return p
}
function mkDir(name) {
    let p = fxp(name)
    fs.mkdirSync(p)
    return p
}

//docFlowCase, fsBuildWriteStreamText依JSDoc範例之流程(create→write→write→end→await pm)整段包try呼叫(呼叫端之寫法: 任一步同步拋出即跳至catch而不再await pm)
//  stage為拋出(或完成)時之步驟, end為end()之結果(1.5秒未settle為pending), caught為所捕捉之值(經dv, 為Error者另附code); writeAfter為true時於end之後(串流已出錯)再write一次
async function docFlowCase(fp, writeAfter) {
    let b = (await imp('fsBuildWriteStreamText'))()
    let stage = 'create'
    let end = null
    let caught = null
    try {
        let pm = b.create(fp)
        stage = 'write'
        b.write('abc')
        b.write('中文')
        stage = 'end'
        end = await settle(b.end(), 1500)
        if (writeAfter) {
            stage = 'writeAfterError'
            b.write('late')
        }
        stage = 'awaitPm'
        await pm
        stage = 'done'
    }
    catch (e) {
        caught = { ...dv(e), ...codeOf(e) }
    }
    return { stage, end, caught }
}

//opThrowCase, 注入之fs以真實fs為底, 僅實際操作之op(unlinkSync、rmSync、mkdirSync、renameSync、readdirSync)拋出null、undefined、Error('boom'), 逐值呼叫name之函數(prep(k)回傳opt以外之參數)
async function opThrowCase(name, op, prep, withPath = false) {
    mkFx()
    let f = await imp(name)
    let o = {}
    for (let [k, v] of [['null', null], ['undefined', undefined], ['Error', new Error('boom')]]) {
        let args = prep(k)
        let opt = { fs: { ...fs, [op]: thrower(v) } }
        if (withPath) {
            opt.path = path
        }
        o[k] = await run(() => f(...args, opt))
    }
    return o
}

//lstatThrowCase, 注入之fs以真實fs為底(statSync真實, 故標的存在), 僅lstatSync拋出Error('lstat boom')、null, 逐值呼叫name之函數(prep(k)回傳opt以外之參數)
async function lstatThrowCase(name, prep, withPath = false) {
    mkFx()
    let f = await imp(name)
    let o = {}
    for (let [k, v] of [['Error', new Error('lstat boom')], ['null', null]]) {
        let args = prep(k)
        let opt = { fs: { ...fs, lstatSync: thrower(v) } }
        if (withPath) {
            opt.path = path
        }
        o[k] = await run(() => f(...args, opt))
    }
    return o
}

//optUnreadableCase, opt本身或其屬性不可讀(R-FS-REJECT-01 規則2、R-FS-RESULT-01 規則7, 外審 opus F02): 以getter拋Error('getter boom')之opt(屬性名key, 預設fs)、已撤銷之Proxy逐形呼叫name之函數
//  useSyncFalse為true時另加getterAsync形({ useSync: false }而key之getter拋錯, 結果物件須以Promise resolve); prep()回傳opt以外之參數, 一律為本案夾具資料夾內不存在之路徑(不建夾具, 不以repo內既有檔為標的)
async function optUnreadableCase(name, prep, { key = 'fs', useSyncFalse = false } = {}) {
    let f = await imp(name)
    let mkGetter = (base) => Object.defineProperty(base, key, { enumerable: true, get: thrower(new Error('getter boom')) })
    let forms = { getter: mkGetter({}), revoked: revoked() }
    if (useSyncFalse) {
        forms.getterAsync = mkGetter({ useSync: false })
    }
    if (name.endsWith('Core')) {
        //缺相依之回報, 供Core之比對基準(R-FS-DEPS-01 規則7); 對外函數給{}會取內建相依實際執行, 故不呼叫
        forms.none = {}
        if (useSyncFalse) {
            forms.noneAsync = { useSync: false }
        }
    }
    let o = {}
    for (let [k, opt] of Object.entries(forms)) {
        o[k] = await run(() => f(...prep(), opt))
    }
    return o
}

//OU-<函數>, 各函數之opt不可讀案例(prep與選項見optUnreadableCase)
let ouSpecs = [
    ['fsMergeFiles', () => [[fxp('s0')], fxp('o.bin')]],
    ['fsMergeFilesCore', () => [[fxp('s0')], fxp('o.bin')]],
    ['fsDownloadFileCore', () => ['http://127.0.0.1:1/x', fxp('x.bin')]],
    ['fsCopyFile', () => [fxp('nope.txt'), fxp('x.txt')], { useSyncFalse: true }],
    ['fsCopyFileCore', () => [fxp('nope.txt'), fxp('x.txt')], { useSyncFalse: true }],
    ['fsCopyFolder', () => [fxp('nopeDir'), fxp('tar')], { useSyncFalse: true }],
    ['fsCopyFolderCore', () => [fxp('nopeDir'), fxp('tar')], { useSyncFalse: true }],
    ['fsCreateFile', () => [fxp('a.txt'), 'x']],
    ['fsCreateFileCore', () => [fxp('a.txt'), 'x']],
    ['fsCleanFolderCore', () => [fxp('d')]],
    ['fsDeleteFileCore', () => [fxp('nope.txt')]],
    ['fsCreateFolderCore', () => [fxp('d')]],
    ['fsDeleteFolderCore', () => [fxp('nopeDir')]],
    ['fsRenameFileCore', () => [fxp('a.txt'), fxp('b.txt')]],
    ['fsRenameFolderCore', () => [fxp('a'), fxp('b')]],
    ['fsReadTextCore', () => [fxp('a.txt')]],
    ['fsWriteTextCore', () => [fxp('a.txt'), 'x']],
    ['fsWriteJson', () => [fxp('a.json'), { a: 1 }], { key: 'useFormat' }], //fsWriteJson只讀opt.useFormat(不讀fs)
]
for (let [name, prep, o] of ouSpecs) {
    cases['OU-' + name] = () => optUnreadableCase(name, prep, o)
}

//看門狗: 整案逾時(案例本身之settle皆有逾時, 此為最後防線)即輸出watchdog結果並結束
let wd = setTimeout(() => {
    console.log('@@R@@' + JSON.stringify({ out: { watchdog: true }, unhandled, uncaught, cleanupError: null }))
    process.exit(0)
}, 40000)

//logs, 案例期間console.log與console.error之內容(fsSrlog之失敗記錄, R-FS-REJECT-01之7; twsm1b起經getDiag出口寫console.error, 純物件之安全摘要以JSON記錄), 結果行輸出前還原
let logs = []
let clOrig = console.log
let ceOrig = console.error
let recLog = (...a) => {
    try {
        logs.push(a.map((x) => (typeof x === 'string' ? x : (x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype ? JSON.stringify(x) : safeStr(x)))).join(' '))
    }
    catch (e) {}
}
console.log = recLog
console.error = recLog

let out
let cleanupError = null
try {
    if (!Object.prototype.hasOwnProperty.call(cases, caseName)) {
        throw new Error('unknown case: ' + caseName)
    }
    out = await cases[caseName]()
}
catch (e) {
    out = { runnerError: safeStr(e) }
}
finally {
    //逆序執行登記之清理, 再刪除本案夾具資料夾(不動_tmp根目錄); 失敗不吞掉, 記入結果由runFsFail擲出
    for (let fn of cleanups.reverse()) {
        try {
            await fn()
        }
        catch (e) {
            cleanupError = (cleanupError ? cleanupError + '; ' : '') + safeStr(e)
        }
    }
    try {
        fs.rmSync(fx, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
    catch (e) {
        cleanupError = (cleanupError ? cleanupError + '; ' : '') + safeStr(e)
    }
}
await sleep(100) //收集延後之未處理rejection(nohandler模式下即於此使行程以離開碼1結束)
console.log = clOrig
console.error = ceOrig
clearTimeout(wd)
console.log('@@R@@' + JSON.stringify({ out, logs, unhandled, uncaught, cleanupError }))
process.exit(0)
