//opt.useSync(同步與非同步模式之統一)之測試共用輔助(不帶.test., 不被runner抓取)
//  規格〈同步與非同步模式之統一〉S2、S4、S5: 同一組輸入跑兩種模式, 成功之值相同, 失敗之訊息相同(同步拋出Error之message等於非同步reject之字串, 或等於其Error之message且code相同〔reject帶code之Error者, R-FS-STATEERR-01〕); 同步之回傳不是Promise, 非同步不同步拋錯
import assert from 'assert'


//isThenable, 是否為Promise或thenable
let isThenable = (v) => v !== null && (typeof v === 'object' || typeof v === 'function') && typeof v.then === 'function'


/**
 * 以同步模式呼叫並收納結果(不拋出): 回傳值不得是Promise
 *
 * @param {Function} call 輸入(useSync)=>結果之函數
 * @returns {Object} 回傳{ ok: true, value }或{ ok: false, err, message }
 */
let runSync = (call) => {
    let v
    try {
        v = call(true)
    }
    catch (err) {
        assert.strict.ok(err instanceof Error, 'sync mode must throw an Error')
        return { ok: false, err, message: err.message }
    }
    assert.strict.ok(!isThenable(v), 'sync mode must not return a Promise')
    return { ok: true, value: v }
}


/**
 * 以非同步模式(useSync為false)呼叫並收納結果: 不得同步拋錯, 須回傳Promise, reject之值須為字串(opt.errAllowed為true者亦可為Error)
 *
 * @param {Function} call 輸入(useSync)=>結果之函數
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.errAllowed=false] 輸入reject之值是否可為Error布林值，供狀態不合與系統錯誤以帶code之Error拒絕之函數，其形狀由各案以err斷言，預設false
 * @returns {Promise} 回傳Promise，resolve { ok: true, value }或{ ok: false, err, message }，err為reject之原值
 */
let runAsync = async (call, { errAllowed = false } = {}) => {
    let p
    try {
        p = call(false)
    }
    catch (err) {
        assert.fail(`async mode must not throw synchronously: ${err && err.message}`)
    }
    assert.strict.ok(p instanceof Promise, 'async mode must return a Promise')
    try {
        return { ok: true, value: await p }
    }
    catch (err) {
        if (errAllowed && err instanceof Error) {
            return { ok: false, err, message: err.message }
        }
        assert.strict.strictEqual(typeof err, 'string', 'async mode must reject with a string')
        return { ok: false, err, message: err }
    }
}


/**
 * 同一組輸入跑兩種模式並斷言S4(成功之值相同)與S5(失敗之訊息相同; 非同步之拒絕值為Error者code亦相同)
 *
 * @param {Function} call 輸入(useSync)=>結果之函數，須於內部依useSync組opt(見withMode)
 * @param {String} [label=''] 輸入失敗時之說明
 * @param {Object} [opt={}] 輸入設定物件，同runAsync，預設{}
 * @returns {Promise} 回傳Promise，resolve { sync, async }兩種模式之結果
 */
let both = async (call, label = '', opt = {}) => {
    let s = runSync(call)
    let a = await runAsync(call, opt)
    assert.strict.strictEqual(s.ok, a.ok, `${label} success/failure must agree: sync=${JSON.stringify(s.ok ? s.value : s.message)} async=${JSON.stringify(a.ok ? a.value : a.message)}`)
    if (s.ok) {
        assert.strict.deepStrictEqual(s.value, a.value, `${label} S4: the same value`)
    }
    else {
        assert.strict.strictEqual(s.message, a.message, `${label} S5: the same message`)
        if (a.err instanceof Error) {
            assert.strict.strictEqual(s.err.code, a.err.code, `${label} S5: the same code`)
        }
    }
    return { sync: s, async: a }
}


/**
 * 於opt加入useSync(false時不加此鍵，即預設)
 *
 * @param {Object} opt 輸入設定物件
 * @param {Boolean} useSync 輸入是否同步
 * @returns {Object} 回傳新設定物件
 */
let withMode = (opt, useSync) => (useSync ? { ...opt, useSync: true } : { ...opt })


/**
 * 觀察回調之記錄器
 *
 * @returns {Object} 回傳{ on, events, frozen }，on為onTrace用之函數，events為依序收到之事件(淺複本)，frozen為各事件是否為凍結物件(回調內之拋錯會被忽略，故不在回調內斷言)
 */
let recorder = () => {
    let events = []
    let frozen = []
    return {
        events,
        frozen,
        on: (e) => {
            frozen.push(Object.isFrozen(e))
            events.push({ ...e })
        },
    }
}


/**
 * 各種「非布林true」之useSync值(S2: 視為未給而取預設false，不得因而同步)
 */
let NOT_TRUE = [
    ['string true', 'true'],
    ['number 1', 1],
    ['null', null],
    ['undefined', undefined],
    ['string empty', ''],
    ['number 0', 0],
    ['false', false],
    ['object', {}],
    ['array', [true]],
    ['function', () => true],
    ['bigint', 1n],
    ['Boolean wrapper', new Boolean(true)], // eslint-disable-line no-new-wrappers
]


/**
 * 取得useSync以各種非布林true之形態給出之opt(含拋錯之getter)，皆應視為未給而取預設(非同步)；繼承而來之鍵(原型被汙染)另於各測試檔以Object.prototype.useSync驗(自訂原型之opt不是一般物件，整個opt會被視為未給，不在此列)
 *
 * @param {Object} base 輸入設定物件之其餘鍵
 * @returns {Array} 回傳[[說明, opt]]
 */
let hostileOpts = (base) => {
    let list = NOT_TRUE.map(([name, v]) => [`useSync is ${name}`, { ...base, useSync: v }])

    //讀取即拋錯之getter
    let o1 = { ...base }
    Object.defineProperty(o1, 'useSync', {
        enumerable: true,
        get() {
            throw new Error('getter boom')
        },
    })
    list.push(['useSync getter throws', o1])
    return list
}


export { isThenable, runSync, runAsync, both, withMode, recorder, NOT_TRUE, hostileOpts }
