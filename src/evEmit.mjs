import evEmitCore from './_evEmitCore.mjs'
import { getDiagEmit } from './_getDiagEmit.mjs'


/**
 * 於呼叫端安全派發事件：逐一呼叫監聽器，攔截其同步拋錯與回傳之原生Promise之拒絕
 *
 * 【為何在呼叫端派發，而非包裝監聽器】
 *
 * EventEmitter之規範語意為「監聽器同步拋錯時由emit外拋至emit之呼叫端」，該行為本身沒有問題。
 * 會出事的是派發位置：於timer或I/O回呼內派發時，那個外拋即成uncaughtException而殺整個行程。
 * 所以要處理的是派發位置，不是emitter之契約 —— 若改為包裝監聽器，就必須維護「包裝函數↔原函數」
 * 之對應表，而該對應表會使on、off、once、listeners之行為偏離規範（事件名型別別名、以異物移除、
 * once自動移除等），封裝層自身反而成為「調用方拿到非預期」之來源。
 *
 * 【為何不以setTimeout脫勾來迴避】
 *
 * setTimeout會開一個「沒有呼叫者」的堆疊，監聽器之同步拋錯於該處即為uncaughtException，
 * 且呼叫端無論如何try都攔不到（此與監聽器是否為async無關，純同步監聽器亦然）。
 * 於呼叫端之堆疊上派發，一個普通的try即可攔下。確實需要脫勾者請改用evEmitDelay，
 * 其內部即以本函數派發，故仍有攔截。
 *
 * 【派發方式】
 *
 * ev為emit未被覆寫之eventemitter3實例者(evem所建立者即是)，由本函數逐一呼叫監聽器，語意同原生emit：以呼叫當下之監聽清單為準(派發中on、off不影響本次)、
 * once者呼叫前移除、context沿用註冊者；全部監聽器正常時，呼叫順序、次數、context、once移除時點與回傳值皆與ev.emit相同，差別只在監聽器出錯時。
 * 判定以形狀為準(不限本套件所載入之那一份eventemitter3)：實例自身無emit且ev.emit即其原型者；沿原型鏈第一個自身有emit之原型直接繼承Object.prototype，
 * 有removeListener、listenerCount而無rawListeners；ev有_events物件且該事件名之監聽記錄為eventemitter3之結構。
 * 其餘(覆寫emit之實例或子類別、Node之EventEmitter與瀏覽器之events polyfill、只有emit之物件、他realm之eventemitter3)與給了opt.funEmit者，
 * 整次以一個try呼叫emit(首個監聽器同步拋錯即中止其後者；回傳之Promise只在opt.funEmit之回傳值時觀察)。
 * 逐一呼叫以Reflect.apply直接呼叫監聽函數(原生emit經其call、apply屬性，自設該二屬性之函數兩者行為不同)；改寫eventemitter3原型本身之emit不在判定範圍，仍逐一呼叫。
 *
 * 【通知型與回覆型】
 *
 * 通知型(未給opt.funSettle)：某監聽器同步拋錯，其餘照呼叫，每個拋出值於拋出當下通報一次。
 * 回覆型(給opt.funSettle)：某監聽器同步拋錯即中止其餘(避免其後之監聽器對同一回覆通道再回覆)，並呼叫funSettle後通報。
 * 兩型之監聽器回傳原生Promise且被reject者(如async監聽器)：不影響其他監聽器，每個拒絕各通報一次(回覆型另呼叫funSettle，整次派發至多一次)，不成unhandledRejection；
 * 非同步之拒絕發生時其後之監聽器早已呼叫完，故不中止；一般thenable(非原生Promise)不呼叫其then。
 *
 * 【回傳值】
 *
 * 有監聽器且同步階段全部未拋錯回傳true；無監聽器、任一監聽器同步拋錯或派發本身拋錯(如args不可迭代，此時不呼叫任何監聽器)回傳false；
 * 非同步之拒絕不改變已回傳之值。非逐一派發者回傳其emit之回傳值，給opt.funEmit者原樣回傳funEmit之回傳值；兩者於同步拋錯時回傳false。監聽器、各回呼與派發本身之錯誤皆不外拋(opt本身無法讀取者除外，如opt為null或其鍵之存取器拋錯)。
 *
 * 【通報】
 *
 * 給opt.funError者只呼叫funError(err)(含事件名為'error'者與無error監聽者)，本函數不再發error事件、不經診斷出口；funError自身拋錯或回傳被reject時改走下述之診斷出口。
 * 未給者：事件名非'error'且有error監聽者時以emit('error', { fun: 'listener', name, msg, args })交給監聽者(逐一派發者之error監聽器亦逐一呼叫)，該事件為程式化通道；
 * 否則(無error監聽者，或拋錯者即為error監聽器本身)由本函數輸出。監聽器拋出之值常含權杖、使用者識別或資料值，不得原樣寫入stderr，故輸出一律經getDiag之出口(診斷輸出與遮罩之單一實作，規則R-DIAG-01)：
 * 預設以console.error只輸出固定詞彙之label(如'[wsemi evem] listener threw')與安全摘要{ errType, errCode }；
 * opt.logDetail為true時改輸出遮罩後之細節{ event, err }(拋出值內之憑證鍵名與'token=值'等憑證樣式經遮罩，其餘內容原樣，故仍不宜長期開啟)；opt.funLog為函數時輸出只交給它，不寫console。
 * 事件名稱不入label(通用函數之事件名可能帶識別，如依使用者分流之事件名)，只入細節；tag為呼叫端程式設定之固定詞彙，留於label(只收非空字串，至多取前64字元且不切開代理對，其餘視為'evem'；label之控制字元換成?)。
 * 通報本身亦拋錯時(如error監聽器自身拋錯，或ev已損壞)，label為'[wsemi <tag>] listener threw, and reporting it also threw'，安全摘要為此拋錯之{ errType, errCode }加原拋出值之{ origErrType, origErrCode }，細節為{ event, err2, err }。
 *
 * 【settle為何排在通報之前】
 *
 * settle該次派發所帶之pm為唯一「非做不可」者，通報排其後，如此縱使通報那幾行拋錯，
 * funSettle亦已先被呼叫，通報本身不會使流程懸置。此順序為明文要求，不得對調。
 * funSettle只保證「被呼叫」，回覆通道能否因而落定另有邊界(呼叫端須知6、7)。
 *
 * 【呼叫端須知】
 *
 * 1. funSettle可能於回覆通道已落定後才被呼叫(監聽器先回覆再拋錯，或其回傳之Promise其後被reject)，須冪等。
 * 2. 回覆型只在同步拋錯時中止其餘；充當把關(須先於其他監聽器拒絕)之監聽器須為同步。
 * 3. 回覆型無監聽器時回傳false且不呼叫funSettle，須回覆之站點要自行查listenerCount。
 * 4. 事件帶pm或回呼者須給funSettle，其餘不給。例外：「全部監聽器皆須呼叫、全部失敗才回錯」之站點不給funSettle，以funError自行計數(先查listenerCount)。
 * 5. 給funError後本函數不自行發任何事件；於funError內自行以本函數發error事件時勿再帶同一funError(否則error監聽器拋錯會再次呼叫它而遞迴)。
 * 6. 監聽器已以未落定之Promise回覆(如pm.resolve(p)而p尚未落定)後，他者同步拋錯(或其回傳之Promise被reject)者，funSettle雖被呼叫但其內之pm.reject無效：pm已採納p之狀態，依p落定(p永不落定則pm懸置)。須能中止該回覆之站點，另以自有旗標或逾時處理。
 * 7. 監聽器回傳回覆用之pm本身(如(q) => q)而pm因他者拋錯經funSettle被reject時，同一拋出值通報兩次：他者拋出當下一次，回傳之pm被拒絕一次。以通報次數計數之站點(funError)須自行去重，或監聽器不回傳pm。
 *
 * 【與前版之行為差異】
 *
 * 逐一派發者：通知型之監聽器同步拋錯不再中止其後之監聽器；監聽器回傳之原生Promise被reject改由本函數通報(原不觀察而成unhandledRejection)——
 * 預設通報只出安全摘要、不含堆疊，只靠全域unhandledRejection監控者收不到(需細節用opt.logDetail或opt.funLog，需自訂處置用opt.funError)，回覆型並呼叫funSettle；
 * 通報由「每次派發至多一次」改為「每次同步拋出與每個被reject之回傳Promise各一次」(同一值兼有兩者即通報兩次，呼叫端須知7)；監聽器回傳回覆用之Promise本身(或其他共用之Promise)者，其業務上之拒絕視同監聽器失敗而通報(監聽器改為不回傳它)。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/evEmit.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} ev 輸入事件物件，為evem所建立之eventemitter3實例
 * @param {String} name 輸入事件名稱字串
 * @param {Array} [args=[]] 輸入事件參數陣列，預設[]；逐一派發者於派發前複製一次，監聽器改動原陣列不影響其後之監聽器
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.funSettle=null] 輸入回覆型事件之收尾函數，傳入(err)，監聽器出錯時呼叫，用於settle該次派發所帶之pm使流程不因監聽器出錯而懸置(回覆通道已被監聽器以未落定之Promise回覆者settle無效，呼叫端須知6)，整次派發至多呼叫一次。不指定即代表本事件無回覆通道(通知型)，不得由本函數猜測pm之位置；其拋錯與回傳之Promise被reject皆忽略
 * @param {Function} [opt.funError=null] 輸入通報函數，傳入(err)，給予時取代預設通報(error事件與診斷出口)，每次同步拋出與每個被reject之回傳Promise各呼叫一次；非函數視為未給，預設null
 * @param {Function} [opt.funEmit=null] 輸入實際派發函數，傳入(name, ...args)，給予時不逐一呼叫監聽器而整次交給它。供已覆寫ev.emit之模組指定以原生emit於本程序派發，否則通報之error亦會走覆寫後之路徑；拋錯與回傳之原生Promise被reject皆視為派發失敗(收尾與通報)，回傳值原樣交回呼叫端
 * @param {String} [opt.tag='evem'] 輸入模組名稱字串，用於通報label之前綴'[wsemi tag]'，非字串者視為'evem'，預設'evem'
 * @param {Boolean} [opt.logDetail=false] 輸入是否於console輸出遮罩後之細節(事件名與拋出值)，須為true才生效，同getDiag，預設false(只輸出安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數，格式為(label, safe, detail)=>{}，給予時通報只交給它而不寫console，同getDiag，預設null
 * @returns {Boolean} 回傳有監聽器且同步階段全部未拋錯為true，其餘為false(非逐一派發者回傳emit之回傳值；給opt.funEmit者原樣回傳其回傳值)
 * @example
 *
 * let ev = evem()
 *
 * ev.on('error', (msg) => {
 *     console.log(msg.fun, msg.name, msg.msg.message)
 *     // => listener ev boom
 * })
 * ev.on('ev', () => {
 *     throw new Error('boom')
 * })
 * ev.on('ev', () => {
 *     console.log('second listener')
 *     // => second listener
 * })
 *
 * let r = evEmit(ev, 'ev', [{ a: 1 }], { tag: 'demo' })
 * console.log(r)
 * // => false
 *
 * //回覆型: 首個監聽器同步拋錯即中止其餘, funSettle收尾
 * let evq = evem()
 * evq.on('error', () => {})
 * evq.on('ask', () => {
 *     throw new Error('no')
 * })
 * evq.on('ask', (reply) => reply('late'))
 * evEmit(evq, 'ask', [(v) => console.log(v)], { funSettle: (err) => console.log('settle', err.message) })
 * // => settle no
 *
 * //funError取代預設通報
 * let ev3 = evem()
 * ev3.on('ev', async() => {
 *     throw new Error('later')
 * })
 * console.log(evEmit(ev3, 'ev', [], { funError: (err) => console.log('funError', err.message) }))
 * // => true
 * // => funError later
 *
 * //無error監聽者時之通報(預設只輸出安全摘要, 不輸出拋出值)
 * let ev2 = evem()
 * ev2.on('ev', () => {
 *     throw new Error('token=abc123')
 * })
 * evEmit(ev2, 'ev', [], { tag: 'demo' })
 * // console.error('[wsemi demo] listener threw', { errType: 'Error' })
 *
 * evEmit(ev2, 'ev', [], { tag: 'demo', funLog: (label, safe, detail) => console.log(label, safe, detail) })
 * // console.log('[wsemi demo] listener threw', { errType: 'Error' }, { event: 'ev', err: Error: token=*** ... })  //細節內之憑證樣式經遮罩
 *
 */
function evEmit(ev, name, args = [], opt = {}) {
    return evEmitCore(ev, name, args, opt, false, getDiagEmit)
}


export default evEmit
