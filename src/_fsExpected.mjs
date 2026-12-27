import plainKind from './_plainKind.mjs'
import iseint from './iseint.mjs'
import readNewKey from './_optNewKey.mjs'
import fsGetFileHashCore from './fsGetFileHashCore.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'


//本檔為內部使用, 不由index匯出: fsCopyFileSafe系之opt.expected(就位前以預期之雜湊與大小驗證; 排程第895項B10)


//MSG_EXPECTED, 種類描述
let MSG_EXPECTED = 'an object with sha256 (64 hex characters) and/or size (a non-negative integer)'


//MSG_SIZE, MSG_SHA, 驗證不符之固定訊息(不帶預期值與實際值)
let MSG_SIZE = 'verification failed: size differs from opt.expected.size'
let MSG_SHA = 'verification failed: sha256 differs from opt.expected.sha256'


//readExpected, 回傳{ err, expected }: expected為null(未給)或{ sha256: 小寫64字元|null, size: number|null }; 決定寫入內容之鍵, 給了而無效即回訊息(不視為未給); 含sha256、size以外之鍵(如sha512)者亦無效, 免以為已驗而未驗
function readExpected(opt) {
    let out = null
    let check = (v) => {
        if (plainKind(v) !== 'plain') {
            return false
        }
        let ks = Object.keys(v)
        if (ks.some((k) => k !== 'sha256' && k !== 'size')) {
            return false
        }
        let sha = Object.prototype.hasOwnProperty.call(v, 'sha256') ? v.sha256 : undefined
        let size = Object.prototype.hasOwnProperty.call(v, 'size') ? v.size : undefined
        let hasSha = sha !== undefined && sha !== null
        let hasSize = size !== undefined && size !== null
        if (!hasSha && !hasSize) {
            return false
        }
        if (hasSha && !(typeof sha === 'string' && /^[0-9a-fA-F]{64}$/.test(sha))) {
            return false
        }
        if (hasSize && !iseint(size, { min: 0 })) {
            return false
        }
        out = { sha256: hasSha ? sha.toLowerCase() : null, size: hasSize ? Number(size) : null }
        return true
    }
    let r = readNewKey(opt, 'expected', check, MSG_EXPECTED)
    return { err: r.err, expected: out }
}


//depsOfExpected, 驗證所需之相依清單: sha256須openSync、readSync、closeSync與crypto.createHash
function depsOfExpected(expected) {
    if (expected === null || expected.sha256 === null) {
        return { fs: [], crypto: [] }
    }
    return { fs: ['openSync', 'readSync', 'closeSync'], crypto: ['createHash'] }
}


//verifyExpected, 驗證fp之大小與sha256, 不符回固定訊息之Error(代碼E_SIZE_MISMATCH、E_HASH_MISMATCH, R-FS-STATEERR-01), 相符回null; 讀取失敗拋錯
function verifyExpected(fp, expected, { fs, crypto }) {
    if (expected.size !== null) {
        if (fs.lstatSync(fp).size !== expected.size) {
            return fsStateErr(MSG_SIZE, 'E_SIZE_MISMATCH')
        }
    }
    if (expected.sha256 !== null) {
        if (fsGetFileHashCore(fp, { fs, crypto, type: 'sha256', useSync: true }) !== expected.sha256) {
            return fsStateErr(MSG_SHA, 'E_HASH_MISMATCH')
        }
    }
    return null
}


export { readExpected, depsOfExpected, verifyExpected }
