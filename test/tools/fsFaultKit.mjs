//fsFaultKit.mjs: 讀不到狀態(R-FS-STATE-01)之測試用替身: 以真fs為底, 只使指定之一個路徑之讀取類方法拋錯, 其餘照真fs
import fs from 'fs'
import path from 'path'


//CODES, 讀不到狀態之錯誤碼(ENOENT、ENOTDIR以外)
let CODES = ['EPERM', 'EACCES', 'EBUSY', 'EMFILE', 'UNKNOWN', 'ELOOP', 'ENAMETOOLONG']


//READS、WRITES, 取狀態與列舉之方法, 與寫入、改名、刪除、建立類之方法
let READS = ['lstatSync', 'statSync', 'realpathSync', 'readdirSync']
let WRITES = ['writeFileSync', 'openSync', 'writeSync', 'createWriteStream', 'copyFileSync', 'renameSync', 'unlinkSync', 'rmSync', 'rmdirSync', 'mkdirSync']


//nativeErr, 帶路徑之Node原生錯誤之仿製
let nativeErr = (code, p = 'C:\\secret') => Object.assign(new Error(`${code}: some text, lstat '${p}'`), { code, path: p, syscall: 'lstat' })


//faultFs, 真fs之替身: 對路徑fpBad(字串, 或多個路徑之陣列)之methods所列方法拋出mkErr(該次呼叫之選項)所回之錯誤(回null者照常), rec記命中(hits)、對該路徑之各讀取類方法之呼叫次數(reads)與寫入類方法之呼叫次數(writes)
let faultFs = (fpBad, methods, mkErr) => {
    let bads = [fpBad].flat().map((v) => path.resolve(v))
    let rec = { hits: 0, writes: 0, reads: Object.fromEntries(READS.map((name) => [name, 0])) }
    let read = (name, f) => (p, ...a) => {
        if (bads.includes(path.resolve(String(p)))) {
            rec.reads[name]++
            let err = methods.includes(name) ? mkErr(...a) : null
            if (err !== null) {
                rec.hits++
                throw err
            }
        }
        return f(p, ...a)
    }
    let o = { ...fs }
    for (let name of READS) {
        o[name] = read(name, fs[name])
    }
    o.realpathSync.native = read('realpathSync', fs.realpathSync.native)
    for (let name of WRITES) {
        o[name] = (...a) => {
            rec.writes++
            return fs[name](...a)
        }
    }
    return { fs: o, rec }
}


//faultRealFs, 就地改寫本行程之fs(供不收注入fs之函數): names所列之方法於呼叫前先取fault(方法名, 絕對路徑)之回傳, 為錯誤者拋出, 為null者照常; 回傳還原函數, 須於finally呼叫(只影響本行程, 同檔之測試依序執行)
let faultRealFs = (names, fault) => {
    let origs = names.map((name) => [name, fs[name]])
    for (let [name, f] of origs) {
        fs[name] = (p, ...a) => {
            let err = fault(name, path.resolve(String(p)))
            if (err !== null) {
                throw err
            }
            return f(p, ...a)
        }
    }
    return () => {
        for (let [name, f] of origs) {
            fs[name] = f
        }
    }
}


export { CODES, READS, WRITES, nativeErr, faultFs, faultRealFs }
