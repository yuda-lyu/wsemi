import textOf from './_textOf.mjs'


//本檔為內部使用, 不由index匯出; 只供mdTable逐格呼叫(逐格由使用端呼叫者會漏掉某一欄, 故不公開), 規則見sgud/rule/rulebook_md.md R-MD-TABLE-01
//
//註: 本檔之正則以\u{XXXX}(帶u旗標)表示, 不用\uXXXX(部分編輯工具於寫入時會解碼為字元本身)
//註: 各步驟之耗時皆隨長度線性成長; 去頭尾空白與計反斜線以迴圈, 不用/[ \t]+$/、/(\\*)\|/一類之正則(長段空白或反斜線時為平方時間)


//RE_NL, 視為換行之字元
let RE_NL = /[\n\r\u{2028}\u{2029}]/u


//RE_PUNCT, 反斜線其後為此類字元(ASCII標點)時才是跳脫
let RE_PUNCT = /[!-/:-@[-`{-~]/


//RE_SP_URL, 網址必定在此結束之空白(U+FEFF除外, 有之解析器視為網址之一部分), 或會自動連結網址之解析器所認之網址起首
let RE_SP_URL = /[^\S\u{feff}]|:\/\/|www\./giu


//RE_TAG, <其後為此類字元時, 解析器會當成標籤、結尾標籤、註解或宣告
let RE_TAG = /[A-Za-z/!?]/


//isTag, s之位置i(已知為<)是否為標籤起首
function isTag(s, i) {
    return i + 1 < s.length && RE_TAG.test(s[i + 1])
}


//foldNl, 含換行之一段空白壓成一個半形空格, 不含換行之空白原樣
function foldNl(s) {
    return RE_NL.test(s) ? s.replace(/\s+/g, (m) => (RE_NL.test(m) ? ' ' : m)) : s
}


//trimSp, 去頭尾之半形空格與Tab
function trimSp(s) {
    let a = 0
    let b = s.length
    while (a < b && (s[a] === ' ' || s[a] === '\t')) {
        a++
    }
    while (b > a && (s[b - 1] === ' ' || s[b - 1] === '\t')) {
        b--
    }
    return s.slice(a, b)
}


//genFindClose, 建立「自from起第一段恰為n個連續反引號之位置」之查詢函數, 查無回-1; from須只增不減(各長度各記一個指標, 全部查詢合計為線性)
function genFindClose(s) {
    let kp = new Map()
    for (let m of s.matchAll(/`+/g)) {
        let n = m[0].length
        if (!kp.has(n)) {
            kp.set(n, { ps: [], k: 0 })
        }
        kp.get(n).ps.push(m.index)
    }
    return (n, from) => {
        let o = kp.get(n)
        if (o === undefined) {
            return -1
        }
        while (o.k < o.ps.length && o.ps[o.k] < from) {
            o.k++
        }
        return o.k < o.ps.length ? o.ps[o.k] : -1
    }
}


//RE_BAD_URL, markdown-it不視為連結之網址起首(原文照列); 以<與>包住者不改寫, 維持不成為連結
let RE_BAD_URL = /^(?:javascript|vbscript|file|data):/i


//readWrap, 自位置i(已知為<)起為以<與>包住之連結目標, 且可改寫為不包住者回{ e, dest }, 否則回null: 不含換行、控制字元、引號、反引號、方括號、<與反斜線(\|除外), 圓括號成對且至多一層, 其後為空白或), 不為RE_BAD_URL所列者
//  e為>之後之位置; dest為不包住之寫法: 去掉尾端空白, 其餘空白以百分號編碼(各解析器對包住之網址亦如此編碼, 故連結之網址不變), |為\|
function readWrap(s, i) {
    let dest = ''
    let depth = 0
    for (i++; i < s.length; i++) {
        let c = s[i]
        if (c === '>') {
            return depth === 0 && ' \t)'.includes(s[i + 1] || 'x') && !RE_BAD_URL.test(dest) ? { e: i + 1, dest: dest.trimEnd().replace(/\s/g, (m) => encodeURIComponent(m)) } : null
        }
        if (c === '|' || (c === '\\' && s[i + 1] === '|')) {
            i += c === '|' ? 0 : 1
            dest += '\\|'
            continue
        }
        if (c < ' ' || c === '\u{7f}' || '<"\'`[]\\'.includes(c)) {
            return null
        }
        depth += c === '(' ? 1 : (c === ')' ? -1 : 0)
        if (depth < 0 || depth > 1) {
            return null
        }
        dest += c
    }
    return null
}


