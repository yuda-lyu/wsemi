import fsParentDir from './_fsParentDir.mjs'
import { mkdirDeep } from './fsCreateFolderCore.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsDeps from './_chkFsDeps.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import isu8arr from './isu8arr.mjs'
import readNewKey from './_optNewKey.mjs'
import { fsStateErr } from './_fsErrMsg.mjs'
import { isProtectedFilePath, statOrNull, statFollowOrNull, fileId } from './_fsLink.mjs'
import { codeOf, tmpPathOf, readCoreOpt, wantErr, targetKind, followTarget, FOLLOW_FS, FOLLOW_PATH, commitTmp, finish, newState, ownedId, resultErrorOf } from './_fsSafe.mjs'


//原子寫入(暫存檔加rename)之單一實作, 內部共用不對外(R-FS-ATOMIC-01、R-FS-ATOMIC-02): fsWriteTextAtomic(Core)(utf-8文字)與fsWriteBufferAtomic(Core)(二進位)皆經此, 不各寫一份
//  opt之讀取(readCoreOpt)、占用類重試(retryBusy)、暫存名(tmpPathOf)、目標種類(targetKind)、暫存檔之清除與收尾(removeOwned、finish)皆為_fsSafe之單一實作(R-FS-SAFE-01), 與fs之Safe系共用
//  兩者之差別只有內容之檢查與寫入, 由KIND_TEXT、KIND_BUF宣告(fn為警告與opt讀取之函數名, chk為內容檢查: 回{ msg }(無效之說明字串)或{ data }(寫入之資料), enc為寫入之編碼, 無者不帶)


//內建(載入時取得): TypedArray之存取器與keys, 供判可讀與重建檢視(不經可被子類或呼叫端覆寫之屬性)
let rApply = Reflect.apply
let taProto = Object.getPrototypeOf(Uint8Array.prototype)
let getDesc = (k) => Object.getOwnPropertyDescriptor(taProto, k)
let taBuffer = getDesc('buffer').get
let taOffset = getDesc('byteOffset').get
let taLength = getDesc('byteLength').get
let taKeys = taProto.keys


//msgKindOf, 目標種類不合(資料夾、連結、特殊項目; 同fsCopyFileSafeCore之fpTar); nm為訊息所用之參數名稱(opt.name, 預設'fp')
let msgKindOf = (nm) => `invalid ${nm}: must be a file or not exist`


//msgParentOf, opt.createParent為false而上層資料夾不存在(或不是資料夾)
let msgParentOf = (nm) => `invalid ${nm}: must be in an existing folder`


//readView, buf之可讀檢視: 以內建keys判可讀(已分離之ArrayBuffer、可變長ArrayBuffer縮小後之越界檢視與長度追蹤越界皆拋TypeError), 再以內建存取器取buffer、byteOffset、byteLength重建一份Uint8Array供寫入(子類覆寫之byteLength、檢查後之再改寫皆不影響寫入之範圍); 不可讀回null
function readView(v) {
    try {
        rApply(taKeys, v, [])
        return new Uint8Array(rApply(taBuffer, v, []), rApply(taOffset, v, []), rApply(taLength, v, []))
    }
    catch (err) {
        return null
    }
}


//KIND_TEXT, utf-8文字: 內容須為字串(空字串為有效內容), 以utf-8寫入
let KIND_TEXT = {
    fn: 'fsWriteTextAtomic',
    chk: (c) => (typeof c === 'string' ? { data: c } : { msg: 'invalid c: must be a string' }),
    enc: 'utf8',
}


//KIND_BUF, 二進位: 內容須為Uint8Array(Node之Buffer屬之; 經isu8arr以內部槽判定, 不讀可偽造之Symbol.toStringTag)且可讀, 逐位元組寫入不帶編碼; 長度0為有效內容; 底層為SharedArrayBuffer者照收(寫入期間他執行緒改寫為已知限制)
let KIND_BUF = {
    fn: 'fsWriteBufferAtomic',
    chk: (c) => {
        if (!isu8arr(c)) {
            return { msg: 'invalid buf: must be a Uint8Array' }
        }
        let data = readView(c)
        if (data === null) {
            return { msg: 'invalid buf: must be readable binary' }
        }
        return { data }
    },
    enc: '',
}


//msOfTime, opt.mtime之毫秒數: 有限數(原始數字)或有效之Date(以內部槽取值, 不經可被覆寫之方法), 其餘(NaN、Infinity、Invalid Date、字串等)回null
let getTime = Date.prototype.getTime
function msOfTime(v) {
    if (typeof v !== 'number') {
        try {
            v = rApply(getTime, v, [])
        }
        catch (err) {
            return null
        }
    }
    return Number.isFinite(v) ? v : null
}


