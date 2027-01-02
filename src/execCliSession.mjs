import path from 'path'
import { spawn } from 'child_process'
import genPm from './genPm.mjs'
import isfun from './isfun.mjs'
import isarr from './isarr.mjs'
import isobj from './isobj.mjs'
import isestr from './isestr.mjs'
import optVal from './_optVal.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import execOptRead from './_execOptRead.mjs'
import execProcessKillPid from './execProcessKillPid.mjs'
import execCliCore from './execCliCore.mjs'
import execSpawnError from './_execSpawnError.mjs'
import execExitTrace from './_execExitTrace.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import { unreadableMsg, snapArgs, snapEnv } from './_execSnap.mjs'
import callUser from './_callUser.mjs'
import getTrace from './getTrace.mjs'
import { tailCu } from './_strCp.mjs'
import { nowMonoMs } from './_nowMono.mjs'


//buildSpawnArgs, buildSpawnEnv, 共用核心
let { buildSpawnArgs, buildSpawnEnv } = execCliCore


//opt類數值參數之規則(iseint, 帳本G17、R-OPT-VAL-01), 計時毫秒皆交給原生計時器故用use:'timer', 非預期改用預設
let RULE_TIMEOUT_MS = { fn: 'execCliSession', name: 'opt.timeoutMs', kind: 'eint', chk: { use: 'timer', min: 1 }, defDesc: 'null (no limit)' }
let RULE_EXIT_GRACE_MS = { fn: 'execCliSession', name: 'opt.exitGraceMs', kind: 'eint', chk: { use: 'timer' } }
let RULE_KILL_WAIT_MS = { fn: 'execCliSession', name: 'opt.killWaitMs', kind: 'eint', chk: { use: 'timer' } }
let RULE_STDERR_KEEP = { fn: 'execCliSession', name: 'opt.stderrKeep', kind: 'eint', chk: { use: 'count' } }


