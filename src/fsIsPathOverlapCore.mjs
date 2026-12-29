import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { readLength } from './_arrayLength.mjs'
import { stripLongPrefix } from './_isPathInside.mjs'
import { isFsFail, absOf, realOf, insideReal } from './_pathRealOf.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'


//固定訊息(R-FS-PATHOVERLAP-01): 不帶輸入值與原錯誤之訊息; MSG_PATH_THROW與isPathInside同字
let MSG_PS = 'invalid ps: must be an array of non-empty strings without NUL characters'
let MSG_REAL_FAIL = 'invalid ps: must be paths whose real location can be read'
let MSG_PATH_THROW = 'invalid opt.path: must be an object whose methods do not throw'


/**
 * 後端nodejs判斷一組路徑中是否有任兩個指向同一位置或互相包含，依實際位置判定(跟進junction與符號連結)，供「多個工作資料夾須各自獨立」之使用端於清空、同步、刪除之前拒絕重疊
 *
 * 判定(R-FS-PATHOVERLAP-01)，依序：
 * ①ps須為陣列(Array.isArray)且每個元素皆為非空、不含NUL字元之字串(只有一個元素時亦檢查)；length與每個元素各只讀一次，length不可信(陣列Proxy之少報等)、讀取拋錯(存取器、已撤銷之Proxy)者同；不合者同步拋出Error('invalid ps: must be an array of non-empty strings without NUL characters')
 * ②相依缺漏(見opt)同步拋出Error
 * ③每個路徑各取一次實際位置(isPathInside之opt.real同一實作)：Windows語意(opt.path.sep為反斜線)者先去除長路徑前綴\\?\，轉為絕對路徑後取最長之既存上層之實際路徑(realpathSync.native，跟進junction與符號連結、8.3短名轉長名)再接上其後不存在之各段；任一路徑之實際位置無從判定(無權限等ENOENT與ENOTDIR以外之錯誤，或某段為懸空連結)即同步拋出Error('invalid ps: must be paths whose real location can be read')，其code為原錯誤之系統錯誤碼(懸空連結為'EINVAL'；注入之fs所拋之錯誤沒有錯誤碼者不設code)，其他路徑已重疊亦拋(fail-closed)
 * ④兩兩判定，任一對之一方位於另一方之內或兩者相同即回傳true：判定口徑與isPathInside(a, b, { includeSelf: true, real: true })逐案相同(字串規則；不在內者再以dev與ino之身分判定，涵蓋UNC管理分享\\localhost\C$\…與磁碟路徑等實際路徑字串仍不同之寫法、硬連結之兩檔名；Windows語意不分大小寫；Windows具名管道不取實際路徑與狀態)；身分判定所用之statSync拋出ENOENT與ENOTDIR以外之錯誤者同③之訊息；每一對之兩個方向皆判定完才回傳，任一身分判定失敗即拋錯(即使其他對已重疊)，故結果與陣列順序無關
 * 沒有任兩個(空陣列、只有一個元素)回傳false
 * 任何情況不以false表示「判不出」；判定依呼叫當下之檔案系統，之後連結被改指向者不在其內
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsIsPathOverlap.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} ps 輸入路徑字串陣列，元素須為非空字串且不含NUL字元
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs與path，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供statSync、realpathSync(有realpathSync.native者用之)、lstatSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing statSync, realpathSync, lstatSync'，不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供relative、isAbsolute、resolve、dirname、basename與非空字串sep(path.win32、path.posix可指定平台語意)；缺漏為相依無效，同步拋出Error(訊息為'invalid opt.path: must be an object providing relative, isAbsolute, resolve, dirname, basename, sep')；其方法於判定中拋錯者同步拋出Error('invalid opt.path: must be an object whose methods do not throw')
 * @param {Boolean} [opt.returnDetail=false] 輸入是否改回傳明細物件布林值，須為true才生效(非預期之輸入視為未給)，內容同fsIsPathOverlap之該鍵，預設false
 * @returns {Boolean|Object} 回傳是否有任兩個路徑重疊布林值，opt.returnDetail為true者回傳{ overlap, indexes }；無法判定與輸入無效一律拋錯而不回傳false
 * @example
 * need test in nodejs.
 *
 * //see fsIsPathOverlap
 *
 */
function fsIsPathOverlapCore(ps, opt = {}) {
    return pathOverlapWith(ps, opt, null)
}


