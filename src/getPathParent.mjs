import isestr from './isestr.mjs'
import getClearPathName from './getClearPathName.mjs'
import getFileName from './getFileName.mjs'
import strdelright from './strdelright.mjs'


/**
 * 由檔案或資料夾位置取得所在資料夾位置
 *
 * 純字串推導，'/'與'\'皆視為分隔字元(清理規則見getClearPathName)，與執行平台無關(POSIX之檔名可含'\'，本函數會自該處分段，只需處理檔名者勿用本函數)；UNC路徑保留前置之兩個反斜線，推至共用根目錄('\\server\share\')為止；fs寫入類函數建立上層資料夾不使用本函數(依平台之dirname語意)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getPathParent.test.mjs Github}
 * @memberOf wsemi
 * @param {string} str 輸入檔案位置字串
 * @returns {string} 檔案名稱
 * @example
 *
 * let c
 *
 * c = 'C:\\temp\\myfile.html'
 * console.log(getPathParent(c))
 * // => C:\\temp
 *
 * c = 'C:\\temp\\myfile.txt.html'
 * console.log(getPathParent(c))
 * // => C:\\temp
 *
 * c = 'C:\\temp\\myfile'
 * console.log(getPathParent(c))
 * // => C:\\temp
 *
 * c = 'C:\\temp\\\\temp\\\\myfile.txt.html'
 * console.log(getPathParent(c))
 * // => C:\\temp\\temp
 *
 * c = 'C:\\temp\\'
 * console.log(getPathParent(c))
 * // => C:\\
 *
 * c = 'C:\\temp'
 * console.log(getPathParent(c))
 * // => C:\\
 *
 * c = 'C:\\'
 * console.log(getPathParent(c))
 * // => C:\\
 *
 * c = 'C:'
 * console.log(getPathParent(c))
 * // => C:\\
 *
 * c = '/tmp/myfile.html'
 * console.log(getPathParent(c))
 * // => /tmp
 *
 * c = '/tmp/myfile.txt.html'
 * console.log(getPathParent(c))
 * // => /tmp
 *
 * c = '/tmp/myfile'
 * console.log(getPathParent(c))
 * // => /tmp
 *
 * c = '//tmp////tmp//myfile.txt.html'
 * console.log(getPathParent(c))
 * // => /tmp/tmp
 *
 * c = '/tmp/'
 * console.log(getPathParent(c))
 * // => /
 *
 * c = '/tmp'
 * console.log(getPathParent(c))
 * // => /
 *
 * c = '/'
 * console.log(getPathParent(c))
 * // => /
 *
 * c = '\\\\srv\\share\\temp\\myfile.html'
 * console.log(getPathParent(c))
 * // => \\\\srv\\share\\temp
 *
 * c = '\\\\srv\\share\\temp'
 * console.log(getPathParent(c))
 * // => \\\\srv\\share\\
 *
 * c = 'C:/temp'
 * console.log(getPathParent(c))
 * // => C:/
 *
 * c = '/foo/bar/baz/asdf/quux.html'
 * console.log(getPathParent(c))
 * // => /foo/bar/baz/asdf
 *
 * c = '/foo/bar/baz/asdf/quux.txt.html'
 * console.log(getPathParent(c))
 * // => /foo/bar/baz/asdf
 *
 * c = '/foo/bar/baz/asdf/quux'
 * console.log(getPathParent(c))
 * // => /foo/bar/baz/asdf
 *
 * c = ''
 * console.log(getPathParent(c))
 * // => [empty string]
 *
 */
function getPathParent(str) {

    //check
    if (!isestr(str)) {
        return ''
    }

    //getClearPathName
    let o = getClearPathName(str)

    //check
    if (o.isRoot) {
        return o.path
    }

    //use path
    str = o.path

    //getFileName
    let name = getFileName(str)

    //check
    if (!isestr(name)) {
        return str
    }

    //strdelright
    //let n = size(name)
    let n = name.length
    str = strdelright(str, n)

    //getClearPathName
    let p = getClearPathName(str)

    //check
    if (p.isRoot) {
        return p.path
    }

    //use path
    let r = p.path

    return r
}


export default getPathParent
