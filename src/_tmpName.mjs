//本檔為內部使用, 不由index匯出: 暫存名之最末段長度上限(R-FS-SAFE-01規則14)之單一實作, 供_fsSafe(Safe系與原子寫入家族之暫存名)與fsDownloadFileVerifyCore(下載之.part暫存名)共用(排程第917項); 截短(headBytes)另供genTmpFilePath之prefix(排程第920項b輪)
//截短依碼位之單一實作在strleft之opt.byUtf8Bytes(第1370項), 位元組數在_utf8Len; 本檔之headBytes只是其呼叫端
//另為暫存檔命名規則(R-FS-TMPRULE-01)之單一實作: buildTmpRule由樣板同時得產生與辨認, 供genTmpNameRule與_fsSafe之tmpPathOf(預設樣板TMP_PATTERN)共用


import get from 'lodash-es/get.js'
import escapeRegExp from 'lodash-es/escapeRegExp.js'
import utf8Len from './_utf8Len.mjs'
import strleft from './strleft.mjs'
import isFileName from './isFileName.mjs'


//TMP_NAME_MAX, 暫存名最末段之上限(UTF-8位元組): NTFS之一段上限為255個UTF-16碼元、ext4等為255位元組; 每個字元之UTF-8位元組數不小於其UTF-16碼元數, 取255位元組則兩者皆合
let TMP_NAME_MAX = 255


//headBytes, 字串自頭保留之最長前段, 其UTF-8位元組數不超過maxBytes(依碼位, 不拆代理對; 孤立代理碼元以3位元組計); maxBytes不大於0者回空字串
//  暫存名截短之單一實作: tmpNameOf(最末段與suffix合計不超過TMP_NAME_MAX)與genTmpFilePath(prefix不超過150位元組, 排程第920項b輪)共用
//  strleft之n為非預期(負數、小數)者取整串, 故不足1者先回空字串、小數先取整數部分(位元組數為整數, 結果與比較小數上限者同)
function headBytes(s, maxBytes) {
    if (maxBytes < 1) {
        return ''
    }
    return strleft(s, Math.floor(maxBytes), { byUtf8Bytes: true })
}


//fitName, 單一檔名name置於pre與post之間, 合計不超過TMP_NAME_MAX者原樣, 超過者截短name(依碼位自頭保留); 截短後與name相同者(不分大小寫)再少保留一個碼位, 使結果不會是正式檔名
function fitName(name, pre, post) {
    let room = TMP_NAME_MAX - utf8Len(pre) - utf8Len(post)
    if (utf8Len(name) <= room) {
        return pre + name + post
    }
    let keep = headBytes(name, room)
    if ((pre + keep + post).toLowerCase() === name.toLowerCase()) {
        let cs = [...keep]
        cs.pop()
        keep = cs.join('')
    }
    return pre + keep + post
}


//tmpNameOf, 暫存名: 目標之最末段加suffix不超過TMP_NAME_MAX者為「目標+suffix」(同前版); 超過者截短最末段(依碼位自頭保留, 不拆代理對)使其與suffix合計不超過上限, 上層資料夾部分不變(排程第917項, dp916回饋#9: 原於目標名約230字元以上時暫存名超過一段之上限而寫出失敗, 同名之就地寫入可寫)
//  最末段之分隔字元: Windows為'/'與反斜線, 其他平台只有'/'(posix之反斜線為合法之檔名字元); win32為呼叫端已取得之平台(fsDownloadFileVerifyCore之ctx.win32), 未給者依全域process, 無全域process時(非Node環境)為非Windows(外審ws917b-sol#3)
//  截短後之名與目標名相同者(目標名不超過上限而恰以suffix結尾; 比對不分大小寫, 涵蓋不分大小寫之檔案系統)再少保留一個碼位, 使暫存名不會是正式檔(外審ws917b-sol#1)
function tmpNameOf(fp, suffix, win32) {
    if (win32 === undefined) {
        win32 = typeof process !== 'undefined' && process !== null && process.platform === 'win32'
    }
    let i = fp.length
    while (i > 0 && fp[i - 1] !== '/' && !(win32 && fp[i - 1] === '\\')) { // eslint-disable-line no-unmodified-loop-condition
        i--
    }
    return fp.slice(0, i) + fitName(fp.slice(i), '', suffix)
}


