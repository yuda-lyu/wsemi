import isestr from './isestr.mjs'
import getClearPathName from './getClearPathName.mjs'


/**
 * 由檔案位置取得檔案名稱
 *
 * 純字串推導，'/'與'\'在所有平台皆視為分隔字元(清理規則見getClearPathName)；POSIX之檔名可含'\'(如'a\b.txt'為單一檔名)，本函數會自該處分段，只需處理檔名者勿用本函數
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getFileName.test.mjs Github}
 * @memberOf wsemi
 * @param {string} str 輸入檔案位置字串
 * @returns {string} 檔案名稱
 * @example
 *
 * let c
 *
 * c = 'C:\\temp\\myfile.html'
 * console.log(getFileName(c))
 * // => myfile.html
 *
 * c = 'C:\\temp\\myfile.txt.html'
 * console.log(getFileName(c))
 * // => myfile.txt.html
 *
 * c = 'C:\\temp\\myfile'
 * console.log(getFileName(c))
 * // => myfile
 *
 * c = 'C:\\temp\\\\temp\\\\myfile.txt.html'
 * console.log(getFileName(c))
 * // => myfile.txt.html
 *
 * c = 'C:\\temp\\'
 * console.log(getFileName(c))
 * // => temp
 *
 * c = 'C:\\temp'
 * console.log(getFileName(c))
 * // => temp
 *
 * c = 'C:\\'
 * console.log(getFileName(c))
 * // => C:\
 *
 * c = 'C:'
 * console.log(getFileName(c))
 * // => C:\
 *
 * c = '/tmp/myfile.html'
 * console.log(getFileName(c))
 * // => myfile.html
 *
 * c = '/tmp/myfile.txt.html'
 * console.log(getFileName(c))
 * // => myfile.txt.html
 *
 * c = '/tmp/myfile'
 * console.log(getFileName(c))
 * // => myfile
 *
 * c = '//tmp////tmp//myfile.txt.html'
 * console.log(getFileName(c))
 * // => myfile.txt.html
 *
 * c = '/tmp/'
 * console.log(getFileName(c))
 * // => tmp
 *
 * c = '/tmp'
 * console.log(getFileName(c))
 * // => tmp
 *
 * c = '/'
 * console.log(getFileName(c))
 * // => /
 *
 * c = '/foo/bar/baz/asdf/quux.html'
 * console.log(getFileName(c))
 * // => quux.html
 *
 * c = '/foo/bar/baz/asdf/quux.txt.html'
 * console.log(getFileName(c))
 * // => quux.txt.html
 *
 * c = '/foo/bar/baz/asdf/quux'
 * console.log(getFileName(c))
 * // => quux
 *
 * c = ''
 * console.log(getFileName(c))
 * // => [empty string]
 *
 */
function getFileName(str) {

    //check
    if (!isestr(str)) {
        return ''
    }

    //getClearPathName
    let o = getClearPathName(str)

    //check
    if (o.isRoot) {
        //UNC之根(\\server、\\server\share): 檔名取最末段; 其餘根目錄(含\\?\C:\)回根目錄本身
        if (o.path.startsWith('\\\\') && !o.path.endsWith(':\\')) {
            return o.path.split(/[\\/]/).filter((v) => v !== '').pop() || ''
        }
        return o.path
    }

    let r = o.path
    try {
        r = r.split('\\').pop().split('/').pop()
    }
    catch (err) {}

    return r
}


export default getFileName
