import assert from 'assert'
import { fileURLToPath } from 'url'
//import setTimeoutHp from '../src/setTimeoutHp.mjs'
import { runPmSettle } from './tools/pmSettleRun.mjs'
import { runChildCase } from './tools/runChildCase.mjs'


//setTimeoutHp以getTimeHp(hrtime, 非Date)計時, 假時鐘控制不了, 故觀察回調(opt.onTrace)之案於子行程(test/tools/hpTraceRunner.mjs)以事件同步(R-TRACE-01)
let runner = fileURLToPath(new URL('./tools/hpTraceRunner.mjs', import.meta.url))
let cache = {}
function runHp(caseName) {
    if (!cache[caseName]) {
        cache[caseName] = runChildCase(runner, caseName).r
    }
    return cache[caseName]
}


describe(`setTimeoutHp`, function() {

    it(`no test for timer`, function() {
        assert.strict.deepStrictEqual(1, 1)
    })

})


describe(`setTimeoutHp settle(R-PM-SETTLE-01)`, function() {

    it(`setTimeoutHp: async回呼reject不產生未處理之rejection, 經診斷出口記錄固定詞彙label且不含拋出值之訊息 [規則2、10; R-DIAG-01規則20, twsm1b]`, function() {
        let { r } = runPmSettle('hpAsyncReject')
        let { loggedTimeout, leaked } = r.out
        //JSDoc「fun同步拋錯或其Promise被reject時經診斷出口記錄而不外拋」「預設…只輸出固定詞彙之label'[wsemi setTimeoutHp] fun threw'與安全摘要」: 記錄存在、拋出值之訊息不出現
        assert.strict.deepStrictEqual({ loggedTimeout, leaked }, { loggedTimeout: true, leaked: false })
        assert.strict.deepStrictEqual(r.unhandled, [])
    })

})


describe(`setTimeoutHp 非函數(dspec §11 W-15甲①; 原R-PM-SETTLE-01規則12)`, function() {

    it(`fun非函數(10值)時同步拋Error('invalid fun: must be a function'), 不啟動計時器、不通知onTrace、不輸出opt.debug警告、不記錄 [W-15甲①]`, function() {
        let { r } = runPmSettle('nonFunHp')
        //dspec §11 W-15甲①「建立物件或立即啟動之參數無效即同步拋錯、先於任何副作用(setTimeoutHp／setIntervalHp不啟動計時器…)」; 訊息為V19固定格式不回顯值(V20)
        //替身計數計時器之啟動點(timers為0), onTrace未收到任何事件(events為[]), interval為無效值且opt.debug為true時funLog未收到警告(warns為[]): fun之檢測先於interval之檢測
        let bad = { threw: true, isError: true, msg: 'invalid fun: must be a function', timers: 0, warns: [], events: [] }
        let keys = ['undefined', 'null', 'zero', 'num', 'str', 'bool', 'obj', 'arr', 'pm', 'revokedObj']
        let all = Object.fromEntries(keys.map((k) => [k, bad]))
        assert.strict.deepStrictEqual(r.out.out.timeout, all)
        assert.strict.deepStrictEqual(r.out.out.interval, all)
        //陽性對照: 有效fun時替身確實攔得到計時器之啟動(1次)、opt.debug警告(interval為'abc'者1則)與onTrace之start事件, 證明上列0與[]不是替身或回調失效
        assert.strict.deepStrictEqual(r.out.ctl.timeout, { timers: 1, warns: 1, events: ['start'] })
        //全程無console.log記錄(原到期才記錄Error('fn is not a function')), 無未處理之rejection與未捕捉例外(R-PM-SETTLE-01規則2)
        assert.strict.deepStrictEqual(r.out.logs, [])
        assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
    })

})


describe(`setTimeoutHp interval驗證`, function() {

    it(`should treat an unexpected interval as not given (default 1ms) and start normally: fire once no earlier than 1ms, call fun once, log nothing, return null`, function() {
        let r = runHp('timeoutInvalid')
        let labels = ['0', '-5', 'NaN', 'Infinity', '-Infinity', '"abc"', '""', '" "', 'null', 'true', '{}', '[]']
        //第221項第二批g1timer組(dspec K3, 使用者2026-10-31): interval為opt類參數, JSDoc「非預期之輸入視為未給而改用預設1毫秒並照常啟動，不報錯、不記錄」且回傳null
        //(舊版: 不啟動、不調用fun、以console.log記錄Error('interval is not a positive finite number')各一次)
        //start事件為呼叫當下同步可見(startedSync為1); 其後fire(僅通知一次)與result:success各一次、fun被調用一次, 到期不早於1ms(下界, 不受負載影響), 全程無記錄
        assert.strict.deepStrictEqual(r.out.items, labels.map((v) => ({ v, ret: null, startedSync: 1, seq: ['start', 'fire', 'result:success'], elapsedOk: true, calls: 1 })))
        assert.strict.deepStrictEqual(r.out.totalLogs, 0)
        assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
    })

    it(`should start for a valid interval (omitted, integer, decimal, numeric string with spaces), fire no earlier than it, and log nothing`, function() {
        let r = runHp('timeoutValid')
        //JSDoc interval「預設1」「須為正有限數(通常為正整數，數字字串亦可)」; elapsed「必不小於interval」(下界, 不受負載影響)
        assert.strict.deepStrictEqual(r.out.out, ['undefined', '1', '0.5', '"20"', '" 20 "', '20.5'].map((v) => ({ v, elapsedOk: true })))
        assert.strict.deepStrictEqual(r.out.logs, [])
        assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
    })

})


