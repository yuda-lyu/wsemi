import assert from 'assert/strict'
import j2o from '../src/j2o.mjs'
import j2oBase from '../src/_j2oBase.mjs'
import isJsonNodesOver from '../src/_isJsonNodesOver.mjs'
import isJsonTextNodesOver from '../src/_isJsonTextNodesOver.mjs'


//j2o之opt.maxNodes: 於JSON.parse之前以元素數(字串以外之「{」「[」「,」之個數)拒收文字
//  為保護用之上限, 屬安全相關opt(規格〈輸入參數之檢測機制〉§11, R-SEC-OPT-02): 給了而無效即失敗, 不當成不限制
describe(`j2o opt.maxNodes`, function() {

    let S = { returnWithStateAndMsg: true }
    let msgOver = 'invalid v: must not have more than opt.maxNodes elements'
    let msgInv = 'invalid opt.maxNodes: must be a positive integer'
    let msgStr = 'invalid v: must be a non-empty string'
    let msgJson = 'invalid v: must be a valid JSON text'

    //fails, 狀態模式回{ state: 'error', msg }, 預設模式回{}
    let fails = (v, opt, msg, lab) => {
        assert.deepEqual(j2o(v, { ...S, ...opt }), { state: 'error', msg }, lab)
        assert.deepEqual(j2o(v, opt), {}, lab)
    }

    //nodesOf, 與被測者不同之算法計元素數: 以正規式去除全部JSON字串後, 計其餘文字之「{」「[」「,」
    let nodesOf = (json) => (json.replace(/"(?:[^"\\]|\\.)*"/gs, '').match(/[{[,]/g) || []).length

    //parsed, 記錄執行f期間JSON.parse收到之文字
    let parsed = (f) => {
        let calls = []
        let orig = JSON.parse
        JSON.parse = (s, ...args) => {
            calls.push(s)
            return orig(s, ...args)
        }
        try {
            return { r: f(), calls }
        }
        finally {
            JSON.parse = orig
        }
    }

    //行為表: 正整數或其數字字串, 未超過者照常解析, 超過者於解析之前失敗
    let datas = [
        ['an object with one key', { a: 1 }],
        ['an array', [1, 2, 3]],
        ['nested objects and arrays', { a: [1, { b: [] }, [[2]]], c: { d: {}, e: null } }],
        ['strings that contain { [ and ,', { 'k{[,': '{[,{[,', 'b': [',', '[', '{', '"'] }],
        ['strings with escaped quotes', { 'a': 'x","y', 'b': '"', 'c': '","{[', 'k",': '{"a":[1,2]}' }],
        ['strings that end with backslashes', { a: '\\', b: ['\\\\', '\\"', ',\\'], c: '\\",{' }],
        ['control characters and escapes', ['\n\t\u{0000},', '\u{2028}[', '\\u0022,']],
        ['multi-byte characters', { 中文: '，｛［測試', b: ['🙂,', '\u{FEFF}{'] }],
        ['a string longer than 32 characters', [`${'a'.repeat(50)}",,,${'b'.repeat(50)}`, 1]],
    ]
    for (let [lab, data] of datas) {
        it(`${lab}: exactly the limit gives the same result as without the limit, one less fails`, function() {
            for (let json of [JSON.stringify(data), JSON.stringify(data, null, 2)]) {
                let n = nodesOf(json)
                assert.ok(n >= 1)
                assert.deepEqual(j2o(json), data)
                assert.deepEqual(j2o(json, { maxNodes: n }), data)
                assert.deepEqual(j2o(json, { ...S, maxNodes: n }), { state: 'success', msg: data })
                if (n > 1) {
                    fails(json, { maxNodes: n - 1 }, msgOver)
                }
            }
        })
    }

    it(`over the limit: the text is never passed to JSON.parse`, function() {
        let { r, calls } = parsed(() => j2o('[1,2,3]', { ...S, maxNodes: 2 }))
        assert.deepEqual(r, { state: 'error', msg: msgOver })
        assert.deepEqual(calls, [])
        assert.deepEqual(parsed(() => j2o('[1,2,3]', { maxNodes: 3 })).calls, ['[1,2,3]']) //對照: 未超過者經同一替身
    })

    it(`over the limit takes precedence over a text that is not valid JSON; within the limit the existing message is kept`, function() {
        fails('[1,2,3', { maxNodes: 2 }, msgOver)
        fails('[1,2,3', { maxNodes: 3 }, msgJson)
    })

    for (let v of [undefined, null]) {
        it(`maxNodes ${v}: no limit`, function() {
            let data = new Array(5000).fill(0)
            assert.deepEqual(j2o(JSON.stringify(data), { maxNodes: v }), data)
            assert.deepEqual(j2o(JSON.stringify(data), { ...S, maxNodes: v }), { state: 'success', msg: data })
        })
    }
    it(`maxNodes absent, or opt absent: no limit`, function() {
        let data = new Array(5000).fill(0)
        let json = JSON.stringify(data)
        for (let o of [undefined, null, {}, 5, 'abc', []]) {
            assert.deepEqual(j2o(json, o), data)
        }
        assert.deepEqual(j2o(json, S), { state: 'success', msg: data })
        assert.deepEqual(j2o(json), data)
    })

    //廣義整數: 數字與數字字串, 轉換後使用
    for (let v of [3, '3', ' 3 ', '3.0', '3e0']) {
        it(`maxNodes ${JSON.stringify(v)}: used as 3`, function() {
            assert.deepEqual(j2o('[1,2,3]', { maxNodes: v }), [1, 2, 3])
            fails('[1,2,3,4]', { maxNodes: v }, msgOver)
        })
    }

    let invalids = [
        ['0', 0], ['-0', -0], ['-1', -1], ['1.5', 1.5], ['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity], ['2 ** 53', 2 ** 53],
        [`''`, ''], [`'abc'`, 'abc'], [`'0'`, '0'], [`'-3'`, '-3'], [`'1.5'`, '1.5'], [`'Infinity'`, 'Infinity'],
        ['true', true], ['false', false], ['{}', {}], ['[5]', [5]], ['new Number(5)', new Number(5)], ['5n', 5n], ['a function', () => 5], ['a symbol', Symbol('5')], // eslint-disable-line no-new-wrappers
    ]
    for (let [lab, v] of invalids) {
        it(`maxNodes ${lab}: fails before JSON.parse, never taken as no limit`, function() {
            let { calls } = parsed(() => fails('{"a":1}', { maxNodes: v }, msgInv))
            assert.deepEqual(calls, [])
        })
    }

    it(`a getter of maxNodes that throws is invalid, not no limit; the thrown text is not in the message`, function() {
        let n = 0
        let mk = (o) => Object.defineProperty({ ...o }, 'maxNodes', {
            get() {
                n++
                throw new Error('secret')
            },
        })
        assert.deepEqual(j2o('[1,2,3]', mk(S)), { state: 'error', msg: msgInv })
        assert.deepEqual(j2o('[1,2,3]', mk({})), {})
        assert.equal(n, 2)
    })

    it(`maxNodes is read once per call`, function() {
        let n = 0
        let opt = Object.defineProperty({ ...S }, 'maxNodes', {
            get() {
                n++
                return n === 1 ? 2 : undefined
            },
        })
        assert.deepEqual(j2o('[1,2,3]', opt), { state: 'error', msg: msgOver })
        assert.equal(n, 1)
    })

    it(`an opt that is a revoked Proxy, or that throws when asked whether it has maxNodes, is treated as not given`, function() {
        let boom = () => {
            throw new Error('boom')
        }
        let { proxy, revoke } = Proxy.revocable({ maxNodes: 2 }, {})
        revoke()
        for (let o of [proxy, new Proxy({ maxNodes: 2 }, { getOwnPropertyDescriptor: boom }), new Proxy([], { has: boom })]) {
            assert.deepEqual(j2o('[1,2,3]', o), [1, 2, 3])
        }
    })

    it(`maxNodes from a polluted Object.prototype is not used for a plain or absent opt`, function() {
        for (let o of [undefined, null, {}, S]) {
            Object.prototype.maxNodes = 1 // eslint-disable-line no-extend-native
            let r
            try {
                r = j2o('[1,2,3]', o)
            }
            finally {
                delete Object.prototype.maxNodes
            }
            assert.deepEqual(r, o === S ? { state: 'success', msg: [1, 2, 3] } : [1, 2, 3])
        }
    })

    //v為空字串或非字串: 維持既有訊息, 先於maxNodes
    it(`v that is not a non-empty string is reported before an invalid maxNodes and before the count`, function() {
        for (let v of ['', undefined, null, 5, {}, ['[1,2,3]'], new String('[1,2,3]')]) { // eslint-disable-line no-new-wrappers
            fails(v, { maxNodes: 0 }, msgStr)
            fails(v, { maxNodes: 1 }, msgStr)
        }
    })

    //診斷出口: 超過上限與上限無效皆不經之(同u8arr2obj); 解析失敗照舊
    it(`neither an exceeded nor an invalid limit goes to opt.funLog; a parse failure still does`, function() {
        let calls = []
        let funLog = (label) => calls.push(label)
        fails('[1,2,3]', { maxNodes: 2, funLog, logDetail: true }, msgOver)
        fails('[1,2,3]', { maxNodes: 0, funLog, logDetail: true }, msgInv)
        assert.deepEqual(calls, [])
        assert.deepEqual(j2o('[1,2', { ...S, maxNodes: 9, funLog }), { state: 'error', msg: msgJson })
        assert.deepEqual(calls, ['[wsemi j2o] can not parse'])
    })

    //內部呼叫端直接用本體: 不讀maxNodes
    it(`the internal base function does not read maxNodes`, function() {
        assert.deepEqual(j2oBase('[1,2,3]', { maxNodes: 1 }), [1, 2, 3])
        assert.deepEqual(j2oBase('[1,2,3]', { ...S, maxNodes: 0 }), { state: 'success', msg: [1, 2, 3] })
    })

    //掃描函數本身: 只計字串以外者, 未合法之文字亦不拋錯
    let scans = [
        ['5', 0], ['"a,b"', 0], ['[]', 1], ['[1,2]', 2], ['{"a":1,"b":[1,2]}', 4],
        [`"${'a'.repeat(40)}\\",,,,,b",1,2]`, 2], [`["${'a'.repeat(40)}\\\\",1]`, 2], [`["${'a'.repeat(33)}\\\\\\",,,${'b'.repeat(40)}",1]`, 2], [`"${','.repeat(100)}`, 0], //長字串(逾32字元者以另一途徑找結尾之引號): 含跳脫之引號、結尾為反斜線、連續反斜線後之跳脫引號、未結束
        ['"\\"",', 1], ['"\\\\",', 1], ['"\\\\\\"",[', 2], ['"\\u0022,",', 1], ['"abc', 0], ['"abc\\', 0], [']},{', 2],
    ]
    for (let [s, n] of scans) {
        it(`scan of ${JSON.stringify(s)}: ${n}`, function() {
            assert.equal(isJsonTextNodesOver(s, n), false)
            if (n > 0) {
                assert.equal(isJsonTextNodesOver(s, n - 1), true)
            }
        })
    }

    //ref, 參考實作: 逐字元狀態機, 不分字串長短
    let ref = (s) => {
        let n = 0
        let inStr = false
        for (let i = 0; i < s.length; i++) {
            let c = s[i]
            if (inStr && c === '\\') {
                i++
            }
            else if (c === '"') {
                inStr = !inStr
            }
            else if (!inStr && (c === ',' || c === '[' || c === '{')) {
                n++
            }
        }
        return n
    }
    it(`the scan counts the same as a state machine and as the byte version of u8arr2obj, for random texts with a fixed seed`, function() {
        let seed = 12345
        let rand = () => {
            seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
            return seed / 0x80000000
        }
        //others, 其他字元: 含2、3、4位元組之UTF-8字元, 及低位元組恰為「,」「"」「[」「\」「{」之碼位(只取低8位元之錯誤會誤計)
        let others = ['a', 'b', '1', ' ', ':', ']', '}', '\n', 'é', '中', '🙂', '\u{4E2C}', '\u{4E22}', '\u{4E5B}', '\u{4E5C}', '\u{4E7B}']
        let e = new TextEncoder()
        let bad = []
        let nLong = 0
        for (let t = 0; t < 20000; t++) {
            //引號之密度分三種: 較疏者字串多逾32字元
            let pq = [0.02, 0.1, 0.3][t % 3]
            let s = Array.from({ length: Math.floor(rand() * 160) }, () => {
                let r = rand()
                return r < pq ? '"' : r < pq + 0.15 ? '\\' : r < pq + 0.4 ? [',', '[', '{'][Math.floor(rand() * 3)] : others[Math.floor(rand() * others.length)]
            }).join('')
            let n = ref(s)
            if (/"[^"]{33,}/.test(s)) {
                nLong++
            }
            let u8a = e.encode(s)
            for (let max of [n, n - 1, Math.floor(n / 2)]) {
                if (max >= 0 && (isJsonTextNodesOver(s, max) !== (n > max) || isJsonNodesOver(u8a, max) !== (n > max))) {
                    bad.push([s, max])
                }
            }
        }
        assert.deepEqual([bad.length, bad.slice(0, 3)], [0, []])
        assert.ok(nLong > 3000, String(nLong)) //前提: 長字串之途徑確有走到
    })

})
