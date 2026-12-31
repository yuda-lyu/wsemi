import getOptReader from './_getOptReaderBase.mjs'
import { headBytes } from './_tmpName.mjs'
import { fsErrSan } from './_fsErrMsg.mjs'
import randStr from './_randStr.mjs'
import isFileName from './isFileName.mjs'
import { msgLone, msgBadChar } from './_winNameRule.mjs'
import { realUpDiff } from './_fsUpSeg.mjs'


//本檔為內部使用, 不由index匯出: genTmpFilePath之實作, 相依(fs、path、os、亂數、pid)由呼叫端注入, 供測試以替身驗證重試與失敗路徑(排程第920項b輪)


//PREFIX_MAX, prefix之上限(UTF-8位元組; 截短不拆代理對): 名稱其餘部分(pid、亂數、副檔名)至多約60位元組, 合計遠低於一段之上限255, 並為上層資料夾之路徑長度留餘裕(同使用端既有之150位元組截短)
let PREFIX_MAX = 150

//N_RAND, 亂數段之字元數(英數62種, 約47.6位元)
let N_RAND = 8

//N_RESERVE, opt.reserve時遇同名(EEXIST)之嘗試次數上限
let N_RESERVE = 5

//reExt, 副檔名(去除一個開頭之點後): 英數、底線、減號, 以點分隔之各段皆非空(不以點起首或結尾, 無連續之點); 長度上限EXT_MAX
let reExt = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/
let EXT_MAX = 32

//reBadPrefix, prefix不收之字元: 路徑分隔字元('/'、反斜線)、Windows檔名禁用字元('<>:"|?*', 同isFileName之Windows字元集; 冒號另為磁碟代號與NTFS替代資料流)、控制字元(含NUL、DEL); 不分平台(遠端亦同), 使同一前綴之結果不依執行平台
let reBadPrefix = /[/\\<>:"|?*\u0000-\u001f\u007f]/ // eslint-disable-line no-control-regex

//MSG
let MSG_EXT = 'invalid ext: must be a file extension of letters, digits, _ or - parts separated by dots, at most 32 characters'
let MSG_RESERVE_POSIX = 'invalid opt.reserve: must not be true when opt.posix is true'
let MSG_FD_POSIX = 'invalid opt.fd: must be given when opt.posix is true'


//normExt, 副檔名: undefined、null、''為無副檔名(回''); 有效者回去除開頭之點後之字串; 其餘回null
function normExt(ext) {
    if (ext === undefined || ext === null || ext === '') {
        return ''
    }
    if (typeof ext !== 'string') {
        return null
    }
    let e = ext[0] === '.' ? ext.slice(1) : ext
    if (e.length > EXT_MAX || !reExt.test(e)) {
        return null
    }
    return e
}


/**
 * genTmpFilePath之實作(相依注入)
 *
 * @param {*} ext 輸入副檔名
 * @param {*} opt 輸入設定物件
 * @param {Object} deps 輸入相依{ fs, path, os, randomBytes, pid }: fs須有openSync、closeSync、unlinkSync, path須有resolve與posix.join, os須有tmpdir, randomBytes(n)回n個位元組之陣列樣物件, pid為數字
 * @returns {String} 回傳暫存檔路徑
 */
function tmpPathWith(ext, opt, deps) {
    let { fs, path, os, randomBytes, pid } = deps

    //ext, 必須之位置參數(可為未給而無副檔名), 給了而無效即拋錯(產出之路徑為寫入目標)
    let e = normExt(ext)
    if (e === null) {
        throw new Error(MSG_EXT)
    }

    //opt
    let rd = getOptReader('wsemi genTmpFilePath', opt, { keys: ['prefix', 'fd', 'posix', 'reserve'] })

    //isPrefix, 前綴是否可用: 不含不收之字元, 且與其後之pid等組成之檔名合於檔名規則(isFileName之Windows嚴格規則, 不分平台): 孤立之代理碼元、組成後為保留裝置名(如'con.')者不可用
    let isPrefix = (v) => {
        return typeof v === 'string' && !reBadPrefix.test(v) && isFileName(`${headBytes(v, PREFIX_MAX)}${pid}.a`, { platform: 'win32', win32Strict: true })
    }

    //prefix, 一般之鍵(K3): 不可用者視為未給
    let prefix = rd('prefix', '', isPrefix, 'a string without path separators, characters <>:"|?* or control characters, that makes a valid file name on every platform', '\'\'')

    //posix、reserve, 一般之鍵(K3): 須恰為布林
    let posix = rd('posix', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true
    let reserve = rd('reserve', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

    //fd, 寫入目標之鍵(K3例外, R-OPT-WRITE-TARGET-01): 給了而無效即拒; 非一般物件之opt亦拒
    let fd = rd.strict('fd', null, (v) => typeof v === 'string' && v !== '' && v.indexOf('\u0000') < 0, 'a non-empty string without NUL')

    //check, posix(遠端路徑)不碰本機檔案系統: 須給資料夾, 不可預留
    if (posix && reserve) {
        throw new Error(MSG_RESERVE_POSIX)
    }
    if (posix && fd === null) {
        throw new Error(MSG_FD_POSIX)
    }

    //check, reserve將於fd內建立空檔: 含孤立之代理碼元或Windows不允許之字元者拒收(R-FS-WINNAME-01規則8); 不判定以點或空白結尾之名稱(fd為既存之資料夾, 不由此建立)
    if (reserve && fd !== null) {
        let msgFd = msgLone(fd, 'opt.fd') || (path.sep === '\\' ? msgBadChar(fd, 'opt.fd', true) : null)
        if (msgFd !== null) {
            throw new Error(msgFd)
        }
    }

    //name, prefix截短至PREFIX_MAX位元組(不拆代理對) + pid + '.' + 亂數 + 副檔名
    let pre = headBytes(prefix, PREFIX_MAX)
    let nameOf = () => `${pre}${pid}.${randStr(N_RAND, randomBytes)}${e !== '' ? '.' + e : ''}`

    //posix, 遠端路徑: 以'/'組合(path.posix.join, 不解析為本機絕對路徑)
    if (posix) {
        return path.posix.join(fd, nameOf())
    }

    //local, 本機絕對路徑(相對之fd以呼叫當下之工作目錄解析); posix之fd(或系統暫存資料夾)於連結後接'..'者先展開為實際位置(R-FS-OVERLAP-01規則6), 否則path.resolve先依字面消去而落在另一資料夾
    let fdAbs = path.resolve(realUpDiff(fd === null ? os.tmpdir() : fd, { fs, path }))
    if (!reserve) {
        return path.resolve(fdAbs, nameOf())
    }

    //reserve, 以'wx'排他建立空檔預留; 同名(EEXIST)換名重試至N_RESERVE次, 其他錯誤即拋(訊息為固定詞彙加錯誤碼, 不帶路徑)
    let errLast = null
    for (let i = 0; i < N_RESERVE; i++) {
        let fp = path.resolve(fdAbs, nameOf())
        let h = null
        try {
            h = fs.openSync(fp, 'wx')
        }
        catch (err) {
            errLast = err
            let code = null
            try {
                code = err.code
            }
            catch (e) {}
            if (code === 'EEXIST') {
                continue
            }
            throw fsErrSan(err)
        }
        try {
            fs.closeSync(h)
        }
        catch (err) {
            try {
                fs.unlinkSync(fp) //預留失敗不留下本次建立之檔
            }
            catch (e) {}
            throw fsErrSan(err)
        }
        return fp
    }
    throw fsErrSan(errLast)
}


export { PREFIX_MAX, N_RAND, N_RESERVE, tmpPathWith }
