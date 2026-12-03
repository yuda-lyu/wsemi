import assert from 'assert'
import isfun from '../src/isfun.mjs'
import pmHook from '../src/pmHook.mjs'
import pmKeyMutex from '../src/pmKeyMutex.mjs'
import pmMap from '../src/pmMap.mjs'
import pmSeries from '../src/pmSeries.mjs'
import pmChain from '../src/pmChain.mjs'
import pmConvertResolve from '../src/pmConvertResolve.mjs'
import pmQueue from '../src/pmQueue.mjs'
import waitFun from '../src/waitFun.mjs'
import cacheBd from '../src/cacheBd.mjs'
import setTimeoutHp from '../src/setTimeoutHp.mjs'
import { callableOddValues } from './tools/caseKit.mjs'


//第836項(主控裁甲): isfun改以typeof判定後, async generator函數與已撤銷之函數Proxy為函數(第836項前之isfun為false或判定拋錯而視為非函數);
//以isfun判函數參數之各函數(dspec §11 W-15甲之①②③三類)隨之: 不再以'invalid fun'拒收或視為未給, 而是當成函數呼叫,
//async generator函數之回傳值(AsyncGenerator物件, 非Promise)依一般回傳值處置, 已撤銷之函數Proxy於呼叫時拋TypeError而依該函數之呼叫錯誤處置.
//各案修前(lodash版isfun)皆紅: 修前①同步拋'invalid fun'、②以'invalid fn'拒絕、③略過或原樣傳出.


let isAsyncGenObj = (v) => v !== null && typeof v === 'object' && Object.prototype.toString.call(v) === '[object AsyncGenerator]'
let isRevokedErr = (e) => e instanceof TypeError && String(e.message).includes('revoked')

//callPm, 直接呼叫(不經Promise.then包住), 斷言呼叫當下不同步拋錯且回傳Promise, 再回傳該Promise(ws836外審sol #14: 區分同步外拋與回傳Promise後reject)
let callPm = (label, fn) => {
    let p = null
    let threw = false
    try {
        p = fn()
    }
    catch (err) {
        threw = true
    }
    assert.ok(!threw, `${label}: must not throw synchronously`)
    assert.ok(p !== null && typeof p === 'object' && typeof p.then === 'function', `${label}: must return a Promise`)
    return p
}


