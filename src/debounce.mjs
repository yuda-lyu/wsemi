import isfun from './isfun.mjs'
import pm2resolve from './pm2resolve.mjs'
import getTrace from './getTrace.mjs'
import getDiag from './getDiag.mjs'
import optVal from './_optVal.mjs'
import { nowMonoMs } from './_nowMono.mjs'


//ms: opt類參數(位置參數, 預設300), 有效整數且為正數(iseint, min: 1), 非預期(含Infinity)改用預設300; ms只與時間差比較(不交給計時器, 偵測週期固定10ms), 故不設計時器上限(use: 'timer')
let RULE_MS = { fn: 'debounce', name: 'ms', kind: 'eint', chk: { min: 1 } }


/**
 * 函數去除抖動
 *
 * 呼叫無回傳值，任務不被等待；任務同步拋錯或其Promise被reject時記錄而不外拋(不產生未處理之rejection)，不影響後續佇列；輸入非函數時不排入佇列(不影響已排入之任務)，記錄'invalid func: must be a function'
 *
 * 記錄經getDiag(opt)之出口(診斷輸出與遮罩之單一實作，規則R-DIAG-01)：任務拋出之值常含權杖、使用者識別或資料值，不得原樣輸出。預設以console.error只輸出固定詞彙之label'[wsemi debounce] task threw'與安全摘要{ errType, errCode }；opt.logDetail為true時改輸出遮罩後之拋出值；opt.funLog為函數時輸出只交給它，不寫console。輸入非函數時以console.log輸出固定詞彙'[wsemi debounce] invalid func: must be a function'(同樣可由opt.funLog接管)
 *
 * 回傳之函數另帶cancel()：立即停止偵測(清除偵測計時器)並丟棄尚未執行之任務，回傳undefined；已開始執行之任務(含其尚未完成之Promise)不受影響、不被中止；未有待執行之任務時呼叫亦無妨(只通知事件)；cancel之後再呼叫去除抖動函數，則如同初次呼叫重新排入並開始偵測
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/debounce.test.mjs Github}
 * @memberOf wsemi
 * @param {Integer} [ms=300] 輸入未有調用的時間區間，為正整數(1至9007199254740991，數字字串亦可)，預設300ms；非預期(0、負數、小數、Infinity、超過安全整數、'0x10'等)視為未給而改用預設300ms，不報錯(Infinity不代表永不觸發)；ms只與時間差比較、不交給原生計時器，故不設2147483647之計時器上限
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.debug=false] 輸入是否於ms為非預期之輸入時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一行程只警告一次，預設false；警告出口為opt.funLog，以(msg, { fn, reason, key })呼叫，其形狀同診斷輸出之(label, safe, detail)(msg為固定詞彙之label，{ fn, reason, key }為安全摘要，無detail)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'push'時為任務排入佇列(含size為排入後之佇列長度)，'start'時為開始偵測(每10ms檢查一次是否已超過ms未有調用)，'run'時為已超過ms未有調用而即將執行最後之任務(含dropped為被捨棄之較早任務數)，'stop'時為佇列已空而停止偵測，'cancel'時為呼叫cancel()(含dropped為被丟棄之待執行任務數、stopped為是否停止了進行中之偵測布林值；cancel不另通知'stop')；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響去除抖動，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入是否於console輸出遮罩後之任務拋出值，須為true才生效，同getDiag，建構時取快照，預設false(只輸出安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數，格式為(label, safe, detail)=>{}，給予時記錄只交給它而不寫console，同getDiag，建構時取快照，預設null
 * @returns {Function} 回傳去除抖動函數，格式為(func, ...input)=>undefined，func為欲去除抖動之任務函數，input為呼叫func時之引數；另帶cancel方法
 * @example
 *
 * async function topAsync() {
 *
 *     function test1() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             let dbc = debounce(300)
 *
 *             let i = 0
 *             function core(name) {
 *                 i++
 *                 ms.push({ name, i })
 *                 console.log({ name, i })
 *             }
 *
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('A')
 *                 })
 *             }, 100)
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('B')
 *                 })
 *             }, 200)
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('C')
 *                 })
 *             }, 250)
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('D')
 *                 })
 *             }, 350)
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('E')
 *                 })
 *             }, 400)
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 800)
 *         })
 *     }
 *     console.log('test1')
 *     let r1 = await test1()
 *     console.log(JSON.stringify(r1))
 *     // test1
 *     // { name: 'E', i: 1 }
 *     // [{"name":"E","i":1}]
 *
 *     function test2() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             let dbc = debounce(300)
 *
 *             let i = 0
 *             function core(name) {
 *                 i++
 *                 ms.push({ name, i })
 *                 console.log({ name, i })
 *             }
 *
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('A')
 *                 })
 *             }, 50)
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('B')
 *                 })
 *             }, 100)
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('C')
 *                 })
 *             }, 150)
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('D')
 *                 })
 *             }, 500)
 *             setTimeout(function() {
 *                 dbc(() => {
 *                     core('E')
 *                 })
 *             }, 550)
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 1400)
 *         })
 *     }
 *     console.log('test2')
 *     let r2 = await test2()
 *     console.log(JSON.stringify(r2))
 *     // test2
 *     // { name: 'C', i: 1 }
 *     // { name: 'E', i: 2 }
 *     // [{"name":"C","i":1},{"name":"E","i":2}]
 *
 * }
 * topAsync().catch(() => {})
 *
 */