//FIXED_MAX, 樣板扣除{name}之部分之上限(UTF-8位元組): 留給原檔名至少55位元組, 截短後仍有可辨認之前段
let FIXED_MAX = 200


//ID_MAX, {id:N}之長度上限; PID_MAX, 行程編號之上限(超過者視為不明); TIME_MAX, {time}之最長字元數(毫秒時間戳之base36: 8碼用至西元2059年, 其後9碼)
let ID_MAX = 64
let PID_MAX = 2147483647
let TIME_MAX = 9


//reToken, 樣板之記號
let reToken = /^\{(?:(name|pid|time)|id:(\d{1,2})(?:-(\d{1,2}))?)\}$/


//固定訊息(不帶輸入值)
let MSG_PAT = 'invalid pattern: must be a non-empty string or a non-empty array of non-empty strings'
let MSG_PAT_TOKEN = `invalid pattern: tokens must be {name}, {pid}, {time}, {id:N} or {id:N-M}, N and M being 1 to ${ID_MAX} and N not greater than M`
let MSG_PAT_WIDE = 'invalid pattern: must have {pid}, {time} or {id:N}'
let MSG_PAT_TWICE = 'invalid pattern: must not repeat {name} or {pid}'
let MSG_PAT_ADJ = 'invalid pattern: {name}, {pid}, {time} and {id:N-M} must be separated by text having a character other than letters and digits'
let MSG_PAT_NAME = `invalid pattern: must give a valid file name of at most ${FIXED_MAX} bytes excluding {name}`


//genIdOf, {id:N}、{id:N-M}之亂碼: 小寫base36(不分大小寫之檔案系統上大小寫不增加區別), 取Math.random之小數部分至多max碼, 不足min碼者續取; 小數部分為空(0)者以'0'代之
//  base36之小數部分偶爾較短(如0.5為'i'), 故長度為範圍; 只供檔名不重複, 不是密碼學用途
function genIdOf(min, max) {
    let s = ''
    do {
        s += (Math.random().toString(36).slice(2) || '0').slice(0, max - s.length)
    } while (s.length < min)
    return s
}


//curPid, 目前行程編號, 沒有全域process之環境為0
function curPid() {
    try {
        return get(globalThis, 'process.pid', 0) || 0
    }
    catch (err) {
        return 0
    }
}


//toTokens, 樣板字串拆為記號與固定文字之陣列, 各元素為{ key }, key為'name'、'pid'、'time'、'id'(另有長度min、max)或''(固定文字, 另有text); 不合規則者拋出固定訊息之Error
function toTokens(pattern) {
    if (typeof pattern !== 'string' || pattern === '') {
        throw new Error(MSG_PAT)
    }
    let ts = pattern.split(/(\{[^{}]*\})/).filter((s) => s !== '').map((s) => {
        let m = reToken.exec(s)
        if (m === null) {
            if (/[{}]/.test(s)) {
                throw new Error(MSG_PAT_TOKEN)
            }
            return { key: '', text: s }
        }
        if (m[1] !== undefined) {
            return { key: m[1] }
        }
        let min = Number(m[2])
        let max = m[3] === undefined ? min : Number(m[3])
        if (min < 1 || max > ID_MAX || min > max) {
            throw new Error(MSG_PAT_TOKEN)
        }
        return { key: 'id', min, max }
    })
    let count = (key) => ts.filter((t) => t.key === key).length
    if (count('pid') + count('time') + count('id') === 0) {
        throw new Error(MSG_PAT_WIDE)
    }
    if (count('name') > 1 || count('pid') > 1) {
        throw new Error(MSG_PAT_TWICE)
    }

    //長度不固定之兩記號之間須有英數以外之字元, 否則同一檔名有多種拆法, 取出之行程編號可能是別的行程
    let open = false
    for (let t of ts) {
        if (t.key === '') {
            open = open && !/[^0-9A-Za-z]/.test(t.text)
        }
        else if (t.key !== 'id' || t.min !== t.max) {
            if (open) {
                throw new Error(MSG_PAT_ADJ)
            }
            open = true
        }
    }

    //以各記號之最長者組成之檔名須有效(各平台同一規則)
    let fill = (name) => ts.map((t) => t.key === '' ? t.text : t.key === 'name' ? name : '1'.repeat(t.key === 'pid' ? 10 : t.key === 'time' ? TIME_MAX : t.max)).join('')
    if (!isFileName(fill('a'), { platform: 'win32', win32Strict: true }) || utf8Len(fill('')) > FIXED_MAX) {
        throw new Error(MSG_PAT_NAME)
    }
    return ts
}