describe(`isfun 為true之可呼叫值(第836項): async generator函數、已撤銷之函數Proxy`, function() {

    it(`前提: 兩值皆為isfun之true`, function() {
        for (let [k, v] of callableOddValues()) {
            assert.strict.deepStrictEqual([k, isfun(v)], [k, true])
        }
    })

    it(`W-15甲①建立物件之參數(pmHook之fun): 不再同步拋'invalid fun', 照常包裝; 呼叫時async generator回傳其物件、已撤銷者以TypeError reject`, async function() {
        let [[, ag], [, rv]] = callableOddValues()
        let f1 = pmHook(ag)
        let f2 = pmHook(rv)
        assert.strict.deepStrictEqual([typeof f1, typeof f2], ['function', 'function'])
        let r1 = await callPm('pmHook(asyncGen)', f1).then((v) => ({ s: 'resolve', ag: isAsyncGenObj(v) }), (e) => ({ s: 'reject', e: String(e) }))
        let r2 = await callPm('pmHook(revoked)', f2).then(() => ({ s: 'resolve' }), (e) => ({ s: 'reject', revoked: isRevokedErr(e) }))
        assert.strict.deepStrictEqual([r1, r2], [{ s: 'resolve', ag: true }, { s: 'reject', revoked: true }])
    })

    it(`W-15甲①pmConvertResolve之fn: 不再同步拋'invalid fn', 照常建立; 已撤銷者呼叫時之TypeError轉為resolve之{ state: 'error' }(不同步外拋)`, async function() {
        let [[, ag], [, rv]] = callableOddValues()
        let g1 = pmConvertResolve(ag)
        let g2 = pmConvertResolve(rv)
        assert.strict.deepStrictEqual([typeof g1, typeof g2], ['function', 'function'])
        //JSDoc pmConvertResolve「只會resolve物件資料…error之msg為拋出值」: async generator之回傳物件為success之msg, 已撤銷者之TypeError為error之msg
        let r1 = await callPm('pmConvertResolve(asyncGen)', g1)
        let r2 = await callPm('pmConvertResolve(revoked)', g2).then((v) => ({ s: 'resolve', state: v.state, revoked: isRevokedErr(v.msg) }), (e) => ({ s: 'reject', e: String(e) }))
        assert.strict.deepStrictEqual([r1.state, isAsyncGenObj(r1.msg), r2], ['success', true, { s: 'resolve', state: 'error', revoked: true }])
    })

    it(`W-15甲②執行期提交之工作(pmKeyMutex之fn): 不再以'invalid fn'拒絕; async generator之回傳物件為結果, 已撤銷者以呼叫之TypeError reject`, async function() {
        let [[, ag], [, rv]] = callableOddValues()
        let mx = pmKeyMutex()
        let r1 = await mx('K', ag).then((v) => ({ s: 'resolve', ag: isAsyncGenObj(v) }), (e) => ({ s: 'reject', e: String(e) }))
        let r2 = await mx('K', rv).then(() => ({ s: 'resolve' }), (e) => ({ s: 'reject', revoked: isRevokedErr(e), notFixed: e !== 'invalid fn: must be a function' }))
        assert.strict.deepStrictEqual([r1, r2], [{ s: 'resolve', ag: true }, { s: 'reject', revoked: true, notFixed: true }])
        //其後之工作照常
        assert.strict.deepStrictEqual(await mx('K', async () => 'ok'), 'ok')
    })

    it(`W-15甲③清單處理之fun(pmMap、pmSeries): 不再視為未給(原樣傳出rs之元素), 改為呼叫; async generator之結果為其物件、已撤銷者使整體reject`, async function() {
        let [[, ag], [, rv]] = callableOddValues()
        for (let [nm, run] of [['pmMap', (f) => pmMap([1, 2], f, 0)], ['pmSeries', (f) => pmSeries([1, 2], f)]]) {
            let r1 = await callPm(`${nm}(asyncGen)`, () => run(ag)).then((v) => ({ s: 'resolve', ag: Array.isArray(v) && v.length === 2 && v.every(isAsyncGenObj) }), (e) => ({ s: 'reject', e: String(e) }))
            let r2 = await callPm(`${nm}(revoked)`, () => run(rv)).then((v) => ({ s: 'resolve', v }), (e) => ({ s: 'reject', revoked: isRevokedErr(e) }))
            assert.strict.deepStrictEqual([nm, r1, r2], [nm, { s: 'resolve', ag: true }, { s: 'reject', revoked: true }])
        }
    })

    it(`W-15甲①立即啟動之參數(setTimeoutHp、cacheBd之fun): 不再同步拋'invalid fun', 照常建立(setTimeoutHp回null、cacheBd回物件)`, async function() {
        for (let [k, v] of callableOddValues()) {
            let ret = 'not-called'
            let threw = null
            try {
                ret = setTimeoutHp(v, 1, { funLog: () => {} }) //到期調用之錯誤經診斷出口(funLog)而不外拋
            }
            catch (err) {
                threw = err
            }
            assert.strict.deepStrictEqual([k, threw, ret], [k, null, null])
            let cb = cacheBd(v)
            assert.strict.deepStrictEqual([k, typeof cb.get, typeof cb.getFromCache], [k, 'function', 'function'])
        }
        await new Promise((resolve) => setTimeout(resolve, 20)) //讓setTimeoutHp之計時器到期(其調用之錯誤由funLog收下), 不留計時器至他案
    })

    it(`W-15甲②執行期提交之工作(pmQueue之任務): 不再以'invalid fun'拒絕; async generator之回傳物件為結果, 已撤銷者以呼叫之TypeError reject, 其後之任務照常`, async function() {
        let [[, ag], [, rv]] = callableOddValues()
        let q = pmQueue(1)
        let r1 = await q(ag).then((v) => ({ s: 'resolve', ag: isAsyncGenObj(v) }), (e) => ({ s: 'reject', e: String(e) }))
        let r2 = await q(rv).then(() => ({ s: 'resolve' }), (e) => ({ s: 'reject', revoked: isRevokedErr(e) || (typeof e === 'string' && e.includes('revoked')), notFixed: e !== 'invalid fun: must be a function' }))
        let r3 = await q(async () => 'ok')
        assert.strict.deepStrictEqual([r1, r2, r3], [{ s: 'resolve', ag: true }, { s: 'reject', revoked: true, notFixed: true }, 'ok'])
    })

    it(`W-15甲②waitFun之fun: 不再以'invalid fun'拒絕; 已撤銷者呼叫即拋而reject(不懸置), async generator之回傳值不為true而持續輪詢至attemptNum`, async function() {
        let [[, ag], [, rv]] = callableOddValues()
        let r1 = await waitFun(rv, { attemptNum: 2, timeInterval: 1 }).then(() => ({ s: 'resolve' }), (e) => ({ s: 'reject', notFixed: e !== 'invalid fun: must be a function' }))
        let r2 = await waitFun(ag, { attemptNum: 2, timeInterval: 1 }).then(() => ({ s: 'resolve' }), (e) => ({ s: 'reject', notFixed: e !== 'invalid fun: must be a function' }))
        assert.strict.deepStrictEqual([r1, r2], [{ s: 'reject', notFixed: true }, { s: 'reject', notFixed: true }])
    })

    it(`W-15甲③清單之元素(pmChain): 不再略過, 改為呼叫; async generator之回傳物件傳給下一個, 已撤銷者以呼叫之TypeError reject`, async function() {
        let [[, ag], [, rv]] = callableOddValues()
        let r1 = await pmChain([(x) => x + 1, ag, (x) => isAsyncGenObj(x)], 4)
        let r2 = await pmChain([(x) => x + 1, rv, (x) => x * 10], 4).then((v) => ({ s: 'resolve', v }), (e) => ({ s: 'reject', revoked: isRevokedErr(e) }))
        assert.strict.deepStrictEqual([r1, r2], [true, { s: 'reject', revoked: true }])
    })

})
