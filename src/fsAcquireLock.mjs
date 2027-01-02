import fs from 'fs'
import path from 'path'
import get from 'lodash-es/get.js'
import getOptReader from './_getOptReaderBase.mjs'
import readUseSync from './_readUseSync.mjs'
import isestr from './isestr.mjs'
import genID from './genID.mjs'
import cst from './_const.mjs'
import nowMono from './_nowMono.mjs'
import chkFsPath from './_chkFsPath.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import fsCreateFolderCore from './fsCreateFolderCore.mjs'
import { statOrNull, isProtectedPath } from './_fsLink.mjs'
import { BUSY_CODES, codeOf, drive, entryOf, wantErr } from './_fsSafe.mjs'
import { fsStateErr, fsErrAs } from './_fsErrMsg.mjs'
import { fsDiagCtxRd, fsDiagFlush, toResultErrorDiag, withCause } from './_fsDiag.mjs'


//規則見sgud/rule/rulebook_lock.md之R-FS-LOCK-01
//持有以作業系統之檔案鎖表示: 以node:sqlite對鎖檔開啟獨占交易(BEGIN EXCLUSIVE)而不提交, 行程或執行緒結束時由系統釋放; 鎖檔恆為0位元組且永不刪除、永不改名
//持有者資訊另存holder.json, 只在持有鎖時改寫, 正常釋放即刪除: 取得時仍在者即為前手未正常釋放


//KEYS, 可給之鍵
let KEYS = ['waitMs', 'peek', 'useSync', 'funLog', 'logDetail']


//MS_BUSY, 遇占用時至少重試之毫秒數: 他方查看現況(opt.peek)或同時只試一次者皆短暫持鎖, 不重試則兩方都被回報占用而無人持有
let MS_BUSY = 50


//TRY_ROUND, 上列期間內每幾次嘗試才等待一次: Windows上等待1毫秒實際約需15毫秒, 每次皆等待者50毫秒內只有三四次嘗試, 他方反覆查看時仍可能每次都撞上
let TRY_ROUND = 4


//MS_IO, holder.json讀寫遇占用類錯誤碼(Windows上他方正在讀取)時重試之上限毫秒數
let MS_IO = 2000


//TOOK_MAX, took之筆數上限, 超過者捨去最舊者
let TOOK_MAX = 10000


//SQLITE_BUSY、SQLITE_READONLY與不支援鎖定者(IOERR、PROTOCOL、NOLFS)之主要結果碼(errcode之低8位元)
let RC_BUSY = 5
let RC_READONLY = 8
let RC_NO_LOCK = [10, 15, 22]


//固定訊息(不帶路徑與輸入值)
let MSG_FD = 'invalid fd: must be a folder path other than a root, . or ..'
let MSG_FD_KIND = 'invalid fd: must be a folder or not exist'
let MSG_PEEK = 'invalid opt.peek: must be a boolean'
let MSG_LOCKED = 'locked by another holder'
let MSG_NO_SQLITE = 'not available: node:sqlite is required (Node.js 24 or later)'
let MSG_READONLY = 'lock not acquired: the lock file is not writable by this user'
let MSG_UNSUPPORTED = 'lock not acquired: the file system does not support file locks'
let MSG_FAILED = 'lock not acquired: the lock file can not be used'
let MSG_LOST = 'the lock is no longer held'


//HELD, 本執行緒持有中之鎖(token對應資料庫連線): 呼叫端丟棄回傳物件時連線不被回收, 否則鎖會無聲釋放
let HELD = new Map()


//getDatabase, 於呼叫當下取得node:sqlite之DatabaseSync, 沒有此模組(瀏覽器、較舊之Node)回null; 不於載入時匯入, 使本套件於該等環境仍可載入
function getDatabase() {
    try {
        let c = globalThis.process.getBuiltinModule('node:sqlite').DatabaseSync
        return typeof c === 'function' ? c : null
    }
    catch (err) {
        return null
    }
}


