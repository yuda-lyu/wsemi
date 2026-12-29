import get from 'lodash-es/get.js'
import chkPath from './chkPath.mjs'
import getOptReader from './getOptReader.mjs'
import safeText from './_safeText.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { statOrNull, statFollowOrNull } from './_fsLink.mjs'
import { utf8Len } from './_tmpName.mjs'


//NAME_MAX, 一段(最末段檔名)之長度上限: NTFS為255個UTF-16碼元, ext4、APFS等為255位元組(UTF-8)
let NAME_MAX = 255


//codeOf, 取錯誤碼, 讀取拋錯(已撤銷之Proxy等拋出值)回''
function codeOf(err) {
    try {
        return get(err, 'code')
    }
    catch (e) {
        return ''
    }
}


//followKind, 跟進連結之種類: 'file'、'dir'、'special'(FIFO、socket、裝置檔)、'none'(ENOENT、ENOTDIR: 不存在或懸空)、'loop'(ELOOP)、'unknown'(其他錯誤、狀態物件不合: 判不出)
function followKind(fp, fs) {
    try {
        let s = statFollowOrNull(fp, { fs })
        if (s === null) {
            return 'none'
        }
        if (s.isFile()) {
            return 'file'
        }
        return s.isDirectory() ? 'dir' : 'special'
    }
    catch (err) {
        return codeOf(err) === 'ELOOP' ? 'loop' : 'unknown'
    }
}


//entryState, 目錄項本身(不跟進最末段之連結): 'exists'、'none'(不存在)、'loop'(上層為連結循環)、'unknown'
function entryState(fp, fs) {
    try {
        return statOrNull(fp, { fs }) === null ? 'none' : 'exists'
    }
    catch (err) {
        return codeOf(err) === 'ELOOP' ? 'loop' : 'unknown' //不存在(ENOENT、ENOTDIR)者statOrNull已回null
    }
}


//reNsDrive, '\\?\C:'、'\\.\C:'起首(其後為分隔字元或結尾)之命名空間寫法(第1350項)
let reNsDrive = /^[\\/]{2}[.?][\\/]+([A-Za-z]:)(?=[\\/]|$)/


//queryPath, 查詢狀態所用之寫法: Windows之命名空間寫法經'.'、'..'化簡後為磁碟根者改以不帶前綴之磁碟根查(Node於呼叫作業系統前即化簡, 而statSync對'\\?\C:'回EISDIR, 會被當成取不到狀態而拒收磁碟根下之檔案), 其餘照所給
function queryPath(fp, path) {
    let m = path.sep === '\\' ? reNsDrive.exec(fp) : null
    if (m === null) {
        return fp
    }
    let depth = 0
    for (let s of fp.slice(m[0].length).split(/[\\/]+/)) {
        if (s === '..') {
            depth--
        }
        else if (s !== '' && s !== '.') {
            depth++
        }
    }
    return depth > 0 ? fp : `${m[1]}\\`
}


//chkAncestor, fp不存在時往上找最近之既存上層(跟進連結), 須確認為資料夾, 取不到狀態者不放行; 依所給寫法逐層取dirname(不先正規化: 經連結之'..'由作業系統解讀); 回傳''或'under'
function chkAncestor(fp, { fs, path }) {
    let cur = fp
    //層數不超過寫法之字元數(注入之path不收斂者亦止)
    for (let hop = 0; hop <= fp.length; hop++) {
        let up = path.dirname(cur)
        if (typeof up !== 'string' || up === cur) {
            break //到根(或無上層)而皆無既存項目
        }
        cur = up
        let q = queryPath(cur, path)
        let k = followKind(q, fs)
        if (k === 'dir') {
            return ''
        }
        if (k !== 'none') {
            return 'under' //上層為檔案、特殊項目、連結循環, 或取不到狀態
        }
        if (entryState(q, fs) !== 'none') {
            return 'under' //上層為懸空連結(目錄項存在而跟進不到)、其上為連結循環, 或取不到狀態
        }
    }
    return 'under'
}


//isReadOnly, 既存項目(跟進連結)之權限位元是否全無寫入位: Windows為唯讀屬性, 其他平台為擁有者、群組、其他人皆不可寫; 不存在者為否
function isReadOnly(fp, fs) {
    let s = statFollowOrNull(fp, { fs })
    return s !== null && (Number(s.mode) & 0o222) === 0
}


