import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import cloneData from './cloneData.mjs'
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import isestr from './isestr.mjs'
import haskey from './haskey.mjs'
import getTrace from './getTrace.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import optVal from './_optVal.mjs'
import { nowMonoMs } from './_nowMono.mjs'


//timeAlive: opt類參數, 有效整數且為正數(iseint, min: 1), 非預期(含Infinity)改用預設10000; timeAlive只與時間差比較(不交給計時器), 故不設計時器上限(use: 'timer')
//timeDetect: opt類參數, 有效整數且為正數計時毫秒(iseint, use: 'timer', min: 1; 交給setInterval), 非預期改用預設50
let RULE_TIME_ALIVE = { fn: 'alive', name: 'opt.timeAlive', kind: 'eint', chk: { min: 1 } }
let RULE_TIME_DETECT = { fn: 'alive', name: 'opt.timeDetect', kind: 'eint', chk: { use: 'timer', min: 1 } }


//copyData, 複製單元之data供事件與回傳值使用(避免外部修改內部數據), 複製時拋錯(如data之getter拋錯)則回傳null, 使單一單元之壞資料不影響其他單元與偵測
//  經cloneData: 位元組值不共用記憶體, 函數、Error、Promise等不可複製者保留原參照
function copyData(data) {
    try {
        return cloneData(data)
    }
    catch (err) {
        return null
    }
}


