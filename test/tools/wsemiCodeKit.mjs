import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import pmTimeout from '../../src/pmTimeout.mjs'
import fsAppendLineCore from '../../src/fsAppendLineCore.mjs'
import fsWriteTextAtomicCore from '../../src/fsWriteTextAtomicCore.mjs'
import fsDownloadFileVerify from '../../src/fsDownloadFileVerify.mjs'
import fsEnsureBinsCore from '../../src/fsEnsureBinsCore.mjs'
import zipStore from './zipStore.mjs'


//wsemiCodeKit.mjs: 本套件各固定代碼(CODES.WSEMI)之真實觸發, 供getDiagBriefErr與chkFsResult之測試共用(新增代碼而未於此附觸發者, getDiagBriefErr之測試轉紅)
//  錯誤一律由本套件之函數產生(拋出、reject、結果物件之error或leftovers內之error), 不由測試自建; 以注入之fs、fetch、spawn造成失敗, 不連網、不起外部程式


//sha, sha256之十六進位
let sha = (b) => {
    return crypto.createHash('sha256').update(b).digest('hex')
}


//errOf, 執行f並取其錯誤: 拋出、reject者為所拋之值, 結果物件者為其error; 皆無者回傳null
let errOf = async (f) => {
    try {
        let r = await f()
        return r !== null && typeof r === 'object' && r.error ? r.error : null
    }
    catch (err) {
        return err
    }
}


//sysErr, 注入之fs所拋之系統錯誤(訊息帶路徑, 供驗證不外流)
let sysErr = (code) => {
    return Object.assign(new Error(`${code}: fake, open 'C:\\secret\\x'`), { code })
}