//closeDb, 關閉連線(未提交之交易隨之還原, 鎖即釋放), 不拋錯
function closeDb(db) {
    try {
        db.close()
    }
    catch (err) {}
}


//SQL_ACQUIRE, 取得獨占鎖
//  journal_mode=MEMORY: 不產生-journal檔, 強制結束後鎖夾不留殘檔
//  同一交易內改寫user_version: 鎖檔對本行程不可寫時, BEGIN EXCLUSIVE只取得讀取鎖而不報錯, 兩方會同時「取得」; 寫入動作使其得SQLITE_READONLY
//SQL_PEEK, 查看: 讀取一次, 只於讀取之瞬間持有共用之讀取鎖, 他方持有獨占鎖時得SQLITE_BUSY; 不取獨占鎖, 使查看者之間不互斥, 也少妨礙只試一次之取得者
let SQL_ACQUIRE = 'PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE; PRAGMA user_version=1'
let SQL_PEEK = 'PRAGMA user_version'


//tryLock, 嘗試取得或查看一次, 回傳{ db, err }, err為null代表取得(查看者為沒有人持有); 查看者以唯讀開啟, 不會建立鎖檔
function tryLock(Database, fp, peek) {
    let db = null
    try {
        db = new Database(fp, { timeout: 0, readOnly: peek })
        db.exec(peek ? SQL_PEEK : SQL_ACQUIRE)
        return { db, err: null }
    }
    catch (err) {
        if (db !== null) {
            closeDb(db)
        }
        return { db: null, err }
    }
}


//rcOf, node:sqlite錯誤之主要結果碼, 其他錯誤為0
function rcOf(err) {
    let c = get(err, 'errcode', 0)
    return Number.isInteger(c) ? c & 0xff : 0
}


//waitLock, 取得鎖或查看, 占用者於max(MS_BUSY, waitMs)內以實際經過時間重試; 前MS_BUSY毫秒每TRY_ROUND次嘗試等待1至5毫秒, 其後每次等待50至100毫秒, 皆帶隨機使多方不同步; 每次yield為須等待之毫秒數
function* waitLock(Database, fp, waitMs, peek) {
    let t0 = nowMono()
    let limit = Math.max(MS_BUSY, waitMs)
    for (let n = 1; ; n++) {
        let r = tryLock(Database, fp, peek)
        let past = nowMono() - t0
        if (r.err === null || rcOf(r.err) !== RC_BUSY || past >= limit) {
            return r
        }
        if (past < MS_BUSY && n % TRY_ROUND !== 0) {
            continue
        }
        let ms = past < MS_BUSY ? 1 + Math.random() * 4 : 50 + Math.random() * 50
        yield Math.max(1, Math.min(ms, limit - past))
    }
}


//retryIo, 執行op, 占用類錯誤碼者於MS_IO內重試, 逾時或其他錯誤照拋
function* retryIo(op) {
    let t0 = nowMono()
    for (;;) {
        try {
            return op()
        }
        catch (err) {
            if (!BUSY_CODES.includes(codeOf(err)) || nowMono() - t0 >= MS_IO) {
                throw err
            }
        }
        yield 1 + Math.random() * 4
    }
}


//runSync, 同步執行步驟(release、isHeld恆為同步, 供行程結束前之收尾使用)
let runSync = (steps) => drive(steps, { useSync: true })


//toOwner, 持有者資訊只取三鍵, 型別不合者為null
function toOwner(o) {
    let token = get(o, 'token')
    let pid = get(o, 'pid')
    let at = get(o, 'at')
    return { token: isestr(token) ? token : null, pid: Number.isInteger(pid) && pid > 0 ? pid : null, at: Number.isFinite(at) ? at : null }
}