//readTail, 自位置i(「](」之後)起為寫法單純而必定在此結束之連結目標者回{ e, bUrl, bPar, wrap }, 否則回null: 目標不含空白、控制字元、引號、反引號、方括號、<與反斜線(\|除外), 圓括號成對; 其後可有一個以雙引號包住且不含反引號、方括號、反斜線(\|除外)之標題
//  以<與>包住而其起首會被當成標籤者, 依readWrap改寫後判定, wrap為其結果, 其餘為null; bPar為標題內有未成對之(
//  e為連結之結尾; bUrl為目標是否為http、https之網址, 且各解析器皆把整個連結視為一體(不含波浪號, 圓括號至多一層, 沒有標題)
function readTail(s, i) {
    let n = s.length
    let skipSp = () => {
        while (i < n && (s[i] === ' ' || s[i] === '\t')) {
            i++
        }
    }
    skipSp()
    let wrap = s[i] === '<' && isTag(s, i) ? readWrap(s, i) : null
    let bUrl = /^https?:\/\//i.test(wrap === null ? s.slice(i, i + 8) : wrap.dest)
    let depth = 0
    if (wrap !== null) {
        i = wrap.e //其後必為空白或), 故下列迴圈於第一字即結束
        bUrl = bUrl && !wrap.dest.includes('~')
    }
    for (; i < n; i++) {
        let c = s[i]
        if (c === ')') {
            if (depth === 0) {
                return { e: i + 1, bUrl, bPar: false, wrap }
            }
            depth--
        }
        else if (c === '(') {
            depth++
            bUrl = bUrl && depth === 1
        }
        else if (c === ' ' || c === '\t') {
            break
        }
        else if (c === '\\' && s[i + 1] === '|') {
            i++
        }
        else if (c < ' ' || '<"\'`[]\\'.includes(c) || /\s/.test(c)) {
            return null
        }
        bUrl = bUrl && c !== '~'
    }
    if (depth !== 0) {
        return null
    }
    skipSp()
    if (s[i] === '"') {
        bUrl = false
        for (i++; i < n && s[i] !== '"'; i++) {
            if (s[i] === '\\' && s[i + 1] === '|') {
                i++
            }
            else if ('`[]\\'.includes(s[i])) {
                return null
            }
            depth = s[i] === '(' ? depth + 1 : (s[i] === ')' ? Math.max(0, depth - 1) : depth)
        }
        i++
        skipSp()
    }
    return s[i] === ')' ? { e: i + 1, bUrl, bPar: depth > 0, wrap } : null
}


//genAfterUrl, 建立「s之[a, b)之結尾是否緊接於網址之後(最後一段連續之非空白文字內有網址之起首)」之查詢函數; b須只增不減(逐一往後記最後一個空白與網址起首之位置, 全部查詢合計為線性)
function genAfterUrl(s) {
    let re = new RegExp(RE_SP_URL)
    let m = re.exec(s)
    let iSp = 0
    let iUrl = -1
    return (a, b) => {
        while (m !== null && re.lastIndex <= b) {
            if (m[0].length === 1) {
                iSp = re.lastIndex
            }
            else {
                iUrl = m.index
            }
            m = re.exec(s)
        }
        return iUrl >= Math.max(a, iSp)
    }
}


//escCode, 行內程式碼之內容: |之前之連續反斜線為偶數個(含0個)者補一個反斜線(表格於分欄時才還原, 程式碼內亦同); bEnt為true時另把標籤起首之<寫成&lt;
function escCode(s, bEnt) {
    let r = ''
    let p = 0 //已輸出至此
    let odd = false
    for (let i = 0; i < s.length; i++) {
        let c = s[i]
        if (c === '|' && !odd) {
            r += `${s.slice(p, i)}\\|`
            p = i + 1
        }
        else if (bEnt && c === '<' && isTag(s, i)) {
            r += `${s.slice(p, i)}&lt;`
            p = i + 1
        }
        odd = c === '\\' ? !odd : false
    }
    return r + s.slice(p)
}