//genWsemiCodeTriggers, 產生{ 代碼: 取得該錯誤之函數 }; fd為本次專用且已存在之暫存資料夾之絕對路徑(各觸發只寫入其下, 由呼叫端清除)
let genWsemiCodeTriggers = (fd) => {
    let n = 0
    let body = Buffer.from('wsemi code kit body')
    let U = 'https://example.invalid/a.bin'

    //fx, 每次觸發專用之子資料夾
    let fx = () => {
        n++
        let d = path.join(fd, `k${n}`)
        fs.mkdirSync(d, { recursive: true })
        return d
    }

    //dl, 經fsDownloadFileVerify(注入fetch, 只試1次)
    let ok = async () => new Response(body, { headers: { 'content-length': String(body.length) } })
    let dl = (expected, opt = {}) => {
        return errOf(() => fsDownloadFileVerify(U, path.join(fx(), 'a.bin'), expected, { fetch: ok, maxAttempts: 1, retryDelayMs: 1, ...opt }))
    }
    let exp = { sha256: sha(body), size: body.length }

    //ens, 經fsEnsureBinsCore(注入fetch、spawn)
    let C = '0123456789abcdef0123456789abcdef01234567'
    let member = Buffer.from('member')
    let zip = zipStore([{ name: 'v/k.exe', data: member }])
    let mfTool = { schema: 1, pkg: 'w-t', mode: 'pinned', repo: 'o/w-t', commit: C, files: [{ name: 'tool.exe', path: 'bin/tool.exe', sha256: sha(body), size: body.length }] }
    let mfZip = { ...mfTool, files: [{ name: 'k.exe', url: 'https://github.com/o/k/releases/download/v1/k.zip', sha256: sha(zip), size: zip.length, extract: { type: 'zip', member: 'v/k.exe', sha256: sha(member), size: member.length } }] }
    let ens = (manifest, opt = {}) => {
        return errOf(() => fsEnsureBinsCore(manifest, {
            fs,
            path,
            crypto,
            Readable,
            pipeline,
            spawn: () => {
                throw sysErr('ENOENT')
            },
            env: {},
            pkgRoot: fx(),
            fetch: ok,
            maxAttempts: 1,
            retryDelayMs: 1,
            ...opt,
        }))
    }

    //append, 經fsAppendLineCore附寫至既有檔
    let append = (over) => {
        let fp = path.join(fx(), 'a.txt')
        fs.writeFileSync(fp, 'line1\n')
        return errOf(() => fsAppendLineCore(fp, 'line2', { fs: { ...fs, ...over }, path }))
    }

    //leftover, 經fsWriteTextAtomicCore寫入失敗而暫存檔未能清除者, 取leftovers首項之error
    let leftover = (mk) => {
        let r = fsWriteTextAtomicCore(path.join(fx(), 'a.txt'), 'x', { fs: { ...fs, ...mk }, path, retries: 0 })
        return Array.isArray(r.leftovers) && r.leftovers.length > 0 ? r.leftovers[0].error : null
    }

    return {
        TIMEOUT: () => errOf(() => pmTimeout(new Promise(() => {}), 1)),
        E_ARG: () => ens(''),
        E_EXPECTED: () => dl(() => 'not an expected object'),
        E_EXTRACT: () => ens(mfZip, { fetch: async () => new Response(zip, { headers: { 'content-length': String(zip.length) } }) }),
        E_FS: () => dl(exp, {
            fs: {
                ...fs,
                createWriteStream: () => {
                    throw sysErr('EPERM')
                },
            },
        }),
        E_HASH_MISMATCH: () => dl({ ...exp, sha256: '0'.repeat(64) }),
        E_HTTP: () => dl(exp, { fetch: async () => new Response('', { status: 404 }) }),
        E_LOCK_TIMEOUT: () => {
            //他方(以本行程之PID代表存活者)持有同一檔之鎖, 等候上限由totalMs推得
            let pkgRoot = fx()
            let L = path.join(pkgRoot, 'bin-cache', `.lock-${sha(Buffer.from(`f/${sha(body)}/tool.exe`, 'utf8')).slice(0, 32)}`)
            fs.mkdirSync(L, { recursive: true })
            fs.writeFileSync(path.join(L, 'owner.json'), JSON.stringify({ v: 1, host: '', pid: process.pid, at: Date.now(), limitMs: 3600000, token: 'crafted-alive' }))
            return ens(mfTool, { pkgRoot, totalMs: 50 })
        },
        E_MANIFEST: () => ens({ schema: 1 }),
        E_NETWORK: () => dl(exp, {
            fetch: async () => {
                throw Object.assign(new TypeError('fetch failed'), { cause: sysErr('ECONNREFUSED') })
            },
        }),
        E_NO_ID: () => leftover({
            lstatSync: (p, o) => {
                if (o !== undefined && o !== null && o.bigint === true) {
                    throw sysErr('EPERM') //取不到暫存檔之識別
                }
                return fs.lstatSync(p, o)
            },
            renameSync: () => {
                throw sysErr('EIO')
            },
        }),
        E_OFFLINE_MISSING: () => ens(mfTool, { offline: true }),
        E_READ_TAIL: () => append({ readSync: () => 0 }),
        E_RENAME: () => dl(exp, {
            fs: {
                ...fs,
                renameSync: () => {
                    throw sysErr('EXDEV')
                },
            },
        }),
        E_REPLACED: () => leftover({
            renameSync: (tmp) => {
                fs.renameSync(tmp, `${tmp}.moved`) //就位之際暫存檔被他方換成另一檔
                fs.writeFileSync(tmp, 'other')
                throw sysErr('EIO')
            },
        }),
        E_SIZE_MISMATCH: () => dl({ ...exp, size: body.length + 1 }),
        E_TIMEOUT: () => dl(exp, { fetch: () => new Promise(() => {}), stallMs: 30 }),
        E_TIMEOUT_TOTAL: () => dl(() => new Promise(() => {}), { totalMs: 30 }),
        E_WRITE_PARTIAL: () => append({ writeSync: () => 1 }),
    }
}


export { genWsemiCodeTriggers, errOf, sysErr }