//readHolder, 讀holder.json, 不存在回null, 內容無法解析者(0位元組、寫到一半)各鍵為null而仍視為有前手; took為其所載之更前手; 讀取失敗拋錯
function readHolder(fp) {
    let s = ''
    try {
        s = fs.readFileSync(fp, 'utf8')
    }
    catch (err) {
        if (codeOf(err) === 'ENOENT') {
            return null
        }
        throw err
    }
    let o = null
    try {
        o = JSON.parse(s)
    }
    catch (err) {}
    let took = get(o, 'took')
    return { ...toOwner(o), took: Array.isArray(took) ? took.map(toOwner) : [] }
}


//ownerOf, 供顯示之持有者資訊, 沒有或讀不到回null
function ownerOf(fp) {
    try {
        let h = readHolder(fp)
        return h === null ? null : toOwner(h)
    }
    catch (err) {
        return null
    }
}


//inProcLocks, Linux之/proc/locks是否載有本行程對該檔之寫入鎖; 列舉期間他方增減鎖時可能漏列, 故查無者再查, 皆無才為false
//  Linux之檔案鎖於「本行程任何程式開啟再關閉鎖檔」時即被系統解除而沒有通知, 只能事後查得
function inProcLocks(ino) {
    for (let i = 0; i < 3; i++) {
        let s = fs.readFileSync('/proc/locks', 'utf8')
        if (s.split('\n').some((v) => {
            let m = /^\d+:\s+POSIX\s+\S+\s+WRITE\s+(\d+)\s+[0-9a-f]+:[0-9a-f]+:(\d+)\s/.exec(v)
            return m !== null && Number(m[1]) === process.pid && m[2] === ino
        })) {
            return true
        }
    }
    return false
}


//canProcLocks, 取得當下能否於/proc/locks查得本鎖: 查不到者(非Linux、沒有/proc、容器隱藏)不以之判斷失鎖
function canProcLocks(ino) {
    try {
        return process.platform === 'linux' && inProcLocks(ino)
    }
    catch (err) {
        return false
    }
}


//genHandle, 取得後之isHeld與release
function genHandle({ db, token, fpLock, fpHolder, ino, useProc, dctx }) {

    //isLost, 是否已失鎖: 鎖檔不存在或已是另一檔、holder.json已載他人、Linux上鎖已被解除; 讀不到狀態者拋錯. 只取狀態而不開啟鎖檔(Linux上本行程開啟再關閉鎖檔即失鎖)
    let isLost = () => {
        let s = statOrNull(fpLock, { fs }, { bigint: true })
        if (s === null || String(s.ino) !== ino) {
            return true
        }
        let h = readHolder(fpHolder)
        return (h !== null && h.token !== token) || (useProc && !inProcLocks(ino))
    }

    //done, 第1次release之結果, null代表尚未釋放
    let done = null

    let isHeld = () => {
        if (done !== null) {
            return false
        }
        try {
            return !runSync(retryIo(isLost))
        }
        catch (err) {
            return false
        }
    }

    let release = () => {
        if (done !== null) {
            return done
        }
        try {
            if (runSync(retryIo(isLost))) {
                done = { error: fsStateErr(MSG_LOST, 'E_LOCK_LOST') } //holder.json可能已屬他人, 不刪
            }
            else {
                runSync(retryIo(() => fs.rmSync(fpHolder, { force: true }))) //先於釋放鎖: 釋放後即可能屬下一個取得者
                done = { success: 'released' }
            }
        }
        catch (err) {
            done = { error: toResultErrorDiag(err, dctx) }
            fsDiagFlush(dctx)
            withCause(done)
        }
        closeDb(db) //不論成敗皆釋放
        HELD.delete(token)
        return done
    }

    return { isHeld, release }
}


