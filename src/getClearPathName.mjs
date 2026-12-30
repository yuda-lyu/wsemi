import isestr from './isestr.mjs'
import strright from './strright.mjs'
import getOptReader from './_getOptReaderBase.mjs'


//collapse, 收合重複之分隔字元
function collapse(str) {
    while (str.indexOf('\\\\') >= 0) {
        str = str.replace('\\\\', '\\')
    }
    while (str.indexOf('//') >= 0) {
        str = str.replace('//', '/')
    }
    return str
}


//trimTail, 去除尾端之全部分隔字元(含混用), 逐字元處理(長串分隔字元不回溯)
function trimTail(str) {
    let i = str.length
    while (i > 0 && (str[i - 1] === '/' || str[i - 1] === '\\')) {
        i--
    }
    return str.slice(0, i)
}


//clearUnc, UNC路徑(以兩個反斜線起首, 含\\?\與\\.\裝置路徑): 保留前置之兩個反斜線; 只有server或server與share(\\?\UNC\則含其後之server與share)者為根目錄, 根目錄以反斜線結尾
function clearUnc(str) {
    let r = trimTail(collapse(str.replace(/^[\\/]+/, '')))
    let comps = r.split(/[\\/]/).filter((v) => v !== '')
    let nRoot = (comps[0] === '?' && /^unc$/i.test(comps[1] || '')) ? 4 : 2
    if (comps.length <= nRoot) {
        return {
            path: r === '' ? '\\\\' : `\\\\${r}\\`,
            isRoot: true,
        }
    }
    return {
        path: `\\\\${r}`,
        isRoot: false,
    }
}


/**
 * 清理檔案或資料夾位置
 *
 * 收合重複之分隔字元('/'與'\'皆視為分隔字元)並去除尾端分隔字元；根目錄保留分隔字元('/'、'\'、'C:\'、'C:/'；'C:'補為'C:\')。以兩個反斜線起首之UNC路徑保留前置之兩個反斜線，只有server或server與share者為根目錄並以反斜線結尾(如'\\srv\share\')；以'//'起首者仍視為一般路徑而收合
 *
 * 與執行平台無關: POSIX之檔名可含'\'(如'a\b.txt'為單一檔名)，本函數視為分隔字元(收合、去尾端)，只需處理檔名者勿用本函數
 *
 * 輸出之分隔字元預設照輸入；opt.sep為'/'時把輸出之全部反斜線改為'/'(清理規則與isRoot判定不變，UNC變為'//server/share…'；以'/'分隔之結果再次清理時'//'起首會依一般路徑收合)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getClearPathName.test.mjs Github}
 * @memberOf wsemi
 * @param {string} str 輸入檔案或資料夾位置字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}(只讀一般物件之自有屬性)
 * @param {String} [opt.sep=null] 輸入輸出之分隔字元，只收'/'(反斜線改為'/')，其他值視為未給(維持原分隔字元)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.sep非預期時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {Object} 回傳物件{ path, isRoot }，path為清理後檔案或資料夾位置字串，isRoot為是否為根目錄之布林值；str非有效字串(含空字串、String包裝物件等非原始字串)時回傳{ path: '', isRoot: false }
 * @example
 *
 * let c
 *
 * c = 'C:\\temp\\myfile.html'
 * console.log(getClearPathName(c))
 * // => { path: 'C:\\temp\\myfile.html', isRoot: false }
 *
 * c = 'C:\\temp\\myfile.txt.html'
 * console.log(getClearPathName(c))
 * // => { path: 'C:\\temp\\myfile.txt.html', isRoot: false }
 *
 * c = 'C:\\temp\\\\temp\\\\myfile.txt.html'
 * console.log(getClearPathName(c))
 * // => { path: 'C:\\temp\\temp\\myfile.txt.html', isRoot: false }
 *
 * c = 'C:\\temp\\'
 * console.log(getClearPathName(c))
 * // => { path: 'C:\\temp', isRoot: false }
 *
 * c = 'C:\\temp'
 * console.log(getClearPathName(c))
 * // => { path: 'C:\\temp', isRoot: false }
 *
 * c = 'C:\\'
 * console.log(getClearPathName(c))
 * // => { path: 'C:\\', isRoot: true }
 *
 * c = 'C:'
 * console.log(getClearPathName(c))
 * // => { path: 'C:\\', isRoot: true }
 *
 * c = '/tmp/myfile.html'
 * console.log(getClearPathName(c))
 * // => { path: '/tmp/myfile.html', isRoot: false }
 *
 * c = '/tmp/myfile.txt.html'
 * console.log(getClearPathName(c))
 * // => { path: '/tmp/myfile.txt.html', isRoot: false }
 *
 * c = '//tmp////tmp//myfile.txt.html'
 * console.log(getClearPathName(c))
 * // => { path: '/tmp/tmp/myfile.txt.html', isRoot: false }
 *
 * c = '/tmp/'
 * console.log(getClearPathName(c))
 * // => { path: '/tmp', isRoot: false }
 *
 * c = '/tmp'
 * console.log(getClearPathName(c))
 * // => { path: '/tmp', isRoot: false }
 *
 * c = '/'
 * console.log(getClearPathName(c))
 * // => { path: '/', isRoot: true }
 *
 * c = 'C:/'
 * console.log(getClearPathName(c))
 * // => { path: 'C:/', isRoot: true }
 *
 * c = '\\\\srv\\share\\temp\\'
 * console.log(getClearPathName(c))
 * // => { path: '\\\\srv\\share\\temp', isRoot: false }
 *
 * c = '\\\\srv\\share'
 * console.log(getClearPathName(c))
 * // => { path: '\\\\srv\\share\\', isRoot: true }
 *
 * c = '/foo/bar/baz/asdf/quux.html'
 * console.log(getClearPathName(c))
 * // => { path: '/foo/bar/baz/asdf/quux.html', isRoot: false }
 *
 * c = '/foo/bar/baz/asdf/quux.txt.html'
 * console.log(getClearPathName(c))
 * // => { path: '/foo/bar/baz/asdf/quux.txt.html', isRoot: false }
 *
 * c = ''
 * console.log(getClearPathName(c))
 * // => { path: '', isRoot: false }
 *
 * c = 'C:\\temp\\\\a\\b.txt'
 * console.log(getClearPathName(c, { sep: '/' }))
 * // => { path: 'C:/temp/a/b.txt', isRoot: false }
 *
 * c = 'C:'
 * console.log(getClearPathName(c, { sep: '/' }))
 * // => { path: 'C:/', isRoot: true }
 *
 */
