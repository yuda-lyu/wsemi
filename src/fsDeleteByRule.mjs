import fs from 'fs'
import path from 'path'
import os from 'os'
import getOptReader from './_getOptReaderBase.mjs'
import getErrorMessage from './getErrorMessage.mjs'
import readUseSync from './_readUseSync.mjs'
import pmMarkHandled from './_pmMarkHandled.mjs'
import isenum from './isenum.mjs'
import isErr from './isErr.mjs'
import isfun from './isfun.mjs'
import isFileName from './isFileName.mjs'
import isPidAlive from './isPidAlive.mjs'
import genTmpNameRule from './genTmpNameRule.mjs'
import chkFsPath from './_chkFsPath.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import holdsCwd, { MSG_CWD, holdsDir } from './_fsHoldsCwd.mjs'
import { realUpExist } from './_fsUpSeg.mjs'
import { isMissing, statOrNull, dirKind, isProtectedPath, fileId } from './_fsLink.mjs'
import { entryOf, wantErr, drive, removeEntrySteps, trimSep } from './_fsSafe.mjs'
import { RE_SOURCE } from './_diagKit.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'
import { fsDiagCtxRd, fsDiagFlush, toResultErrorDiag, toResultErrorStep, withCause } from './_fsDiag.mjs'


//KEYS, 可給之鍵(另有debug、funLog); 此外之鍵名一律拒收, 鍵名打錯者不得當成沒有該條件
let KEYS = ['match', 'msAge', 'usePid', 'isAlive', 'kind', 'useSync', 'logDetail']


//KINDS, opt.kind之值
let KINDS = ['any', 'file', 'folder', 'link']


//RETRIES, 各項目被占用時之重試次數(間隔同Safe系); WAIT_MAX, 一次呼叫內重試等待之合計上限毫秒, 達上限後其餘項目不再重試(大量項目被占用時不長時間阻塞)
let RETRIES = 3
let WAIT_MAX = 1000


//PID_MAX, 行程編號之上限
let PID_MAX = 2147483647


//固定訊息(不帶輸入值)
let MSG_FD = 'invalid fd: must be a folder or not exist'
let MSG_HOME = 'invalid fd: must not be the home folder or contain it'
let MSG_NO_RULE = 'invalid opt: must have at least one of match, msAge and usePid'
let MSG_MATCH = 'invalid opt.match: must be a RegExp, a function or a rule object from genTmpNameRule'
let MSG_AGE = 'invalid opt.msAge: must be a number greater than 0'
let MSG_PID = 'invalid opt.usePid: must be a boolean'
let MSG_PID_MATCH = 'invalid opt.usePid: needs opt.match to be a rule object from genTmpNameRule with {pid} or a RegExp with a named group pid'
let MSG_ALIVE = 'invalid opt.isAlive: must be a function'
let MSG_ALIVE_PID = 'invalid opt.isAlive: needs opt.usePid to be true'
let MSG_KIND = `invalid opt.kind: must be one of ${KINDS.join(', ')}`
let MSG_CHANGED = 'not removed: the entry was replaced or changed after being checked'
let MSG_NO_ID = 'not removed: the entry identity is unavailable'
let MSG_MATCH_THREW = 'opt.match threw a value that is not an Error'


//isReg, 是否為正則: 以內建source取值器之內部槽位檢查判定, 只有標籤或原型為RegExp之物件不算; RegExp.prototype本身可通過該檢查而視同空樣式(符合任何名稱), 須排除
function isReg(v) {
    try {
        RE_SOURCE.call(v)
        return v !== RegExp.prototype
    }
    catch (err) {
        return false
    }
}


//toNameRule, opt.match轉為{ test(name), pid(name) }(只看名稱者)或{ fun }(函數), 無效回null; pid為null代表無從取得行程編號
//  正則取私有副本且每次自頭比對(帶g、y旗標者不受lastIndex影響); 規則物件之各鍵只讀一次, hasPid恰為false者(樣板皆無{pid})無從取得行程編號
function toNameRule(v) {
    try {
        if (isReg(v)) {
            let re = new RegExp(v.source, v.flags)
            let exec = (name) => {
                re.lastIndex = 0
                return re.exec(name)
            }
            let gs = new RegExp(`${v.source}|`, v.flags).exec('').groups //接空選項者必符合空字串, groups列出全部具名群組
            return {
                test: (name) => exec(name) !== null,
                pid: gs !== undefined && 'pid' in gs ? (name) => exec(name).groups.pid : null,
            }
        }
        if (isfun(v)) {
            return { fun: v, pid: null }
        }
        let { is, parse, hasPid } = v
        return isfun(is) && isfun(parse) ? { test: (name) => is.call(v, name) === true, pid: hasPid === false ? null : (name) => parse.call(v, name).pid } : null
    }
    catch (err) {
        return null
    }
}