//lockErr, 取得失敗之錯誤: 以固定訊息與代碼表示原因, 原錯誤經診斷出口並登記為cause
function lockErr(err, dctx) {
    let rc = rcOf(err)
    let [code, msg] = rc === RC_READONLY ? ['E_LOCK_READONLY', MSG_READONLY] : RC_NO_LOCK.includes(rc) ? ['E_LOCK_UNSUPPORTED', MSG_UNSUPPORTED] : ['E_LOCK_FAILED', MSG_FAILED]
    toResultErrorDiag(err, dctx)
    return Object.assign(fsErrAs(err, code), { message: msg })
}


//lockSteps, 取得或查看之執行步驟(等待之方式由drive依useSync決定), 回傳結果物件, 不拋錯
function* lockSteps(fd, opt) {
    let rd = getOptReader('wsemi fsAcquireLock', opt, { keys: KEYS, known: KEYS })
    let dctx = fsDiagCtxRd(rd, 'fsAcquireLock', 'acquire lock', true)
    let waitMs = rd.num('waitMs', 0, { min: 0, max: cst.TIMER_TIME_MAX }, `a number from 0 to ${cst.TIMER_TIME_MAX}`)
    if (rd.status('peek') !== 'absent' && typeof rd.read('peek') !== 'boolean') {
        return { error: MSG_PEEK } //不視為未給: 呼叫端只要查看, 改為取得即無人釋放
    }
    let peek = rd.read('peek') === true

    let msg = chkFsPath(fd, 'fd') || (isProtectedPath(fd) ? MSG_FD : null)
    if (msg) {
        return { error: msg }
    }
    let Database = getDatabase()
    if (Database === null) {
        return { error: fsStateErr(MSG_NO_SQLITE, 'E_NO_SQLITE') }
    }

    let db = null
    let res = null
    try {

        //fdAt, 絕對路徑另加'\\?\'(Windows): node:sqlite不自行處理超過260字元之路徑; 各檔直接接於其後而不經path.join, 免得先依字面消去'..'(Linux之連結後接'..'者會指到另一處)
        let fdAbs = fsPathAbs(fd, path)
        let fdAt = path.toNamespacedPath(fdAbs)
        let fpLock = `${fdAt}${path.sep}lock`
        let fpHolder = `${fdAt}${path.sep}holder.json`

        //folder, 只查看者不建立任何檔案
        let e = entryOf(fdAt, { fs, followLink: true })
        if (e.kind !== 'dir' && e.kind !== 'none') {
            throw wantErr(e, 'folder', MSG_FD_KIND)
        }
        if (peek && (e.kind === 'none' || statOrNull(fpLock, { fs }) === null)) {
            return { success: 'free' }
        }
        if (e.kind === 'none') {
            let r = fsCreateFolderCore(fdAbs, { fs, path, followLink: true })
            if (r.error) {
                throw r.error
            }
        }

        let r = yield * waitLock(Database, fpLock, waitMs, peek)
        db = r.db

        //macOS: 檔案系統不支援鎖定時SQLite改以建立lock.lock表示持有, 強制結束後不會解除
        if (process.platform === 'darwin' && statOrNull(`${fpLock}.lock`, { fs }) !== null) {
            throw fsStateErr(MSG_UNSUPPORTED, 'E_LOCK_UNSUPPORTED')
        }

        if (r.err !== null) {
            if (rcOf(r.err) !== RC_BUSY) {
                throw lockErr(r.err, dctx)
            }
            let holder = ownerOf(fpHolder)
            return peek ? { success: 'held', holder } : { error: fsStateErr(MSG_LOCKED, 'E_LOCKED'), holder }
        }
        if (peek) {
            return { success: 'free' }
        }

        //utimes, 更新鎖檔時間使依時間清理者不致視為舊檔; 非擁有者不得改時間(Linux), 失敗不影響持有
        try {
            let now = new Date()
            fs.utimesSync(fpLock, now, now)
        }
        catch (err) {}

        let ino = String(fs.lstatSync(fpLock, { bigint: true }).ino)
        let useProc = canProcLocks(ino)

        //took, 前手之holder.json仍在代表未正常釋放, 連同其所載之更前手一併帶入; 先寫暫存檔再改名, 中途被強制結束者舊內容仍在. 持有鎖時只有本方會寫入, 故暫存檔名固定, 不累積殘檔
        let token = genID()
        let prev = yield * retryIo(() => readHolder(fpHolder))
        let took = prev === null ? [] : [...prev.took, toOwner(prev)].slice(-TOOK_MAX)
        let text = JSON.stringify({ token, pid: process.pid, at: Date.now(), took })
        yield * retryIo(() => fs.writeFileSync(`${fpHolder}.tmp`, text))
        yield * retryIo(() => fs.renameSync(`${fpHolder}.tmp`, fpHolder))

        HELD.set(token, db)
        res = { success: 'locked', took, token, ...genHandle({ db, token, fpLock, fpHolder, ino, useProc, dctx }) }
        db = null
        return res
    }
    catch (err) {
        res = { error: toResultErrorDiag(err, dctx) }
        return withCause(res)
    }
    finally {
        if (db !== null) { //只查看者, 或取得後未能完成者
            closeDb(db)
        }
        fsDiagFlush(dctx)
    }
}