/**
 * 偵測單元是否在線
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/alive.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Integer} [opt.timeAlive=10000] 輸入判斷單元是否斷線之延時正整數(1至9007199254740991，數字字串亦可)，單位為毫秒ms，預設為10000；非預期(0、負數、小數、Infinity、超過安全整數、'0x10'等)視為未給而改用預設10000，不報錯(Infinity不代表永不斷線)；timeAlive只與時間差比較、不交給原生計時器，故不設2147483647之計時器上限
 * @param {Integer} [opt.timeDetect=50] 輸入偵測佇列間隔時間正整數(1至2147483647，數字字串亦可)，單位為毫秒ms，預設為50；非預期(0、負數、小數、Infinity、超過2147483647、'0x10'等)視為未給而改用預設50，不報錯、不夾至上限
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeAlive或opt.timeDetect為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數同一行程只警告一次，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入監聽器拋錯之通報(無error監聽者時)輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，建立時取快照，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入警告與診斷之出口函數：opt.debug之警告以(msg, { fn, reason, key })呼叫，監聽器拋錯之通報(無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)；給予時皆只交給它而不寫console，未給則警告用console.warn、通報用console.error，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'enter'或'leave'時為即將發出該message事件(含key、now同事件內容)，'tick'時為每次偵測佇列(含size為偵測前之單元數)，'stop'時為佇列已空而停止偵測；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響偵測，clear後不再呼叫；於'enter'之回調內呼叫clear者，clear已回傳該單元，故該則enter之message事件不再發出；於'leave'之回調內呼叫clear者，該單元已移出佇列而不在clear之回傳內，故該則leave之message事件照發(now為0)，其後才停止，預設null
 * @returns {Object} 回傳事件物件，可呼叫函數on、trigger、get、clear。trigger給予單元的唯一key字串與攜帶數據data物件，on為監聽事件，需自行監聽message事件取得單元進出事件。get事件可取得alive內視為存活的單元清單(含剛trigger而尚未發出enter者)。clear為釋放：立即清除偵測計時器、取消尚未發出之enter、清空佇列，本身不發事件，其後不再發出任何事件、trigger無效、get回傳[]，可重複呼叫(釋放為終態，需重新偵測者另建alive；唯一例外為於opt.onTrace之'leave'回調內呼叫者，見該項)；clear回傳已發出enter且尚未leave之單元陣列[{ key, data }]，供使用端補發離線通知，再次呼叫回傳[]；監聽器於派發中呼叫clear亦安全，同一輪尚未處理之單元不再派發。leave事件、get與clear所給之data為複製品，data無法複製(如其getter拋錯)之單元則為null，不拋錯，其他單元不受影響；data為函數、Error、Promise等不可複製之型別者為原參照。事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發(通知型)：監聽器同步拋錯不使行程崩潰，其後之監聽器照呼叫；監聽器回傳之原生Promise被reject(如async監聽器)亦由本模組攔截，不成unhandledRejection。每個拋出值改以error事件回報{ fun: 'listener', name, msg, args }，無error監聽者則console.error輸出安全摘要
 * @example
 *
 * async function topAsync() {
 *
 *     function test1() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             let oAL = alive({ timeAlive: 1500 })
 *             let t = Date.now()
 *
 *             let a = { data: 123 }
 *             let b = { data: '34.56' }
 *
 *             setTimeout(() => {
 *                 console.log(parseInt((Date.now() - t)) + 'ms', 'trigger a1')
 *                 oAL.trigger('a', a)
 *             }, 500)
 *
 *             setTimeout(() => {
 *                 console.log(parseInt((Date.now() - t)) + 'ms', 'trigger a2')
 *                 oAL.trigger('a', a)
 *             }, 1900)
 *
 *             setTimeout(() => {
 *                 console.log(parseInt((Date.now() - t)) + 'ms', 'trigger b1')
 *                 oAL.trigger('b', b)
 *             }, 1000)
 *
 *             setTimeout(() => {
 *                 console.log(parseInt((Date.now() - t)) + 'ms', 'trigger b2')
 *                 oAL.trigger('b', b)
 *             }, 3000)
 *
 *             oAL.on('message', function({ eventName, key, data, now }) {
 *                 console.log(parseInt((Date.now() - t)) + 'ms', { eventName, key, data, now })
 *                 ms.push(eventName + '|' + key)
 *             })
 *
 *             setTimeout(() => {
 *                 resolve(ms)
 *             }, 5000)
 *
 *         })
 *     }
 *     console.log('test1')
 *     let r1 = await test1()
 *     console.log(JSON.stringify(r1))
 *     // test1
 *     // 503ms trigger a1
 *     // 508ms { eventName: 'enter', key: 'a', data: { data: 123 }, now: 1 }
 *     // 1001ms trigger b1
 *     // 1003ms { eventName: 'enter', key: 'b', data: { data: '34.56' }, now: 2 }
 *     // 1901ms trigger a2
 *     // 2523ms { eventName: 'leave', key: 'b', data: { data: '34.56' }, now: 1 }
 *     // 3002ms trigger b2
 *     // 3004ms { eventName: 'enter', key: 'b', data: { data: '34.56' }, now: 2 }
 *     // 3430ms { eventName: 'leave', key: 'a', data: { data: 123 }, now: 1 }
 *     // 4544ms { eventName: 'leave', key: 'b', data: { data: '34.56' }, now: 0 }
 *     // ["enter|a","enter|b","leave|b","enter|b","leave|a","leave|b"]
 *
 *     function test2() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             let oAL = alive({ timeAlive: 1500 })
 *
 *             oAL.on('message', function({ eventName, key }) {
 *                 ms.push(eventName + '|' + key)
 *             })
 *
 *             oAL.trigger('a', { data: 123 })
 *
 *             setTimeout(() => {
 *                 oAL.trigger('b', { data: '34.56' })
 *                 let r = oAL.clear() //b剛trigger尚未發出enter, 故只回傳a, 且b之enter不再發出
 *                 ms.push('clear|' + r.map((v) => v.key).join(','))
 *             }, 500)
 *
 *             setTimeout(() => {
 *                 resolve(ms)
 *             }, 2500)
 *
 *         })
 *     }
 *     console.log('test2')
 *     let r2 = await test2()
 *     console.log(JSON.stringify(r2))
 *     // test2
 *     // ["enter|a","clear|a"]
 *
 * }
 * topAsync().catch(() => {})
 *
 */
