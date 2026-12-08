import pmConvertResolve from './pmConvertResolve.mjs'


/**
 * 將Promise函式的resolve與reject皆轉為resolve，為pmConvertResolve之別名
 *
 * 與pmConvertResolve為同一個函數(pm2resolve === pmConvertResolve)，參數、回傳與行為完全相同，詳見pmConvertResolve：回傳包裝函數，呼叫後回傳只會resolve之Promise，其值為{ state, msg }，state為'success'、'error'或'cancelled'；fn非函數時於本函數呼叫當下同步拋出Error('invalid fn: must be a function')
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
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
let pm2resolve = pmConvertResolve


export default pm2resolve
