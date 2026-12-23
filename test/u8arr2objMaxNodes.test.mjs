import assert from 'assert'
import u8arr2obj from '../src/u8arr2obj.mjs'
import obj2u8arr from '../src/obj2u8arr.mjs'
import bufWriteDbl from '../src/bufWriteDbl.mjs'
import isJsonNodesOver from '../src/_isJsonNodesOver.mjs'


//u8arr2obj之opt.maxNodes: 於JSON.parse之前以元素數(主區塊與分塊資訊區之JSON文字中, 字串以外之「{」「[」「,」之個數)拒收封包
//  為保護用之上限, 屬安全相關opt(規格〈輸入參數之檢測機制〉§11, R-SEC-OPT-01): 給了而無效即拒絕, 不當成不限制
describe(`u8arr2obj opt.maxNodes`, function() {

    let S = { returnWithStateAndMsg: true }
    let msgOver = 'invalid u8a: must not have more than opt.maxNodes elements'
    let msgInv = 'invalid opt.maxNodes: must be a positive integer'

    //fails, 狀態模式回{ state: 'error', msg }, 預設模式回{}
    let fails = (u8a, opt, msg, lab) => {
        assert.strict.deepStrictEqual(u8arr2obj(u8a, { ...S, ...opt }), { state: 'error', msg }, lab)
        assert.strict.deepStrictEqual(u8arr2obj(u8a, opt), {}, lab)
    }

    //nodesOf, 與被測者不同之算法計元素數: 以正規式去除全部JSON字串後, 計其餘文字之「{」「[」「,」
    let nodesOf = (json) => (json.replace(/"(?:[^"\\]|\\.)*"/gs, '').match(/[{[,]/g) || []).length

    //mkPacket, 以分塊資訊文字與主區塊文字組成封包(8位元組之標頭長度、分塊資訊、主區塊、二進位段)
    let mkPacket = (header, main, ...bins) => {
        let e = new TextEncoder()
        let head = new Uint8Array(8)
        assert.strict.strictEqual(bufWriteDbl(e.encode(header).length, head), true)
        return new Uint8Array(Buffer.concat([head, e.encode(header), e.encode(main), ...bins]))
    }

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

    //datas, 皆不含二進位: 分塊資訊為[主區塊長度], 元素數恆為1, 不影響主區塊之界線
    let datas = [
        ['an object with one key', { a: 1 }],
        ['an array', [1, 2, 3]],
        ['nested objects and arrays', { a: [1, { b: [] }, [[2]]], c: { d: {}, e: null } }],
        ['strings that contain { [ and ,', { 'k{[,': '{[,{[,', 'b': [',', '[', '{', '"'] }],
        ['strings with escaped quotes', { 'a': 'x","y', 'b': '"', 'c': '","{[', 'k",': '{"a":[1,2]}' }],
        ['strings that end with backslashes', { a: '\\', b: ['\\\\', '\\"', ',\\'], c: '\\",{' }],
        ['control characters and escapes', ['\n\t\u0000,', '\u2028[', '\\u0022,']],
        ['multi-byte characters', { 中文: '，｛［測試', b: ['🙂,', '\uFEFF{'] }],
    ]
    for (let [lab, data] of datas) {
        it(`${lab}: exactly the limit gives the same result as without the limit, one less fails`, function() {
            let json = JSON.stringify(data)
            let n = nodesOf(json)
            let u8a = obj2u8arr(data)
            assert.strict.ok(n >= 1)
            assert.strict.deepStrictEqual(u8arr2obj(u8a), data)
            assert.strict.deepStrictEqual(u8arr2obj(u8a, { maxNodes: n }), data)
            assert.strict.deepStrictEqual(u8arr2obj(u8a, { ...S, maxNodes: n }), { state: 'success', msg: data })
            if (n > 1) {
                fails(u8a, { maxNodes: n - 1 }, msgOver)
            }
        })
    }

    it(`over the limit in the main block: the main block is never passed to JSON.parse`, function() {
        let u8a = obj2u8arr([1, 2, 3])
        let { r, calls } = parsed(() => u8arr2obj(u8a, { ...S, maxNodes: 2 }))
        assert.strict.deepStrictEqual(r, { state: 'error', msg: msgOver })
        assert.strict.deepStrictEqual(calls, ['[7]']) //只解析分塊資訊(主區塊之位置取自它)
        assert.strict.deepStrictEqual(parsed(() => u8arr2obj(u8a, { maxNodes: 3 })).calls, ['[7]', '[1,2,3]']) //對照: 未超過者經同一替身
    })

    it(`over the limit in the chunk info: JSON.parse is not called at all`, function() {
        let u8a = mkPacket(`[${new Array(1001).fill(0).join(',')}]`, '{}') //分塊資訊之界線為上限加1(主區塊自己之長度)
        let { r, calls } = parsed(() => u8arr2obj(u8a, { ...S, maxNodes: 999 }))
        assert.strict.deepStrictEqual(r, { state: 'error', msg: msgOver })
        assert.strict.deepStrictEqual(calls, [])
        fails(u8a, { maxNodes: 1000 }, 'invalid u8a: must not have too many chunks for the main block') //對照: 未超過者照既有檢查
    })

    it(`a packet with several Uint8Array: the bytes of the binary parts are not counted, and the chunk info never fails a main block within the limit`, function() {
        let bin = new Uint8Array(500).fill(44) //「,」
        let data = { a: bin, b: [bin, bin], c: bin.slice(0, 3) }
        let u8a = obj2u8arr(data)
        //主區塊: {、[與3個逗號共5; 分塊資訊: [與4個逗號共5
        assert.strict.deepStrictEqual(u8arr2obj(u8a, { maxNodes: 5 }), data)
        fails(u8a, { maxNodes: 4 }, msgOver)
        //分塊資訊之數為二進位段數加1(主區塊之長度), 可比主區塊之元素數多1: 界線仍以主區塊之元素數為準
        for (let [v, n] of [[{ a: bin }, 1], [[bin, bin, bin], 3], [{ a: bin, b: bin }, 2], [[[bin], [bin]], 4]]) {
            let u = obj2u8arr(v)
            assert.strict.deepStrictEqual(u8arr2obj(u, { maxNodes: n }), v)
            if (n > 1) {
                fails(u, { maxNodes: n - 1 }, msgOver)
            }
        }
    })

    for (let v of [undefined, null]) {
        it(`maxNodes ${v}: no limit`, function() {
            let data = new Array(5000).fill(0)
            assert.strict.deepStrictEqual(u8arr2obj(obj2u8arr(data), { maxNodes: v }), data)
        })
    }

    //廣義整數: 數字與數字字串, 轉換後使用
    for (let v of [3, '3', ' 3 ', '3.0', '3e0', 3.0]) {
        it(`maxNodes ${JSON.stringify(v)}: used as 3`, function() {
            assert.strict.deepStrictEqual(u8arr2obj(obj2u8arr([1, 2, 3]), { maxNodes: v }), [1, 2, 3])
            fails(obj2u8arr([1, 2, 3, 4]), { maxNodes: v }, msgOver)
        })
    }

    let invalids = [
        ['0', 0], ['-0', -0], ['-1', -1], ['1.5', 1.5], ['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity], ['2 ** 53', 2 ** 53],
        [`''`, ''], [`'abc'`, 'abc'], [`'0'`, '0'], [`'1.5'`, '1.5'], [`'Infinity'`, 'Infinity'], [`'0x10'`, '0x10'],
        ['true', true], ['false', false], ['{}', {}], ['[5]', [5]], ['new Number(5)', new Number(5)], ['5n', 5n], ['a function', () => 5], ['a symbol', Symbol('5')], // eslint-disable-line no-new-wrappers
    ]
    for (let [lab, v] of invalids) {
        it(`maxNodes ${lab}: rejected before the packet is read, never taken as no limit`, function() {
            let { calls } = parsed(() => fails(obj2u8arr({ a: 1 }), { maxNodes: v }, msgInv))
            assert.strict.deepStrictEqual(calls, [])
        })
    }

    it(`an invalid u8a is reported before an invalid maxNodes`, function() {
        fails('abc', { maxNodes: 0 }, 'invalid u8a: must be a Uint8Array')
    })

    //讀取之方式(V4、V11): 每次呼叫只讀一次; 讀取拋錯為給了而無效
    it(`maxNodes is read once; a getter that throws is invalid, not no limit`, function() {
        let u8a = obj2u8arr([1, 2, 3])
        let n = 0
        let opt1 = Object.defineProperty({ ...S }, 'maxNodes', {
            get() {
                n++
                return n === 1 ? 2 : undefined
            },
        })
        assert.strict.deepStrictEqual(u8arr2obj(u8a, opt1), { state: 'error', msg: msgOver })
        assert.strict.strictEqual(n, 1)
        let opt2 = Object.defineProperty({ ...S }, 'maxNodes', {
            get() {
                throw new Error('boom')
            },
        })
        assert.strict.deepStrictEqual(u8arr2obj(u8a, opt2), { state: 'error', msg: msgInv })
    })

    it(`an opt that throws when it is asked whether it has maxNodes is treated as not given, as for the other keys`, function() {
        let u8a = obj2u8arr([1, 2, 3])
        let boom = () => {
            throw new Error('boom')
        }
        let { proxy, revoke } = Proxy.revocable({ maxNodes: 2 }, {})
        revoke()
        for (let o of [proxy, new Proxy({ maxNodes: 2 }, { getOwnPropertyDescriptor: boom }), new Proxy({ maxNodes: 2 }, { getPrototypeOf: boom, has: boom }), new Proxy([], { has: boom })]) {
            assert.strict.deepStrictEqual(u8arr2obj(u8a, o), [1, 2, 3])
        }
    })

    it(`maxNodes on an opt that is not a plain object still limits; one from a polluted Object.prototype is not used for a plain or absent opt`, function() {
        let u8a = obj2u8arr([1, 2, 3])
        class Opt {
            maxNodes = 2
        }
        assert.strict.deepStrictEqual(u8arr2obj(u8a, new Opt()), {})
        assert.strict.deepStrictEqual(u8arr2obj(u8a, Object.assign([], { maxNodes: 2 })), {})
        assert.strict.deepStrictEqual(u8arr2obj(u8a, Object.assign(() => {}, { maxNodes: 2 })), {})
        assert.strict.deepStrictEqual(u8arr2obj(u8a, Object.create({ maxNodes: 2 })), {})
        for (let o of [undefined, null, 5, 'abc', true, {}, S]) {
            Object.prototype.maxNodes = 1 // eslint-disable-line no-extend-native
            let r
            try {
                r = u8arr2obj(u8a, o)
            }
            finally {
                delete Object.prototype.maxNodes
            }
            assert.strict.deepStrictEqual(r, o === S ? { state: 'success', msg: [1, 2, 3] } : [1, 2, 3])
        }
    })

    //損毀封包之既有訊息不因給了上限而變
    let bads = [
        ['not a Uint8Array', NaN],
        ['shorter than the head', new Uint8Array([1, 2, 3])],
        ['a head length that is not an integer', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])],
        ['chunk info that is not JSON', mkPacket('abc', '{}')],
        ['chunk info that is not an array', mkPacket('{"length":3}', '{}')],
        ['chunk info that is empty', mkPacket('[]', '{}')],
        ['chunk info with a negative item', mkPacket('[-1]', '{}')],
        ['chunk info longer than the packet', mkPacket('[99]', '{}')],
        ['a main block that is not JSON', mkPacket('[2]', '{{')],
        ['a main block that is an unclosed string', mkPacket('[3]', '",,')],
        ['a main block that ends with a backslash', mkPacket('[3]', '",\\')],
        ['a main block that is empty', mkPacket('[0]', '')],
        ['a binary index that does not exist', mkPacket('[32]', '{"a":"[BlazeForUint8Array]::7"} ')],
    ]
    for (let [lab, u8a] of bads) {
        it(`a corrupted packet (${lab}): the same result with a limit that is not exceeded`, function() {
            for (let o of [{}, S]) {
                let exp = u8arr2obj(u8a, o)
                assert.strict.deepStrictEqual(exp, o === S ? { state: 'error', msg: exp.msg } : {})
                assert.strict.deepStrictEqual(u8arr2obj(u8a, { ...o, maxNodes: 100 }), exp)
            }
        })
    }

    //掃描函數本身: 只計字串以外者, 未合法之文字亦不拋錯
    let scans = [
        ['', 0], ['5', 0], ['"a,b"', 0], ['[]', 1], ['[1,2]', 2], ['{"a":1,"b":[1,2]}', 4],
        [`"${'a'.repeat(40)}\\",,,,,b",1,2]`, 2], [`["${'a'.repeat(40)}\\\\",1]`, 2], [`["${'a'.repeat(33)}\\\\\\",,,${'b'.repeat(40)}",1]`, 2], [`"${','.repeat(100)}`, 0], //長字串(逾32位元組者以另一途徑找結尾之引號): 含跳脫之引號、結尾為反斜線、連續反斜線後之跳脫引號、未結束
        ['"\\"",', 1], ['"\\\\",', 1], ['"\\\\\\"",[', 2], ['"\\u0022,",', 1], ['"abc', 0], ['"abc\\', 0], [']},{', 2],
    ]
    for (let [s, n] of scans) {
        it(`scan of ${JSON.stringify(s)}: ${n}`, function() {
            let u8a = new TextEncoder().encode(s)
            assert.strict.strictEqual(isJsonNodesOver(u8a, n), false)
            if (n > 0) {
                assert.strict.strictEqual(isJsonNodesOver(u8a, n - 1), true)
            }
        })
    }

    //ref, 參考實作: 逐位元組狀態機, 不分字串長短
    let ref = (u) => {
        let n = 0
        let inStr = false
        for (let i = 0; i < u.length; i++) {
            let c = u[i]
            if (inStr && c === 92) {
                i++
            }
            else if (c === 34) {
                inStr = !inStr
            }
            else if (!inStr && (c === 44 || c === 91 || c === 123)) {
                n++
            }
        }
        return n
    }
    it(`the scan counts the same as a state machine that looks at every byte, for random bytes with a fixed seed`, function() {
        let seed = 12345
        let rand = () => {
            seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
            return seed / 0x80000000
        }
        let bad = []
        let nLong = 0
        for (let t = 0; t < 30000; t++) {
            //引號之密度分三種: 較疏者字串多逾32位元組
            let pq = [0.02, 0.1, 0.3][t % 3]
            let u = Uint8Array.from({ length: Math.floor(rand() * 160) }, () => {
                let r = rand()
                return r < pq ? 34 : r < pq + 0.15 ? 92 : r < pq + 0.4 ? [44, 91, 123][Math.floor(rand() * 3)] : 97 + Math.floor(rand() * 20)
            })
            let n = ref(u)
            if (/"[^"]{33,}/.test(Buffer.from(u).toString('latin1'))) {
                nLong++
            }
            if (isJsonNodesOver(u, n) !== false || (n > 0 && isJsonNodesOver(u, n - 1) !== true)) {
                bad.push(Buffer.from(u).toString('latin1'))
            }
        }
        assert.strict.deepStrictEqual(bad, [])
        assert.strict.ok(nLong > 5000, String(nLong)) //前提: 長字串之途徑確有走到
    })

})
