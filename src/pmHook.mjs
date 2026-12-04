import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import isfun from './isfun.mjs'
import isnull from './isnull.mjs'
import isundefined from './isundefined.mjs'
import pmMarkHandled, { isNativePm, pmOnSettled, PM_THEN } from './_pmMarkHandled.mjs'


/**
 * 掛勾非同步(Promise)函數，可監聽或修改Promise的輸出入訊號
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/pmHook.test.mjs Github}
 * @memberOf wsemi
 * @param {Function} fun 輸入非同步Promise函數，必須參數，須為函數(以isfun判定，即typeof為'function'者，含async generator函數與已撤銷之函數Proxy，後者呼叫時拋TypeError)；非函數時於本函數呼叫當下同步拋出Error('invalid fun: must be a function')，不回傳null
 * @param {Function} [cb=() => {}] 輸入回調函數，預設()={}，非函數視為未給而改用預設，cb函數之輸入為監聽到的資訊物件，欄位有mode與data，mode可為'before'、'afterThen'、'afterCatch'字串，而data則代表非同步函數的輸入或輸出資訊。若想於cb函數修改回傳，則由cb函數的輸入修改完回傳即可。例如收到msg={mode:'before',data:'123'}，將msg.data='abc'，再return msg.data
 * @returns {Function} 回傳包裝函數，呼叫後回傳Promise，resolve為回傳成功結果，reject為回傳失敗訊息。fun同步拋錯視為reject，回傳一般值視為resolve；before之cb拋錯、fun拋錯或reject、afterThen之cb拋錯皆交afterCatch之cb後reject，afterCatch之cb拋錯則以該錯誤reject；cb回傳原生Promise(async函數)而被reject者：before之cb視同拋錯(交afterCatch之cb)、afterThen之cb以該值reject、afterCatch之cb以該值reject，皆不留未處理之拒絕(before與afterCatch之cb回傳之Promise須待其落定，本Promise始落定；before履行時仍因Promise不可迭代而reject，afterCatch履行時以該Promise物件reject)；惟fun回傳永不settle之Promise或永不呼叫回呼之thenable時亦不settle；cb於任一步回傳永不落定之原生Promise時本Promise亦不落定(afterCatch原樣回傳其收到之值者除外，該值不另等待而直接reject)
 * @example
 *
 * async function topAsync() {
 *
 *     async function test1() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             //使用resolve
 *             let pm = function (v1, v2) {
 *                 return new Promise(function(resolve, reject) {
 *                     ms.push(`resolve: v1=${v1}, v2=${v2}`)
 *                     resolve(`resolve: v1=${v1}, v2=${v2}`)
 *                 })
 *             }
 *
 *             //針對before修改輸入
 *             let pmr = pmHook(pm, (msg) => {
 *                 console.log('cb', msg)
 *                 if (msg.mode === 'before') {
 *                     //arguments有兩個輸入故得分開改
 *                     msg.data[0] = '[modify input a]' + msg.data[0]
 *                     msg.data[1] = '[modify input b]' + msg.data[1]
 *                     return msg.data
 *                 }
 *             })
 *
 *             pmr('t1', 12.3)
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + msg)
 *                 })
 *                 .finally(function() {
 *                     resolve(ms)
 *                 })
 *
 *         })
 *     }
 *     console.log('test1')
 *     let r1 = await test1()
 *     console.log(JSON.stringify(r1))
 *     // test1
 *     // cb { mode: 'before', data: [Arguments] { '0': 't1', '1': 12.3 } }
 *     // cb {
 *     //   mode: 'afterThen',
 *     //   data: 'resolve: v1=[modify input a]t1, v2=[modify input b]12.3'
 *     // }
 *     // t1 then resolve: v1=[modify input a]t1, v2=[modify input b]12.3
 *     // ["resolve: v1=[modify input a]t1, v2=[modify input b]12.3","t1 then: resolve: v1=[modify input a]t1, v2=[modify input b]12.3"]
 *
 *     async function test2() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             //使用resolve
 *             let pm = function (v1, v2) {
 *                 return new Promise(function(resolve, reject) {
 *                     ms.push(`resolve: v1=${v1}, v2=${v2}`)
 *                     resolve(`resolve: v1=${v1}, v2=${v2}`)
 *                 })
 *             }
 *
 *             //針對afterThen修改輸出
 *             let pmr = pmHook(pm, (msg) => {
 *                 console.log('cb', msg)
 *                 if (msg.mode === 'afterThen') {
 *                     //arguments有兩個輸入故得分開改
 *                     msg.data = '[modify output]' + msg.data
 *                     return msg.data
 *                 }
 *             })
 *
 *             pmr('t1', 12.3)
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + msg)
 *                 })
 *                 .finally(function() {
 *                     resolve(ms)
 *                 })
 *
 *         })
 *     }
 *     console.log('test2')
 *     let r2 = await test2()
 *     console.log(JSON.stringify(r2))
 *     // test2
 *     // cb { mode: 'before', data: [Arguments] { '0': 't1', '1': 12.3 } }
 *     // cb { mode: 'afterThen', data: 'resolve: v1=t1, v2=12.3' }
 *     // t1 then [modify output]resolve: v1=t1, v2=12.3
 *     // ["resolve: v1=t1, v2=12.3","t1 then: [modify output]resolve: v1=t1, v2=12.3"]
 *
 *     async function test3() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             //使用reject
 *             let pm = function (v1, v2) {
 *                 return new Promise(function(resolve, reject) {
 *                     ms.push(`reject: v1=${v1}, v2=${v2}`)
 *                     reject(`reject: v1=${v1}, v2=${v2}`)
 *                 })
 *             }
 *
 *             //針對afterThen修改輸出, 但因使用reject故改不到
 *             let pmr = pmHook(pm, (msg) => {
 *                 console.log('cb', msg)
 *                 if (msg.mode === 'afterThen') {
 *                     //arguments有兩個輸入故得分開改
 *                     msg.data = '[modify output]' + msg.data
 *                     return msg.data
 *                 }
 *             })
 *
 *             pmr('t1', 12.3)
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + msg)
 *                 })
 *                 .finally(function() {
 *                     resolve(ms)
 *                 })
 *
 *         })
 *     }
 *     console.log('test3')
 *     let r3 = await test3()
 *     console.log(JSON.stringify(r3))
 *     // test3
 *     // cb { mode: 'before', data: [Arguments] { '0': 't1', '1': 12.3 } }
 *     // cb { mode: 'afterCatch', data: 'reject: v1=t1, v2=12.3' }
 *     // t1 catch reject: v1=t1, v2=12.3
 *     // ["reject: v1=t1, v2=12.3","t1 catch: reject: v1=t1, v2=12.3"]
 *
 *     async function test4() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             //使用reject
 *             let pm = function (v1, v2) {
 *                 return new Promise(function(resolve, reject) {
 *                     ms.push(`reject: v1=${v1}, v2=${v2}`)
 *                     reject(`reject: v1=${v1}, v2=${v2}`)
 *                 })
 *             }
 *
 *             //針對afterCatch修改輸出
 *             let pmr = pmHook(pm, (msg) => {
 *                 console.log('cb', msg)
 *                 if (msg.mode === 'afterCatch') {
 *                     //arguments有兩個輸入故得分開改
 *                     msg.data = '[modify output]' + msg.data
 *                     return msg.data
 *                 }
 *             })
 *
 *             pmr('t1', 12.3)
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + msg)
 *                 })
 *                 .finally(function() {
 *                     resolve(ms)
 *                 })
 *
 *         })
 *     }
 *     console.log('test4')
 *     let r4 = await test4()
 *     console.log(JSON.stringify(r4))
 *     // test4
 *     // cb { mode: 'before', data: [Arguments] { '0': 't1', '1': 12.3 } }
 *     // cb { mode: 'afterCatch', data: 'reject: v1=t1, v2=12.3' }
 *     // t1 catch [modify output]reject: v1=t1, v2=12.3
 *     // ["reject: v1=t1, v2=12.3","t1 catch: [modify output]reject: v1=t1, v2=12.3"]
 *
 *     async function test5() {
 *         return new Promise((resolve, reject) => {
 *             let ms = []
 *
 *             //使用resolve, 此函數無輸入
 *             let pm = function () {
 *                 return new Promise(function(resolve, reject) {
 *                     ms.push(`resolve`)
 *                     resolve(`resolve`)
 *                 })
 *             }
 *
 *             //針對afterThen修改輸出
 *             let pmr = pmHook(pm, (msg) => {
 *                 console.log('cb', msg)
 *                 if (msg.mode === 'afterThen') {
 *                     //arguments有兩個輸入故得分開改
 *                     msg.data = '[modify output]' + msg.data
 *                     return msg.data
 *                 }
 *             })
 *
 *             pmr()
 *                 .then(function(msg) {
 *                     console.log('t1 then', msg)
 *                     ms.push('t1 then: ' + msg)
 *                 })
 *                 .catch(function(msg) {
 *                     console.log('t1 catch', msg)
 *                     ms.push('t1 catch: ' + msg)
 *                 })
 *                 .finally(function() {
 *                     resolve(ms)
 *                 })
 *
 *         })
 *     }
 *     console.log('test5')
 *     let r5 = await test5()
 *     console.log(JSON.stringify(r5))
 *     // test5
 *     // cb { mode: 'before', data: [Arguments] {} }
 *     // cb { mode: 'afterThen', data: 'resolve' }
 *     // t1 then [modify output]resolve
 *     // ["resolve","t1 then: [modify output]resolve"]
 *
 * }
 * topAsync().catch(() => {})
 *
 */
