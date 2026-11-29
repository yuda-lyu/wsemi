//實體fs之寫入上限守門: 測試複製、合併、同步到自身或其內時, 舊版或改壞之版本可能無止境寫入; 寫入位元組與建夾、寫檔次數逾上限即拋錯, 使測試以失敗結束而不寫滿磁碟
import fs from 'fs'


/**
 * 建立帶寫入上限之fs
 *
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Integer} [opt.maxBytes=4194304] 輸入寫入串流與同步複製合計之位元組上限
 * @param {Integer} [opt.maxOps=2000] 輸入建資料夾、開啟寫入與同步複製合計之次數上限
 * @returns {Object} 回傳fs物件, 其餘方法同Node之fs
 */
function makeCapFs(opt = {}) {
    let maxBytes = opt.maxBytes || (4 << 20)
    let maxOps = opt.maxOps || 2000
    let bytes = 0
    let ops = 0
    let over = () => Object.assign(new Error('write cap exceeded'), { code: 'ECAP' })
    let count = () => {
        ops++
        if (ops > maxOps) {
            throw over()
        }
    }
    let add = (n) => {
        bytes += n
        return bytes > maxBytes
    }
    return {
        ...fs,
        mkdirSync: (...args) => {
            count()
            return fs.mkdirSync(...args)
        },
        copyFileSync: (from, to, ...args) => {
            count()
            if (add(fs.statSync(from).size)) {
                throw over()
            }
            return fs.copyFileSync(from, to, ...args)
        },
        createWriteStream: (...args) => {
            count()
            let s = fs.createWriteStream(...args)
            let write = s.write.bind(s)
            s.write = (chunk, ...rest) => {
                if (add(chunk.length)) {
                    s.destroy(over())
                    return false
                }
                return write(chunk, ...rest)
            }
            return s
        },
    }
}


export default makeCapFs
