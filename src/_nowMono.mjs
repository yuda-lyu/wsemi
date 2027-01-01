//本檔為內部使用, 不由index匯出: 單調時鐘毫秒(waitFun之opt.timeoutMs與pmKeyMutex之opt.waitMs共用; 排程第895項外審)
//時限以計時器觸發, 事件迴圈被同步佔住時計時器晚於微任務執行, 接受結果或開始工作之前另以此比對期限


//nowMono, 有performance.now者用之(不受系統校時影響), 否則Date.now
let nowMono = () => (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now()


//nowMonoMs, 單調時鐘之整數毫秒(捨去小數, 粒度同Date.now): 供經過時間原以Date.now相減且以整數毫秒判定或通知者; 只可相減, 不是時刻
let nowMonoMs = () => Math.floor(nowMono())


export { nowMonoMs }
export default nowMono
