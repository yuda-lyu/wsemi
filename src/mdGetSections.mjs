import getOptReader from './_getOptReaderBase.mjs'


//規則見sgud/rule/rulebook_md.md R-MD-SECTION-01; 各步驟之耗時皆隨長度線性成長(大量沒有關閉之圍欄亦然)


//isSp, 是否為半形空格或Tab
function isSp(c) {
    return c === ' ' || c === '\t'
}


//readIndent, 自位置a起略過半形空格與Tab, 回{ p, w }: 其後第一個字之位置, 與其欄位(Tab至下一個4之倍數); w0為位置a之欄位
function readIndent(md, a, b, w0) {
    let p = a
    let w = w0
    while (p < b && isSp(md[p])) {
        w += md[p] === '\t' ? 4 - w % 4 : 1
        p++
    }
    return { p, w }
}


//cutLines, 切成各行{ a, b, e, p, w }: 自a起, 內容至b, 含換行至e, p與w為縮排之後第一個字之位置與欄位(空行者p等於b); 換行為\r\n、\n、單獨之\r(同CommonMark); 開頭之BOM不計入第一行之內容
function cutLines(md) {
    let ls = []
    let a = 0
    let add = (b, e) => {
        ls.push({ a, b, e, ...readIndent(md, a === 0 && md[0] === '\u{feff}' ? 1 : a, b, 0) })
        a = e
    }
    for (let m of md.matchAll(/\r\n|\n|\r/g)) {
        add(m.index, m.index + m[0].length)
    }
    if (a < md.length) {
        add(md.length, md.length)
    }
    return ls
}


//readFence, 位置p(欄位w)起為圍欄者回{ c, n, w, bOpen, bClose, nMax }(記號、個數、欄位、可否為起始、可否為結束、見readFences), 否則回null
function readFence(md, p, b, w) {
    let c = md[p]
    if (p >= b || (c !== '`' && c !== '~')) {
        return null
    }
    let q = p
    while (q < b && md[q] === c) {
        q++
    }
    if (q - p < 3) {
        return null
    }
    let bOpen = c === '~' || !md.slice(q, b).includes('`')
    let bClose = readIndent(md, q, b, 0).p === b
    return { c, n: q - p, w, bOpen, bClose, nMax: 0 }
}


//isClose, 該行之圍欄g可否結束圍欄f, w0為f所在清單項之內容之起始欄位, 不在清單項內者為0
function isClose(g, f, w0) {
    return g !== null && g.bClose && g.w >= w0 && g.w <= w0 + 3 && g.c === f.c && g.n >= f.n
}


//readFences, 各行之圍欄; 起始者之nMax為其後同記號之可結束者之最大個數, 故有沒有關閉不必逐一往後找
function readFences(md, ls) {
    let fens = ls.map(({ p, b, w }) => readFence(md, p, b, w))
    let kp = { '`': 0, '~': 0 }
    for (let k = fens.length - 1; k >= 0; k--) {
        let f = fens[k]
        if (f !== null) {
            f.nMax = kp[f.c]
            if (f.bClose && f.w <= 3) {
                kp[f.c] = Math.max(kp[f.c], f.n)
            }
        }
    }
    return fens
}


//isBreak, 位置p至b是否為分隔線: 同一記號(-、*、_)3個以上, 其間與其後只有空白
function isBreak(md, p, b) {
    let c = md[p]
    let n = 0
    for (let q = p; q < b; q++) {
        if (md[q] === c) {
            n++
        }
        else if (!isSp(md[q])) {
            return false
        }
    }
    return n >= 3 && '-*_'.includes(c)
}


//isUnderline, 位置p至b是否為底線式標題之底線: 連續之=或-, 其後只有空白
function isUnderline(md, p, b) {
    let c = md[p]
    let q = p
    while (q < b && md[q] === c) {
        q++
    }
    return '=-'.includes(c) && readIndent(md, q, b, 0).p === b
}


//readItem, 該行(縮排至多3格)以清單記號起首者回{ p, w, w0, bCut, bText }(記號之後之內容之位置與欄位、該項內容之起始欄位、可否緊接於段落之下、內容是否可能為段落之文字), 否則回null; 記號為-、+、*, 或至多9位數字加.或), 其後為空白或行尾
function readItem(md, { p, b, w }) {
    if (w > 3) {
        return null
    }
    let q = p
    while (q < b && q - p < 9 && md[q] >= '0' && md[q] <= '9') {
        q++
    }
    if (q >= b || !(q > p ? '.)' : '-+*').includes(md[q])) {
        return null
    }
    let wm = w + q + 1 - p
    let r = readIndent(md, q + 1, b, wm)
    if (r.p < b && r.w === wm) {
        return null
    }
    let bPlain = r.p === b || r.w > wm + 4 //沒有內容, 或其內容為縮排之程式碼
    return {
        ...r,
        w0: bPlain ? wm + 1 : r.w,
        bCut: r.p < b && (q === p || Number(md.slice(p, q)) === 1),
        bText: !bPlain && readHead(md, { p: r.p, b, w: 0 }) === null && !isBreak(md, r.p, b),
    }
}


