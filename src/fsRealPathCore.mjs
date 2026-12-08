import get from 'lodash-es/get.js'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import { rePipe, isMissing } from './_fsLink.mjs'
import { realLocation } from './_fsRealLocation.mjs'


//N_HOP, 懸空連結依其目標續解之次數上限(同Linux之MAXSYMLINKS)
let N_HOP = 40

//reNsDrive, Windows之'\\?\'前綴之磁碟代號路徑('\\?\C:\…'): realpathSync.native對其磁碟根拋EISDIR, 故先去除前綴(Node之fs於Windows本即以'\\?\'形式存取解析後之路徑, 兩者指同一位置)
//  path.resolve('\\?\C:\')回'\\?\C:'(去除尾端分隔字元), 故亦收無尾端分隔字元之磁碟根, 去除前綴後補回'\'(否則'C:'為磁碟相對路徑)
let reNsDrive = /^\\\\\?\\[A-Za-z]:(?:\\|$)/

//reNsUnc, '\\?\'前綴之UNC路徑('\\?\UNC\伺服器\分享…'): path.resolve視'\\?\UNC'為根, '..'可消去至分享根之上, 故須於解析之前去除前綴為'\\伺服器\分享…'(其'..'止於分享根)
//  伺服器與分享名皆須非空才改寫: 只有伺服器名之'\\srv'會被path.resolve當成目前磁碟之本機路徑; 伺服器名'.'、'?'為裝置命名空間, 亦不改寫
let reNsUnc = /^[\\/]{2}\?[\\/]unc[\\/](?![.?](?:[\\/]|$))(?=[^\\/]+[\\/]+[^\\/])/i


//deUnc, 依reNsUnc去除前綴; 只於path為Windows語意時改寫(posix語意下該字串為一般之目錄名)
function deUnc(s, path) {
    if (!reNsUnc.test(s) || !path.resolve('//a/b').startsWith('\\\\')) {
        return s
    }
    return s.replace(reNsUnc, '\\\\')
}


//okPath, 注入之fs回傳之路徑(realpathSync之結果、readlinkSync之目標)須為非空且不含NUL字元之字串, 否則為回傳不合
function okPath(s) {
    return typeof s === 'string' && s !== '' && s.indexOf('\u0000') < 0
}


//isAbsWith, s是否為絕對路徑: 以兩個不同之基準解析結果相同判定(只用注入之path.resolve, 不改寫s)
//  基準之層數(1+s.length)多於s所能消去之層數(每個'..'至少2字元), 使'..'、'../x'等相對路徑無法消去至根而誤判為絕對
function isAbsWith(s, path) {
    let deep = '/x'.repeat(s.length)
    return path.resolve('/a' + deep, s) === path.resolve('/b' + deep, s)
}


/**
 * 後端nodejs取得路徑之實際位置，含尚未存在之路徑
 *
 * 依序(R-FS-REALPATH-01)：
 * ①p非字串、空字串或含NUL字元者回傳null(R-FS-INVALID-PATH-01)；Windows具名管道(以\\.\pipe\或\\?\pipe\起首)回傳null，不取其狀態(取狀態即連上管道並耗用一個連線)
 * ②以opt.path.resolve正規化(相對路徑以呼叫當下之工作目錄解析，'.'與'..'依字面消去)；Windows之'\\?\C:\…'前綴去除(Node之fs本即以該形式存取，兩者指同一位置)；'\\?\UNC\伺服器\分享…'於解析之前改寫為'\\伺服器\分享…'(懸空連結之目標亦同)，其'..'止於分享根；缺伺服器名或分享名者不改寫(只有伺服器名之'\\srv'會被解析為本機路徑)，伺服器名為'.'、'?'(裝置命名空間)者亦不改寫
 * ③自本身往上找第一個可解析者(opt.fs.realpathSync.native，無native者realpathSync)：本身可解析者回傳其實際位置；否則回傳「最近之既存上層之實際位置」接上其餘段(其餘段依所給之寫法，大小寫不變)
 * ④懸空連結(連結本身存在而其目標不存在，含目標已刪除之junction)：依連結之目標續解(相對之目標以連結所在之實際資料夾為基準)，再接上其餘段，至多續解40次(讀取40個連結之目標)，其後又遇懸空連結者(循環或鏈過長)回傳null。理由：寫入經懸空連結之路徑會落在其目標處(fs.writeFileSync等跟進連結)，以連結本身之位置判定「是否位於某資料夾內」會放行實際落在他處之寫入；同GNU realpath -m之語意
 * ⑤無法取得者回傳null，不拋錯：各層皆不存在(如不存在之磁碟代號)、ENOENT與ENOTDIR以外之錯誤(無權限EACCES、EPERM，連結循環ELOOP等)、opt.path或opt.fs之回傳值不合(realpathSync回傳非字串、空字串、含NUL或非絕對路徑，readlinkSync回傳非字串、空字串或含NUL，dirname未往上)
 * 回傳之路徑：既存部分為實際位置(Windows下經realpathSync.native：展開8.3短名、解開junction與符號連結、還原實際大小寫、去除'\\?\'前綴；UNC管理分享如\\localhost\C$不改寫為磁碟代號)，尾端之未存在段依所給之寫法；不帶尾端分隔字元(根除外)
 * 限制：'..'依字面消去(同path.resolve與本套件fs家族組路徑之方式)，POSIX上「連結之後接'..'」者作業系統依連結目標之上層解析，結果可能不同；硬連結無從由路徑辨識(比對是否同一檔請用fsIsSameFile)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRealPath.test.mjs Github}
 * @memberOf wsemi
 * @param {String} p 輸入路徑字串，須為非空字串且不含NUL字元，否則回傳null
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs與path，須由呼叫端注入
 * @param {Object} opt.fs 輸入fs物件，須提供realpathSync、lstatSync、readlinkSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing realpathSync, lstatSync, readlinkSync'，不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供resolve、dirname、basename、join；缺漏為相依無效，同步拋出Error(訊息為'invalid opt.path: must be an object providing resolve, dirname, basename, join')
 * @returns {String|null} 回傳實際位置之絕對路徑字串，無效路徑或無法取得回傳null
 * @example
 * need test in nodejs.
 *
 * //see fsRealPath
 *
 */
