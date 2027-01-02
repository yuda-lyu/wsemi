import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import getOptReader from './_getOptReaderBase.mjs'


//reName, 套件名稱(可帶@範圍), 不分大小寫: 各段不以點或底線起首且不含路徑分隔字元, 故組成之路徑不會離開node_modules
let reName = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i


//isRootOf, 資料夾fd之package.json所載名稱是否為name; 不存在、讀不到、內容損壞、不是物件者皆為false
function isRootOf(fd, name) {
    try {
        let o = JSON.parse(fs.readFileSync(path.join(fd, 'package.json'), 'utf8').replace(/^\uFEFF/, ''))
        return o !== null && typeof o === 'object' && o.name === name
    }
    catch (err) {
        return false
    }
}


//findUp, 由from逐層往上找, 找不到回null; from為檔案者其下之路徑皆不存在, 自然由其所在資料夾找起, 故不必分辨種類
function findUp(from, name) {
    let fd = from
    for (;;) {
        if (isRootOf(fd, name)) {
            return fd
        }
        let fdSub = path.join(fd, 'node_modules', name)
        if (isRootOf(fdSub, name)) {
            return fdSub
        }
        let up = path.dirname(fd)
        if (up === fd) {
            return null
        }
        fd = up
    }
}


//toPath, opt.fdFrom轉為絕對路徑, 無效者回null: 收路徑與file:網址(import.meta.url), 其他網址(如打包後之http:)無從對應到資料夾
function toPath(v) {
    try {
        if (/^file:/i.test(v)) {
            return fileURLToPath(v)
        }
        return v === '' || v.includes('\u0000') || /^[a-z][a-z0-9+.-]+:\/\//i.test(v) ? null : path.resolve(v)
    }
    catch (err) {
        return null
    }
}


/**
 * 後端nodejs取得某套件之根資料夾，供套件尋找自己所附之檔案(如worker檔、範本、版本號)
 *
 * 由opt.fdFrom起逐層往上，每層依序看：該資料夾本身之package.json所載名稱是否為name，其次該資料夾之node_modules/name是否為該套件。到磁碟根仍找不到者，改由目前工作目錄再找一次。故下列情形皆找得到：直接使用原始碼、執行打包後之檔案(不論在第幾層)、被打包進其他專案而本套件仍安裝於該專案之node_modules、打包檔被搬離專案而由專案根執行。
 *
 * package.json不存在、內容損壞或名稱不符者略過，續往上找；名稱以package.json所載為準，資料夾名稱不算(以別名安裝者找不到)。只看檔案，不執行套件之程式，不檢查版本；同一套件有多份時取最先找到者。Yarn Plug'n'Play等不產生node_modules資料夾之安裝方式不適用。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsFindPkgRoot.test.mjs Github}
 * @memberOf wsemi
 * @param {String} name 輸入套件名稱字串，可帶範圍如'@scope/name'，非有效之套件名稱回傳null
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，預設{}
 * @param {String} [opt.fdFrom=null] 輸入開始尋找之位置字串，可為資料夾路徑、檔案路徑或file:網址(通常給import.meta.url)，相對路徑依目前工作目錄；未給或無效者只由目前工作目錄找起(opt.debug為true時對無效值輸出警告)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效，同一鍵於同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告之出口函數，未給則console.warn，預設null
 * @returns {String|Null} 回傳套件根資料夾之絕對路徑字串，找不到回傳null，不拋錯
 * @example
 * need test in nodejs.
 *
 * let fd = fsFindPkgRoot('wsemi', { fdFrom: import.meta.url })
 * console.log(fd)
 * // => 例如 D:\my-proj\node_modules\wsemi
 *
 * console.log(fsFindPkgRoot('not-installed', { fdFrom: import.meta.url }))
 * // => null
 *
 */
function fsFindPkgRoot(name, opt = {}) {
    if (typeof name !== 'string' || !reName.test(name)) {
        return null
    }
    let rd = getOptReader('fsFindPkgRoot', opt, { known: ['fdFrom'] })
    let fdFrom = rd('fdFrom', null, (v) => typeof v === 'string' && toPath(v) !== null, 'a folder path, a file path or a file: URL', 'the working directory')

    let r = fdFrom === null ? null : findUp(toPath(fdFrom), name)
    if (r !== null) {
        return r
    }
    try {
        return findUp(process.cwd(), name)
    }
    catch (err) { //工作目錄已被刪除(Linux)
        return null
    }
}


export default fsFindPkgRoot
