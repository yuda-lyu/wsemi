import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import get from 'lodash-es/get.js'
import { fsPlainErr, fsStateErr } from './_fsErrMsg.mjs'
import { fsErrRej } from './_toResultError.mjs'
import chkFsPath from './_chkFsPath.mjs'
import { rePipe } from './_fsLink.mjs'
import { wantErr } from './_fsSafe.mjs'
import { isBinName, isBinRel, binUrlProblem } from './_binRules.mjs'
import fsPathAbs from './_fsPathAbs.mjs'


//MSG_FP, 不是檔案之固定訊息
let MSG_FP = 'invalid fp: must be an existing file'


/**
 * 後端nodejs依實檔產生外部執行檔清單之一項{ name, path或url, sha256, size }, 供各套件之toolg/genBinManifest.mjs產生bin/manifest.json(清單不手寫sha256與大小)
 *
 * 清單之格式與用法見fsEnsureBins(規格: 外部執行檔之存放下載校驗與離線, 規則帳本R-BIN-ENSURE-01)。name、path與url須合fsEnsureBins之規則(與其共用同一規則: url須為GitHub版本標籤之資產網址https://github.com/<owner>/<repo>/releases/download/<tag>/<檔>或ref為40碼提交之GitHub原始檔網址, 不得帶帳密、查詢字串、片段、埠號, 規格M2、F15), path與url不可同給, 不合者reject。檔案組(fsEnsureBins之bundles)之組內各檔以opt.path給組內相對路徑(取其path、sha256、size), 壓縮檔之成員亦同(先解出至暫存夾再對各成員呼叫本函數)。sha256為小寫64碼, size為位元組數; 計算對象為檔案之原始位元組, 自有檔須與GitHub上之內容(git blob)相同, 文字檔請以.gitattributes設為binary(不轉換換行)。
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀取之檔案不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsGetBinManifestEntry.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串，須為非空字串且不含NUL字元(非字串含包裝String物件皆無效)；不合者reject說明字串'invalid fp: must be a non-empty string'或'invalid fp: must not contain a NUL character'(不帶輸入值，與路徑不存在分開)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String|null} [opt.name] 輸入清單項之name，預設為fp之檔名; 給null時清單項不含name(檔案組之組內檔與壓縮檔之成員只需path, 其檔名可含空白, 如chrome之'First Run')
 * @param {String} [opt.path] 輸入清單項之path(repo內之相對路徑, 以/分隔)，給了才放入
 * @param {String} [opt.url] 輸入清單項之url(廠商檔之下載網址)，給了才放入
 * @returns {Promise} 回傳Promise，resolve回傳清單項物件{ name, path, url, sha256, size }(path、url給了才有, opt.name為null時無name)，引數無效時reject字串，其餘reject帶code之Error，由code得知原因(R-FS-STATEERR-01)：fp跟進連結，為資料夾(含指向資料夾之連結)或特殊項目(裝置、具名管道等，具名管道不取狀態亦不連線)者訊息為'invalid fp: must be an existing file'，code為'EISDIR'、'EINVAL'；不存在、懸空連結、讀不到狀態或讀檔失敗者訊息為'operation failed (code ENOENT)'，code為該系統錯誤碼(不帶路徑)
 * @example
 * //need test in nodejs
 *
 * import fs from 'fs'
 *
 * let test = async () => {
 *     let ms = []
 *
 *     let fdt = './_test_fsGetBinManifestEntry'
 *     fsCreateFolder(fdt) //創建任務資料夾
 *
 *     fs.writeFileSync(`${fdt}/tool.exe`, 'MZ-tool')
 *
 *     let r1 = await fsGetBinManifestEntry(`${fdt}/tool.exe`, { path: 'bin/tool.exe' })
 *     console.log('r1', r1)
 *     ms.push(r1)
 *
 *     let r2 = await fsGetBinManifestEntry(`${fdt}/tool.exe`)
 *     console.log('r2', r2)
 *     ms.push(r2)
 *
 *     await fsGetBinManifestEntry(`${fdt}/none.exe`)
 *         .catch((err) => {
 *             ms.push({ err: err.code })
 *         })
 *
 *     fsDeleteFolder(fdt) //最終階段清除任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // r1 {
 * //   name: 'tool.exe',
 * //   path: 'bin/tool.exe',
 * //   sha256: '40f576db36632cf550d7d99bd6599c88a131ba725f46b29a95ae2d5359bb9913',
 * //   size: 7
 * // }
 * // r2 {
 * //   name: 'tool.exe',
 * //   sha256: '40f576db36632cf550d7d99bd6599c88a131ba725f46b29a95ae2d5359bb9913',
 * //   size: 7
 * // }
 * // ms [
 * //   {
 * //     name: 'tool.exe',
 * //     path: 'bin/tool.exe',
 * //     sha256: '40f576db36632cf550d7d99bd6599c88a131ba725f46b29a95ae2d5359bb9913',
 * //     size: 7
 * //   },
 * //   {
 * //     name: 'tool.exe',
 * //     sha256: '40f576db36632cf550d7d99bd6599c88a131ba725f46b29a95ae2d5359bb9913',
 * //     size: 7
 * //   },
 * //   { err: 'ENOENT' }
 * // ]
 *
 */