/**
 * 建立互動式stdio工作階段(session)，用於stdio協定型之長駐CLI(如MCP之stdio伺服器、codex app-server等一行一則JSON之程式)，與execCli「寫完input即關閉stdin並等待結束」之一次性契約不同，本函數維持stdin開啟，由呼叫端逐次write，直到呼叫stop()才關閉stdin並等待子進程自行退出，逾寬限期則以execProcessKillPid樹殺
 * Windows下npm全域安裝之命令為.cmd批次檔，內部經execCliCore.buildSpawnArgs解析為以node執行其JS入口，不使用shell:true，故樹殺可確實涵蓋子孫程序
 * 本函數不throw亦不reject，spawn失敗(如ENOENT)以onExit與stop()之結果物件回報，其error不含args與env之值；opt之任一鍵讀取拋錯(getter拋錯；opt.debug、opt.funLog除外，視為未給)時亦不spawn，同樣以onExit與stop()之結果回報(pid為null，error為固定訊息'invalid opt: must be a readable object'，不含呼叫端所拋出之文字與錯誤碼，args之元素不可讀(含陣列Proxy之length非合法陣列長度或小於其自有可列舉索引鍵所示者)為'invalid args: must be a readable array'，opt.env不可讀為'invalid opt.env: must be a readable object'；onExit本身讀取拋錯時僅以stop()回報)；opt本身非一般物件(陣列、類別實例、已撤銷之Proxy等)者整份視為未給、照預設執行，選項值為已撤銷之Proxy者視為該鍵未給；command非非空字串或含NUL(空字元)時亦不spawn，error為'invalid command: must be a non-empty string'或'invalid command: must not contain a NUL character'
 *
 * opt.cwd之相對路徑以呼叫當時之工作目錄為準。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execCliSession.test.mjs Github}
 * @memberOf wsemi
 * @param {String} command 輸入執行檔名稱字串，可為註冊系統的全域指令或執行檔路徑
 * @param {Array} [args=[]] 輸入參數字串陣列，預設[]
 * @param {Object} [opt={}] 輸入設定物件，只讀自有屬性且每鍵只取一次(繼承而來之鍵，如被汙染之Object.prototype上之同名屬性，一律不採用)，非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給
 * @param {String} [opt.cwd=process.cwd()] 輸入子進程工作目錄字串，預設process.cwd()；不存在或非資料夾時以onExit與stop()之結果回報error為'ENOENT: invalid cwd: must be an existing folder'；Windows之工作目錄長度上限為258字元(MAX_PATH)，過長者error為'ENOENT: invalid cwd: must not be longer than 258 characters on Windows'
 * @param {Object} [opt.env=undefined] 輸入本次額外注入之環境變數物件，語意同execCli，預設undefined
 * @param {Number} [opt.timeoutMs=null] 輸入整體逾時毫秒正整數，須為有效整數且介於1至2147483647(計時器上限；iseint之use:'timer'，可為字串型數字)，逾時即樹殺並於結果標timeout:true，非預期之輸入(含Infinity、小數、超過2147483647、'0x10'、包裝物件)視為未給而改用預設null即不限制，不夾至上限，預設null代表不限制(工作階段為長駐，不沿用execCli之120000)
 * @param {Number} [opt.exitGraceMs=2000] 輸入stop()關閉stdin後等待子進程自行退出之寬限毫秒非負整數，須為有效整數且介於0至2147483647(可為字串型數字)，逾期即樹殺，非預期之輸入(含Infinity、小數、負數、超過2147483647、'0x10'、包裝物件)視為未給而改用預設，不夾至上限，預設2000
 * @param {Number} [opt.killWaitMs=3000] 輸入樹殺後等待exit事件之上限毫秒非負整數，須為有效整數且介於0至2147483647(可為字串型數字)，逾期仍未退出則於結果標exited:false並結束等待，非預期之輸入(含Infinity、小數、負數、超過2147483647、'0x10'、包裝物件)視為未給而改用預設，不夾至上限，預設3000
 * @param {Number} [opt.stderrKeep=4000] 輸入stderr保留尾端字元數非負整數(以UTF-16碼元計，切點落在代理對中間時該對整個不留)，須為有效整數且介於0至4294967295(iseint之use:'count'，可為字串型數字)，非預期之輸入(含Infinity、小數、負數、'0x10'、包裝物件)視為未給而改用預設，預設4000
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeoutMs、opt.exitGraceMs、opt.killWaitMs、opt.stderrKeep為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onLine=undefined] 輸入stdout逐行回調函數，格式為(line)=>{}，line不含換行(\\r\\n與\\n皆視為換行)，子進程結束時殘餘之不完整行亦會發出，預設undefined
 * @param {Function} [opt.onStdout=undefined] 輸入stdout原始片段回調函數，格式為(chunk)=>{}，已經UTF-8跨chunk解碼，供非行式協定(如LSP之Content-Length分幀)自行分幀，預設undefined
 * @param {Function} [opt.onStderr=undefined] 輸入stderr片段回調函數，格式為(chunk)=>{}，預設undefined
 * @param {Function} [opt.onExit=undefined] 輸入子進程結束回調函數，格式為(result)=>{}，result同stop()之回傳，預設undefined。onLine、onStdout、onStderr、onExit內拋出之錯誤不會被攔截，將成為未捕捉例外，請於回調內自行處理(該錯誤於回調返回後立即(微任務)原樣重拋，不影響其餘回調之送達、stop()之落定與結果)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；欄位皆為原始值，不含stdout與stderr之內文(只有長度)；type為'spawn'時為子進程已建立(含pid，未能啟動者為null)，'data'時為收到一段已解碼之輸出(含stream為'stdout'或'stderr'、len為該段字元數；子進程結束時殘餘之解碼不通知，settle之後亦不通知)，'write'時為一次寫入stdin定案(含ok為是否寫入成功、len為字元數；因已結束、已stop()或stdin不可寫而拒絕者len為null，已settle後之寫入不通知)，'stop'時為首次呼叫stop()而即將關閉stdin並起算寬限(含ms為exitGraceMs；已settle或未能spawn者不通知，重複呼叫不通知)，'grace'時為寬限期已到而子進程仍未退出，即將樹殺(含ms為exitGraceMs)，'timeout'時為timeoutMs整體逾時計時器觸發而即將樹殺(含ms為timeoutMs)，'kill'時為即將以execProcessKillPid樹殺並起算killWaitMs(含pid、ms為killWaitMs)，'settle'時為工作階段即將定案而於onExit與stop()落定之前通知(含code為離開碼數字或null、signal為終止訊號字串或null、exited、timeout、killed、error字串，欄位同結果物件，exited為false代表樹殺後逾killWaitMs仍未退出)，'exit'時為樹殺後逾killWaitMs仍未退出而已強制定案之子進程(settle之exited為false)真正結束且管線皆已關閉(含pid；code為離開碼數字，因訊號結束者為null；signal為訊號名稱字串，非因訊號結束者為null)，於settle之後通知一次，按時退出者沒有此事件；只表示子進程本身已結束，其衍生之行程可能仍在執行；衍生行程仍握著管線者於其放開後才通知；本程序之結束時刻不因等候此事件而改變；輸入不可讀、command無效、spawn失敗者只有settle事件；opt.onTrace屬性本身不可讀(getter拋錯)與其他回調相同，視為輸入不可讀；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響工作階段，預設null
 * @returns {Object} 回傳工作階段物件s，內含pid(子進程pid，spawn失敗為null)、exited(是否已結束布林值)、write(str)(寫入stdin，回傳Promise，resolve為是否寫入成功布林值，子進程已結束時靜默resolve(false))、writeLine(str)(補換行後寫入，str無法轉為字串時resolve(false))、stop()(關閉stdin並等待結束，回傳Promise，resolve回傳結果物件，內含code、signal、exited、timeout、killed、error、stderr、durationMs(耗時毫秒，為0以上之整數，不受系統時鐘調整影響)、pid；多次呼叫回傳同一Promise；子進程執行中其stdout或stderr管線讀取失敗(罕見)時以失敗定案並結束子進程)
 * @example
 * //need test in nodejs
 *
 * async function test() {
 *
 *     let nodeBin = process.execPath
 *
 *     //逐行回顯程式, 收到EOF即結束
 *     let sc = `
 *         let rl = require('readline').createInterface({ input: process.stdin })
 *         rl.on('line', (l) => process.stdout.write('echo:' + l + '\\n'))
 *         rl.on('close', () => process.exit(0))
 *     `
 *
 *     let lines = []
 *     let s = execCliSession(nodeBin, ['-e', sc], {
 *         onLine: (line) => {
 *             lines.push(line)
 *         },
 *     })
 *     await s.writeLine('abc')
 *     await s.writeLine('中文')
 *     let r = await s.stop() //關閉stdin, 子進程收到EOF自行退出
 *     console.log(lines, r.code, r.exited, r.killed)
 *     // => [ 'echo:abc', 'echo:中文' ] 0 true false
 *
 *     //不理會EOF之程式, stop()逾寬限期即樹殺
 *     let s2 = execCliSession(nodeBin, ['-e', 'setInterval(() => {}, 1000)'], { exitGraceMs: 300 })
 *     let r2 = await s2.stop()
 *     console.log(r2.exited, r2.killed)
 *     // => true true
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
function execCliSession(command, args = [], opt = {}) {

    //輸入之讀取與判型一律於try內: 讀取拋錯者(args之元素、opt之任一鍵之getter拋錯)不throw, 記於errInput, 於下方以onExit與stop()之結果回報(同spawn同步錯誤); 已撤銷之Proxy不拋錯, 屬型別不符而視為未給(command則為無效)
    //是否出錯以布林旗標bErrInput判定, 不以errInput之值為哨兵(拋出之值可為null、undefined); 多處拋錯時記第一個
    //各選項先讀為暫存v再判型, 判型通過才指定, 拋錯時保留預設值; 回調於此即判型(非函數者為undefined), 其後監聽器與計時器內之判型不再觸及呼叫端之值
    let cwd = process.cwd()
    let envExtra
    let timeoutMs = null
    let exitGraceMs = 2000
    let killWaitMs = 3000
    let stderrKeep = 4000
    let onLine
    let onStdout
    let onStderr
    let onExit
    let onTrace
    let bCommand = false
    let msgCommand = 'invalid command: must be a non-empty string' //command無效時之固定訊息(V19)
    let bErrInput = false
    let errInput
    let setErrInput = (err) => {
        if (!bErrInput) {
            bErrInput = true
            errInput = err
        }
    }

    //opt, 以getOptReader讀(dspec V4、R-EXEC-OWNOPT-01): 只讀一般物件之自有屬性、每鍵只取一次, 繼承鍵(如被汙染之Object.prototype)不洩入; 非一般物件(陣列、類別實例、已撤銷之Proxy等)一律視為未給(同空物件); getOptReader本身不拋錯
    //  各鍵經execOptRead讀, 其getter拋錯者(不可讀)拋出, 由各讀取點之try記入errInput(同修前)
    //  keys於入口依序預讀全部業務鍵(getOptReader規則3: 順序為keys之各鍵、debug、funLog), 使opt.debug晚於全部業務鍵、各鍵與debug皆只讀一次(V11、排程第437項①)
    let rd = getOptReader('wsemi execCliSession', opt, { keys: ['onLine', 'onStdout', 'onStderr', 'onExit', 'onTrace', 'cwd', 'env', 'timeoutMs', 'exitGraceMs', 'killWaitMs', 'stderrKeep'] })

    //callbacks, 先於其餘選項讀取且各自try: 可讀者保留(函數或undefined), 使其餘輸入不可讀時onExit仍可回報結果; 不可讀者為undefined(不被呼叫)
    let readFn = (key) => {
        try {
            let f = execOptRead(rd, key)
            return isfun(f) ? f : undefined
        }
        catch (err) {
            setErrInput(err)
            return undefined
        }
    }
    onLine = readFn('onLine')
    onStdout = readFn('onStdout')
    onStderr = readFn('onStderr')
    onExit = readFn('onExit')

    //trace, 觀察回調(opt.onTrace)同其他回調先讀取並判型, 不可讀者視為輸入不可讀; 未給時為null
    onTrace = readFn('onTrace')
    let trace = onTrace === undefined ? null : getTrace({ onTrace })

    //其餘輸入
    try {
        let v

        //command, 非空字串且不含NUL(空字元; 含NUL者入口擋下, 不交給spawn之原生訊息)
        bCommand = isestr(command)
        if (!bCommand) {
            msgCommand = 'invalid command: must be a non-empty string'
        }
        else if (command.includes('\0')) {
            bCommand = false
            msgCommand = 'invalid command: must not contain a NUL character'
        }

        //args, 元素於此逐一讀取為快照(讀取拋錯者以'invalid args: must be a readable array'回報, 其後不再觸及呼叫端之陣列)
        if (!isarr(args)) {
            args = []
        }
        else {
            args = snapArgs(args)
        }

        //cwd
        v = execOptRead(rd, 'cwd')
        cwd = isestr(v) ? fsPathAbs(v, path) : process.cwd() //於呼叫當時定案為絕對路徑(R-FS-CWD-01): 啟動失敗之判定於其後之事件內

        //envExtra, 於此展開為快照(讀取拋錯者以'invalid opt.env: must be a readable object'回報)
        v = execOptRead(rd, 'env')
        envExtra = isobj(v) ? snapEnv(v) : undefined

        //timeoutMs、exitGraceMs、killWaitMs、stderrKeep: opt類數值參數以iseint判定(帳本G17、R-OPT-VAL-01), 有效則取Number(v), 非預期(含Infinity、小數、超出範圍、'0x10'、包裝物件)視為未給、改用預設, 不夾限
        //判定時只收集, 業務鍵讀完後才至多讀一次opt.debug(V11)
        let col = optVal.defer()

        //timeoutMs, 計時毫秒1~2147483647, 預設null不限制(非預期亦為null)
        v = execOptRead(rd, 'timeoutMs')
        timeoutMs = col.take(v, null, RULE_TIMEOUT_MS)

        //exitGraceMs, 計時毫秒0~2147483647, 預設2000
        v = execOptRead(rd, 'exitGraceMs')
        exitGraceMs = col.take(v, 2000, RULE_EXIT_GRACE_MS)

        //killWaitMs, 計時毫秒0~2147483647, 預設3000
        v = execOptRead(rd, 'killWaitMs')
        killWaitMs = col.take(v, 3000, RULE_KILL_WAIT_MS)

        //stderrKeep, 個數0~4294967295, 預設4000; 取值為數字(字串型數字轉為數字, 監聽器內之=== 0判定方成立)
        v = execOptRead(rd, 'stderrKeep')
        stderrKeep = col.take(v, 4000, RULE_STDERR_KEEP)

        //debug警告, 有非預期者才輸出(debug、funLog已由getOptReader於入口讀過, 讀取拋錯視為未給, 不改變既有失敗路徑; 不再讀opt)
        col.flush({ debug: rd.debug, funLog: rd.funLog })

    }
    catch (err) {
        setErrInput(err)
    }

    //startTime, 單調時鐘(R-TIME-MONO-01): 只供相減得durationMs, 不是時刻
    let startTime = nowMonoMs()

    //state
    let settled = false
    let forced = false //是否為樹殺後逾killWaitMs仍未收到close而強制定案
    let result = null
    let timedOut = false
    let killed = false
    let stopping = false
    let stderrTail = ''
    let lineBuf = ''
    let timer = null
    let graceTimer = null
    let killTimer = null
    let pmExit = genPm() //子進程結束(或確認無法結束)時resolve
    let pmStop = null

    //s
    let s = {
        pid: null,
        exited: false,
        write: null,
        writeLine: null,
        stop: null,
    }

    //settle, 只執行一次: 整理結果, 標記exited, 觸發onExit, 喚醒stop()
    let settle = (r) => {
        if (settled) {
            return
        }
        settled = true
        clearTimeout(timer)
        clearTimeout(graceTimer)
        clearTimeout(killTimer)
        result = {
            code: null,
            signal: null,
            exited: true,
            timeout: timedOut,
            killed,
            error: '',
            stderr: stderrTail,
            durationMs: nowMonoMs() - startTime,
            pid: s.pid,
            ...r,
        }
        s.exited = true

        //settle事件, 於onExit與stop()落定之前通知
        if (trace) {
            trace('settle', {
                code: result.code,
                signal: result.signal,
                exited: result.exited,
                timeout: result.timeout,
                killed: result.killed,
                error: result.error,
            })
        }

        if (onExit !== undefined) { //回調已於入口判型(函數或undefined), 監聽器與計時器內一律以!== undefined判定, 不再判型呼叫端之值(值於入口後撤銷時判型會拋出而中斷收尾)
            callUser(onExit, result) //onExit拋錯不得中斷喚醒stop(), 否則stop()永久懸置
        }
        pmExit.resolve(result)
    }

    //stopNoProc, 未能spawn時之stop
    let stopNoProc = () => {
        if (pmStop) {
            return pmStop
        }
        pmStop = genPm()
        pmExit.then((r) => {
            pmStop.resolve(r)
        })
        return pmStop
    }

    //輸入不可讀: 不spawn, 同spawn同步錯誤以timer脫勾後settle(error為固定訊息, pid為null), settle經callUser呼叫可讀之onExit
    //  固定訊息(V19), 不含呼叫端getter所拋出之文字與錯誤碼(V20); 讀取呼叫端之值而可能拋錯者為opt、args之元素與opt.env(command以isestr、args以isarr判型皆不拋錯), errInput之值(拋出之例外)只用於辨識其是否為args、env之標記錯誤(取其固定訊息), 其文字不使用
    if (bErrInput) {
        s.write = async () => false
        s.writeLine = async () => false
        s.stop = stopNoProc
        setTimeout(() => {
            settle({ error: unreadableMsg(errInput, 'invalid opt: must be a readable object') })
        }, 1)
        return s
    }

    //command必填字串: 不spawn, 以timer脫勾後settle使onExit於本函數回傳後才觸發
    if (!bCommand) {
        s.write = async () => false
        s.writeLine = async () => false
        s.stop = stopNoProc
        setTimeout(() => {
            settle({ error: msgCommand })
        }, 1)
        return s
    }

    //spawn, buildSpawnArgs之拋錯亦於此回報
    let proc
    try {
        let envSpawn = buildSpawnEnv(envExtra)
        let sp = buildSpawnArgs(command, args, { cwd, env: envSpawn })
        proc = spawn(sp.file, sp.args, {
            cwd,
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true, //執行的主程序若沒有主控台調用執行程序就不會有視窗, 但若通過pm2執行會有, 須設定windowsHide=true
            env: envSpawn,
            ...sp.opt,
        })
    }
    catch (err) {
        //spawn同步拋錯(如EPERM、ENAMETOOLONG、參數檢查錯誤、不存在之.cmd/.bat), 訊息經execSpawnError去除參數值, cwd不存在時改指cwd
        let e = execSpawnError(err, { cwd })
        s.write = async () => false
        s.writeLine = async () => false
        s.stop = stopNoProc
        setTimeout(() => {
            settle({ error: `${e.code}: ${e.message}` })
        }, 1)
        return s
    }
    s.pid = proc.pid || null
    if (trace) {
        trace('spawn', { pid: s.pid })
    }

    //error, 須於存取stdio前監聽: node對EMFILE、ENFILE不建立stdio即於nextTick發出'error', 先存取會拋TypeError且'error'無人監聽而拉倒程序
    //  可能為'找不到可執行檔'(ENOENT), '權限不足', '系統資源用盡'等, 訊息經execSpawnError去除參數值
    let onErr = (err) => {
        let e = execSpawnError(err, { cwd })
        settle({ error: `${e.code}: ${e.message}` })
    }
    proc.on('error', onErr)

    //stdio, EMFILE、ENFILE時node未建立(undefined), 由上方error回報
    if (!proc.stdout || !proc.stderr || !proc.stdin) {
        s.write = async () => false
        s.writeLine = async () => false
        s.stop = stopNoProc
        return s
    }

    //stdout與stderr之error, 同execCli: 無法啟動時另發於管線者已由上方定案; 執行中之讀取失敗(罕見)以失敗定案並結束子進程
    for (let s1 of [proc.stdout, proc.stderr]) {
        s1.on('error', (err) => {
            if (settled) {
                return
            }
            onErr(err)
            execProcessKillPid(proc.pid)
                .catch(() => {}) //pid可能已結束, 忽略error
        })
    }

    //TextDecoder, 跨chunk邊界正確解碼UTF-8, 避免多位元組中文字元被切成亂碼(U+FFFD)
    let stdoutDecoder = new TextDecoder('utf-8')
    let stderrDecoder = new TextDecoder('utf-8')

    //emitLines, 以\n切行, 去尾端\r, 殘餘保留至下次; flush時把殘餘不完整行一併發出
    let emitLines = (str, flush) => {
        lineBuf += str
        let idx = lineBuf.indexOf('\n')
        while (idx >= 0) {
            let line = lineBuf.slice(0, idx)
            lineBuf = lineBuf.slice(idx + 1)
            if (line.endsWith('\r')) {
                line = line.slice(0, -1)
            }
            if (onLine !== undefined) {
                callUser(onLine, line) //拋錯不得中斷同一chunk其餘行之送達(否則延至下個chunk或收尾, 如JSON-RPC之回應卡至逾時)
            }
            idx = lineBuf.indexOf('\n')
        }
        if (flush && lineBuf !== '') {
            let line = lineBuf
            lineBuf = ''
            if (line.endsWith('\r')) {
                line = line.slice(0, -1)
            }
            if (onLine !== undefined) {
                callUser(onLine, line)
            }
        }
    }

    //appendStderr, 保留尾端stderrKeep字元(切點落在代理對中間時該對整個不留; 逐段累加之結果與一次取尾端相同)
    let appendStderr = (str) => {
        if (stderrKeep === 0) {
            stderrTail = ''
            return
        }
        stderrTail = tailCu(stderrTail + str, stderrKeep)
    }

    //stdout data
    proc.stdout.on('data', (chunk) => {
        let str = stdoutDecoder.decode(chunk, { stream: true })
        if (!str) {
            return
        }
        if (trace && !settled) {
            trace('data', { stream: 'stdout', len: str.length })
        }
        if (onStdout !== undefined) {
            callUser(onStdout, str) //拋錯不得使該chunk不進onLine
        }
        emitLines(str, false)
    })

    //stderr data
    proc.stderr.on('data', (chunk) => {
        let str = stderrDecoder.decode(chunk, { stream: true })
        if (!str) {
            return
        }
        if (trace && !settled) {
            trace('data', { stream: 'stderr', len: str.length })
        }
        if (onStderr !== undefined) {
            callUser(onStderr, str)
        }
        appendStderr(str)
    })

    //stdin, 子進程提早關閉stdin時write/end會觸發EPIPE, 需listen'error'才不會拋unhandled event
    proc.stdin.on('error', () => {})

    //kill, 樹殺並等待exit, 逾killWaitMs仍未退出則以exited:false結束等待
    let kill = (errorIfStuck) => {
        killed = true
        if (trace) {
            trace('kill', { pid: s.pid, ms: killWaitMs })
        }
        execProcessKillPid(proc.pid)
            .catch(() => {}) //pid可能已結束, 忽略error
        killTimer = setTimeout(() => {
            if (settled) {
                return
            }
            forced = true
            settle({ code: null, exited: false, error: errorIfStuck })
        }, killWaitMs)
    }

    //timer, 整體逾時
    if (timeoutMs !== null) {
        timer = setTimeout(() => {
            if (settled) {
                return
            }
            timedOut = true
            if (trace) {
                trace('timeout', { ms: timeoutMs })
            }
            kill(`TIMEOUT after ${timeoutMs / 1000}s(子進程未能結束)`)
        }, timeoutMs)
    }

    //close
    proc.on('close', (code, signal) => {
        if (settled) {
            if (forced) {
                execExitTrace(trace, s.pid, code, signal) //已由killTimer強制定案, 只通知子進程已結束(R-EXEC-EXIT-01)
            }
            return
        }

        //flush decoder殘餘與不完整行; 回調經callUser, 拋錯不得中斷收尾(否則不settle, stop()於killWaitMs後誤報STOP_TIMEOUT且onExit不被呼叫)
        let fOut = stdoutDecoder.decode()
        if (fOut) {
            if (onStdout !== undefined) {
                callUser(onStdout, fOut)
            }
            emitLines(fOut, false)
        }
        emitLines('', true)
        let fErr = stderrDecoder.decode()
        if (fErr) {
            if (onStderr !== undefined) {
                callUser(onStderr, fErr)
            }
            appendStderr(fErr)
        }

        //error, 自行stop()所致之樹殺不視為錯誤
        let error = ''
        if (timedOut) {
            error = `TIMEOUT after ${timeoutMs / 1000}s`
        }
        else if (!killed) {
            if (signal) {
                error = `Signal: ${signal}`
            }
            else if (code !== 0) {
                error = `Exit code ${code}`
            }
        }

        settle({ code, signal, error })
    })

    //write
    s.write = (str) => {
        let pm = genPm()
        if (settled || stopping || proc.stdin.destroyed || !proc.stdin.writable) {
            if (trace && !settled) {
                trace('write', { ok: false, len: null })
            }
            pm.resolve(false)
            return pm
        }
        try {
            let sw = String(str)
            proc.stdin.write(sw, 'utf8', (err) => {
                if (trace && !settled) {
                    trace('write', { ok: !err, len: sw.length })
                }
                pm.resolve(!err)
            })
        }
        catch {
            if (trace && !settled) {
                trace('write', { ok: false, len: null })
            }
            pm.resolve(false)
        }
        return pm
    }

    //writeLine
    s.writeLine = (str) => {
        //String須在try內, 與write對稱: 無法轉字串者(如Object.create(null)、已撤銷之Proxy)resolve(false)而不同步拋錯
        let line
        try {
            line = String(str) + '\n'
        }
        catch {
            let pm = genPm()
            pm.resolve(false)
            return pm
        }
        return s.write(line)
    }

    //stop, 關閉stdin → 等exitGraceMs → 未退出即樹殺 → 等exit; 多次呼叫回傳同一Promise
    s.stop = () => {
        if (pmStop) {
            return pmStop
        }
        pmStop = genPm()
        if (settled) {
            pmStop.resolve(result)
            return pmStop
        }
        stopping = true
        if (trace) {
            trace('stop', { ms: exitGraceMs })
        }
        try {
            proc.stdin.end()
        }
        catch {}
        graceTimer = setTimeout(() => {
            if (settled) {
                return
            }
            if (trace) {
                trace('grace', { ms: exitGraceMs })
            }
            kill('STOP_TIMEOUT(子進程未能結束)')
        }, exitGraceMs)
        pmExit.then((r) => {
            pmStop.resolve(r)
        })
        return pmStop
    }

    return s
}


export default execCliSession