function alive(opt = {}) {
    let ev = evem() //message事件於timer內派發, 監聽器出錯不得殺行程, 故派發處以evEmit攔截
    let q = Object.create(null) //queue, 以trigger之key為鍵; 用無原型物件使任意字串皆為一般鍵, 一般物件時__proto__會改掉佇列之原型、constructor等原型屬性名會被haskey誤判為已存在而不發enter
    let n = 0 //佇列內之單元數, 隨q之增刪與清空同步更新; 不以size(q)逐次計算, 否則大量單元同時進出時之總耗時為單元數之平方
    let t = null //timer
    let tEnters = new Set() //尚未發出enter之計時器, 供clear取消
    let entered = new Set() //已發出enter且尚未leave之單元key, 供clear回傳
    let cleared = false //是否已clear, clear為終態

    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()

    //timeAlive, 有效則取Number(v), 非預期(含Infinity)改用預設, 不代表永不斷線
    let timeAlive = col.take(get(opt, 'timeAlive'), 10000, RULE_TIME_ALIVE)

    //timeDetect, 有效則取Number(v), 非預期(含Infinity、超出計時器上限)改用預設, 不夾至上限
    let timeDetect = col.take(get(opt, 'timeDetect'), 50, RULE_TIME_DETECT)

    //trace, 觀察回調(opt.onTrace), 未給時為null
    let trace = getTrace(opt)

    //optEmit, evEmit之設定: 監聽器拋錯之通報經opt.logDetail、opt.funLog之快照(R-DIAG-01規則14)
    let optEmit = { tag: 'alive', ...pickDiagOpt(opt) }

    col.flush(opt)

    function detect() {
        if (cleared) {
            return
        }
        if (t !== null) {
            return
        }
        t = setInterval(() => {
            //console.log('q', q)

            if (trace) {
                trace('tick', { size: n })
            }

            //detect
            each(q, (v, key) => {

                //t
                let t = nowMonoMs() - v.time //單調時鐘, 系統時鐘往回撥時不延後離線之判定

                //check, 超過指定延時則視為離開
                if (t > timeAlive) {

                    //data, 複製品, 無法複製時為null
                    let data = copyData(v.data)

                    //複製途中(data之getter)呼叫clear者, clear已回傳本單元, 不再派發其leave
                    if (cleared) {
                        return false
                    }

                    //刪除佇列內key紀錄
                    delete q[key]
                    n--
                    entered.delete(key)

                    //emit leave
                    if (trace) {
                        trace('leave', { key, now: n })
                    }
                    evEmit(ev, 'message', [{ eventName: 'leave', key, data, now: n }], optEmit)

                    //監聽器於派發中呼叫clear時須立即停止本輪, 不再處理或派發
                    //  each走的是本輪開始時之鍵清單, 而clear已清空佇列, 續走會讀到不存在之單元而拋錯
                    if (cleared) {
                        return false
                    }

                }
            })

            //已clear者計時器已於clear內清除
            if (cleared) {
                return
            }

            //clear, 當無任何訊息存在
            if (n === 0) {
                clearInterval(t)
                t = null
                if (trace) {
                    trace('stop', {})
                }
            }

        }, timeDetect)
    }

    function trigger(key, data) {

        //已clear為終態, 不建立計時器亦不發事件
        if (cleared) {
            return
        }

        //check
        if (!isestr(key)) {
            console.log('trigger need key')
            return
        }

        //check
        if (!haskey(q, key)) {
            //因需判斷是否為新單元故需放於update前, 而emit內可能會被存取q, 故需要用setTimeout脫勾使q為被更新資訊, 才能正確取得當前單元數量
            //不用evEmitDelay, 因其參數於呼叫時即求值, now會少計本單元; 計時器存入tEnters供clear取消
            let te = setTimeout(() => {

                //已發出, 移出待取消清單
                tEnters.delete(te)

                //派發前即標記已enter, 使監聽器於派發中呼叫clear時能回傳本單元, 以與其leave配對
                if (haskey(q, key)) {
                    entered.add(key)
                }

                //emit enter
                if (trace) {
                    trace('enter', { key, now: n })
                }

                //於enter之觀察回調內呼叫clear者, clear已回傳本單元, 不再派發其enter
                if (cleared) {
                    return
                }

                evEmit(ev, 'message', [{ eventName: 'enter', key, data, now: n }], optEmit)

            }, 1)
            tEnters.add(te)

            //計入本單元
            n++
        }

        //update
        q[key] = { data, time: nowMonoMs() }

        //detect
        detect()

    }

    function _get() {
        let rs = []
        each(q, (v, k) => {
            rs.push({ key: k, data: copyData(v.data) }) //逐單元複製, 避免外部修改內部數據, 無法複製者只有該單元之data為null
        })
        return rs
    }

    function clear() {

        //已clear則回傳[], 可重複呼叫
        if (cleared) {
            return []
        }
        cleared = true

        //清除偵測計時器
        if (t !== null) {
            clearInterval(t)
            t = null
        }

        //取消尚未發出之enter
        for (let te of tEnters) {
            clearTimeout(te)
        }
        tEnters.clear()

        //已發出enter且尚未leave之單元, 形狀同get; get含尚未發出enter者, 使用端拿其配對leave會出現有leave無enter
        let rs = []
        each(q, (v, k) => {
            if (entered.has(k)) {
                rs.push({ key: k, data: copyData(v.data) }) //同get之複製法
            }
        })

        //清空佇列, 同建立時用無原型物件
        q = Object.create(null)
        n = 0
        entered.clear()

        return rs
    }

    //save
    ev.trigger = trigger
    ev.get = _get
    ev.clear = clear

    return ev
}


export default alive
