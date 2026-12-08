import { pmOnRejected } from './_pmMarkHandled.mjs'


//eventemitter3形狀之事件物件之逐一派發, 內部共用不對外(evEmit使用)
//  語意同原生emit: 以呼叫當下之監聽記錄為準(派發中on、off不影響本次); once者呼叫前以ev.removeListener移除; context沿用註冊者
//  與原生emit之差: 各監聽器分別以try呼叫, 一個監聽器拋錯不使其後者不被呼叫; 監聽器回傳之原生Promise掛上拒絕處理


//hasOwn
let hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)


//isRecord, eventemitter3之監聽記錄{ fn, context, once }
let isRecord = (e) => e !== null && typeof e === 'object' && typeof e.fn === 'function'


//findEmitProto, 沿原型鏈找第一個自身有emit之原型(不看實例自身), 找不到為null; 可能因Proxy之陷阱拋錯, 由呼叫端攔截
//  至多走100層: 一般物件之原型鏈不成環, 惟Proxy之getPrototypeOf可回傳自身而使走訪不止
function findEmitProto(ev) {
    let p = Object.getPrototypeOf(ev)
    for (let i = 0; i < 100 && p !== null && p !== Object.prototype; i++) {
        if (hasOwn(p, 'emit')) {
            return p
        }
        p = Object.getPrototypeOf(p)
    }
    return null
}


//plainEeProto, ev為emit未被覆寫之eventemitter3實例時回傳定義emit之原型, 否則null; 可能因getter或Proxy之陷阱拋錯, 由呼叫端攔截
//  以形狀判定而不比對本套件所載入之那一份eventemitter3(使用端可能有多份)
//  實例自身無emit且ev.emit即該原型之emit(Proxy之get改寫者排除); 該原型直接繼承Object.prototype(子類別覆寫emit、他realm者排除),
//  有removeListener、listenerCount而無rawListeners(Node之EventEmitter與瀏覽器events polyfill有之); ev有_events物件
function plainEeProto(ev) {
    if (ev === null || typeof ev !== 'object' || hasOwn(ev, 'emit')) {
        return null
    }
    let p = findEmitProto(ev)
    if (p === null || Object.getPrototypeOf(p) !== Object.prototype) {
        return null
    }
    if (typeof p.removeListener !== 'function' || typeof p.listenerCount !== 'function' || typeof p.rawListeners === 'function') {
        return null
    }
    if (ev.emit !== p.emit || ev._events === null || typeof ev._events !== 'object') {
        return null
    }
    return p
}


//evEntries, 取name之監聽記錄快照; 無監聽記錄, 或內容非eventemitter3之結構(以_events直接存放函數之其他事件庫)者回傳null; 永不拋錯
//  鍵之前綴取自該實例之emit所在原型之建構子(多份eventemitter3並存時以該份為準)
function evEntries(ev, name, p) {
    try {
        let c = p.constructor
        let pre = c ? c.prefixed : false
        let cur = ev._events[pre ? pre + name : name]
        if (!cur) {
            return null
        }
        let es = null
        if (typeof cur.fn === 'function') {
            es = [cur]
        }
        else if (Array.isArray(cur)) {
            es = cur.slice()
        }
        if (es === null || es.length === 0 || !es.every(isRecord)) {
            return null
        }
        return es
    }
    catch (err) {
        return null
    }
}


//evDispatch, 依序呼叫entries(evEntries之結果); 同步拋錯與回傳之原生Promise被reject皆交onErr(onErr須自行不拋錯)
//  bAbort為true時同步拋錯即中止其餘(尚未呼叫之once監聽器因此不被移除, 同原生emit中止時)
function evDispatch(ev, name, entries, args, onErr, bAbort) {
    for (let e of entries) {
        try {
            if (e.once) {
                ev.removeListener(name, e.fn, undefined, true)
            }
            pmOnRejected(Reflect.apply(e.fn, e.context, args), onErr)
        }
        catch (err) {
            onErr(err)
            if (bAbort) {
                break
            }
        }
    }
}


export { findEmitProto, plainEeProto, evEntries }
export default evDispatch