//setMtime, 就位之前把暫存檔之修改時間設為ms並回讀核對(R-FS-ATOMIC-04), 設不了者拋錯
//  負值(1970年以前)以Date給: Node把負之數字當成現在. 其餘以秒數給而保留毫秒以下之小數
//  回讀與所給相差逾MTIME_TOL者視為設不了: 超出檔案系統或Node所能表示之範圍者(Windows為1970~2106年以外)不會報錯而得到另一個時刻. 容許之差為各檔案系統之時間單位(FAT為2秒)
let MTIME_TOL = 2000
function setMtime(tmp, ms, fs) {
    fs.utimesSync(tmp, new Date(), ms < 0 ? new Date(ms) : ms / 1000)
    let s = statOrNull(tmp, { fs })
    if (s === null || !(Math.abs(s.mtimeMs - ms) <= MTIME_TOL)) {
        throw fsStateErr('invalid opt.mtime: must be a time that the file system can store', 'EINVAL')
    }
}


//modeToKeep, 取代既有一般檔時沿用之權限位元(0o000~0o777; setuid、setgid、sticky不沿用), 供暫存檔以之建立(R-FS-ATOMIC-05): 只於非Windows語意(Windows之mode只反映唯讀屬性, 維持現行; 依path.sep判定, 未給path者依執行平台);
//  目標不存在、不是一般檔或狀態未給mode(注入之fs)者為null(新檔維持預設); 讀不到狀態者拋原錯誤(R-FS-STATE-01): 不得因讀不到而改以預設之較寬權限寫入
function modeToKeep(tar, { fs, path }) {
    let sep = path ? path.sep : undefined
    if (typeof sep === 'string' ? sep === '\\' : typeof process !== 'undefined' && process.platform === 'win32') {
        return null
    }
    let s = statOrNull(tar, { fs })
    if (s === null || !s.isFile() || typeof s.mode !== 'number') {
        return null
    }
    return s.mode & 0o777
}


//applyMode, 建立暫存檔時被umask拿掉之權限位元補回, 使之恰為mode(R-FS-ATOMIC-05): 建立即帶mode(只會較窄, 不先寬後窄), 此處只在少了位元時經描述子設定;
//  以O_NOFOLLOW開啟且只改本次建立者(描述子之識別同id, 且只有一個名稱), 暫存名被換成連結或他檔之硬連結者不改到他檔; 狀態以描述子取得, 不另對暫存名取狀態;
//  設不了(檔案系統不支援、開啟失敗、注入之fs未提供constants、openSync、fstatSync、fchmodSync、closeSync)照常寫入, 權限維持建立時者; 沿用之權限不含擁有者讀寫位元而被umask拿掉位元者(非root開啟不了)亦同
function applyMode(tmp, mode, id, fs) {
    if (id === null || typeof fs.closeSync !== 'function') { //無識別者認不出是否本次建立者; 不能關閉者不開啟
        return
    }
    try {
        let c = fs.constants
        let fd = fs.openSync(tmp, c.O_NOFOLLOW | ((mode & 0o400) !== 0 ? c.O_RDONLY : c.O_WRONLY))
        try {
            let t = fs.fstatSync(fd, { bigint: true })
            if (fileId(t) === id && Number(t.nlink) === 1 && (Number(t.mode) & 0o777) !== mode) {
                fs.fchmodSync(fd, mode)
            }
        }
        finally {
            fs.closeSync(fd)
        }
    }
    catch (err) {} //不支援(ENOTSUP、EPERM、ENOSYS等)、開啟失敗(如mode無擁有者讀寫位元)或缺相依: 權限只會較窄, 照常寫入
}


//以下三函數為寫入目標之判定, 供work與fsChkFileTarget(Core)之opt.atomic共用(R-FS-TARGET-01規則8): 檢測與實寫同一份實作, 不得另寫一份


//fpMsgOf, fp之字面判定: 必須參數(非字串、空字串、含NUL; R-FS-INVALID-PATH-01), 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收; 合格回null, 不回顯輸入值
function fpMsgOf(fp, nm) {
    let msg = chkFsPath(fp, nm)
    if (msg) {
        return msg
    }
    return isProtectedFilePath(fp) ? `invalid ${nm}: must be a file path` : null
}