/**
 * 後端nodejs取得跨行程之鎖，同一時間只有一方持有，持有者結束(含當掉、被強制結束)時由作業系統自動釋放
 *
 * 以資料夾fd代表一把鎖，不同行程、不同執行緒或同一行程內第二次取得者皆互斥。持有與否由作業系統之檔案鎖決定，不以行程編號或時間推論，故持有者暫停、長時間同步計算或系統時間變動時鎖仍在，持有者結束後他方立即可取得，不必等待逾時或清除殘留。
 *
 * fd內之檔案(fd不存在者自動建立)：
 * 1. lock：鎖檔，恆為0位元組，永遠不刪除，不可由任何程式讀取、複製、改寫或刪除
 * 2. holder.json：持有者資訊，正常釋放時刪除；寫入時短暫另有holder.json.tmp
 *
 * 前手沒有正常釋放(當掉、被強制結束，或正常結束但沒有呼叫release)時，回傳之took列出全部此類前手，由舊至新，各為{ token, pid, at }，at為取得時之毫秒時間戳，無法讀出者為null。取得者應先處理前手可能留下之未完成結果。took之內容保留至某次release()成功為止：取得者未release即結束者，下一個取得者之took含原有各筆再加上它；release()成功後即清空，視為已處理完畢。至多保留最近10000筆。
 *
 * 回傳之r上：
 * 1. r.isHeld()：回傳是否仍持有之布林值。鎖檔被刪除或重建、holder.json已載他人、Linux上鎖已被系統解除者為false；無法確認者亦為false；release()之後為false
 * 2. r.release()：釋放，回傳{ success: 'released' }或{ error }。已不再持有者error之代碼為E_LOCK_LOST，代表期間可能有他方同時進行，本次之結果須重新檢查，此時不刪除他方之holder.json。不論結果為何，呼叫後皆不再持有；重複呼叫回傳第一次之同一結果。恆為同步，可於行程結束前之處理函數內呼叫
 *
 * 使用前須確認：
 * 1. fd須專供此鎖使用，不可與其他資料共用(其內之lock與holder.json會被改寫)，且不可位於會被清理、複製、打包、同步或計算雜湊之處。Linux、macOS上，本行程內任何程式開啟再關閉lock檔(含fs.readFileSync、fs.cpSync整個資料夾)時系統即解除此鎖，不會有通知；鎖檔被刪除重建後，兩方會各自持有不同之檔案
 * 2. 只適用於本機磁碟。網路磁碟、多台主機共用之掛載不可使用
 * 3. 只在呼叫此函數者之間互斥，不阻止其他程式讀寫受保護之資料
 * 4. 持有者仍在執行而卡住時，他方無法接手；有此可能之工作請放在子行程，由父行程限時結束
 * 5. 不同帳號之行程共用同一把鎖時，lock與holder.json須對各帳號可寫，否則回傳E_LOCK_READONLY等錯誤
 * 6. 只有同一行程內互斥者請用pmKeyMutex，不需此函數
 *
 * 需Node.js內建之node:sqlite(Node.js 24起)，於呼叫時才載入；部分版本首次載入時會印出實驗性功能之警告。Windows與Linux已實測，macOS未實測。fd之絕對路徑以UTF-8位元組計，Windows至多約1000、Linux至多約490，超過者回傳E_LOCK_FAILED。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsAcquireLock.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fd 輸入鎖所用之資料夾路徑字串，相對路徑以呼叫當時之工作目錄為準；非有效字串、磁碟根、最末段為'.'或'..'者回傳錯誤
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀其自有屬性)，非一般物件或不可讀時各鍵取預設，預設{}
 * @param {Number} [opt.waitMs=0] 輸入被占用時最多等待之毫秒數，0至2147483647，可為數字字串；0者仍會重試約50毫秒，以免與他方之短暫查看相撞而誤報占用(他方以迴圈不停查看者仍有極少數會誤報，查看請留間隔)，預設0
 * @param {Boolean} [opt.peek=false] 輸入是否只查看現況而不取得布林值，不建立任何檔案，只需讀取權限，結果只代表查看當下；給了而非布林值者回傳錯誤(undefined與null為未給)，預設false
 * @param {Boolean} [opt.useSync=true] 輸入是否使用同步模式布林值，true直接回傳結果物件，等待期間整個執行緒不能處理其他事，false回傳Promise；opt.waitMs較長者請用false，非布林值視為未給，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入是否將原始錯誤輸出至診斷出口布林值，須恰為true才生效，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.waitMs為非預期之輸入而改用預設，或有不認識之鍵名時輸出警告布林值，須恰為true才生效，同一鍵於同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告與診斷之輸出函數，同getDiag，預設null
 * @returns {Object|Promise} opt.useSync為true時回傳結果物件，為false時回傳Promise，resolve同一結果物件，不reject。取得者為{ success: 'locked', took, token, isHeld, release }；被占用者為{ error, holder }，error.code為'E_LOCKED'，holder為持有者之{ token, pid, at }或null，僅供顯示；鎖不能使用者為{ error }，error為帶code之Error，code為E_NO_SQLITE(沒有node:sqlite)、E_LOCK_READONLY(鎖檔不可寫)、E_LOCK_UNSUPPORTED(檔案系統不支援)、E_LOCK_FAILED(鎖檔不是本函數所建等)或系統錯誤碼；fd或opt.peek無效者為{ error }，error為說明字串。opt.peek為true者為{ success: 'free' }或{ success: 'held', holder }。沒有取得者皆不提供release。請以error.code是否為'E_LOCKED'分辨「別人正在使用」與「鎖不能使用」，不可只看有無error
 * @example
 * need test in nodejs.
 *
 * let r = fsAcquireLock('./data/.lock-job', { waitMs: 3000 })
 * if (r.error) {
 *     if (r.error.code === 'E_LOCKED') {
 *         console.log('in use by', r.holder)
 *         // => in use by { token: '…', pid: 1234, at: 1798900000000 }
 *     }
 *     else {
 *         throw new Error('lock can not be used', { cause: r.error })
 *     }
 * }
 * else {
 *     try {
 *         if (r.took.length > 0) {
 *             console.log('previous holders did not finish', r.took)
 *         }
 *         //do work
 *     }
 *     finally {
 *         console.log(r.release())
 *         // => { success: 'released' }
 *     }
 * }
 *
 * console.log(fsAcquireLock('./data/.lock-job', { peek: true }))
 * // => { success: 'free' }
 *
 */
function fsAcquireLock(fd, opt = {}) {
    return drive(lockSteps(fd, opt), { useSync: readUseSync(opt, true) })
}


export default fsAcquireLock
