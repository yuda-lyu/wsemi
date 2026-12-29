import fifo from './_fifo.mjs'
import isfun from './isfun.mjs'


//本檔為內部使用, 不由index匯出: 讓出執行權至下一個巨任務(macrotask), 不經計時器


//chan, 各呼叫共用之MessageChannel與等候中之函數(首次使用才建立)
let chan = null


//viaChannel, 以MessageChannel於下一個巨任務呼叫f: 每次postMessage恰對應一個巨任務, 依呼叫次序執行; 不能建立者(建構式拋錯)回傳false
function viaChannel(f) {
    try {
        if (chan === null) {
            let c = new globalThis.MessageChannel()
            let fs = fifo()
            c.port1.onmessage = () => {
                let fun = fs.shift()
                if (fs.size() === 0 && isfun(c.port1.unref)) {
                    c.port1.unref() //有unref之環境(同Node之MessagePort): 沒有等候者時不得使行程無法結束
                }
                fun()
            }
            chan = { c, fs }
        }
        if (isfun(chan.c.port1.ref)) {
            chan.c.port1.ref()
        }
        chan.c.port2.postMessage(0)
        chan.fs.push(f) //送出成功才登記(訊息必於其後之巨任務才到), 送出拋錯者不留下多餘之等候者
        return true
    }
    catch (err) {
        return false
    }
}


/**
 * 讓出執行權，於下一個巨任務繼續，內部共用不對外
 *
 * 供「前一作業之Promise後續處理須先於下一作業」者使用：巨任務之前全部微任務(含鏈接多段then、經async函數包裝者)皆已執行完畢。不用setTimeout：Windows之計時器解析度約15毫秒，逐一作業皆等待時大部分時間閒置；瀏覽器之計時器於巢狀呼叫後另有4毫秒下限，背景分頁更受節流
 *
 * 依序採用：setImmediate(Node)、MessageChannel(瀏覽器與其worker)、setTimeout(兩者皆無)；於呼叫當下取用。多次呼叫依呼叫次序各於一個巨任務繼續
 *
 * @returns {Promise} 回傳Promise，於下一個巨任務resolve(無值)，不reject
 */
function yieldTask() {
    return new Promise((resolve) => {
        let f = () => resolve()
        if (isfun(globalThis.setImmediate)) {
            globalThis.setImmediate(f)
            return
        }
        if (isfun(globalThis.MessageChannel) && viaChannel(f)) {
            return
        }
        setTimeout(f, 1)
    })
}


export default yieldTask