function pmHook(fun, cb = () => {}) {

    //check, fun為必須參數(建立包裝函數者), 無效即同步拋錯而不回傳null; cb為選填, 非函數視為未給(K3)
    if (!isfun(fun)) {
        throw new Error('invalid fun: must be a function')
    }
    if (!isfun(cb)) {
        cb = () => {}
    }

    function getData(newData, oriData) {
        let r
        if (!isnull(newData) && !isundefined(newData)) {
            r = get(newData, 'data', null)
            if (r) {
                return r //若回傳是包成原始物件格式, 則取出data才回傳
            }
            return newData //若回傳是有效的新數據, 直接回傳
        }
        return oriData //若回傳為無效數據, 則回傳原始數據
    }

    return function() {
        let r

        //pm
        let pm = genPm()

        //arg
        let arg = arguments

        //以原生Promise承接: before之cb拋錯、fun同步拋錯皆轉為reject(交afterCatch之cb), fun回傳一般值轉為resolve
        new Promise((resolve) => {

            //callback before
            let input = cb({
                mode: 'before',
                data: arg,
            })

            //check
            if (isnull(input) || isundefined(input)) {
                input = arg
            }
            else if (input !== arg && isNativePm(input)) {
                //before之cb回傳原生Promise(async函數): 其拒絕視同cb拋錯(交afterCatch之cb, 不留未處理之拒絕); 履行時維持原行為(Promise不可迭代, 展開即拋)
                resolve(PM_THEN.call(input, () => fun(...input)))
                return
            }

            //call fun with input
            resolve(fun(...input))

        })
            .then((output) => {
                r = cb({
                    mode: 'afterThen',
                    data: output,
                })
                output = getData(r, output) //cb回傳Promise者由pm.resolve承接(履行與拒絕皆隨之)
                if (output !== r) {
                    pmMarkHandled(r) //getData取其data或原值而捨棄cb之回傳時, 其拒絕不留未處理
                }
                pm.resolve(output)
            })
            .catch((output) => {
                //afterCatch之cb拋錯時以該錯誤reject, 不得使本回呼拋錯(否則pm永不settle且產生未處理之rejection)
                let ori = output
                let returned = false
                try {
                    r = cb({
                        mode: 'afterCatch',
                        data: output,
                    })
                    output = getData(r, output)
                    returned = true
                    if (output !== r) {
                        pmMarkHandled(r)
                    }
                }
                catch (err) {
                    output = err
                    pmMarkHandled(err) //cb拋出Promise者照舊以該物件reject, 其拒絕不留未處理
                }
                //afterCatch之cb回傳原生Promise(async函數): pm.reject不採納Promise, 其拒絕會無人承接; 故待其落定, 被reject者以該拒絕值reject(同cb拋錯), 履行者照原行為以該值reject; cb拋出者不在此列
                if (returned && output !== ori) {
                    let next = output
                    if (pmOnSettled(next, () => pm.reject(next), (err) => pm.reject(err))) {
                        return
                    }
                }
                pm.reject(output)
            })

        // //pxy
        // let pxy = new Proxy(fun(input), {
        //     get(target, prop, receiver) {
        //         //console.log('target=', target, ', prop=', prop, ', receiver=', receiver)
        //         let value = Reflect.get(...arguments)
        //         target
        //             .then((output) => {
        //                 cb({
        //                     mode: 'afterThen',
        //                     data: output,
        //                 })
        //             })
        //             .catch((output) => {
        //                 cb({
        //                     mode: 'afterCatch',
        //                     data: output,
        //                 })
        //             })
        //         return typeof value === 'function' ? value.bind(target) : value
        //     }
        // })

        return pm
    }
}


export default pmHook
