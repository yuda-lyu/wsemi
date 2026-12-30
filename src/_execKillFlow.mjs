import genPm from './genPm.mjs'
import getErrorMessage from './getErrorMessage.mjs'
import getTrace from './getTrace.mjs'
import iseint from './iseint.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import readNewKey from './_optNewKey.mjs'
import { PID_CHK, PID_DESC, TIMEOUT_SYNC } from './_execKillKit.mjs'
import { TIMEOUT_VERIFY } from './_execKillVerify.mjs'


//本檔為內部使用, 不由index匯出: execProcessKillPid之兩種模式(opt.useSync)共用之單一流程(規格〈同步與非同步模式之統一〉S8)
//  讀opt、檢查pid與opt.startMs、'start'、'verify'、'done'、'fail'事件、成功訊息、失敗訊息、明細物件皆在此(單一擁有者); 同步與非同步只差殺程序之執行(等待)方式與失敗之呈現
//  殺程序之原語(spawn、spawnSync)不在此(不引用child_process): 非同步原語在execProcessKillPid.mjs、同步原語在_execKillSync.mjs(既有測試以檔名釘住兩處之呼叫站點), 由呼叫端經prims傳入


//TIMEOUT_CHK, opt.timeout之有效範圍
let TIMEOUT_CHK = { use: 'timer', min: 1 }

//isStartMs, opt.startMs須為原始數字之非負整數(毫秒), 不收數字字串與包裝物件: 其值取自execProcessList之startMs, 他種型別代表呼叫端取錯
let isStartMs = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0


/**
 * 強制關閉指定PID程序之單一流程(兩種模式共用)
 *
 * @param {String} fn 輸入函數名(警告訊息之標籤，如'execProcessKillPid')
 * @param {*} pid 輸入程序pid
 * @param {*} opt 輸入呼叫端之設定物件
 * @param {Object} prims 輸入殺程序之原語：{ kill(npid, timeout, callback, verify), killSync(npid, timeout, verify) }，kill為非同步原語(callback(err, { code, notFound, mismatch, timedOut }))，killSync為同步原語(回傳{ err, code, notFound, mismatch, timedOut })，mismatch未給視為false；verify未給opt.startMs時為null，否則為{ startMs, timeout, given, on }：timeout為核對步驟之時限毫秒，given為opt.timeout是否有給(有給者核對與終止共用之)，on(state)由原語於得知核對結果時呼叫一次，state為'match'、'mismatch'、'gone'、'unknown'
 * @returns {Promise|String|Object} 同步模式回傳成功訊息`pid[N] killed`(opt.returnDetail為true時回傳明細物件)，失敗拋Error(message同非同步reject之字串)；非同步模式回傳Promise，resolve同上，reject失敗訊息字串，永不同步拋錯
 */