//readRule, 讀取並檢測全部條件, 回傳{ err }(固定說明字串)或條件物件
//  刪除類函數: 各條件之鍵只要有給(自有鍵, 含值為undefined、null者)就須有效, 無效者不視為未給(少一個條件會多刪)
function readRule(opt) {
    let rd = null
    try {
        rd = getOptReader('wsemi fsDeleteByRule', opt, { keys: KEYS, known: KEYS, rejectUnknown: true })
    }
    catch (err) {
        return { err: getErrorMessage(err) } //讀取器自建之固定訊息
    }
    let has = (key) => {
        try {
            return rd.status(key) !== 'absent' || (rd.opt === 'object' && Object.prototype.hasOwnProperty.call(opt, key))
        }
        catch (err) { //Proxy之陷阱拋錯, 無從確認沒有給
            return true
        }
    }
    let msg = null
    let chk = (key, ok, m) => {
        if (msg === null && has(key) && !ok(rd.read(key))) {
            msg = m
        }
    }

    let nameRule = null
    chk('match', (v) => {
        nameRule = toNameRule(v)
        return nameRule !== null
    }, MSG_MATCH)
    chk('msAge', (v) => isenum(v) && Number(v) > 0, MSG_AGE)
    chk('usePid', (v) => typeof v === 'boolean', MSG_PID)
    chk('isAlive', isfun, MSG_ALIVE)
    chk('kind', (v) => KINDS.includes(v), MSG_KIND)
    if (msg !== null) {
        return { err: msg }
    }

    let usePid = rd.read('usePid') === true
    if (!has('match') && !has('msAge') && !usePid) {
        return { err: MSG_NO_RULE }
    }
    if (has('isAlive') && !usePid) {
        return { err: MSG_ALIVE_PID }
    }
    if (usePid) {
        nameRule = nameRule === null ? toNameRule(genTmpNameRule()) : nameRule //未給match者以本套件寫檔所用之暫存檔名取行程編號
        if (nameRule.pid === null) {
            return { err: MSG_PID_MATCH }
        }
    }

    return {
        err: null,
        nameRule,
        msAge: has('msAge') ? Number(rd.read('msAge')) : null,
        usePid,
        isAlive: has('isAlive') ? rd.read('isAlive') : isPidAlive,
        kind: has('kind') ? rd.read('kind') : 'any',
        dctx: fsDiagCtxRd(rd, 'fsDeleteByRule', 'delete items', true),
    }
}


//isDead, 行程編號是否確定為已結束者; 取不到有效編號、查不到、isAlive拋錯或回傳非恰為false者(含Promise)皆視為存活
function isDead(v, isAlive) {
    let pid = typeof v === 'string' && /^[1-9]\d{0,9}$/.test(v) ? Number(v) : v
    if (!Number.isInteger(pid) || pid < 1 || pid > PID_MAX) {
        return false
    }
    try {
        let r = isAlive(pid)
        pmMarkHandled(r)
        return r === false
    }
    catch (err) {
        return false
    }
}


//pathOf, 項目之路徑: Windows之一般寫法會指到另一項目之名稱(尾端為點或空白、保留裝置名)以'\\?\'前綴指定本身
function pathOf(fd, name) {
    let fp = path.join(fd, name)
    return path.sep === '\\' && !isFileName(name, { platform: 'win32', win32Strict: true }) ? path.toNamespacedPath(fp) : fp
}


