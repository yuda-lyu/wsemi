import get from 'lodash-es/get.js'
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import waitFun from './waitFun.mjs'
import haskey from './haskey.mjs'
import getTrace from './getTrace.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import optVal from './_optVal.mjs'
import readErrInUse from './_errInUse.mjs'
import { nowMonoMs } from './_nowMono.mjs'


//timeExpire: opt類參數, 有效整數且為正數(iseint, min: 1), 非預期(含Infinity)改用預設30分鐘; timeExpire只與時間差比較(不交給計時器), 故不設計時器上限(use: 'timer')
//timeDetect: opt類參數, 有效整數且為正數計時毫秒(iseint, use: 'timer', min: 1; 交給setInterval), 非預期改用預設2000
//attemptNum、timeInterval: waitExist與waitNotExist之opt類參數, attemptNum為個數(use: 'count', min: 1), 預設30; timeInterval為計時毫秒(use: 'timer', min: 1; 交給waitFun之setInterval), 預設100
let RULE_TIME_EXPIRE = { fn: 'cacheSt', name: 'opt.timeExpire', kind: 'eint', chk: { min: 1 } }
let RULE_TIME_DETECT = { fn: 'cacheSt', name: 'opt.timeDetect', kind: 'eint', chk: { use: 'timer', min: 1 } }
let RULE_WAIT_ATTEMPT_NUM = { fn: 'cacheSt', name: 'optWait.attemptNum', kind: 'eint', chk: { use: 'count', min: 1 } }
let RULE_WAIT_TIME_INTERVAL = { fn: 'cacheSt', name: 'optWait.timeInterval', kind: 'eint', chk: { use: 'timer', min: 1 } }