function fsRealPathCore(p, opt = {}) {
    return realPathWith(p, opt, null)
}


//realPathWith, fsRealPathCore與對外fsRealPath共用之單一實作: fixed為對外函數固定之內建{ fs, path }(不讀opt.fs、opt.path), Core為null(取opt.fs、opt.path)
function realPathWith(p, opt, fixed) {

    //check, 無效路徑回null(R-FS-INVALID-PATH-01), 先於相依檢查
    if (chkFsPath(p, 'p') !== null) {
        return null
    }

    //fs, path
    let fs = fixed !== null ? fixed.fs : get(opt, 'fs')
    let path = fixed !== null ? fixed.path : get(opt, 'path')

    //check, 注入之fs、path缺漏為相依無效(R-FS-DEPS-01), 同步拋出Error
    let msgDeps = chkFsDeps({ fs, path }, { fs: ['realpathSync', 'lstatSync', 'readlinkSync'], path: ['resolve', 'dirname', 'basename', 'join'] })
    if (msgDeps) {
        throw new Error(msgDeps)
    }

    //check, Windows具名管道不取狀態
    if (rePipe.test(p)) {
        return null
    }

    //dirUp, 往上一層: dirname回傳非字串或不短於原值者(注入之path不合)視同已到根而回原值; 實際之dirname只在根回傳原值, 其餘必較短, 故對實際之path不變
    let dirUp = (c) => {
        let up = path.dirname(c)
        return typeof up === 'string' && up.length < c.length ? up : c
    }

    //pathUp, 交給realLocation之path: 以dirUp取代dirname, 使其往上之迴圈必止(realLocation本身不改, 與_fsOverlap共用之判定逐位不變)
    let pathUp = { resolve: (...a) => path.resolve(...a), dirname: dirUp }

    //判定中任何拋錯(權限、循環、注入之path與fs之回傳值不合)皆為無法取得, 回null不拋錯
    try {
        let cur = path.resolve(deUnc(p, path))
        for (let hop = 0; ; hop++) {
            if (typeof cur !== 'string') {
                return null
            }
            if (reNsDrive.test(cur)) {
                cur = cur.slice(4)
                if (cur.length === 2) {
                    cur += '\\' //磁碟根'C:'補為'C:\'
                }
            }
            if (rePipe.test(cur)) {
                return null //續解之目標為具名管道
            }

            //loc, 最近之可解析者
            let loc = realLocation(cur, { fs, path: pathUp })
            if (loc === null || !okPath(loc.real) || !isAbsWith(loc.real, path)) {
                return null
            }
            if (loc.whole) {
                return loc.real
            }

            //segs, 自可解析者至本身之其餘段(依所給之寫法)
            let segs = []
            let c = path.resolve(cur)
            while (c !== loc.at) {
                let up = dirUp(c)
                if (up === c) {
                    return null //至根仍不在可解析者之下(含注入之path之dirname未往上)
                }
                segs.unshift(path.basename(c))
                c = up
            }

            //first, 第一個未能解析之段之實際位置: 為懸空連結者依其目標續解, 否則直接接上其餘段
            let first = path.join(loc.real, segs[0])
            let st = null
            try {
                st = fs.lstatSync(first)
            }
            catch (err) {
                if (!isMissing(err)) {
                    return null
                }
            }
            if (st === null || !st.isSymbolicLink()) {
                return path.join(loc.real, ...segs)
            }
            if (hop === N_HOP) {
                return null //已續解N_HOP次而又遇懸空連結(循環或鏈過長), 不再讀取其目標
            }
            let target = fs.readlinkSync(first)
            if (!okPath(target)) {
                return null //注入之fs回傳不合
            }
            cur = path.resolve(loc.real, deUnc(target, path), ...segs.slice(1))
        }
    }
    catch (err) {
        return null
    }
}


export { realPathWith }
export default fsRealPathCore
