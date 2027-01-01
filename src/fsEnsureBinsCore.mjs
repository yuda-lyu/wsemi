// import fs from 'fs'
import get from 'lodash-es/get.js'
import { fsOptOrNone } from './_fsDepsOpt.mjs'
import { isCallerOptErr, isCallerEnv } from './_ensureBinsOpt.mjs'
import isfun from './isfun.mjs'
import pm2resolve from './pm2resolve.mjs'
import getTrace from './getTrace.mjs'
import optVal from './_optVal.mjs'
import { isBinName, isBinRel, binUrlProblem } from './_binRules.mjs'
import { maskUrlCred } from './_diagKit.mjs'
import { fsErrCode, fsErrCause, fsErrSan } from './_fsErrMsg.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import { realUpDiff } from './_fsUpSeg.mjs'
import fsDownloadFileVerifyCore from './fsDownloadFileVerifyCore.mjs'
import envLookup from './_envLookup.mjs'
import isPidAlive from './isPidAlive.mjs'
import { CWD_MAX, isWinCwdLong } from './_winCwdLong.mjs'
import { PID_MAX } from './_execKillKit.mjs'
import { nowMonoMs } from './_nowMono.mjs'


//manifestMs, extractMs: 取自opt.stallMs與opt.totalMs, opt類參數, 有效數字且為大於0之計時毫秒(isenum, use: 'timer', gt: 0, 可帶小數), 非預期(含0、負數、Infinity、超過計時器上限、'0x10'、包裝物件等)視為未給、改用預設30000與600000, 不報錯、不夾至上限
let RULE_STALL_MS = { fn: 'fsEnsureBins', name: 'opt.stallMs', kind: 'enum', chk: { use: 'timer', gt: 0 } }
let RULE_TOTAL_MS = { fn: 'fsEnsureBins', name: 'opt.totalMs', kind: 'enum', chk: { use: 'timer', gt: 0 } }
//maxAttempts、retryDelayMs之判定與預設同下載核心(原值照交, 由其採用); 此處只供opt.debug為true時警告(核心不收debug)
let RULE_MAX_ATTEMPTS = { fn: 'fsEnsureBins', name: 'opt.maxAttempts', kind: 'eint', chk: { use: 'count', min: 1 } }
let RULE_RETRY_DELAY_MS = { fn: 'fsEnsureBins', name: 'opt.retryDelayMs', kind: 'enum', chk: { use: 'timer' } }


//GitHub原始檔網址之基底, 自有檔之網址為<RAW>/<repo>/<commit或master>/<path>
let RAW = 'https://raw.githubusercontent.com'

//GitHub API之基底, 主幹模式重取清單時以之解析主幹之提交(raw.githubusercontent.com之CDN快取鍵不含查詢字串且不理會no-cache, 只有不同路徑才繞過, 故改取該提交之網址)
let API = 'https://api.github.com'

//主幹模式之分支
let BRANCH = 'master'

//主幹清單之大小上限(位元組)
let MANIFEST_CAP = 1024 * 1024

//GitHub API回傳提交雜湊之大小上限(位元組)
let COMMIT_CAP = 1024

//解壓時每次執行tar之成員參數總長上限(字元), Windows命令列上限為32767
let ARGS_CAP = 6000

//清單可用之壓縮檔類型: 'zip'、'tgz'(tar加gzip), 皆交tar解出(tar依內容辨識格式)
let ARCH_TYPES = ['zip', 'tgz']

//結果物件之不可列舉屬性名, 檔名與組名不得與之同名(不分大小寫)
let RESERVED = ['leftovers', 'manifest', 'entries', 'bundles']

//解壓程式被終止後等待其結束之上限(毫秒)
let KILL_WAIT_MS = 5000

//快取校驗遇檔案於雜湊期間被換掉時重新檢查之次數上限
let CACHE_RECHECK = 3

//主幹清單於快取夾內之「最近一次成功」副本之檔名(紀錄, 不作為校驗依據)
let NAME_LAST = 'manifest-last.json'

//跨程序鎖(排程第632項): 同一快取資料夾內同一取得單位(單一檔<sha256>/<name>、檔案組之組識別)於取得期間持有<快取>/.lock-<鍵>資料夾(內含owner.json), 他程序等候, 釋放後重新檢查快取
//鎖資料夾名之前綴(其衍生之暫存名皆以之起頭: .new-建立中、.old-接手移走、.rel-釋放移走、.del-接手標記), 不在<sha256>或組資料夾內, 不會被當成快取內容
let LOCK_PREFIX = '.lock-'

//鎖資料夾內之持有者紀錄檔名
let LOCK_OWNER = 'owner.json'

//等候時檢查鎖之間隔(毫秒): 自最小值起每次乘1.5至最大值, 另加至多一半之亂數(免多個等候者同步)
let LOCK_POLL_MIN = 50
let LOCK_POLL_MAX = 1000

//持有者紀錄無法解析(或缺)之鎖, 其資料夾修改時間逾此毫秒數才視為過期(鎖以更名一次放入且已含紀錄, 正常不會缺; 寬限只防未預見之暫態)
let LOCK_INVALID_GRACE = 5000

//接手標記(.del-)殘留逾此毫秒數視為接手者已不在而移除(標記只在數個同步操作期間存在)
let LOCK_DEL_STALE = 30000

//釋放鎖之讀取與更名遇占用(EPERM、EBUSY、EACCES)之重試次數上限
let LOCK_BUSY_TRIES = 10

//建立鎖之更名失敗而鎖不存在(Windows下防毒或索引程式短暫占用剛建立之資料夾等)持續逾此毫秒數, 即不加鎖照舊取得(通知lock-skip)
let LOCK_GONE_MS = 10000

//本函數自建之錯誤(mkErr所建), 以身分判定而非以code判定(同fsDownloadFileVerifyCore)
let _own = new WeakSet()

//同程序內進行中之取得, 鍵為最終檔之絕對路徑(Windows不分大小寫), 值為進行中工作之陣列
let _jobs = new Map()

//同程序內已校驗通過之快取檔, 鍵同上, 值為校驗時之檔案識別; 識別未變者不重複雜湊(D4: 結果於行程內記憶)
let _verified = new Map()

//暫時性檔案占用之錯誤代碼(Windows下防毒掃描常見), 更名與刪除時重試
let codesBusy = ['EPERM', 'EBUSY', 'EACCES']

//下載核心所標註之錯誤(tagErr所處理者), 以身分判定; 傳入元件所拋值即使帶同名pkg或code亦不視為已標註
let _tagged = new WeakSet()

//所需之fs方法(含fsDownloadFileVerifyCore所需者, 入口一次檢核), 於入口取出並綁定, 之後不再讀取opt.fs之屬性(下載另將opt.fs原樣交fsDownloadFileVerifyCore)
let fnsFs = ['mkdirSync', 'lstatSync', 'statSync', 'realpathSync', 'openSync', 'closeSync', 'writeSync', 'readFileSync', 'createReadStream', 'createWriteStream', 'renameSync', 'unlinkSync', 'rmSync']

let reHex64 = /^[0-9a-fA-F]{64}$/
let reCommit = /^[0-9a-f]{40}$/
let rePkg = /^[a-z0-9][a-z0-9._-]{0,213}$/
let reRepo = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/


function mkErr(code, msg, extra = {}) {
    let err = new Error(maskUrl(msg)) //訊息內任何出現處之網址帳密皆遮蔽(含所併入之底層錯誤文字)
    err.code = code
    Object.assign(err, extra)
    _own.add(err)
    return err
}


function isOwnErr(err) {
    return _own.has(err)
}


function sleep(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms)
    })
}


//errMsg, 任意拋出值之訊息字串; Node原生錯誤(帶code之真Error, 如ENOENT、EPERM、ERR_INVALID_URL)之message帶出路徑、網址或輸入值, 改回固定詞彙加錯誤碼'operation failed (code ENOENT)'(R-FS-ERRMSG-01, V20); 本套件自建錯誤(code以E_起頭)與無code之值取其message
function errMsg(err) {
    try {
        let c = fsErrCode(err)
        if (c !== null) {
            return `operation failed (code ${c})`
        }
        let m = get(err, 'message')
        if (isStr(m)) {
            return m
        }
        return String(err)
    }
    catch (e) {
        return 'unknown error'
    }
}


//codeOf, 取傳入元件所拋值之code; 其getter拋錯時視為無code
function codeOf(err) {
    try {
        return get(err, 'code')
    }
    catch (e) {
        return undefined
    }
}


//codeStr, 觀察回調(onTrace)用: 取code字串, 非字串或無code為null
function codeStr(err) {
    let c = codeOf(err)
    return isStr(c) ? c : null
}


//maskUrl, 文字內之網址若帶帳密(scheme://user:pass@host)則遮蔽之(全部出現處); 用診斷遮罩共用之網址步驟(R-DIAG-01)
function maskUrl(s) {
    return maskUrlCred(s)
}


function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v)
}


function isNonNegInt(v) {
    return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
}


//isStr, 非空之原始字串(不接受包裝物件new String: 其轉換可被覆寫, 檢查之值可能不是使用之值)
function isStr(v) {
    return typeof v === 'string' && v !== ''
}


//encRel, 相對路徑逐段編碼為網址路徑
function encRel(v) {
    return v.split('/').map((s) => {
        return encodeURIComponent(s)
    }).join('/')
}


//rnd, 暫存名用之亂數字串
function rnd() {
    return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6)
}


//emit, 通知進度; 不帶接收者呼叫, 其拋錯與rejection皆忽略
function emit(ctx, ev) {
    let fn = ctx.onProgress
    if (fn === null) {
        return
    }
    pm2resolve(async (v) => await fn(v))({ pkg: ctx.pkg, ...ev }) //包一層async: 回傳查詢建構器(呼叫then才啟動)者照舊啟動
}


//baseOfUrl, 網址路徑之最後一段(解碼), 作為壓縮檔或分割檔之檔名
function baseOfUrl(v) {
    try {
        let segs = new URL(v).pathname.split('/')
        return decodeURIComponent(segs[segs.length - 1])
    }
    catch (err) {
        return ''
    }
}


//bundleId, 檔案組之組識別(規格M6): 組內各檔依path排序(字串之碼位順序)後, 逐行'<sha256(小寫)>  <path>\n'(同sha256sum之輸出格式)串接之SHA-256
function bundleId(hash, files) {
    let ls = files.map((f) => {
        return { path: f.path, line: `${f.sha256}  ${f.path}\n` }
    })
    ls.sort((a, b) => {
        return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
    })
    return hash(ls.map((v) => v.line).join(''))
}


//normManifest, 檢核清單(schema 1)並轉為內部結構; 每個欄位只讀取一次, 之後只用轉換後之值(檢查之值即使用之值); 不符拋E_MANIFEST
//nopt.hash為SHA-256函數(文字→64碼小寫十六進位, 算組識別), nopt.ref為無commit時自有檔之ref(預設主幹分支; 重取主幹清單時為所解析之提交)
function normManifest(raw, nopt) {
    let bad = (field, msg) => {
        return mkErr('E_MANIFEST', maskUrl(`fsEnsureBins: the manifest is invalid: ${field} ${msg}`), { step: 'manifest', field: maskUrl(field) }) //訊息不帶清單之來源(路徑或網址)與欄位之值, 只帶欄位位置(V20)
    }
    let keysOk = (o, keys, at) => {
        for (let k of Object.keys(o)) {
            if (!keys.includes(k)) {
                throw bad(at, `must only have fields of schema 1 (allowed: ${keys.join(', ')})`) //未知之鍵名來自清單內容(輸入, 無長度上限), 不回顯(V20), 只帶其所在之位置
            }
        }
    }
    let file = (o, at, keys) => {
        //壓縮檔、分割檔、解出檔共用之{ sha256, size }
        let sha256 = o.sha256
        let size = o.size
        if (!isStr(sha256) || !reHex64.test(sha256)) {
            throw bad(`${at}.sha256`, 'must be a string of 64 hexadecimal characters')
        }
        if (!isNonNegInt(size)) {
            throw bad(`${at}.size`, 'must be a non-negative integer')
        }
        return { sha256: sha256.toLowerCase(), size }
    }
    let source = (o, at) => {
        //自有檔(path)或廠商檔(url)之來源, 回傳{ path, url }(未給者為null)
        let p = o.path
        let u = o.url
        if ((p === undefined) === (u === undefined)) {
            throw bad(at, 'must have exactly one of path and url')
        }
        if (p !== undefined) {
            if (!isBinRel(p)) {
                throw bad(`${at}.path`, 'must be a relative path with / separators of letters, digits, spaces and ._+- (no empty, . or .. segments)')
            }
            return { path: p, url: null }
        }
        let e = isStr(u) ? binUrlProblem(u) : 'must be a string'
        if (e !== '') {
            throw bad(`${at}.url`, e)
        }
        return { path: null, url: new URL(u).href }
    }
    let partsOf = (parts, at) => {
        //分割檔: 各分割之來源與校驗值, 名稱(選填, 預設為path或url之最後一段)不分大小寫不得重複
        let r = []
        let pnames = new Set()
        let m = parts.length
        for (let j = 0; j < m; j++) {
            let p = parts[j]
            let atp = `${at}.parts[${j}]`
            if (!isObj(p)) {
                throw bad(atp, 'must be an object')
            }
            keysOk(p, ['name', 'path', 'url', 'sha256', 'size'], atp)
            let pname = p.name
            let s = source(p, atp)
            let fz = file(p, atp)
            if (pname === undefined) {
                pname = s.path !== null ? s.path.split('/').pop() : baseOfUrl(s.url)
            }
            if (!isBinName(pname)) {
                throw bad(`${atp}.name`, `must be a file name of letters, digits and ._+- (give name when the path or url does not end with one)`)
            }
            if (pnames.has(pname.toLowerCase())) {
                throw bad(`${atp}.name`, 'duplicates another part name (case-insensitive)')
            }
            pnames.add(pname.toLowerCase())
            r.push({ name: pname, ...fz, ...s })
        }
        return r
    }
    let names = new Set()
    let nameOk = (name, at, what) => {
        //檔名與組名: 白名單、不分大小寫不得重複(兩者為結果物件之鍵)、不得為結果物件之不可列舉屬性名
        if (!isBinName(name)) {
            throw bad(at, 'must be a file name of letters, digits and ._+- (not a reserved device name)')
        }
        if (RESERVED.includes(name.toLowerCase())) {
            throw bad(at, `must not be ${RESERVED.join(', ')} (names of the properties of the result)`)
        }
        if (names.has(name.toLowerCase())) {
            throw bad(at, `duplicates another ${what} (case-insensitive, names of files and bundles share the keys of the result)`)
        }
        names.add(name.toLowerCase())
    }
    let noteOf = (v, at) => {
        if (v !== undefined && typeof v !== 'string') {
            throw bad(at, 'must be a string')
        }
        return v !== undefined ? v : null
    }
    let bundle = (b, at) => {
        //檔案組(規格M6): 組內各檔之path為組內相對路徑; 來源為repo檔(<dir>/<path>)、廠商網址(url)或壓縮檔之成員(archives[].extract.files)
        if (!isObj(b)) {
            throw bad(at, 'must be an object')
        }
        keysOk(b, ['name', 'dir', 'files', 'archives', 'note'], at)
        let name = b.name
        let dir = b.dir
        let bfiles = b.files
        let archs = b.archives
        let bnote = b.note
        nameOk(name, `${at}.name`, 'name')
        let note = noteOf(bnote, `${at}.note`)
        if (dir !== undefined && !isBinRel(dir)) {
            throw bad(`${at}.dir`, 'must be a relative path with / separators of letters, digits, spaces and ._+- (no empty, . or .. segments)')
        }
        if (bfiles !== undefined && !Array.isArray(bfiles)) {
            throw bad(`${at}.files`, 'must be an array')
        }
        if (archs !== undefined && !Array.isArray(archs)) {
            throw bad(`${at}.archives`, 'must be an array')
        }
        let nbf = bfiles !== undefined ? bfiles.length : 0
        let nba = archs !== undefined ? archs.length : 0
        if (nbf + nba === 0) {
            throw bad(at, 'must have a non-empty files or archives')
        }
        let all = [] //組內全部檔: { path, sha256, size, src(直接來源)或null, arch(壓縮檔之索引或-1) }
        let seen = new Map() //小寫path → path
        let addPath = (p, atp) => {
            if (!isBinRel(p)) {
                throw bad(`${atp}.path`, 'must be a relative path with / separators of letters, digits, spaces and ._+- (no empty, . or .. segments)')
            }
            let k = p.toLowerCase()
            if (seen.has(k)) {
                throw bad(`${atp}.path`, 'duplicates another path in the bundle (case-insensitive)')
            }
            seen.set(k, p)
        }
        for (let j = 0; j < nbf; j++) {
            let f = bfiles[j]
            let atf = `${at}.files[${j}]`
            if (!isObj(f)) {
                throw bad(atf, 'must be an object')
            }
            keysOk(f, ['path', 'url', 'sha256', 'size'], atf)
            let p = f.path
            let u = f.url
            addPath(p, atf)
            let fz = file(f, atf)
            let fname = p.split('/').pop()
            let s = null
            if (u !== undefined) {
                let e = isStr(u) ? binUrlProblem(u) : 'must be a string'
                if (e !== '') {
                    throw bad(`${atf}.url`, e)
                }
                s = { name: fname, ...fz, path: null, url: new URL(u).href }
            }
            else {
                if (dir === undefined) {
                    throw bad(atf, 'needs url, or dir of the bundle when the file is in the repository (its path in the repository is <dir>/<path>)')
                }
                let rp = `${dir}/${p}`
                if (!isBinRel(rp)) {
                    throw bad(`${atf}.path`, 'makes a path in the repository that is too long')
                }
                s = { name: fname, ...fz, path: rp, url: null }
            }
            all.push({ path: p, ...fz, src: s, arch: -1 })
        }
        let arcs = []
        for (let k = 0; k < nba; k++) {
            let a = archs[k]
            let ata = `${at}.archives[${k}]`
            if (!isObj(a)) {
                throw bad(ata, 'must be an object')
            }
            keysOk(a, ['path', 'url', 'parts', 'sha256', 'size', 'assembled', 'extract', 'note'], ata)
            let x = a.extract
            let parts = a.parts
            let assembled = a.assembled
            let anote = noteOf(a.note, `${ata}.note`)
            if (!isObj(x)) {
                throw bad(`${ata}.extract`, 'is required and must be an object')
            }
            keysOk(x, ['type', 'files'], `${ata}.extract`)
            let xtype = x.type
            let xfiles = x.files
            if (!ARCH_TYPES.includes(xtype)) {
                throw bad(`${ata}.extract.type`, `must be 'zip' or 'tgz'`)
            }
            if (!Array.isArray(xfiles) || xfiles.length === 0) {
                throw bad(`${ata}.extract.files`, 'must be a non-empty array')
            }
            let rec = { type: xtype, archive: null, parts: null, assembled: null, members: [], note: anote }
            if (parts !== undefined) {
                if (a.path !== undefined || a.url !== undefined || a.sha256 !== undefined || a.size !== undefined) {
                    throw bad(ata, 'with parts must not have path, url, sha256 or size (give them in each part and in assembled)')
                }
                if (!Array.isArray(parts) || parts.length === 0) {
                    throw bad(`${ata}.parts`, 'must be a non-empty array')
                }
                if (!isObj(assembled)) {
                    throw bad(`${ata}.assembled`, 'is required with parts and must be an object')
                }
                keysOk(assembled, ['type', 'sha256', 'size'], `${ata}.assembled`)
                if (assembled.type !== xtype) {
                    throw bad(`${ata}.assembled.type`, `must be '${xtype}' (the same as extract.type)`)
                }
                rec.assembled = file(assembled, `${ata}.assembled`)
                rec.parts = partsOf(parts, ata)
            }
            else {
                if (assembled !== undefined) {
                    throw bad(`${ata}.assembled`, 'is only for parts')
                }
                let s = source(a, ata)
                let fz = file(a, ata)
                let aname = s.path !== null ? s.path.split('/').pop() : baseOfUrl(s.url)
                if (!isBinName(aname)) {
                    throw bad(ata, 'can not take a file name for the archive from its path or url')
                }
                rec.archive = { name: aname, ...fz, ...s }
            }
            let nm = xfiles.length
            for (let m = 0; m < nm; m++) {
                let mo = xfiles[m]
                let atm = `${ata}.extract.files[${m}]`
                if (!isObj(mo)) {
                    throw bad(atm, 'must be an object')
                }
                keysOk(mo, ['path', 'sha256', 'size'], atm)
                let p = mo.path
                addPath(p, atm)
                let fz = file(mo, atm)
                let fm = { path: p, ...fz, src: null, arch: k }
                all.push(fm)
                rec.members.push(fm)
            }
            arcs.push(rec)
        }
        //一檔之路徑不得為另一檔之上層資料夾(不分大小寫)
        for (let k of seen.keys()) {
            let segs = k.split('/')
            for (let i = 1; i < segs.length; i++) {
                let anc = segs.slice(0, i).join('/')
                if (seen.has(anc)) {
                    throw bad(at, 'has a file whose path is a folder of another file')
                }
            }
        }
        let id = bundleId(nopt.hash, all)
        return { kind: 'bundle', name, id, dir: dir !== undefined ? dir : null, note, files: all, archives: arcs }
    }
    try {
        if (!isObj(raw)) {
            throw bad('(root)', 'must be an object')
        }
        keysOk(raw, ['schema', 'pkg', 'mode', 'repo', 'commit', 'manifestPath', 'files', 'bundles', 'note', 'version'], '(root)')
        let schema = raw.schema
        let pkg = raw.pkg
        let mode = raw.mode
        let repo = raw.repo
        let commit = raw.commit
        let manifestPath = raw.manifestPath
        let files = raw.files
        let bundles = raw.bundles
        let note = raw.note
        let version = raw.version
        if (schema !== 1) {
            throw bad('schema', 'must be 1')
        }
        if (!isStr(pkg) || !rePkg.test(pkg)) {
            throw bad('pkg', 'must be a package name of lowercase letters, digits and ._-')
        }
        if (mode !== 'pinned' && mode !== 'floating') {
            throw bad('mode', `must be 'pinned' or 'floating'`)
        }
        if (!isStr(repo) || !reRepo.test(repo)) {
            throw bad('repo', `must be '<owner>/<repository>'`)
        }
        if (commit !== undefined && (!isStr(commit) || !reCommit.test(commit))) {
            throw bad('commit', 'must be 40 lowercase hexadecimal characters')
        }
        if (manifestPath !== undefined && !isBinRel(manifestPath)) {
            throw bad('manifestPath', 'must be a relative path with / separators')
        }
        if (note !== undefined && typeof note !== 'string') {
            throw bad('note', 'must be a string')
        }
        if (version !== undefined && typeof version !== 'string') {
            throw bad('version', 'must be a string')
        }
        if (files !== undefined && !Array.isArray(files)) {
            throw bad('files', 'must be an array')
        }
        if (bundles !== undefined && !Array.isArray(bundles)) {
            throw bad('bundles', 'must be an array')
        }
        let n = files !== undefined ? files.length : 0
        let nb = bundles !== undefined ? bundles.length : 0
        if (n + nb === 0) {
            throw bad('files', 'must be a non-empty array (or give a non-empty bundles)')
        }

        let entries = []
        for (let i = 0; i < n; i++) {
            let f = files[i]
            let at = `files[${i}]`
            if (!isObj(f)) {
                throw bad(at, 'must be an object')
            }
            keysOk(f, ['name', 'path', 'url', 'parts', 'sha256', 'size', 'assembled', 'extract', 'note'], at)
            let name = f.name
            let parts = f.parts
            let assembled = f.assembled
            let extract = f.extract
            let fnote = f.note
            nameOk(name, `${at}.name`, 'file name')
            fnote = noteOf(fnote, `${at}.note`)

            //extract
            let ext = null
            if (extract !== undefined) {
                if (!isObj(extract)) {
                    throw bad(`${at}.extract`, 'must be an object')
                }
                keysOk(extract, ['type', 'member', 'sha256', 'size'], `${at}.extract`)
                let type = extract.type
                let member = extract.member
                if (!ARCH_TYPES.includes(type)) {
                    throw bad(`${at}.extract.type`, `must be 'zip' or 'tgz'`)
                }
                if (!isBinRel(member)) {
                    throw bad(`${at}.extract.member`, 'must be a relative path with / separators of letters, digits, spaces and ._+- (no empty, . or .. segments)')
                }
                ext = { type, member, ...file(extract, `${at}.extract`) }
            }

            let e = { kind: 'file', name, final: null, direct: null, archive: null, parts: null, assembled: null, extract: ext, note: fnote }
            if (parts !== undefined) {
                //分割壓縮檔: 各分割與組合後之壓縮檔各有校驗值, 須解出
                if (f.path !== undefined || f.url !== undefined || f.sha256 !== undefined || f.size !== undefined) {
                    throw bad(at, 'with parts must not have path, url, sha256 or size (give them in each part and in assembled)')
                }
                if (!Array.isArray(parts) || parts.length === 0) {
                    throw bad(`${at}.parts`, 'must be a non-empty array')
                }
                if (ext === null) {
                    throw bad(`${at}.extract`, 'is required with parts')
                }
                if (!isObj(assembled)) {
                    throw bad(`${at}.assembled`, 'is required with parts and must be an object')
                }
                keysOk(assembled, ['type', 'sha256', 'size'], `${at}.assembled`)
                if (assembled.type !== ext.type) {
                    throw bad(`${at}.assembled.type`, `must be '${ext.type}' (the same as extract.type)`)
                }
                e.assembled = file(assembled, `${at}.assembled`)
                e.parts = partsOf(parts, at)
            }
            else {
                if (assembled !== undefined) {
                    throw bad(`${at}.assembled`, 'is only for parts')
                }
                let s = source(f, at)
                let fz = file(f, at)
                if (ext === null) {
                    e.direct = { name, ...fz, ...s }
                }
                else {
                    let aname = s.path !== null ? s.path.split('/').pop() : baseOfUrl(s.url)
                    if (!isBinName(aname)) {
                        throw bad(at, 'can not take a file name for the archive from its path or url')
                    }
                    e.archive = { name: aname, ...fz, ...s }
                }
            }
            e.final = ext !== null ? { name, sha256: ext.sha256, size: ext.size } : { name, sha256: e.direct.sha256, size: e.direct.size }
            entries.push(e)
        }
        for (let i = 0; i < nb; i++) {
            entries.push(bundle(bundles[i], `bundles[${i}]`))
        }

        //自有檔(path, 檔案組為dir下之檔)之網址: 釘選模式須有commit, 主幹模式無commit時用主幹(或重取時所解析之提交)
        let srcsOf = (e) => {
            if (e.kind === 'bundle') {
                return [...e.files.map((f) => f.src), ...e.archives.flatMap((a) => [a.archive, ...(a.parts || [])])]
            }
            return [e.direct, e.archive, ...(e.parts || [])]
        }
        let ownUsed = entries.some((e) => {
            return srcsOf(e).some((o) => {
                return o !== null && o.path !== null
            })
        })
        if (mode === 'pinned' && ownUsed && commit === undefined) {
            throw bad('commit', 'is required in pinned mode when a file has a path')
        }
        let ref = commit !== undefined ? commit : isStr(get(nopt, 'ref')) ? nopt.ref : BRANCH
        for (let e of entries) {
            for (let o of srcsOf(e)) {
                if (o !== null && o.path !== null) {
                    o.url = `${RAW}/${repo}/${ref}/${encRel(o.path)}`
                }
            }
        }

        return {
            pkg,
            mode,
            repo,
            commit: commit !== undefined ? commit : null,
            manifestPath: manifestPath !== undefined ? manifestPath : 'bin/manifest.json',
            note: note !== undefined ? note : null,
            version: version !== undefined ? version : null,
            entries,
        }
    }
    catch (err) {
        if (isOwnErr(err)) {
            throw err
        }
        throw bad('(root)', `can not be read: ${errMsg(err)}`)
    }
}