//readHead, 該行為標題者回{ level, title }, 否則回null
function readHead(md, { p, b, w }) {
    if (w > 3) {
        return null
    }
    let q = p
    while (q < b && q - p < 7 && md[q] === '#') {
        q++
    }
    let level = q - p
    if (level < 1 || level > 6 || (q < b && !isSp(md[q]))) {
        return null
    }

    //t, 標題之結尾, 去尾端空白, 再去其前有空白之結尾#
    let t = b
    while (t > q && isSp(md[t - 1])) {
        t--
    }
    let u = t
    while (u > q && md[u - 1] === '#') {
        u--
    }
    if (u > q && isSp(md[u - 1])) {
        t = u
    }

    //q, t, 去前後空白: 只去半形空格與Tab(同CommonMark), 全形空格等其他空白為標題之文字
    while (q < t && isSp(md[q])) {
        q++
    }
    while (t > q && isSp(md[t - 1])) {
        t--
    }

    return { level, title: md.slice(q, t) }
}


/**
 * 依標題把markdown文字切成依序相接之各節
 *
 * 各節之text依序相接即為原文，要刪除或替換某一節者，篩選或改寫後再接回即可。本函數只負責切開，不改寫內容
 *
 * ①標題：行首(可有至多3個半形空格)之1至6個#，其後為半形空格、Tab或行尾；結尾之#(其前有空白)不計入標題文字；標題文字只去掉前後之半形空格與Tab，全形空格等保留(同CommonMark)。底線式標題(次行為===或---)不支援
 * ②只在第opt.level級以內之標題切開，更深之標題留在該節之內文；各節依序分割，不含下層之另一節
 * ③程式碼區塊(3個以上之反引號或~)內之#不算標題，起始於清單記號同一行者(如減號與空格之後即為反引號)亦同
 * ④沒有關閉之程式碼區塊不當成區塊，其後之標題照樣切開。此點與CommonMark(延伸至文件結尾)不同：少一個結尾圍欄時，後面各節仍找得到。起始於清單記號同一行者，至該清單項結束為止(同CommonMark)
 * ⑤第一個標題之前之內容為level 0之節，標題為空字串；沒有內容者無此節。檔頭(以---包住之設定)不解析，視為一般內容
 * ⑥換行為\n、\r\n、單獨之\r；文件開頭之BOM不影響第一行之判定
 *
 * 逐行判定，不解析引用與HTML，清單只用於判定③之程式碼區塊(只認一層記號，其前至多3個半形空格)：引用與清單記號同一行內之標題(如> # x)不算；清單項內縮排至多3格之標題，HTML註解內與檔頭內以#加空白起首之行都算
 *
 * 已知限制(與CommonMark判定不同)：
 * ①號碼不是1之清單項，其前至上一個空行為止之間有表格、引用、HTML或二層以上之清單者，可能判錯是否為清單項；該項以程式碼區塊起首時，區塊內之#可能算成標題，其後之標題可能漏掉。於該項之前留一個空行即可避免
 * ②清單項內之程式碼區塊沒有結尾，而該項不是以程式碼區塊起首者，不以該項之結束為界，會與其後之圍欄配對，其間之標題會漏掉
 * ③清單項內之程式碼區塊，其起始與結尾圍欄之縮排都自行首起算、以至多3格為限(起始於清單記號同一行者除外)，超過者(如號碼為二位數之項，其內容縮排4格)不視為圍欄：區塊內之#可能算成標題，其後之標題可能漏掉
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/mdGetSections.test.mjs Github}
 * @memberOf wsemi
 * @param {String} md 輸入markdown文字，非字串或空字串者回傳空陣列
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer|String} [opt.level=2] 輸入切到第幾級標題，為1至6之整數(數字字串亦可)，非預期之輸入用預設，預設2
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵非預期時輸出警告布林值，預設false
 * @param {Function} [opt.funLog=null] 輸入接收警告之函數，未給則用console.warn，預設null
 * @returns {Array} 回傳各節之陣列，每節為{ level, title, text, body, start, end }：標題級數、標題文字(原文，不轉換其內之語法)、該節全文、去掉標題行之內文、該節於原文之起訖位置(字串索引，不含end)
 * @example
 *
 * let md = '前言\n\n## 甲\n文\n### 乙\nx\n## 丙\n'
 *
 * console.log(mdGetSections(md))
 * // => [
 * //     { level: 0, title: '', text: '前言\n\n', body: '前言\n\n', start: 0, end: 4 },
 * //     { level: 2, title: '甲', text: '## 甲\n文\n### 乙\nx\n', body: '文\n### 乙\nx\n', start: 4, end: 19 },
 * //     { level: 2, title: '丙', text: '## 丙\n', body: '', start: 19, end: 24 }
 * // ]
 *
 * console.log(mdGetSections(md, { level: 3 }).map((s) => s.title))
 * // => [ '', '甲', '乙', '丙' ]
 *
 * console.log(mdGetSections(md).filter((s) => s.title !== '甲').map((s) => s.text).join(''))
 * // => 前言
 * //
 * //    ## 丙
 * //
 *
 * console.log(mdGetSections('```\n# x\n```\n').length)
 * // => 1
 *
 */
