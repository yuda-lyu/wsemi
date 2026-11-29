import get from 'lodash-es/get.js'


//reDev, Windows之保留裝置名(大小寫不分; 含COM0、LPT0與上標數字¹²³、CONIN$、CONOUT$): 比對名稱第一個點之前、去尾端空白後之部分, 故'nul.txt'、'CON .x'亦屬之
let reDev = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9\xB9\xB2\xB3]|lpt[0-9\xB9\xB2\xB3])$/i


//reWin, Windows檔名不允許之字元: < > : " | ? * 與控制字元(0x00~0x1F); 分隔字元另判
// eslint-disable-next-line no-control-regex
let reWin = /[<>:"|?*\u0000-\u001F]/


//toName, 字串原樣; 有限數字與bigint字串化(主鍵值等以數字給名稱者); 其餘(含非有限數字、包裝物件、物件、null、undefined)為null
function toName(v) {
    if (typeof v === 'string') {
        return v
    }
    if (typeof v === 'number') {
        return Number.isFinite(v) ? String(v) : null
    }
    if (typeof v === 'bigint') {
        return String(v)
    }
    return null
}


/**
 * 判斷是否為可作為單一檔案或資料夾名稱(路徑之一段)之字串
 *
 * 用於把外部來源(遠端清單之項目名、主鍵值等)當成檔名或資料夾名使用之前，確認它只指向基準資料夾內之一個項目，不含分隔字元而跳到他層，亦不為'.'、'..'
 *
 * 基本規則(各平台皆同)：字串化後非空字串(字串原樣；有限數字與bigint以String轉字串；其餘型別一律false)，不為'.'與'..'(以'..'起首之一般名稱如'..a'、'...'可用)，不含'/'、反斜線與NUL字元(反斜線於非Windows雖為合法檔名字元，下游各層不保證把它當一般字元，故一律拒收)
 *
 * Windows規則(opt.platform為'win32')：另拒冒號(NTFS之資料流寫法，如'a:b'會寫到a之資料流而留下a)與Windows檔名不允許之字元(< > " | ? * 與控制字元0x01~0x1F)
 *
 * opt.win32Strict為true且為Windows規則時，另拒尾端為點或空白者(一般Win32程式會修剪而指向另一檔)與保留裝置名(CON、PRN、AUX、NUL、CONIN$、CONOUT$、COM0~COM9、LPT0~LPT9與上標數字者，大小寫不分，含加副檔名者如'nul.txt'、'CON .x')；Node(本機Node 24實測)對此類名稱照字面處理而不轉到他檔或裝置，故預設不拒(供只以Node操作之情形)，要給其他程式開啟之檔名(如下載後之檔)時再開啟
 *
 * 不檢查長度上限(各檔案系統不同，由實際建立時回報)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isFileName.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.platform] 輸入平台字串，恰為'win32'時套用Windows規則，其他字串(如'linux'、'darwin')只套用基本規則；未給或非字串時依執行環境之process.platform，取不到process(如瀏覽器)時套用Windows規則(較嚴者)
 * @param {Boolean} [opt.win32Strict=false] 輸入Windows規則下是否另拒尾端點或空白與保留裝置名，須為true才生效，預設false
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isFileName('abc.txt', { platform: 'win32' }))
 * // => true
 *
 * console.log(isFileName('..a', { platform: 'linux' }))
 * // => true
 *
 * console.log(isFileName('..', { platform: 'linux' }))
 * // => false
 *
 * console.log(isFileName('../x', { platform: 'linux' }))
 * // => false
 *
 * console.log(isFileName('a\\b', { platform: 'linux' }))
 * // => false
 *
 * console.log(isFileName('a:b', { platform: 'linux' }))
 * // => true
 *
 * console.log(isFileName('a:b', { platform: 'win32' }))
 * // => false
 *
 * console.log(isFileName('nul.txt', { platform: 'win32' }))
 * // => true
 *
 * console.log(isFileName('nul.txt', { platform: 'win32', win32Strict: true }))
 * // => false
 *
 * console.log(isFileName(123))
 * // => true
 *
 */
function isFileName(v, opt = {}) {

    //name
    let name = toName(v)
    if (name === null || name === '' || name === '.' || name === '..') {
        return false
    }

    //基本規則: 分隔字元與NUL
    if (name.includes('/') || name.includes('\\') || name.includes('\u0000')) {
        return false
    }

    //platform, strict, opt本身或其屬性不可讀時視為未給(判斷函數不拋錯)
    let platform = null
    let strict = false
    try {
        platform = get(opt, 'platform')
        strict = get(opt, 'win32Strict') === true
    }
    catch (err) {
        platform = null
        strict = false
    }
    if (typeof platform !== 'string') {
        let p = null
        try {
            p = get(globalThis, 'process.platform')
        }
        catch (err) {}
        platform = typeof p === 'string' ? p : 'win32' //取不到process者套用較嚴之Windows規則
    }
    if (platform !== 'win32') {
        return true
    }

    //Windows規則
    if (reWin.test(name)) {
        return false
    }
    if (strict) {
        if (/[. ]$/.test(name)) {
            return false
        }
        let stem = name.split('.')[0].replace(/ +$/, '')
        if (reDev.test(stem)) {
            return false
        }
    }

    return true
}


export default isFileName