//readPaths, ps之讀取: 須為陣列且元素皆為非空、不含NUL之字串; length只讀一次且須可信(R-ARRAY-LENGTH-01: 少報會使其後路徑略過而誤回false), 元素各只讀一次; 任一不合或讀取拋錯(存取器、已撤銷之Proxy)回null
function readPaths(ps) {
    try {
        if (!Array.isArray(ps)) {
            return null
        }
        let n = readLength(ps)
        if (n === null) {
            return null
        }
        let rs = []
        for (let i = 0; i < n; i++) {
            let v = ps[i]
            if (chkFsPath(v, 'ps') !== null) {
                return null
            }
            rs.push(v)
        }
        return rs
    }
    catch (err) {
        return null
    }
}


//memoStat, 身分判定(insideById)所用之fs: 同一路徑之statSync結果(含拋出之錯誤, 如不存在之ENOENT)只取一次, 使每個路徑與其上層不隨配對數重複取用
function memoStat(fs) {
    let m = new Map()
    return {
        statSync: (fp, o) => {
            let h = m.get(fp)
            if (h === undefined) {
                try {
                    h = { s: fs.statSync(fp, o), bad: false }
                }
                catch (err) {
                    h = { err, bad: true }
                }
                m.set(fp, h)
            }
            if (h.bad) {
                throw h.err
            }
            return h.s
        },
    }
}


//pathOverlapWith, fsIsPathOverlapCore與對外fsIsPathOverlap共用之單一實作: fixed為對外函數固定之內建{ fs, path }(不讀opt.fs、opt.path), Core為null(取opt.fs、opt.path)
function pathOverlapWith(ps, opt, fixed) {

    //check, ps先於相依檢查(R-FS-DEPS-01規則3)
    let list = readPaths(ps)
    if (list === null) {
        throw new Error(MSG_PS)
    }

    //fs, path
    let dep = fsDepsOpt(opt, fixed !== null ? ['returnDetail'] : ['fs', 'path', 'returnDetail'])
    let { fs, path } = fixed !== null ? fixed : dep
    let returnDetail = dep.returnDetail === true //須恰為true(K3)

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let msgDeps = chkFsDeps({ fs, path }, { fs: ['statSync', 'realpathSync', 'lstatSync'], path: ['relative', 'isAbsolute', 'resolve', 'dirname', 'basename', 'sep:string'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //判定中任何拋錯皆不回false: fs失敗(含懸空連結)為MSG_REAL_FAIL, 其餘(path之方法拋錯)為MSG_PATH_THROW
    //  iFail, 取不到實際位置或狀態之元素之索引(取實際位置時為該元素; 身分判定時為取不到狀態之一方: 一方之路徑本身失敗者為該方, 其餘為另一方之某一上層), 只於returnDetail附於錯誤
    let fsm = memoStat(fs)
    let iFail = -1
    try {
        let sep = path.sep

        //reals, 每個路徑之實際位置只取一次
        let reals = list.map((p, i) => {
            iFail = i
            return realOf(absOf(sep === '\\' ? stripLongPrefix(p) : p, sep, path), fs, path)
        })

        //inside, 第b個是否位於第a個之內(includeSelf); insideById先取第a個之狀態, 再取第b個與其各上層之狀態
        let inside = (a, b) => {
            try {
                return insideReal(reals[a], reals[b], true, fsm, path)
            }
            catch (err) {
                iFail = isFsFail(err) && err.fp === reals[a] ? a : b
                throw err
            }
        }

        //兩兩比對(includeSelf, 兩個方向: 任一方位於另一方之內或兩者相同); 每一對之兩個方向皆判定、不提早回傳: 身分判定取狀態失敗者一律拋錯, 不因陣列順序而改回true
        //  hit, 重疊之兩個索引(由小到大), 多對重疊者取最先判得之一對(第1個索引最小, 其次第2個索引最小), 沒有者為null
        let hit = null
        for (let i = 0; i < reals.length; i++) {
            for (let j = i + 1; j < reals.length; j++) {
                let ab = inside(i, j)
                let ba = inside(j, i)
                if ((ab || ba) && hit === null) {
                    hit = [i, j]
                }
            }
        }
        return returnDetail ? { overlap: hit !== null, indexes: hit } : hit !== null
    }
    catch (err) {
        if (!isFsFail(err)) {
            throw new Error(MSG_PATH_THROW)
        }
        let e = err.code !== null ? fsStateErr(MSG_REAL_FAIL, err.code) : new Error(MSG_REAL_FAIL) //原錯誤有錯誤碼者帶之(R-FS-STATE-01)
        if (returnDetail) {
            e.index = iFail
        }
        throw e
    }
}


export { pathOverlapWith }
export default fsIsPathOverlapCore
