import isFileName from './isFileName.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import isWinDevName from './_winDevName.mjs'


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


//cutTo, 超過n碼位者截至n碼位, 保留副檔名(最後一個點起); 副檔名之碼位數≥n時直接截
function cutTo(s, n) {
    let cps = Array.from(s)
    if (cps.length <= n) {
        return s
    }
    let k = cps.lastIndexOf('.')
    let ext = k < 0 ? [] : cps.slice(k)
    if (ext.length < n) {
        return cps.slice(0, n - ext.length).join('') + ext.join('')
    }
    return cps.slice(0, n).join('')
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
 * ⑦opt.maxLength有給且超過時截至maxLength個碼位，保留副檔名(最後一個點起之部分；其碼位數≥maxLength時不保留而直接截)；截後再依④去尾端之點與空格(為空字串者回傳def)，截後成為保留裝置名者前加'_'再截一次，故回傳值之碼位數不超過maxLength(回傳def者除外)。以碼位為界不拆代理對，組合字元與表情序列可能被拆開
 *
 * 不處理：C1控制字元(U+0080~U+009F)與雙向控制等Unicode格式字元照原樣；各檔案系統之長度上限多以位元組或UTF-16碼元計，未給maxLength不截斷
 * 不同之輸入可能得同一結果(如'a:b'與'a_b')，不保證唯一
 * 永不拋錯：opt非一般物件或其鍵讀取拋錯者視為未給
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/sanitizeFileName.test.mjs Github}
 * @memberOf wsemi
 * @param {*} name 輸入名稱，非原始字串回傳def
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.def='unknown'] 輸入無可用名稱時之回傳值字串，須為空字串或本身即為可用之單一檔名(如不可為'a/b'、'CON'、含控制字元者)，否則視為未給，不經清洗與截斷，預設'unknown'
 * @param {Integer|String} [opt.maxLength=null] 輸入最大碼位數，須為正整數(數字字串亦可)，未給或非預期之輸入不截斷，預設null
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
 */
function sanitizeFileName(name, opt = {}) {

    //rd
    let rd = getOptReader('wsemi sanitizeFileName', opt, { keys: ['def', 'maxLength'] })
    let def = rd('def', 'unknown', okDef, 'a file name', '\'unknown\'')
    let maxLength = rd.int('maxLength', null, { use: 'count', min: 1 }, 'a positive integer')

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
    if (maxLength === null) {
        return s
    }

    //截斷後仍須符合不變式
    let t = stripTail(cutTo(s, maxLength))
    if (t === '') {
        return def
    }
    if (isWinDevName(t)) {
        t = stripTail(cutTo(`_${t}`, maxLength)) //以'_'起首, 不為空字串亦不為裝置名
    }

    return t
}


export default sanitizeFileName