//conv, 逐字轉換一格; bEnt為行內程式碼內標籤起首之<是否亦寫成實體
//  bEnt為false而遇「反引號是否為程式碼之起點」不能確定者回null, 由呼叫端以bEnt為true重做整格:
//  ①有寫法不單純之「](」: 反引號可能落在連結之目標或標題內, 連結先成立, 其後之標籤生效
//  ②有找不到結尾之反引號, 而另有[或有一段行內程式碼之內容含反引號: markdown-it記有各長度之反引號最後出現之位置, 往後找方括號之結尾、或略過該內容時把位置改小, 其後之行內程式碼誤判為沒有結尾
//  ③[之後之行內程式碼內有「](」: 該段含他種長度之反引號時, marked以較短者配對而連結先成立; 含「][」而該段以兩個以上之反引號包住或含反引號者亦同(文件另有該名稱之連結定義時)
//    marked第18版找強調之結尾時另以正規式找連結, 會把行內程式碼之一部分當成連結而使強調結束於程式碼之內: 程式碼含其前已出現過之強調記號, 且其前之連結之標題有未成對之(而程式碼含), 或該段或其前之某段程式碼以兩個以上之反引號包住、含[而其後緊接「][」
//  ④網址與其後之反引號之間沒有空白: 會自動連結網址之解析器把反引號算進網址. 已寫成連結之網址不再自動連結, 不計入; 惟須確定各解析器都視為一個連結: 其前沒有緊接網址或], 方括號內沒有方括號、波浪號與連續之反引號, 目標見readTail之bUrl
function conv(s, bEnt) {
    let findClose = genFindClose(s)
    let isAfterUrl = genAfterUrl(s)
    let bBracket = false //一般文字內有[
    let bLone = false //有找不到結尾之反引號
    let bTickIn = false //有一段行內程式碼之內容含反引號
    let bLinkIn = false //有一段行內程式碼可能有一部分被當成連結(見上③)
    let bPar = false //[之後有連結之標題內有未成對之(
    let bCut = false //有以兩個以上之反引號包住、含[之行內程式碼, 其後緊接「][」
    let iBr = s.indexOf('[') //首個[之位置, 含已跳脫者與程式碼之內者
    let ems = ['*', '_', '~'].map((c) => ({ c, p: s.indexOf(c) })) //各強調記號首次出現之位置
    let iText = 0 //前一段反引號、行內程式碼或已寫成連結之網址之結尾
    let iOpen = -1 //前一個方括號為[且其前沒有緊接網址或]者, 其位置
    let r = ''
    let i = 0
    let re = /[\\`<|[\]]/g
    while (i < s.length) {

        //其間之一般文字原樣
        re.lastIndex = i
        let m = re.exec(s)
        if (m === null) {
            return r + s.slice(i)
        }
        r += s.slice(i, m.index)
        i = m.index
        let c = s[i]

        if (c === '\\') {
            let d = i + 1 < s.length ? s[i + 1] : ''
            if (d === '<' && isTag(s, i + 1)) {
                r += '&lt;'
                i += 2
            }
            else if (d !== '' && RE_PUNCT.test(d)) {
                r += c + d
                i += 2
            }
            else {
                r += c
                i++
            }
            continue
        }

        if (c === '`') {
            let bUrl = isAfterUrl(iText, i)
            if (!bEnt && bUrl) {
                return null
            }
            let j = i
            while (s[j] === '`') {
                j++
            }
            let q = s.slice(i, j)
            let k = findClose(q.length, j)
            if (k < 0) {
                bLone = true
                r += q
                i = j
            }
            else {
                let t = s.slice(j, k)
                bTickIn = bTickIn || t.includes('`')
                let bMulti = q.length > 1 || t.includes('`')
                bCut = bCut || (q.length > 1 && t.includes('[') && s.startsWith('][', k + q.length))
                bLinkIn = bLinkIn || (bBracket && t.includes('](')) || (bMulti && iBr >= 0 && iBr < i && t.includes('][')) || ((bCut || (bPar && t.includes(')'))) && ems.some((v) => v.p >= 0 && v.p < i && t.includes(v.c)))
                r += q + escCode(t, bEnt) + q
                i = k + q.length
            }
            iText = bUrl ? iText : i
        }
        else if (c === '<') {
            r += isTag(s, i) ? '&lt;' : c
            i++
        }
        else if (c === '|') {
            r += '\\|'
            i++
        }
        else {
            bBracket = bBracket || c === '['
            let t = c === ']' && s[i + 1] === '(' ? readTail(s, i + 2) : undefined
            if (!bEnt && (t === null || (t !== undefined && t.wrap !== null))) {
                return null
            }
            bPar = bPar || (bBracket && Boolean(t) && t.bPar)
            let bLink = Boolean(t) && iOpen >= 0 //為連結: 前一個方括號為[, 其後之目標寫法單純
            if (bLink && t.bUrl && !/[[\]~]|``/.test(s.slice(iOpen + 1, i))) {
                iText = t.e
            }
            iOpen = c === '[' && s[i - 1] !== ']' && !isAfterUrl(iText, i) ? i : -1
            if (bLink && t.wrap !== null) {
                r += `](${t.wrap.dest}`
                i = t.wrap.e
            }
            else {
                r += c
                i++
            }
        }

        if (!bEnt && (bLinkIn || (bLone && (bBracket || bTickIn)))) {
            return null
        }
    }
    return r
}


/**
 * 值轉為markdown表格之一格，內容視為行內markdown(粗體、連結、行內程式碼照留)，任何值都不會多出欄、斷列或使標籤生效
 *
 * ①值轉文字依_textOf；②含換行之空白壓成一個半形空格，去頭尾之半形空格與Tab；③`|`補反斜線(已跳脫者不重複補；行內程式碼內亦補，表格分欄時還原)；
 * ④行內程式碼以外，標籤起首之`<`(其後為英文字母、/、!、?)寫成`&lt;`，其前已有反斜線者連同反斜線一併換成`&lt;`(反斜線會被緊鄰之網址吃掉而使標籤生效)；連結之網址以`<`與`>`包住而以該四類字元起首者，寫法單純(見readWrap)時改寫為不包住，其餘亦寫成`&lt;`而使連結失效；
 * ⑤行內程式碼內之`<`原樣(寫成實體會照字面顯示)，惟反引號是否為程式碼之起點不能確定者(見conv)，整格之行內程式碼內亦寫成`&lt;`
 * 輸出再轉一次結果不變
 *
 * @param {*} v 輸入任意值
 * @returns {String} 回傳一格之文字，不含格線
 */
function mdCell(v) {
    let s = trimSp(foldNl(textOf(v)))
    let r = conv(s, false)
    return r === null ? conv(s, true) : r
}


export default mdCell