/**
 * 非同步狀態旗標快取，含TTL與互斥/同步原語，可用於在單一process內協調非同步動作之執行順序與資源獨占
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/cacheSt.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.timeExpire=1800000] 輸入TTL過期時間正整數(1至9007199254740991，數字字串亦可)，單位為毫秒ms，key寫入超過此時間後將被內部偵測週期自動刪除，預設30分鐘(1800000ms)；非預期(0、負數、小數、Infinity、超過安全整數、'0x10'等)視為未給而改用預設，不報錯(Infinity不代表永不過期)；timeExpire只與時間差比較、不交給原生計時器，故不設2147483647之計時器上限
 * @param {Integer} [opt.timeDetect=2000] 輸入TTL偵測週期正整數(1至2147483647，數字字串亦可)，單位為毫秒ms，預設2000；非預期(0、負數、小數、Infinity、超過2147483647、'0x10'等)視為未給而改用預設，不報錯、不夾至上限
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeExpire、opt.timeDetect(以及waitExist、waitNotExist之optWait.attemptNum、optWait.timeInterval)為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數同一行程只警告一次，預設false；waitExist與waitNotExist之debug與funLog取自其自身所傳之optWait
 * @param {Boolean} [opt.logDetail=false] 輸入監聽器拋錯之通報(無error監聽者時)輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，建立時取快照，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入警告與診斷之出口函數：opt.debug之警告以(msg, { fn, reason, key })呼叫，監聽器拋錯之通報(無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)；給予時皆只交給它而不寫console，未給則警告用console.warn、通報用console.error，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於TTL偵測週期內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；僅涵蓋TTL偵測週期，不含set、get、check、checkWithSet、setWithFree、del之呼叫(其本身皆為同步完成，並已有同名事件可由on監聽)，亦不含waitExist與waitNotExist之輪詢(其輪詢事件由waitFun之opt.onTrace提供，本函數不轉發，其開始與結束已有waitExist、waitNotExist事件可由on監聽)；type為'expire'時為偵測到key已超過timeExpire而剛被刪除(含key、age為其寫入至本次偵測之毫秒數)，'detect'時為每次偵測週期結束(含n為第幾次偵測、size為偵測前之key數、expired為本次刪除之key數)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響快取，clear後不再呼叫(含clear時正在進行之偵測週期之餘下部分)，預設null
 * @returns {Object} 回傳事件物件，內含上述對外方法可呼叫，亦提供on用於監聽各方法之事件。setWithFree(keys, fn, opt)之opt.errInUse為任一key已被占用時之拒絕值：非空字串則原樣以其拒絕；函數則於本次已占之key皆回滾後以被占用之key呼叫(不帶接收者)，以其同步回傳值拒絕(可為Error物件等任意值)，其拋錯，或回傳undefined、null、空字串、Promise(含只有then之物件，不等待，其後失敗不成unhandledRejection)者用預設之拒絕值；未給(undefined、null)則以字串'setWithFree: key in use: <key>'拒絕，給了而為其他型別、空字串或讀取拋錯者視為未給，opt非一般物件者整份視為未給。setWithFree之opt.debug須恰為true才於errInUse無效或其函數沒有可用之值時警告(固定詞彙，出口為同一opt之funLog，未給則console.warn，同一情形每個行程只警告一次)，與cacheSt之opt.debug無關。fn自己之失敗一律原樣傳出，不受errInUse影響；占用與fn以相同文字失敗時無從由文字分辨，須分辨者errInUse給函數而回傳自己持有之物件。setWithFree事件之msg不受errInUse影響。waitExist(key, optWait)與waitNotExist(key, optWait)之optWait.attemptNum為最大嘗試次數正整數(1至4294967295，預設30)、optWait.timeInterval為嘗試週期正整數(1至2147483647，單位ms，預設100)，非預期(含Infinity、超出範圍、'0x10'等)視為未給而改用預設，不報錯(attemptNum為Infinity不代表無限次輪詢)。事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發(通知型)：監聽器同步拋錯不使行程崩潰，其後之監聽器照呼叫；監聽器回傳之原生Promise被reject(如async監聽器)亦由本模組攔截，不成unhandledRejection。每個拋出值改以error事件回報{ fun: 'listener', name, msg, args }，無error監聽者則console.error輸出安全摘要
 * @example
 *
 * let test1 = async () => {
 *     let ms = []
 *
 *     let cs = cacheSt({ timeExpire: 10000 })
 *
 *     //案例: mutex取得與釋放
 *     let b1 = cs.checkWithSet('myLock') //第一次取得lock, 回true
 *     ms.push({ '1st checkWithSet': b1 })
 *     let b2 = cs.checkWithSet('myLock') //第二次嘗試, 已被占用回false
 *     ms.push({ '2nd checkWithSet': b2 })
 *     await cs.del('myLock')             //釋放lock
 *     let b3 = cs.checkWithSet('myLock') //釋放後可再取
 *     ms.push({ 'after del checkWithSet': b3 })
 *
 *     cs.clear() //結束時停止TTL偵測timer
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test1()
 * // ms [
 * //   { '1st checkWithSet': true },
 * //   { '2nd checkWithSet': false },
 * //   { 'after del checkWithSet': true }
 * // ]
 *
 * let test2 = async () => {
 *     let ms = []
 *
 *     let cs = cacheSt({ timeExpire: 10000 })
 *
 *     //案例: 多key原子占用並執行函數, 結束自動釋放
 *     let r = await cs.setWithFree(['lockA', 'lockB'], async () => {
 *         ms.push({ inside: 'fn running' })
 *         return 'done'
 *     })
 *     ms.push({ result: r })
 *     ms.push({ 'lockA after': await cs.check('lockA') }) //已自動釋放
 *     ms.push({ 'lockB after': await cs.check('lockB') }) //已自動釋放
 *
 *     cs.clear()
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test2()
 * // ms [
 * //   { inside: 'fn running' },
 * //   { result: 'done' },
 * //   { 'lockA after': false },
 * //   { 'lockB after': false }
 * // ]
 *
 * let test3 = async () => {
 *     let ms = []
 *
 *     let cs = cacheSt({ timeExpire: 10000 })
 *
 *     //案例: 等待key出現 (條件變數模式)
 *     setTimeout(() => {
 *         cs.set('ready', 'data-x')
 *     }, 200)
 *
 *     await cs.waitExist('ready', { attemptNum: 30, timeInterval: 100 }) //3秒內等候ready出現
 *     let v = await cs.get('ready')
 *     ms.push({ 'after waitExist': v })
 *
 *     cs.clear()
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test3()
 * // ms [
 * //   { 'after waitExist': 'data-x' }
 * // ]
 *
 * let test4 = async () => {
 *     let ms = []
 *
 *     let cs = cacheSt({ timeExpire: 10000 })
 *     cs.checkWithSet('save:u1') //處理中
 *
 *     //案例: 已被占用時以指定之值拒絕, 未給errInUse者為預設之字串
 *     let run = (opt) => cs.setWithFree(['save:u1'], async () => 'done', opt).catch((err) => ms.push(err))
 *     await run()
 *     await run({ errInUse: 'saveInProgress' })
 *     await run({ errInUse: (key) => ({ code: 'IN_USE', key }) })
 *
 *     cs.clear()
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test4()
 * // ms [
 * //   'setWithFree: key in use: save:u1',
 * //   'saveInProgress',
 * //   { code: 'IN_USE', key: 'save:u1' }
 * // ]
 *
 */