function killPid(fn, pid, opt, prims) {

    //rd, 以getOptReader讀opt(dspec V4、R-EXEC-OWNOPT-01): 只讀一般物件之自有屬性、每鍵只取一次, 繼承鍵(如被汙染之Object.prototype)不洩入; 非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給; 讀取不拋錯
    let rd = getOptReader(`wsemi ${fn}`, opt)

    //trace, 觀察回調(opt.onTrace), 未給時為null; opt不可讀(getter拋錯、已撤銷之Proxy)時視同未給(rd.read於讀取拋錯回undefined), 回調屬觀察用途不得改變本函數既有行為; 以入口讀得之自有屬性組成物件交給getTrace(不讓getTrace讀呼叫端之opt)
    let trace = getTrace({ onTrace: rd.read('onTrace') })

    //returnDetail(排程第895項B5), K3: 非預期視為未給; 讀取不拋錯
    let returnDetail = rd('returnDetail', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

    //useSync, 須恰為true才同步(S2: 非布林、讀取拋錯視為未給取預設false); 先於timeout讀取(其值決定timeout之預設)
    let useSync = rd('useSync', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

    //timeout, K3: 非預期視為未給; 預設同步模式為TIMEOUT_SYNC(阻塞事件迴圈不可無限等), 非同步模式為null(Windows不限、其他平台15秒)
    let timeout = rd.int('timeout', useSync ? TIMEOUT_SYNC : null, TIMEOUT_CHK, 'an integer from 1 to 2147483647')

    //startMs, 起始時刻之核對(選配): 決定殺誰, 屬「給了但無效即拒絕」之鍵; null亦拒絕(execProcessList以null表示不明, 視為未給等於未核對而殺); 只讀一次
    let sm = readNewKey(opt, 'startMs', isStartMs, 'a non-negative integer', true)

    //pm
    let pm = useSync ? null : genPm()

    //check pid, 必須參數(R-EXEC-ARG-01): 須為1至2147483647之整數或其十進位數字字串, 檢測之值即使用之值(K4, 轉換後之數字); 無效以固定訊息回報(V19、V20: 不含pid之值), 先於任何殺程序之動作(V17)
    //  不用Number()轉型: null、''、[]得0、true得1、'0x10'得16、小數經取整、負數照交殺程序之函數, 而0與負數於POSIX為殺行程群組或全部可殺之程序; 判型用iseint(不拋錯、不呼叫被檢測值之方法, 包裝物件視為無效)
    let ok = false
    try {
        ok = iseint(pid, PID_CHK)
    }
    catch (err) {
        ok = false
    }
    let npid = ok ? Number(pid) : null

    //check startMs, 於pid之後判定, 失敗通道同pid無效(整句固定訊息, 不依returnDetail, 先於任何子指令)
    let msgArg = ok ? sm.err : `invalid pid: must be ${PID_DESC}`
    if (msgArg !== null) {
        if (trace) {
            trace('fail', { pid: npid, msg: msgArg })
        }
        if (useSync) {
            throw new Error(msgArg)
        }
        pm.reject(msgArg)
        return pm
    }

    //verify, 給了startMs時交給原語之核對設定
    let verify = null
    if (sm.v !== undefined) {
        let given = iseint(rd.read('timeout'), TIMEOUT_CHK)
        verify = {
            startMs: sm.v,
            timeout: given ? timeout : TIMEOUT_VERIFY,
            given,
            on: (state) => {
                if (trace) {
                    trace('verify', { pid: npid, state })
                }
            },
        }
    }

    //outcome, 殺程序結果之共同收尾: 通知'fail'或'done'事件, 回傳{ ok: true, value }或{ ok: false, msg }
    let outcome = (err, info) => {
        let msg = ''
        if (err) {
            let m = getErrorMessage(err)
            if (trace) {
                trace('fail', { pid: npid, msg: m })
            }
            msg = `pid[${npid}] kill failed: ${m}`
        }
        else if (trace) {
            trace('done', { pid: npid })
        }
        if (returnDetail) {
            return { ok: true, value: { ok: !err, pid: npid, code: info.code, notFound: info.notFound, mismatch: info.mismatch === true, timedOut: info.timedOut, msg } }
        }
        if (err) {
            return { ok: false, msg }
        }
        return { ok: true, value: `pid[${npid}] killed` }
    }

    if (trace) {
        trace('start', { pid: npid })
    }

    //同步模式
    if (useSync) {
        let r
        try {
            r = prims.killSync(npid, timeout, verify)
        }
        catch (err) {
            r = { err, code: null, notFound: false, timedOut: false }
        }
        let o = outcome(r.err, r)
        if (!o.ok) {
            throw new Error(o.msg)
        }
        return o.value
    }

    //非同步模式: 原語同步拋錯視為該次殺程序失敗(非同步模式永不同步拋錯, 規格驗收項); fin只收第一次之結果(原語於回呼之後才拋錯時不重複通知事件)
    let finished = false
    let fin = (err, info) => {
        if (finished) {
            return
        }
        finished = true
        let o = outcome(err, info)
        if (o.ok) {
            pm.resolve(o.value)
        }
        else {
            pm.reject(o.msg)
        }
    }
    try {
        prims.kill(npid, timeout, fin, verify)
    }
    catch (err) {
        fin(err, { code: null, notFound: false, timedOut: false })
    }
    return pm
}


export default killPid
