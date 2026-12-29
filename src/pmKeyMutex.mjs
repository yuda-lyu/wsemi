import isfun from './isfun.mjs'
import getOptReader from './getOptReader.mjs'
import getTrace from './getTrace.mjs'
import nowMono from './_nowMono.mjs'


/**
 * 依key分組之非同步互斥鎖(per-key mutex)，相同key之呼叫循序執行(排隊)，不同key之呼叫互不影響可並行
 *
 * 通過new建構後回傳run函數，run(key, fn)會將fn接在該key當前佇列尾端，等前面同key之fn皆執行完畢才輪到自己執行。可用於避免同一資源(以key識別)被並發存取，例如同一檔案、同一帳號、同一筆資料之非同步操作須序列化時
 *
 * 各caller之成敗互相獨立：某個fn拋錯(reject)只會將錯誤傳回給該次呼叫者，不會阻擋同key後續排隊之caller執行。不同key各自獨立排隊，彼此並行。當某key之佇列全數結束(無排隊中亦無執行中)，會自動清除該key之內部記錄，避免Map無限增長
 *
 * run之第3引數opt可限等候時間(opt.waitMs)：自呼叫起於waitMs毫秒內仍未輪到(fn未開始)者，該次呼叫reject固定字串'exceeded waitMs'，其fn永不執行，輪次到時略過；同key之其後呼叫照排隊順序執行，互斥不受影響。fn已開始者不受waitMs約束(執行時間不限)；事件迴圈被同步佔住致計時器遲到時，fn開始前另以單調時鐘比對期限，超過者同樣放棄(呼叫時前面無人排隊者不比對)。waitMs為0代表等候計時器觸發(下一個計時器輪次)時仍未輪到即reject(前面之fn於此之前以微任務完成者，本次仍會輪到而執行)
 *
 * waitMs之等候計時器不unref(排程第917項b輪評估後維持)：即使前面執行中之fn不佔事件迴圈(如等待永不落定之Promise或已unref之計時器)，行程亦會存活至等候到期並處理逾時(reject 'exceeded waitMs')，不會帶著未落定之等候結束；計時器只保證行程存活至有機會處理逾時，不保證準時(事件迴圈被同步佔住時reject隨之延後)；停止等候(reject)、fn開始執行、fn落定為不同時點，waitMs只決定前兩者何者先發生。代價為此情形下行程最多多存活waitMs。未給waitMs者不設計時器，不延長行程。
 *
 * 續行之時序：fn落定後，同key之下一個呼叫若緊接在後且會執行(未因逾waitMs而放棄)，其fn於微任務中即開始(其同步部分先執行)，先於本次呼叫端在await run(...)之後之續行(給waitMs時，下一個fn在其內之第一個await之後之部分亦可能先於該續行)；下一個為已放棄者時先略過之，其後之fn之開始與本次之續行孰先不保證；互斥只涵蓋fn本身，呼叫端於await之後之程式不在臨界區內，須於臨界區內完成之收尾(讀取時刻、寫入狀態、通知等)請放在fn之內。
 *
 * run之第3引數可給opt.startNow為true：同key前面沒有呼叫(無執行中亦無排隊中)時，fn於run呼叫內即開始(其同步部分於run返回前執行完)，未給時fn一律於微任務中開始。供原為同步完成之函數改以本函數互斥時不改變開始時點；前面有呼叫者仍照排隊，互斥、結果與事件之種類及先後不變。fn於其同步部分再以同key呼叫run者，該呼叫排在本次之後，與未給時相同(於fn內等待它會互相等待)
 *
 * run之第3引數可給觀察回調opt.onTrace(格式為(e)=>{}，e為凍結之事件物件{ type, ... }，同步且不帶接收者呼叫，回傳值、拋錯與rejection皆忽略，未給時行為同前，規則見sgud/rule/rulebook.md之R-TRACE-01)，只通知本次呼叫之事件：'queue'{ ahead }為排入該key之佇列(於run呼叫內同步通知，ahead為排在前面之呼叫數，含執行中與已放棄而輪次未到者)；'start'為即將呼叫fn；'done'{ ok }為fn已完成(resolve為true、reject或拋錯為false)，於本次呼叫之Promise落定之前；'timeout'{ ms, by }為逾opt.waitMs而放棄(ms即waitMs；by為'timer'代表等候計時器到期，'deadline'代表輪到時以單調時鐘判定已逾)，於reject之前；'skip'為放棄者之輪次到時略過(fn不執行；由計時器放棄者此時早已reject)。fn非函數者不排入佇列、不通知
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pmKeyMutex.test.mjs Github}
 * @memberOf wsemi
 * @returns {Function} 回傳run函數，第1參數key為分組識別字串(相同key循序執行，不同key並行)，第2參數fn為待執行之非同步函數(回傳Promise)，第3參數opt為選填之設定物件{ waitMs, startNow, onTrace, debug, funLog }(waitMs為有效整數0~2147483647，數字字串亦可，非預期之輸入視為未給即不限等候；startNow見上，恰為true才生效，預設false；onTrace見上，非函數或讀取拋錯視為未給；debug、funLog同getOptReader)。run回傳為Promise，resolve回傳fn成功結果而reject回傳fn失敗結果；fn非函數時(執行期提交之工作，不同步拋錯)該次呼叫之Promise立即以固定字串'invalid fn: must be a function'被reject，不排入該key之佇列、不等待同key前面之呼叫、不影響同key其他呼叫(修前為排隊輪到時以引擎原生TypeError被reject)
 * @example
 *
 * async function topAsync() {
 *
 *     async function test1() {
 *         let ms = []
 *         let mx = pmKeyMutex()
 *
 *         function fun(key, v, d) {
 *             console.log('call', key + '-' + v)
 *             ms.push('call ' + key + '-' + v)
 *             return new Promise(function(resolve) {
 *                 setTimeout(function() {
 *                     console.log('resolve', key + '-' + v)
 *                     ms.push('resolve ' + key + '-' + v)
 *                     resolve('#' + v)
 *                 }, d)
 *             })
 *         }
 *
 *         //相同key 'A' 之 a1、a2 循序執行(a1完成才換a2), 不同key 'B' 之 b1 與 'A' 並行
 *         let pms = []
 *         pms.push(mx('A', () => fun('A', 'a1', 300)).then(r => ms.push('then A-a1: ' + r)))
 *         pms.push(mx('A', () => fun('A', 'a2', 100)).then(r => ms.push('then A-a2: ' + r)))
 *         pms.push(mx('B', () => fun('B', 'b1', 200)).then(r => ms.push('then B-b1: ' + r)))
 *         await Promise.all(pms)
 *         return ms
 *     }
 *     console.log('test1')
 *     let r1 = await test1()
 *     console.log(JSON.stringify(r1))
 *     // test1
 *     // call A-a1
 *     // call B-b1
 *     // resolve B-b1
 *     // resolve A-a1
 *     // call A-a2
 *     // resolve A-a2
 *     // ["call A-a1","call B-b1","resolve B-b1","then B-b1: #b1","resolve A-a1","call A-a2","then A-a1: #a1","resolve A-a2","then A-a2: #a2"]
 *
 *     async function test2() {
 *         let ms = []
 *         let mx = pmKeyMutex()
 *
 *         function funOk(v, d) {
 *             return new Promise(function(resolve) {
 *                 setTimeout(function() {
 *                     resolve('#' + v)
 *                 }, d)
 *             })
 *         }
 *         function funErr(v, d) {
 *             return new Promise(function(resolve, reject) {
 *                 setTimeout(function() {
 *                     reject('err-' + v)
 *                 }, d)
 *             })
 *         }
 *
 *         //同key 'K' 中 k2 拋錯, 只會將錯誤傳回k2之呼叫者, 不會阻擋後續排隊之k3執行
 *         let pms = []
 *         pms.push(mx('K', () => funOk('k1', 100)).then(r => ms.push('then k1: ' + r), e => ms.push('catch k1: ' + e)))
 *         pms.push(mx('K', () => funErr('k2', 100)).then(r => ms.push('then k2: ' + r), e => ms.push('catch k2: ' + e)))
 *         pms.push(mx('K', () => funOk('k3', 100)).then(r => ms.push('then k3: ' + r), e => ms.push('catch k3: ' + e)))
 *         await Promise.all(pms)
 *         return ms
 *     }
 *     console.log('test2')
 *     let r2 = await test2()
 *     console.log(JSON.stringify(r2))
 *     // test2
 *     // ["then k1: #k1","catch k2: err-k2","then k3: #k3"]
 *
 *     //等候上限: 前一個工作佔住key超過waitMs者reject, 其fn不執行
 *     let mx = pmKeyMutex()
 *     let p1 = mx('W', () => new Promise((resolve) => setTimeout(() => resolve('w1'), 200)))
 *     let p2 = mx('W', () => 'w2', { waitMs: 50 }).catch((e) => e)
 *     console.log(JSON.stringify(await Promise.all([p1, p2])))
 *     // ["w1","exceeded waitMs"]
 *
 *     //前面沒有呼叫時於呼叫當下即開始
 *     let ms = pmKeyMutex()
 *     let vs = []
 *     let p3 = ms('S', () => vs.push('fn'), { startNow: true })
 *     vs.push('after run')
 *     await p3
 *     console.log(JSON.stringify(vs))
 *     // ["fn","after run"]
 *
 *     //觀察回調: 本次呼叫之事件
 *     let mt = pmKeyMutex()
 *     let es = []
 *     await mt('T', () => 't', { onTrace: (e) => es.push(e) })
 *     console.log(JSON.stringify(es))
 *     // [{"type":"queue","ahead":0},{"type":"start"},{"type":"done","ok":true}]
 *
 * }
 * topAsync().catch(() => {})
 *
 */
