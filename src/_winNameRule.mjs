import isWinDevName from './_winDevName.mjs'
import chkOrmStr from './chkOrmStr.mjs'


//本檔為內部使用, 不由index匯出: 路徑是否含Windows上其他程式無法開啟或刪除之名稱之字面判定(R-FS-WINNAME-01之單一實作), 供_chkFsWinName(寫檔函數之入口)與_chkPathMsg(chkPath)共用; 另有兩者共用之孤立代理碼元(msgLone)與Windows不允許之字元(badCharAt)之判定(R-FS-WINNAME-01規則8)
//  自_chkFsWinName、_fsParentDir、_fsLink移出: getOptReader之rd.strictPath經_chkPathMsg用本判定, 而_fsParentDir與_fsLink之匯入鏈會回到getOptReader; 故本檔只匯入_winDevName與chkOrmStr(兩者不匯入任何模組)


//isSep, Windows之分隔字元
function isSep(c) {
    return c === '/' || c === '\\'
}


//rootOfWin32, 回傳根之結束位置: UNC(兩個分隔字元起首之server與share)、磁碟代號或單一分隔字元; 無根為-1, 整串即UNC根時回null
function rootOfWin32(fp) {
    let len = fp.length
    if (isSep(fp[0])) {
        if (!isSep(fp[1])) {
            return 1
        }
        //skip, 自位置j起略過符合(分隔字元與否)之字元, 回傳停下之位置
        let skip = (j, sep) => {
            while (j < len && isSep(fp[j]) === sep) {
                j++
            }
            return j
        }
        let a = skip(2, false) //server
        if (a >= len || a === 2) {
            return 1
        }
        let b = skip(a, true)
        if (b >= len || b === a) {
            return 1
        }
        let c = skip(b, false) //share
        if (c === len) {
            return null //只有UNC根
        }
        return c === b ? 1 : c + 1
    }
    if (/^[A-Za-z]:/.test(fp)) {
        return len > 2 && isSep(fp[2]) ? 3 : 2
    }
    return -1
}


//rootWin32, 路徑之根, 判定同Node之path.win32.parse之root: UNC根(\\server\share\)、磁碟代號('C:'、'C:\')、單一分隔字元, 無根為''
function rootWin32(fp) {
    if (fp.length === 1) {
        return isSep(fp) ? fp : ''
    }
    let rootEnd = rootOfWin32(fp)
    if (rootEnd === null) {
        return fp
    }
    return rootEnd === -1 ? '' : fp.slice(0, rootEnd)
}


//reLocalPipe, 本機之Windows具名管道: \\.\pipe\、\\?\pipe\起首
let reLocalPipe = /^[\\/]{2}[.?][\\/]pipe[\\/]/i


//rePrefix, 命名空間前綴'\\?\'、'\\.\'(分隔字元'/'亦可); rePrefixUnc, 其後之'UNC\'
let rePrefix = /^[\\/]{2}([.?])[\\/]+/
let rePrefixUnc = /^unc[\\/]+/i


//segsOf, 路徑之各段名稱: 去除命名空間前綴、磁碟代號、UNC之伺服器名與分享名(根之判定見rootWin32), 以兩種分隔字元分段並去除空段, 再只看字面消去'.'與'..'
//  '..'與其前一段皆去除, 其前沒有名稱者(根以上、相對路徑之開頭)只去除'..'本身(不是名稱, 去除或保留皆不影響判定); '\\?\'起首者不消去(各段照字面判定), norm為true者亦消去(Node之fs於交給系統前即已消去, 被消去之段不影響能否寫入)
function segsOf(fp, norm = false) {
    let m = rePrefix.exec(fp)
    let t = fp
    if (m !== null) {
        t = t.slice(m[0].length).replace(rePrefixUnc, '\\\\') //'\\?\UNC\伺服器\分享'還原為'\\伺服器\分享'
    }
    let root = rootWin32(t)
    let segs = t.slice(root.length).split(/[\\/]/).filter((s) => s !== '')
    if (m !== null && m[1] === '?' && !norm) {
        return segs
    }
    let rs = []
    for (let s of segs) {
        if (s === '..') {
            rs.pop()
        }
        else if (s !== '.') {
            rs.push(s)
        }
    }
    return rs
}