function cacheSt(opt = {}) {

    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()

    //timeExpire, 有效則取Number(v), 非預期(含Infinity)改用預設, 不代表永不過期
    let timeExpire = col.take(get(opt, 'timeExpire', null), 30 * 60 * 1000, RULE_TIME_EXPIRE)

    //timeDetect, 有效則取Number(v), 非預期(含Infinity、超出計時器上限)改用預設, 不夾至上限
    let timeDetect = col.take(get(opt, 'timeDetect', null), 2000, RULE_TIME_DETECT)

    let trace = getTrace(opt) //觀察回調, 未傳時為null, 各站點以if (trace)略過而不組事件物件

    //optEmit, evEmit之設定: 監聽器拋錯之通報經opt.logDetail、opt.funLog之快照(R-DIAG-01規則14)
    let optEmit = { tag: 'cacheSt', ...pickDiagOpt(opt) }

    col.flush(opt)
    let nDetect = 0 //偵測週期序號, 僅於通知時遞增
    let released = false //clear後不再通知(含正在進行之偵測週期之餘下部分)
    let ev = evem() //detect事件於setInterval內派發, 其餘於呼叫端同步堆疊或await之後派發且監聽器可能為async, 監聽器出錯不得殺行程, 故派發處以evEmit攔截

    let _gs = Object.create(null) //以呼叫端之key為鍵; 用無原型物件使任意字串皆為一般鍵, 一般物件時__proto__會改掉其原型(且不會過期)、constructor等原型屬性名會被haskey誤判為已存在

    let _set = async (key, value = true) => {
        _gs[key] = {
            time: nowMonoMs(),
            value,
        }
        let msg = `set: ${key}`
        evEmit(ev, 'set', [{ state: 'success', msg }], optEmit)
    }

    let _get = async (key) => {
        let r = _gs[key]
        let value = r === undefined ? null : r.value
        let msg = `get: ${key}`
        evEmit(ev, 'get', [{ state: 'success', msg }], optEmit)
        return value
    }

    let _check = async (key) => {
        let exist = haskey(_gs, key)
        let msg = `check: ${key} = ${exist}`
        evEmit(ev, 'check', [{ state: 'success', msg }], optEmit)
        return exist
    }

    let _checkWithSet = (key) => {
        if (haskey(_gs, key)) {
            let msg = `checkWithSet: key in use: ${key}`
            evEmit(ev, 'checkWithSet', [{ state: 'error', msg }], optEmit)
            return false
        }
        _gs[key] = {
            time: nowMonoMs(),
            value: true,
        }
        let msg = `checkWithSet: ${key}`
        evEmit(ev, 'checkWithSet', [{ state: 'success', msg }], optEmit)
        return true
    }

    let _setWithFree = async (keys, fn, optSet) => {

        //errInUse, 占用時之拒絕值(非空字串或函數), 未給或非預期者用預設之msg
        let errInUse = readErrInUse(optSet)

        evEmit(ev, 'setWithFree', [{ state: 'start' }], optEmit)
        let _ks = []
        for (let key of keys) {
            if (_checkWithSet(key)) {
                _ks.push(key)
            }
            else {
                //回滾已占之 key
                for (let k of _ks) {
                    delete _gs[k]
                }
                let msg = `setWithFree: key in use: ${key}`
                evEmit(ev, 'setWithFree', [{ state: 'error', msg }], optEmit)
                return Promise.reject(errInUse(key, msg)) //此時已回滾, errInUse為函數者其內可再占用已回滾之key
            }
        }
        try {
            let r = await fn()
            let msg = `setWithFree: ${keys.join(', ')}`
            evEmit(ev, 'setWithFree', [{ state: 'success', msg }], optEmit)
            return r
        }
        catch (err) {
            //組訊息時讀取err可能拋錯(已撤銷之Proxy、會拋之getter), 須包try, 否則外傳者被換成該讀取錯誤而非原錯誤
            let s = ''
            try {
                s = `${(err && err.message) || err}`
            }
            catch (e) {}
            let msg = `setWithFree: fn threw: ${s}`
            evEmit(ev, 'setWithFree', [{ state: 'error', msg }], optEmit)
            throw err
        }
        finally {
            for (let k of _ks) {
                delete _gs[k]
            }
        }
    }

    let _del = async (key) => {
        delete _gs[key]
        let msg = `del: ${key}`
        evEmit(ev, 'del', [{ state: 'success', msg }], optEmit)
    }

    let _waitExist = async (key, optWait = {}) => {

        //attemptNum, 有效則取Number(v), 非預期(含Infinity)改用預設, 不代表無限次輪詢
        let colWait = optVal.defer()
        let attemptNum = colWait.take(get(optWait, 'attemptNum', null), 30, RULE_WAIT_ATTEMPT_NUM)

        //timeInterval, 有效則取Number(v), 非預期(含Infinity、超出計時器上限)改用預設, 不夾至上限
        let timeInterval = colWait.take(get(optWait, 'timeInterval', null), 100, RULE_WAIT_TIME_INTERVAL)
        colWait.flush(optWait)

        evEmit(ev, 'waitExist', [{ state: 'start' }], optEmit)

        //waitFun 達 attemptNum 會 reject 'exceeded attemptNum', 須包 catch 才能拋出自家較明確之 timeout 訊息
        try {
            await waitFun(() => haskey(_gs, key), { attemptNum, timeInterval })
        }
        catch (e) {
            let msg = `waitExist timeout (${attemptNum * timeInterval}ms): ${key}`
            evEmit(ev, 'waitExist', [{ state: 'error', msg }], optEmit)
            return Promise.reject(msg)
        }

        let msg = `waitExist resolved: ${key}`
        evEmit(ev, 'waitExist', [{ state: 'success', msg }], optEmit)

    }

    let _waitNotExist = async (key, optWait = {}) => {

        //attemptNum, 同waitExist
        let colWait = optVal.defer()
        let attemptNum = colWait.take(get(optWait, 'attemptNum', null), 30, RULE_WAIT_ATTEMPT_NUM)

        //timeInterval, 同waitExist
        let timeInterval = colWait.take(get(optWait, 'timeInterval', null), 100, RULE_WAIT_TIME_INTERVAL)
        colWait.flush(optWait)

        evEmit(ev, 'waitNotExist', [{ state: 'start' }], optEmit)

        //同 _waitExist, 包 catch 才能拋出自家較明確之 timeout 訊息
        try {
            await waitFun(() => !(haskey(_gs, key)), { attemptNum, timeInterval })
        }
        catch (e) {
            let msg = `waitNotExist timeout (${attemptNum * timeInterval}ms): ${key}`
            evEmit(ev, 'waitNotExist', [{ state: 'error', msg }], optEmit)
            return Promise.reject(msg)
        }

        let msg = `waitNotExist resolved: ${key}`
        evEmit(ev, 'waitNotExist', [{ state: 'success', msg }], optEmit)

    }

    let t = setInterval(() => {

        evEmit(ev, 'detect', [{ state: 'start' }], optEmit)

        let now = nowMonoMs() //單調時鐘, 系統時鐘往回撥時不延後過期之判定
        let keys = Object.keys(_gs)
        let nExpired = 0 //本次刪除之key數, 僅供觀察回調
        for (let key of keys) {
            let r = _gs[key]
            if (r && (now - r.time) > timeExpire) {
                delete _gs[key]
                nExpired++
                if (trace && !released) {
                    trace('expire', { key, age: now - r.time })
                }
            }
        }

        if (trace && !released) {
            trace('detect', { n: ++nDetect, size: keys.length, expired: nExpired })
        }

        evEmit(ev, 'detect', [{ state: 'finish' }], optEmit)

    }, timeDetect)

    let clear = () => {
        released = true
        clearInterval(t)
    }

    //save
    ev.checkWithSet = _checkWithSet
    ev.setWithFree = _setWithFree
    ev.set = _set
    ev.get = _get
    ev.check = _check
    ev.del = _del
    ev.waitExist = _waitExist
    ev.waitNotExist = _waitNotExist
    ev.clear = clear

    return ev
}


export default cacheSt
