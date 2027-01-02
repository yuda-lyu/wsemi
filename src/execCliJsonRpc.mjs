import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import isfun from './isfun.mjs'
import isarr from './isarr.mjs'
import isobj from './isobj.mjs'
import isestr from './isestr.mjs'
import isbol from './isbol.mjs'
import optVal from './_optVal.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import execOptRead from './_execOptRead.mjs'
import execCliSession from './execCliSession.mjs'
import isArrayLengthOk from './_arrayLength.mjs'
import setOwnKey from './setOwnKey.mjs'
import { nowMonoMs } from './_nowMono.mjs'


//opt.timeoutMs: opt類數值參數(iseint, 帳本G17、R-OPT-VAL-01), 計時毫秒1~2147483647, 非預期改用預設120000
let RULE_TIMEOUT_MS = { fn: 'execCliJsonRpc', name: 'opt.timeoutMs', kind: 'eint', chk: { use: 'timer', min: 1 } }


/**
 * 對stdio協定型CLI依序送出一行一則JSON之請求並收集回應(疊於execCliSession之上)，適用codex app-server、MCP之stdio伺服器等以換行分隔JSON之協定(LSP為Content-Length分幀，不適用)
 * 不內建任何協定知識，initialize/initialized等握手由呼叫端以請求陣列表達
 * 本函數不throw亦不reject，一律以結果物件之ok與error、errorType欄位回報成敗，error不含args與env之值；requests之元素或opt之任一鍵讀取拋錯(getter拋錯；opt.debug、opt.funLog除外，視為未給)時不啟動子進程，errorType為params，error為固定訊息'invalid requests: must be a readable array'、'invalid requests[i]: must be a readable object'或'invalid opt: must be a readable object'(不含呼叫端所拋出之文字與錯誤碼)；requests本身非陣列(含已撤銷之Proxy)者視為未給，opt本身非一般物件(陣列、類別實例、已撤銷之Proxy等)者整份視為未給、照預設執行，選項值為已撤銷之Proxy者視為該鍵未給；command非非空字串或含NUL(空字元)時不啟動子進程，errorType為params，error為'invalid command: must be a non-empty string'或'invalid command: must not contain a NUL character'；請求之params無法序列化為JSON(如含BigInt、循環參照)時errorType亦為params，error為固定訊息'invalid requests[i].params: must be serializable to JSON'(以索引定位，不含method名稱)，已啟動之子進程照常經stop()結束
 *
 * 規則:
 *   - 請求物件含method者為請求，自動配id(自0遞增)並等待同id之回應；含notify者為通知，不配id，送出即繼續
 *   - 回應之判定為「有id且含result或error」；帶id但含method者為伺服器發給客戶端之請求，交由onServerRequest處理(未提供則忽略)；無id者為伺服器通知，交由onNotify(未提供則忽略)
 *   - 依序送出、逐一等待；任一回應含error即中止(results[該方法]=null，errorType='rpc')，除非continueOnError=true
 *   - 全部完成後才stop()；此時之退出不視為失敗
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execCliJsonRpc.test.mjs Github}
 * @memberOf wsemi
 * @param {String} command 輸入執行檔名稱字串
 * @param {Array} [args=[]] 輸入參數字串陣列，預設[]
 * @param {Array} [requests=[]] 輸入請求物件陣列，每項為{ method, params }(請求，等回應)或{ notify, params }(通知，不等回應)，params可省略，陣列於呼叫時讀取為快照(其後對該陣列之增刪不影響本次送出)；非陣列(含null、字串、物件)視為未給而改用預設[]，同args，不報錯；陣列內有元素非含method或notify之物件時errorType為params；陣列Proxy之length非合法陣列長度或小於其自有可列舉索引鍵所示時errorType為params、error為'invalid requests: must be a readable array'(以ownKeys陷阱隱藏索引鍵者無從偵測)，不啟動子進程，預設[]
 * @param {Object} [opt={}] 輸入設定物件，只讀自有屬性且每鍵只取一次(繼承而來之鍵，如被汙染之Object.prototype上之同名屬性，一律不採用)，非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給
 * @param {Number} [opt.timeoutMs=120000] 輸入整體逾時毫秒正整數，須為有效整數且介於1至2147483647(計時器上限；iseint之use:'timer'，可為字串型數字)，涵蓋全部請求與收尾，逾時即樹殺，非預期之輸入(含Infinity、小數、超過2147483647、'0x10'、包裝物件)視為未給而改用預設，不夾至上限、不報錯，預設120000
 * @param {String} [opt.cwd=process.cwd()] 輸入子進程工作目錄字串，預設process.cwd()
 * @param {Object} [opt.env=undefined] 輸入額外注入之環境變數物件，語意同execCli，預設undefined
 * @param {Number} [opt.exitGraceMs=2000] 輸入收尾stop()之寬限毫秒，語意同execCliSession(原樣轉交，由其判定，非預期之輸入改用預設)，預設2000
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeoutMs為非預期之輸入而改用預設時輸出警告布林值，並與opt.funLog一併轉交execCliSession(其對原樣轉交之opt.exitGraceMs之非預期亦警告)，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {String|Boolean} [opt.jsonrpc=undefined] 輸入每則訊息附加之jsonrpc欄位值，true代表'2.0'(MCP等JSON-RPC 2.0協定需要)，字串則原樣附加，預設undefined代表不附加(codex app-server不需要)
 * @param {Boolean} [opt.continueOnError=false] 輸入回應含error時是否繼續送出後續請求布林值，預設false
 * @param {Function} [opt.onNotify=undefined] 輸入伺服器通知(無id訊息)回調函數，格式為(msg)=>{}，預設undefined
 * @param {Function} [opt.onServerRequest=undefined] 輸入伺服器發給客戶端之請求(帶id且含method)回調函數，格式為(msg, session)=>{}，可用session.writeLine回覆，預設undefined
 * @param {Function} [opt.onStderr=undefined] 輸入stderr片段回調函數，格式為(chunk)=>{}，預設undefined。onNotify、onServerRequest、onStderr內拋出之錯誤不會被攔截，將成為未捕捉例外，請於回調內自行處理(該錯誤於回調返回後立即(微任務)原樣重拋，不影響其餘訊息之處理與本函數之結果)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，原樣轉交execCliSession，事件即其工作階段之事件(type為spawn、data、write、stop、grace、timeout、kill、settle、exit，欄位與時機見execCliSession之opt.onTrace，其中write為每則請求或通知寫入stdin一次，timeout之ms為本函數之timeoutMs，stop與grace之ms為exitGraceMs；exit只於子進程被強制定案後才真正結束時通知，可能晚於本函數之resolve)，本函數自身無計時器亦不另通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響本函數；opt.onTrace屬性本身不可讀(getter拋錯)與onStderr相同，errorType為params，預設null
 * @returns {Promise} 回傳Promise，resolve回傳結果物件，內含ok(是否全部成功布林值)、results(以method為鍵之result物件，失敗者為null)、responses(依序之回應陣列，每項為{ id, method, result, error })、error(錯誤訊息字串，成功時為空字串)、errorType(錯誤類型字串: params(參數錯誤，含輸入不可讀與params無法序列化)、notfound(子進程未能啟動，如命令不存在、npm shim之入口檔不存在、非有效執行檔、權限不足、cwd不存在、交execCliSession之cwd、env、exitGraceMs之值不可讀，args之元素不可讀(含陣列Proxy之length不可信者)；error為'<method>: invalid args: must be a readable array'或'<method>: invalid opt.env: must be a readable object'等固定訊息)、timeout(逾時)、exit(已啟動之子進程於回應前結束)、rpc(回應含error)，成功時為空字串)、durationMs(耗時毫秒，為0以上之整數，不受系統時鐘調整影響)、exitCode(子進程離開碼)
 * @example
 * //need test in nodejs
 *
 * async function test() {
 *
 *     let nodeBin = process.execPath
 *
 *     //模擬一行一則JSON之伺服器: 收到請求回{ id, result }, 方法為fail者回error, 收到EOF即結束
 *     let sc = `
 *         let rl = require('readline').createInterface({ input: process.stdin })
 *         rl.on('line', (l) => {
 *             let m = JSON.parse(l)
 *             if (m.id === undefined) return
 *             if (m.method === 'fail') {
 *                 process.stdout.write(JSON.stringify({ id: m.id, error: { code: -1, message: 'bad' } }) + '\\n')
 *             }
 *             else {
 *                 process.stdout.write(JSON.stringify({ id: m.id, result: { method: m.method, params: m.params } }) + '\\n')
 *             }
 *         })
 *         rl.on('close', () => process.exit(0))
 *     `
 *
 *     let r = await execCliJsonRpc(nodeBin, ['-e', sc], [
 *         { method: 'initialize', params: { clientInfo: { name: 'demo' } } },
 *         { notify: 'initialized' },
 *         { method: 'account/read' },
 *     ])
 *     console.log(r.ok, JSON.stringify(r.errorType), r.results['account/read'], r.exitCode)
 *     // => true "" { method: 'account/read' } 0
 *
 *     let r2 = await execCliJsonRpc(nodeBin, ['-e', sc], [
 *         { method: 'fail' },
 *         { method: 'never' },
 *     ])
 *     console.log(r2.ok, r2.errorType, r2.results, r2.error)
 *     // => false rpc { fail: null } fail: bad
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
async function execCliJsonRpc(command, args = [], requests = [], opt = {}) {

    //startTime, 單調時鐘(R-TIME-MONO-01): 只供相減得durationMs, 不是時刻
    let startTime = nowMonoMs()

    //rFail, 統一失敗結構
    let rFail = (errorType, error, ext = {}) => {
        return {
            ok: false,
            results: {},
            responses: [],
            error,
            errorType,
            durationMs: nowMonoMs() - startTime,
            exitCode: null,
            ...ext,
        }
    }

    //輸入之讀取與判型一律於此try內: 讀取拋錯者(requests之元素、opt之任一鍵之getter拋錯)以errorType為params之結果物件回報, 不reject, 不啟動子進程; requests與opt本身為已撤銷之Proxy者不拋錯, 屬型別不符而視為未給
    //交給execCliSession之cwd、env、exitGraceMs亦於此讀取而原樣轉交, 其判型由execCliSession負責(不可讀之值由其以未能啟動回報, 即notfound)
    let timeoutMs = 120000
    let jsonrpc = null
    let continueOnError = false
    let onNotify
    let onServerRequest
    let optSession = {}
    let reqs = [] //requests之快照(入口逐項讀取之元素), 其後依序送出時迭代此陣列, 不再迭代呼叫端之陣列
    let bad = 'opt: must be a readable object' //讀取拋錯時之固定訊息(V19, 接在'invalid '之後; 不含呼叫端所拋出之文字與錯誤碼, V20), 依讀取進度更新為requests或requests[i]
    try {
        let v

        //command, 非空字串且不含NUL(空字元; 含NUL者入口擋下, 不交給spawn之原生訊息)
        if (!isestr(command)) {
            return rFail('params', 'invalid command: must be a non-empty string')
        }
        if (command.includes('\0')) {
            return rFail('params', 'invalid command: must not contain a NUL character')
        }

        //args
        if (!isarr(args)) {
            args = []
        }

        //requests, opt類(簽名預設[]且JSDoc標可選; W-06): 非陣列(含null)視為未給改用預設[], 同args(K3); 陣列內元素不符仍以params回報
        if (!isarr(requests)) {
            requests = []
        }
        bad = 'requests: must be a readable array'
        let nReq = requests.length //長度只讀一次(檢查之值即使用之值; 其後之迭代不再觸及requests之length, 故讀取拋錯之訊息不會誤指某一請求)
        if (Array.isArray(requests) && !isArrayLengthOk(requests, nReq)) {
            return rFail('params', 'invalid requests: must be a readable array') //陣列Proxy謊報length(R-ARRAY-LENGTH-01): 原即少送或不送請求
        }
        for (let i = 0; i < nReq; i++) {
            bad = `requests[${i}]: must be a readable object`
            let q = requests[i]
            if (!isobj(q) || (!isestr(q.method) && !isestr(q.notify))) {
                return rFail('params', `invalid requests[${i}]: must be an object with a non-empty string method or notify`)
            }
            reqs.push(q)
        }
        bad = 'opt: must be a readable object'

        //opt, 以getOptReader讀(dspec V4、R-EXEC-OWNOPT-01): 只讀一般物件之自有屬性、每鍵只取一次, 繼承鍵(如被汙染之Object.prototype)不洩入; 非一般物件(陣列、類別實例、已撤銷之Proxy等)一律視為未給(同空物件); 其getter拋錯者(不可讀)經execOptRead拋出, 由下方catch以固定訊息回報
        //  keys於入口依序預讀全部業務鍵(getOptReader規則3: 順序為keys之各鍵、debug、funLog), 使opt.debug晚於全部業務鍵、各鍵與debug皆只讀一次(V11、排程第437項①)
        let rd = getOptReader('wsemi execCliJsonRpc', opt, { keys: ['timeoutMs', 'jsonrpc', 'continueOnError', 'onNotify', 'onServerRequest', 'onStderr', 'cwd', 'env', 'exitGraceMs', 'onTrace'] })

        //timeoutMs, opt類數值參數以iseint判定(帳本G17、R-OPT-VAL-01): 有效整數且為計時毫秒(1~2147483647)則取Number(v)轉交execCliSession, 非預期(含Infinity、小數、超過計時器上限、'0x10'、包裝物件)改用預設120000, 不夾限
        //判定時只收集, 業務鍵讀完後才讀一次opt.debug(V11)
        let col = optVal.defer()
        v = execOptRead(rd, 'timeoutMs')
        timeoutMs = col.take(v, 120000, RULE_TIMEOUT_MS)

        //jsonrpc
        v = execOptRead(rd, 'jsonrpc')
        if (v === true) {
            v = '2.0'
        }
        jsonrpc = isestr(v) ? v : null

        //continueOnError
        v = execOptRead(rd, 'continueOnError')
        continueOnError = isbol(v) ? v : false

        //callbacks, 於此判型一次(非函數者為undefined), onLine內不再觸及呼叫端之值
        v = execOptRead(rd, 'onNotify')
        onNotify = isfun(v) ? v : undefined
        v = execOptRead(rd, 'onServerRequest')
        onServerRequest = isfun(v) ? v : undefined

        //optSession, onStderr同為回調而於此判型(不可讀為params); cwd、env、exitGraceMs原樣轉交execCliSession判型; onTrace(觀察回調)原樣轉交execCliSession, 事件即其工作階段之事件(本函數自身無計時器亦不另通知)
        v = execOptRead(rd, 'onStderr')
        optSession = {
            cwd: execOptRead(rd, 'cwd'),
            env: execOptRead(rd, 'env'),
            exitGraceMs: execOptRead(rd, 'exitGraceMs'),
            onStderr: isfun(v) ? v : undefined,
            onTrace: execOptRead(rd, 'onTrace'),
        }

        //debug、funLog: 已由getOptReader於入口讀過(讀取拋錯視為未給, 不改變既有失敗路徑; 不再讀opt), 本層timeoutMs之非預期於此警告, 並轉交execCliSession使其對原樣轉交之exitGraceMs之非預期亦能警告
        let dbg = col.flush({ debug: rd.debug, funLog: rd.funLog }, true)
        optSession.debug = dbg.debug
        optSession.funLog = dbg.funLog

    }
    catch (err) {
        return rFail('params', `invalid ${bad}`)
    }

    //state
    let pending = new Map() //id → { method, pm }
    let exitResult = null
    let nextId = 0
    let results = {}
    let responses = []

    //buildMsg
    let buildMsg = (id, method, params) => {
        let m = {}
        if (jsonrpc !== null) {
            m.jsonrpc = jsonrpc
        }
        if (id !== undefined) {
            m.id = id
        }
        m.method = method
        if (params !== undefined) {
            m.params = params
        }
        return m
    }

    //s
    let s = execCliSession(command, args, {
        ...optSession,
        timeoutMs,
        onLine: (line) => {
            line = line.trim()
            if (line === '') {
                return
            }

            //parse, 非JSON行(如日誌)忽略
            let msg
            try {
                msg = JSON.parse(line)
            }
            catch {
                return
            }
            if (!isobj(msg)) {
                return
            }

            //hasId
            let hasId = (msg.id !== undefined && msg.id !== null)

            //回應: 有id且含result或error
            if (hasId && (('result' in msg) || ('error' in msg))) {
                let p = pending.get(msg.id)
                if (p) {
                    pending.delete(msg.id)
                    p.pm.resolve({ msg })
                }
                return
            }

            //伺服器→客戶端之請求: 帶id且含method
            if (hasId && isestr(msg.method)) {
                if (onServerRequest !== undefined) { //已於入口判型(函數或undefined), onLine內不再判型呼叫端之值(值於入口後撤銷時判型會拋出)
                    onServerRequest(msg, s)
                }
                return
            }

            //伺服器通知: 無id
            if (onNotify !== undefined) { //同onServerRequest
                onNotify(msg)
            }
        },
        onExit: (r) => {
            exitResult = r

            //子進程結束, 喚醒所有等待中之請求
            for (let [id, p] of pending) { // eslint-disable-line no-unused-vars
                p.pm.resolve({ exit: r })
            }
            pending.clear()
        },
    })

    //exitToFail, 依退出結果判別errorType
    let exitToFail = (r, method) => {
        let errorType = 'exit'
        if (r.timeout) {
            errorType = 'timeout'
        }
        else if (r.pid === null || r.pid === undefined) {
            errorType = 'notfound' //子進程從未啟動(execCliSession之pid為null): 不論錯誤碼(ENOENT、UNKNOWN、EPERM、參數檢查錯誤、cwd不存在等)皆屬無法啟動, 不以錯誤字樣判定
        }
        let error = isestr(r.error) ? r.error : `子進程於回應前結束(code ${r.code})`
        return rFail(errorType, `${method}: ${error}`, { results, responses, exitCode: r.code })
    }

    //依序送出, 迭代入口之快照reqs(迭代呼叫端之陣列位於try外, 陷阱非決定性之Proxy陣列會於此拋出而reject且子進程殘留至逾時)
    let failed = null
    for (let iReq = 0; iReq < reqs.length; iReq++) {
        let q = reqs[iReq]

        //line, 讀取請求物件並序列化須在try內: params無法序列化(BigInt、循環參照、toJSON拋錯、已撤銷之Proxy等)時以params回報並break, 交下方收尾之stop()結束子進程(不得直接拋出而使子進程殘留至逾時); 其後一律用讀取當下之快照
        //  失敗訊息為固定詞彙(V19、V20): 以索引定位, 不含method名稱(呼叫端之字串)與呼叫端所拋出之文字
        let method
        let notify
        let isNotify
        let id
        let line
        try {
            method = q.method
            notify = q.notify
            isNotify = !isestr(method)
            id = isNotify ? undefined : nextId
            line = JSON.stringify(buildMsg(id, isNotify ? notify : method, q.params))
        }
        catch (err) {
            failed = rFail('params', `invalid requests[${iReq}].params: must be serializable to JSON`, { results, responses })
            break
        }

        //通知: 不配id, 送出即繼續
        if (isNotify) {
            let ok = await s.writeLine(line)
            if (!ok) {
                let r = exitResult || (await s.stop())
                failed = exitToFail(r, notify)
                break
            }
            continue
        }

        //請求: 配id並等待回應
        nextId += 1
        let pm = genPm()
        pending.set(id, { method, pm })
        let ok = await s.writeLine(line)
        if (!ok) {
            pending.delete(id)
            let r = exitResult || (await s.stop())
            failed = exitToFail(r, method)
            break
        }
        let got = await pm

        //子進程於回應前結束
        if (got.exit) {
            failed = exitToFail(got.exit, method)
            break
        }

        //回應
        let msg = got.msg
        if ('error' in msg && msg.error !== null && msg.error !== undefined) {
            setOwnKey(results, method, null)
            responses.push({ id, method, result: null, error: msg.error })
            if (!continueOnError) {
                let em = get(msg, 'error.message')
                failed = rFail('rpc', `${method}: ${isestr(em) ? em : JSON.stringify(msg.error)}`, { results, responses })
                break
            }
            continue
        }
        setOwnKey(results, method, msg.result)
        responses.push({ id, method, result: msg.result, error: null })
    }

    //收尾: 全部完成(或已失敗)後才stop, 此時之退出不視為失敗
    let r = await s.stop()

    //未啟動: 尚未失敗而子進程從未啟動(requests為空陣列時迴圈不經exitToFail), 同exitToFail一律notfound, 不得偽回成功
    if (!failed && (r.pid === null || r.pid === undefined)) {
        let error = isestr(r.error) ? r.error : '子進程未能啟動'
        failed = rFail('notfound', error, { results, responses, exitCode: r.code })
    }

    //failed
    if (failed) {
        failed.durationMs = nowMonoMs() - startTime
        if (failed.exitCode === null) {
            failed.exitCode = r.code
        }
        return failed
    }

    //continueOnError下若有rpc錯誤仍以ok:false回報, 但results與responses完整
    let rpcErrs = responses.filter((x) => x.error !== null)
    if (rpcErrs.length > 0) {
        let x = rpcErrs[0]
        let em = get(x, 'error.message')
        return {
            ok: false,
            results,
            responses,
            error: `${x.method}: ${isestr(em) ? em : JSON.stringify(x.error)}`,
            errorType: 'rpc',
            durationMs: nowMonoMs() - startTime,
            exitCode: r.code,
        }
    }

    return {
        ok: true,
        results,
        responses,
        error: '',
        errorType: '',
        durationMs: nowMonoMs() - startTime,
        exitCode: r.code,
    }
}


export default execCliJsonRpc
