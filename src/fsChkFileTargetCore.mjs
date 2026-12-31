import get from 'lodash-es/get.js'
import chkPath from './chkPath.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import safeText from './_safeText.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import fsParentDir from './_fsParentDir.mjs'
import { fpMsgOf, resolveTar, parentErrOf } from './_fsWriteAtomic.mjs'
import { readBool, FOLLOW_FS, FOLLOW_PATH } from './_fsSafe.mjs'
import { segsOf } from './_winNameRule.mjs'
import { fsErrCode } from './_fsErrMsg.mjs'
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


//statCode, 取不到狀態者之錯誤碼, 沒有錯誤碼者回'UNKNOWN'
function statCode(fp, fs) {
    try {
        statFollowOrNull(fp, { fs })
    }
    catch (err) {
        return fsErrCode(err) || 'UNKNOWN'
    }
    return 'UNKNOWN'
}


//reOdd, 含重複之分隔字元或'..'之段之路徑(posix)
let reOdd = /\/\/|(?:^|\/)\.\.(?:\/|$)/


//plainPath, 將建立上層資料夾而寫入者, 供判定所用之寫法(只於path.sep為'/'者, 其餘照所給; Windows由系統先依字面消去), 回傳{ q, made }
//  ①去掉重複之分隔字元與'.'(起首之分隔字元照留, 其皆指根): 否則dirname留下尾端分隔字元, 'f//x'之上層為'f/', 對檔案查得ENOTDIR而視為不存在, 再往上即略過f
//  ②消去「不存在之段/..」: 寫入時逐層建立上層資料夾, 該段先被建立, 其後之'..'回到原處. '..'之前為既存之目錄項者照留, 由作業系統解讀(連結之後為其所指處之上層, 檔案之後為ENOTDIR)
//  made, q本身是否為②所消去之段(如'a/../a'): 寫入時已先被建立為資料夾, 其處不能再寫入檔案
function plainPath(fp, { fs, path }) {
    if (path.sep !== '/' || !reOdd.test(fp)) {
        return { q: fp, made: false }
    }
    let head = /^\/*/.exec(fp)[0]
    let segs = []
    let gone = []
    for (let s of fp.split('/')) {
        if (s === '' || s === '.') {
            continue
        }
        if (s === '..' && segs.length > 0 && segs[segs.length - 1] !== '..') {
            let pre = head + segs.join('/')
            if (followKind(pre, fs) === 'none' && entryState(pre, fs) === 'none') {
                gone.push(pre)
                segs.pop()
                continue
            }
        }
        segs.push(s)
    }
    let q = head + segs.join('/')
    return { q, made: gone.includes(q) }
}


//chkAncestor, fp不存在時往上找最近之既存上層(跟進連結), 須確認為資料夾, 取不到狀態者不放行; 依所給寫法逐層取dirname(不先正規化: 經連結之'..'由作業系統解讀); 回傳''(合格)或於該處建立資料夾將得之錯誤碼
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
        if (k === 'file' || k === 'special') {
            return 'ENOTDIR'
        }
        if (k === 'unknown') {
            return statCode(q, fs)
        }
        if (k === 'loop' && hop === 0) {
            return 'ELOOP' //直接上層即連結循環
        }
        if (k === 'loop' || entryState(q, fs) !== 'none') {
            return 'ENOENT' //其上為連結循環, 或為懸空連結(目錄項存在而跟進不到)、取不到目錄項
        }
    }
    return 'ENOENT'
}


//isReadOnly, 既存項目(跟進連結)之權限位元是否全無寫入位: Windows為唯讀屬性, 其他平台為擁有者、群組、其他人皆不可寫; 不存在者為否; needMode為true者, 狀態物件沒有權限位元(注入之fs不提供)亦為否
function isReadOnly(fp, fs, needMode = false) {
    let s = statFollowOrNull(fp, { fs })
    if (s === null || (needMode && s.mode === undefined)) {
        return false
    }
    return (Number(s.mode) & 0o222) === 0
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
    return chkAncestor(fp, { fs, path }) === '' ? '' : 'under'
}


//writeErrOf, 原子寫入至tar(resolveTar已放行, 故名稱不含Windows不允許之字元)時作業系統將回報之失敗, 只看路徑與目前之狀態: 可寫入回null, 否則回[說明, 錯誤碼]
//  次序同寫入之步驟: 建立上層資料夾、建立暫存檔、改名就位. 權限、占用、磁碟空間不在判定之內
function writeErrOf(tar, { fs, path }) {
    let win32 = path.sep === '\\'
    let under = chkAncestor(tar, { fs, path })
    if (under === '' && win32 && segsOf(tar, true).slice(0, -1).some((s) => s.length > NAME_MAX)) {
        under = 'ENOENT' //既存之上層為資料夾, 而其下有過長之上層名稱
    }
    if (under !== '') {
        return ['must be under a folder', under]
    }
    if (win32) {
        if (path.basename(tar).length > NAME_MAX) {
            return ['file name too long', 'ENOENT'] //Windows回報名稱過長之錯誤碼為ENOENT
        }
        if (isReadOnly(tar, fs, true)) {
            return ['must not be read-only', 'EPERM'] //其他平台以改名取代只需資料夾之寫入權限, 不拒收
        }
    }
    return null
}


//RAW_MSG, 取狀態而得之系統錯誤於說明字串所用之文字, 未列者為取不到狀態
let RAW_MSG = { ELOOP: 'must be under a folder', ENAMETOOLONG: 'file name too long' }


//chkAtomic, opt.atomic為true之判定(R-FS-TARGET-01規則8): 字面、名稱、連結、種類與opt.createParent之上層判定皆呼叫_fsWriteAtomic之同一函數, 其後以writeErrOf補上寫入時才由作業系統回報者; 不拋錯, 回傳{ msg, code, path }
function chkAtomic(fp, nm, { fs, path, followLink, createParent }) {
    let bad = (msg, code) => ({ msg, code, path: null })
    let ofErr = (e) => (typeof e === 'string' ? bad(e, null) : bad(e.message, e.code)) //說明字串(字面不合)沒有錯誤碼, 同寫入之結果
    try {
        let rt = resolveTar(fp, nm, { fs, path, followLink })
        if (rt.error) {
            return ofErr(rt.error)
        }
        let fd = createParent ? '' : fsParentDir(rt.tar, { path })
        let errParent = fd === '' ? null : parentErrOf(fd, nm, fs)
        if (errParent !== null) {
            return ofErr(errParent)
        }
        //q, 將建立上層資料夾者, 改名就位時所遇之目錄項以plainPath之寫法才查得到(依所給寫法查為不存在), 其種類須再判一次
        let { q, made } = createParent ? plainPath(rt.tar, { fs, path }) : { q: rt.tar, made: false }
        let rq = q === rt.tar ? {} : resolveTar(q, nm, { fs, path, followLink: false })
        if (rq.error) {
            return ofErr(rq.error)
        }
        let w = writeErrOf(q, { fs, path }) || (made ? ['must be a file or not exist', 'EISDIR'] : null)
        return w === null ? { msg: '', code: null, path: rt.tar } : bad(`invalid ${nm}: ${w[0]}`, w[1])
    }
    catch (err) {
        let code = fsErrCode(err) || null
        return bad(`invalid ${nm}: ${get(RAW_MSG, code, 'must be a file or not exist')}`, code)
    }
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
 * @param {Object} opt.fs 輸入fs物件，須提供statSync與lstatSync，opt.atomic與opt.followLink皆為true者另須提供realpathSync與readlinkSync
 * @param {Object} opt.path 輸入path物件，須提供dirname、basename與非空字串sep(sep為反斜線者視為Windows，檔名長度以UTF-16碼元計)，opt.atomic與opt.followLink皆為true者另須提供resolve與join
 * @param {Boolean} [opt.nameMax=true] 輸入是否檢查最末段檔名之長度上限，同fsChkFileTarget，預設true
 * @param {Boolean} [opt.chkReadOnly=false] 輸入是否拒收唯讀之既存檔，同fsChkFileTarget，預設false
 * @param {Boolean} [opt.atomic=false] 輸入是否改依原子寫入判定，同fsChkFileTarget，預設false
 * @param {Boolean} [opt.followLink=false] 輸入是否跟進連結，只於opt.atomic為true時有效，同fsChkFileTarget，預設false
 * @param {Boolean} [opt.createParent=true] 輸入寫入時是否將建立上層資料夾，只於opt.atomic為true時有效，同fsChkFileTarget，預設true
 * @param {Boolean} [opt.returnDetail=false] 輸入是否改回傳明細物件，同fsChkFileTarget，預設false
 * @param {Boolean} [opt.debug=false] 輸入opt之鍵非預期時是否輸出警告，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String|Object} 回傳說明字串，可寫入為''，opt.returnDetail為true者回傳{ ok, msg, code, path }，訊息與明細同fsChkFileTarget；fp字面不合者先回其訊息(不檢查相依)，其後opt.fs或opt.path缺漏或缺少必要成員者同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, lstatSync'或'invalid opt.path: must be an object providing dirname, basename, sep'，不帶輸入值)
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
    let atomic = readBool(rd, 'atomic')
    let followLink = readBool(rd, 'followLink') && atomic //讀法同寫入函數(readCoreOpt)
    let createParent = rd('createParent', true, (v) => typeof v === 'boolean', 'a boolean', 'true') !== false
    let returnDetail = readBool(rd, 'returnDetail')
    let { fs, path } = fixed !== null ? fixed : dep

    //out, 依opt.returnDetail回傳說明字串或明細
    let out = (r) => (returnDetail ? { ok: r.msg === '', ...r } : r.msg)
    let bad = (msg) => out({ msg, code: null, path: null })

    //check, 字面判定(opt.atomic為true者同寫入函數, 其餘為chkPath之nonBlank與file), 先於相依檢查與任何fs查詢; 平台語意依opt.path
    let msg = atomic ? fpMsgOf(fp, nm) : chkPath(fp, nm, { nonBlank: true, file: true, platform: platformOf(path) })
    if (msg) {
        return bad(msg)
    }

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let msgDeps = chkFsDeps({ fs, path }, { fs: ['statSync', 'lstatSync', ...(followLink ? FOLLOW_FS : [])], path: [...new Set(['dirname', 'basename', ...(followLink ? FOLLOW_PATH : [])]), 'sep:string'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //atomic, 改依原子寫入判定
    if (atomic) {
        return out(chkAtomic(fp, nm, { fs, path, followLink, createParent }))
    }

    //其餘為既有之判定
    let msgState = chkDirect(fp, nm, { fs, path, nameMax, chkReadOnly })
    return msgState === '' ? out({ msg: '', code: null, path: fp }) : bad(msgState)
}


//platformOf, 注入之path之平台語意供chkPath之opt.platform: sep為反斜線者'win32'、其他非空字串'posix'; 不可讀或未給者undefined(依執行平台, 其後由相依檢查拒收)
function platformOf(path) {
    let sep
    try {
        sep = get(path, 'sep')
    }
    catch (err) {
        return undefined
    }
    if (typeof sep !== 'string' || sep === '') {
        return undefined
    }
    return sep === '\\' ? 'win32' : 'posix'
}


//chkDirect, 未給opt.atomic者於字面與相依檢查後之判定, 回傳說明字串, 可寫入為''
function chkDirect(fp, nm, { fs, path, nameMax, chkReadOnly }) {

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
        let { q, made } = plainPath(fp, { fs, path })
        let r = chkState(q, { fs, path }) || (made ? 'file' : '')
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
