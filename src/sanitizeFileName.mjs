import isFileName from './isFileName.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import isWinDevName from './_winDevName.mjs'
import utf8Len from './_utf8Len.mjs'
import eachGrapheme from './_graphemes.mjs'


//reBad, Windows檔名不允許之字元(同isFileName之Windows字元集; 分隔字元已於取最末段時切除), 另含DEL(U+007F; 控制字元, isFileName不在此限)
// eslint-disable-next-line no-control-regex
let reBad = /[<>:"|?*\u0000-\u001F\u007F]/g


//reLone, 孤立之代理碼元: 帶u旗標時成對者為單一碼位, 不會被此範圍命中
let reLone = /[\u{d800}-\u{dfff}]/gu


//okDef, opt.def須為空字串(呼叫端以空字串表示沒有可用之檔名)或本身即符合清洗結果之不變式(含不帶DEL)
function okDef(v) {
    return v === '' || (typeof v === 'string' && !v.includes('\u{7f}') && isFileName(v, { platform: 'win32', win32Strict: true }))
}


//lastSeg, 最末之有效段: 以'/'與反斜線切分, 自後往前略過空段、'.'與'..', 皆無者回空字串(單趟由後往前掃描, 不切出全部段)
function lastSeg(s) {
    let j = s.length
    while (j > 0) {
        let i = j
        while (i > 0 && s[i - 1] !== '/' && s[i - 1] !== '\\') {
            i--
        }
        let seg = s.slice(i, j)
        if (seg !== '' && seg !== '.' && seg !== '..') {
            return seg
        }
        j = i - 1
    }
    return ''
}


//stripTail, 去尾端之點與半形空格(以迴圈: 正則/[. ]+$/對大量空格後接其他字元之名稱為平方時間)
function stripTail(s) {
    let n = s.length
    while (n > 0 && (s[n - 1] === '.' || s[n - 1] === ' ')) {
        n--
    }
    return s.slice(0, n)
}


//cpLen, 碼位數
function cpLen(s) {
    let n = 0
    for (let c of s) { // eslint-disable-line no-unused-vars
        n++
    }
    return n
}


//takeHead, 由開頭逐字(grapheme)取至碼位數與位元組數皆不超過上限為止, 第一個字即超過者為空字串
function takeHead(s, nCp, nByte) {
    let r = ''
    eachGrapheme(s, (g) => {
        nCp -= cpLen(g)
        nByte -= utf8Len(g)
        if (nCp < 0 || nByte < 0) {
            return false
        }
        r += g
    })
    return r
}


//cutTo, 碼位數超過nCp或UTF-8位元組數超過nByte者截至兩者皆符合(不限者為Infinity), 以字(grapheme)為單位, 保留副檔名(最後一個點起); 副檔名已達任一上限, 或保留後連一個字都放不下者, 不保留而直接截
function cutTo(s, nCp, nByte) {
    if (cpLen(s) <= nCp && utf8Len(s) <= nByte) {
        return s
    }
    let k = s.lastIndexOf('.')
    if (k > 0) {
        let ext = s.slice(k)
        let head = takeHead(s.slice(0, k), nCp - cpLen(ext), nByte - utf8Len(ext))
        if (head !== '') {
            return head + ext
        }
    }
    return takeHead(s, nCp, nByte)
}


/**
 * 任意字串轉為可用之單一檔名(路徑之一段，非路徑)
 *
 * 用於把外部來源之名稱(上傳檔名、遠端回傳之檔名、標題等)存為檔案之前。回傳值必為非空字串，且isFileName(回傳值, { platform: 'win32', win32Strict: true })為true(固定套Windows之嚴格規則而不依執行平台)，故只指向基準資料夾內之一個項目；惟opt.def給空字串者，沒有可用之名稱時回傳空字串，由呼叫端判斷
 *
 * 依序：
 * ①name非原始字串(含String包裝物件)回傳def
 * ②取最末有效段：以'/'與'\'切分(不分平台)，自最後一段往前略過空段、'.'與'..'，如'../a/b.docx'為'b.docx'、'a/b/'為'b'、'a/..'為'a'；'/'、'..'、'./..'沒有有效段，為空字串
 * ③< > : " | ? *、控制字元(U+0000~U+001F與DEL之U+007F)與孤立之代理碼元(未成對之U+D800~U+DFFF)各換成'_'(一字換一字)
 * ④去尾端之點與半形空格(U+0020)，故'...'為空字串
 * ⑤結果為空字串者回傳def
 * ⑥Windows保留裝置名(CON、PRN、AUX、NUL、CONIN$、CONOUT$、COM0~COM9、LPT0~LPT9與上標數字者，大小寫不分，含加副檔名與主檔名尾端帶空格者)前加'_'
 * ⑦opt.maxLength(碼位數)、opt.maxBytes(UTF-8位元組數)有給且超過時截至兩者皆不超過，以使用者所見之一個字(grapheme)為單位而不切開組合字元、表情序列與代理字元對，保留副檔名(最後一個點起之部分；副檔名已達任一上限，或保留後連一個字都放不下者，不保留而直接截；第一個字即超過上限者為空字串)；截後再依④去尾端之點與空格(為空字串者回傳def)，截後成為保留裝置名者前加'_'再截一次，故回傳值之碼位數不超過maxLength、位元組數不超過maxBytes(回傳def者除外)
 *
 * 不處理：C1控制字元(U+0080~U+009F)與雙向控制等Unicode格式字元照原樣；未給opt.maxLength與opt.maxBytes不截斷。Linux與macOS之多數檔案系統上限為255個UTF-8位元組(一個中文字為3個位元組)，Windows為255個UTF-16碼元，跨平台使用者給opt.maxBytes至多255即兩者皆符合(碼元數不多於位元組數)
 * 字之切分用Intl.Segmenter，沒有此功能之環境(較舊之瀏覽器)以碼位為單位(不切開代理字元對，組合字元與表情序列可能被切開)；切分規則依執行環境之Unicode版本，新近收錄之表情序列於不同版本可能截在不同處
 * 不同之輸入可能得同一結果(如'a:b'與'a_b')，不保證唯一
 * 永不拋錯：opt非一般物件或其鍵讀取拋錯者視為未給
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/sanitizeFileName.test.mjs Github}
 * @memberOf wsemi
 * @param {*} name 輸入名稱，非原始字串回傳def
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.def='unknown'] 輸入無可用名稱時之回傳值字串，須為空字串或本身即為可用之單一檔名(如不可為'a/b'、'CON'、含控制字元者)，否則視為未給，不經清洗與截斷，預設'unknown'
 * @param {Integer|String} [opt.maxLength=null] 輸入最大碼位數，須為正整數(數字字串亦可)，未給或非預期之輸入不限，預設null
 * @param {Integer|String} [opt.maxBytes=null] 輸入最大UTF-8位元組數，須為正整數(數字字串亦可)，與opt.maxLength並用時兩者皆須滿足，未給或非預期之輸入不限，預設null
 * @returns {String} 回傳單一檔名字串，opt.def為空字串而沒有可用之名稱時回傳空字串
 * @example
 *
 * console.log(sanitizeFileName('../a/b.docx'))
 * // => b.docx
 *
 * console.log(sanitizeFileName('a/b/'))
 * // => b
 *
 * console.log(sanitizeFileName('a:b*c?.txt'))
 * // => a_b_c_.txt
 *
 * console.log(sanitizeFileName('end. '))
 * // => end
 *
 * console.log(sanitizeFileName('CON'))
 * // => _CON
 *
 * console.log(sanitizeFileName('NUL .txt'))
 * // => _NUL .txt
 *
 * console.log(sanitizeFileName('..'))
 * // => unknown
 *
 * console.log(sanitizeFileName('', { def: 'noname' }))
 * // => noname
 *
 * console.log(sanitizeFileName('..', { def: '' }) === '')
 * // => true
 *
 * console.log(sanitizeFileName('abcdefghij.docx', { maxLength: 8 }))
 * // => abc.docx
 *
 * console.log(sanitizeFileName('CONSOLE.txt', { maxLength: 7 }))
 * // => _CO.txt
 *
 * console.log(sanitizeFileName('會議紀錄.docx', { maxBytes: 12 }))
 * // => 會議.docx
 *
 */
function sanitizeFileName(name, opt = {}) {

    //rd
    let rd = getOptReader('wsemi sanitizeFileName', opt, { keys: ['def', 'maxLength', 'maxBytes'] })
    let def = rd('def', 'unknown', okDef, 'a file name', '\'unknown\'')
    let maxLength = rd.int('maxLength', null, { use: 'count', min: 1 }, 'a positive integer')
    let maxBytes = rd.int('maxBytes', null, { use: 'count', min: 1 }, 'a positive integer')

    //check
    if (typeof name !== 'string') {
        return def
    }

    //s, 最末有效段 → 替換 → 去尾端之點與空格
    let s = stripTail(lastSeg(name).replace(reBad, '_').replace(reLone, '_'))
    if (s === '') {
        return def
    }
    if (isWinDevName(s)) {
        s = `_${s}`
    }
    if (maxLength === null && maxBytes === null) {
        return s
    }
    let nCp = maxLength === null ? Infinity : maxLength
    let nByte = maxBytes === null ? Infinity : maxBytes

    //截斷後仍須符合不變式
    let t = stripTail(cutTo(s, nCp, nByte))
    if (t === '') {
        return def
    }
    if (isWinDevName(t)) {
        t = stripTail(cutTo(`_${t}`, nCp, nByte)) //以'_'起首, 不為空字串亦不為裝置名
    }

    return t
}


export default sanitizeFileName
