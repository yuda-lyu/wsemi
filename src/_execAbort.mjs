import execProcessKillPid from './execProcessKillPid.mjs'


//execProcess與execCli之opt.signal(AbortSignal)之共用核心, 內部使用不由index匯出(R-EXEC-ABORT-01)
//  中止之處置同逾時: 以execProcessKillPid終止整棵程序樹; 與逾時不同處為落定時機: 終止程序已回報且子程序已close才定案, 使呼叫端收到拒絕時子程序與其子孫皆已結束
//  誰先發生由呼叫端以off()表示: 逾時已觸發、子程序已close、無法啟動者先呼叫off(), 其後之中止不生作用


//KILL_MS, 終止程序樹之時限毫秒(Windows之taskkill預設無時限, 不給則其卡住時永不落定)
let KILL_MS = 15000


//CLOSE_MS, 終止程序回報後等待子程序close之上限毫秒(同逾時之強制定案): 子程序已先結束而其衍生之行程仍握著管線(此時由pid已找不到其子孫), 或終止失敗時, close不會來
let CLOSE_MS = 3000


//execAbort, 監聽signal之中止, 回傳{ aborted, closed, off }
//  signal: 已檢測之AbortSignal, null代表未給(回傳之各函數皆無作用)
//  pid: 子程序pid, 非數字(未能啟動)者中止時無程序可終止而直接定案
//  onStart: 中止當下同步呼叫(清計時器、通知事件)
//  onEnd: 定案時呼叫一次, 傳入stuck布林值(true代表逾CLOSE_MS仍未close, 呼叫端須銷毀管線)
//  回傳之aborted()為是否已因中止而進入終止流程, closed()由呼叫端於子程序close時呼叫, off()移除監聽
//  註冊前已中止者(如呼叫端於事件回調內中止)於註冊時即處理, 故須於呼叫端之監聽與計時器皆設定完成後才呼叫本函數
function execAbort(signal, { pid, onStart, onEnd }) {
    let bAborted = false
    let bKilled = false
    let bClosed = false
    let bEnd = false
    let timer = null

    let end = (stuck) => {
        if (bEnd) {
            return
        }
        bEnd = true
        clearTimeout(timer)
        onEnd(stuck)
    }

    let onAbort = () => {
        bAborted = true
        onStart()
        if (typeof pid !== 'number') {
            end(false)
            return
        }
        execProcessKillPid(pid, { timeout: KILL_MS })
            .catch(() => {}) //pid可能已結束, 忽略error
            .then(() => {
                bKilled = true
                if (bClosed) {
                    end(false)
                    return
                }
                timer = setTimeout(() => {
                    end(true)
                }, CLOSE_MS)
            })
    }

    if (signal !== null) {
        signal.addEventListener('abort', onAbort, { once: true })
        if (signal.aborted) {
            signal.removeEventListener('abort', onAbort)
            onAbort()
        }
    }

    return {
        aborted: () => bAborted,
        closed: () => {
            bClosed = true
            if (bKilled) {
                end(false)
            }
        },
        off: () => {
            if (signal !== null) {
                signal.removeEventListener('abort', onAbort)
            }
        },
    }
}


//untilAbort, 等待pm, signal先中止者立即以{ aborted: true }結束, 否則為{ aborted: false, v }, pm之reject原樣傳出; 落定後移除監聽
//  signal為null者亦可, 等同等待pm
function untilAbort(signal, pm) {
    return new Promise((resolve, reject) => {
        let onAbort = () => {
            resolve({ aborted: true, v: undefined })
        }
        let off = () => {
            if (signal !== null) {
                signal.removeEventListener('abort', onAbort)
            }
        }
        if (signal !== null) {
            if (signal.aborted) {
                onAbort()
                return
            }
            signal.addEventListener('abort', onAbort, { once: true })
        }
        pm.then((v) => {
            off()
            resolve({ aborted: false, v })
        }, (err) => {
            off()
            reject(err)
        })
    })
}


//delayAbort, 等待ms毫秒, signal先中止者清除計時器並立即結束; 回傳Promise, resolve是否因中止而結束之布林值
async function delayAbort(signal, ms) {
    let timer = null
    let r = await untilAbort(signal, new Promise((resolve) => {
        timer = setTimeout(resolve, ms)
    }))
    clearTimeout(timer)
    return r.aborted
}


export { execAbort, untilAbort, delayAbort }