//stateOf, 項目目前之狀態{ kind, size, mtimeMs, id }, 不存在回null, 讀不到者拋錯; want為opt.kind, 種類不合之資料夾不列舉其內容(不會被刪除, 無從列舉者也不算失敗)
//  kind為'file'、'folder'、'link'、'other'; 資料夾之mtimeMs為自身與其第一層各項(不跟進連結)之最新者: 只看自身者, 內容剛寫入而資料夾時間未變時會誤判為舊
function stateOf(fp, want) {
    let s = statOrNull(fp, { fs }, { bigint: true })
    if (s === null) {
        return null
    }
    let kind = s.isSymbolicLink() ? 'link' : s.isFile() ? 'file' : s.isDirectory() ? (dirKind(fp, { fs }) === 'dir' ? 'folder' : 'link') : 'other'
    let t = s.mtimeMs
    if (kind === 'folder' && isWanted(kind, want)) {
        let names = []
        try {
            names = fs.readdirSync(fp)
        }
        catch (err) {
            if (isMissing(err)) {
                return null
            }
            throw err
        }
        for (let name of names) {
            let c = statOrNull(path.join(fp, name), { fs }, { bigint: true })
            if (c !== null && c.mtimeMs > t) {
                t = c.mtimeMs
            }
        }
    }
    return { kind, size: Number(s.size), mtimeMs: Number(t), id: fileId(s) }
}


//isWanted, 種類kind是否符合opt.kind
function isWanted(kind, want) {
    return want === 'any' || want === kind
}


//callMatch, 呼叫opt.match之函數, 回傳是否恰為true; 拋錯者照拋, 拋出之值不是Error者改拋固定訊息之Error(結果之failed[].error恆為Error)
function callMatch(fun, item) {
    let r = null
    try {
        r = fun(item)
    }
    catch (err) {
        throw isErr(err, { useStrict: true }) ? err : new Error(MSG_MATCH_THREW)
    }
    pmMarkHandled(r)
    return r === true
}


//isDue, 項目是否符合全部條件
function isDue(name, fp, s, rule) {
    if (s.kind === 'other' || !isWanted(s.kind, rule.kind)) {
        return false
    }
    if (rule.msAge !== null && !(Date.now() - s.mtimeMs > rule.msAge)) {
        return false
    }
    let fun = rule.nameRule === null ? undefined : rule.nameRule.fun
    if (fun !== undefined && !callMatch(fun, { name, fp, kind: s.kind, size: s.size, mtimeMs: s.mtimeMs })) {
        return false
    }
    return !rule.usePid || isDead(rule.nameRule.pid(name), rule.isAlive)
}


//removeSteps, 刪除已判定之項目, 回傳是否由本次刪除: 刪除前重取識別(dev與ino)、種類、時間與大小, 與判定時不同者不刪而拋錯
function* removeSteps(fp, s, st) {
    let isDir = s.kind === 'folder'
    let isTried = false
    let guard = () => {
        if (isDir && isTried) { //前次嘗試可能已刪去部分內容而改變資料夾之時間與大小, 不再比對; 是否仍為同一個資料夾由removeEntrySteps以識別比對
            return holdsCwd(fp, { fs, path })
        }
        isTried = true
        let c = stateOf(fp, 'any')
        return c !== null && (c.mtimeMs !== s.mtimeMs || c.size !== s.size || (isDir && holdsCwd(fp, { fs, path })))
    }
    let g = removeEntrySteps(fp, { isDir, link: s.kind === 'link', fs, join: (a, b) => path.join(a, b), retries: st.msWait < WAIT_MAX ? RETRIES : 0, trace: null, step: 'delete', id: s.id, requireId: true, guard, confirm: true })
    let r = g.next()
    while (!r.done) {
        st.msWait += r.value
        yield r.value
        r = g.next()
    }
    let { out } = r.value
    if (out === 'kind' || out === 'foreign' || out === 'guard') {
        throw fsStateErr(MSG_CHANGED, 'E_REPLACED')
    }
    if (out === 'noid') {
        throw fsStateErr(MSG_NO_ID, 'E_NO_ID')
    }
    return out === 'deleted'
}


//homeOf, 目前使用者之家目錄, 取不到(容器以沒有帳號紀錄之使用者執行)回null
function homeOf() {
    try {
        return os.homedir()
    }
    catch (err) {
        return null
    }
}