//resolveTar, 由fp得實際寫入位置並判其名稱與種類, 回傳{ error }或{ tar }; 讀不到狀態者拋原錯誤(R-FS-STATE-01)
function resolveTar(fp, nm, { fs, path, followLink }) {

    //check, 將建立之路徑含Windows上其他程式無法開啟或刪除之名稱者, 於取狀態與建立之前依字面拒收(R-FS-WINNAME-01)
    let msgName = chkFsWinName(fp, nm, { path })
    if (msgName) {
        return { error: msgName }
    }

    //tar, 實際寫入位置: followLink為true而fp為連結者為其所指之位置(連結本身保留), 其餘即fp; 解不出者(循環等)照連結拒收, 所指之位置同樣檢查名稱(其目標尚不存在時將於該處建立)
    let tar = fp
    if (followLink) {
        tar = followTarget(fp, { fs, path })
        if (tar === null) {
            return { error: wantErr({ kind: 'link' }, 'file', msgKindOf(nm)) }
        }
        let msgTar = chkFsWinName(tar, nm, { path })
        if (msgTar) {
            return { error: msgTar }
        }
    }

    //check, 目標須不存在或為一般檔案(含硬連結: 改名只取代此一目錄項); 資料夾、連結(符號連結、junction、掛載點型目錄連結: 不經連結寫入其指向, 亦不取代連結本身; followLink為true者已換成其所指之位置)、特殊項目拒收, 不重試(同fsCopyFileSafeCore)
    let kindTar = targetKind(tar, { fs })
    if (kindTar !== 'none' && kindTar !== 'file') {
        return { error: wantErr({ kind: kindTar }, 'file', msgKindOf(nm)) }
    }
    return { tar }
}


//parentErrOf, opt.createParent為false者之上層資料夾fd(排程第917項, gm916b裁5): 須為資料夾(跟進連結, 只取statSync), 合格回null, 否則回msgParentOf之錯誤(不存在為ENOENT, 為檔案等為ENOTDIR), 讀不到狀態者拋原錯誤(R-FS-STATE-01)
function parentErrOf(fd, nm, fs) {
    let s = statFollowOrNull(fd, { fs })
    if (s === null || !s.isDirectory()) {
        return wantErr({ kind: s === null ? 'none' : 'other' }, 'folder', msgParentOf(nm))
    }
    return null
}