function mdGetSections(md, opt = {}) {

    //level
    let rd = getOptReader('wsemi mdGetSections', opt, { keys: ['level'] })
    let level = rd.int('level', 2, { use: 'count', min: 1, max: 6 }, 'an integer from 1 to 6')

    //check
    if (typeof md !== 'string' || md === '') {
        return []
    }

    //ls, fens, 各行與其圍欄
    let ls = cutLines(md)
    let fens = readFences(md, ls)

    //hs, 各節之起點, 先放第一個標題之前之內容
    let hs = [{ level: 0, title: '', start: 0, iBody: 0 }]
    let items = [{ w0: 0, k1: ls.length, bFence: true }] //全文與所在之各層清單項: 內容之起始欄位、結束行(不含)、記號同一行有無圍欄; 只認縮排至多3格之記號, 故至多二層
    let wPara = -1 //前一行可能為段落之文字者, 該段落之起始欄位, 否則為-1
    for (let k = 0; k < ls.length; k++) {
        let l = ls[k]
        if (l.p === l.b) {
            wPara = -1
            continue
        }
        items = items.filter((v) => k < v.k1)

        //分隔線, 與緊接於段落之下之底線(底線式標題): 段落至此結束; 縮排自所在清單項之內容起算, 至多3格
        let bSame = wPara >= 0 && l.w >= wPara //與該段落在同一清單項內
        let wIn = bSame ? wPara : items[items.length - 1].w0
        if (l.w <= wIn + 3 && (isBreak(md, l.p, l.b) || (bSame && isUnderline(md, l.p, l.b)))) {
            wPara = -1
            continue
        }

        //清單記號起首之行; 緊接於段落之下而不能另起清單者(號碼不是1、沒有內容)為段落之文字
        let f = fens[k]
        let t = readItem(md, l)
        if (t !== null && (t.bCut || wPara < 0 || l.w < wPara)) {
            f = readFence(md, t.p, l.b, t.w)
            if (f !== null && (!f.bOpen || f.w > t.w0 + 3)) {
                f = null
            }
            let k1 = k + 1
            while (k1 < ls.length && (ls[k1].p === ls[k1].b || ls[k1].w >= t.w0)) {
                k1++
            }
            items.push({ w0: t.w0, k1, bFence: f !== null })
            wPara = t.bText ? t.w0 : -1
        }
        else if (wPara < 0 && l.w <= wIn + 3) { //縮排更多者為縮排之程式碼, 不是段落
            wPara = wIn
        }

        //圍欄, 有關閉者移至其後第一個可關閉之行; 記號同一行有圍欄之清單項, 其內者至該項結束為止
        if (f !== null) {
            let { w0, k1 } = items.filter((v) => v.bFence).pop()
            if (f.bOpen && f.w <= w0 + 3 && (w0 > 0 || f.nMax >= f.n)) {
                do {
                    k++
                } while (k < k1 && !isClose(fens[k], f, w0))
                k = Math.min(k, k1 - 1)
                wPara = -1
            }
            continue
        }

        let h = readHead(md, l)
        if (h !== null) {
            wPara = -1
            if (h.level <= level) {
                hs.push({ ...h, start: l.a, iBody: l.e })
            }
        }
    }

    //各節
    let rs = hs.map((h, i) => {
        let end = i + 1 < hs.length ? hs[i + 1].start : md.length
        return { level: h.level, title: h.title, text: md.slice(h.start, end), body: md.slice(h.iBody, end), start: h.start, end }
    })
    return rs[0].end === 0 ? rs.slice(1) : rs
}


export default mdGetSections