//buildCtx, 檢核opt與環境變數; 所傳入之模組方法於此一次取出, 之後不再讀取opt
function buildCtx(opt, col) {
    let bad = (msg, cause) => {
        let extra = { step: 'argument' }
        if (cause !== undefined) {
            extra.cause = cause
        }
        return mkErr('E_ARG', maskUrl(`fsEnsureBins: ${msg}`), extra)
    }
    let o = {}
    o.refs = [] //所取出之原始方法(綁定前), 供共用判定: 同一模組物件於兩次呼叫之間被換了方法者不共用
    try {

        //fs
        o.fsRaw = get(opt, 'fs')
        o.fs = {}
        for (let k of fnsFs) {
            let f = get(o.fsRaw, k)
            if (!isfun(f)) {
                throw bad(`invalid opt.fs: must be an object providing ${fnsFs.join(', ')}`)
            }
            o.refs.push(f)
            o.fs[k] = f.bind(o.fsRaw)
        }

        //crypto, Readable, pipeline交fsDownloadFileVerifyCore; 本函數另用crypto.createHash、Readable.toWeb
        o.cryptoRaw = get(opt, 'crypto')
        let createHash = get(o.cryptoRaw, 'createHash')
        if (!isfun(createHash)) {
            throw bad(`invalid opt.crypto: must be an object providing createHash`)
        }
        o.createHash = createHash.bind(o.cryptoRaw)
        o.ReadableRaw = get(opt, 'Readable')
        let toWeb = get(o.ReadableRaw, 'toWeb')
        let fromWeb = get(o.ReadableRaw, 'fromWeb')
        let from = get(o.ReadableRaw, 'from')
        if (!isfun(toWeb) || !isfun(fromWeb) || !isfun(from)) {
            throw bad(`invalid opt.Readable: must be an object providing toWeb, fromWeb and from`)
        }
        o.refs.push(createHash, toWeb, fromWeb, from)
        o.toWeb = toWeb.bind(o.ReadableRaw)
        o.pipeline = get(opt, 'pipeline')
        if (!isfun(o.pipeline)) {
            throw bad(`invalid opt.pipeline: must be a function`)
        }

        //spawn(解壓), path
        o.spawn = get(opt, 'spawn')
        if (!isfun(o.spawn)) {
            throw bad(`invalid opt.spawn: must be a function`)
        }
        let pathRaw = get(opt, 'path')
        let resolve = get(pathRaw, 'resolve')
        let join = get(pathRaw, 'join')
        if (!isfun(resolve) || !isfun(join)) {
            throw bad(`invalid opt.path: must be an object providing resolve and join`)
        }
        o.refs.push(resolve, join)
        o.path = { resolve: resolve.bind(pathRaw), join: join.bind(pathRaw) }
        o.pathRaw = pathRaw //供toAbs讀其sep等(注入之path可只有resolve與join, 此時不展開)

        //env, 環境變數統一於此讀取(未給為不設定); 給了須為物件: env攜帶W_BIN_OFFLINE、W_BIN_MIRROR等安全相關設定, null、數字等無效值若當作「未給」會遮掉其中之離線設定而改連網, 故給了而無效即E_ARG拒絕(fail-closed)
        let env = get(opt, 'env')
        if (env !== undefined && (typeof env !== 'object' || env === null)) {
            throw bad(`invalid opt.env: must be an object`)
        }
        //Windows之環境變數名不分大小寫, 但{...process.env}展開後之物件鍵分大小寫: 原名讀不到時, 他種大小寫之W_BIN_OFFLINE等須仍讀得到, 否則離線設定失效而連網
        //原名一律先直接取值(只讀一次, 同修前); 僅Windows且無原名之自有可列舉鍵時才找大小寫變體(查找規則同getEnvValue之內部_envLookup: 取字典序第一個, 即子行程實收者); 讀取拋錯照拋(本try以E_ARG回報, fail-closed)
        let win32Env = get(globalThis, 'process.platform') === 'win32'
        //一律去除首尾空白(只有空白者視為未給): Windows命令列以set 名=值 && …設定者, 值尾常帶一個空白
        let envRaw = (k) => {
            let v = get(env, k)
            if (v === undefined && win32Env && env !== undefined && !Object.prototype.propertyIsEnumerable.call(env, k)) {
                let r = envLookup(env, k, true)
                if (r !== null) {
                    v = r.value
                }
            }
            return v
        }
        let toEnvStr = (v) => typeof v === 'string' ? v.trim() : ''
        let envStr = (k) => toEnvStr(envRaw(k))
        //envFlag, 開關類之變數: 注入之opt.env給原始布林或有限數字者取其文字再判(true、1同'true'、'1'), 不視為未給而照樣連網; 路徑與網址類(envStr)非字串者仍為未給
        let envFlag = (k) => {
            let v = envRaw(k)
            return typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) ? String(v) : toEnvStr(v) //只讀一次
        }
        o.envCache = envStr('W_BIN_CACHE')
        o.envMirror = envStr('W_BIN_MIRROR')
        o.envOffline = envFlag('W_BIN_OFFLINE')
        //系統資料夾與主機名: env取自callerOpt者(使用者給套件之設定)只採W_BIN_*, 此二者一律取自行程環境(R-BIN-ENSURE-01規則24⑬): 系統資料夾決定解壓時執行哪一支tar.exe, 不由使用者設定決定
        let sysStr = envStr
        if (isCallerEnv(opt)) {
            let penv = get(globalThis, 'process.env')
            sysStr = (k) => toEnvStr(get(penv, k)) //行程環境於Windows不分大小寫
        }
        o.envSystemRoot = sysStr('SystemRoot') || sysStr('SYSTEMROOT') || sysStr('windir')
        o.envHost = sysStr('COMPUTERNAME') || sysStr('HOSTNAME') //跨程序鎖之持有者主機名(取不到為'': 視為同一主機), 快取夾為網路共用時他主機之PID不可查

        //選項, 給了就須為正確型別(undefined與null為未給)
        let given = (v) => {
            return v !== undefined && v !== null
        }
        o.pkgRoot = get(opt, 'pkgRoot')
        o.names = get(opt, 'names')
        o.cacheDir = get(opt, 'cacheDir')
        o.mirror = get(opt, 'mirror')
        o.offline = get(opt, 'offline')
        o.fetchRaw = get(opt, 'fetch')
        o.onProgress = get(opt, 'onProgress')
        o.floatingManifestUrl = get(opt, 'floatingManifestUrl')
        o.maxAttempts = get(opt, 'maxAttempts')
        o.retryDelayMs = get(opt, 'retryDelayMs')
        o.stallMs = get(opt, 'stallMs')
        o.totalMs = get(opt, 'totalMs')
        //數值類opt判定時只收集(col由呼叫端建立), 業務鍵全部讀完後才由呼叫端至多讀一次opt.debug(V11, 排程第437項①)
        o.manifestMs = col.take(o.stallMs, 30000, RULE_STALL_MS) //取主幹清單之上限同停滯毫秒數
        o.extractMs = col.take(o.totalMs, 600000, RULE_TOTAL_MS) //解壓之上限同每檔整體時間上限
        col.take(o.maxAttempts, 3, RULE_MAX_ATTEMPTS)
        col.take(o.retryDelayMs, 1000, RULE_RETRY_DELAY_MS)
        if (!isStr(o.pkgRoot)) {
            throw bad(`invalid opt.pkgRoot: must be a non-empty string`)
        }
        if (o.pkgRoot.includes('\0')) { //含NUL者為無效路徑, 於入口判定, 不等到讀檔由Node拋錯而併入E_FS/E_MANIFEST與「不存在」不分(R-FS-INVALID-PATH-01)
            throw bad(`invalid opt.pkgRoot: must not contain a NUL character`)
        }
        //安全相關opt(影響是否連網、下載來源、取哪些檔: mirror、offline、fetch、names、floatingManifestUrl)給了而無效即E_ARG拒絕(fail-closed), 不改用預設(W-09, 規則帳本R-BIN-ENSURE-01); 非安全opt(onProgress)非預期時視為未給而改用預設(K3), 不報錯
        //cacheDir, 決定寫入目標(下載快取之寫入與解壓位置)之鍵, 為dspec K3之例外(主控裁定, 第802項①; 規則帳本R-OPT-WRITE-TARGET-01): 未給(undefined、null)改走W_BIN_CACHE或<pkgRoot>/bin-cache, 給了而無效(非原始字串〔含包裝String〕、空字串或只有空白、含NUL)即E_ARG(V19, 不帶輸入值, 先於讀清單、連網與建立資料夾), 不靜默改走環境變數或預設夾; 其餘採用原值, 不去除首尾空白
        if (given(o.cacheDir)) {
            let msgCache = chkFsPath(typeof o.cacheDir === 'string' && o.cacheDir.trim() === '' ? '' : o.cacheDir, 'opt.cacheDir') || chkFsWinName(o.cacheDir, 'opt.cacheDir', { path: pathRaw }, true) //含Windows上其他程式無法開啟或刪除之名稱者亦無效(R-FS-WINNAME-01)
            if (msgCache !== null) {
                throw bad(msgCache)
            }
        }
        else {
            //未給cacheDir者, 快取夾實際所取之來源(W_BIN_CACHE優先, 其次pkgRoot; 同loadBase之cacheRoot)同一判定, 訊息指出來源而不帶其值
            let [v, name] = o.envCache !== '' ? [o.envCache, 'W_BIN_CACHE'] : [o.pkgRoot, 'opt.pkgRoot']
            let msgCache = chkFsPath(v, name) || chkFsWinName(v, name, { path: pathRaw }, true)
            if (msgCache !== null) {
                throw bad(msgCache)
            }
        }
        if (given(o.mirror) && typeof o.mirror !== 'string') {
            throw bad(`invalid opt.mirror: must be a string`)
        }
        if (given(o.offline) && typeof o.offline !== 'boolean') {
            throw bad(`invalid opt.offline: must be a boolean`)
        }
        if (given(o.fetchRaw) && !isfun(o.fetchRaw)) {
            throw bad(`invalid opt.fetch: must be a function`)
        }
        if (given(o.onProgress) && !isfun(o.onProgress)) {
            o.onProgress = undefined
        }
        if (given(o.names)) {
            let l = typeof o.names === 'string' ? [o.names] : o.names
            //空陣列為合法之空資料(取零個檔, 回傳空結果; 2026-11-03「空資料不是錯誤」), 元素須為非空字串; 以索引逐一檢查而不用every: every略過稀疏陣列之洞(Array(1)), 洞通過檢核後才在取清單之後變成undefined
            let okNames = Array.isArray(l)
            for (let i = 0; okNames && i < l.length; i++) {
                okNames = isStr(l[i])
            }
            if (!okNames) {
                throw bad(`invalid opt.names: must be a non-empty string or an array of non-empty strings`)
            }
            o.names = [...new Set(l)]
        }
        else {
            o.names = null
        }
        if (given(o.floatingManifestUrl)) {
            let u = null
            try {
                u = isStr(o.floatingManifestUrl) ? new URL(o.floatingManifestUrl) : null
            }
            catch (err) {}
            if (u === null || u.protocol !== 'https:' || u.username !== '' || u.password !== '') {
                throw bad('invalid opt.floatingManifestUrl: must be an https url without credentials')
            }
            o.floatingManifestUrl = u.href
        }
        else {
            o.floatingManifestUrl = null
        }
    }
    catch (err) {
        if (isOwnErr(err)) {
            throw err
        }
        if (isCallerOptErr(err)) {
            throw mkErr('E_ARG', 'invalid opt: must be a readable object', { step: 'argument' }) //opt.callerOpt非一般物件或不可讀(第1188項①): 固定訊息, 無前綴、無cause、不含輸入值
        }
        throw bad(`invalid opt: must be a readable object`, fsErrSan(err)) //cause: 使用端自拋之錯誤(無code)原物件保留, Node原生錯誤(帶code, 其path、syscall帶出路徑)改為固定詞彙加錯誤碼之新Error(V20)
    }

    //平台
    let pid = 0
    let win32 = false
    try {
        pid = get(globalThis, 'process.pid', 0) || 0
        win32 = get(globalThis, 'process.platform') === 'win32'
    }
    catch (err) {}

    //offline, 選項優先, 否則W_BIN_OFFLINE為1或true(不分大小寫; opt.env給布林true、數字1亦同, 見envFlag)
    let offline = typeof o.offline === 'boolean' ? o.offline : /^(1|true)$/i.test(o.envOffline)

    //mirror, 選項優先(空字串或只有空白為不使用; 其餘採用原值, 不去除首尾空白, 同opt.cacheDir), 否則W_BIN_MIRROR; 本地資料夾或http(s)基底網址
    let mirror = typeof o.mirror === 'string' ? (o.mirror.trim() === '' ? '' : o.mirror) : o.envMirror
    let mirrorKind = ''
    let mirrorBase = ''

    //toAbs, 套件根、快取夾、鏡像資料夾與清單檔之絕對路徑: posix之連結後接'..'者先展開為實際位置(R-FS-OVERLAP-01規則6; path.resolve與path.join先依字面消去, 不展開則讀寫另一資料夾), 其餘寫法不變
    let toAbs = (p) => o.path.resolve(realUpDiff(p, { fs: o.fsRaw, path: o.pathRaw }))

    if (mirror !== '') {
        let reUrl = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//
        if (!reUrl.test(mirror) && reUrl.test(mirror.trim())) { //網址之前帶空白: 原值不是網址, 若當成資料夾則一律讀不到而悄悄改從來源網址下載
            throw bad('invalid opt.mirror (or W_BIN_MIRROR): must be a local folder or an http(s) url')
        }
        if (reUrl.test(mirror)) {
            let u = null
            try {
                u = new URL(mirror)
            }
            catch (err) {
                throw bad('invalid opt.mirror (or W_BIN_MIRROR): must be a valid url') //訊息不帶鏡像之值(路徑或網址, V20)
            }
            if (u.protocol !== 'http:' && u.protocol !== 'https:') {
                throw bad('invalid opt.mirror (or W_BIN_MIRROR): must be a local folder or an http(s) url')
            }
            if (u.search !== '' || u.hash !== '') {
                throw bad('invalid opt.mirror (or W_BIN_MIRROR): the url must not have a query or hash')
            }
            if ((u.username !== '' || u.password !== '') && !isfun(o.fetchRaw)) {
                throw bad('invalid opt.mirror (or W_BIN_MIRROR): the url must not contain credentials unless opt.fetch is given to handle them')
            }
            mirrorKind = 'http'
            mirrorBase = u.href.replace(/\/+$/, '') //正規化後之網址(反斜線、空白、非ASCII字元之編碼), 使missing之mirrorPath與實際請求者相同
        }
        else {
            if (mirror.includes('\0')) { //含NUL者為無效路徑(同pkgRoot, R-FS-INVALID-PATH-01): 鏡像屬安全相關opt(下載來源), 不可等到讀取失敗後悄悄改從來源網址下載
                throw bad('invalid opt.mirror (or W_BIN_MIRROR): must not contain a NUL character')
            }
            mirrorKind = 'dir'
            mirrorBase = toAbs(mirror)
        }
    }

    let pkgRoot = toAbs(o.pkgRoot)
    let fetchRaw = isfun(o.fetchRaw) ? o.fetchRaw : null
    return {
        fs: o.fs,
        fsRaw: o.fsRaw,
        cryptoRaw: o.cryptoRaw,
        createHash: o.createHash,
        ReadableRaw: o.ReadableRaw,
        toWeb: o.toWeb,
        pipeline: o.pipeline,
        spawn: o.spawn,
        path: o.path,
        fetchRaw,
        fetchFn: fetchRaw !== null
            ? fetchRaw
            : (u, init) => {
                return globalThis.fetch(u, init)
            },
        onProgress: isfun(o.onProgress) ? o.onProgress : null,
        pkgRoot,
        manifestPathOf: (fp) => {
            //相對路徑以套件根為基準; posix(sep為'/')者先接於套件根之後再經toAbs, 直接以path.resolve則先依字面消去連結之後之'..'而讀到另一個檔案
            return get(o.pathRaw, 'sep') === '/' ? toAbs(fp.startsWith('/') ? fp : `${pkgRoot}/${fp}`) : o.path.resolve(pkgRoot, fp)
        },
        names: o.names,
        cacheDir: isStr(o.cacheDir) ? toAbs(o.cacheDir) : '',
        envCache: o.envCache !== '' ? toAbs(o.envCache) : '',
        mirrorKind,
        mirrorBase,
        offline,
        floatingManifestUrl: o.floatingManifestUrl,
        tarProgs: win32 ? [o.path.join(o.envSystemRoot || 'C:\\Windows', 'System32', 'tar.exe')] : ['bsdtar', 'tar'],
        dl: { maxAttempts: o.maxAttempts, retryDelayMs: o.retryDelayMs, stallMs: o.stallMs, totalMs: o.totalMs },
        manifestMs: o.manifestMs,
        extractMs: o.extractMs,
        refs: o.refs,
        leftovers: [],
        fresh: [], //離線(且有鏡像)時記下「開始時尚不存在」之上層資料夾(快取根等), 缺檔reject前把其中仍為空者清掉(見tidyFresh)
        tidy: { n: 0 }, //持鎖時已清除之本單位之夾之個數(物件: 各次取得之脈絡共用), 併入tidy事件之n
        trace: null, //觀察回調(opt.onTrace), 由入口取得後設定
        pid,
        host: o.envHost,
        win32,
        pkg: '',
        cacheRoot: '',
    }
}


//keyOf, 同程序內表之鍵: 絕對路徑(Windows不分大小寫)
function keyOf(ctx, fp) {
    return ctx.win32 ? fp.toLowerCase() : fp
}


//idOf, 檔案識別: 任一項改變即視為可能被改動, 須重新雜湊
function idOf(st) {
    return `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`
}


//lstatOrNull, 不存在者回傳null, 其他錯誤拋出
function lstatOrNull(ctx, fp) {
    try {
        return ctx.fs.lstatSync(fp)
    }
    catch (err) {
        let c = codeOf(err)
        if (c === 'ENOENT' || c === 'ENOTDIR') {
            return null
        }
        throw err
    }
}


//hashFile, 串流讀檔計算SHA-256與大小
async function hashFile(ctx, fp) {
    let h = ctx.createHash('sha256')
    let size = 0
    let rs = ctx.fs.createReadStream(fp)
    try {
        for await (let chunk of rs) {
            size += chunk.length
            h.update(chunk)
        }
    }
    finally {
        try {
            rs.destroy()
        }
        catch (err) {}
    }
    return { sha256: h.digest('hex'), size }
}


//isExpected, 檔案是否為期望內容(一般檔案且大小與SHA-256皆相符); 讀取失敗視為否
async function isExpected(ctx, fp, exp) {
    try {
        let st = ctx.fs.lstatSync(fp)
        if (!st.isFile() || st.size !== exp.size) {
            return false
        }
        let r = await hashFile(ctx, fp)
        return r.size === exp.size && r.sha256 === exp.sha256
    }
    catch (err) {
        return false
    }
}


//cacheErr, 快取之磁碟錯誤
function cacheErr(ctx, e, msg, cause) {
    let extra = { step: 'cache', pkg: ctx.pkg, bin: e.name }
    if (cause !== undefined) {
        extra.cause = fsErrCause(cause) //cause不附原錯誤(其message、path帶出路徑), 改附固定詞彙加錯誤碼之Error(V20)
    }
    return mkErr('E_FS', `${labelOf(ctx, e)}: ${msg}`, extra)
}


//unlinkIf, 刪除不符清單之快取檔(或符號連結本身), 只在其識別與id相同時(他方剛換上之新檔不刪); 占用時重試
//回傳'deleted'(已刪或已不存在)或'changed'(識別已變, 未刪); 刪不掉拋E_FS(不符之檔不得留著而回報缺檔或成功)
async function unlinkIf(ctx, e, fp, id) {
    for (let i = 1; ; i++) {
        try {
            let st = lstatOrNull(ctx, fp)
            if (st === null) {
                return 'deleted'
            }
            if (idOf(st) !== id) {
                return 'changed'
            }
            ctx.fs.unlinkSync(fp)
            return 'deleted'
        }
        catch (err) {
            if (codeOf(err) === 'ENOENT') {
                return 'deleted'
            }
            if (!codesBusy.includes(codeOf(err)) || i >= 3) {
                throw cacheErr(ctx, e, `the cached file does not match the manifest and can not be removed: ${errMsg(err)}; remove it by hand`, err)
            }
            await sleep(100 * i)
        }
    }
}