//isBadSeg, 單一段是否為不得建立之名稱: 取第一個冒號之前之部分(其後為NTFS之資料流名稱); 以點或半形空白結尾(含整段為空白、'...')者, 或保留裝置名而不含點者('con.txt'等含副檔名者其他程式可正常開啟與刪除, 允許); 空字串、'.'、'..'不判定
function isBadSeg(seg) {
    let i = seg.indexOf(':')
    let s = i < 0 ? seg : seg.slice(0, i)
    if (s === '' || s === '.' || s === '..') {
        return false
    }
    let c = s[s.length - 1]
    return c === '.' || c === ' ' || (!s.includes('.') && isWinDevName(s))
}


/**
 * 路徑任一段是否為Windows上其他程式無法開啟或刪除之名稱，內部共用不對外(R-FS-WINNAME-01)
 *
 * 只看字面，不判定平台(由呼叫端決定是否適用Windows語意)；本機具名管道('\\.\pipe\'、'\\?\pipe\'起首)整條不判定
 *
 * @param {String} fp 輸入路徑字串(呼叫端已檢核為非空字串)
 * @returns {Boolean} 回傳是否含此類名稱布林值
 */
function hasBadWinName(fp) {
    return !reLocalPipe.test(fp) && segsOf(fp).some(isBadSeg)
}


//reBadChar, Windows不允許於名稱之字元: 控制字元(0x00~0x1F)與<>:"|?*
let reBadChar = /[\u{0}-\u{1f}<>:"|?*]/u // eslint-disable-line no-control-regex


//badCharAt, 路徑之何處含Windows不允許於名稱之字元, 回傳{ last, parent }(最末段、上層各段); 各段之切分同hasBadWinName而一律消去'.'與'..', 故'\\?\'、磁碟代號、UNC之伺服器名與分享名不在判定之列, 本機具名管道整條不判定
//  上層段含之者於Windows無從存在亦無從建立; 最末段含冒號者系統當成冒號前之檔之附屬資料流, 寫入失敗後會留下該檔之空檔, 含其餘字元者到開檔時才得ENOENT; 其他平台為合法名稱, 由呼叫端決定是否適用
function badCharAt(fp) {
    if (reLocalPipe.test(fp)) {
        return { last: false, parent: false }
    }
    let segs = segsOf(fp, true)
    let last = segs.pop()
    return { last: last !== undefined && reBadChar.test(last), parent: segs.some((s) => reBadChar.test(s)) }
}


//msgWinName, 拒收之說明字串(寫檔函數與chkPath共用同一字面, 不帶輸入值; 以下各msg*同)
function msgWinName(name) {
    return `invalid ${name}: must not contain a name that is reserved on Windows or ends with a dot or space`
}


//msgFilePath, 最末段不可作為檔名
function msgFilePath(name) {
    return `invalid ${name}: must be a file path`
}


//msgBadParent, 資料夾名稱含Windows不允許之字元
function msgBadParent(name) {
    return `invalid ${name}: must not contain a parent folder name with control characters or <>:"|?*`
}


//msgBadName, 最末段含Windows不允許之字元而不知其為檔案或資料夾者(chkPath之opt.winName); 寫檔函數知道種類, 檔案為msgFilePath, 資料夾為msgBadParent
function msgBadName(name) {
    return `invalid ${name}: must not contain a name with control characters or <>:"|?*`
}


//msgLone, 路徑含孤立之代理碼元(UTF-16代理對只剩一半)者回說明字串, 否則回null; 系統以U+FFFD取代之, 兩個不同之路徑可落在同一檔, 後者覆蓋前者; 判定委派單一擁有者chkOrmStr(R-ORMSTR-01), NUL不在此判定(由_chkFsPath先行拒收)
function msgLone(fp, name) {
    return chkOrmStr(fp, { nul: false }) === null ? null : `invalid ${name}: must not contain a lone surrogate`
}


//msgBadChar, 路徑任一段含Windows不允許於名稱之字元者(badCharAt)回說明字串, 否則回null; 不判定平台. isFolder為路徑本身是否為資料夾: 最末段含之者, 檔案為msgFilePath, 資料夾則與其上層同為資料夾名稱而用msgBadParent
function msgBadChar(fp, name, isFolder) {
    let at = badCharAt(fp)
    if (at.last && !isFolder) {
        return msgFilePath(name)
    }
    return at.last || at.parent ? msgBadParent(name) : null
}


export { isSep, rootOfWin32, rootWin32, reLocalPipe, segsOf, hasBadWinName, badCharAt, msgWinName, msgFilePath, msgBadParent, msgBadName, msgLone, msgBadChar }