//steps, 本函數之執行步驟(等待之方式由drive依st.useSync決定), 回傳結果物件, 不拋錯
function* steps(fd, opt, st) {

    //rule, 先於任何狀態之查詢與刪除
    let rule = readRule(opt)
    if (rule.err !== null) {
        return { error: rule.err }
    }
    let { dctx } = rule
    let res = null
    try {

        //check, 路徑與受保護位置之判定與次序同fsCleanFolder(R-FS-INVALID-PATH-01、R-FS-PROTECTED-01、R-FS-PROTECTED-02), 另拒家目錄本身或其上層
        let msg = chkFsPath(fd, 'fd') || (isProtectedPath(fd) ? MSG_FD : null)
        if (msg) {
            return { error: msg }
        }
        let fdAt = realUpExist(trimSep(fsPathAbs(fd, path), path), { fs, path }) //去除尾端之分隔字元: posix之lstat('連結/')會跟進連結而看不出是連結
        if (isProtectedPath(fdAt)) {
            return { error: MSG_FD }
        }
        let e = entryOf(fdAt, { fs })
        if (e.kind === 'none') {
            return { success: { removed: [], failed: [] }, absent: true }
        }
        if (e.kind !== 'dir') {
            throw wantErr(e, 'folder', MSG_FD)
        }
        if (holdsCwd(fdAt, { fs, path })) {
            return { error: MSG_CWD }
        }
        let home = homeOf()
        if (home !== null && holdsDir(fdAt, home, { fs, path })) {
            return { error: MSG_HOME }
        }

        let removed = []
        let failed = []
        for (let name of fs.readdirSync(fdAt)) {
            try {
                if (rule.nameRule !== null && rule.nameRule.fun === undefined && !rule.nameRule.test(name)) {
                    continue
                }
                let fp = pathOf(fdAt, name)
                let s = stateOf(fp, rule.kind)
                if (s === null && name.includes('\u{FFFD}')) { //名稱不是有效之UTF-8(或UTF-16)者, 列舉所得已是取代字元, 無從指到該項目
                    throw fsStateErr(MSG_NO_ID, 'E_NO_ID')
                }
                if (s !== null && isDue(name, fp, s, rule) && (yield * removeSteps(fp, s, st))) {
                    removed.push(name)
                }
            }
            catch (err) {
                failed.push({ name, error: toResultErrorStep(err, dctx, 'delete') })
            }
        }
        res = { success: { removed, failed } }
    }
    catch (err) {
        res = { error: toResultErrorDiag(err, dctx) }
    }
    fsDiagFlush(dctx)
    return withCause(res)
}