//checkCache, 快取命中須校驗(D4): 一般檔案且大小與SHA-256皆符合本次清單; 本行程內已校驗且檔案識別未變、期望值相同者不重複雜湊
//雜湊期間檔案被換掉(識別改變)者重新檢查(至多CACHE_RECHECK次); 不符者刪除(識別未變才刪)並回傳false
async function checkCache(ctx, e, fp) {
    let key = keyOf(ctx, fp)
    let want = `${e.final.sha256}|${e.final.size}`
    for (let n = 0; n <= CACHE_RECHECK; n++) {
        let st = null
        try {
            st = lstatOrNull(ctx, fp)
        }
        catch (err) {
            throw cacheErr(ctx, e, `can not read the cached file: ${errMsg(err)}`, err)
        }
        if (st === null) {
            _verified.delete(key)
            return false
        }
        if (!st.isSymbolicLink() && !st.isFile()) {
            throw cacheErr(ctx, e, 'the cache path is not a file, remove it')
        }
        let id = idOf(st)
        if (st.isFile() && st.size === e.final.size && _verified.get(key) === `${id}|${want}`) {
            return true
        }
        _verified.delete(key)
        let ok = false
        if (st.isFile() && st.size === e.final.size) {
            let r = null
            try {
                r = await hashFile(ctx, fp)
            }
            catch (err) {
                throw cacheErr(ctx, e, `can not read the cached file: ${errMsg(err)}`, err)
            }
            ok = r.size === e.final.size && r.sha256 === e.final.sha256
            let st2 = null
            try {
                st2 = lstatOrNull(ctx, fp)
            }
            catch (err) {
                throw cacheErr(ctx, e, `can not read the cached file: ${errMsg(err)}`, err) //不存在以外之讀取錯誤不當成換檔
            }
            if (st2 === null || !st2.isFile() || idOf(st2) !== id) {
                continue //雜湊期間被換掉或刪除: 所雜湊者不一定是現在之檔
            }
        }
        if (ok) {
            _verified.set(key, `${id}|${want}`)
            return true
        }
        let r = await unlinkIf(ctx, e, fp, id)
        emit(ctx, { step: 'cache', name: e.name, fp, hit: false, reason: st.isFile() ? 'mismatch' : 'symlink' })
        if (r === 'deleted') {
            return false
        }
    }
    //多次檢查期間仍持續變動: 無法穩定校驗, 不採用、不刪, 明確拒絕(不當成缺檔)
    throw cacheErr(ctx, e, `the cached file kept changing while being verified (${CACHE_RECHECK + 1} times), another process may be writing it; retry later`)
}


//verifyOpt, 交fsDownloadFileVerifyCore之選項
function verifyOpt(ctx, extra) {
    return {
        fs: ctx.fsRaw,
        crypto: ctx.cryptoRaw,
        Readable: ctx.ReadableRaw,
        pipeline: ctx.pipeline,
        maxAttempts: ctx.dl.maxAttempts,
        retryDelayMs: ctx.dl.retryDelayMs,
        stallMs: ctx.dl.stallMs,
        totalMs: ctx.dl.totalMs,
        useShare: false, //同程序內之共用由本函數以最終檔為鍵處理
        ...extra,
    }
}


//verifyTo, 經fsDownloadFileVerifyCore取得至dest; 其建暫存檔遇ENOENT(E_FS, cause之code為ENOENT: 下載核心建夾之後、建暫存檔之前, 該夾被他程序之離線清除刪掉)時再試一次(下載核心於入口重建資料夾)
//排程第639項: 同一sha256而不同檔名之兩個取得單位共用<sha256>夾而鎖不同, 一方持鎖清除其空夾時不得使另一方失敗(只多一次請求)
async function verifyTo(ctx, url, dest, exp, vopt) {
    try {
        return await fsDownloadFileVerifyCore(url, dest, exp, vopt)
    }
    catch (err) {
        //最終錯誤之cause為末次嘗試之錯誤(E_FS, step download), 其cause為固定詞彙加錯誤碼之Error(code ENOENT)
        let c = get(err, 'cause')
        if (codeOf(err) !== 'E_FS' || get(c, 'step') !== 'download' || codeOf(get(c, 'cause')) !== 'ENOENT') {
            throw err
        }
        return await fsDownloadFileVerifyCore(url, dest, exp, vopt) //暫存檔未建成, 無暫存可留
    }
}


//tagErr, 下載錯誤標註所屬之套件、檔名(檔案組為組名與組內路徑file)與來源(訊息前綴), 不改code
function tagErr(ctx, err, name, source, file = null) {
    if (!isOwnErr(err) && !isStr(codeOf(err))) {
        err = mkErr('E_FS', errMsg(err), { cause: fsErrCause(err) })
    }
    try {
        err.pkg = ctx.pkg
        err.bin = name
        err.source = source
        if (file !== null) {
            err.file = file
        }
        err.message = maskUrl(`fsEnsureBins[${ctx.pkg}] ${file !== null ? `bundle[${name}] file[${file}]` : `file[${name}]`} from ${source}: ${err.message}`)
    }
    catch (e) {}
    _tagged.add(err)
    return err
}


//addLeft, 下載核心回報之刪不掉之暫存檔(結果或錯誤之leftovers)併入本次之leftovers
function addLeft(ctx, e, x) {
    try {
        let l = get(x, 'leftovers')
        if (Array.isArray(l)) {
            for (let v of l) {
                ctx.left.push({ name: e.name, fp: get(v, 'fp'), error: maskUrl(get(v, 'error')) })
            }
        }
    }
    catch (err) {}
}


//mirrorPathOf, 鏡像內之位置: <鏡像>/<套件>/<sha256>/<name>; o.rel(<套件>之下之各段, 如檔案組之[<組識別>, ...path之各段])給了時為<鏡像>/<套件>/<rel>
function mirrorPathOf(ctx, o) {
    let segs = Array.isArray(o.rel) ? o.rel : [o.sha256, o.name]
    if (ctx.mirrorKind === 'dir') {
        return ctx.path.join(ctx.mirrorBase, ctx.pkg, ...segs)
    }
    if (ctx.mirrorKind === 'http') {
        return `${ctx.mirrorBase}/${encodeURIComponent(ctx.pkg)}/${segs.map((s) => encodeURIComponent(s)).join('/')}`
    }
    return ''
}


//localFetch, 自本地鏡像檔讀取之fetch(交fsDownloadFileVerifyCore, 使本地鏡像與網路下載同一套暫存、校驗、原子更名)
function localFetch(ctx, fp) {
    return async (u, init) => {
        let rs = ctx.fs.createReadStream(fp)
        let signal = get(init, 'signal')
        if (signal) {
            signal.addEventListener('abort', () => {
                rs.destroy()
            }, { once: true })
        }
        return new Response(ctx.toWeb(rs), { status: 200 })
    }
}


//fileOf, 事件與錯誤用之檔名: 檔案組之檔為其組內路徑(o.file), 否則為o.name
function fileOf(o) {
    return isStr(o.file) ? o.file : o.name
}


//fromMirror, 自鏡像取得o至dest並以清單校驗; 回傳true(取得)、null(鏡像無此檔)或拒用之說明(校驗不符、讀取或連線失敗)
async function fromMirror(ctx, e, o, dest) {
    let at = mirrorPathOf(ctx, o)
    let exp = { sha256: o.sha256, size: o.size }
    let fn = fileOf(o)
    try {
        if (ctx.mirrorKind === 'dir') {
            let st = lstatOrNull(ctx, at)
            if (st === null) {
                emit(ctx, { step: 'mirror', name: e.name, file: fn, from: at, result: 'miss' })
                if (ctx.trace) {
                    ctx.trace('mirror', { name: e.name, file: fn, result: 'miss' })
                }
                return null
            }
            if (!st.isFile()) {
                throw new Error('the mirror copy is not a file')
            }
            let rv = await verifyTo(ctx, at, dest, exp, verifyOpt(ctx, { fetch: localFetch(ctx, at), maxAttempts: 1, retryOnMismatch: false }))
            addLeft(ctx, e, rv)
        }
        else {
            //離線時不追隨重導(重導可指向鏡像以外之主機, 如GitHub), 重導即拒用; 傳入之fetch須遵守redirect選項
            let fn = ctx.fetchFn
            let f = ctx.offline
                ? (u, init) => {
                    return fn(u, { ...init, redirect: 'manual' })
                }
                : ctx.fetchRaw
            let rv = await verifyTo(ctx, at, dest, exp, verifyOpt(ctx, { fetch: f, retryOnMismatch: false }))
            addLeft(ctx, e, rv)
        }
        emit(ctx, { step: 'mirror', name: e.name, file: fn, from: maskUrl(at), result: 'ok' })
        if (ctx.trace) {
            ctx.trace('mirror', { name: e.name, file: fn, result: 'ok' })
        }
        return true
    }
    catch (err) {
        addLeft(ctx, e, err) //拒用時下載核心刪不掉之暫存檔不得被吞掉
        //下載核心之E_FS、E_RENAME為寫入端(快取或暫存夾)之磁碟錯誤、E_ARG為參數錯誤, 皆不是鏡像之問題, 不續找下一來源(鏡像端之讀取或連線錯誤為E_NETWORK等)
        if (['E_FS', 'E_RENAME', 'E_ARG'].includes(codeOf(err))) {
            throw tagErr(ctx, err, e.name, 'mirror', e.kind === 'bundle' ? fn : null)
        }
        let status = get(err, 'status')
        if (codeOf(err) === 'E_HTTP' && (status === 404 || status === 410)) {
            emit(ctx, { step: 'mirror', name: e.name, file: fn, from: maskUrl(at), result: 'miss' })
            if (ctx.trace) {
                ctx.trace('mirror', { name: e.name, file: fn, result: 'miss' })
            }
            return null
        }
        let reason = maskUrl(`the mirror copy was rejected: ${isStr(codeOf(err)) ? `${codeOf(err)} ` : ''}${errMsg(err).split('\n')[0]}`) //訊息不帶鏡像位置(路徑或網址, V20), 位置見onProgress之from與missing之mirrorPath
        emit(ctx, { step: 'mirror', name: e.name, file: fn, from: maskUrl(at), result: 'rejected', error: reason })
        if (ctx.trace) {
            ctx.trace('mirror', { name: e.name, file: fn, result: 'rejected' })
        }
        return reason
    }
}


//missingOf, 離線缺檔之內部錯誤(由run彙整為E_OFFLINE_MISSING)
function missingOf(ctx, e, reasons) {
    let fp = ctx.path.join(ctx.cacheRoot, e.final.sha256, e.final.name)
    let alt = (o) => {
        return { name: o.name, sha256: o.sha256, size: o.size, url: o.url, mirrorPath: ctx.mirrorKind !== '' ? maskUrl(mirrorPathOf(ctx, o)) : null }
    }
    let src = e.direct !== null ? e.direct : null
    let m = {
        name: e.name,
        sha256: e.final.sha256,
        size: e.final.size,
        cachePath: fp,
        mirrorPath: ctx.mirrorKind !== '' ? maskUrl(mirrorPathOf(ctx, e.final)) : null,
        url: src !== null ? src.url : null,
        member: e.extract !== null ? e.extract.member : null,
        archive: e.archive !== null ? alt(e.archive) : null,
        parts: e.parts !== null ? e.parts.map(alt) : null,
        reasons,
        bundle: null,
    }
    if (ctx.trace) {
        ctx.trace('offline', { name: e.name })
    }
    return mkErr('E_OFFLINE_MISSING', `offline: ${e.name} is missing`, { step: 'offline', missing: [m] })
}


//missingBundleOf, 檔案組之離線缺檔(由run彙整為E_OFFLINE_MISSING): 列出全組(組須整組備妥), have為本次已取得(自鏡像)之組內路徑
function missingBundleOf(ctx, b, have, reasons) {
    let dirB = ctx.path.join(ctx.cacheRoot, b.id)
    let alt = (o) => {
        return { name: o.name, sha256: o.sha256, size: o.size, url: o.url, mirrorPath: ctx.mirrorKind !== '' ? maskUrl(mirrorPathOf(ctx, o)) : null }
    }
    let files = b.files.map((f) => {
        return {
            path: f.path,
            sha256: f.sha256,
            size: f.size,
            missing: !have.has(f.path),
            cachePath: ctx.path.join(dirB, ...f.path.split('/')),
            mirrorPath: ctx.mirrorKind !== '' ? maskUrl(mirrorPathOf(ctx, { rel: [b.id, ...f.path.split('/')] })) : null,
            url: f.src !== null ? f.src.url : null,
            archive: f.arch,
        }
    })
    let archives = b.archives.map((a) => {
        return { archive: a.archive !== null ? alt(a.archive) : null, parts: a.parts !== null ? a.parts.map(alt) : null, assembled: a.assembled, members: a.members.length }
    })
    let m = {
        name: b.name,
        sha256: null,
        size: b.files.reduce((t, f) => t + f.size, 0),
        cachePath: dirB,
        mirrorPath: ctx.mirrorKind !== '' ? maskUrl(mirrorPathOf(ctx, { rel: [b.id] })) : null,
        url: null,
        member: null,
        archive: null,
        parts: null,
        reasons,
        bundle: { id: b.id, files, archives },
    }
    if (ctx.trace) {
        ctx.trace('offline', { name: b.name })
    }
    return mkErr('E_OFFLINE_MISSING', `offline: ${b.name} is missing`, { step: 'offline', missing: [m] })
}


//obtain, 取得o至dest: 鏡像(有設定時)→GitHub或廠商網址(離線時不連); 任何來源皆以清單校驗; 回傳true(取得)
//離線而取不到時: 單一檔拋離線缺檔(missingOf), 檔案組之檔回傳false(由runBundle彙整全組)
async function obtain(ctx, e, o, dest, reasons) {
    let fn = fileOf(o)
    if (ctx.mirrorKind !== '') {
        let r = await fromMirror(ctx, e, o, dest)
        if (r === true) {
            return true
        }
        if (r !== null) {
            reasons.push(r)
        }
    }
    if (ctx.offline) {
        if (e.kind === 'bundle') {
            return false
        }
        throw missingOf(ctx, e, reasons)
    }
    emit(ctx, { step: 'download', name: e.name, file: fn, url: o.url })
    if (ctx.trace) {
        ctx.trace('download', { name: e.name, file: fn })
    }
    try {
        let rv = await verifyTo(ctx, o.url, dest, { sha256: o.sha256, size: o.size }, verifyOpt(ctx, { fetch: ctx.fetchRaw }))
        addLeft(ctx, e, rv) //成功前之嘗試刪不掉之暫存檔
    }
    catch (err) {
        if (ctx.trace) {
            ctx.trace('downloaded', { name: e.name, file: fn, ok: false, code: codeStr(err) })
        }
        throw tagErr(ctx, err, e.name, o.url.startsWith(`${RAW}/`) ? 'github' : 'url', e.kind === 'bundle' ? fn : null)
    }
    if (ctx.trace) {
        ctx.trace('downloaded', { name: e.name, file: fn, ok: true, code: null })
    }
    return true
}


//writeFull, 同步寫完整個緩衝; 寫入量非正整數(零進度或異常回傳)即拋錯, 不無限迴圈
function writeFull(ctx, fd, buf) {
    let off = 0
    while (off < buf.length) {
        let n = ctx.fs.writeSync(fd, buf, off, buf.length - off)
        if (!Number.isSafeInteger(n) || n <= 0) {
            throw new Error(`writeSync returned ${String(n)} for ${buf.length - off} bytes`)
        }
        off += n
    }
}


//concatFiles, 依序串接分割檔為fpOut(排他建立)
async function concatFiles(ctx, fps, fpOut) {
    let fd = ctx.fs.openSync(fpOut, 'wx')
    try {
        for (let fp of fps) {
            let rs = ctx.fs.createReadStream(fp)
            try {
                for await (let chunk of rs) {
                    writeFull(ctx, fd, chunk)
                }
            }
            finally {
                rs.destroy()
            }
        }
    }
    finally {
        ctx.fs.closeSync(fd)
    }
}


