import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import fsDepsOpt from './_fsDepsOpt.mjs'
import { rePipe, reNsUnc, isMissing } from './_fsLink.mjs'
import { realLocation } from './_fsRealLocation.mjs'


//N_HOP, 懸空連結依其目標續解之次數上限(同Linux之MAXSYMLINKS)
let N_HOP = 40


//reUpSeg, posix路徑(分隔字元只有'/')是否含'..'之段
let reUpSeg = /(?:^|\/)\.\.(?:\/|$)/


//reNsDrive, Windows之'\\?\'前綴之磁碟代號路徑('\\?\C:\…'): realpathSync.native對其磁碟根拋EISDIR, 故先去除前綴(Node之fs於Windows本即以'\\?\'形式存取解析後之路徑, 兩者指同一位置)
//  path.resolve('\\?\C:\')回'\\?\C:'(去除尾端分隔字元), 故亦收無尾端分隔字元之磁碟根, 去除前綴後補回'\'(否則'C:'為磁碟相對路徑)
let reNsDrive = /^\\\\\?\\[A-Za-z]:(?:\\|$)/

//deUnc, 依reNsUnc(定義與判準見_fsLink)去除前綴; 只於path為Windows語意時改寫(posix語意下該字串為一般之目錄名)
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
 * ①p非字串、空字串或含NUL字元者回傳null(R-FS-INVALID-PATH-01)；Windows具名管道(本機以\\.\pipe\或\\?\pipe\起首；遠端之\\伺服器\pipe\…與\\?\UNC\伺服器\pipe\…，其以'/'起首之寫法只於Windows)回傳null，不取其狀態(取狀態即連上管道並耗用一個連線)
 * ②以opt.path.resolve正規化(相對路徑以呼叫當下之工作目錄解析，'.'與'..'依字面消去，同Windows於解析連結之前即消去'..'之次序)；opt.path.sep為'/'(Linux、macOS)而p(或懸空連結之目標)含'..'者不先消去，改依作業系統之次序由左而右逐段解析：連結之後之'..'為其所指處之上層；不存在之段照寫法接上，其後之'..'退回一段(同GNU realpath -m)；Windows之'\\?\C:\…'前綴去除(Node之fs本即以該形式存取，兩者指同一位置)；'\\?\UNC\伺服器\分享…'於解析之前改寫為'\\伺服器\分享…'(懸空連結之目標亦同)，其'..'止於分享根；缺伺服器名或分享名者不改寫(只有伺服器名之'\\srv'會被解析為本機路徑)，伺服器名為'.'、'?'(裝置命名空間)者亦不改寫
 * ③自本身往上找第一個可解析者(opt.fs.realpathSync.native，無native者realpathSync)：本身可解析者回傳其實際位置；否則回傳「最近之既存上層之實際位置」接上其餘段(其餘段依所給之寫法，大小寫不變)
 * ④懸空連結(連結本身存在而其目標不存在，含目標已刪除之junction)：依連結之目標續解(相對之目標以連結所在之實際資料夾為基準)，再接上其餘段，至多續解40次(讀取40個連結之目標)，其後又遇懸空連結者(循環或鏈過長)回傳null。理由：寫入經懸空連結之路徑會落在其目標處(fs.writeFileSync等跟進連結)，以連結本身之位置判定「是否位於某資料夾內」會放行實際落在他處之寫入；同GNU realpath -m之語意
 * ⑤無法取得者回傳null，不拋錯；null不只代表「不存在」，亦包含「沒有權限」等讀不到之情形，兩者由回傳值分不出，要分辨者另以fsGetEntryKind取其狀態：各層皆不存在(如不存在之磁碟代號)、ENOENT與ENOTDIR以外之錯誤(無權限EACCES、EPERM，連結循環ELOOP等)、opt.path或opt.fs之回傳值不合(realpathSync回傳非字串、空字串、含NUL或非絕對路徑，readlinkSync回傳非字串、空字串或含NUL，dirname未往上)
 * 回傳之路徑：既存部分為實際位置(Windows下經realpathSync.native：展開8.3短名、解開junction與符號連結、還原實際大小寫、去除'\\?\'前綴；UNC管理分享如\\localhost\C$不改寫為磁碟代號)，尾端之未存在段依所給之寫法；不帶尾端分隔字元(根除外)
 * 限制：硬連結無從由路徑辨識(比對是否同一檔請用fsIsSameFile)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsRealPath.test.mjs Github}
 * @memberOf wsemi
 * @param {String} p 輸入路徑字串，須為非空字串且不含NUL字元，否則回傳null
 * @param {Object} opt 輸入設定物件，Core不自行匯入fs與path，須由呼叫端注入；opt須為一般物件(原型為Object.prototype或null)，相依只讀其自有屬性：非一般物件(陣列、函數、類別實例等)、相依為繼承而來或讀取拋錯(getter、已撤銷之Proxy)者同相依缺漏(R-FS-DEPS-01規則7)
 * @param {Object} opt.fs 輸入fs物件，須提供realpathSync、lstatSync、readlinkSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，同步拋出Error(訊息為'invalid opt.fs: must be an object providing realpathSync, lstatSync, readlinkSync'，不帶輸入值)
 * @param {Object} opt.path 輸入path物件，須提供resolve、dirname、basename、join，另讀sep(恰為'/'者依posix之次序解析'..'，未提供者依字面消去)；缺漏為相依無效，同步拋出Error(訊息為'invalid opt.path: must be an object providing resolve, dirname, basename, join')
 * @returns {String|null} 回傳實際位置之絕對路徑字串，無效路徑或無法取得(不存在，或沒有權限等讀不到之情形)回傳null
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
    let { fs, path } = fixed !== null ? fixed : fsDepsOpt(opt, ['fs', 'path'])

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

    //walkReal, posix語意(path.sep為'/')下含'..'之路徑p(自第hop次續解起): 依作業系統之次序由左而右逐段解析, '..'為「當時之實際位置」之上層(連結之後之'..'為其所指處之上層), 不先依字面消去
    //  cur恆為實際位置, 或其下尚不存在之路徑(不存在之段照寫法接上, 其後之'..'退回一段); 懸空連結依其目標續解, 次數與判準同下方之主流程
    let walkReal = (p, hop) => {
        let rp = (q) => (typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(q) : fs.realpathSync(q)) //同realLocation之取法
        let missingAsNull = (f) => {
            try {
                return f()
            }
            catch (err) {
                if (isMissing(err)) {
                    return null
                }
                throw err
            }
        }
        let cur = p.startsWith('/') ? '/' : rp(path.resolve('.'))
        let segs = p.split('/')
        while (segs.length > 0) {
            if (!okPath(cur) || !isAbsWith(cur, path)) {
                return null
            }
            let seg = segs.shift()
            if (seg === '' || seg === '.') {
                continue
            }
            if (seg === '..') {
                cur = dirUp(cur)
                continue
            }
            let next = path.join(cur, seg)
            let real = missingAsNull(() => rp(next))
            if (real !== null) {
                cur = real
                continue
            }
            let st = missingAsNull(() => fs.lstatSync(next))
            if (st === null || !st.isSymbolicLink()) {
                cur = next
                continue
            }
            if (hop === N_HOP) {
                return null
            }
            hop += 1
            let target = fs.readlinkSync(next)
            if (!okPath(target)) {
                return null
            }
            if (target.startsWith('/')) {
                cur = '/'
            }
            segs = [...target.split('/'), ...segs]
        }
        return okPath(cur) && isAbsWith(cur, path) ? cur : null
    }

    //判定中任何拋錯(權限、循環、注入之path與fs之回傳值不合)皆為無法取得, 回null不拋錯
    try {
        let isPosix = path.sep === '/'
        if (isPosix && reUpSeg.test(p)) {
            return walkReal(p, 0)
        }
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
            if (isPosix && reUpSeg.test(target)) {
                return walkReal([target.startsWith('/') ? target : `${loc.real}/${target}`, ...segs.slice(1)].join('/'), hop + 1)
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