//chkState, 依路徑目前之狀態判定, 回傳''、'file'(不得作為檔案路徑)或'under'(上層不合); 判不出者不放行
function chkState(fp, { fs, path }) {
    let k = followKind(fp, fs)
    if (k === 'file') {
        return ''
    }
    if (k === 'dir' || k === 'special' || k === 'unknown') {
        return 'file'
    }
    //跟進不到(不存在、懸空、循環)者看目錄項本身
    let e = entryState(fp, fs)
    if (e === 'exists' || e === 'unknown') {
        return 'file' //懸空連結、連結循環; 讀不到目錄項者無從確認不是連結
    }
    if (e === 'loop' || k === 'loop') {
        return 'under'
    }
    //目錄項不存在且跟進回ENOENT、ENOTDIR: 不存在
    return chkAncestor(fp, { fs, path })
}


/**
 * 後端nodejs於寫入前檢查輸出檔路徑可否寫入
 *
 * 判定與回傳同fsChkFileTarget，差別為Core不自行匯入fs與path，須由呼叫端注入(R-FS-DEPS-01)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsChkFileTarget.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入要寫入之檔案路徑字串，判定同fsChkFileTarget
 * @param {String} [name='fp'] 輸入參數名稱(用於訊息)，同fsChkFileTarget，預設'fp'
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，相依只讀其自有屬性，預設{}
 * @param {Object} opt.fs 輸入fs物件，須提供statSync與lstatSync
 * @param {Object} opt.path 輸入path物件，須提供dirname、basename與非空字串sep(sep為反斜線者視為Windows，檔名長度以UTF-16碼元計)
 * @param {Boolean} [opt.nameMax=true] 輸入是否檢查最末段檔名之長度上限，同fsChkFileTarget，預設true
 * @param {Boolean} [opt.chkReadOnly=false] 輸入是否拒收唯讀之既存檔，同fsChkFileTarget，預設false
 * @param {Boolean} [opt.debug=false] 輸入opt之鍵非預期時是否輸出警告，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String} 回傳說明字串，可寫入為''，訊息同fsChkFileTarget；fp字面不合者先回其訊息(不檢查相依)，其後opt.fs或opt.path缺漏或缺少必要成員者同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, lstatSync'或'invalid opt.path: must be an object providing dirname, basename, sep'，不帶輸入值)
 * @example
 * need test in nodejs.
 *
 * //see fsChkFileTarget
 *
 */
function fsChkFileTargetCore(fp, name = 'fp', opt = {}) {
    return chkTargetWith(fp, name, opt, null)
}


//chkTargetWith, fsChkFileTargetCore與對外fsChkFileTarget共用之單一實作(R-FS-TARGET-01): fixed為對外函數固定之內建{ fs, path }(不讀opt.fs、opt.path), Core為null(取opt.fs、opt.path)
function chkTargetWith(fp, name, opt, fixed) {

    //nm, 訊息內之參數名稱, 淨化同chkPath
    let nm = safeText(name, 64, 'fp')

    //dep, opt只判定一次(R-FS-DEPS-01規則7)
    let dep = fsDepsOpt(opt, fixed !== null ? [] : ['fs', 'path'])
    let rd = getOptReader('wsemi fsChkFileTarget', dep.opt)
    let nameMax = rd('nameMax', true, (v) => typeof v === 'boolean', 'a boolean', 'true') !== false
    let chkReadOnly = rd('chkReadOnly', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

    //check, 字面判定(chkPath之nonBlank與file), 先於相依檢查與任何fs查詢
    let msg = chkPath(fp, nm, { nonBlank: true, file: true })
    if (msg !== '') {
        return msg
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let { fs, path } = fixed !== null ? fixed : dep
    let msgDeps = chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync'], path: ['dirname', 'basename', 'sep:string'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //check, Windows上其他程式無法開啟或刪除之名稱(R-FS-WINNAME-01): 寫入類函數不論目前之狀態一律拒收, 故此處先回同一訊息
    let msgWinName = chkFsWinName(fp, nm, { path })
    if (msgWinName !== null) {
        return msgWinName
    }

    try {

        //check, 最末段檔名長度: Windows以UTF-16碼元計, 其他平台以UTF-8位元組計; 超過者多數檔案系統於寫入時才失敗
        if (nameMax) {
            let base = path.basename(fp)
            let n = path.sep === '\\' ? base.length : utf8Len(base)
            if (n > NAME_MAX) {
                return `invalid ${nm}: file name too long`
            }
        }

        //check, 目前之狀態
        let r = chkState(fp, { fs, path })
        if (r === 'file') {
            return `invalid ${nm}: must be a file or not exist`
        }
        if (r === 'under') {
            return `invalid ${nm}: must be under a folder`
        }

        //check, 既存之檔為唯讀
        if (chkReadOnly && isReadOnly(fp, fs)) {
            return `invalid ${nm}: must not be read-only`
        }

    }
    catch (err) {
        //注入之path拋錯或回傳不合(非檔案狀態查詢之失敗; 狀態查詢之失敗於chkState內已拒收), 交由寫入時報錯
    }

    return ''
}


export { chkTargetWith }
export default fsChkFileTargetCore