//runTar, 執行解壓程式, 回傳{ code, stderr }、{ err, enoent }或{ timeout, exited }
//逾時(ctx.extractMs)則終止之, 並等其結束至多KILL_WAIT_MS(結束前不回傳, 免得清理暫存夾時解壓程式仍在寫入), exited為是否確認已結束
function runTar(ctx, name, prog, args, cwd) {
    return new Promise((resolve) => {
        let done = false
        let timedOut = false
        let timer = null
        let timerKill = null
        let stderr = ''
        let cp = null
        let fin = (r) => {
            if (done) {
                return
            }
            done = true
            clearTimeout(timer)
            clearTimeout(timerKill)
            resolve(r)
        }
        try {
            let spawn = ctx.spawn
            cp = spawn(prog, args, { cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
        }
        catch (err) {
            fin({ err, enoent: codeOf(err) === 'ENOENT' })
            return
        }
        cp.on('error', (err) => {
            if (timedOut) {
                return //終止失敗之error: 續等close或等待上限, 不提早回傳
            }
            fin({ err, enoent: codeOf(err) === 'ENOENT' })
        })
        //串流之錯誤不外拋(結果由error與close事件決定): 無法啟動時(如Windows之工作目錄達260字元)node除行程之error外, 另於已建立之管線發出error(ENOTCONN), 無人監聽即成未捕捉例外而結束本行程
        for (let s of [cp.stdin, cp.stdout, cp.stderr]) {
            if (s) {
                s.on('error', () => {})
            }
        }
        if (cp.stderr) {
            cp.stderr.on('data', (d) => {
                if (stderr.length < 2000) {
                    stderr += String(d)
                }
            })
        }
        cp.on('close', (code) => {
            fin(timedOut ? { timeout: true, exited: true, stderr } : { code, stderr })
        })
        timer = setTimeout(() => {
            timedOut = true
            if (ctx.trace) {
                ctx.trace('kill', { name })
            }
            try {
                cp.kill()
            }
            catch (err) {}
            timerKill = setTimeout(() => {
                fin({ timeout: true, exited: false, stderr })
            }, KILL_WAIT_MS)
        }, ctx.extractMs)
    })
}


//labelOf, 錯誤訊息之前綴: 單一檔為file[<name>], 檔案組為bundle[<name>]
function labelOf(ctx, e) {
    return `fsEnsureBins[${ctx.pkg}] ${e.kind === 'bundle' ? 'bundle' : 'file'}[${e.name}]`
}


//extractErr, 解壓失敗(E_EXTRACT); what為所解之成員之說明, file為檔案組之組內路徑(單一成員時)
function extractErr(ctx, e, what, msg, cause, more = {}) {
    let extra = { step: 'extract', pkg: ctx.pkg, bin: e.name, ...more }
    if (cause !== undefined) {
        extra.cause = fsErrCause(cause) //cause不附原錯誤(其message、path帶出路徑), 改附固定詞彙加錯誤碼之Error(V20)
    }
    return mkErr('E_EXTRACT', maskUrl(`${labelOf(ctx, e)}: can not extract ${what}: ${msg}`), extra)
}


//toBatches, 成員分批(每批成員參數總長至多ARGS_CAP字元, 免逾命令列上限); tarRun與跨程序鎖之預算(lockBudget)共用
function toBatches(members) {
    let batches = []
    let cur = []
    let len = 0
    for (let m of members) {
        if (cur.length > 0 && len + m.length + 1 > ARGS_CAP) {
            batches.push(cur)
            cur = []
            len = 0
        }
        cur.push(m)
        len += m.length + 1
    }
    batches.push(cur)
    return batches
}


//tarHint, 沒有bsdtar而改以PATH之tar解壓失敗時, 附於訊息之說明(缺少之程式與可安裝者), 無可說明者為空字串
//  zip: GNU tar與BusyBox之tar皆不能解(tar本身即bsdtar之系統才能); tgz: GNU tar另需gzip, 以執行gzip確認是否存在(只於失敗後執行)
async function tarHint(ctx, e, cwd, type) {
    if (type === 'zip') {
        return ': bsdtar of libarchive was not found and tar was used instead, but GNU tar and BusyBox tar can not read a zip file; install bsdtar (for example the package libarchive-tools)'
    }
    let r = await runTar(ctx, e.name, 'gzip', ['--version'], cwd)
    if (r.enoent) {
        return ': bsdtar of libarchive was not found and tar was used instead, but GNU tar needs gzip to read a .tar.gz file and gzip was not found either; install gzip or bsdtar (for example the package libarchive-tools)'
    }
    return ''
}


//tarRun, 於cwd以tar(Windows內建tar.exe即bsdtar)自arcRel(zip或tgz, tar依內容辨識)解出members至xRel; 參數皆為cwd內之相對路徑(不經命令列傳遞非ASCII之絕對路徑), 成員前加--
//成員多時分批執行(每批成員參數總長至多ARGS_CAP字元, 免逾命令列上限; tgz每批各自自頭解壓縮一次), 每批各通知extract與extracted; 失敗拋E_EXTRACT(逾時而解壓程式未確認結束者帶workBusy)
async function tarRun(ctx, e, cwd, arcRel, xRel, members, what, type) {
    ctx.fs.mkdirSync(ctx.path.join(cwd, xRel), { recursive: true })
    let batches = toBatches(members)
    for (let batch of batches) {
        //檔案組之錯誤帶file(組內路徑): 一批只有一個成員時為該成員, 多成員之批無法定位單一檔而不帶
        let more = e.kind === 'bundle' && batch.length === 1 ? { file: batch[0] } : {}
        emit(ctx, e.kind === 'bundle' ? { step: 'extract', name: e.name, members: batch.length } : { step: 'extract', name: e.name, member: batch[0] })
        if (ctx.trace) {
            ctx.trace('extract', { name: e.name })
        }
        let args = ['-x', '-f', arcRel, '-C', xRel, '--', ...batch]
        let r = null
        let used = ''
        for (let prog of ctx.tarProgs) {
            used = prog
            r = await runTar(ctx, e.name, prog, args, cwd)
            if (!r.enoent) {
                break
            }
        }
        if (ctx.trace) {
            //result: 'error'為解壓程式不存在或無法啟動, 'timeout'為逾時(exited為終止後是否確認已結束), 'exit'為已結束(code為其離開碼)
            let result = 'enoent' in r ? 'error' : r.timeout ? 'timeout' : 'exit'
            ctx.trace('extracted', { name: e.name, result, code: result === 'exit' && typeof r.code === 'number' ? r.code : null, exited: result === 'timeout' ? r.exited === true : result === 'exit' ? true : null })
        }
        if (ctx.win32 && ((r.enoent && isWinCwdLong(cwd, ctx.path)) || (typeof r.code === 'number' && r.code !== 0 && ctx.path.join(cwd, xRel).length > CWD_MAX))) {
            //Windows之工作目錄過長: 無法啟動者以ENOENT回報(與解壓程式不存在同碼), 只有其下之解壓夾過長者可啟動而進不去(離開碼1); 路徑放cwd欄位, 不進訊息(V20)
            throw extractErr(ctx, e, what, 'the path of the work folder is too long for the extraction program on Windows (see the cwd field of this error); use a shorter cache folder (opt.cacheDir or W_BIN_CACHE)', r.err, { ...more, cwd })
        }
        if (r.enoent) {
            throw extractErr(ctx, e, what, 'the extraction program is not available (Windows 10 1803 and later include tar.exe, other systems need bsdtar of libarchive)', r.err, more)
        }
        if (r.err) {
            throw extractErr(ctx, e, what, errMsg(r.err), r.err, more)
        }
        if (r.timeout) {
            //終止後仍未確認結束: 保留暫存夾(解壓程式可能仍在寫入), 列入leftovers
            throw extractErr(ctx, e, what, `the extraction did not finish within the time budget (opt.totalMs)${r.exited ? '' : `, and the extraction program did not exit within ${KILL_WAIT_MS}ms after being terminated, the work folder is kept (see leftovers)`}`, undefined, r.exited ? { ...more } : { ...more, workBusy: true })
        }
        if (r.code !== 0) {
            let hint = used === 'tar' ? await tarHint(ctx, e, cwd, type) : ''
            throw extractErr(ctx, e, what, `the extraction program exited with code ${r.code}${hint}`, undefined, more) //不附解壓程式之標準錯誤輸出(其文字帶出暫存夾與壓縮檔之路徑, V20)
        }
    }
}


//checkMember, 解出之檔須為一般檔案且大小與SHA-256符合清單; 不符拋E_EXTRACT(不在壓縮檔內、非一般檔案)或E_SIZE_MISMATCH、E_HASH_MISMATCH(step extract); rel為成員之路徑, file為檔案組之組內路徑
async function checkMember(ctx, e, fp, x, rel, file) {
    let more = file !== null ? { file } : {}
    let st = lstatOrNull(ctx, fp)
    if (st === null) {
        throw extractErr(ctx, e, 'a member', 'the member is not in the archive', undefined, more) //成員路徑見錯誤物件之file欄位(檔案組), 訊息不帶路徑(V20)
    }
    if (!st.isFile()) {
        throw extractErr(ctx, e, 'a member', 'the member is not a regular file', undefined, more)
    }
    let h = await hashFile(ctx, fp)
    if (h.size !== x.size) {
        throw mkErr('E_SIZE_MISMATCH', `${labelOf(ctx, e)}: the size of the extracted member does not match the manifest`, { step: 'extract', pkg: ctx.pkg, bin: e.name, ...more, expected: { sha256: x.sha256, size: x.size }, actual: h }) //實際值與期望值見expected、actual欄位, 訊息不帶值(V20)
    }
    if (h.sha256 !== x.sha256) {
        throw mkErr('E_HASH_MISMATCH', `${labelOf(ctx, e)}: the sha256 of the extracted member does not match the manifest`, { step: 'extract', pkg: ctx.pkg, bin: e.name, ...more, expected: { sha256: x.sha256, size: x.size }, actual: h })
    }
}


//extract, 於暫存夾內解出單一檔之成員(e.extract.member)並依清單extract校驗, 回傳解出之檔
async function extract(ctx, e, work, arcRel) {
    let x = e.extract
    await tarRun(ctx, e, work, arcRel, 'x', [x.member], 'the member', x.type)
    let fp = ctx.path.join(work, 'x', ...x.member.split('/'))
    await checkMember(ctx, e, fp, x, x.member, null)
    return fp
}


//getArchive, 於cwd內取得壓縮檔(src.archive), 或各分割(src.parts, 各自校驗)依序組合並校驗src.assembled, 回傳壓縮檔於cwd內之相對路徑; type為清單之壓縮檔類型(組合檔名依之: assembled.zip或assembled.tgz)
//檔案組於離線取不到時回傳''(由runBundle彙整全組), 單一檔則由obtain拋離線缺檔
async function getArchive(ctx, e, src, cwd, reasons, type) {
    if (src.archive !== null) {
        let ok = await obtain(ctx, e, src.archive, ctx.path.join(cwd, 'archive', src.archive.name), reasons)
        return ok ? `archive/${src.archive.name}` : ''
    }
    let fps = []
    for (let p of src.parts) {
        let fp = ctx.path.join(cwd, 'parts', p.name)
        if (!await obtain(ctx, e, p, fp, reasons)) {
            return ''
        }
        fps.push(fp)
    }
    let arcRel = `assembled.${type}`
    let fpArc = ctx.path.join(cwd, arcRel)
    try {
        await concatFiles(ctx, fps, fpArc)
    }
    catch (err) {
        throw mkErr('E_FS', `${labelOf(ctx, e)}: can not assemble the parts: ${errMsg(err)}`, { step: 'assemble', pkg: ctx.pkg, bin: e.name, cause: fsErrCause(err) })
    }
    let h = await hashFile(ctx, fpArc)
    let a = src.assembled
    if (h.size !== a.size || h.sha256 !== a.sha256) {
        let code = h.size !== a.size ? 'E_SIZE_MISMATCH' : 'E_HASH_MISMATCH'
        throw mkErr(code, `${labelOf(ctx, e)}: the ${h.size !== a.size ? 'size' : 'sha256'} of the assembled archive does not match the manifest`, { step: 'assemble', pkg: ctx.pkg, bin: e.name, expected: { sha256: a.sha256, size: a.size }, actual: h })
    }
    return arcRel
}


//place, 已校驗之解出檔原子移入快取; 失敗而最終檔已是期望內容(他方已放好)視為成功
async function place(ctx, e, fpX, dirFinal, fpFinal) {
    ctx.fs.mkdirSync(dirFinal, { recursive: true })
    for (let i = 1; i <= 5; i++) {
        try {
            ctx.fs.renameSync(fpX, fpFinal)
            return
        }
        catch (err) {
            if (await isExpected(ctx, fpFinal, e.final)) {
                return
            }
            let c = codeOf(err)
            if ((!codesBusy.includes(c) && c !== 'ENOENT') || i === 5) {
                throw mkErr('E_RENAME', `${labelOf(ctx, e)}: can not move the extracted file into the cache: ${errMsg(err)}`, { step: 'place', pkg: ctx.pkg, bin: e.name, cause: fsErrCause(err) })
            }
            if (c === 'ENOENT') {
                //目的夾於建立之後被他程序之離線清除(空夾)刪掉(同一sha256而不同檔名之他單位; 排程第639項): 重建再試
                try {
                    ctx.fs.mkdirSync(dirFinal, { recursive: true })
                }
                catch (err2) {}
                continue
            }
            await sleep(200 * i)
        }
    }
}


//mkWork, 於快取夾內建立本次專用之暫存夾(排他建立)
function mkWork(ctx, e) {
    let fail = (err) => {
        return mkErr('E_FS', `${labelOf(ctx, e)}: can not create a work folder in the cache folder: ${errMsg(err)}`, { step: 'prepare', pkg: ctx.pkg, bin: e.name, cause: fsErrCause(err) })
    }
    try {
        ctx.fs.mkdirSync(ctx.cacheRoot, { recursive: true })
    }
    catch (err) {
        throw fail(err)
    }
    for (let i = 0; i < 5; i++) {
        let fp = ctx.path.join(ctx.cacheRoot, `.work-${ctx.pid}-${rnd()}`)
        try {
            ctx.fs.mkdirSync(fp)
            return fp
        }
        catch (err) {
            let c = codeOf(err)
            if ((c !== 'EEXIST' && c !== 'ENOENT') || i === 4) {
                throw fail(err)
            }
            if (c === 'ENOENT') {
                //快取根於建立之後被他程序之離線清除(空夾)刪掉: 重建再試(排程第639項; 持鎖時快取根內有鎖而不會為空, 此為不加鎖時之保險)
                try {
                    ctx.fs.mkdirSync(ctx.cacheRoot, { recursive: true })
                }
                catch (err2) {
                    throw fail(err2)
                }
            }
        }
    }
    return ''
}


//rmWork, 刪除本次之暫存夾(不跟隨連結); 刪不掉者記入本次取得之left(成功時為結果之leftovers、失敗時為錯誤之leftovers)並以進度通知, 不稱已清除
function rmWork(ctx, e, work) {
    try {
        ctx.fs.rmSync(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
    catch (err) {
        ctx.left.push({ name: e.name, fp: work, error: errMsg(err) })
        emit(ctx, { step: 'cleanup', name: e.name, fp: work, error: errMsg(err) })
        if (ctx.trace) {
            ctx.trace('cleanup', { name: e.name, ok: false })
        }
        return
    }
    //暫存夾已整個刪除: 先前回報之其內刪不掉之暫存(如下載核心之.part)已不存在, 自本次取得之leftovers移除
    let pre = `${work}${ctx.win32 ? '\\' : '/'}`
    let left = ctx.left
    for (let k = left.length - 1; k >= 0; k--) {
        let fp = get(left[k], 'fp')
        if (isStr(fp) && keyOf(ctx, fp).startsWith(keyOf(ctx, pre))) {
            left.splice(k, 1)
        }
    }
    if (ctx.trace) {
        ctx.trace('cleanup', { name: e.name, ok: true })
    }
}


//mayTidy, 本次呼叫是否可能建立資料夾而須於離線缺檔時清除: 只有離線且有鏡像者(鏡像之取得經鎖、下載核心與暫存夾而建夾);
//離線且無鏡像者不建任何資料夾(只等候他方之鎖, 先於建夾即回報缺檔), 其清除只會刪到他程序所建者(排程第639項之競態), 故不記也不清
function mayTidy(ctx) {
    return ctx.offline && ctx.mirrorKind !== ''
}


//noteFresh, 離線(且有鏡像)時記下fd(本檔之<快取>/<sha256>夾或檔案組之組資料夾)及其上層中「此刻尚不存在」之資料夾(自fd往上, 遇存在者即止)
//回傳fd本身是否為此刻尚不存在(本單位之夾: 由runEntry/runBundle於持有本單位之鎖時清除, tidyUnit); 其上層(快取根等)記入ctx.fresh, 缺檔reject前由tidyFresh清除
//原本已存在之夾不記; 讀不到狀態(權限等)則不記
function noteFresh(ctx, fd) {
    let unitFresh = false
    let cur = fd
    for (;;) {
        let st = null
        try {
            st = lstatOrNull(ctx, cur)
        }
        catch (err) {
            return unitFresh
        }
        if (st !== null) {
            return unitFresh
        }
        if (cur === fd) {
            unitFresh = true
        }
        else if (!ctx.fresh.includes(cur)) {
            ctx.fresh.push(cur)
        }
        let up = ctx.path.join(cur, '..')
        if (up === cur) {
            return unitFresh
        }
        cur = up
    }
}


//rmdirQuiet, 只刪空資料夾(rmdirSync; 非空或刪不掉者保留不報錯), 回傳是否刪除; 傳入之fs無rmdirSync者不處理
function rmdirQuiet(ctx, fp) {
    try {
        let rmdir = get(ctx.fsRaw, 'rmdirSync')
        if (isfun(rmdir)) {
            rmdir.call(ctx.fsRaw, fp)
            return true
        }
    }
    catch (err) {}
    return false
}


//tidyUnit, 離線缺檔時清除本單位之夾(noteFresh時尚不存在者)中仍為空者; 只在持有本單位之鎖時呼叫(排程第639項):
//他程序取得同一單位必先持鎖, 故持鎖期間此夾不會是他程序下載中(下載核心已建夾而尚未建暫存檔)之夾
function tidyUnit(ctx, fd) {
    if (rmdirQuiet(ctx, fd)) {
        ctx.tidy.n++
    }
}


//tidyFresh, 離線缺檔reject前, 把noteFresh所記之上層資料夾(快取根及其上層)中仍為空者刪除(由深而淺, 用rmdirSync只刪空夾, 非空或刪不掉者保留不報錯); 回傳刪除之個數(含持鎖時已清除之本單位之夾)
//缺檔之嘗試不得留下本次新建之空資料夾; 快取根只在為空時刪除(他程序之鎖、暫存夾、<sha256>夾皆在其內而使之非空), 他程序「建快取根後建其內之夾」之兩步遇快取根被刪(ENOENT)皆重建再試(tryLock、mkWork、writeLast), 故不因此失敗或不加鎖
function tidyFresh(ctx) {
    let n = ctx.tidy.n
    ctx.tidy.n = 0
    let fps = [...ctx.fresh].sort((a, b) => b.length - a.length)
    ctx.fresh.length = 0
    for (let fp of fps) {
        if (rmdirQuiet(ctx, fp)) {
            n++
        }
    }
    return n
}


//sweepOrphans, 持有本單位之鎖時(取得或接手後), 清除確定無主之暫存(排程第634項①): 快取根之.work-<pid>-<亂數>(暫存夾)與manifest-last.json.<pid>.<亂數>.part(主幹清單副本之暫存檔),
//及fd(本檔之<sha256>夾; 檔案組為null)內本檔之<檔名>.<pid>.<亂數>.part(下載核心之暫存檔; 只認本檔之檔名, 同一sha256之他檔名之暫存與快取檔不動)
//無主: pid不是本程序、不在任何現存之鎖之持有者紀錄內(含他主機之持有者), 且為本次接手之持有者(gone: 已不在或逾其上限), 或本機已不存在(ESRCH)且其修改時間逾本單位之預算(名稱不帶主機: 他主機之行程於本機必為ESRCH, 以時間排除其使用中者; 複審twsm3 D2);
//傳入之fs無readdirSync者不清; 刪除失敗者保留不報錯; 有清除時通知lock-orphan
function sweepOrphans(ctx, e, fd, gone) {
    let readdir = get(ctx.fsRaw, 'readdirSync')
    if (!isfun(readdir)) {
        return
    }
    let ls = (d) => {
        try {
            let r = readdir.call(ctx.fsRaw, d)
            return Array.isArray(r) ? r.filter((v) => typeof v === 'string') : []
        }
        catch (err) {
            return []
        }
    }
    let names = ls(ctx.cacheRoot)
    let claimed = new Set([ctx.pid])
    for (let n of names) {
        if (/^\.lock-[0-9a-f]{32}$/.test(n)) {
            let rd = readLock(ctx, ctx.path.join(ctx.cacheRoot, n))
            if (rd.state !== 'held' || rd.rec === null) {
                continue
            }
            claimed.add(rd.rec.pid)
        }
    }
    let budget = lockBudget(ctx, e)
    let stale = (fp) => {
        try {
            return Date.now() - ctx.fs.lstatSync(fp).mtimeMs > budget
        }
        catch (err) {
            return false
        }
    }
    let ownerless = (s, fp) => {
        let pid = Number(s)
        return Number.isSafeInteger(pid) && pid > 0 && !claimed.has(pid) && (gone.has(pid) || (!pidAlive(pid) && stale(fp)))
    }
    let unlinkQuiet = (fp) => {
        try {
            ctx.fs.unlinkSync(fp)
            return true
        }
        catch (err) {
            return false
        }
    }
    let nWork = 0
    let nPart = 0
    for (let n of names) {
        let fp = ctx.path.join(ctx.cacheRoot, n)
        let m = /^\.work-(\d+)-[0-9a-z]+$/.exec(n)
        if (m !== null && ownerless(m[1], fp) && rmQuiet(ctx, fp)) {
            nWork++
        }
        let m2 = /^manifest-last\.json\.(\d+)\.[0-9a-z]+\.part$/.exec(n)
        if (m2 !== null && ownerless(m2[1], fp) && unlinkQuiet(fp)) {
            nPart++
        }
    }
    if (fd !== null) {
        let pre = `${e.final.name}.`
        for (let n of ls(fd)) {
            let m = n.startsWith(pre) ? /^(\d+)\.[0-9a-z]+\.part$/.exec(n.slice(pre.length)) : null
            let fp = ctx.path.join(fd, n)
            if (m !== null && ownerless(m[1], fp) && unlinkQuiet(fp)) {
                nPart++
            }
        }
    }
    if (nWork + nPart > 0 && ctx.trace) {
        ctx.trace('lock-orphan', { name: e.name, work: nWork, part: nPart })
    }
}


//rmQuiet, 刪除(含資料夾)且不拋錯; 回傳是否已不存在
function rmQuiet(ctx, fp) {
    try {
        ctx.fs.rmSync(fp, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
        return true
    }
    catch (err) {
        return false
    }
}


//lockKey, 取得單位之鎖鍵: 單一檔'f/<sha256>/<name>'、檔案組'b/<組識別>'(Windows不分大小寫)之SHA-256前32碼
function lockKey(ctx, e) {
    let unit = e.kind === 'bundle' ? `b/${e.id}` : `f/${e.final.sha256}/${e.final.name}`
    if (ctx.win32) {
        unit = unit.toLowerCase()
    }
    return ctx.createHash('sha256').update(unit).digest('hex').slice(0, 32)
}


//lockBudget, 鎖之持有上限與等候上限(毫秒): 依本單位於持鎖期間可能之下載次數與解壓批數推得
//每次下載(fsDownloadFileVerifyCore)之整體上限為opt.totalMs(其截止時間於首次嘗試前即定, 已含opt.maxAttempts之各次嘗試與重試間隔, 故maxAttempts不再相乘); 每批解壓之上限亦為opt.totalMs, 另加終止後等其結束之KILL_WAIT_MS
//下載次數: 有鏡像者每個來源先試鏡像(各1次)再試GitHub或廠商網址; 檔案組另加鏡像之組資料夾逐檔各1次; 壓縮檔者另加鏡像之最終檔1次; 另加校驗、更名、刪除暫存等非下載時間之寬裕(opt.totalMs與60秒之小者)
function lockBudget(ctx, e) {
    return unitBudget(e, ctx.extractMs, ctx.mirrorKind !== '') //ctx.extractMs與fsDownloadFileVerifyCore之opt.totalMs同規則與預設(600000)之有效值
}


//unitBudget, 一個取得單位(正規化後之清單項e)之取得預算(毫秒), T為opt.totalMs之有效值, hasMirror為是否使用鏡像; lockBudget與fsEnsureBinsBudget共用之單一算式(排程第634項③)
function unitBudget(e, T, hasMirror) {
    let m = hasMirror ? 1 : 0
    let nSrc = (a) => {
        return (a.parts !== null ? a.parts.length : 1) * (m + 1)
    }
    let n = 0
    let x = 0
    if (e.kind === 'bundle') {
        n += m * e.files.length
        for (let f of e.files) {
            if (f.src !== null) {
                n += m + 1
            }
        }
        for (let a of e.archives) {
            n += nSrc(a)
            x += toBatches(a.members.map((f) => f.path)).length
        }
    }
    else if (e.extract === null) {
        n += m + 1
    }
    else {
        n += m + nSrc(e)
        x += 1
    }
    return n * T + x * (T + KILL_WAIT_MS) + Math.min(T, 60000)
}


//pidAlive, 本機行程是否存在: 判定之單一擁有者為isPidAlive(process.kill(pid, 0)只檢查不送訊號; ESRCH為不存在, EPERM與其他錯誤皆視為存在)
//  呼叫端之pid已確認為正之安全整數; 超過pid_t上限者(isPidAlive判無效回false)視為存在而交由持有上限判定(process.kill對此類值拋ERR_INVALID_ARG_TYPE而非ESRCH, 同原判定)
function pidAlive(pid) {
    return pid > PID_MAX || isPidAlive(pid)
}


//readLock, 讀鎖資料夾L之狀態: { state: 'absent' }(不存在)、{ state: 'busy' }(讀取遇占用等暫時錯誤, 稍後再讀)、{ state: 'held', rec, id, mtimeMs }
//rec為持有者紀錄{ v, pid, host, at, limitMs, token }, 無法解析(缺紀錄檔、非資料夾、格式不符)者為null; id為鎖之身分(紀錄之token, 或無紀錄者之資料夾識別), 供接手前後比對
function readLock(ctx, L) {
    let st = null
    try {
        st = lstatOrNull(ctx, L)
    }
    catch (err) {
        return { state: 'busy' }
    }
    if (st === null) {
        return { state: 'absent' }
    }
    let rec = null
    if (st.isDirectory()) {
        let fo = ctx.path.join(L, LOCK_OWNER)
        try {
            let so = lstatOrNull(ctx, fo)
            if (so === null) {
                if (lstatOrNull(ctx, L) === null) {
                    return { state: 'absent' } //讀取期間已被移走
                }
            }
            else if (so.isFile() && so.size <= 4096) {
                let r = JSON.parse(String(ctx.fs.readFileSync(fo, 'utf8')))
                let ok = isObj(r) && r.v === 1 && Number.isSafeInteger(r.pid) && r.pid > 0 && typeof r.host === 'string' &&
                    Number.isFinite(r.at) && Number.isFinite(r.limitMs) && r.limitMs > 0 && typeof r.token === 'string' && /^[0-9a-z-]{1,64}$/.test(r.token)
                rec = ok ? { v: 1, pid: r.pid, host: r.host, at: r.at, limitMs: r.limitMs, token: r.token } : null
            }
        }
        catch (err) {
            //只有內容無法解析(非JSON)才算紀錄無法解析; 讀取錯誤(Windows下他程序正更名或刪除之EPERM、EBUSY, 或EMFILE、EIO等)一律稍後再讀, 不當成無法解析而接手存活之鎖(twsm2複審D1)
            if (!(err instanceof SyntaxError)) {
                return { state: 'busy' }
            }
            rec = null
        }
    }
    let id = rec !== null ? `t:${rec.token}` : `x:${st.dev}:${st.ino}:${st.mtimeMs}`
    return { state: 'held', rec, id, mtimeMs: st.mtimeMs }
}


//staleOf, 鎖是否可接手: 'dead'(持有者為本機行程且已不存在)、'expired'(持有逾其紀錄之上限)、'invalid'(無法解析之紀錄逾寬限), 否則null
//持有者紀錄之主機名與本程序皆可取得且不同時(快取夾為網路共用), 其PID不可查, 只依持有上限判定
function staleOf(ctx, rd, now) {
    let r = rd.rec
    if (r === null) {
        return now - rd.mtimeMs >= LOCK_INVALID_GRACE ? 'invalid' : null
    }
    let sameHost = r.host === '' || ctx.host === '' || r.host.toLowerCase() === ctx.host.toLowerCase()
    if (sameHost && !pidAlive(r.pid)) {
        return 'dead'
    }
    if (now > r.at + r.limitMs) {
        return 'expired'
    }
    return null
}


//tryLock, 建立鎖: 先於快取夾內建暫存資料夾並寫入持有者紀錄, 再一次更名為L(L已存在時更名失敗: 鎖之建立為原子, 且他程序看到之鎖必已含紀錄)
//回傳'ok'(已持有)、'busy'(L已存在或更名遇占用)、'fail'(無法建立: 快取夾不可寫等, 呼叫端不加鎖照舊取得, 既有之錯誤由其後之步驟回報)
function tryLock(ctx, L, rec) {
    let tmp = `${L}.new-${rnd()}`
    for (let i = 1; ; i++) {
        try {
            ctx.fs.mkdirSync(ctx.cacheRoot, { recursive: true })
        }
        catch (err) {
            return 'fail'
        }
        try {
            ctx.fs.mkdirSync(tmp)
            break
        }
        catch (err) {
            //快取根於建立之後被他程序之離線清除(空夾)刪掉(ENOENT): 重建再試, 不因他程序之清除而不加鎖(排程第639項)
            if (codeOf(err) !== 'ENOENT' || i >= 5) {
                return 'fail'
            }
        }
    }
    let fd = null
    try {
        fd = ctx.fs.openSync(ctx.path.join(tmp, LOCK_OWNER), 'wx')
        writeFull(ctx, fd, Buffer.from(JSON.stringify(rec), 'utf8'))
    }
    catch (err) {
        if (fd !== null) {
            try {
                ctx.fs.closeSync(fd)
            }
            catch (e) {}
        }
        rmQuiet(ctx, tmp)
        return 'fail'
    }
    try {
        ctx.fs.closeSync(fd)
    }
    catch (err) {
        rmQuiet(ctx, tmp)
        return 'fail'
    }
    try {
        ctx.fs.renameSync(tmp, L)
        return 'ok'
    }
    catch (err) {
        rmQuiet(ctx, tmp)
        let c = codeOf(err)
        return c === 'EEXIST' || c === 'ENOTEMPTY' || codesBusy.includes(c) ? 'busy' : 'fail'
    }
}


//takeover, 移除可接手之鎖(rd為判定時所讀): 先排他建立以該鎖身分為名之接手標記(.del-), 同一個鎖只有一個程序能接手;
//持標記後再讀一次, 仍為同一個鎖才更名移走(更名為原子, 只有一方能移走), 移走後核對所移走者確為所判定之鎖才刪除, 否則(他方已接手並建新鎖)移回
//回傳是否已移除; 未移除者(他方正在接手或已接手)由呼叫端續等候
async function takeover(ctx, e, L, rd, why) {
    let D = `${L}.del-${ctx.createHash('sha256').update(rd.id).digest('hex').slice(0, 16)}`
    try {
        ctx.fs.mkdirSync(D)
    }
    catch (err) {
        if (codeOf(err) === 'EEXIST') {
            //接手標記殘留(接手者於數個同步操作之間被終止): 逾時即移除, 下一輪再接手
            try {
                let sd = lstatOrNull(ctx, D)
                if (sd !== null && Date.now() - sd.mtimeMs > LOCK_DEL_STALE) {
                    rmQuiet(ctx, D)
                }
            }
            catch (e2) {}
        }
        return false
    }
    try {
        let rd2 = readLock(ctx, L)
        if (rd2.state !== 'held' || rd2.id !== rd.id) {
            return false
        }
        let aside = `${L}.old-${rnd()}`
        try {
            ctx.fs.renameSync(L, aside)
        }
        catch (err) {
            return false
        }
        let rd3 = readLock(ctx, aside)
        if (rd3.state === 'held' && rd3.id === rd.id) {
            if (!rmQuiet(ctx, aside)) {
                ctx.left.push({ name: e.name, fp: aside, error: 'the stale lock folder taken over could not be removed' })
            }
            if (ctx.trace) {
                ctx.trace('lock-takeover', { name: e.name, why })
            }
            return true
        }
        try {
            ctx.fs.renameSync(aside, L) //移走的不是所判定之鎖: 移回
        }
        catch (err) {
            ctx.left.push({ name: e.name, fp: aside, error: 'a lock folder moved aside could not be moved back' })
        }
        return false
    }
    finally {
        rmQuiet(ctx, D)
    }
}


//lockTimeoutErr, 等候他程序之取得逾上限
function lockTimeoutErr(ctx, e, rd) {
    let what = e.kind === 'bundle' ? 'bundle' : 'file'
    let pid = rd && rd.state === 'held' && rd.rec !== null ? rd.rec.pid : null
    return mkErr('E_LOCK_TIMEOUT', `${labelOf(ctx, e)}: another process is getting the same ${what} and did not finish within the wait limit (derived from opt.totalMs); retry later, or end the process holding the lock`, { step: 'lock', pkg: ctx.pkg, bin: e.name, holderPid: pid })
}


//lockUnit, 取得單位e之跨程序鎖; hold為false時(離線且無鏡像: 無來源可取)只等候他程序之鎖釋放而不建立
//回傳{ L, token, waited, gone }: L為所持有之鎖(null為未持有: 不加鎖或只等候), waited為是否曾等候, gone為本次接手之持有者(已不在或逾其上限)之pid集合(供sweepOrphans); 逾等候上限reject E_LOCK_TIMEOUT
//等候上限為本程序之預算(lockBudget), 每換一個持有者重新起算; 可接手之鎖(持有者已不在、逾其上限、紀錄無法解析)先接手再建立
async function lockUnit(ctx, e, hold) {
    let L = ''
    let budget = 0
    let gone = new Set()
    try {
        L = ctx.path.join(ctx.cacheRoot, `${LOCK_PREFIX}${lockKey(ctx, e)}`)
        budget = lockBudget(ctx, e)
    }
    catch (err) {
        //無法取得鎖鍵(傳入之crypto異常等): 不加鎖
        if (ctx.trace) {
            ctx.trace('lock-skip', { name: e.name, why: 'fail' })
        }
        return { L: null, token: '', waited: false, gone }
    }
    let token = `${ctx.pid}-${rnd()}`
    let waited = false
    let holder = null
    let until = nowMonoMs() + budget //等候期限只於本程序內相減, 用單調時鐘; 鎖內記載之時刻與檔案修改時間供跨程序比對, 用系統時鐘
    let delay = LOCK_POLL_MIN
    let nGone = 0
    let goneAt = null
    let rd = null
    let skip = (why) => {
        if (ctx.trace) {
            ctx.trace('lock-skip', { name: e.name, why })
        }
        return { L: null, token: '', waited, gone }
    }
    for (;;) {
        if (hold) {
            let r = tryLock(ctx, L, { v: 1, pid: ctx.pid, host: ctx.host, at: Date.now(), limitMs: budget, token })
            if (r === 'ok') {
                return { L, token, waited, gone }
            }
            if (r === 'fail') {
                return skip('fail') //無法建立鎖(快取資料夾不可寫等): 不加鎖照舊取得, 既有之錯誤由其後之步驟回報
            }
        }
        rd = readLock(ctx, L)
        if (rd.state === 'absent') {
            if (!hold) {
                return { L: null, token: '', waited, gone }
            }
            //更名遇占用而鎖已不存在(他程序剛釋放, 或Windows下防毒等短暫占用剛建立之資料夾): 稍後重試, 以時間而非次數為限(twsm2複審D2), 持續逾LOCK_GONE_MS才不加鎖
            if (goneAt === null) {
                goneAt = nowMonoMs()
            }
            nGone++
            if (nowMonoMs() - goneAt > LOCK_GONE_MS) {
                return skip('busy')
            }
            await sleep(Math.min(10 * nGone, 200))
            continue
        }
        nGone = 0
        goneAt = null
        if (rd.state === 'held') {
            let why = staleOf(ctx, rd, Date.now())
            if (why !== null && await takeover(ctx, e, L, rd, why)) {
                if (why !== 'invalid' && rd.rec !== null) {
                    gone.add(rd.rec.pid) //已不在或逾其上限之持有者: 其暫存夾與暫存檔視為無主(sweepOrphans)
                }
                continue
            }
            if (rd.id !== holder) {
                holder = rd.id
                until = nowMonoMs() + budget
            }
        }
        if (!waited) {
            waited = true
            emit(ctx, { step: 'wait', name: e.name, pid: rd.state === 'held' && rd.rec !== null ? rd.rec.pid : null })
            if (ctx.trace) {
                ctx.trace('lock-wait', { name: e.name, phase: 'start', hit: null })
            }
        }
        if (nowMonoMs() > until) {
            if (ctx.trace) {
                ctx.trace('lock-wait', { name: e.name, phase: 'timeout', hit: null })
            }
            throw lockTimeoutErr(ctx, e, rd)
        }
        await sleep(delay + Math.floor(Math.random() * (delay / 2)))
        delay = Math.min(LOCK_POLL_MAX, Math.round(delay * 1.5))
    }
}


//lockRecheck, 取得鎖(或等候結束)後重新檢查快取(他程序可能已放好): again回傳是否命中; 未持鎖且未等候者不檢查
async function lockRecheck(ctx, e, lk, again) {
    if (lk.L === null && !lk.waited) {
        return false
    }
    let hit = await again()
    if (lk.waited && ctx.trace) {
        ctx.trace('lock-wait', { name: e.name, phase: 'end', hit })
    }
    if (hit) {
        if (ctx.trace) {
            ctx.trace('cache', { name: e.name, hit: true })
        }
    }
    return hit
}


//unlockUnit, 釋放所持有之鎖(成功、失敗、例外路徑皆經finally呼叫): 只在鎖仍為本次所建(token相同)時更名移走再刪除(不就地刪除: 免刪到他方於刪除期間放入之新鎖);
//每次更名前重讀token(重試期間可能已被他方接手; twsm2複審D4); 讀取持續遇占用者最後仍嘗試更名(twsm2複審D3), 再以所移走者之token核對: 不是本次之鎖、或無從核對且更名前未確認者移回;
//已被他方接手者不動; 釋放不了者列入本次取得之leftovers(持有者行程結束後由他程序依PID接手)
async function unlockUnit(ctx, e, lk) {
    if (lk.L === null) {
        return
    }
    let L = lk.L
    let aside = `${L}.rel-${rnd()}`
    let moved = false
    let verified = false //更名前一刻已讀到本次之token
    for (let i = 1; i <= LOCK_BUSY_TRIES; i++) {
        let rd = readLock(ctx, L)
        if (rd.state === 'absent' || (rd.state === 'held' && (rd.rec === null || rd.rec.token !== lk.token))) {
            return //已被他方接手(本次逾上限而被判過期)
        }
        verified = rd.state === 'held'
        if (!verified && i < LOCK_BUSY_TRIES) {
            await sleep(20 * i) //讀取遇占用: 稍後再讀; 最後一次仍嘗試更名
            continue
        }
        try {
            ctx.fs.renameSync(L, aside)
            moved = true
            break
        }
        catch (err) {
            let c = codeOf(err)
            if (c === 'ENOENT') {
                return
            }
            if (!codesBusy.includes(c)) {
                break
            }
            await sleep(20 * i)
        }
    }
    if (!moved) {
        ctx.left.push({ name: e.name, fp: L, error: 'the lock could not be released' })
        return
    }
    //核對所移走者: 不是本次之鎖(更名前一刻被他方接手而建之新鎖)、或讀不到且更名前未確認者, 移回
    let rd2 = { state: 'busy' }
    for (let i = 1; i <= LOCK_BUSY_TRIES && rd2.state === 'busy'; i++) {
        rd2 = readLock(ctx, aside)
        if (rd2.state === 'busy') {
            await sleep(20 * i)
        }
    }
    if (rd2.state === 'absent') {
        return
    }
    let mine = rd2.state === 'held' && rd2.rec !== null && rd2.rec.token === lk.token
    if (!mine && (rd2.state === 'held' || !verified)) {
        try {
            ctx.fs.renameSync(aside, L)
            return
        }
        catch (err) {
            ctx.left.push({ name: e.name, fp: aside, error: 'a lock folder moved aside could not be moved back' })
            return
        }
    }
    if (!rmQuiet(ctx, aside)) {
        ctx.left.push({ name: e.name, fp: aside, error: 'the released lock folder could not be removed' })
    }
}


//runEntry, 取得一個檔: 快取(校驗, 無鎖)→未命中則取得跨程序鎖(等候他程序者於釋放後重新檢查快取, 命中即用)→鏡像→GitHub或廠商網址; 鎖於成功、失敗、例外皆釋放
async function runEntry(ctx, e, fd, fpFinal) {
    let hit = await checkCache(ctx, e, fpFinal)
    if (ctx.trace) {
        ctx.trace('cache', { name: e.name, hit })
    }
    if (hit) {
        emit(ctx, { step: 'cache', name: e.name, fp: fpFinal, hit: true })
        if (ctx.trace) {
            ctx.trace('ready', { name: e.name })
        }
        return fpFinal
    }
    //離線且有鏡像: 記下本檔之<sha256>夾與快取根(及其上層)中尚不存在者, 缺檔時清掉仍為空者(本檔之夾於持鎖時清, 上層於reject前清; 鎖之建立在此之後, 其建立之快取根亦在其列); 離線且無鏡像者不建任何夾, 不記不清(排程第639項)
    let unitFresh = mayTidy(ctx) ? noteFresh(ctx, fd) : false
    let lk = await lockUnit(ctx, e, !(ctx.offline && ctx.mirrorKind === ''))
    try {
        if (lk.L !== null) {
            sweepOrphans(ctx, e, fd, lk.gone) //持鎖: 清除確定無主之暫存夾與暫存檔(排程第634項①)
        }
        if (await lockRecheck(ctx, e, lk, () => checkCache(ctx, e, fpFinal))) {
            emit(ctx, { step: 'cache', name: e.name, fp: fpFinal, hit: true })
            if (ctx.trace) {
                ctx.trace('ready', { name: e.name })
            }
            return fpFinal
        }
        return await getEntry(ctx, e, fd, fpFinal)
    }
    catch (err) {
        if (unitFresh && lk.L !== null && isOfflineMissing(err)) {
            tidyUnit(ctx, fd) //持有本單位之鎖時清除本檔之空<sha256>夾(他程序取得同一單位必先持鎖, 不會刪到其下載中之夾)
        }
        throw err
    }
    finally {
        await unlockUnit(ctx, e, lk)
    }
}


//isOfflineMissing, 是否為離線缺檔之內部錯誤(missingOf、missingBundleOf所建, 由ensureAll彙整為E_OFFLINE_MISSING)
function isOfflineMissing(err) {
    return isOwnErr(err) && err.code === 'E_OFFLINE_MISSING' && err.step === 'offline'
}


//getEntry, 快取未命中之單一檔之取得(持鎖期間): 鏡像→GitHub或廠商網址; 壓縮檔於暫存夾內取得、組合、解出、校驗後才移入快取
async function getEntry(ctx, e, fd, fpFinal) {
    //取得後不記入行程內記憶(放入後至記錄前可能被換掉), 下次使用時再校驗一次
    let reasons = []
    if (e.extract === null) {
        await obtain(ctx, e, e.direct, fpFinal, reasons)
        emit(ctx, { step: 'ready', name: e.name, fp: fpFinal })
        if (ctx.trace) {
            ctx.trace('ready', { name: e.name })
        }
        return fpFinal
    }

    //鏡像可能已有解出之最終檔(由快取夾製成之鏡像)
    if (ctx.mirrorKind !== '') {
        let r = await fromMirror(ctx, e, e.final, fpFinal)
        if (r === true) {
            emit(ctx, { step: 'ready', name: e.name, fp: fpFinal })
            if (ctx.trace) {
                ctx.trace('ready', { name: e.name })
            }
            return fpFinal
        }
        if (r !== null) {
            reasons.push(r)
        }
    }

    //離線且無鏡像: 壓縮檔與分割檔皆無來源可取(離線不連網), 先於建暫存夾即回報缺檔, 不建立快取夾(唯讀之套件根亦得E_OFFLINE_MISSING而非建夾失敗)
    if (ctx.offline && ctx.mirrorKind === '') {
        throw missingOf(ctx, e, reasons)
    }

    let work = mkWork(ctx, e)
    if (ctx.trace) {
        ctx.trace('work', { name: e.name })
    }
    let keep = false
    try {
        let arcRel = await getArchive(ctx, e, e, work, reasons, e.extract.type)
        let fpX = await extract(ctx, e, work, arcRel)
        await place(ctx, e, fpX, fd, fpFinal)
        if (ctx.trace) {
            ctx.trace('place', { name: e.name })
        }
    }
    catch (err) {
        keep = isOwnErr(err) && err.workBusy === true //解壓程式未確認結束: 不刪暫存夾
        throw err
    }
    finally {
        if (keep) {
            ctx.left.push({ name: e.name, fp: work, error: 'the extraction program did not exit, the work folder is kept' })
            if (ctx.trace) {
                ctx.trace('cleanup', { name: e.name, ok: false })
            }
        }
        else {
            rmWork(ctx, e, work)
        }
    }
    emit(ctx, { step: 'ready', name: e.name, fp: fpFinal })
    if (ctx.trace) {
        ctx.trace('ready', { name: e.name })
    }
    return fpFinal
}


//checkOne, 快取之檔案組內之一檔是否為期望內容(一般檔案且大小與SHA-256皆符合本次清單); 不刪除(不符之組由runBundle整組重取後替換)
//本行程內已校驗且檔案識別未變、期望值相同者不重複雜湊; 雜湊後再確認識別未變, 雜湊期間被換掉者重新檢查(至多CACHE_RECHECK次), 仍變動則E_FS
async function checkOne(ctx, b, f, fp) {
    let key = keyOf(ctx, fp)
    let want = `${f.sha256}|${f.size}`
    let rd = (err) => {
        return cacheErr(ctx, b, `can not read the cached file: ${errMsg(err)}`, err)
    }
    for (let n = 0; n <= CACHE_RECHECK; n++) {
        let st = null
        try {
            st = lstatOrNull(ctx, fp)
        }
        catch (err) {
            throw rd(err)
        }
        if (st === null || !st.isFile() || st.size !== f.size) {
            _verified.delete(key)
            return false
        }
        let id = idOf(st)
        if (_verified.get(key) === `${id}|${want}`) {
            return true
        }
        _verified.delete(key)
        let r = null
        try {
            r = await hashFile(ctx, fp)
        }
        catch (err) {
            throw rd(err)
        }
        let st2 = null
        try {
            st2 = lstatOrNull(ctx, fp)
        }
        catch (err) {
            throw rd(err)
        }
        if (st2 === null || !st2.isFile() || idOf(st2) !== id) {
            continue //雜湊期間被換掉或刪除: 所雜湊者不一定是現在之檔
        }
        if (r.size === f.size && r.sha256 === f.sha256) {
            _verified.set(key, `${id}|${want}`)
            return true
        }
        return false
    }
    throw cacheErr(ctx, b, `the cached file kept changing while being verified (${CACHE_RECHECK + 1} times), another process may be writing it; retry later`)
}


//checkBundle, 快取之檔案組(規格M6、D4): <快取>/<組識別>須為資料夾(非連結), 組內每檔皆為一般檔案且大小與SHA-256符合本次清單(只校驗清單所列之檔)
//回傳'hit'(整組可用)、'miss'(組資料夾不存在)或'bad'(存在而不符: 缺檔、竄改、非一般檔案、非資料夾)
async function checkBundle(ctx, b, dirB) {
    let st = null
    try {
        st = lstatOrNull(ctx, dirB)
    }
    catch (err) {
        throw cacheErr(ctx, b, `can not read the cached bundle: ${errMsg(err)}`, err)
    }
    if (st === null) {
        return 'miss'
    }
    if (!st.isDirectory()) {
        return 'bad'
    }
    for (let f of b.files) {
        let ok = await checkOne(ctx, b, f, ctx.path.join(dirB, ...f.path.split('/')))
        if (!ok) {
            return 'bad'
        }
    }
    return 'hit'
}


//publishBundle, 整組原子發布: 已逐檔校驗之暫存組資料夾stage以一次更名成為dirB(<快取>/<組識別>)
//回傳'placed'(放入)、'replaced'(先移走不符之舊組後放入)或'exists'(目標已是整組校驗通過之組: 他方已發布, 本次之組捨棄)
//目標不符: 先將之移入本次暫存夾再更名; 所移走者於移走後再校驗, 若其實已是整組可用之組(他方於本次判定之後才放好)即移回並採用之;
//目標於移走前已消失(他方已移走)、或更名衝突(EEXIST、ENOTEMPTY)後目標已消失即重試更名; 最終失敗(含其後之讀取錯誤)時, 若曾移走舊組且目標仍不存在即盡力移回,
//移不回(目標已被他方放入或移回失敗)者隨暫存夾刪除(不符之組本應刪除, 規格D4; 所移走之好組移回失敗而本次之組已放入者為同內容之組); 移不走(使用中等)或更名失敗為E_RENAME
async function publishBundle(ctx, b, stage, dirB, work) {
    let aside = null //本次最先移走之舊組(於work內)
    let restore = () => {
        if (aside !== null) {
            try {
                if (lstatOrNull(ctx, dirB) === null) {
                    ctx.fs.renameSync(aside, dirB)
                }
            }
            catch (e) {}
        }
    }
    let fail = (msg, err) => {
        restore()
        return mkErr('E_RENAME', `${labelOf(ctx, b)}: ${msg}: ${errMsg(err)}`, { step: 'place', pkg: ctx.pkg, bin: b.name, cause: fsErrCause(err) })
    }
    let check = async (fp) => {
        //發布期間之校驗之讀取錯誤: 先移回舊組再拋出
        try {
            return await checkBundle(ctx, b, fp)
        }
        catch (err) {
            restore()
            throw err
        }
    }
    for (let i = 1; i <= 5; i++) {
        try {
            ctx.fs.renameSync(stage, dirB)
            return aside !== null ? 'replaced' : 'placed'
        }
        catch (err) {
            let s = await check(dirB)
            if (s === 'hit') {
                return 'exists'
            }
            if (s === 'bad') {
                let old = ctx.path.join(work, `old${i}`)
                try {
                    ctx.fs.renameSync(dirB, old)
                }
                catch (err2) {
                    if (codeOf(err2) === 'ENOENT') {
                        continue //判定之後已被他方移走: 重試更名
                    }
                    if ((await check(dirB)) === 'hit') {
                        return 'exists'
                    }
                    if (!codesBusy.includes(codeOf(err2)) || i === 5) {
                        throw fail('the cached bundle does not match the manifest and can not be replaced (close the programs using it, or remove it by hand)', err2)
                    }
                    await sleep(200 * i)
                    continue
                }
                let first = aside === null
                if (first) {
                    aside = old //先登記, 其後之失敗皆可移回
                }
                //所移走者若已是整組可用之組(他方於本次判定之後才發布): 移回並採用, 不刪他方之組; 其校驗之讀取錯誤視為非好組(續以本次之組發布)
                let valid = false
                try {
                    valid = (await checkBundle(ctx, b, old)) === 'hit'
                }
                catch (err3) {}
                if (valid) {
                    try {
                        ctx.fs.renameSync(old, dirB)
                        if (first) {
                            aside = null
                        }
                        return 'exists'
                    }
                    catch (err4) {
                        if ((await check(dirB)) === 'hit') {
                            return 'exists'
                        }
                    }
                }
                continue
            }
            if (['EEXIST', 'ENOTEMPTY'].includes(codeOf(err))) {
                continue //更名衝突後目標已消失(他方已移走): 重試
            }
            if (!codesBusy.includes(codeOf(err)) || i === 5) {
                throw fail('can not move the bundle into the cache', err)
            }
            await sleep(200 * i)
        }
    }
    throw fail('can not move the bundle into the cache', new Error('retries exhausted'))
}


//runBundle, 取得一個檔案組(規格M6): ①快取(整組校驗) → ②鏡像之組資料夾<鏡像>/<套件>/<組識別>/<path>(逐檔) → ③其餘之直接來源檔(鏡像<sha256>/<檔名> → GitHub或廠商網址)
//與壓縮檔之成員(壓縮檔或各分割: 鏡像 → GitHub或廠商網址; 只解出尚缺之成員, 逐檔校驗); 皆於本次專用暫存夾內之組資料夾備妥且逐檔校驗後才整組原子發布(publishBundle)
//不符之舊組只在發布時被替換: 取得失敗時舊組原樣保留且不回傳; 離線而缺任何一檔時回報全組(missingBundleOf)
async function runBundle(ctx, b, dirB) {
    //組資料夾之識別(校驗前): 不符之組於取得鎖後若識別未變(未被他方重新發布)即不再重複雜湊
    let st0 = null
    try {
        st0 = lstatOrNull(ctx, dirB)
    }
    catch (err) {}
    let state = await checkBundle(ctx, b, dirB)
    if (ctx.trace) {
        ctx.trace('cache', { name: b.name, hit: state === 'hit' })
    }
    if (state === 'hit') {
        emit(ctx, { step: 'cache', name: b.name, fp: dirB, hit: true })
        if (ctx.trace) {
            ctx.trace('ready', { name: b.name })
        }
        return dirB
    }
    if (state === 'bad') {
        emit(ctx, { step: 'cache', name: b.name, fp: dirB, hit: false, reason: 'mismatch' })
    }
    //離線且有鏡像: 記下尚不存在之組資料夾與快取根, 缺檔時清掉仍為空者(組資料夾於持鎖時清, 上層於reject前清); 離線且無鏡像者不記不清(排程第639項)
    let unitFresh = mayTidy(ctx) ? noteFresh(ctx, dirB) : false
    let again = async () => {
        if (state === 'bad' && st0 !== null) {
            let st1 = null
            try {
                st1 = lstatOrNull(ctx, dirB)
            }
            catch (err) {}
            if (st1 !== null && idOf(st1) === idOf(st0)) {
                return false
            }
        }
        return (await checkBundle(ctx, b, dirB)) === 'hit'
    }
    let lk = await lockUnit(ctx, b, !(ctx.offline && ctx.mirrorKind === ''))
    try {
        if (lk.L !== null) {
            sweepOrphans(ctx, b, null, lk.gone) //持鎖: 清除確定無主之暫存夾(檔案組之暫存檔皆在暫存夾內; 排程第634項①)
        }
        if (await lockRecheck(ctx, b, lk, again)) {
            emit(ctx, { step: 'cache', name: b.name, fp: dirB, hit: true })
            if (ctx.trace) {
                ctx.trace('ready', { name: b.name })
            }
            return dirB
        }
        return await getBundle(ctx, b, dirB)
    }
    catch (err) {
        if (unitFresh && lk.L !== null && isOfflineMissing(err)) {
            tidyUnit(ctx, dirB) //持有本單位之鎖時清除空之組資料夾
        }
        throw err
    }
    finally {
        await unlockUnit(ctx, b, lk)
    }
}


//getBundle, 快取未命中或不符之檔案組之取得(持鎖期間): 鏡像之組資料夾→直接來源檔→壓縮檔之成員, 於暫存夾內備妥後整組原子發布
async function getBundle(ctx, b, dirB) {
    let reasons = []
    let have = new Set()

    //離線且無鏡像: 無來源可取, 先於建暫存夾即回報缺檔(不建立快取夾)
    if (ctx.offline && ctx.mirrorKind === '') {
        throw missingBundleOf(ctx, b, have, reasons)
    }

    let work = mkWork(ctx, b)
    if (ctx.trace) {
        ctx.trace('work', { name: b.name })
    }
    let keep = false
    try {
        let stage = ctx.path.join(work, 'b')
        ctx.fs.mkdirSync(stage)
        let segs = (f) => {
            return f.path.split('/')
        }
        let dest = (f) => {
            return ctx.path.join(stage, ...segs(f))
        }

        //②鏡像之組資料夾(由快取製成之鏡像即為此結構); 本地鏡像無組資料夾時不逐檔查找
        if (ctx.mirrorKind !== '') {
            let absent = false
            if (ctx.mirrorKind === 'dir') {
                let at = mirrorPathOf(ctx, { rel: [b.id] })
                try {
                    absent = lstatOrNull(ctx, at) === null
                }
                catch (err) {}
                if (absent) {
                    emit(ctx, { step: 'mirror', name: b.name, file: null, from: at, result: 'miss' })
                    if (ctx.trace) {
                        ctx.trace('mirror', { name: b.name, file: null, result: 'miss' })
                    }
                }
            }
            if (!absent) {
                for (let f of b.files) {
                    let r = await fromMirror(ctx, b, { name: segs(f).pop(), file: f.path, sha256: f.sha256, size: f.size, rel: [b.id, ...segs(f)] }, dest(f))
                    if (r === true) {
                        have.add(f.path)
                    }
                    else if (r !== null) {
                        reasons.push(r)
                    }
                }
            }
        }

        //③直接來源之檔(repo檔、廠商網址)
        for (let f of b.files) {
            if (f.src === null || have.has(f.path)) {
                continue
            }
            if (await obtain(ctx, b, { ...f.src, file: f.path }, dest(f), reasons)) {
                have.add(f.path)
            }
        }

        //③壓縮檔之成員: 只解出尚缺者
        for (let k = 0; k < b.archives.length; k++) {
            let a = b.archives[k]
            let rest = a.members.filter((f) => {
                return !have.has(f.path)
            })
            if (rest.length === 0) {
                continue
            }
            let cwd = ctx.path.join(work, `a${k}`)
            ctx.fs.mkdirSync(cwd)
            let arcRel = await getArchive(ctx, b, a, cwd, reasons, a.type)
            if (arcRel === '') {
                continue //離線取不到
            }
            let what = rest.length === 1 ? 'a member' : `${rest.length} members of the archive`
            await tarRun(ctx, b, cwd, arcRel, 'x', rest.map((f) => f.path), what, a.type)
            for (let f of rest) {
                let fpX = ctx.path.join(cwd, 'x', ...segs(f))
                await checkMember(ctx, b, fpX, f, f.path, f.path)
                let d = dest(f)
                ctx.fs.mkdirSync(ctx.path.join(d, '..'), { recursive: true })
                ctx.fs.renameSync(fpX, d)
                have.add(f.path)
            }
        }

        if (have.size < b.files.length) {
            throw missingBundleOf(ctx, b, have, reasons) //只有離線會缺(連網時之失敗皆已拋出)
        }
        let result = await publishBundle(ctx, b, stage, dirB, work)
        emit(ctx, { step: 'publish', name: b.name, fp: dirB, result })
        if (ctx.trace) {
            ctx.trace('publish', { name: b.name, result })
        }
    }
    catch (err) {
        keep = isOwnErr(err) && err.workBusy === true //解壓程式未確認結束: 不刪暫存夾
        throw err
    }
    finally {
        if (keep) {
            ctx.left.push({ name: b.name, fp: work, error: 'the extraction program did not exit, the work folder is kept' })
            if (ctx.trace) {
                ctx.trace('cleanup', { name: b.name, ok: false })
            }
        }
        else {
            rmWork(ctx, b, work)
        }
    }
    emit(ctx, { step: 'ready', name: b.name, fp: dirB })
    if (ctx.trace) {
        ctx.trace('ready', { name: b.name })
    }
    return dirB
}


//normErr, 取得一個檔之失敗一律為帶code、step、pkg、bin之錯誤: 非本函數與下載核心之錯誤(如傳入之fs所拋)轉為E_FS
function normErr(ctx, e, err) {
    //下載核心之錯誤已由tagErr標註(以身分判定, 不以可被傳入元件偽造之pkg或code判定), 原樣回傳
    if (_tagged.has(err)) {
        return err
    }
    if (!isOwnErr(err)) {
        let c = codeOf(err)
        err = mkErr('E_FS', maskUrl(`${labelOf(ctx, e)}: ${isStr(c) && fsErrCode(err) === null ? `${c} ` : ''}${errMsg(err)}`), { step: 'prepare', cause: fsErrCause(err) }) //Node原生錯誤之code已在errMsg內(固定詞彙加錯誤碼), 不重複
    }
    if (err.code === 'E_OFFLINE_MISSING') {
        return err //離線缺檔由主流程彙整
    }
    try {
        if (err.pkg === undefined) {
            err.pkg = ctx.pkg
        }
        if (err.bin === undefined) {
            err.bin = e.name
        }
    }
    catch (e2) {}
    return err
}


//normLeft, 刪不掉之暫存之清單正規化: { name(缺者為name0), fp, error(遮蔽帳密) }, 依fp去重(Windows不分大小寫), 已不存在者不列
function normLeft(ctx, items, name0) {
    let r = []
    for (let v of items) {
        let fp = get(v, 'fp')
        if (!isStr(fp) || r.some((w) => keyOf(ctx, w.fp) === keyOf(ctx, fp))) {
            continue
        }
        let gone = false
        try {
            gone = lstatOrNull(ctx, fp) === null
        }
        catch (err) {}
        if (gone) {
            continue
        }
        let n = get(v, 'name')
        r.push({ name: isStr(n) ? n : name0, fp, error: maskUrl(get(v, 'error')) })
    }
    return r
}


//withLeftovers, 本次呼叫之最終錯誤附上本次各項(含主幹清單副本、重取前之嘗試)刪不掉之暫存; 有新增者另建錯誤物件(共用同一次取得者之錯誤物件為同一物件, 不改寫之)
function withLeftovers(ctx, err) {
    try {
        if (err === null || typeof err !== 'object' || (ctx.leftovers.length === 0 && !Array.isArray(err.leftovers))) {
            return err
        }
        let cur = Array.isArray(err.leftovers) ? err.leftovers : []
        let all = normLeft(ctx, [...cur, ...ctx.leftovers], '')
        //與現有之清單相同(同順序之同路徑)者不另建; 有新增或濾除(已不存在者)即另建
        let same = all.length === cur.length && all.every((v, k) => isStr(get(cur[k], 'fp')) && keyOf(ctx, cur[k].fp) === keyOf(ctx, v.fp))
        if (same) {
            return err
        }
        let e2 = new Error(err.message)
        for (let k of Object.getOwnPropertyNames(err)) {
            if (k !== 'message' && k !== 'stack') {
                e2[k] = err[k]
            }
        }
        e2.stack = err.stack
        e2.leftovers = all
        if (_own.has(err)) {
            _own.add(e2)
        }
        if (_tagged.has(err)) {
            _tagged.add(e2)
        }
        return e2
    }
    catch (e) {
        return err
    }
}


//ensureEntry, 同程序內同一最終檔(檔案組為同一組資料夾)、同樣來源設定之併發呼叫共用同一次取得; 回傳{ pm, left }, left為該次取得刪不掉之暫存(共用者共享)
function ensureEntry(ctx, e) {
    let isB = e.kind === 'bundle'
    let fd = ctx.path.join(ctx.cacheRoot, isB ? e.id : e.final.sha256)
    let fpFinal = isB ? fd : ctx.path.join(fd, e.final.name)
    let key = keyOf(ctx, fpFinal)
    let left = []
    let run = () => {
        let jctx = Object.create(ctx) //本次取得之脈絡: left為本次取得之leftovers
        jctx.left = left
        return (isB ? runBundle(jctx, e, fd) : runEntry(jctx, e, fd, fpFinal))
            .catch((err) => {
                err = normErr(ctx, e, err)
                if (err.code !== 'E_OFFLINE_MISSING') {
                    //下載核心之leftovers({ fp, error })與本次取得之left合併為{ name, fp, error }, 依fp去重, 已不存在者(隨暫存夾刪除)不列
                    try {
                        let all = [...(Array.isArray(err.leftovers) ? err.leftovers : []), ...left]
                        if (all.length > 0) {
                            err.leftovers = normLeft(ctx, all, e.name)
                        }
                    }
                    catch (e2) {}
                }
                if (ctx.trace && err.code !== 'E_OFFLINE_MISSING') {
                    ctx.trace('fail', { name: e.name, code: codeStr(err) })
                }
                throw err
            })
    }

    //共用條件: 影響來源與結果之值皆相同(清單項、套件、快取與鏡像位置、離線、下載與時限選項、解壓程式), 且所傳入之模組、fetch與其方法為同一物件
    let sig = null
    try {
        //解壓程式之路徑於Windows不分大小寫比對(行程環境之SystemRoot與預設值'C:\\Windows'只差大小寫, 為同一支)
        let tarProgs = ctx.win32 ? ctx.tarProgs.map((p) => String(p).toLowerCase()) : ctx.tarProgs
        sig = JSON.stringify([e, ctx.pkg, ctx.cacheRoot, ctx.mirrorKind, ctx.mirrorBase, ctx.offline, ctx.dl, ctx.extractMs, tarProgs])
    }
    catch (err) {
        //下載選項含無法序列化之值(如BigInt): 不共用
        if (ctx.trace) {
            ctx.trace('job', { name: e.name, mode: 'solo' })
        }
        return { pm: run(), left }
    }
    let mods = [ctx.fsRaw, ctx.fetchRaw, ctx.spawn, ctx.cryptoRaw, ctx.ReadableRaw, ctx.pipeline, ...ctx.refs]
    let jobs = _jobs.get(key)
    if (jobs === undefined) {
        jobs = []
        _jobs.set(key, jobs)
    }
    let cur = jobs.find((job) => {
        return job.sig === sig && job.mods.length === mods.length && job.mods.every((m, i) => m === mods[i])
    })
    if (cur !== undefined) {
        if (ctx.trace) {
            ctx.trace('job', { name: e.name, mode: 'join' })
        }
        return { pm: cur.pm, left: cur.left }
    }
    if (ctx.trace) {
        ctx.trace('job', { name: e.name, mode: 'new' })
    }
    let job = { sig, mods, left, pm: null }
    job.pm = run()
        .finally(() => {
            let l = _jobs.get(key)
            if (l !== undefined) {
                let i = l.indexOf(job)
                if (i >= 0) {
                    l.splice(i, 1)
                }
                if (l.length === 0) {
                    _jobs.delete(key)
                }
            }
        })
    jobs.push(job)
    return { pm: job.pm, left }
}


//readCapped, 讀取回應本體為UTF-8文字(上限cap位元組)
async function readCapped(res, cap, hold) {
    let body = get(res, 'body')
    let chunks = []
    let n = 0
    let reader = body.getReader()
    hold.reader = reader //供逾時或失敗時取消(不依賴串流響應中止)
    for (;;) {
        let r = await reader.read()
        if (r.done) {
            break
        }
        n += r.value.length
        if (n > cap) {
            throw mkErr('E_MANIFEST', `the manifest is larger than ${cap} bytes`, { step: 'manifest' })
        }
        chunks.push(r.value)
    }
    let buf = new Uint8Array(n)
    let off = 0
    for (let c of chunks) {
        buf.set(c, off)
        off += c.length
    }
    hold.reader = null //已讀完, 不需取消
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
}


//cancelBody, 取消回應本體(或其reader)以釋放連線; 不等待其落定, 失敗不影響結果; why為通知觀察回調用之原因
function cancelBody(ctx, why, res, reader) {
    pm2resolve(async () => await (reader ? reader.cancel() : res.body.cancel()))()
    if (ctx.trace) {
        ctx.trace('cancel', { why })
    }
}


//fetchText, 取主幹清單(或鏡像之manifest-last.json、主幹之提交雜湊)之文字, 以manifestMs(同opt.stallMs)為整體上限, 本體上限cap位元組; init為另加之fetch選項(headers、redirect)
//逾時或失敗時取消未讀完之本體, 放棄等待後才落定之回應亦取消其本體
async function fetchText(ctx, url, init = {}, cap = MANIFEST_CAP) {
    let ac = new AbortController()
    let timer = null
    let done = false
    let hold = { reader: null }
    let pmTimeout = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
            let e = mkErr('E_TIMEOUT', 'getting the manifest did not finish within the stall time (opt.stallMs)', { step: 'manifest' })
            ac.abort(e)
            reject(e)
        }, ctx.manifestMs)
    })
    pmTimeout.catch(() => {})
    let gotRes = null //fetch落定之回應
    let taken = false //回應已交本函數處理(其本體之取消由下方負責)
    try {
        let fn = ctx.fetchFn
        let pmFetch = Promise.resolve().then(() => {
            return fn(url, { ...init, signal: ac.signal })
        })
        pmFetch.then((r) => {
            gotRes = r
            if (done && !taken) {
                cancelBody(ctx, 'late', r, null) //放棄等待後才落定之回應(與finally之先後不定, 兩處擇一取消)
            }
        }, () => {})
        let res = await Promise.race([pmFetch, pmTimeout])
        taken = true
        if (!get(res, 'ok')) {
            cancelBody(ctx, 'status', res, null)
            throw mkErr('E_HTTP', `HTTP ${get(res, 'status')}`, { step: 'manifest', status: get(res, 'status') })
        }
        return await Promise.race([readCapped(res, cap, hold), pmTimeout])
    }
    catch (err) {
        if (isOwnErr(err)) {
            throw err
        }
        throw mkErr('E_NETWORK', maskUrl(errMsg(err)), { step: 'manifest', cause: fsErrCause(err) })
    }
    finally {
        done = true
        clearTimeout(timer)
        if (hold.reader !== null) {
            cancelBody(ctx, 'unread', null, hold.reader) //逾時、超過上限或讀取失敗時未讀完之本體
        }
        else if (gotRes !== null && !taken) {
            cancelBody(ctx, 'settled', gotRes, null) //逾時勝出而回應已落定(未交出)
        }
        ac.abort()
    }
}


//normOpt, normManifest之選項: hash(組識別用之SHA-256)與ref(無commit時自有檔之ref, null為主幹分支)
function normOpt(ctx, ref = null) {
    return {
        hash: (t) => {
            return ctx.createHash('sha256').update(t, 'utf8').digest('hex')
        },
        ref,
    }
}


//parseManifest, 文字解析並檢核, 須與基準清單同一套件與repo; ref為無commit時自有檔之ref(重取主幹清單時為所解析之提交)
function parseManifest(ctx, base, text, ref = null) {
    let raw = null
    try {
        raw = JSON.parse(String(text).replace(/^\uFEFF/, ''))
    }
    catch (err) {
        throw mkErr('E_MANIFEST', 'fsEnsureBins: the manifest is not valid JSON', { step: 'manifest' }) //不附JSON.parse之訊息(帶出清單文字片段)、清單來源(路徑或網址)(V20)
    }
    let m = normManifest(raw, normOpt(ctx, ref))
    if (m.pkg !== base.pkg || m.repo !== base.repo) {
        throw mkErr('E_MANIFEST', 'fsEnsureBins: the manifest is for another package or repository than the base manifest', { step: 'manifest', field: 'pkg' })
    }
    return m
}


//writeLast, 主幹清單之「最近一次成功」副本(紀錄, 供除錯與鏡像製作時知道檔案取自哪一版清單; 不作為校驗依據): 暫存檔排他建立、寫入後原子更名
//失敗(含寫入中途)時刪除本次建立之暫存檔, 以進度通知, 不影響結果
function writeLast(ctx, text) {
    let fp = ctx.path.join(ctx.cacheRoot, NAME_LAST)
    let tmp = `${fp}.${ctx.pid}.${rnd()}.part`
    let created = false
    let renamed = false
    try {
        ctx.fs.mkdirSync(ctx.cacheRoot, { recursive: true })
        let fd = null
        try {
            fd = ctx.fs.openSync(tmp, 'wx')
        }
        catch (err) {
            if (codeOf(err) !== 'ENOENT') {
                throw err
            }
            //快取根於建立之後被他程序之離線清除(空夾)刪掉: 重建再試一次(排程第639項)
            ctx.fs.mkdirSync(ctx.cacheRoot, { recursive: true })
            fd = ctx.fs.openSync(tmp, 'wx')
        }
        created = true
        try {
            writeFull(ctx, fd, new TextEncoder().encode(text))
        }
        finally {
            ctx.fs.closeSync(fd)
        }
        ctx.fs.renameSync(tmp, fp)
        renamed = true
    }
    catch (err) {
        emit(ctx, { step: 'manifest', source: 'last', write: false, error: errMsg(err) })
    }
    finally {
        if (created && !renamed) {
            try {
                ctx.fs.unlinkSync(tmp)
            }
            catch (err) {
                ctx.leftovers.push({ name: NAME_LAST, fp: tmp, error: errMsg(err) }) //刪不掉者列入結果之leftovers, 不稱已清除
                emit(ctx, { step: 'cleanup', fp: tmp, error: errMsg(err) })
            }
        }
    }
    if (ctx.trace) {
        ctx.trace('last', { ok: renamed })
    }
}


//mirrorLast, 主幹模式之退路(規格M5、F5): 鏡像之<鏡像>/<套件>/manifest-last.json(由鏡像管理者寫入, 格式即主幹清單原文; 信任錨為鏡像管理者)
//同樣schema檢核且須同pkg與repo, 上限同主幹清單(1MB); 離線時http鏡像不追隨重導; 回傳採用之{ m, source: 'mirror-last', url }或null(無、拒用)
async function mirrorLast(ctx, base) {
    let at = mirrorPathOf(ctx, { rel: [NAME_LAST] })
    let note = (result, code, error) => {
        emit(ctx, { step: 'manifest', source: 'mirror-last', from: maskUrl(at), result, ...(error !== undefined ? { error } : {}) })
        if (ctx.trace) {
            ctx.trace('mirrorlast', { result, code })
        }
    }
    try {
        let text = ''
        if (ctx.mirrorKind === 'dir') {
            let st = lstatOrNull(ctx, at)
            if (st === null) {
                note('miss', null)
                return null
            }
            if (!st.isFile()) {
                throw mkErr('E_MANIFEST', 'the manifest copy in the mirror is not a file', { step: 'manifest' })
            }
            if (st.size > MANIFEST_CAP) {
                throw mkErr('E_MANIFEST', `the manifest is larger than ${MANIFEST_CAP} bytes`, { step: 'manifest' })
            }
            let buf = ctx.fs.readFileSync(at)
            if (buf.length > MANIFEST_CAP) {
                throw mkErr('E_MANIFEST', `the manifest is larger than ${MANIFEST_CAP} bytes`, { step: 'manifest' })
            }
            text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
        }
        else {
            text = await fetchText(ctx, at, ctx.offline ? { redirect: 'manual' } : {})
        }
        let m = parseManifest(ctx, base, text)
        note('ok', null)
        return { m, source: 'mirror-last', url: maskUrl(at) }
    }
    catch (err) {
        let status = get(err, 'status')
        if (codeOf(err) === 'E_HTTP' && (status === 404 || status === 410)) {
            note('miss', null)
            return null
        }
        note('rejected', codeStr(err), maskUrl(`${codeOf(err) || ''} ${errMsg(err)}`.trim()))
        return null
    }
}


//trunkUrl, 主幹清單之網址: opt.floatingManifestUrl, 否則<RAW>/<repo>/master/<manifestPath>
function trunkUrl(ctx, base) {
    return ctx.floatingManifestUrl !== null ? ctx.floatingManifestUrl : `${RAW}/${base.repo}/${BRANCH}/${encRel(base.manifestPath)}`
}


//resolveManifest, 取本次採用之清單, 回傳{ m, source, url }: 釘選模式為傳入之清單(source 'base'); 主幹模式(規格M5、T8)依序為
//①主幹清單('remote', 離線時不取) → ②取不到(離線、連不到、無效)且有鏡像時鏡像之manifest-last.json('mirror-last') → ③傳入之基準清單('baseline')
//快取夾之「最近一次成功」副本存於快取夾, 其可信度同快取夾(能寫入者可同改副本與執行檔), 只作紀錄, 不作為退路, 以免使快取之校驗(D4)失效
async function resolveManifest(ctx, base) {
    if (base.mode !== 'floating') {
        return { m: base, source: 'base', url: null }
    }
    //信任錨為GitHub主幹(規格M5): opt.floatingManifestUrl只能是同一repo之GitHub原始檔網址(可改分支或路徑, 測試以opt.fetch改指本機)
    if (ctx.floatingManifestUrl !== null && !ctx.floatingManifestUrl.startsWith(`${RAW}/${base.repo}/`)) {
        throw mkErr('E_ARG', `fsEnsureBins[${base.pkg}]: invalid opt.floatingManifestUrl: must be under the raw.githubusercontent.com folder of the repository of the manifest (the trust anchor of the trunk manifest is GitHub)`, { step: 'argument' })
    }
    //空選取(opt.names為[], 合法之空資料, 回傳空結果): 無任何檔需取, 不取主幹清單(不連網)、不寫manifest-last.json, 採傳入之基準清單; 上列之網址檢核(安全相關opt)仍先執行
    if (ctx.names !== null && ctx.names.length === 0) {
        return { m: base, source: 'baseline', url: null }
    }
    if (!ctx.offline) {
        let url = trunkUrl(ctx, base)
        try {
            if (ctx.trace) {
                ctx.trace('trunk', { phase: 'fetch', code: null })
            }
            let text = await fetchText(ctx, url)
            let m = parseManifest(ctx, base, text)
            writeLast(ctx, text)
            emit(ctx, { step: 'manifest', source: 'remote', url })
            if (ctx.trace) {
                ctx.trace('trunk', { phase: 'ok', code: null })
            }
            return { m, source: 'remote', url }
        }
        catch (err) {
            emit(ctx, { step: 'manifest', source: 'remote', url, error: maskUrl(`${codeOf(err) || ''} ${errMsg(err)}`.trim()) })
            if (ctx.trace) {
                ctx.trace('trunk', { phase: 'fail', code: codeStr(err) })
            }
        }
    }
    if (ctx.mirrorKind !== '') {
        let r = await mirrorLast(ctx, base)
        if (r !== null) {
            return r
        }
    }
    emit(ctx, { step: 'manifest', source: 'baseline' })
    return { m: base, source: 'baseline', url: null }
}


//refetchTrunk, 主幹模式下取得之檔與清單不符時重取一次主幹清單(規格M5, CDN約5分鐘不同步): raw.githubusercontent.com之快取鍵不含查詢字串且不理會no-cache(2026-10-29實測),
//故以GitHub API解析主幹之提交(<API>/repos/<repo>/commits/master, Accept: application/vnd.github.sha), 改取該提交之清單, 其無commit之自有檔亦取自該提交(同一版本之清單與檔);
//opt.floatingManifestUrl在<RAW>/<repo>/master/之下者同樣改取該提交之同一路徑, 其他分支或路徑者重取同一網址(不繞開CDN); 回傳{ m, source: 'remote', url }或null(失敗)
async function refetchTrunk(ctx, base) {
    let url = ''
    try {
        let ref = null
        //主幹分支之網址(預設, 或opt.floatingManifestUrl為<RAW>/<repo>/master/之下者; 分支段解碼後判定, 含%6Daster等編碼形式)改取所解析之提交; 其他分支或路徑重取同一網址
        let cur = trunkUrl(ctx, base)
        let segs = new URL(cur).pathname.split('/') //['', owner, repo, ref, ...path]
        let refSeg = ''
        try {
            refSeg = decodeURIComponent(segs[3] || '')
        }
        catch (err) {}
        if (refSeg !== BRANCH || segs.length < 5) {
            url = cur
        }
        else {
            let api = `${API}/repos/${base.repo}/commits/${BRANCH}`
            let sha = (await fetchText(ctx, api, { headers: { accept: 'application/vnd.github.sha' } }, COMMIT_CAP)).trim()
            if (!reCommit.test(sha)) {
                throw mkErr('E_MANIFEST', 'the GitHub API did not return a commit', { step: 'manifest' })
            }
            ref = sha
            url = `${RAW}/${base.repo}/${sha}/${segs.slice(4).join('/')}${new URL(cur).search}` //保留所給網址之查詢字串
        }
        let text = await fetchText(ctx, url)
        let m = parseManifest(ctx, base, text, ref)
        writeLast(ctx, text)
        emit(ctx, { step: 'manifest', source: 'remote', url, refetch: true })
        if (ctx.trace) {
            ctx.trace('refetch', { phase: 'ok', code: null })
        }
        return { m, source: 'remote', url }
    }
    catch (err) {
        emit(ctx, { step: 'manifest', source: 'remote', url, refetch: true, error: maskUrl(`${codeOf(err) || ''} ${errMsg(err)}`.trim()) })
        if (ctx.trace) {
            ctx.trace('refetch', { phase: 'fail', code: codeStr(err) })
        }
        return null
    }
}


//offlineErr, 離線缺檔之固定格式錯誤: 缺哪個檔(名稱、sha256、大小)、應放到哪(快取與鏡像之完整路徑)、怎麼準備
function offlineErr(ctx, missing) {
    //訊息不帶路徑、網址與雜湊值(V20): 缺哪個檔(名稱)與準備方法(固定詞彙)寫於訊息, 應放之快取與鏡像位置、來源網址、sha256與大小等細節見錯誤物件之missing欄位
    let ls = [`fsEnsureBins[${ctx.pkg}]: offline (W_BIN_OFFLINE or opt.offline), ${missing.length} external executable file(s) or bundle(s) are not in the cache or the mirror:`]
    for (let m of missing) {
        if (m.bundle !== null) {
            //檔案組: 須整組備妥, 缺者標missing
            let b = m.bundle
            let nMiss = b.files.filter((f) => f.missing).length
            ls.push(`- ${m.name}: a bundle of ${b.files.length} files, ${nMiss} of them missing; the whole bundle is needed`)
            ls.push('  put the whole bundle in the cache or in the mirror (see cachePath, mirrorPath and bundle.files of the missing field of this error)')
            for (let a of b.archives) {
                if (a.archive !== null) {
                    ls.push(`  ${a.members} of them are extracted from an archive, which may instead be put in the mirror (see bundle.archives of the missing field)`)
                }
                else {
                    ls.push(`  ${a.members} of them are extracted from an archive split into ${a.parts.length} parts, which may instead be put in the mirror (see bundle.archives of the missing field)`)
                }
            }
            for (let r of m.reasons) {
                ls.push(`  note: ${r}`)
            }
            continue
        }
        ls.push(`- ${m.name}: missing from the cache and the mirror (the sha256, size, cache path, mirror path and source url are in the missing field of this error)`)
        if (m.archive !== null) {
            ls.push('  it is extracted from a member of an archive, which may instead be put in the mirror (see archive of the missing field)')
        }
        if (m.parts !== null) {
            ls.push(`  it is extracted from a member of an archive split into ${m.parts.length} parts, which may instead be put in the mirror (see parts of the missing field)`)
        }
        for (let r of m.reasons) {
            ls.push(`  note: ${r}`)
        }
    }
    ls.push('how to prepare: on a computer with internet access, set W_BIN_CACHE to an empty folder and call ensureBins() of this package (or use its functions that need these files), then bring that folder here and set W_BIN_MIRROR to it (the folder holds <package>/<sha256>/<name> and <package>/<bundle id>/<path>); or put each file at the cachePath or mirrorPath of the missing field of this error')
    return mkErr('E_OFFLINE_MISSING', maskUrl(ls.join('\n')), { step: 'offline', pkg: ctx.pkg, missing })
}


//MSG_OFFLINE_HINT, rejectText之離線缺檔固定說明(不帶路徑、網址、sha256; 應放之位置見錯誤物件之missing)
let MSG_OFFLINE_HINT = 'missing from the cache and the mirror while offline; for offline preparation call ensureBins() and read err.missing[] (cachePath, mirrorPath) to get where to put it'


//rejectTextOf, 錯誤物件之rejectText(排程第917項C-a, 使用端收斂: 各套件原各自將錯誤轉成reject字串): 「[錯誤碼] 訊息」, 不含路徑、網址與sha256(V20)
//  E_OFFLINE_MISSING(本函數所建): 只列缺檔之名稱(missing各項之name, 檔案組為組名; 名稱經清單白名單)與固定說明MSG_OFFLINE_HINT, 不用其多行之message
//  其他本函數所建或下載核心標註之錯誤: 其message(已不帶路徑、網址、sha256與輸入值, V20), 多行者換行(連同其前後之空白)換成一個空白而成一行
//  其餘(非本函數所建, 預期不會到達): 固定詞彙'operation failed'; 無字串code者以'E_UNKNOWN'
function rejectTextOf(e) {
    let code = codeStr(e)
    let head = `[${code !== null ? code : 'E_UNKNOWN'}] `
    let own = isOwnErr(e) || _tagged.has(e)
    if (own && code === 'E_OFFLINE_MISSING') {
        let names = []
        let ms = get(e, 'missing')
        if (Array.isArray(ms)) {
            for (let m of ms) {
                let n = get(m, 'name')
                if (isStr(n) && n !== '') {
                    names.push(n)
                }
            }
        }
        return `${head}${names.join(', ')}: ${MSG_OFFLINE_HINT}`
    }
    let msg = own ? get(e, 'message') : null
    return head + (isStr(msg) && msg !== '' ? msg.replace(/\s*[\r\n]+\s*/g, ' ') : 'operation failed')
}


//setRejectText, 於最終拒絕之錯誤物件附rejectText(可列舉之自有屬性, 同其他欄位); 非物件或無法寫入(凍結等)者略過, 不影響拒絕
function setRejectText(e) {
    try {
        if (e !== null && typeof e === 'object') {
            e.rejectText = rejectTextOf(e)
        }
    }
    catch (err) {}
}


/**
 * 後端nodejs依清單取得外部執行檔(快取、鏡像、GitHub)並以清單之SHA-256與大小校驗, 回傳各檔之絕對路徑, 可傳入fs、fetch、spawn與環境變數
 *
 * 規格: 外部執行檔之存放下載校驗與離線(制式規格, opensrcOper之dspec), 本函數為其§6之共用實作; 規則帳本R-BIN-ENSURE-01。各套件只提供清單、呼叫本函數取得路徑、匯出ensureBins(), 不得自寫下載、快取、鏡像、校驗。
 *
 * 清單manifest(schema 1)為物件或JSON檔路徑(相對路徑以opt.pkgRoot為基準): { schema: 1, pkg, mode: 'pinned'|'floating', repo: '<owner>/<repo>', commit(40碼小寫十六進位, 釘選模式有path之檔時必填), manifestPath(主幹模式之清單於repo內之路徑, 預設'bin/manifest.json'), files: [...], note, version }。files之每項: name(檔名, 英數與._+-, 不分大小寫不得重複), 來源為path(repo內之相對路徑, 自有檔, 網址為https://raw.githubusercontent.com/<repo>/<commit或master>/<path>)、url(廠商檔: 須為GitHub版本標籤之資產網址https://github.com/<owner>/<repo>/releases/download/<tag>/<檔>, 或GitHub原始檔網址且ref為40碼小寫提交[https://raw.githubusercontent.com/<owner>/<repo>/<commit>/<path>或https://github.com/<owner>/<repo>/raw/<commit>/<path>]; 須https, 不得帶帳密、查詢字串、片段、埠號, releases/latest、分支、標籤之原始檔網址與其他主機皆拒收, 規格M2、F15; parts、檔案組之url同)或parts(分割壓縮檔, 每項{ path或url, sha256, size, name(選填, 預設為path或url之最後一段) }, 須另給assembled: { type: 'zip'或'tgz', sha256, size }為組合後之校驗值, type須同extract.type), sha256(64碼十六進位)與size(位元組數)為該來源檔之校驗值(parts者不給), extract: { type: 'zip'或'tgz'(壓縮檔之類型: zip, 或tgz即tar加gzip如官方預建檔之*.tar.gz), member(壓縮檔內之相對路徑, 可含資料夾如build/Release/canvas.node), sha256, size }為解出之檔之校驗值, note(選填)。不認得之欄位、型別不符、名稱或路徑不合白名單皆為E_MANIFEST。檔案組(規格M6; 頂層bundles, 有bundles時files可省略): [{ name(組名), dir(選填, 組內repo檔所在之repo資料夾), files: [{ path(組內相對路徑), url(選填, 廠商網址; 未給者為repo檔<dir>/<path>), sha256, size }], archives: [{ path、url或parts＋assembled(壓縮檔之來源, 同files之壓縮檔), sha256, size, extract: { type: 'zip'或'tgz', files: [{ path(壓縮檔內之路徑, 即組內路徑, 可含資料夾; 同一壓縮檔可列多個成員, 一次取自同一壓縮檔), sha256, size }] }, note }], note }], files與archives至少一個非空; 組內路徑不分大小寫不得重複, 一檔之路徑不得為另一檔之上層資料夾。files之name與檔案組之name共用結果物件之鍵, 不分大小寫不得重複, 且不得為leftovers、manifest、entries、bundles(不分大小寫, 結果物件之不可列舉屬性名)。
 *
 * 取得順序: ①快取: 位置為<快取>/<sha256>/<name>(內容定址, sha256為最終檔之值, 壓縮檔者為extract之值), 快取資料夾為opt.cacheDir, 否則環境變數W_BIN_CACHE時為<W_BIN_CACHE>/<pkg>, 否則<opt.pkgRoot>/bin-cache; 命中亦校驗大小與SHA-256, 本行程內已校驗且檔案識別(裝置、inode、大小、修改與變更時間)未變者不重複雜湊, 不符者刪除(識別未變才刪)後重新取得。②鏡像: opt.mirror, 否則環境變數W_BIN_MIRROR, 為本地資料夾或http(s)基底網址, 結構為<鏡像>/<pkg>/<sha256>/<name>; 壓縮檔者先找解出之最終檔, 再找壓縮檔(<name>為其path或url之最後一段)或各分割檔; 鏡像之檔不符清單即拒用(不留檔)並續找下一來源。③GitHub或廠商網址(離線時不連)。任何來源皆經fsDownloadFileVerify之暫存檔、校驗、原子更名寫入, 不讀到半檔。檔案組: 位置為<快取>/<組識別>/<path>, 組識別為組內各檔依path排序(字串之碼位順序)後逐行'<sha256>  <path>\n'(同sha256sum之輸出)串接之SHA-256(64碼小寫); 快取命中須組資料夾(非連結)內清單所列之每檔皆為一般檔案且大小與SHA-256符合(只校驗清單所列之檔), 任一檔不符(竄改、缺、非一般檔案)即整組重取: 依序為鏡像之組資料夾<鏡像>/<pkg>/<組識別>/<path>(逐檔; 本地鏡像無組資料夾時略過)、各直接來源檔(鏡像<sha256>/<path之最後一段> → GitHub或廠商網址)、壓縮檔之成員(壓縮檔或各分割: 鏡像 → GitHub或廠商網址, 只解出尚缺之成員, 成員多時分批執行tar, 逐檔校驗), 全部於本次暫存夾內備妥並逐檔校驗後才以一次更名整組原子發布; 不符之舊組於發布時才被替換(移入暫存夾後隨之刪除, 使用中而移不走為E_RENAME), 取得失敗時舊組原樣保留且不回傳; 他方已先發布且整組校驗通過者採用之。
 *
 * 離線: opt.offline, 否則環境變數W_BIN_OFFLINE為1或true時, 只用快取與鏡像, 缺檔時reject E_OFFLINE_MISSING, 訊息列出每個缺檔之名稱與準備方法, 不帶路徑、網址與雜湊值(V20), 各缺檔之sha256、大小、應放之快取與鏡像完整路徑、來源網址見錯誤物件之missing, 其為[{ name, sha256, size, cachePath, mirrorPath, url, member, archive, parts, reasons, bundle }](bundle於單一檔為null)。檔案組缺任何一檔時列出全組(須整組備妥): 其項之sha256為null、size為全組總大小、cachePath與mirrorPath為組資料夾, bundle為{ id, files: [{ path, sha256, size, missing(本次未取得), cachePath, mirrorPath, url, archive(壓縮檔之索引或-1) }], archives: [{ archive, parts, assembled, members }] }。
 *
 * 主幹模式(mode為floating): 先取主幹清單(opt.floatingManifestUrl, 否則https://raw.githubusercontent.com/<repo>/master/<manifestPath>, 上限1MB, 時限同opt.stallMs), 同樣檢核schema且須為同一pkg與repo; 成功時其副本存於<快取>/manifest-last.json(紀錄, 不作為校驗依據); 失敗(含離線、無效)時, 有鏡像者先用鏡像之<鏡像>/<pkg>/manifest-last.json(鏡像管理者寫入之主幹清單原文, 信任錨為鏡像管理者; 同樣檢核, 上限1MB, 離線時http鏡像不追隨重導; 規格M5、F5), 無或拒用時用傳入之基準清單; 快取夾之副本只作紀錄, 不作退路(F6)。取得之檔(含解出、組合之檔)與清單不符(E_HASH_MISMATCH、E_SIZE_MISMATCH)、非離線且本次採用之清單亦為主幹模式時重取一次主幹清單再試(規格M5、F7, CDN約5分鐘不同步): raw.githubusercontent.com之CDN快取鍵不含查詢字串且不理會no-cache(2026-10-29實測), 故以https://api.github.com/repos/<repo>/commits/master(Accept: application/vnd.github.sha)解析主幹之提交, 改取該提交之清單, 其無commit之自有檔亦取自該提交; opt.floatingManifestUrl在https://raw.githubusercontent.com/<repo>/master/之下者同樣改取該提交之同一路徑, 其他分支或路徑者重取同一網址(不繞開CDN); 重取失敗時以原錯誤失敗, 重取後仍不符則以其錯誤失敗。主幹清單之信任錨為GitHub主幹(規格M5), 故opt.floatingManifestUrl只能是https://raw.githubusercontent.com/<repo>/之下(同一repo, 可改分支或路徑, 否則E_ARG), 套件之ensureBins不應轉傳使用者之值。
 *
 * 壓縮檔: 於快取夾內本次專用之暫存夾(.work-<pid>-<亂數>)取得壓縮檔(或各分割檔各自校驗後依序組合並校驗assembled), 以tar解出成員(Windows為<SystemRoot>\System32\tar.exe即bsdtar, 其他系統為bsdtar或tar, zip須bsdtar[GNU tar不能解zip], tgz則bsdtar或GNU tar皆可, 格式由tar依內容辨識, 清單之type為宣告壓縮檔之類型[分割檔組合後之暫存檔名依之為assembled.zip或assembled.tgz], 參數皆為暫存夾內之相對路徑, 成員前加--, 只解出清單所列之成員[壓縮檔內其餘項目不解出; 成員路徑如build/Release/canvas.node, 不得含./段, 壓縮檔之項目若帶./前綴, bsdtar仍可比對, GNU tar比對不到而為E_EXTRACT, 故該類壓縮檔須有bsdtar], tgz因無法跳讀, 成員多而分批時每批各自自頭解壓縮), 解出之檔須為一般檔案[符號連結、資料夾、不在壓縮檔內者為E_EXTRACT]且符合extract之大小與SHA-256, 才原子移入快取; 暫存夾於結束時刪除, 刪不掉者(含下載核心刪不掉之暫存檔、主幹清單副本之暫存檔)列於結果之leftovers(不可列舉之屬性; 失敗時為錯誤物件之leftovers; 共用同一次取得者皆得到)。解壓時限同opt.totalMs, 逾時終止後等其結束至多5秒, 仍未結束則保留暫存夾並列入leftovers。解壓失敗為E_EXTRACT。
 *
 * 清單與選項之字串一律須為原始字串(包裝物件new String與new Boolean不接受), 檢查之值即使用之值。離線時http(s)鏡像之重導不追隨(視為拒用)。
 *
 * 併發: 同程序內同一最終檔且來源設定相同之併發呼叫共用同一次取得(其onProgress只通知最先呼叫者)。跨程序(及同程序內來源設定不同而不共用者)以快取資料夾內之鎖只取得一次(規則帳本R-BIN-ENSURE-01規則19; 位置、格式、等候、接手、上限與事件見fsEnsureBins): 鎖為<快取>/.lock-<鍵>資料夾(內含owner.json), 快取未命中時才取, 持鎖期間取得、校驗、發布, 成功、失敗、例外皆釋放; 他程序等候, 鎖釋放後重新檢查快取, 命中即用; 持有者已不在、逾其上限、紀錄無法解析者可接手(同一個鎖只有一個程序接手); 等候逾上限reject E_LOCK_TIMEOUT; 離線且無鏡像者只等候不建立; 無法建立鎖時不加鎖照舊取得; 持鎖時清除確定無主之暫存(.work-<pid>-*與<sha256>內之*.<pid>.*.part); 離線缺檔之清除只在離線且有鏡像時, 該單位之夾於持鎖時清、快取資料夾於reject前只刪空夾(規則20; 見fsEnsureBins)。取得預算見fsEnsureBinsBudget(同一算式)。跨程序仍以暫存檔與原子更名保證不讀到半檔, 更名失敗而最終檔已是期望內容視為成功。各檔依清單順序逐一取得。
 *
 * 錯誤: reject帶code之Error: 'E_ARG'(參數)、'E_MANIFEST'(清單, 帶field; 主幹清單與此版套件不符亦屬之: opt.names有名稱不在本次採用之清單, 本次採用者為主幹清單或其鏡像副本[非基準清單], 且該些名稱皆在基準清單內者, 為step 'manifest'、field 'names', 訊息'fsEnsureBins[<pkg>]: the trunk manifest does not match this version of the package: update the package or try again later', 不帶名稱、網址與路徑; 有名稱連基準清單亦無者仍為E_ARG, 兩類並存者取E_ARG, opt.names未給者不受影響)、'E_OFFLINE_MISSING'(離線缺檔, 帶missing)、'E_EXTRACT'(解壓; 於Windows因工作資料夾之路徑過長[逾258字元]而解壓程式無法啟動或進不去解壓夾者, 訊息指出路徑過長並請改用較短之快取資料夾, 該路徑在錯誤之cwd欄位、不進訊息)、'E_RENAME'(移入快取)、'E_LOCK_TIMEOUT'(等候他程序之取得逾上限, step為'lock', 另帶holderPid為持有者之PID或null; 訊息為固定詞彙, 不帶路徑與值), 以及fsDownloadFileVerify之code('E_HTTP'、'E_NETWORK'、'E_TIMEOUT'、'E_TIMEOUT_TOTAL'、'E_SIZE_MISMATCH'、'E_HASH_MISMATCH'、'E_FS'等, 訊息前綴fsEnsureBins[<pkg>] file[<name>] from <github|url>); 皆帶step, 屬某檔者另帶pkg與bin(檔名; 檔案組為組名, 另帶file[組內直接來源檔之錯誤與解出成員之不符為組內路徑; 組之壓縮檔與分割檔之取得錯誤為該壓縮檔或分割檔之檔名; 解壓失敗只在該批只有一個成員時帶其組內路徑], 訊息前綴fsEnsureBins[<pkg>] bundle[<組名>] file[<同file之值>])。訊息與欄位內之網址帳密一律遮蔽(鏡像網址帶帳密者須傳入opt.fetch處理認證, 否則E_ARG)。訊息一律不帶路徑、網址與輸入值(V20): 清單之來源、欄位之值、鏡像與清單網址之值、快取與暫存之路徑、sha256與大小皆不在訊息內(清單欄位以位置如files[0].sha256標示, 實際值與期望值見錯誤物件之expected、actual欄位); Node原生錯誤(如ENOENT、EPERM)與網路錯誤之訊息帶出路徑、網址或主機, 改為固定詞彙加錯誤碼(如'operation failed (code ENOENT)'), cause亦為只含固定詞彙與錯誤碼之Error。安全相關之選項(opt.mirror、opt.offline、opt.fetch、opt.names、opt.floatingManifestUrl與注入之fs、crypto、Readable、pipeline、spawn、path)給了而無效即E_ARG拒絕(fail-closed), 不改用預設(包裝布林new Boolean亦無效); 非安全選項opt.onProgress非預期時視為未給而改用預設；決定寫入目標之opt.cacheDir給了(非undefined與null)而無效(非原始字串、空字串、含NUL字元)即E_ARG(不改走W_BIN_CACHE或預設位置)。錯誤物件另有rejectText(字串, 排程第917項): 格式'[錯誤碼] 訊息', 不含路徑、網址與sha256, 供使用端直接以字串reject; E_OFFLINE_MISSING者只列缺檔之名稱(檔案組為組名)與固定說明('[E_OFFLINE_MISSING] <名稱, …>: missing from the cache and the mirror while offline; for offline preparation call ensureBins() and read err.missing[] (cachePath, mirrorPath) to get where to put it'), 其餘為'[錯誤碼] '加message(多行者換行連同其前後空白換成一個空白而成一行); 既有欄位與message不變。
 *
 * 破壞性變更(wsemi-run10, 規則帳本sgud/rule/rulebook_breaking_39to44.md第42項): 網址之釘選判定收緊(只收版本標籤之資產網址與40碼提交之原始檔網址); 名稱leftovers、manifest、entries、bundles拒收; 主幹模式於主幹清單取不到時先用鏡像之manifest-last.json, 取得之檔不符時另連api.github.com重取; E_OFFLINE_MISSING之missing各項另有bundle; 結果另有不可列舉之manifest、entries、bundles。
 *
 * Windows上，opt.cacheDir之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面reject帶code為'E_ARG'之Error，訊息為'invalid opt.cacheDir: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid opt.cacheDir: must not contain a parent folder name with control characters or <>:"|?*'。未給opt.cacheDir而快取資料夾取自環境變數W_BIN_CACHE或opt.pkgRoot者同一判定，訊息指出來源：'invalid W_BIN_CACHE: must not contain …'或'invalid opt.pkgRoot: must not contain …'(不帶其值)；只判定實際採用之來源。其他平台不受此限，平台語意依opt.path之sep(反斜線者為Windows)，未給或不提供sep者依執行平台。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid opt.cacheDir: must not contain a lone surrogate'
 *
 * 非Windows之系統上，opt.pkgRoot、opt.cacheDir、W_BIN_CACHE、鏡像資料夾(opt.mirror、W_BIN_MIRROR)與清單檔之路徑，於連結之後接'..'者(如'link/../a')以作業系統實際到達之位置為準，回傳之路徑亦在其下
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsEnsureBins.test.mjs Github}(檔案組: test/fsEnsureBinsBundle.test.mjs; 主幹模式、網址規則與採用之清單: test/fsEnsureBinsTrunk.test.mjs)
 * @memberOf wsemi
 * @param {Object|String} manifest 輸入清單物件(schema 1), 或其JSON檔路徑(相對路徑以opt.pkgRoot為基準)
 * @param {Object} opt 輸入設定物件；opt非一般物件(陣列、函數、類別實例等)者視為未給任何鍵(同{}，R-FS-DEPS-01規則7)，不可讀(已撤銷之Proxy、鍵之存取器拋錯)者維持以固定訊息回報opt須可讀；opt.callerOpt由對外函數fsEnsureBins與fsEnsureBinsBudget於傳入本函數前合併進opt(src/_ensureBinsOpt.mjs, 規則帳本R-BIN-ENSURE-01規則24)，本函數不讀取；其不可讀者由對外函數以帶標記之錯誤經opt.fs之存取器交來，本函數於讀取opt.fs時回報E_ARG(訊息恰為'invalid opt: must be a readable object'，無前綴與cause)
 * @param {String} opt.pkgRoot 輸入套件根目錄, 必填
 * @param {String|Array} [opt.names=null] 輸入只取部分檔之名稱或其陣列, 預設null為全部; 安全相關opt(決定取哪些檔), 給了(非undefined與null)須為非空字串或由非空字串組成之陣列(逐一檢查元素, 稀疏陣列之洞無效), 否則E_ARG(不改用預設); 空陣列為合法之空資料(不取任何檔, 回傳空結果; 主幹模式亦不取主幹清單、不連網、不寫manifest-last.json)
 * @param {String} [opt.cacheDir] 輸入快取資料夾(其下為<sha256>/<name>), 優先於W_BIN_CACHE, 須為非空字串且不含NUL字元; 未給(undefined、null)時為W_BIN_CACHE之<W_BIN_CACHE>/<pkg>, 否則<opt.pkgRoot>/bin-cache; 決定寫入目標(下載快取之寫入與解壓位置)之鍵, 給了而無效即E_ARG, 不改用預設: 非原始字串(含包裝String)、空字串或只有空白者為'fsEnsureBins: invalid opt.cacheDir: must be a non-empty string', 含NUL字元為'fsEnsureBins: invalid opt.cacheDir: must not contain a NUL character'(不帶輸入值, 先於讀取清單、連網與建立資料夾)
 * @param {String} [opt.mirror=undefined] 輸入鏡像(本地資料夾或http(s)基底網址), 給了即優先於W_BIN_MIRROR(空字串或只有空白者為不使用鏡像); 本地資料夾採原值, 不去除首尾空白, 網址前帶空白者為E_ARG; 安全相關opt(決定下載來源), 給了而非字串、或本地資料夾路徑含NUL字元即E_ARG(不改用預設)
 * @param {Boolean} [opt.offline=undefined] 輸入是否離線, 給了即優先於W_BIN_OFFLINE; 安全相關opt(決定是否連網), 給了而非原始布林(含字串'yes'、new Boolean)即E_ARG(不改用預設, 否則離線之意圖會靜默變成連網)
 * @param {Function} [opt.fetch=null] 輸入fetch函數(測試注入或處理認證), 未給時用全域fetch; 安全相關opt(決定如何連網), 給了而非函數即E_ARG(不改用全域fetch)
 * @param {Function} [opt.onProgress=null] 輸入進度通知函數, 非函數視為未給(不通知), 收到{ pkg, step('manifest'、'cache'、'mirror'、'download'、'extract'、'publish'[檔案組整組發布]、'ready'、'cleanup'、'wait'[開始等候他程序持有之鎖, 含pid為持有者之PID或null]), name, ... }, 其拋錯皆忽略
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數, 於內部事件發生當下同步呼叫, 傳入一個凍結之事件物件{ type, ... }, 供測試以事件(而非等待時間)同步與診斷; 與onProgress(給使用者之進度)分開, 不轉傳給內部之下載核心。type與其欄位為: 'manifest'(本次採用之清單已確定, 含source為'base'[釘選模式之傳入清單]、'remote'[取得主幹清單]、'mirror-last'[主幹模式改用鏡像之manifest-last.json]、'baseline'[主幹模式退回傳入之基準清單], 與files為該清單之項數[單一檔與檔案組]; 重取主幹清單後再通知一次), 'mirrorlast'(鏡像之manifest-last.json, 含result為'ok'、'miss'、'rejected'與code), 'refetch'(取得之檔不符而重取主幹清單, 含phase為'start'[code為不符之錯誤碼]、'ok'、'fail'[code為重取失敗之錯誤碼或null]), 'publish'(檔案組整組發布, 含name與result為'placed'、'replaced'[替換不符之舊組]、'exists'[他方已發布且整組校驗通過]), 檔案組之直接來源檔之'mirror'、'download'、'downloaded'之file為組內路徑, 其壓縮檔與分割檔者為該壓縮檔或分割檔之檔名(本地鏡像無組資料夾時'mirror'之file為null), 其'extract'、'extracted'為每批tar各一次, 'trunk'(主幹清單, 含phase為'fetch'[開始取, 時限計時器已建立]、'ok'[取得且檢核通過]、'fail'[失敗, 逾opt.stallMs而放棄者code為'E_TIMEOUT'], 與code為失敗之錯誤碼或null), 'cancel'(已取消主幹清單回應之本體, 含why為'unread'[讀取中途被中止]、'late'[放棄等待後才落定之回應]、'settled'[逾時勝出時已落定而未交出之回應]、'status'[非2xx之回應]), 'last'(主幹清單副本寫入manifest-last.json, 含ok), 'job'(各檔取得之登記, 含name與mode為'new'[新開一次取得]、'join'[共用同程序已在進行之同一次取得, 該次取得之其餘事件只通知最先呼叫者]、'solo'[選項無法序列化而不共用]), 'cache'(快取校驗結果, 含name與hit), 'mirror'(鏡像嘗試, 含name、file與result為'ok'、'miss'、'rejected'), 'offline'(離線缺檔之判定, 含name), 'work'(已建本次專用暫存夾, 含name), 'download'(開始自GitHub或廠商網址下載, 含name與file), 'downloaded'(下載結束, 含name、file、ok與code), 'extract'(開始解壓, 含name), 'kill'(解壓逾opt.totalMs而即將終止解壓程式, 含name), 'extracted'(解壓程式已結束或放棄等待, 含name、result為'exit'、'timeout'、'error', code為離開碼或null, exited為是否確認已結束或null), 'place'(解出檔已移入快取, 含name), 'cleanup'(暫存夾刪除結果, 含name與ok; 刪不掉或因解壓程式未結束而保留者ok為false), 'ready'(該檔已就緒, 含name), 'fail'(該檔失敗[離線缺檔除外], 含name與code), 'tidy'(離線缺檔reject前清除本次新建之空資料夾, 含n為清除個數[含持鎖時已清除之該檔之夾]; 離線且無鏡像者n恆為0), 'settle'(整體結果, 含ok與code; ok為false時code為錯誤碼或null), 'lock-wait'(等候他方持有之跨程序鎖, 含name、phase為'start'、'end'[hit為其後重新檢查快取之結果]、'timeout', hit於start與timeout為null), 'lock-takeover'(接手可接手之鎖, 含name與why為'dead'、'expired'、'invalid'), 'lock-skip'(無法建立鎖而不加鎖, 含name與why為'fail'、'busy'), 'lock-orphan'(持鎖時清除了確定無主之暫存, 含name、work、part為清除之暫存夾數與暫存檔數); 鎖未被他方持有且建立成功時不通知鎖之事件, 取得鎖後重新檢查快取而命中時另通知一次'cache'(hit為true)。事件皆於對應動作之後、resolve或reject之前通知, 回調不帶接收者呼叫, 其拋錯與回傳值皆忽略, 不影響取得, 預設null
 * @param {String} [opt.floatingManifestUrl=null] 輸入主幹模式之清單網址, 須在https://raw.githubusercontent.com/<repo>/之下, 預設由清單之repo與manifestPath組成
 * @param {Integer} [opt.maxAttempts=3] 輸入下載之最多嘗試次數(交fsDownloadFileVerify)，非預期之輸入(0、負數、小數、非數字等)視為未給而改用預設
 * @param {Number} [opt.retryDelayMs=1000] 輸入下載之重試間隔基數毫秒(交fsDownloadFileVerify)，非預期之輸入視為未給而改用預設
 * @param {Number} [opt.stallMs=30000] 輸入下載之停滯毫秒數(交fsDownloadFileVerify)
 * @param {Number} [opt.totalMs=600000] 輸入每個檔下載之整體時間上限毫秒數(交fsDownloadFileVerify)
 * @param {Object} opt.fs 輸入fs, 須有mkdirSync、lstatSync、openSync、closeSync、writeSync、readFileSync、createReadStream、renameSync、unlinkSync、rmSync及fsDownloadFileVerifyCore所需者
 * @param {Object} opt.path 輸入path, 須有resolve、join
 * @param {Object} opt.crypto 輸入crypto, 須有createHash
 * @param {Function} opt.Readable 輸入stream之Readable, 須有toWeb、fromWeb、from
 * @param {Function} opt.pipeline 輸入stream/promises之pipeline
 * @param {Function} opt.spawn 輸入child_process之spawn(解壓用)
 * @param {Object} [opt.env={}] 輸入環境變數物件(讀W_BIN_CACHE、W_BIN_MIRROR、W_BIN_OFFLINE、SystemRoot; 變數名於Windows不分大小寫、其他平台分大小寫, 查找規則同getEnvValue, 故{ ...process.env }展開之物件於Windows以他種大小寫設定者亦讀得到; W_BIN_CACHE、W_BIN_MIRROR、W_BIN_OFFLINE皆去除首尾空白, 去除後為空者視為未給); 安全相關opt(其中之離線與鏡像設定決定是否連網與下載來源), 給了(非undefined)須為物件, null、數字、字串等無效值E_ARG(不當作未給而遮掉離線設定); 對外函數fsEnsureBins之undefined取process.env; 經fsEnsureBins之callerOpt.env給入者只採W_BIN_*, SystemRoot與主機名取自process.env(R-BIN-ENSURE-01規則24⑬)
 * @returns {Promise} 回傳Promise, resolve回傳物件{ [name]: 絕對路徑 }(檔案組為其組資料夾), 另有不可列舉之屬性: leftovers(刪不掉之暫存夾[{ name, fp, error }])、manifest(本次採用之清單, 凍結: { source('base'、'remote'、'mirror-last'、'baseline'), url(主幹清單或鏡像之manifest-last.json之位置, 否則null), refetched(是否重取主幹清單), pkg, mode, repo, commit, manifestPath, version, note })、entries(所取各項之清單項{ [name]: 依清單之形式, sha256為小寫 }, 凍結, 供呼叫端知所用版本)、bundles(各檔案組{ [name]: { dir, id, files: { [組內路徑]: 絕對路徑 } } }, 凍結), reject回傳帶code之Error
 * @example
 * //need test in nodejs
 *
 * //see fsEnsureBins
 *
 */
async function fsEnsureBinsCore(manifest, opt = {}) {

    //opt, 可讀而非一般物件(陣列、函數、類別實例等)者各鍵視為未給(R-FS-DEPS-01規則7); 不可讀者由buildCtx回報
    opt = fsOptOrNone(opt)

    //觀察回調(opt.onTrace), 未給時為null; 取於buildCtx之前使E_ARG亦通知settle; opt不可讀(getter拋錯、已撤銷之Proxy)時視為未給, 其錯誤仍由buildCtx於讀取opt時照舊回報
    let trace = null
    try {
        trace = getTrace(opt)
    }
    catch (err) {}

    let ctx = null
    try {

        //check, 清單檔路徑須為非空字串且不含NUL(R-FS-INVALID-PATH-01), 先於讀取opt
        checkManifestArg(manifest)

        let col = optVal.defer()
        try {
            ctx = buildCtx(opt, col)
        }
        finally {
            col.flush(opt) //opt之讀取(getTrace與buildCtx)皆已完成, 至多讀一次debug; buildCtx因其後之鍵無效而拋錯時亦flush, 已收集之警告不遺失
        }
        ctx.trace = trace
        return await ensureMain(ctx, manifest, trace)
    }
    catch (err) {
        let e = ctx !== null ? withLeftovers(ctx, err) : err //任一失敗出口(含清單重取後之名稱選取): 附上本次各項刪不掉之暫存
        setRejectText(e) //單一失敗出口附rejectText(排程第917項C-a)
        if (trace) {
            trace('settle', { ok: false, code: codeStr(e) })
        }
        throw e
    }
}


//ensureMain, fsEnsureBinsCore之主流程(成功時於回傳前通知settle, 失敗由呼叫端通知)
async function ensureMain(ctx, manifest, trace) {

    //清單(檢核並定快取根)
    let base = loadBase(ctx, manifest)

    //主幹模式取清單(主幹 → 鏡像之manifest-last.json → 基準清單)
    let res = await resolveManifest(ctx, base)
    return ensureRest(ctx, base, res, trace)
}


//checkManifestArg, 清單檔路徑須為非空字串且不含NUL(R-FS-INVALID-PATH-01): 必須參數之無效先於讀取opt與呼叫任何注入之方法(buildCtx會呼叫注入之path.resolve), 以E_ARG回報, 與「檔案不存在或無法讀取」(E_MANIFEST)分開; 訊息不帶輸入值
function checkManifestArg(manifest) {
    if (typeof manifest === 'string') {
        if (manifest === '') {
            throw mkErr('E_ARG', `fsEnsureBins: invalid manifest: must be a non-empty string`, { step: 'argument' })
        }
        if (manifest.includes('\0')) {
            throw mkErr('E_ARG', `fsEnsureBins: invalid manifest: must not contain a NUL character`, { step: 'argument' })
        }
    }
}


//loadBase, 清單(物件或JSON檔路徑)之讀取與檢核, 並定ctx.pkg與ctx.cacheRoot; fsEnsureBinsCore與fsEnsureBinsBudgetCore共用
function loadBase(ctx, manifest) {
    let raw = manifest
    if (typeof manifest === 'string') {
        let fp = ctx.manifestPathOf(manifest)
        try {
            raw = JSON.parse(String(ctx.fs.readFileSync(fp, 'utf8')).replace(/^\uFEFF/, ''))
        }
        catch (err) {
            //\u8A0A\u606F\u4E0D\u5E36\u6E05\u55AE\u6A94\u8DEF\u5F91(V20)\u8207JSON.parse\u4E4B\u8A0A\u606F(\u5E36\u51FA\u6E05\u55AE\u6587\u5B57\u7247\u6BB5): \u89E3\u6790\u5931\u6557\u70BA\u56FA\u5B9A\u8A5E\u5F59, \u8B80\u6A94\u5931\u6557\u70BA\u56FA\u5B9A\u8A5E\u5F59\u52A0\u932F\u8AA4\u78BC
            let isJson = get(err, 'name') === 'SyntaxError'
            throw mkErr('E_MANIFEST', isJson ? 'fsEnsureBins: the manifest file is not valid JSON' : `fsEnsureBins: can not read the manifest file: ${errMsg(err)}`, { step: 'manifest', cause: fsErrCause(err) })
        }
    }
    let base = normManifest(raw, normOpt(ctx))
    ctx.pkg = base.pkg
    ctx.cacheRoot = ctx.cacheDir !== '' ? ctx.cacheDir : ctx.envCache !== '' ? ctx.path.join(ctx.envCache, base.pkg) : ctx.path.join(ctx.pkgRoot, 'bin-cache')
    return base
}


//ensureRest, 依採用之清單取得各項(不符時於主幹模式重取一次主幹清單), 組成結果
async function ensureRest(ctx, base, res, trace) {
    let refetched = false
    let got = null
    try {
        got = await ensureAll(ctx, res, trace, base)
    }
    catch (err) {
        //主幹模式下取得之檔(或解出、組合之檔)與清單不符: 重取一次主幹清單(繞過CDN快取)再試, 仍不符才失敗(規格M5); 離線不重取
        //以本次採用之清單之模式判定(主幹清單或鏡像之manifest-last.json可為釘選模式之清單, 其不重取)
        let c = codeOf(err)
        if (base.mode !== 'floating' || res.m.mode !== 'floating' || ctx.offline || (c !== 'E_HASH_MISMATCH' && c !== 'E_SIZE_MISMATCH')) {
            throw err
        }
        if (trace) {
            trace('refetch', { phase: 'start', code: c })
        }
        //第一次嘗試之錯誤將被捨棄: 其刪不掉之暫存(下載核心之.part等)併入本次呼叫之leftovers
        try {
            for (let v of normLeft(ctx, Array.isArray(err.leftovers) ? err.leftovers : [], '')) {
                if (!ctx.leftovers.some((w) => keyOf(ctx, w.fp) === keyOf(ctx, v.fp))) {
                    ctx.leftovers.push(v)
                }
            }
        }
        catch (e2) {}
        let r2 = await refetchTrunk(ctx, base)
        if (r2 === null) {
            throw err
        }
        res = r2
        refetched = true
        got = await ensureAll(ctx, res, trace, base)
    }

    let r = Object.fromEntries(got.pairs)
    let mInfo = {
        source: res.source,
        url: res.url,
        refetched,
        pkg: res.m.pkg,
        mode: res.m.mode,
        repo: res.m.repo,
        commit: res.m.commit,
        manifestPath: res.m.manifestPath,
        version: res.m.version,
        note: res.m.note,
    }
    //鍵為呼叫端之名稱與路徑(可為__proto__), 一律以Object.fromEntries建立自有屬性
    let entries = Object.fromEntries(got.done.map(([e]) => {
        return [e.name, viewEntry(e)]
    }))
    let bundles = Object.fromEntries(got.done.filter(([e]) => e.kind === 'bundle').map(([e, fp]) => {
        let files = Object.fromEntries(e.files.map((f) => {
            return [f.path, ctx.path.join(fp, ...f.path.split('/'))]
        }))
        return [e.name, { dir: fp, id: e.id, files }]
    }))
    //不可列舉之屬性, 不影響{ [name]: 路徑 }之形狀(檔名與組名不得與之同名, 見normManifest): leftovers為刪不掉之暫存夾[{ name, fp, error }];
    //manifest為本次採用之清單(來源與頂層欄位), entries為所取各項之清單項(依清單之形式), bundles為各檔案組之{ dir, id, files: { [組內路徑]: 絕對路徑 } }
    Object.defineProperty(r, 'leftovers', { value: normLeft(ctx, ctx.leftovers, ''), enumerable: false }) //回傳時之狀態: 已不存在者不列
    Object.defineProperty(r, 'manifest', { value: deepFreeze(mInfo), enumerable: false })
    Object.defineProperty(r, 'entries', { value: deepFreeze(entries), enumerable: false })
    Object.defineProperty(r, 'bundles', { value: deepFreeze(bundles), enumerable: false })
    if (trace) {
        trace('settle', { ok: true, code: null })
    }
    return r
}


//selectEntries, 依opt.names(預設全部)選取清單項, 依opt.names之順序; 名稱不在清單內為E_ARG; fsEnsureBinsCore與fsEnsureBinsBudgetCore共用
//from(選用, 只由ensureAll給): { base, source }, base為傳入之基準清單、source為採用之清單之來源(resolveManifest或refetchTrunk之結果); 採用之清單為主幹清單或其鏡像副本('remote'、'mirror-last', 皆非基準清單)
//且全部未知之名稱皆在基準清單內者為E_MANIFEST(step 'manifest'、field 'names'; 呼叫端依本套件版本要求之名稱, 與主幹清單不符, 不是名稱之引數錯誤, ws1215c第6項); 其餘(兩份清單皆無、混合、採用基準清單〔source 'base'、'baseline'〕、未給from)維持E_ARG
//fsEnsureBinsBudgetCore不給from(只讀傳入之清單, 不取主幹清單), 行為不變; 訊息為固定詞彙, 不帶名稱、網址、路徑
function selectEntries(ctx, m, from = null) {
    let byName = new Map(m.entries.map((e) => {
        return [e.name, e]
    }))
    if (ctx.names === null) {
        return m.entries
    }
    let unknown = ctx.names.filter((n) => {
        return !byName.has(n)
    })
    if (unknown.length > 0) {
        if (from !== null && (from.source === 'remote' || from.source === 'mirror-last') && unknown.every((n) => from.base.entries.some((e) => e.name === n))) {
            throw mkErr('E_MANIFEST', `fsEnsureBins[${ctx.pkg}]: the trunk manifest does not match this version of the package: update the package or try again later`, { step: 'manifest', field: 'names' })
        }
        throw mkErr('E_ARG', `fsEnsureBins[${ctx.pkg}]: invalid opt.names: must only contain names in the manifest`, { step: 'argument' })
    }
    return ctx.names.map((n) => {
        return byName.get(n)
    })
}


//ensureAll, 依採用之清單res(resolveManifest或refetchTrunk之結果)取得所選各項(opt.names, 預設全部), 回傳{ pairs: [[name, 路徑]], done: [[清單項, 路徑]] }
//各項依清單順序逐一取得; 離線缺檔者彙整為一個E_OFFLINE_MISSING; base為傳入之基準清單(selectEntries判定名稱不符之錯誤碼用)
async function ensureAll(ctx, res, trace, base) {
    let m = res.m
    if (trace) {
        trace('manifest', { source: res.source, files: m.entries.length })
    }

    //names
    let sel = selectEntries(ctx, m, { base, source: res.source })

    //逐一取得; 離線缺檔者彙整後一併回報
    let pairs = []
    let done = []
    let missing = []
    for (let e of sel) {
        let j = ensureEntry(ctx, e)
        try {
            let fp = await j.pm
            pairs.push([e.name, fp])
            done.push([e, fp])
        }
        catch (err) {
            if (isOwnErr(err) && err.code === 'E_OFFLINE_MISSING' && err.step === 'offline' && Array.isArray(err.missing) && err.pkg === undefined) {
                missing.push(...err.missing)
                continue
            }
            throw err
        }
        finally {
            ctx.leftovers.push(...j.left) //共用者共享同一次取得之leftovers
        }
    }
    if (missing.length > 0) {
        //離線缺檔: 不得留下本次建立之空資料夾(快取根、<sha256>夾、組資料夾), 先清掉其中仍為空者再回報
        let nTidy = tidyFresh(ctx)
        if (trace) {
            trace('tidy', { n: nTidy })
        }
        let err = offlineErr(ctx, missing)
        if (ctx.leftovers.length > 0) {
            err.leftovers = ctx.leftovers
        }
        throw err
    }
    return { pairs, done }
}


//deepFreeze, 深層凍結(回傳之唯讀資訊)
function deepFreeze(o) {
    for (let v of Object.values(o)) {
        if (v !== null && typeof v === 'object') {
            deepFreeze(v)
        }
    }
    return Object.freeze(o)
}


//viewSrc, 清單項之來源(依清單之形式): 自有檔為path, 廠商檔為url
function viewSrc(o) {
    return o.path !== null ? { path: o.path, sha256: o.sha256, size: o.size } : { url: o.url, sha256: o.sha256, size: o.size }
}


//viewArchive, 壓縮檔來源(單一壓縮檔或分割＋組合)之清單形式; type為清單之壓縮檔類型
function viewArchive(a, type) {
    if (a.archive !== null) {
        return viewSrc(a.archive)
    }
    return {
        parts: a.parts.map((p) => {
            return { name: p.name, ...viewSrc(p) }
        }),
        assembled: { type, sha256: a.assembled.sha256, size: a.assembled.size },
    }
}


//viewEntry, 本次所取之清單項(依清單之形式, sha256為小寫, 分割檔之name為實際採用者), 供呼叫端記錄版本(如以sha256對照)
function viewEntry(e) {
    if (e.kind === 'bundle') {
        let v = { name: e.name }
        if (e.dir !== null) {
            v.dir = e.dir
        }
        let direct = e.files.filter((f) => {
            return f.src !== null
        })
        if (direct.length > 0) {
            v.files = direct.map((f) => {
                return f.src.path !== null ? { path: f.path, sha256: f.sha256, size: f.size } : { path: f.path, url: f.src.url, sha256: f.sha256, size: f.size }
            })
        }
        if (e.archives.length > 0) {
            v.archives = e.archives.map((a) => {
                let x = {
                    ...viewArchive(a, a.type),
                    extract: {
                        type: a.type,
                        files: a.members.map((f) => {
                            return { path: f.path, sha256: f.sha256, size: f.size }
                        }),
                    },
                }
                if (a.note !== null) {
                    x.note = a.note
                }
                return x
            })
        }
        if (e.note !== null) {
            v.note = e.note
        }
        return v
    }
    let v = { name: e.name, ...(e.direct !== null ? viewSrc(e.direct) : viewArchive(e, e.extract.type)) }
    if (e.extract !== null) {
        v.extract = { type: e.extract.type, member: e.extract.member, sha256: e.extract.sha256, size: e.extract.size }
    }
    if (e.note !== null) {
        v.note = e.note
    }
    return v
}


//fsEnsureBinsBudgetCore, fsEnsureBinsBudget之實作(同步): 依清單與選項回傳一次取得之預算毫秒數, 即所選各取得單位之lockBudget(與跨程序鎖之持有與等候上限同一算式unitBudget)之和, 主幹模式且非離線者另加取主幹清單之上限(opt.stallMs)
//opt.concurrent為true(原始布林; 其餘值視為未給, 非安全相關opt)時回傳「兩個程序競爭同一單位」之最壞: 各單位預算之和乘2(先等他方持鎖取得至其預算, 他方失敗後自行取得再一個預算), 取主幹清單之上限不乘(各程序於取鎖前各取一次, 不在他方持鎖之等候內)
//參數與清單之檢核同fsEnsureBinsCore(同一組函數: checkManifestArg、buildCtx、loadBase、selectEntries), 無效時同步拋出同樣之E_ARG、E_MANIFEST(帶code之Error); 不連網、不建資料夾、不讀快取
function fsEnsureBinsBudgetCore(manifest, opt = {}) {
    checkManifestArg(manifest)
    opt = fsOptOrNone(opt) //同fsEnsureBinsCore(R-FS-DEPS-01規則7)
    let col = optVal.defer()
    let ctx = null
    let base = null
    let sel = null
    let concurrent = false
    try {
        ctx = buildCtx(opt, col)
        base = loadBase(ctx, manifest)
        sel = selectEntries(ctx, base)
        try {
            concurrent = opt.concurrent === true
        }
        catch (err) {}
    }
    finally {
        col.flush(opt) //opt之讀取(buildCtx與opt.concurrent; 讀取時點同修前)皆已完成, 至多讀一次debug; 其間拋錯時亦於finally警告(同修前: 警告不因其後之失敗而遺失, 排程第437項①)
    }
    let sum = 0
    for (let e of sel) {
        sum += lockBudget(ctx, e)
    }
    if (concurrent) {
        sum *= 2
    }
    if (base.mode === 'floating' && !ctx.offline && sel.length > 0) {
        sum += ctx.manifestMs //取主幹清單之上限(同opt.stallMs)
    }
    return sum
}


export { fsEnsureBinsBudgetCore }
export default fsEnsureBinsCore