async function fsGetBinManifestEntry(fp, opt = {}) {
    let r = null
    try {
        let msgFp = chkFsPath(fp, 'fp') //非字串(含包裝String物件)、空字串、含NUL者無效(R-FS-INVALID-PATH-01), 訊息依V19且不帶輸入值, 與「不是檔案或不存在」分開; 必須參數之檢查先於讀取opt(opt之getter拋錯不得蓋過之)
        if (msgFp) {
            return Promise.reject(msgFp)
        }
        let name = get(opt, 'name')
        let p = get(opt, 'path')
        let u = get(opt, 'url')
        if (name !== undefined && name !== null && (typeof name !== 'string' || name === '')) {
            throw fsPlainErr(`invalid opt.name: must be a non-empty string or null`)
        }
        for (let [k, v] of [['path', p], ['url', u]]) {
            if (v !== undefined && (typeof v !== 'string' || v === '')) {
                throw fsPlainErr(`invalid opt.${k}: must be a non-empty string`)
            }
        }
        if (p !== undefined && u !== undefined) {
            throw fsPlainErr(`invalid opt.url: must not be given together with opt.path (an entry has exactly one source)`)
        }
        if (u !== undefined && binUrlProblem(u) !== '') {
            throw fsPlainErr(`invalid opt.url: ${binUrlProblem(u)} (the url that fsEnsureBins accepts)`) //問題描述為固定詞彙, 不帶網址(V20)
        }
        if (p !== undefined && !isBinRel(p)) {
            throw fsPlainErr(`invalid opt.path: must be a relative path that fsEnsureBins accepts (/ separators, letters, digits, spaces and ._+-)`)
        }
        if (rePipe.test(fp)) { //Windows具名管道為特殊項目, 不取狀態(取狀態會連上管道, R-FS-STATE-01)
            throw fsStateErr(MSG_FP, 'EINVAL')
        }
        let s = fs.statSync(fp) //跟進連結; 失敗(不存在、懸空、讀不到狀態)為系統錯誤
        if (!s.isFile()) {
            throw wantErr({ kind: s.isDirectory() ? 'dir' : 'other' }, 'file', MSG_FP)
        }
        r = {}
        if (name !== null) {
            r.name = name !== undefined ? name : path.basename(fp)
            if (!isBinName(r.name)) {
                throw fsPlainErr(`invalid opt.name: must be a file name that fsEnsureBins accepts (letters, digits and ._+-, not a reserved device name), give opt.name`)
            }
        }
        if (p !== undefined) {
            r.path = p
        }
        if (u !== undefined) {
            r.url = u
        }
    }
    catch (err) {
        return Promise.reject(fsErrRej(err)) //引數無效(fsPlainErr)為說明字串, 其餘為帶code之Error(R-FS-STATEERR-01); 原生錯誤(如ENOENT)之訊息帶出路徑, 改固定詞彙加錯誤碼(V20)
    }
    let h = crypto.createHash('sha256')
    let size = 0
    let rs = null
    try {
        rs = fs.createReadStream(fsPathAbs(fp, path)) //串流於下一輪事件才開檔, 故以呼叫當時之絕對路徑開啟(R-FS-CWD-01)
        for await (let chunk of rs) {
            size += chunk.length
            h.update(chunk)
        }
    }
    catch (err) {
        return Promise.reject(fsErrRej(err))
    }
    finally {
        if (rs !== null) {
            rs.destroy()
        }
    }
    r.sha256 = h.digest('hex')
    r.size = size
    return r
}


export default fsGetBinManifestEntry