function debounce(ms = 300, opt = {}) {

    function ClsDebounce(ms) {
        let last = null //最後一筆待執行之任務{ func, input }, 無則為null; 較早者不會執行, 故只計數而不保留(其引數可能為大物件)
        let n = 0 //佇列長度: 上次執行或cancel之後排入之筆數
        let t = null //timer
        let tLast = nowMonoMs() //單調時鐘(系統時鐘往回撥時不延後執行); 先初始化, 之後由每次run覆蓋

        //ms, 有效則取Number(ms), 非預期(含Infinity)改用預設
        //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
        let col = optVal.defer()
        ms = col.take(ms, 300, RULE_MS)

        //trace, 觀察回調(opt.onTrace), 未給時為null
        let trace = getTrace(opt)

        //diag, 診斷輸出出口(opt.logDetail、opt.funLog, 建構時取快照; 任務拋出之值與固定詞彙之記錄皆經此, 不原樣console輸出)
        let diag = getDiag(opt)

        col.flush(opt)

        function detect() {
            if (t !== null) {
                return
            }
            t = setInterval(() => {

                //check
                if (n === 0) {
                    clearInterval(t)
                    t = null
                    if (trace) {
                        trace('stop', {})
                    }
                    return
                }

                //tDiff
                let tDiff = nowMonoMs() - tLast

                //check
                if (tDiff > ms) { //超過指定延時則呼叫指定func

                    //取最後的任務與清空佇列
                    let m = last
                    n--
                    if (trace) {
                        trace('run', { dropped: n })
                    }
                    last = null //回調內再排入者一併清空
                    n = 0

                    //執行最後任務, 不論成功失敗都須持續執行至無佇列
                    //有可能為sync或async, async時不await, 須持續執行至無佇列; 結果經pm2resolve正規化, 同步拋錯與非同步reject一律記錄, 不使計時器回呼拋錯亦不產生未處理之rejection
                    pm2resolve(m.func)(...m.input)
                        .then((res) => {
                            if (res.state === 'error') {
                                //記錄經diag(永不拋錯), 外層try為最後防線, 否則成為未處理之rejection(同evEmit之通報)
                                try {
                                    diag('[wsemi debounce] task threw', diag.brief(res.msg), () => res.msg, 'error')
                                }
                                catch (err) {}
                            }
                        })

                }

            }, 10) //10ms偵測, 啟動後跑timer, 無佇列則會停止減耗
            if (trace) {
                trace('start', {})
            }
        }

        function run(func, ...input) {

            //check
            if (!isfun(func)) {
                diag('[wsemi debounce] invalid func: must be a function')
                return
            }

            //save
            tLast = nowMonoMs()
            last = { func, input }
            n++
            if (trace) {
                trace('push', { size: n })
            }

            //detect
            detect()

        }

        //cancel, 停止偵測並丟棄待執行之任務; 已開始執行之任務(含其Promise)不受影響; 之後再呼叫run則重新開始偵測
        function cancel() {
            let dropped = n
            let stopped = t !== null
            if (stopped) {
                clearInterval(t)
                t = null
            }
            last = null
            n = 0
            if (trace) {
                trace('cancel', { dropped, stopped })
            }
        }
        run.cancel = cancel

        return run
    }

    return new ClsDebounce(ms)
}


export default debounce