function pmKeyMutex() {

    function ClsPmKeyMutex() {

        //每個 key 對應一條 Promise chain 之尾端 (下一個 caller 須 await 它)
        let chains = new Map()

        //每個 key 當前排隊中 (含執行中) 的 caller 數, 用於最後一個釋放時清掉 entry
        let counts = new Map()

        //release, 佇列內一個工作結束(含放棄者之輪次略過) → decrement 計數
        let release = (key) => {
            let cnt = counts.get(key) - 1
            if (cnt <= 0) {
                //最後一個 caller 結束 → 清掉 entry 避免 Map 無限增長
                counts.delete(key)
                chains.delete(key)
            }
            else {
                counts.set(key, cnt)
            }
        }

        let run = async (key, fn, opt) => {

            //fn 為執行期提交之工作: 無效以固定字串 (不回顯值) reject 該次呼叫, 不排隊 (不動 chains、counts), 判定本身拋錯 (如已撤銷之 Proxy) 亦視為無效; 不排隊者不通知onTrace
            if (!isfun(fn)) {
                return Promise.reject('invalid fn: must be a function')
            }

            //waitMs, 等候上限(排程第895項B15): 有效整數計時毫秒(0~2147483647), 非預期視為未給(不限); opt只在給了第3引數時讀
            //trace, 觀察回調opt.onTrace(R-TRACE-01), 讀取拋錯者視為未給
            //startNow, 前面沒有呼叫時於呼叫當下即開始, 恰為true才生效
            let waitMs = null
            let startNow = false
            let trace = null
            if (opt !== undefined && opt !== null) {
                let rd = getOptReader('wsemi pmKeyMutex', opt)
                waitMs = rd.int('waitMs', null, { use: 'timer' }, 'an integer from 0 to 2147483647')
                startNow = rd('startNow', false, (x) => typeof x === 'boolean', 'a boolean', 'false')
                try {
                    trace = getTrace(opt)
                }
                catch (err) {
                    trace = null
                }
            }

            //取得當前 chain 尾; 若無則以 resolved promise 起頭
            let prev = chains.get(key) || Promise.resolve()
            let ahead = counts.get(key) || 0 //排在前面(含執行中、已放棄而輪次未到者)之呼叫數

            //abandoned, 等候逾時者其輪次到時不執行fn; started, fn已開始(其後不再逾時)
            let abandoned = false
            let started = false
            let tmr = null
            let tStart = (waitMs !== null && waitMs > 0 && ahead > 0) ? nowMono() : null //前面無人者沒有等候, 不以期限否決(呼叫端其後之同步工作不算等候)
            //abandon, 放棄(逾等候上限), by為'timer'或'deadline'
            let abandon = (by) => {
                abandoned = true
                if (trace) {
                    trace('timeout', { ms: waitMs, by })
                }
            }
            let work = async () => {
                //事件迴圈被同步佔住時計時器晚於本微任務執行, 開始fn之前另以單調時鐘比對期限(waitMs為0者以計時器輪次判定)
                if (!abandoned && tStart !== null && nowMono() - tStart > waitMs) {
                    abandon('deadline')
                }
                if (abandoned) {
                    if (trace) {
                        trace('skip', {})
                    }
                    return undefined
                }
                started = true
                if (tmr !== null) {
                    clearTimeout(tmr)
                    tmr = null
                }
                if (!trace) {
                    return await fn()
                }
                trace('start', {})
                let v
                try {
                    v = await fn()
                }
                catch (err) {
                    trace('done', { ok: false })
                    throw err
                }
                trace('done', { ok: true })
                return v
            }

            //新 caller 接在尾端: 不論 prev 成功或失敗, 都要輪到自己執行 fn
            //(prev 的成敗不該影響後續 caller 是否有機會跑)
            //startNow且前面沒有呼叫者: next先建立而於下方(chains與counts更新、queue事件之後)即呼叫work, 使fn內以同key再呼叫者排在本呼叫之後
            let begin = null
            let next = startNow && ahead === 0
                ? new Promise((resolve) => {
                    begin = () => resolve(work())
                })
                : prev.then(work, work)

            //把 chain 尾推進到自己; 用 .catch(() => {}) 包一層防止 unhandled rejection
            //(後續 caller 仍從原 next 取結果, 此包裝只影響「鏈尾 reference」)
            chains.set(key, next.catch(() => {}))

            //increment 計數
            counts.set(key, ahead + 1)

            //queue事件於chains與counts更新之後通知: 回調內再以同key呼叫者排在本呼叫之後
            if (trace) {
                trace('queue', { ahead })
            }

            //begin, work為非同步函數不會同步拋錯, fn之拋錯成為next之拒絕
            if (begin !== null) {
                begin()
            }

            //未限等候: 同前版
            if (waitMs === null) {
                try {
                    return await next
                }
                finally {
                    release(key)
                }
            }

            //限等候: 計數於輪次結束(執行完或略過)時才減, 放棄者不使佇列提前清除(否則同key之後來者與執行中者並行)
            //等候計時器刻意不unref(排程第917項b輪): 保證等候中之呼叫於waitMs內落定, 前面之fn不佔事件迴圈時行程亦存活至到期並reject, 不帶著未落定之呼叫結束
            return new Promise((resolve, reject) => {
                //已開始者(startNow)沒有等候, 不設計時器(否則fn完成後行程仍存活至waitMs)
                if (!started) {
                    tmr = setTimeout(() => {
                        tmr = null
                        if (!started) {
                            abandon('timer')
                            reject('exceeded waitMs')
                        }
                    }, waitMs)
                }
                next.then((v) => {
                    release(key)
                    if (abandoned) {
                        clearTimeout(tmr)
                        reject('exceeded waitMs') //以期限比對放棄者(計時器尚未觸發); 已由計時器reject者此處無作用
                        return
                    }
                    resolve(v)
                }, (err) => {
                    release(key)
                    reject(err)
                })
            })
        }

        return run
    }

    return new ClsPmKeyMutex()
}


export default pmKeyMutex