/**
 * 後端nodejs刪除資料夾內符合條件之項目，用於清除殘留之暫存檔、過期之紀錄檔等
 *
 * 只看fd之第一層，不進入子資料夾找符合者；項目為資料夾者整個刪除，為連結(符號連結、junction、掛載點型目錄連結)者只刪連結本身，不動所指之內容。fd本身保留。
 *
 * 條件(match、msAge、usePid至少一個，給了幾個就須同時成立)：
 * 1. opt.match：名稱或自訂條件。給正則者比對名稱；給genTmpNameRule之回傳物件者，名稱須符合該規則；給函數者收{ name, fp, kind, size, mtimeMs }，只有回傳恰為true才算符合(回傳Promise或其他值皆不算)
 * 2. opt.msAge：距最後修改超過此毫秒數。資料夾取自身與其第一層各項之最新者，更深層之新內容看不到；時間在未來者不算
 * 3. opt.usePid：名稱所載之行程已結束。編號取自opt.match之規則物件，或正則之具名群組pid；未給opt.match者以genTmpNameRule()(本套件寫檔所用之暫存檔名)解析，規則物件之樣板皆無{pid}者回傳錯誤。取不到編號、查不到、仍存活者皆不刪。行程編號會被系統重複使用，被別的行程使用中者視為仍存活而保留
 *
 * 安全措施：
 * 1. 沒有給任何條件、條件無效(含值為undefined、null)、有不認識之鍵名者回傳錯誤，什麼都不刪
 * 2. fd為磁碟根、網路分享根、最末段為'.'或'..'、工作目錄或家目錄本身及其上層、連結者回傳錯誤，什麼都不刪
 * 3. 判定後至刪除前，項目被換成另一個或又被修改者不刪，記入failed(代碼E_REPLACED)
 * 4. 無法讀取狀態者(如資料夾沒有列舉權限、名稱不是有效之UTF-8)不刪，記入failed；FIFO、裝置等特殊項目永不刪除
 *
 * 使用前須確認：
 * 1. opt.match只看名稱，使用者之檔案名稱恰好符合者也會刪除；正則請寫^與$，genTmpNameRule之樣板須有專屬之固定文字(見該函數說明)。只給opt.match而沒有其他條件者，正在使用中之項目也會刪除(Windows被開啟之檔案通常刪不掉，Linux、macOS會刪掉)；清除殘留時請加上opt.msAge或opt.usePid
 * 2. opt.usePid只在建立者與呼叫者位於同一台主機(且同一容器)時有意義；資料夾由多台主機或多個容器共用者，行程編號互不相通，不可使用
 * 3. 檔案內容仍在寫入而修改時間未更新者(如預先配置大小之下載、長時間開啟而未寫入)，只以opt.msAge無法分辨，時間須長於最長之作業時間
 * 4. 刪除後無法復原；不適用於需要交易保證或跨資料夾之清理
 *
 * 項目被占用時稍候再試(至多3次；資料夾內有一項被占用者，其他內容可能已先刪除，全部項目之等待合計約1秒，逾此則其餘項目只試一次)，仍刪不掉者記入failed並繼續處理其他項目，故成功之結果也須看failed。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsDeleteByRule.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入資料夾路徑字串，非有效字串回傳錯誤；不存在者視為沒有項目；相對路徑以呼叫當時之工作目錄為準
 * @param {Object} opt 輸入設定物件，須為一般物件
 * @param {RegExp|Function|Object} [opt.match] 輸入名稱條件，可為正則、函數或genTmpNameRule之回傳物件
 * @param {Number} [opt.msAge] 輸入距最後修改須超過之毫秒數，須大於0，可為數字字串
 * @param {Boolean} [opt.usePid] 輸入是否只刪除者行程已結束者布林值，給true時opt.match不可為函數
 * @param {Function} [opt.isAlive=isPidAlive] 輸入判定行程是否存活之函數(pid)=>Boolean，須為同步；只有回傳恰為false才算已結束，拋錯、Promise與其他值皆視為存活。須與opt.usePid為true同時給，預設isPidAlive
 * @param {String} [opt.kind='any'] 輸入項目種類字串，可選'any'、'file'、'folder'、'link'，'any'為後三者，預設'any'
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，true直接回傳結果物件，false回傳Promise，兩者之差別只在重試等待時是否阻塞；非布林值視為未給，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入是否將原始錯誤輸出至診斷出口布林值，須恰為true才生效，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值；本函數對無效之條件一律回傳錯誤，沒有須警告者，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數，同getDiag，預設null
 * @returns {Object|Promise} opt.useSync為true時回傳結果物件，為false時回傳Promise，resolve同一結果物件，不reject。執行完成者為{ success: { removed, failed } }，removed為已刪除之名稱陣列，failed為符合條件而未刪除者之陣列，各元素為{ name, error }，error為帶code之Error(opt.match拋錯者為其所拋之Error，不一定有code)；fd不存在者另有absent為true。fd或opt無效者為{ error }，error為說明字串；fd不是資料夾或無法讀取者，error為帶code之Error。皆不拋錯
 * @example
 * need test in nodejs.
 *
 * //刪除本套件寫檔函數所留、建立者已結束且超過1小時之暫存檔
 * let r = fsDeleteByRule('./data', { match: genTmpNameRule(), usePid: true, msAge: 60 * 60 * 1000 })
 * console.log(r)
 * // => { success: { removed: [ 'a.json.1234-mjw8k2ab-x9f2.tmp' ], failed: [] } }
 *
 * //刪除超過30天之記錄檔
 * console.log(fsDeleteByRule('./logs', { match: /\.log$/, msAge: 30 * 24 * 60 * 60 * 1000, kind: 'file' }))
 * // => { success: { removed: [ '20261101.log' ], failed: [] } }
 *
 * //沒有條件
 * console.log(fsDeleteByRule('./logs', {}))
 * // => { error: 'invalid opt: must have at least one of match, msAge and usePid' }
 *
 */
function fsDeleteByRule(fd, opt) {
    let st = { useSync: readUseSync(opt, true), msWait: 0 }
    return drive(steps(fd, opt, st), st)
}


export default fsDeleteByRule
