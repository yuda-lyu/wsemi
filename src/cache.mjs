import loGet from 'lodash-es/get.js'
import evem from './evem.mjs'
import evEmitDelay from './evEmitDelay.mjs'
import isfun from './isfun.mjs'
import isbol from './isbol.mjs'
import haskey from './haskey.mjs'
import isarr from './isarr.mjs'
import getTrace from './getTrace.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import optVal from './_optVal.mjs'
import cloneData from './cloneData.mjs'
import { nowMonoMs } from './_nowMono.mjs'


//timeExpired: set(與getProxy)逐key選項, opt類參數, 有效整數且為正數(iseint, min: 1), 非預期(含Infinity)改用預設5000; timeExpired只與時間差比較(不交給計時器), 故不設計時器上限(use: 'timer')
let RULE_TIME_EXPIRED = { fn: 'cache', name: 'opt.timeExpired', kind: 'eint', chk: { min: 1 } }

//timeSweep: cache()之實例選項, opt類參數, 有效整數且為正數(iseint, min: 1), 非預期(含Infinity)改用預設1000; 只與時間差比較(於set、get、getProxy被呼叫時判斷是否該掃描, 不交給計時器), 故不設計時器上限(use: 'timer')
let RULE_TIME_SWEEP = { fn: 'cache', name: 'opt.timeSweep', kind: 'eint', chk: { min: 1 } }