//work, 寫入主流程, 成功回傳結果物件, 失敗拋錯(輸入無效回結果物件), 由fsWriteAtomic統一轉為結果物件與收尾
function work(fp, c, opt, st, kind, fixed) {

    //opt, 經readCoreOpt(不拋錯; opt非一般物件或不可讀者各鍵視為未給, V4丙): fs、path(對外函數固定為內建)、onTrace、retries、createParent(排程第917項)、followLink、name(R-FS-ATOMIC-03)
    let o = readCoreOpt(kind.fn, opt, fixed, false, true, true, false, false, { name: 'fp' })
    let fs = o.fs
    let nm = o.name
    st.fs = fs
    st.trace = o.trace
    st.retries = o.retries
    st.dctx = o.dctx //診斷出口之快照(R-FS-DIAG-01, 與警告同一次讀取; label依kind.fn)
    let mt = readNewKey(opt, 'mtime', (v) => msOfTime(v) !== null, 'a finite number of milliseconds or a valid Date') //嚴格鍵: 給了而無效者拒收而不略過
    let ms = mt.v === undefined ? null : msOfTime(mt.v) //於入口換成毫秒數, 其後Date被改寫不影響

    //check, fp之字面(fpMsgOf)
    let msgFp = fpMsgOf(fp, nm)
    if (msgFp) {
        return { error: msgFp }
    }

    //check, 內容(文字為字串, 二進位為可讀之Uint8Array), 先於相依檢查與任何檔案作業
    let ck = kind.chk(c)
    if (ck.msg) {
        return { error: ck.msg }
    }

    //check, opt.mtime給了而無效
    if (mt.err !== null) {
        return { error: mt.err }
    }

    //check, 注入之fs缺漏為相依無效(R-FS-DEPS-01), 先於任何檔案作業; lstatSync供判目標種類與暫存檔之識別, unlinkSync供失敗時清除暫存檔; opt.createParent為false者另需statSync(上層資料夾之判定跟進連結), opt.followLink為true者另需解析連結之方法與path, 給opt.mtime者另需utimesSync
    let needFs = ['lstatSync', 'mkdirSync', 'writeFileSync', 'renameSync', 'unlinkSync', ...(o.createParent ? [] : ['statSync']), ...(o.followLink ? FOLLOW_FS : []), ...(ms === null ? [] : ['utimesSync'])]
    let msgDeps = chkFsDeps({ fs, path: o.path }, o.followLink ? { fs: needFs, path: FOLLOW_PATH } : { fs: needFs })
    if (msgDeps) {
        return { error: msgDeps }
    }

    //tar, 實際寫入位置(opt.followLink為true者為連結所指之位置), 其名稱與種類不合者拒收(resolveTar)
    let rt = resolveTar(fp, nm, { fs, path: o.path, followLink: o.followLink })
    if (rt.error) {
        return { error: rt.error }
    }
    let tar = rt.tar

    //fd, 上層資料夾(依平台推導, R-FS-PARENT-01)不存在則建立(recursive: 已存在之資料夾或指向資料夾之連結不視為錯誤; 沒有要建立之資料夾(純檔名即本進程工作目錄、UNC根)時為''而不建立), 失敗即回報建立之錯誤
    //  opt.createParent為false者不建立(排程第917項, gm916b裁5): 上層須為資料夾, 否則回報parentErrOf之錯誤, 不建立任何項目
    let fd = fsParentDir(tar, { path: o.path })
    if (fd !== '') {
        if (o.createParent) {
            mkdirDeep(fd, fs)
        }
        else {
            let errParent = parentErrOf(fd, nm, fs)
            if (errParent !== null) {
                return { error: errParent }
            }
        }
    }

    //check, 寫入前重判內容(774b外審sol R13): 入口檢查之後, Core之注入fs(lstatSync、mkdirSync)與opt.path可執行呼叫端之程式而使緩衝區分離或縮小, 失效之檢視會被寫成較短或0位元組; 重判至寫入之間無呼叫端之程式
    ck = kind.chk(c)
    if (ck.msg) {
        return { error: ck.msg }
    }

    //mode, 取代既有一般檔時沿用之權限位元(非Windows, R-FS-ATOMIC-05), 於建立暫存檔之前取得
    let mode = modeToKeep(tar, { fs, path: o.path })

    //write, 以排他方式(flag 'wx')建立與目標同資料夾之暫存檔(暫存名之格式見_fsSafe之tmpPathOf): 同名項目已存在(EEXIST, 含預放之硬連結或連結)者非本次建立, 不經之寫入亦不清除; 其他失敗由收尾清除
    let tmp = tmpPathOf(tar)
    st.why = 'write'
    st.tmp = tmp
    let wopt = kind.enc ? { encoding: kind.enc, flag: 'wx' } : { flag: 'wx' }
    try {
        fs.writeFileSync(tmp, ck.data, mode === null ? wopt : { ...wopt, mode })
    }
    catch (err) {
        if (codeOf(err) === 'EEXIST') {
            st.tmp = ''
        }
        else {
            st.tmpId = ownedId(tmp, fs) //建立中途失敗(本次排他建立之暫存檔已存在而寫入未完成)者亦於失敗當下記其識別, 供清除前比對(第802項③: 取不到識別者不刪; 未建立者清除時為不存在)
        }
        throw err
    }
    st.tmpId = ownedId(tmp, fs) //就位前與清除前比對, 已被他方換掉者不就位亦不刪(記入leftovers); 取不到者清除時不刪(記入leftovers, 第802項③)
    if (mode !== null) {
        applyMode(tmp, mode, st.tmpId, fs)
    }

    //mtime, 於就位之前設定(改名不改變修改時間), 目標檔自出現起即為所給之時間; 失敗者不就位, 由收尾清除暫存檔
    if (ms !== null) {
        setMtime(tmp, ms, fs)
    }

    //commit, 以暫存檔改名取代目標檔(取代目錄項, 不就地覆寫; commitTmp: 每次嘗試前重判目標種類與暫存檔之識別), 占用類錯誤重試(step 'commit'), 其餘錯誤立即停止; 用盡即失敗, 不退回就地覆寫
    st.why = 'rename'
    commitTmp(tmp, tar, st, msgKindOf(nm))
    st.tmp = '' //暫存檔已成為目標檔
    st.why = 'renamed'

    return { success: fp }
}


//fsWriteAtomic, 原子寫入之完整流程(含全部失敗路徑之收尾), 回傳結果物件, 不同步拋錯; kind為KIND_TEXT或KIND_BUF, fixed為對外函數固定之{ fs, path }(Core為null)
function fsWriteAtomic(fp, c, opt, kind, fixed) {
    let st = newState()
    let res = null

    //work, 全部讀取與操作置於同一try內: 注入之fs可拋錯, 於try外即成同步拋錯
    try {
        res = work(fp, c, opt, st, kind, fixed)
    }
    catch (err) {
        res = {
            error: resultErrorOf(err, st), //Error或非空字串原樣, 其餘(null、undefined等)轉字串, 恆為truthy; 原生錯誤於此單一淨化點經診斷出口一次(R-FS-DIAG-01, 主控裁示4: label依對外函數名, detail.step依st.why)
        }
    }

    //finish, 清除尚未取代目標之暫存檔(經removeOwned: 重試、只刪本次建立者, 無法清除者附leftovers), 通知done
    return finish(res, st)
}


export {
    KIND_TEXT,
    KIND_BUF,
    fpMsgOf,
    resolveTar,
    parentErrOf
}
export default fsWriteAtomic