describe(`setTimeoutHp 觀察回調(onTrace)`, function() {

    it(`should notify start, expiry and an error result once for a fun revoked after creation, log it once, never fire earlier than interval, and return null`, function() {
        let r = runHp('timeoutRevokedAfterStart')
        let { ret, seq, nLogsAt, minElapsed, after } = r.out
        //JSDoc 回傳null; 'fire'僅通知一次; 第836項起isfun以typeof判定, 建立後才被撤銷之函數Proxy仍為函數而被調用, 調用即拋TypeError, 'result'之state為'error'(原為'invalid')並經診斷出口記錄一次; 建立時之無效fun已同步拋錯(見nonFunHp案)
        assert.strict.deepStrictEqual(ret, null)
        assert.strict.deepStrictEqual(seq, ['start', 'fire', 'result:error'])
        assert.strict.deepStrictEqual(nLogsAt, 1)
        //JSDoc elapsed「必不小於interval」(下界, 不受負載影響)
        assert.strict.deepStrictEqual(minElapsed >= 30, true)
        //到期後不再調用與記錄(觀察窗內; 到期只一次已由事件序列斷言)
        assert.strict.deepStrictEqual(after, { events: 0, logs: 0 })
        assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
    })

    it(`should notify the result state (success, error, cancelled, invalid) after calling fun once and before logging, and log only errors and invalid`, function() {
        let r = runHp('timeoutStates')
        let { out } = r.out
        //JSDoc 'fire'為即將調用fun、'result'為該次調用已有結果而即將記錄; fun同步拋錯或其Promise被reject時console.log記錄, 取消與成功不記錄
        let ok = (state, calls, logs) => ({
            seq: ['start', 'fire', `result:${state}`],
            order: calls === 1 ? ['start', 'fire', 'call', 'result'] : ['start', 'fire', 'result'],
            calls,
            logs,
        })
        let pick = (o) => ({ seq: o.seq, order: o.order, calls: o.calls, logs: o.logs })
        //twsm1b(R-DIAG-01規則20): 記錄經getDiag出口, 預設為console.error之固定詞彙label與安全摘要, 拋出值之訊息(b1、b2)不輸出
        let TH = '[wsemi setTimeoutHp] fun threw {"errType":"Error"}'
        let THT = '[wsemi setTimeoutHp] fun threw {"errType":"TypeError"}' //第836項: 已撤銷之函數Proxy之typeof仍為function, 經isfun與pm2resolve之檢測後被調用, 調用即拋TypeError
        assert.strict.deepStrictEqual(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, pick(v)])), {
            sync: ok('success', 1, []),
            async: ok('success', 1, []),
            syncThrow: ok('error', 1, [TH]),
            asyncReject: ok('error', 1, [TH]),
            cancelled: ok('cancelled', 1, []),
            revoked: ok('error', 0, [THT]), //建立後才被撤銷之函數Proxy: 調用即拋TypeError(未經包裝故calls為0), 記錄一筆(只輸出label與錯誤類別); 原為'invalid'
        })
        //JSDoc elapsed「必不小於interval」
        assert.strict.deepStrictEqual(Object.values(out).every((v) => v.minElapsed >= 20), true)
        assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
    })

    it(`should behave the same without onTrace, with a recording onTrace, and with a throwing, rejecting or invalid onTrace`, function() {
        //R-TRACE-01 P3: 未傳觀察回調時之對外行為不變(第3參數可省略, 同舊版之setTimeoutHp(fun, interval)); P4: 回調之拋錯與回傳值不影響計時與調用、不產生未處理之rejection
        //假時鐘控制不了hrtime計時, 故五種模式於真實計時器下各跑同一情境, 以事件(fun被調用、記錄筆數)為同步點
        let r = runHp('timeoutP34')
        //fun非函數(W-15甲①)於五種模式皆同步拋Error('invalid fun: must be a function')且不記錄(logs只有boom)
        let exp = { rets: [null, null], calls: 1, logs: ['[wsemi setTimeoutHp] fun threw {"errType":"Error"}'], thrownC: 'invalid fun: must be a function' } //twsm1b: 記錄為固定詞彙label與安全摘要(不含boom)
        assert.strict.deepStrictEqual(r.out.results, [exp, exp, exp, exp, exp])
        //紀錄器確實收到事件
        assert.strict.deepStrictEqual(r.out.recTypes, ['fire', 'result', 'start'])
        assert.strict.deepStrictEqual({ unhandled: r.unhandled, uncaught: r.uncaught }, { unhandled: [], uncaught: [] })
    })

    it(`should notify through onTrace with frozen events of primitive fields and no receiver`, function() {
        //R-TRACE-01 P4: 事件為凍結物件、各type之欄位固定且皆為原始值、回調不帶接收者
        let r = runHp('timeoutStates')
        assert.strict.deepStrictEqual(r.out.fields, {
            keys: {
                start: 'type',
                fire: 'type,elapsed',
                result: 'type,state',
            },
            primitive: true,
            plain: true,
        })
    })

})