/**
 * 非同步函數快取，通過指定key代表函數與其輸入、代為執行與快取。快取可設定失效時間，超過失效時間則重新執行與再更新快取
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/cache.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部邏輯事件發生當下同步呼叫(非計時器週期)，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷，事件欄位只含呼叫端傳入之key(通常為字串)、字串、布林與數字，不含fun之輸入與回傳值；type為'set'時為set呼叫(含key、added為是否新增，key已存在而被忽略時為false)，'get'時為get呼叫之判定(含key、n為本實例第幾次get呼叫、mode為'invalid'無效key，'wait'共用執行中之promise，'first'首次或clear後執行，'expired'因超過timeExpired而重新執行，'cache'使用快取，timeDiff為mode是'expired'或'cache'時距快取時間之毫秒數，其餘mode為null)，'start'時為即將呼叫fun(含key、run為本實例第幾次執行)，'end'時為該次fun執行結束(含key、run、ok為fun是否未失敗、stored為本次結果是否寫入快取，失敗而不寫入快取或執行中被update而不覆寫時為false)且早於該次執行之get settle，'update'、'clear'時為對應呼叫(含key、running為該key是否執行中)，'remove'時為對應呼叫(含key)，'expire'時為removeWhenExpired為true之key因過期而自動移除(含key、age為移除當下距快取時間之毫秒數，未曾寫入快取者為距set時之毫秒數；自動移除不發'remove')；key無效時update、clear、remove不通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響快取，預設null
 * @param {Integer} [opt.timeSweep=1000] 輸入掃描並移除過期key之間隔正整數(1至9007199254740991，數字字串亦可)，單位為毫秒ms，預設1000，非預期(0、負數、小數、Infinity、超過安全整數、'0x10'、包裝物件等)視為未給而改用預設1000，不報錯，opt.debug為true時另以固定詞彙警告(不含輸入值，同一行程只警告一次，出口為opt.funLog或console.warn)；只作用於set時removeWhenExpired為true之key，不使用計時器，見@returns
 * @param {Boolean} [opt.logDetail=false] 輸入監聽器拋錯之通報(無error監聽者時)輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，建立時取快照，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，格式為(label, safe, detail)=>{}：監聽器拋錯之通報(無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)而不寫console，未給則用console.error，預設null
 * @returns {Object} 回傳事件物件，可呼叫函數on、set、get、getProxy、clear、remove。on為監聽事件，需自行監聽message與error事件。set為加入待執行函數，函數結束回傳欲快取的值，set傳入參數依序為key與快取物件，key為唯一識別字串，可使用函數加上輸入參數作為key，因考慮輸入參數可能為大量數據會有效能問題，由開發者自行決定key，而快取物件需設定欄位fun為待執行的非同步函數(fun非函數時視為回傳undefined之空函數)、inputs為待執行函數fun的傳入參數組、timeExpired為過期時間正整數(1至9007199254740991，數字字串亦可)，單位為毫秒ms，預設5000，非預期(0、負數、小數、Infinity、超過安全整數、'0x10'、包裝物件等)視為未給而改用預設5000，不報錯(Infinity不代表永不過期)，opt.debug為true時另以固定詞彙警告(不含輸入值，同一行程只警告一次，出口為opt.funLog或console.warn)、timeFrom為快取時間之起算點，可選'start'或'end'，'start'為自函數開始執行時起算(呼叫fun之前一刻，不含掃描與onTrace之耗時)，'end'為自函數執行完畢時起算，預設'start'、useCacheWhenError為函數執行失敗時是否仍寫入快取，預設false，失敗不寫入快取，錯誤會拋給呼叫端(含等待中之併發呼叫)且下次get會重新執行(fun同步拋錯與其Promise被reject皆同)，故呼叫端需自行catch，若設定true則失敗仍寫入快取，此時快取值為undefined並保留整個timeExpired，呼叫端不會收到錯誤而是取得undefined、useCloneDeep為取值時是否複製快取值後才回傳，預設true，因快取值若為物件則可能受外部調用而被修改到快取區的記憶體，若快取值為大量數據可設定false以節省複製開銷，但呼叫端須自行確保不修改所取得之值；複製時位元組值(Buffer、型別陣列、DataView、ArrayBuffer、SharedArrayBuffer)不與快取共用記憶體(另掛於其上之自訂屬性不複製；Map之鍵一律不複製，為快取內之原物件)，無法複製者(函數、Error、URL、Blob等)不論為快取值本身或其內層皆交回原物件；唯快取值本身為Promise者(以update寫入)，因get為非同步函數，會等其完成而取得其結果，其失敗者get亦失敗、removeWhenExpired為是否於過期後自動移除該key，預設false，非布林值視為false，適用於key之值域無上限且過期後不再被取用者(如每次登入皆不同之令牌)，免得key只增不減；設true者，不在執行中且已過期(判定同get：距快取時間大於timeExpired；未曾寫入快取者自set時起算)即視為不存在——get回傳null(同無效key)、getProxy與set重新設定、update、clear、remove亦視為不存在，移除時message事件派發{ fun: 'remove', key, msg: 'expired' }且opt.onTrace發'expire'，此類set之message事件另帶removeWhenExpired: true。移除不用計時器：set、get、getProxy、update、clear、remove皆先判定本次之key，set、get、getProxy另於距上次掃描達cache(opt)之opt.timeSweep毫秒時走訪全部key移除過期者(自首個此類key設定時起算)，故無呼叫時不移除，亦不使行程無法結束。get為依照key取得目前快取值(fun執行完成而未失敗者，其回傳值一律寫入快取，含null與undefined，有效期為timeExpired(預設timeFrom為'start'自fun開始執行時起算，耗時之fun實際可讀取快取之期間較短，例如timeExpired為1000ms而fun耗時800ms者約剩200ms；timeFrom為'end'時自執行完畢起算，保留整個timeExpired)；getProxy同。故fun以回傳null或undefined表達「查無」時，該結果亦被快取而不會於有效期內重新查詢；欲使「查無」不被快取，須於fun內throw(useCacheWhenError為預設false時，失敗不寫入快取，下次get重新執行，錯誤拋給呼叫端，需自行catch；設true則失敗亦寫入快取為undefined，此時throw不能使「查無」不被快取)；get對未set之key回傳null為無效key之回應，不是快取值)，若該key之函數執行中則共用執行中之promise，待其執行完畢即一併取得結果，不另行輪詢；fun內(含同步階段)呼叫同key之get亦共用本次執行而不重複執行，惟fun若等待該get之結果則互相等待而永不settle(需逾時者以pmTimeout包裝)，get傳入參數依序為key與設定物件，設定物件之欄位useCloneDeep可覆寫set時之設定，未指定時沿用set之設定。getProxy為合併set與get功能，直接set註冊待執行函數與取值，傳入參數同set，且會一併傳給get，回傳同get。update為強制更新key所屬快取值，同時也會更新該快取之時間至當前，視同函數已執行完成並寫入新值，故對已set但尚未執行過(或已clear)之key，其後get取得update之值而不執行函數(直至過期)，於函數執行中呼叫時以update之值為準，不被執行結果覆寫；update之後才呼叫clear者，下次get仍重新執行。clear為清除key所屬快取的是否執行標記，使該快取視為需重新執行函數取值，於函數執行中呼叫亦有效，執行中之呼叫仍取得本次結果，下次get才重新執行。remove為直接清除key所屬快取，清除後用set重設。事件以timer脫勾派發且事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發(通知型)：監聽器同步拋錯不使行程崩潰，其後之監聽器照呼叫；監聽器回傳之原生Promise被reject(如async監聽器)亦由本模組攔截，不成unhandledRejection。每個拋出值改以error事件回報{ fun: 'listener', name, msg, args }，無error監聽者則console.error輸出安全摘要；故error事件同時承載本模組自身之錯誤(fun為'get'等且帶key)與監聽器錯誤(fun為'listener'且無key)，監聽error時請先以fun欄位分流
 * @example
 *
 * async function topAsync() {
 *
 *     function test1() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             let oc = cache()
 *
 *             // oc.on('message', function(msg) {
 *             //     console.log('message', msg)
 *             // })
 *             // oc.on('error', function(msg) {
 *             //     console.log('error', msg)
 *             // })
 *
 *             let i = 0
 *             let j = 0
 *             function fun(v1, v2) {
 *                 i++
 *                 console.log('call fun, count=' + i)
 *                 ms.push('call fun, count=' + i)
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         j++
 *                         ms.push(v1 + '|' + v2 + ', count=' + j)
 *                         resolve(v1 + '|' + v2 + ', count=' + j)
 *                     }, 300)
 *                 })
 *             }
 *
 *             oc.set('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1200 }) //快取1200ms, 但第1次執行就需要300ms, 故執行完畢後只會再保留800ms
 *             setTimeout(function() {
 *                 //第1次呼叫(1ms), 此時沒有快取只能執行取值, 執行300ms後回應, 會取得第1次結果(count=1)
 *                 oc.get('fun')
 *                     .then(function(msg) {
 *                         console.log('fun 1st', msg)
 *                         ms.push('fun 1st', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 1st error', err)
 *                         ms.push('fun 1st error', String(err))
 *                     })
 *             }, 1)
 *             setTimeout(function() {
 *                 //第2次呼叫(50ms), 此時第1次呼叫還沒完成(要到300ms), 故get會共用執行中的promise等待, 於第1次執行完畢(300ms)時一併取得第1次結果(count=1)
 *                 oc.get('fun')
 *                     .then(function(msg) {
 *                         console.log('fun 2nd', msg)
 *                         ms.push('fun 2nd', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 2nd error', err)
 *                         ms.push('fun 2nd error', String(err))
 *                     })
 *             }, 50)
 *             setTimeout(function() {
 *                 //第3次呼叫(250ms), 此時第1次呼叫還沒完成(要到300ms), 同第2次呼叫共用執行中的promise等待, 於300ms時一併取得第1次結果(count=1)
 *                 oc.get('fun')
 *                     .then(function(msg) {
 *                         console.log('fun 3rd', msg)
 *                         ms.push('fun 3rd', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 3rd error', err)
 *                         ms.push('fun 3rd error', String(err))
 *                     })
 *             }, 250)
 *             setTimeout(function() {
 *                 //第4次呼叫(500ms), 此時第1次呼叫已結束(300ms), 且第1次快取(count=1)未過期(要到1200ms), 故get可拿到第1次計算的快取(count=1)
 *                 oc.get('fun')
 *                     .then(function(msg) {
 *                         console.log('fun 4th', msg)
 *                         ms.push('fun 4th', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 4th error', err)
 *                         ms.push('fun 4th error', String(err))
 *                     })
 *             }, 500)
 *             setTimeout(function() {
 *                 //第5次呼叫(1300ms), 此時第1次快取(count=1)已過期(1200ms), 故重新執行取值(1300~1600ms執行, 2500ms過期), 於1600ms取得第2次結果(count=2)
 *                 oc.get('fun')
 *                     .then(function(msg) {
 *                         console.log('fun 5th', msg)
 *                         ms.push('fun 5th', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 5th error', err)
 *                         ms.push('fun 5th error', String(err))
 *                     })
 *             }, 1300)
 *             setTimeout(function() {
 *                 //第6次呼叫(1600ms), 此時第2次執行剛好結束(1600ms), 若尚未結束則共用執行中的promise等待, 若已結束則直接拿快取, 皆會取得第2次結果(count=2)
 *                 oc.get('fun')
 *                     .then(function(msg) {
 *                         console.log('fun 6th', msg)
 *                         ms.push('fun 6th', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 6th error', err)
 *                         ms.push('fun 6th error', String(err))
 *                     })
 *             }, 1600)
 *
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 2400)
 *
 *         })
 *     }
 *     console.log('test1')
 *     let r1 = await test1()
 *     console.log(JSON.stringify(r1))
 *     // test1
 *     // call fun, count=1
 *     // fun 1st inp1|inp2, count=1
 *     // fun 2nd inp1|inp2, count=1
 *     // fun 3rd inp1|inp2, count=1
 *     // fun 4th inp1|inp2, count=1
 *     // call fun, count=2
 *     // fun 5th inp1|inp2, count=2
 *     // fun 6th inp1|inp2, count=2
 *     // ["call fun, count=1","inp1|inp2, count=1","fun 1st","inp1|inp2, count=1","fun 2nd","inp1|inp2, count=1","fun 3rd","inp1|inp2, count=1","fun 4th","inp1|inp2, count=1","call fun, count=2","inp1|inp2, count=2","fun 5th","inp1|inp2, count=2","fun 6th","inp1|inp2, count=2"]
 *
 *     function test2() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             let oc = cache()
 *
 *             // oc.on('message', function(msg) {
 *             //     console.log('message', msg)
 *             // })
 *             // oc.on('error', function(msg) {
 *             //     console.log('error', msg)
 *             // })
 *
 *             let i = 0
 *             let j = 0
 *             function fun(v1, v2) {
 *                 i++
 *                 console.log('call fun, count=' + i)
 *                 ms.push('call fun, count=' + i)
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         j++
 *                         ms.push(v1 + '|' + v2 + ', count=' + j)
 *                         resolve(v1 + '|' + v2 + ', count=' + j)
 *                     }, 300)
 *                 })
 *             }
 *
 *             //首次getProxy即註冊並執行取值(0~300ms), 快取1200ms, 但第1次執行就需要300ms, 故執行完畢後只會再保留800ms
 *             //因useCacheWhenError預設false, 函數執行失敗時get與getProxy會reject, 故此種不取值之呼叫仍須接catch, 否則會產生unhandled rejection
 *             oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1200 })
 *                 .catch(function(err) {
 *                     console.log('getProxy error', err)
 *                 })
 *             setTimeout(function() {
 *                 //第1次呼叫(1ms), 此時首次getProxy執行中, 會共用執行中的promise等待, 於300ms取得第1次結果(count=1)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1200 })
 *                     .then(function(msg) {
 *                         console.log('fun 1st', msg)
 *                         ms.push('fun 1st', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 1st error', err)
 *                         ms.push('fun 1st error', String(err))
 *                     })
 *             }, 1)
 *             setTimeout(function() {
 *                 //第2次呼叫(100ms), 此時執行中, 同第1次呼叫共用執行中的promise等待, 於300ms取得第1次結果(count=1)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1200 })
 *                     .then(function(msg) {
 *                         console.log('fun 2nd', msg)
 *                         ms.push('fun 2nd', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 2nd error', err)
 *                         ms.push('fun 2nd error', String(err))
 *                     })
 *             }, 100)
 *             setTimeout(function() {
 *                 //第3次呼叫(500ms), 此時已有快取, 直接取得第1次結果(count=1)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1200 })
 *                     .then(function(msg) {
 *                         console.log('fun 3rd', msg)
 *                         ms.push('fun 3rd', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 3rd error', err)
 *                         ms.push('fun 3rd error', String(err))
 *                     })
 *             }, 500)
 *             setTimeout(function() {
 *                 //第4次呼叫(1300ms), 此時第1次快取(count=1)已失效(1200ms), 會重新呼叫函數取值(1300~1600ms), 取得第2次結果(count=2)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1200 })
 *                     .then(function(msg) {
 *                         console.log('fun 4th', msg)
 *                         ms.push('fun 4th', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 4th error', err)
 *                         ms.push('fun 4th error', String(err))
 *                     })
 *             }, 1300)
 *
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 1700)
 *
 *         })
 *     }
 *     console.log('test2')
 *     let r2 = await test2()
 *     console.log(JSON.stringify(r2))
 *     // test2
 *     // call fun, count=1
 *     // fun 1st inp1|inp2, count=1
 *     // fun 2nd inp1|inp2, count=1
 *     // fun 3rd inp1|inp2, count=1
 *     // call fun, count=2
 *     // fun 4th inp1|inp2, count=2
 *     // ["call fun, count=1","inp1|inp2, count=1","fun 1st","inp1|inp2, count=1","fun 2nd","inp1|inp2, count=1","fun 3rd","inp1|inp2, count=1","call fun, count=2","inp1|inp2, count=2","fun 4th","inp1|inp2, count=2"]
 *
 *     function test3() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             let oc = cache()
 *
 *             // oc.on('message', function(msg) {
 *             //     console.log('message', msg)
 *             // })
 *             // oc.on('error', function(msg) {
 *             //     console.log('error', msg)
 *             // })
 *
 *             let i = 0
 *             let j = 0
 *             function fun(v1, v2) {
 *                 i++
 *                 console.log('call fun, count=' + i)
 *                 ms.push('call fun, count=' + i)
 *                 return new Promise(function(resolve, reject) {
 *                     setTimeout(function() {
 *                         j++
 *                         ms.push(v1 + '|' + v2 + ', count=' + j)
 *                         resolve(v1 + '|' + v2 + ', count=' + j)
 *                     }, 300)
 *                 })
 *             }
 *
 *             //首次getProxy即註冊並執行取值(0~300ms), 快取1500ms, 但第1次執行就需要300ms, 故執行完畢後只會再保留1200ms
 *             //因useCacheWhenError預設false, 函數執行失敗時get與getProxy會reject, 故此種不取值之呼叫仍須接catch, 否則會產生unhandled rejection
 *             oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1500 })
 *                 .catch(function(err) {
 *                     console.log('getProxy error', err)
 *                 })
 *             setTimeout(function() {
 *                 //第1次呼叫(延遲1ms), 此時首次getProxy執行中, 會共用執行中的promise等待, 於300ms取得第1次結果(count=1)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1500 })
 *                     .then(function(msg) {
 *                         console.log('fun 1st', msg)
 *                         ms.push('fun 1st', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 1st error', err)
 *                         ms.push('fun 1st error', String(err))
 *                     })
 *             }, 1)
 *             setTimeout(function() {
 *                 //第2次呼叫(延遲200ms), 此時執行中, 同第1次呼叫共用執行中的promise等待, 於300ms取得第1次結果(count=1), 早於被強制更新(1100ms)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1500 })
 *                     .then(function(msg) {
 *                         console.log('fun 2nd', msg)
 *                         ms.push('fun 2nd', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 2nd error', err)
 *                         ms.push('fun 2nd error', String(err))
 *                     })
 *             }, 200)
 *             setTimeout(function() {
 *                 //第3次呼叫(500ms), 此時已有快取, 直接取得第1次結果(count=1)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1500 })
 *                     .then(function(msg) {
 *                         console.log('fun 3rd', msg)
 *                         ms.push('fun 3rd', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 3rd error', err)
 *                         ms.push('fun 3rd error', String(err))
 *                     })
 *             }, 500)
 *             setTimeout(function() {
 *                 //更新快取值(延遲1100ms), 快取值為abc, 快取時間也被更新至此時, 故會重新計算1500ms才會失效
 *                 oc.update('fun', 'abc')
 *                 console.log('fun update', 'abc')
 *                 ms.push('fun update', 'abc')
 *             }, 1100)
 *             setTimeout(function() {
 *                 //第4次呼叫(延遲1300ms), 此時會取得被強制更新之快取值(abc), 快取還剩1300ms才失效(也就是在2600ms失效)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1500 })
 *                     .then(function(msg) {
 *                         console.log('fun 4th', msg)
 *                         ms.push('fun 4th', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 4th error', err)
 *                         ms.push('fun 4th error', String(err))
 *                     })
 *             }, 1300)
 *             setTimeout(function() {
 *                 //第5次呼叫(延遲2700ms), 此時被強制更新之快取值(abc)已失效, 會重新呼叫函數取值, 取得第2次結果(count=2)
 *                 oc.getProxy('fun', { fun, inputs: ['inp1', 'inp2'], timeExpired: 1500 })
 *                     .then(function(msg) {
 *                         console.log('fun 5th', msg)
 *                         ms.push('fun 5th', msg)
 *                     })
 *                     .catch(function(err) {
 *                         console.log('fun 5th error', err)
 *                         ms.push('fun 5th error', String(err))
 *                     })
 *             }, 2700)
 *
 *             setTimeout(function() {
 *                 resolve(ms)
 *             }, 3100)
 *
 *         })
 *     }
 *     console.log('test3')
 *     let r3 = await test3()
 *     console.log(JSON.stringify(r3))
 *     // test3
 *     // call fun, count=1
 *     // fun 1st inp1|inp2, count=1
 *     // fun 2nd inp1|inp2, count=1
 *     // fun 3rd inp1|inp2, count=1
 *     // fun update abc
 *     // fun 4th abc
 *     // call fun, count=2
 *     // fun 5th inp1|inp2, count=2
 *     // ["call fun, count=1","inp1|inp2, count=1","fun 1st","inp1|inp2, count=1","fun 2nd","inp1|inp2, count=1","fun 3rd","inp1|inp2, count=1","fun update","abc","fun 4th","abc","call fun, count=2","inp1|inp2, count=2","fun 5th","inp1|inp2, count=2"]
 *
 *     async function test4() {
 *         //執行中clear與update: clear於執行中呼叫仍有效(執行中之呼叫取得本次結果, 下次get重新執行); update於執行中呼叫以update之值為準, 不被執行結果覆寫
 *         let oc = cache()
 *
 *         let n = 0
 *         let fun = () => {
 *             n++
 *             return new Promise(function(resolve, reject) {
 *                 setTimeout(function() {
 *                     resolve('count=' + n)
 *                 }, 100)
 *             })
 *         }
 *
 *         //clear於執行中
 *         oc.set('clear', { fun, inputs: [], timeExpired: 30000 })
 *         let pm1 = oc.get('clear')
 *         await new Promise((resolve) => setTimeout(resolve, 10))
 *         oc.clear('clear')
 *         let v1 = await pm1 //執行中之呼叫取得本次結果(count=1)
 *         let v2 = await oc.get('clear') //clear有效, 重新執行(count=2)
 *         let v3 = await oc.get('clear') //快取(count=2)
 *
 *         //update於執行中
 *         n = 0
 *         oc.set('update', { fun, inputs: [], timeExpired: 30000 })
 *         let pm2 = oc.get('update')
 *         await new Promise((resolve) => setTimeout(resolve, 10))
 *         oc.update('update', 'abc')
 *         let v4 = await pm2 //以update之值為準(abc)
 *         let v5 = await oc.get('update') //快取(abc), 不重新執行
 *
 *         return { v1, v2, v3, v4, v5, n }
 *     }
 *     console.log('test4')
 *     let r4 = await test4()
 *     console.log(JSON.stringify(r4))
 *     // test4
 *     // {"v1":"count=1","v2":"count=2","v3":"count=2","v4":"abc","v5":"abc","n":1}
 *
 *     async function test5() {
 *         //timeFrom: 預設'start'自fun開始起算, 'end'自fun結束起算; fun耗時200ms, timeExpired 220ms, 結束後再隔120ms取值: 'start'時已過期(320>220)重新執行, 'end'時未過期(120<220)取快取
 *         let oc = cache()
 *
 *         let n = 0
 *         let fun = () => {
 *             n++
 *             return new Promise(function(resolve, reject) {
 *                 setTimeout(function() {
 *                     resolve('count=' + n)
 *                 }, 200)
 *             })
 *         }
 *
 *         oc.set('start', { fun, inputs: [], timeExpired: 220 }) //預設timeFrom='start'
 *         let v1 = await oc.get('start')
 *         await new Promise((resolve) => setTimeout(resolve, 120))
 *         let v2 = await oc.get('start')
 *
 *         n = 0
 *         oc.set('end', { fun, inputs: [], timeExpired: 220, timeFrom: 'end' })
 *         let v3 = await oc.get('end')
 *         await new Promise((resolve) => setTimeout(resolve, 120))
 *         let v4 = await oc.get('end')
 *
 *         return { v1, v2, v3, v4 }
 *     }
 *     console.log('test5')
 *     let r5 = await test5()
 *     console.log(JSON.stringify(r5))
 *     // test5
 *     // {"v1":"count=1","v2":"count=2","v3":"count=1","v4":"count=1"}
 *
 *     async function test6() {
 *         //useCacheWhenError: 預設false則失敗不寫入快取, 錯誤拋給執行者與等待中之併發呼叫, 下次get重新執行; 設true則失敗仍寫入快取(值為undefined)並保留整個timeExpired, 呼叫端取得undefined而非收到錯誤; 兩者error事件皆發出
 *         let oc = cache()
 *
 *         let errs = []
 *         oc.on('error', function(msg) {
 *             errs.push(msg.key + ':' + msg.msg.message)
 *         })
 *
 *         let n = 0
 *         let fun = () => {
 *             n++
 *             return new Promise(function(resolve, reject) {
 *                 setTimeout(function() {
 *                     if (n <= 2) {
 *                         reject(new Error('down' + n))
 *                     }
 *                     else {
 *                         resolve('up' + n)
 *                     }
 *                 }, 50)
 *             })
 *         }
 *
 *         oc.set('fun', { fun, inputs: [], timeExpired: 30000 }) //預設useCacheWhenError=false
 *
 *         //第1次執行失敗: 執行者與等待中之併發呼叫皆收到reject
 *         let pm1 = oc.get('fun').then((v) => 'ok:' + v).catch((e) => 'err:' + e.message)
 *         await new Promise((resolve) => setTimeout(resolve, 10))
 *         let pm2 = oc.get('fun').then((v) => 'ok:' + v).catch((e) => 'err:' + e.message)
 *         let r1 = await pm1
 *         let r2 = await pm2
 *
 *         //第2次執行仍失敗(失敗不寫入快取故重新執行)
 *         let r3 = await oc.get('fun').then((v) => 'ok:' + v).catch((e) => 'err:' + e.message)
 *
 *         //第3次執行成功並快取
 *         let r4 = await oc.get('fun').then((v) => 'ok:' + v).catch((e) => 'err:' + e.message)
 *         let r5 = await oc.get('fun').then((v) => 'ok:' + v).catch((e) => 'err:' + e.message)
 *
 *         //useCacheWhenError=true時, 失敗不拋錯而是取得undefined, 且快取整個timeExpired故不重新執行
 *         let m = 0
 *         let funErr = async () => {
 *             m++
 *             throw new Error('always down')
 *         }
 *         oc.set('funErr', { fun: funErr, inputs: [], timeExpired: 30000, useCacheWhenError: true })
 *         let c1 = await oc.get('funErr').then((v) => 'ok:' + v).catch((e) => 'err:' + e.message)
 *         let c2 = await oc.get('funErr').then((v) => 'ok:' + v).catch((e) => 'err:' + e.message)
 *
 *         await new Promise((resolve) => setTimeout(resolve, 50)) //error事件以timer脫勾發送, 稍待
 *
 *         return { rs: [r1, r2, r3, r4, r5], n, cs: [c1, c2], m, errs }
 *     }
 *     console.log('test6')
 *     let r6 = await test6()
 *     console.log(JSON.stringify(r6))
 *     // test6
 *     // {"rs":["err:down1","err:down1","err:down2","ok:up3","ok:up3"],"n":3,"cs":["ok:undefined","ok:undefined"],"m":1,"errs":["fun:down1","fun:down2","funErr:always down"]}
 *
 *     async function test7() {
 *         //useCloneDeep: 預設true回傳複製值, 呼叫端修改不影響快取; 設false則直接回傳快取內之值(為同一參照), 可省去大量數據之複製開銷, 但呼叫端須自行確保不修改
 *         let oc = cache()
 *
 *         let fun = async () => {
 *             return { a: 1 }
 *         }
 *
 *         //預設true
 *         oc.set('clone', { fun, inputs: [], timeExpired: 30000 })
 *         let v1 = await oc.get('clone')
 *         v1.a = 2 //修改所取得之值
 *         let v2 = await oc.get('clone') //快取未受影響
 *
 *         //get傳入useCloneDeep=false
 *         oc.set('noclone', { fun, inputs: [], timeExpired: 30000 })
 *         let v3 = await oc.get('noclone', { useCloneDeep: false })
 *         let v4 = await oc.get('noclone', { useCloneDeep: false })
 *
 *         //set時設定useCloneDeep=false, get未指定則沿用set之設定
 *         oc.set('setnoclone', { fun, inputs: [], timeExpired: 30000, useCloneDeep: false })
 *         let v5 = await oc.get('setnoclone')
 *         let v6 = await oc.get('setnoclone')
 *
 *         //get之設定可覆寫set之設定
 *         let v7 = await oc.get('setnoclone', { useCloneDeep: true })
 *
 *         return { v2, sameNoclone: v3 === v4, sameSetnoclone: v5 === v6, sameOverride: v5 === v7 }
 *     }
 *     console.log('test7')
 *     let r7 = await test7()
 *     console.log(JSON.stringify(r7))
 *     // test7
 *     // {"v2":{"a":1},"sameNoclone":true,"sameSetnoclone":true,"sameOverride":false}
 *
 * }
 * topAsync().catch(() => {})
 *
 */
