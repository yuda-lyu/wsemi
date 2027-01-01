import pmConvertResolve from './pmConvertResolve.mjs'


/**
 * 將Promise函式的resolve與reject皆轉為resolve，為pmConvertResolve之別名
 *
 * 與pmConvertResolve為同一個函數(pm2resolve === pmConvertResolve)，參數、回傳與行為完全相同，詳見pmConvertResolve：回傳包裝函數，呼叫後回傳只會resolve之Promise，其值為{ state, msg }，state為'success'、'error'或'cancelled'；fn非函數時於本函數呼叫當下同步拋出Error('invalid fn: must be a function')
 *
 * 兩種寫法：
 * - 呼叫他人所給之函數並自行處置其成敗：let r = await pm2resolve(fun)(參數)，依r.state分支。fun可為同步或async函數，同步拋錯與其後失敗一併成為{ state: 'error', msg }，不必另寫try；不等結果者不加await。成敗一律看r.state，不看r.msg是否為空(以null失敗者msg即為null)
 * - 收下已在手上之值：pm2resolve(() => v)()，不加await。用於同步取得他人函數之回傳值而決定不採用者：該值若為Promise，其後失敗不會成為未處理之rejection(Node.js預設因此結束行程)
 *
 * 需時限者傳入以pmTimeout包好之函數，需保留this者傳入箭頭函數，見範例
 *
 * 不適用之情形：
 * - 錯誤應交由呼叫端處置者：直接await，不攔截
 * - 必須當場同步取得結果者：以try、catch呼叫(本函數一律回傳Promise)
 * - 失敗之值來自外部而須原樣轉交或分辨者：以.then(成功, 失敗)自行分支；形如{ reason: 'cancelled' }之值會成為state為'cancelled'、msg為空字串，原值不保留
 * - 回傳值為只有then之物件(如資料庫之查詢建構器)而要等其結果者：本函數以該物件本身為成功之值，不呼叫其then(即不執行)，須包一層async函數，pm2resolve(async (...a) => await fun(...a))(參數)，其then即被呼叫一次而以其結果為值；fun本為async函數者亦同，不必另包；帶then方法之函數則視為Promise而呼叫其then
 * - 逾時後須通知對方中止，或須分辨逾時與失敗者：兩者皆為'error'，須自行處理
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pm2resolve.test.mjs Github}
 * @memberOf wsemi
 * @param {Function} fn 輸入函數，可支援async與sync函數
 * @returns {Function} 回傳包裝函數，呼叫後回傳Promise，只會resolve物件資料，物件欄位有state與msg，詳見pmConvertResolve
 * @example
 *
 * async function test() {
 *
 *     let fun = (c) => {
 *         return new Promise((resolve, reject) => {
 *             if (c === 'ok') {
 *                 resolve('fun: ' + c)
 *             }
 *             else {
 *                 reject('fun: ' + c)
 *             }
 *         })
 *     }
 *
 *     let r1 = await pm2resolve(fun)('ok')
 *     console.log(r1)
 *     // => { state: 'success', msg: 'fun: ok' }
 *
 *     let r2 = await pm2resolve(fun)('abc')
 *     console.log(r2)
 *     // => { state: 'error', msg: 'fun: abc' }
 *
 *     console.log(pm2resolve === pmConvertResolve)
 *     // => true
 *
 *     //收下已在手上之值: 函數須同步回傳字串而對方給了async函數, 拒收後其失敗不影響行程
 *     let getName = (fun) => {
 *         let v = fun()
 *         if (typeof v !== 'string') {
 *             pm2resolve(() => v)()
 *             return 'invalid fun: must return a string'
 *         }
 *         return v
 *     }
 *     console.log(getName(async () => {
 *         throw new Error('later')
 *     }))
 *     // => invalid fun: must return a string
 *
 *     //加上時限
 *     let slow = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
 *     let r3 = await pm2resolve((...a) => pmTimeout(Promise.resolve(slow(...a)), 20))(200)
 *     console.log(r3.state, r3.msg.message)
 *     // => error timeout[20ms]
 *
 *     //保留this
 *     let o = {
 *         k: 5,
 *         f() {
 *             return this.k
 *         },
 *     }
 *     console.log(await pm2resolve((...a) => o.f(...a))())
 *     // => { state: 'success', msg: 5 }
 *
 *     //只有then之物件: 直接回傳者不執行, 包一層async函數者等其結果
 *     let query = {
 *         then: (resolve) => resolve('rows'),
 *     }
 *     let r4 = await pm2resolve(() => query)()
 *     console.log(r4.state, r4.msg === query)
 *     // => success true
 *     console.log(await pm2resolve(async () => await query)())
 *     // => { state: 'success', msg: 'rows' }
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
let pm2resolve = pmConvertResolve


export default pm2resolve