function getClearPathName(str, opt) {

    //r, 依既有規則清理
    let r = clear(str)

    //sep(排程第895項B17): '/'時把輸出之全部反斜線改為'/'; 非預期(含Array.map傳入之索引)視為未給, 維持原分隔字元
    let rd = getOptReader('wsemi getClearPathName', opt)
    if (rd('sep', null, (v) => v === '/', '\'/\'', 'null') === '/') {
        return { path: r.path.replace(/\\/g, '/'), isRoot: r.isRoot }
    }

    return r
}


//clear, 清理本體(不含opt.sep)
function clear(str) {

    //check
    if (!isestr(str)) {
        return {
            path: '',
            isRoot: false,
        }
    }

    //UNC
    if (str.startsWith('\\\\')) {
        return clearUnc(str)
    }

    //replace
    str = collapse(str)

    if (strright(str, 1) === ':') { //若為windows根目錄
        return {
            path: `${str}\\`,
            isRoot: true,
        }
    }

    //r, tail, 去除尾端之全部分隔字元(含混用)
    let r = trimTail(str)
    let tail = str.slice(r.length)
    if (tail === '') {
        return {
            path: str,
            isRoot: false,
        }
    }
    if (r === '') { //若為根目錄('/'或'\')
        return {
            path: tail[0],
            isRoot: true,
        }
    }
    if (/^[A-Za-z]:$/.test(r) || (tail === '\\' && strright(r, 1) === ':')) { //若為windows根目錄
        return {
            path: `${r}${tail[0]}`,
            isRoot: true,
        }
    }
    return {
        path: r,
        isRoot: false,
    }
}


export default getClearPathName
