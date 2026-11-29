//資料夾內容快照: 供「來源逐位元組不變」「0變動」之斷言
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'


/**
 * 取得資料夾內全部項目(不跟進連結)之相對路徑(以'/'分隔)與內容雜湊, 資料夾為'dir', 連結為'link'
 *
 * @param {String} root 輸入資料夾路徑
 * @returns {Object} 回傳{ 相對路徑: 雜湊或'dir'或'link' }
 */
function treeBytes(root) {
    let rs = {}
    let walk = (d) => {
        for (let n of fs.readdirSync(d)) {
            let fp = path.join(d, n)
            let s = fs.lstatSync(fp)
            let rel = path.relative(root, fp).replaceAll(path.sep, '/')
            if (s.isSymbolicLink()) {
                rs[rel] = 'link'
            }
            else if (s.isDirectory()) {
                rs[rel] = 'dir'
                walk(fp)
            }
            else {
                rs[rel] = crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex')
            }
        }
    }
    walk(root)
    return rs
}


export default treeBytes