/**
 * 由暫存檔名之樣板建立同時可產生與辨認之規則(內部共用不對外，R-FS-TMPRULE-01)
 *
 * 產生與辨認出自同一組記號，改命名時不會只改到一邊；樣板不合規則者拋出固定訊息之Error
 *
 * @param {String|Array} pattern 輸入樣板字串或樣板字串陣列，陣列者以第1個產生、依序辨認
 * @returns {Object} 回傳{ hasName, hasPid, pair(), parse(name) }：hasName為產生所用樣板是否含{name}；hasPid為任一樣板是否含{pid}；pair()回傳本次產生之[{name}之前, {name}之後]兩段文字(不含{name}者全在第1段)；parse(name)回傳{ name, pid }或null，不拋錯
 */
function buildTmpRule(pattern) {
    let ps = Array.isArray(pattern) ? [...pattern] : [pattern]
    if (ps.length === 0) {
        throw new Error(MSG_PAT)
    }
    let rules = ps.map((p) => toTokens(p))
    let sep = get(globalThis, 'process.platform') === 'win32' ? '/\\\\' : '/' //非Windows之反斜線為檔名字元
    let src = {
        name: `(?<name>[^${sep}]+)`,
        pid: '(?<pid>[1-9]\\d{0,9})',
        time: `[0-9a-z]{8,${TIME_MAX}}`,
    }
    let res = rules.map((ts) => new RegExp(`^${ts.map((t) => t.key === '' ? escapeRegExp(t.text) : t.key === 'id' ? `[0-9A-Za-z]{${t.min},${t.max}}` : src[t.key]).join('')}$`))
    let i = rules[0].findIndex((t) => t.key === 'name')
    let text = (ts) => ts.map((t) => t.key === '' ? t.text : t.key === 'pid' ? String(curPid()) : t.key === 'time' ? Date.now().toString(36) : genIdOf(t.min, t.max)).join('')

    let pair = () => i < 0 ? [text(rules[0]), ''] : [text(rules[0].slice(0, i)), text(rules[0].slice(i + 1))]

    let parse = (name) => {
        if (typeof name !== 'string') {
            return null
        }
        let r = null
        for (let re of res) {
            let m = re.exec(name)
            if (m === null) {
                continue
            }
            let g = m.groups || {}
            let pid = Number(g.pid) <= PID_MAX ? Number(g.pid) : null
            if (r === null) {
                r = { name: g.name === undefined ? null : g.name, pid }
            }
            else if (r.pid !== pid) { //數個樣板各解出不同編號, 無從得知何者為真
                r.pid = null
            }
        }
        return r
    }

    return { hasName: i >= 0, hasPid: rules.some((ts) => ts.some((t) => t.key === 'pid')), pair, parse }
}


//TMP_PATTERN, 本套件寫檔所用暫存檔名之樣板(Safe系與原子寫入家族之暫存名): 目標名之後接行程編號、毫秒時間戳(base36)與至多4碼亂碼
let TMP_PATTERN = '{name}.{pid}-{time}-{id:1-4}.tmp'


//genTmpSuffix, 依TMP_PATTERN產生{name}之後之部分; 首次呼叫才建立規則(載入本檔時不做事)
let tmpRule = null
function genTmpSuffix() {
    if (tmpRule === null) {
        tmpRule = buildTmpRule(TMP_PATTERN)
    }
    return tmpRule.pair()[1]
}


export { TMP_NAME_MAX, TMP_PATTERN, utf8Len, headBytes, fitName, tmpNameOf, genTmpSuffix, buildTmpRule }
