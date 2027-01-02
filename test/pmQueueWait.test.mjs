import assert from 'assert/strict'
import * as K from './tools/pmQueueWaitKit.mjs'


//pmQueue之等候上限(opt.maxWaiting)、等候時限(opt.waitMs)、離開(withSignal)、停止與恢復(stop、open)(R-QUEUE-WAIT-01)
//  情境見tools/pmQueueWaitKit.mjs; 紀錄之寫法: 'start 名 輸入'為開始執行, 'ok 名 結果'、'ng 名 原因'為落定


let M_MAX = `[wsemi pmQueue] invalid opt.maxWaiting: must be a valid integer (use 'count'), using default null (no limit)`
let M_MS = `[wsemi pmQueue] invalid opt.waitMs: must be a valid integer (use 'timer', min 1), using default null (no limit)`


describe(`pmQueue 等候上限、時限、離開與停止(R-QUEUE-WAIT-01)`, function() {

    describe(`opt.maxWaiting`, function() {

        it(`名額已滿且等候者達上限時, 其後送入者立即以busy拒絕而不執行; 0為不等候; 數字字串亦可`, async function() {
            assert.deepEqual(await K.busy(1, 1, ['a', 'b', 'c']), {
                pre: ['ng c busy', 'start a'],
                ms: ['ng c busy', 'start a', 'ok a A', 'start b', 'ok b B'],
            })
            assert.deepEqual((await K.busy(1, 0, ['a', 'b'])).ms, ['ng b busy', 'start a', 'ok a A'])
            assert.deepEqual((await K.busy(1, '2', ['a', 'b', 'c', 'd'])).pre, ['ng d busy', 'start a'])
            assert.deepEqual((await K.busy(2, 1, ['a', 'b', 'c', 'd'])).pre, ['ng d busy', 'start a', 'start b'])
        })

        it(`takeLimit為0(不限)時沒有等候, 不起作用`, async function() {
            assert.deepEqual((await K.busy(0, 0, ['a', 'b', 'c'])).pre, ['start a', 'start b', 'start c'])
        })

        it(`等候者離開或開始後, 其位置可再送入`, async function() {
            assert.deepEqual(await K.busyThenRoom(), ['ng c busy', 'start a', 'ng b aborted', 'ok a A', 'start d', 'ng f busy', 'ok d D', 'start e', 'ok e E'])
        })

    })

    describe(`opt.waitMs`, function() {

        it(`未滿時限者照常執行且開始後不受限; 滿時限者以timeout拒絕, 其後有名額亦不執行`, async function() {
            assert.deepEqual(await K.timeout(100, 99), { pre: ['start a'], ms: ['start a', 'ok a A', 'start b', 'ok b B'] })
            assert.deepEqual(await K.timeout(100, 100), { pre: ['start a', 'ng b timeout'], ms: ['start a', 'ng b timeout', 'ok a A'] })
        })

        it(`各件自其送入起算`, async function() {
            assert.deepEqual(await K.timeoutFromPush(), {
                rs: ['', 'ng b timeout', 'ng b timeout', 'ng b timeout,ng c timeout'],
                ms: ['start a', 'ng b timeout', 'ng c timeout', 'ok a A'],
            })
        })

        it(`計時器晚到時以單調時鐘判定: 恰滿時限者執行, 逾時限者拒絕; 只落定一次; 送入時即有名額者不計時`, async function() {
            assert.deepEqual(await K.late(0), { ms: ['start a', 'ok a A', 'start b'], timers: [1000, 1000], left: 1, after: 1 }) //left、after為仍在等候之c
            assert.deepEqual(await K.late(0.5), { ms: ['start a', 'ok a A', 'ng b timeout', 'ng c timeout'], timers: [1000, 1000], left: 0, after: 0 })
        })

        it(`輪到而尚未開始(讓出執行權中)時逾時: 不執行, 名額由後一件遞補`, async function() {
            assert.deepEqual(await K.leaveReady('timer'), {
                ms: ['start a', 'ok a A', 'ng b timeout', 'start c', 'ok c C'],
                es: ['push 1', 'start 1', 'push 2', 'end 1', 'leave 2 timeout', 'push 3', 'start 3', 'end 3'],
                left: 0,
                listeners: 0,
            })
        })

        it(`計時器於中止、開始、停止後皆已清除, signal上之監聽亦已移除`, async function() {
            assert.deepEqual(await K.cleanTimers(), {
                rs: [0, 3, 2, 1, 0], //送入a; 送入b、c、d; b中止; c開始; 停止
                listeners: [0, 0],
                ms: ['ng b aborted', 'start a', 'ok a A', 'start c', 'ng d stopped', 'ok c C'],
            })
        })

    })

    describe(`withSignal`, function() {

        it(`送出前已中止、等候中中止者以aborted拒絕而不執行, 開始後中止不影響; 輸入照傳; 監聽於開始或離開時移除`, async function() {
            assert.deepEqual(await K.signals(), {
                pre: ['ng a aborted', 'start b 1  x', 'ng c aborted'],
                ms: ['ng a aborted', 'start b 1  x', 'ng c aborted', 'ok b B', 'start d', 'ok d D'],
                listeners: [[0, 1, 1, 1], [0, 0, 1, 1], [0, 0, 0, 1], [0, 0, 0, 0]],
            })
        })

        it(`送入後同一同步區段內中止, 或輪到而尚未開始時中止: 不執行, 名額由後一件遞補`, async function() {
            assert.deepEqual(await K.signalSync(0), ['ng a aborted', 'start b', 'ok b B'])
            assert.deepEqual(await K.signalSync(1), ['ng a aborted', 'start b', 'ok b B'])
            assert.deepEqual(await K.leaveReady('abort'), {
                ms: ['start a', 'ok a A', 'ng b aborted', 'start c', 'ok c C'],
                es: ['push 1', 'start 1', 'push 2', 'end 1', 'leave 2 aborted', 'push 3', 'start 3', 'end 3'],
                left: 0,
                listeners: 0,
            })
        })

        it(`非AbortSignal者(未給、null、AbortController、形狀相似之物件、原始值)視為沒有離開信號`, async function() {
            assert.deepEqual(await K.signalInvalid(), ['1,2', '1,2', '1,2', '1,2', '1,2', '1,2'])
        })

        it(`離開者之任務函數與輸入於落定後即可回收(名額仍被占用); 執行完畢者亦不留於佇列`, async function() {
            //[等候中存活之實例數, 原因, 離開後存活之實例數]: 任務函數與輸入各持有一個實例
            assert.deepEqual(await K.released('abort'), [2, 'aborted', 0])
            assert.deepEqual(await K.released('timer'), [2, 'timeout', 0])
            assert.deepEqual(await K.released('stop'), [2, 'stopped', 0])
            assert.deepEqual(await K.finished(), [0, 'function'])
        })

        it(`等候中離開1500件後, 其餘依送入順序執行且同時執行數不逾上限`, async function() {
            assert.deepEqual(await K.many(1500), { nMax: 2, sorted: true, nRun: 1500, nLeave: 1500 })
        })

    })

    describe(`stop 與 open`, function() {

        it(`尚未開始者(等候中、已取得名額)與其後送入者以stopped拒絕; 執行中者照常完成, 其後stop才結束(各次stop皆結束, 無值)`, async function() {
            assert.deepEqual(await K.stops(), {
                pre: ['start a', 'ng c stopped', 'ng b stopped', 'ng d stopped', 'ng e stopped'],
                ms: ['ok a A', 's1 end undefined', 's2 end undefined'],
            })
        })

        it(`沒有執行中者時不經巨任務即結束, 可重複呼叫`, async function() {
            assert.deepEqual(await K.stopIdle(), ['s1 end undefined', 's2 end undefined'])
        })

        it(`open後恢復受理; 前一次stop只等其當下執行中者, 不等恢復後送入者; 可再停止、再恢復`, async function() {
            assert.deepEqual(await K.stopOpen(), {
                pre: ['start a', 'start b', 'ok a A', 's1 end undefined'],
                ms: ['ng c stopped', 'ok b B', 's2 end undefined', 'start d', 'ok d D'],
            })
        })

        it(`執行中者失敗亦視為結束, 全部結束才結束`, async function() {
            assert.deepEqual(await K.stopFailed('b', 'a'), {
                pre: ['start a', 'start b', 'ng b E1'],
                ms: ['ng a cancelled', 's end undefined'],
            })
            assert.deepEqual(await K.stopFailed('a', 'b'), {
                pre: ['start a', 'start b', 'ng a E1'],
                ms: ['ng b cancelled', 's end undefined'],
            })
        })

    })

    describe(`並用`, function() {

        it(`takeLast: 送出當下即被拒絕者不計為最後一件; 受理後離開者仍計, 其前執行者照樣被取消`, async function() {
            assert.deepEqual(await K.takeLasts('none'), ['start a', 'ng a cancelled', 'start b', 'ok b B'])
            assert.deepEqual(await K.takeLasts('busy'), ['start a', 'ng c busy', 'ng a cancelled', 'start b', 'ok b B'])
            assert.deepEqual(await K.takeLasts('aborted'), ['start a', 'ng c aborted', 'ng a cancelled', 'start b', 'ok b B'])
            assert.deepEqual(await K.takeLasts('leave'), ['start a', 'ng b aborted', 'ng a cancelled'])
        })

        it(`同時符合多項時, 原因依aborted、stopped、busy之順序`, async function() {
            assert.deepEqual(await K.order(), ['start a', 'ng b busy', 'ng c stopped', 'ng d aborted', 'ok a A', 'stop end undefined'])
        })

        it(`opt.onTrace: 不受理者為refuse(無序號), 受理後離開者為leave; 凍結且欄位固定`, async function() {
            assert.deepEqual((await K.traces()).map((s) => JSON.parse(s)), [
                { type: 'push', n: 1 },
                { type: 'push', n: 2 },
                { type: 'push', n: 3 },
                { type: 'refuse', reason: 'busy' },
                { type: 'refuse', reason: 'aborted' },
                { type: 'start', n: 1, running: 1 },
                { type: 'leave', n: 2, reason: 'aborted' },
                { type: 'leave', n: 3, reason: 'timeout' },
                { type: 'push', n: 4 },
                { type: 'leave', n: 4, reason: 'stopped' },
                { type: 'refuse', reason: 'stopped' },
                { type: 'end', n: 1, running: 0, ok: true },
            ])
        })

        it(`於push事件之回調內停止或中止者, 該件不執行`, async function() {
            assert.deepEqual(await K.inPush('stop'), ['ng a stopped', 0])
            assert.deepEqual(await K.inPush('abort'), ['ng a aborted', 0])
        })

        it(`push事件之回調內所見為已登記之狀態: 停止後恢復者該件仍離開; 再送入者排在其後並同受等候件數上限; 回調占用之時間計入等候`, async function() {
            assert.deepEqual(await K.inPushOpen(), {
                ms: ['ng a stopped', 'stop end undefined', 'start b', 'ok b B'],
                es: ['push 1', 'leave 1', 'push 2', 'start 2', 'end 2'],
            })
            assert.deepEqual(await K.inPushSend(2), {
                ms: ['start a', 'ok a A', 'start b', 'ok b B', 'start c', 'ok c C'],
                es: ['push 1', 'start 1', 'push 2', 'push 3', 'end 1', 'start 2', 'end 2', 'start 3', 'end 3'],
            })
            assert.deepEqual(await K.inPushSend(1), {
                ms: ['start a', 'ng c busy', 'ok a A', 'start b', 'ok b B'],
                es: ['push 1', 'start 1', 'push 2', 'refuse busy', 'end 1', 'start 2', 'end 2'],
            })
            assert.deepEqual(await K.inPushLate(0), ['start a', 'ok a A', 'start b', 1, 0]) //恰滿時限者執行
            assert.deepEqual(await K.inPushLate(1), ['start a', 'ok a A', 'ng b timeout', 1, 0])
        })

        it(`signal之abort事件被他人之監聽函數攔下者, 輪到時仍以aborted離開而不執行(先於timeout), 名額由後一件遞補`, async function() {
            assert.deepEqual(await K.silentAbort(), {
                ms: ['start a', 'ok a A', 'ng b aborted', 'start c', 'ok c C'],
                es: ['push 1', 'start 1', 'push 2', 'push 3', 'end 1', 'leave 2 aborted', 'start 3', 'end 3'],
                listeners: 1, //只剩他人所掛者
            })
            assert.deepEqual((await K.silentAbort(true)).ms, ['start a', 'ok a A', 'ng b aborted', 'ng c timeout'])
            assert.deepEqual(await K.silentAbortFree(), ['ng a aborted'])
        })

    })

    describe(`任務回傳只有then之物件(R-QUEUE-WAIT-01規則12)`, function() {

        it(`等其落定後才發end、才讓出名額、才結束stop; then只呼叫一次, 呼叫端得其值或其拒絕之原值`, async function() {
            let es = (ok) => ['push 1', 'push 2', 'start 1', 'leave 2', 'push 3', `end 1 ${ok}`, 'start 3']
            for (let how of ['ok', 'fun']) {
                assert.deepEqual([how, await K.thenables(how)], [how, {
                    ms: ['start t', 'wait', 'ng b stopped', 'called 1', 'ok t', 'stop end undefined', 'start c'],
                    es: es(true),
                    n: 1,
                    got: ['v'],
                }])
            }
            assert.deepEqual(await K.thenables('ng'), {
                ms: ['start t', 'wait', 'ng b stopped', 'called 1', 'ng t', 'stop end undefined', 'start c'],
                es: es(false),
                n: 1,
                got: [true],
            })
            assert.deepEqual(await K.thenables('throw'), {
                ms: ['start t', 'ng t', 'start b'],
                es: ['push 1', 'push 2', 'start 1', 'end 1 false', 'start 2'],
                n: 1,
                got: [true],
            })
        })

        it(`takeLast: 回傳時已有後一件者不啟動該物件; 等其落定期間才有後一件者亦取消`, async function() {
            assert.deepEqual(await K.thenableLast('none'), ['ok t v', 1])
            assert.deepEqual(await K.thenableLast('before'), ['ng t cancelled', 'start b', 'ok b B', 0])
            assert.deepEqual(await K.thenableLast('during'), ['start b', 'ng t cancelled', 'ok b B', 1])
        })

    })

    describe(`選項之讀取`, function() {

        //名額1送入6件: nBusy為立即被拒絕者, timers為等候者所建計時器之毫秒

        it(`有效者取轉換值; undefined、null為未給而不警告`, async function() {
            assert.deepEqual(await K.opts({ maxWaiting: 2, waitMs: 30, debug: true }), { nBusy: 3, timers: [30], msgs: [] })
            assert.deepEqual(await K.opts({ maxWaiting: '2', waitMs: '30', debug: true }), { nBusy: 3, timers: [30], msgs: [] })
            assert.deepEqual(await K.opts({ maxWaiting: null, waitMs: undefined, debug: true }), { nBusy: 0, timers: [], msgs: [] })
        })

        it(`無效者(負數、0毫秒、小數、超過計時器上限、讀取拋錯、opt非一般物件)視為未給, opt.debug為true時各警告一次`, async function() {
            class Opt {
                constructor() {
                    this.maxWaiting = 1
                    this.waitMs = 10
                    this.debug = true
                }
            }
            let bad = {
                get maxWaiting() {
                    throw new Error('x')
                },
                get waitMs() {
                    throw new Error('x')
                },
                debug: true,
            }
            for (let opt of [{ maxWaiting: -1, waitMs: 0, debug: true }, { maxWaiting: 1.5, waitMs: 2147483648, debug: true }, bad, new Opt()]) {
                assert.deepEqual(await K.opts(opt), { nBusy: 0, timers: [], msgs: [[M_MAX, 'opt.maxWaiting'], [M_MS, 'opt.waitMs']] })
            }
            assert.deepEqual(await K.opts({ maxWaiting: Infinity, waitMs: 'x' }), { nBusy: 0, timers: [], msgs: [] })
        })

        it(`只於給了時才讀; 未給者讀取之鍵與次數不變`, function() {
            assert.deepEqual(K.reads({}), ['onTrace'])
            assert.deepEqual(K.reads({ debug: true }), ['onTrace'])
            assert.deepEqual(K.reads({ maxWaiting: 1, waitMs: 1 }), ['onTrace', 'maxWaiting', 'waitMs'])
            assert.deepEqual(K.reads({ maxWaiting: -1, debug: true }), ['onTrace', 'maxWaiting', 'debug', 'funLog'])
        })

        it(`兩選項皆未給者不建立計時器, 不限等候件數`, async function() {
            assert.deepEqual(await K.unaffected(), [0, true, 0, 1, 'run'])
        })

    })

})
