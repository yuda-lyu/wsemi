//fsDeleteFileSafe(Core)、fsDeleteFolderSafe(Core)之測試共用(ws765b): 依序回應之注入fs、只記錄不刪除之替身、事件摘要、受保護路徑之寫法全集
//  夾具一律在test/_tmp/fsSafe/<名稱>之下(fsSafeKit之mkRoot、rmRoot); 受保護路徑只交給只記錄之替身, 不以真實fs對根、UNC、'.'、'..'呼叫任何刪除
import fs from 'fs'
import { mkErr } from './fsSafeKit.mjs'


//seqFs, 以實體fs為底, 主操作方法op(unlinkSync或rmSync)之第k次呼叫依plan[k-1]動作並記錄: 'ok'或超出plan者照常、錯誤碼字串者拋帶該code之Error(訊息含路徑, 以驗不外洩)、'gone'先以實體fs刪除標的再拋ENOENT(他方已刪)、'ghost'拋ENOENT而標的仍在
//  另記錄每次op之引數(args)與其他方法之呼叫(log: [方法, 路徑]); hook(name, args)於每次呼叫前執行(供嘗試間之替換)
function seqFs(op, plan, { hook = null, base = fs } = {}) {
    let st = { n: 0, args: [], log: [] }
    let f = { ...base }
    for (let m of ['lstatSync', 'readdirSync', 'rmdirSync']) {
        f[m] = (...a) => {
            st.log.push([m, a[0]])
            if (hook) {
                hook(m, a)
            }
            return base[m](...a)
        }
    }
    f[op] = (...a) => {
        st.n++
        st.args.push(a)
        st.log.push([op, a[0]])
        if (hook) {
            hook(op, a)
        }
        let k = plan[st.n - 1]
        if (k === undefined || k === 'ok') {
            return base[op](...a)
        }
        if (k === 'gone') {
            base.rmSync(a[0], { recursive: true, force: true })
            k = 'ENOENT'
        }
        else if (k === 'ghost') {
            k = 'ENOENT'
        }
        let e = mkErr(k)
        e.message = `fake ${k}, ${op} '${a[0]}'`
        e.path = a[0]
        throw e
    }
    return { fs: f, st }
}


//recFs, 只記錄不刪除之替身: 每個方法之呼叫皆記入calls; lstatSync回報為kind('dir'或'file')之狀態, 其餘方法不做事(readdirSync回空陣列, realpathSync回原路徑)
//  經unlinkSync、rmSync、rmdirSync刪除過之路徑, 其後之lstatSync拋ENOENT(同真實檔案系統; 刪除類函數於刪除後確認項目已不存在, R-FS-SAFE-01規則20)
function recFs(kind = 'dir') {
    let calls = []
    let gone = new Set()
    let stat = { isSymbolicLink: () => false, isDirectory: () => kind === 'dir', isFile: () => kind === 'file' }
    let f = {}
    for (let m of ['statSync', 'lstatSync', 'readdirSync', 'realpathSync', 'rmdirSync', 'rmSync', 'unlinkSync', 'mkdirSync', 'copyFileSync', 'renameSync']) {
        f[m] = (p) => {
            calls.push([m, p])
            if (m === 'unlinkSync' || m === 'rmSync' || m === 'rmdirSync') {
                gone.add(p)
            }
            if (m === 'lstatSync' && gone.has(p)) {
                throw mkErr('ENOENT')
            }
            if (m === 'lstatSync' || m === 'statSync') {
                return stat
            }
            if (m === 'readdirSync') {
                return []
            }
            if (m === 'realpathSync') {
                return p
            }
            return undefined
        }
    }
    return { fs: f, calls }
}


//traceOf, 事件紀錄器與摘要: attempts(attempt數)、waits(retry之ms)、codes(retry之code)、steps(出現之step)、done(['ok:reason'])、frozen(皆凍結)
function traceOf() {
    let evs = []
    let onTrace = (e) => {
        evs.push(e)
    }
    let sum = () => ({
        attempts: evs.filter((e) => e.type === 'attempt').length,
        waits: evs.filter((e) => e.type === 'retry').map((e) => e.ms),
        codes: evs.filter((e) => e.type === 'retry').map((e) => e.code),
        steps: [...new Set(evs.filter((e) => e.step !== undefined).map((e) => e.step))],
        done: evs.filter((e) => e.type === 'done').map((e) => `${e.ok}:${e.reason}`),
        frozen: evs.every((e) => Object.isFrozen(e)),
    })
    return { evs, onTrace, sum }
}


//errOf, 結果物件之error摘要: 字串原樣; Error為{ message, code, keys }
function errOf(r) {
    let e = r.error
    if (typeof e === 'string' || e === undefined) {
        return e
    }
    return { message: e.message, code: e.code, keys: Object.keys(e) }
}


//PROTECTED, 受保護路徑之寫法(R-FS-PROTECTED-01): 根、磁碟根與磁碟相對、UNC分享根(含'/'寫法與尾端分隔字元)、\\?\與\\.\、遠端具名管道、最末段為'.'或'..'(含不存在者與'/'寫法)
let PROTECTED = [
    '.', '..', './', '.\\', 'C:', 'c:', 'C:.', 'C:..', 'C:\\', 'C:/', '\\', '/', '//', '\\\\',
    '\\\\?\\C:\\', '\\\\?\\C:', '\\\\?\\UNC\\localhost\\C$', '\\\\?\\unc\\localhost\\C$\\',
    '\\\\localhost\\C$', '\\\\localhost\\C$\\', '//localhost/C$', '//localhost/C$/', '\\\\localhost',
    '\\\\.\\pipe\\x', '\\\\.\\C:\\', '\\\\.\\C:', '\\\\.\\UNC\\localhost\\C$\\x', '\\\\.\\Volume{00000000-0000-0000-0000-000000000000}\\x',
    '\\\\?\\Volume{00000000-0000-0000-0000-000000000000}\\', '\\\\?\\Volume{00000000-0000-0000-0000-000000000000}\\x',
    '\\\\?\\C:\\..\\NUL', '\\\\.\\C:\\..\\NUL', '\\\\?\\C:\\..\\C:\\',
    '\\\\srv\\pipe\\x', '//srv/PIPE/x',
    'nope\\.', 'd\\..', 'd/..', 'C:\\w\\..', 'C:\\w\\.\\', '\\\\localhost\\C$\\w\\..',
]


//NOT_PROTECTED, 對照: 字面判定不得誤擋之一般路徑(UNC分享根之下一層、\\?\與\\.\之磁碟下一層、名稱含點者)
let NOT_PROTECTED = ['C:\\w', 'C:\\w\\a.b', '\\\\localhost\\C$\\w', '\\\\?\\C:\\w', '\\\\.\\C:\\w', '\\\\?\\UNC\\localhost\\C$\\w', 'w...', '.w', '..w']


//NOT_PROTECTED_WRITE, 寫入類之對照: 以點結尾者於Windows上不得建立(R-FS-WINNAME-01), 改為其後另有字元者, 其餘與NOT_PROTECTED相同
let NOT_PROTECTED_WRITE = NOT_PROTECTED.map((v) => (v === 'w...' ? 'w...x' : v))


export { seqFs, recFs, traceOf, errOf, PROTECTED, NOT_PROTECTED, NOT_PROTECTED_WRITE }
