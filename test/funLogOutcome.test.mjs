import assert from 'assert/strict'
import getOptReader from '../src/getOptReader.mjs'
import isenum from '../src/isenum.mjs'
import iseint from '../src/iseint.mjs'
import arr2dt from '../src/arr2dt.mjs'
import getDiag from '../src/getDiag.mjs'
import genDiagFunLog from '../src/genDiagFunLog.mjs'


//opt.funLog之呼叫後不等結果(R-CALLBACK-01規則1): 於當下同步呼叫一次, 同步拋錯與其後之拒絕皆忽略(不成為未處理之拒絕), 只有then之物件(如延遲執行之查詢建構器)不呼叫其then


//OUTLETS, 各呼叫opt.funLog之出口: 名稱與使其呼叫一次funLog之函數(回傳本體之結果)
let OUTLETS = [
    ['getOptReader: an unexpected value', (funLog) => getOptReader('t', { k: 5, debug: true, funLog })('k', 'def', (v) => v === 'a', 'the text a', `'def'`)],
    ['getOptReader: an unknown key', (funLog) => getOptReader('t', { zz: 5, debug: true, funLog }, { known: ['k'] }).opt],
    ['getOptReader: rd.warn', (funLog) => {
        let rd = getOptReader('t', { debug: true, funLog })
        rd.warn('k', 'a text')
        return rd.opt
    }],
    ['isenum: an unexpected limit', (funLog) => isenum(5, { min: 'abc', debug: true, funLog })],
    ['iseint: an unexpected limit', (funLog) => iseint(5, { min: 'abc', debug: true, funLog })],
    ['arr2dt: rows of another length', (funLog) => JSON.stringify(arr2dt(['a', 'b'], [1], { debug: true, funLog }))],
    ['getDiag', (funLog) => getDiag({ funLog })('label', { n: 1 })],
    ['genDiagFunLog', (funLog) => genDiagFunLog(funLog).funLog('label', { n: 1 })],
]

//THEN_ONLY, 只有then之物件: then被呼叫即計數
let thenOnly = (st) => ({
    then(resolve) {
        st.thens++
        resolve('rows')
    },
})

//OUTCOMES, funLog之各種結果: 名稱、依計數物件st產生funLog之函數
let OUTCOMES = [
    ['returns nothing', () => () => {}],
    ['returns a number', () => () => 5],
    ['returns null', () => () => null],
    ['returns an object', () => () => ({ a: 1 })],
    ['throws', () => () => {
        throw new Error('sync-7')
    }],
    ['throws null', () => () => {
        throw null // eslint-disable-line no-throw-literal
    }],
    ['is async and succeeds', () => async () => 'ok'],
    ['is async and fails', () => async () => {
        throw new Error('async-7')
    }],
    ['returns a promise that is rejected later', () => () => new Promise((resolve, reject) => setTimeout(() => reject(new Error('later-7')), 5))],
    ['returns a promise rejected with null', () => () => Promise.reject(null)], // eslint-disable-line prefer-promise-reject-errors
    ['returns an object that has only then', (st) => () => thenOnly(st)],
    ['returns an object whose then can not be read', () => () => Object.defineProperty({}, 'then', {
        get: () => {
            throw new Error('getter-7')
        },
    })],
    ['returns a revoked proxy', () => () => {
        let r = Proxy.revocable({}, {})
        r.revoke()
        return r.proxy
    }],
]

describe(`opt.funLog: called without waiting for its result (R-CALLBACK-01)`, function() {

    let un = []
    let onUn = (err) => un.push(err)
    before(() => process.on('unhandledRejection', onUn))
    after(() => process.removeListener('unhandledRejection', onUn))

    //settle, 等延後之拒絕(5毫秒)發生, 且未處理之拒絕之通知(於微任務清空後)已送出
    let settle = () => new Promise((resolve) => setTimeout(() => setImmediate(() => setImmediate(resolve)), 20))

    for (let [nameOut, call] of OUTLETS) {
        for (let [nameRes, mk] of OUTCOMES) {
            it(`${nameOut}: opt.funLog ${nameRes}`, async function() {
                getOptReader.resetWarned()
                let base = call(() => {})
                getOptReader.resetWarned()
                un.length = 0
                let st = { thens: 0, calls: 0 }
                let inCall = false
                let syncCalls = 0
                let inner = mk(st)
                let funLog = (...a) => {
                    st.calls++
                    syncCalls += inCall ? 1 : 0
                    return inner(...a)
                }
                inCall = true
                let r = call(funLog)
                inCall = false
                //本體之結果不受出口影響, 出口於當下同步呼叫恰一次
                assert.deepEqual([r, st.calls, syncCalls], [base, 1, 1])
                await settle()
                //不呼叫只有then之物件之then, 拒絕不成為未處理之拒絕
                assert.deepEqual([st.thens, un.length], [0, 0])
            })
        }
    }

    it(`a rejection that nobody handles is seen by this test (control)`, async function() {
        un.length = 0
        Promise.reject(new Error('control-7'))
        await settle()
        assert.deepEqual([...new Set(un.map((e) => e.message))], ['control-7']) //mocha之處理函數會再發出一次, 故不計次數
    })

    it(`an object that has only then is started by await (control)`, async function() {
        let st = { thens: 0 }
        assert.deepEqual([await thenOnly(st), st.thens], ['rows', 1])
    })

})