//排程第610項⑤之常駐路徑(twsm1b; R-DIAG-01規則20): fun拋錯之記錄經getDiag(opt)出口——預設console.error只出固定詞彙label與安全摘要; opt.funLog為函數時只交給它(不寫console); opt.logDetail為true時console.error輸出遮罩後之拋出值
describe(`setTimeoutHp 診斷出口(opt.funLog、opt.logDetail)`, function() {

    //runOnce, 建立計時器(fun拋出thrown), 以第一筆診斷輸出(funLog或console.error)為同步點(防懸置上限3秒), 回傳funLog之呼叫與console之記錄
    let runOnce = async (thrown, opt) => {
        let fn = (await import('../src/setTimeoutHp.mjs')).default
        let rec = { log: [], error: [] }
        let calls = []
        let raw = { log: console.log, error: console.error }
        let stop = null
        try {
            await new Promise((resolve, reject) => {
                let t = setTimeout(() => reject(new Error('no diag output within 3s')), 3000)
                let done = () => {
                    clearTimeout(t)
                    resolve()
                }
                console.log = (...a) => rec.log.push(a)
                console.error = (...a) => {
                    rec.error.push(a)
                    done()
                }
                let o = { ...opt }
                if (opt.funLog === 'rec') {
                    o.funLog = (...a) => {
                        calls.push(a)
                        done()
                    }
                }
                let r = fn(() => {
                    if (thrown && thrown.reject) {
                        return Promise.reject(thrown.reject)
                    }
                    throw thrown
                }, 1, o)
                stop = typeof r === 'function' ? r : null
            })
        }
        finally {
            console.log = raw.log
            console.error = raw.error
            if (stop) {
                stop()
            }
        }
        return { calls, rec }
    }

    let SECRET = 'tok-SECRET-9f3a'

    it(`should print only the fixed label and the safe summary to console.error by default (the thrown text is not printed)`, async function() {
        let { rec } = await runOnce(new Error(`auth ${SECRET}`), {})
        //JSDoc「預設以console.error只輸出固定詞彙之label'[wsemi setTimeoutHp] fun threw'…與安全摘要{ errType, errCode }」
        assert.strict.deepStrictEqual(rec.error[0], ['[wsemi setTimeoutHp] fun threw', { errType: 'Error' }])
        assert.strict.deepStrictEqual(JSON.stringify(rec).includes('SECRET'), false)
        assert.strict.deepStrictEqual(rec.log.length, 0)
    })

    it(`should summarize a rejected non-Error value by its type only`, async function() {
        let { rec } = await runOnce({ reject: SECRET }, {})
        assert.strict.deepStrictEqual(rec.error[0], ['[wsemi setTimeoutHp] fun threw', { errType: 'string' }])
    })

    it(`should hand the record only to opt.funLog as (label, safe, detail) with a masked detail, writing nothing to console`, async function() {
        let { calls, rec } = await runOnce(new Error(`token=${SECRET}`), { funLog: 'rec' })
        //JSDoc「opt.funLog為函數時輸出只交給它，不寫console」; 細節經maskDiagCopy遮罩(憑證樣式token=值)
        assert.strict.deepStrictEqual([calls[0][0], calls[0][1]], ['[wsemi setTimeoutHp] fun threw', { errType: 'Error' }])
        assert.strict.deepStrictEqual(calls[0][2] instanceof Error && calls[0][2].message, 'token=***')
        assert.strict.deepStrictEqual([rec.error.length, rec.log.length], [0, 0])
    })

    it(`should print the masked detail to console.error with opt.logDetail true, and treat non-true logDetail and non-function funLog as not given`, async function() {
        let a = await runOnce(new Error(`token=${SECRET}`), { logDetail: true })
        assert.strict.deepStrictEqual(a.rec.error[0][0], '[wsemi setTimeoutHp] fun threw')
        assert.strict.deepStrictEqual(a.rec.error[0][1] instanceof Error && a.rec.error[0][1].message, 'token=***')
        for (let o of [{ logDetail: 'true' }, { logDetail: 1 }, { funLog: 'x' }]) {
            let b = await runOnce(new Error(`token=${SECRET}`), o)
            assert.strict.deepStrictEqual(b.rec.error[0], ['[wsemi setTimeoutHp] fun threw', { errType: 'Error' }])
        }
    })

})