function cache(opt = {}) {
    let trace = getTrace(opt) //觀察回調, 未傳時為null, 各站點以if (trace)略過而不組事件物件
    let nGet = 0 //get呼叫序號, 僅於通知時遞增
    let nRun = 0 //fun執行序號, 僅於通知時遞增
    let ev = evem() //事件以timer脫勾派發, 監聽器出錯不得殺行程, 故派發處以evEmit攔截
    let data = Object.create(null) //快取資料, 以呼叫端之key為鍵; 用無原型物件使任意字串皆為一般鍵, 一般物件時__proto__會改掉其原型、constructor等原型屬性名會被haskey誤判為已存在, 對其update會寫到Object本身

    //timeSweep, 自動移除過期key(set時removeWhenExpired為true者)之掃描間隔; 數值類opt之debug於業務鍵讀完後才至多讀一次(R-OPT-VAL-DEFER-01)
    let colSweep = optVal.defer()
    let timeSweep = colSweep.take(loGet(opt, 'timeSweep'), 1000, RULE_TIME_SWEEP)
    //optEmit, evEmit之設定: 監聽器拋錯之通報經opt.logDetail、opt.funLog之快照(R-DIAG-01規則14)
    let optEmit = { tag: 'cache', ...pickDiagOpt(opt) }
    colSweep.flush(opt)
    let tSweep = null //上次掃描時刻; null代表本實例未曾設定removeWhenExpired之key, 各呼叫不判定、不掃描(未用此功能者行為同前); 首個此類key設定時起算

    function emit(mode, data) {
        evEmitDelay(ev, mode, [data], optEmit) //用timer脫勾, 並於該新堆疊內攔截監聽器之同步拋錯
    }

    //dropIfExpired, k之紀錄為removeWhenExpired、不在執行中且已過期(距快取時間大於timeExpired, 判定同get; 未曾寫入快取者自set時起算)即移除
    function dropIfExpired(k, t) {
        let d = data[k] //觀察回調可於移除他key時同步呼叫本實例之remove等, 故掃描走訪中之k可能已不在
        if (!d || !d.removeWhenExpired || d.pm) {
            return
        }
        let age = t - (d.time === null ? d.timeSet : d.time)
        if (age <= d.timeExpired) {
            return
        }
        delete data[k]
        let key = (d.keyNum === null) ? k : d.keyNum //數字key以set時之原值通知
        emit('message', { fun: 'remove', key, msg: 'expired' })
        if (trace) {
            trace('expire', { key, age })
        }
    }

    //judgeKey, 先判定本次呼叫之key, 已過期者移除, 使同一key之行為不取決於掃描時點; 回傳判定時刻, 未使用本功能者回傳null
    function judgeKey(key) {
        if (tSweep === null) {
            return null
        }
        let t = nowMonoMs() //單調時鐘, 本函數之時刻只用於相減判定過期與掃描間隔, 不對外
        if (haskey(data, key)) {
            dropIfExpired(String(key), t)
        }
        return t
    }

    //judgeAndSweep, set、get、getProxy用: 判定本次之key後, 距上次掃描已達timeSweep即掃描全部key; 不用計時器, 故無呼叫時不移除, 亦不使行程無法結束
    function judgeAndSweep(key) {
        let t = judgeKey(key)
        if (t !== null && t - tSweep >= timeSweep) {
            tSweep = t
            for (let k of Reflect.ownKeys(data)) { //ownKeys含symbol鍵(set可存入, 雖取不回), 使其亦可被移除而不持續累積
                dropIfExpired(k, t)
            }
        }
        return t
    }

    function set(key, opt = {}) {
        judgeAndSweep(key) //已過期而應自動移除者先移除, 使其可重新設定
        addKey(key, opt)
    }

    function addKey(key, opt) {

        //check
        if (haskey(data, key)) {
            //可重複設定不報錯
            //emit('error', { fun: 'set', key, msg: 'has key' })
            if (trace) {
                trace('set', { key, added: false })
            }
            return
        }

        //fun
        let fun = loGet(opt, 'fun')
        if (!isfun(fun)) {
            fun = async () => {}
        }

        //inputs
        let inputs = loGet(opt, 'inputs')
        if (!isarr(inputs)) {
            inputs = []
        }

        //timeExpired, 有效則取Number(v), 非預期(含Infinity)改用預設, 不代表永不過期
        //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
        let col = optVal.defer()
        let timeExpired = col.take(loGet(opt, 'timeExpired'), 5000, RULE_TIME_EXPIRED)

        //timeFrom
        let timeFrom = loGet(opt, 'timeFrom')
        if (timeFrom !== 'end') {
            timeFrom = 'start'
        }

        //useCacheWhenError
        let useCacheWhenError = loGet(opt, 'useCacheWhenError')
        if (!isbol(useCacheWhenError)) {
            useCacheWhenError = false
        }

        //useCloneDeep
        let useCloneDeep = loGet(opt, 'useCloneDeep')
        if (!isbol(useCloneDeep)) {
            useCloneDeep = true
        }

        //removeWhenExpired
        let removeWhenExpired = loGet(opt, 'removeWhenExpired')
        if (!isbol(removeWhenExpired)) {
            removeWhenExpired = false
        }

        col.flush(opt)

        //save
        let timeSet = nowMonoMs() //未曾寫入快取者以此起算過期(removeWhenExpired)
        data[key] = {
            needExec: true,
            fun,
            pm: null, //執行中之promise, null代表非執行中
            gen: 0, //update次數, 執行中若被update則gen改變, 用於使執行結果不覆寫update之值
            inputs,
            value: null,
            time: null,
            timeExpired,
            timeFrom,
            useCacheWhenError,
            useCloneDeep,
            removeWhenExpired,
            timeSet,
            keyNum: (typeof key === 'number') ? key : null, //數字key於自動移除時以原值通知
        }
        if (removeWhenExpired && tSweep === null) {
            tSweep = timeSet
        }
        let msg = { fun: 'set', key, timeExpired, timeFrom, useCacheWhenError, useCloneDeep }
        if (removeWhenExpired) {
            msg.removeWhenExpired = true //未開啟者事件內容同前
        }
        emit('message', msg)
        if (trace) {
            trace('set', { key, added: true })
        }

    }

    function get(key, opt = {}) {
        return getAt(key, opt, judgeAndSweep(key)) //getAt為async, 直接回傳其promise, 不多包一層async(不增加微任務次序)
    }

    async function getAt(key, opt = {}, tJudge = null) {
        if (haskey(data, key)) {
            let d = data[key] //取物件參照, 執行中若遭remove仍可正常收尾

            //useCloneDeep, 未指定時沿用set時之設定
            let useCloneDeep = loGet(opt, 'useCloneDeep')
            if (!isbol(useCloneDeep)) {
                useCloneDeep = d.useCloneDeep
            }

            //若執行中則共用執行中之promise, 待其執行完畢即一併取得結果, 不輪詢
            if (d.pm) {
                emit('message', { fun: 'get', key, msg: 'waiting' })
                if (trace) {
                    trace('get', { key, n: ++nGet, mode: 'wait', timeDiff: null })
                }
                await d.pm
                if (useCloneDeep) {
                    return cloneData(d.value)
                }
                else {
                    return d.value
                }
            }

            //t, 已判定過removeWhenExpired者沿用判定時刻, 使本次之過期判定與移除判定一致
            let t = (tJudge === null) ? nowMonoMs() : tJudge

            //needExec or timeExpired
            let b = d.needExec
            let timeDiff = (t - d.time)
            let mode = 'cache' //僅供觀察回調
            if (b) {
                emit('message', { fun: 'get', key, msg: 'execute first' })
                mode = 'first'
            }
            else if (d.timeExpired > 0 && (timeDiff > d.timeExpired)) {
                emit('message', { fun: 'get', key, msg: 'execute by timeExpired', timeDiff })
                b = true
                mode = 'expired'
            }
            if (trace) {
                trace('get', { key, n: ++nGet, mode, timeDiff: (mode === 'first') ? null : timeDiff })
            }

            //fun
            if (b) {
                emit('message', { fun: 'get', key, msg: 'fun start' })
                d.needExec = false //受理即清除標記, 執行中若再clear會重設為true, 留待下次get重新執行
                let gen = d.gen //執行中若被update則d.gen改變, 本次執行結果不覆寫update之值與時間
                let nr = 0 //本次執行序號, 僅供觀察回調
                let run = async () => {
                    let ok = false //fun是否未失敗, 僅供觀察回調
                    let stored = false //本次結果是否寫入快取, 僅供觀察回調
                    try {
                        let v
                        let tStart = nowMonoMs() //fun開始執行之時刻; 不可用過期判定之t, 其取自掃描與觀察回調之前, 兩者之耗時會使快取提早過期
                        try {
                            v = await d.fun(...d.inputs) //fun同步拋錯或回傳非promise皆由try與await承接
                            ok = true
                        }
                        catch (err) {
                            emit('error', { fun: 'get', key, msg: err })
                            if (!d.useCacheWhenError) {
                                //失敗不寫入快取: 值與時間不動, 下次get重新執行, 錯誤拋給執行者與等待中之併發呼叫
                                if (d.gen === gen) {
                                    d.needExec = true
                                }
                                throw err
                            }
                            v = undefined //失敗仍寫入快取: 值為undefined並保留整個timeExpired
                        }
                        if (d.gen === gen) {
                            d.value = v
                            d.time = (d.timeFrom === 'end') ? nowMonoMs() : tStart //timeFrom為end時自執行完畢起算, 否則自執行開始起算
                            stored = true
                        }
                    }
                    finally {
                        d.pm = null
                        emit('message', { fun: 'get', key, msg: 'fun end' })
                        if (trace) {
                            trace('end', { key, run: nr, ok, stored })
                        }
                    }
                }
                //先建立並保存本次執行之promise再呼叫fun(自get進入至此無await, 故同一tick內之後到者亦可見d.pm而共用): fun內(含同步階段)呼叫同key之get時可見d.pm而共用本次執行, 不遞迴重複執行
                //run之結果經單次then轉交; 本次一律await所保存之參照pmRun, 不可await d.pm(fun同步拋錯時run於同步階段即跑完finally而把d.pm清回null)
                let resolveRun
                let rejectRun
                let pmRun = new Promise((resolve, reject) => {
                    resolveRun = resolve
                    rejectRun = reject
                })
                d.pm = pmRun
                if (trace) {
                    nr = ++nRun
                    trace('start', { key, run: nr })
                }
                run().then(resolveRun, rejectRun)
                await pmRun
            }
            else {
                emit('message', { fun: 'get', key, msg: 'use cache' })
            }

            if (useCloneDeep) {
                return cloneData(d.value) //若為物件可能受外部調用而被修改到快取區的記憶體, 故預設得用cloneData複製才回傳(位元組值不共用記憶體, R-CLONE-DATA-01), 而useCloneDeep為false時直接回傳快取內之值, 由呼叫端自行確保不修改
            }
            else {
                return d.value
            }
        }
        else {
            emit('error', { fun: 'get', key, msg: 'invalid key: must be a key that has been set' })
            if (trace) {
                trace('get', { key, n: ++nGet, mode: 'invalid', timeDiff: null })
            }
            return null
        }
    }

    async function getProxy(key, opt = {}) {
        let t = judgeAndSweep(key) //set與get共用同一次判定, 免兩次判定間跨過期限而使getProxy回傳null
        addKey(key, opt)
        return getAt(key, opt, t) //opt一併傳給get, 使useCloneDeep等取值設定於getProxy亦可生效
    }

    function update(key, value) {
        judgeKey(key) //已過期而應自動移除者視為不存在, 不因尚未掃描而被update復活
        if (haskey(data, key)) {
            emit('message', { fun: 'updateValue', key })
            data[key].value = value
            data[key].time = nowMonoMs()
            data[key].needExec = false //update視同fun已執行完成並寫入新值: 剛set尚未執行或已clear之key, 其後get取得此值而不執行fun; update之後再clear則重設為true
            data[key].gen += 1 //執行中被update時, 使本次執行結果不覆寫此值與時間
            if (trace) {
                trace('update', { key, running: !!data[key].pm })
            }
        }
    }

    function clear(key) {
        judgeKey(key)
        if (haskey(data, key)) {
            emit('message', { fun: 'clear', key })
            data[key].needExec = true //於執行中呼叫亦有效: 執行中之呼叫仍取得本次結果, 下次get重新執行
            if (trace) {
                trace('clear', { key, running: !!data[key].pm })
            }
        }
    }

    function remove(key) {
        judgeKey(key)
        if (haskey(data, key)) {
            emit('message', { fun: 'remove', key })
            delete data[key]
            if (trace) {
                trace('remove', { key })
            }
        }
    }

    //save
    ev.set = set
    ev.getProxy = getProxy
    ev.get = get
    ev.update = update
    ev.clear = clear
    ev.remove = remove

    return ev
}


export default cache
