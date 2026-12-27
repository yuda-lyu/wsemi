import assert from 'assert'
import util from 'util'
import maskDiagErr from '../src/maskDiagErr.mjs'
import getDiagSecrets from '../src/getDiagSecrets.mjs'
import corpus from '../src/_diagCases.mjs'
import diagSuite from './tools/diagSuite.mjs'
import { SHAPES, VIEWS } from './tools/diagItemShapes.mjs'


//maskDiagErr為對外錯誤值之憑證移除, 規則見sgud/rule/rulebook_diag.md之R-DIAG-01


describe(`maskDiagErr`, function() {

    it(`should return new Error('***') for a detectable Proxy without running traps`, function() {
        //設計§6.5第6條: Proxy回傳new Error('***'), 永不拋錯
        let n = 0
        let p = new Proxy(new Error('x'), {
            get() {
                n++
            },
            getOwnPropertyDescriptor() {
                n++
            },
            ownKeys() {
                n++
                return []
            }
        })
        let r = maskDiagErr(p, ['pw1234'])
        assert.strict.deepStrictEqual([r instanceof Error, r.message, n], [true, '***', 0])
    })

    it(`should treat accessor properties, Map and over-limit structures as needing a copy (fail-closed)`, function() {
        //設計§6.5第3條(X26、X57): 無法檢查者視為需處理
        let e1 = new Error('x')
        Object.defineProperty(e1, 'info', { get: () => 'pw1234', enumerable: true })
        let e2 = new Error('x')
        e2.m = new Map([['a', 'pw1234']])
        let e3 = new Error('x')
        let o = e3
        for (let i = 0; i < 10; i++) {
            o.next = {}
            o = o.next
        }
        let rs = [e1, e2, e3].map((e) => [e, maskDiagErr(e, ['pw1234'])])
        assert.strict.deepStrictEqual(rs.map(([a, b]) => a !== b), [true, true, true])
        assert.strict.deepStrictEqual(rs[0][1].info, '[Getter/Setter]')
        assert.strict.deepStrictEqual(rs[1][1].m.get('a'), '***')
    })

    it(`should keep primitives other than strings and functions as is`, function() {
        //設計§3.7第5條: 其他值原樣
        let f = () => 1
        assert.strict.deepStrictEqual([maskDiagErr(1, ['1234']), maskDiagErr(null), maskDiagErr(undefined), maskDiagErr(f)], [1, null, undefined, f])
    })

    it(`should map a cycle back to the copy, not to the original`, function() {
        //設計§6.5第5條: 副本之循環指向副本(不交出含憑證之原物件)
        let e = new Error('x pw1234')
        e.self = e
        let r = maskDiagErr(e, getDiagSecrets({ password: 'pw1234' }))
        assert.strict.deepStrictEqual([r !== e, r.self === r, r.message], [true, true, 'x ***'])
    })

    it(`should keep both own properties whose keys collide after masking (terra #11)`, function() {
        //設計§6.5: 副本逐一保留自有屬性; 遮罩後同名者以序號保留
        let e = Object.assign(new Error('x'), { aabc123: 1, axyz789: 2 })
        let r = maskDiagErr(e, ['abc123', 'xyz789'])
        assert.strict.deepStrictEqual([r['a***'], r['a***#2']], [1, 2])
    })

    it(`should recognize a Map or an Error whose prototype was changed to null (terra #14, util.types available)`, function() {
        //設計§6.1、§6.5: util可用時以內部槽位判定; Map視為需處理; 錯誤副本具[[ErrorData]]
        let m = Object.setPrototypeOf(new Map([['a', 'secret9']]), null)
        let e = Object.assign(new Error('x'), { data: m })
        let r = maskDiagErr(e, ['secret9'])
        assert.strict.deepStrictEqual([r !== e, r.data.get('a')], [true, '***'])
        let e2 = Object.setPrototypeOf(new Error('secret9'), null)
        let r2 = maskDiagErr(e2, ['secret9'])
        assert.strict.deepStrictEqual([util.types.isNativeError(r2), Object.getPrototypeOf(r2), r2.message], [true, null, '***'])
    })

    it(`should not hand out data inherited from a non-class prototype (terra #16)`, function() {
        //dspec D3: 對外值不含憑證; 資料物件作原型者不沿用
        let o = Object.create({ token: 'secret9' })
        o.message = 'secret9'
        let r = maskDiagErr(o, ['secret9'])
        assert.strict.deepStrictEqual([r.message, r.token], ['***', undefined])
        class DbErr extends Error {}
        let r2 = maskDiagErr(new DbErr('secret9'), ['secret9'])
        assert.strict.deepStrictEqual(r2 instanceof DbErr, true)
    })

    it(`should check own properties of Date and boxed values (terra #24)`, function() {
        //設計§6.5第2～3條: 遞迴檢查全部自有資料屬性
        for (let x of [new Date(0), new String('ok')]) { // eslint-disable-line no-new-wrappers
            x.note = 'secret9'
            let e = Object.assign(new Error('x'), { data: x })
            let r = maskDiagErr(e, ['secret9'])
            assert.strict.deepStrictEqual(r !== e && JSON.stringify(r.data).indexOf('secret9') < 0, true)
        }
    })

    it(`should bound the copy when the check exceeds the node limit (terra #32)`, function() {
        //設計§6.5: 檢查與副本以節點2000為界, 超限fail-closed
        let e = new Error('x')
        for (let i = 0; i < 10000; i++) {
            e[`k${i}`] = i
        }
        let r = maskDiagErr(e, ['secret9'])
        assert.strict.deepStrictEqual([r !== e, Reflect.ownKeys(r).length <= 2003, typeof r['[Truncated]']], [true, true, 'number'])
    })

    it(`should check shared children once (terra #33, process CPU time)`, function() {
        //dspec D4: 節點預算限制檢查與複製成本; 同總規模(40次×250對10次×1000)之CPU時間比: 線性約1倍、平方約4倍(各取3次之最小值, 降低計量粒度與GC之雜訊)
        let run = (n, times) => {
            let child = {}
            for (let i = 0; i < n; i++) {
                child[`c${i}`] = i
            }
            let e = new Error('secret9')
            for (let i = 0; i < n; i++) {
                e[`p${i}`] = child
            }
            let best = Infinity
            for (let r = 0; r < 3; r++) {
                let t = process.cpuUsage()
                for (let j = 0; j < times; j++) {
                    maskDiagErr(e, ['secret9'])
                }
                let d = process.cpuUsage(t)
                best = Math.min(best, d.user + d.system)
            }
            return best
        }
        let a = run(250, 40)
        let b = run(1000, 10)
        assert.strict.deepStrictEqual(b <= Math.max(a, 32000) * 2.5, true, `${a} ${b}`)
    })

    it(`should mask every value form of the corpus when it sits inside a rejected error (capi #1)`, async function() {
        //設計§6.5第2、3、5條: maskDiagErr之檢查與副本涵蓋語料之形態(Symbol鍵與值、包裝值、非索引鍵、數字秘密、二進位、跨realm錯誤、AggregateError.errors、巢狀Proxy、Map、Set)
        let vm = await import('vm')
        let pw = 'Pw9xQ!z7'
        let ss = getDiagSecrets({ password: pw, values: ['48213579'] })
        let arr = [1]
        arr[`x${pw}`] = 2
        let forms = {
            symKey: { [Symbol(`s ${pw}`)]: 1 },
            symVal: Symbol(`v ${pw}`),
            boxed: new String(pw), // eslint-disable-line no-new-wrappers
            nonIndex: arr,
            num: 48213579,
            bin: new TextEncoder().encode(`postgres://u:${pw}@db`),
            realmErr: vm.runInNewContext(`new TypeError(${JSON.stringify(`x ${pw}`)})`),
            agg: new AggregateError([new Error(`a ${pw}`)], 'agg'),
            proxy: new Proxy({ a: pw }, {}),
            map: new Map([['k', pw]]),
            set: new Set([pw]),
        }
        for (let [name, f] of Object.entries(forms)) {
            let e = Object.assign(new Error('outer'), { data: f })
            let r = maskDiagErr(e, ss)
            let { ss: strs, chars } = corpus.collect(r)
            let leak = strs.some((s) => s.indexOf(pw) >= 0 || s.indexOf('48213579') >= 0) || chars.indexOf(pw) >= 0
            assert.strict.deepStrictEqual([name, r !== e, leak], [name, true, false])
        }
    })

    it(`should check a builtin stack that was cached before the message changed (capi #14)`, function() {
        //設計§6.5第3條: 檢查之值即使用之值; V8首次讀取時快取格式化之stack
        let e = new Error('connect postgres://dbuser:Pw9xQ!z7@db/app')
        assert.strict.deepStrictEqual(typeof e.stack, 'string') //首次讀取使V8格式化並快取
        e.message = 'connect failed'
        let r = maskDiagErr(e, getDiagSecrets({ urls: ['postgres://dbuser:Pw9xQ!z7@db/app'] }))
        assert.strict.deepStrictEqual([r !== e, r.stack.indexOf('Pw9xQ!z7') < 0], [true, true])
    })

    it(`should keep the classes of errors inside AggregateError.errors and not mask their storage paths (capi #15, Q3)`, function() {
        //設計§3.7第2條、§6.5第5條巢狀錯誤遞迴; Q3對外值不遮儲存路徑
        class DbErr extends Error {}
        let fe = Object.assign(new Error('ENOENT: open \'D:\\s\\db02\''), { path: 'D:\\s\\db02' })
        let ag = new AggregateError([fe, new DbErr('auth Pw9xQ!z7')], 'multi')
        let r = maskDiagErr(ag, ['Pw9xQ!z7'])
        assert.strict.deepStrictEqual([r.errors[0] === fe, r.errors[1] instanceof DbErr, r.errors[1].message, r.errors[0].path], [true, true, 'auth ***', 'D:\\s\\db02'])
    })

    it(`should keep error classes of array items up to the node limit, and not read an object's length as an array length`, function() {
        //設計§6.5第5條: 陣列逐項處理保型(巢狀錯誤遞迴); 節點上限2000以內之陣列照此; 只有陣列依length判長度
        class DbErr extends Error {}
        let mk = () => new DbErr('auth Pw9xQ!z7')
        let big = new Array(2000).fill(0)
        big[0] = mk()
        let rs = [
            maskDiagErr([mk(), 'a'], ['Pw9xQ!z7'])[0],
            maskDiagErr({ list: [mk()] }, ['Pw9xQ!z7']).list[0],
            maskDiagErr(big, ['Pw9xQ!z7'])[0],
            maskDiagErr({ length: 5000, e: mk() }, ['Pw9xQ!z7']).e,
        ]
        assert.strict.deepStrictEqual(rs.map((x) => [x instanceof DbErr, x.message]), rs.map(() => [true, 'auth ***']))
    })

    it(`should keep the identity of errors with an empty Set or a long clean string (capi #16, #17)`, function() {
        //設計§6.5第4條: 無應處理者回原物件(MongoError之errorLabelSet、批次寫入之長sql)
        let e1 = Object.assign(new Error('E11000 duplicate key'), { code: 11000, errorLabelSet: new Set() })
        let e2 = Object.assign(new Error('dup'), { sql: `INSERT INTO t VALUES ${'(1),'.repeat(6000)}` })
        assert.strict.deepStrictEqual([maskDiagErr(e1, ['Pw9xQ!z7']) === e1, maskDiagErr(e2, ['Pw9xQ!z7']) === e2], [true, true])
        let e3 = Object.assign(new Error('dup'), { sql: `INSERT ${'(1),'.repeat(6000)} Pw9xQ!z7` })
        let r3 = maskDiagErr(e3, ['Pw9xQ!z7'])
        assert.strict.deepStrictEqual([r3 !== e3, r3.sql.endsWith(' ***'), r3.sql.length], [true, true, e3.sql.length - 5])
    })

    it(`should mask top-level numbers and Symbols like nested ones (capi #10)`, function() {
        //一致性: 頂層與巢狀同規則
        assert.strict.deepStrictEqual(maskDiagErr(48213579, ['48213579']), '***')
        assert.strict.deepStrictEqual(maskDiagErr(Symbol('x Pw9xQ!z7'), ['Pw9xQ!z7']).description, 'x ***')
    })

    it(`should apply the mongoHostEcho pattern to an uncut external value in linear time (diag-run03 Y05, process CPU time)`, function() {
        //dspec D4: 有界(成本與輸入長度成線性); 對外值不截長, 具名樣式於其上須線性; 同總規模(16次×2000對4次×8000)之CPU時間比: 線性約1倍、平方約4倍(各取3次之最小值)
        let run = (n, times) => {
            let s = 'Unable to parse '.repeat(n)
            let best = Infinity
            for (let r = 0; r < 3; r++) {
                let t = process.cpuUsage()
                for (let j = 0; j < times; j++) {
                    maskDiagErr(s, [], { patterns: ['mongoHostEcho'] })
                }
                let d = process.cpuUsage(t)
                best = Math.min(best, d.user + d.system)
            }
            return best
        }
        let a = run(2000, 16)
        let b = run(8000, 4)
        assert.strict.deepStrictEqual(b <= Math.max(a, 32000) * 2.5, true, `${a} ${b}`)
    })

    it(`should restore Error.stackTraceLimit after brand probes of null-prototype objects (diag-run04)`, function() {
        //R-DIAG-01: 品牌試探期間暫不擷取堆疊(V8之Error.stackTraceLimit), 同步還原; 不改變全域狀態
        let lim = Error.stackTraceLimit
        let o = { a: Object.create(null), b: Object.setPrototypeOf(new Map([['k', 'v']]), null), note: 'Pw1234zz' }
        maskDiagErr(o, ['Pw1234zz'])
        assert.strict.deepStrictEqual(Error.stackTraceLimit, lim)
        assert.strict.deepStrictEqual(new Error('x').stack.split('\n').length > 1, true)
    })

    it(`should keep mongoHostEcho and array values of credential pairs linear on repeated anchors and unbalanced quotes (diag-run04 terra #2, #3, process CPU time)`, function() {
        //dspec D4: 有界(成本與輸入長度成線性); 對外值不截長; 同總規模(16次×n對4次×4n)之CPU時間比: 線性約1倍、平方約4倍(各取3次之最小值)
        //形: ①連續之 with URL(起點皆為前一個 with URL) ②回顯成段後接無結尾之起始字樣 ③陣列值內之撇號(引號跨段成對; 只鎖定此形之線性, 引號找法掃至結尾之次數上限ARR_FAILS為防禦性之保證, 本案不據以判定)
        let shapes = [
            [(n) => ' with URL'.repeat(n), { patterns: ['mongoHostEcho'] }],
            [(n) => 'Unable to parse u:p@@x with URL '.repeat(n) + 'Unable to parse '.repeat(n), { patterns: ['mongoHostEcho'] }],
            [(n) => 'password=[it\'s x] '.repeat(n), {}],
        ]
        for (let [mk, opt] of shapes) {
            let run = (n, times) => {
                let s = mk(n)
                let best = Infinity
                for (let r = 0; r < 3; r++) {
                    let t = process.cpuUsage()
                    for (let j = 0; j < times; j++) {
                        maskDiagErr(s, [], opt)
                    }
                    let d = process.cpuUsage(t)
                    best = Math.min(best, d.user + d.system)
                }
                return best
            }
            let a = run(1000, 16)
            let b = run(4000, 4)
            assert.strict.deepStrictEqual(b <= Math.max(a, 32000) * 2.5, true, `${mk(1)} ${a} ${b}`)
        }
    })

    it(`should mask the Cookie of an axios-like error in a copy, and leave the original untouched`, function() {
        //R-DIAG-01規則3: 鍵名含cookie者其值整體***; 副本保留類別、code與其他欄位
        let mk = () => Object.assign(new TypeError('Request failed with status code 401'), {
            code: 'ERR_BAD_REQUEST',
            config: { url: 'https://h.example/a', headers: { Accept: '*/*', Cookie: 'sid=SECRET1; t="SECRET2"' } },
            response: { status: 401, headers: { 'content-type': 'text/html', 'set-cookie': ['sid=SECRET3; Path=/', 'tk=SECRET4'] } },
        })
        let e = mk()
        let r = maskDiagErr(e)
        assert.strict.deepStrictEqual([r !== e, r instanceof TypeError, r.code, r.message], [true, true, 'ERR_BAD_REQUEST', 'Request failed with status code 401'])
        assert.strict.deepStrictEqual(r.config, { url: 'https://h.example/a', headers: { Accept: '*/*', Cookie: '***' } })
        assert.strict.deepStrictEqual(r.response, { status: 401, headers: { 'content-type': 'text/html', 'set-cookie': '***' } })
        assert.ok(!util.inspect(r, { depth: 9, showHidden: true }).includes('SECRET'))
        assert.strict.deepStrictEqual([e.config, e.response], [mk().config, mk().response])
        //標頭列於訊息者同樣遮罩
        assert.strict.deepStrictEqual(maskDiagErr(new Error('sent Cookie: a=SECRET1; b=SECRET2')).message, 'sent Cookie: ***')
    })

    it(`should return a copy when a key contains cookie (its value is masked), and the same object otherwise`, function() {
        //R-DIAG-01規則3: 鍵名含該字即算(cookieCount、cookieName); 值不論型別皆***, 故回傳副本而非原物件
        for (let k of ['cookie', 'Set-Cookie', 'cookieCount', 'cookieName', 'cookies']) {
            let e = Object.assign(new Error('x'), { [k]: 3 })
            let r = maskDiagErr(e)
            assert.strict.deepStrictEqual([k, r !== e, r[k], r.message], [k, true, '***', 'x'])
        }
        for (let k of ['cook', 'cookName', 'count']) { //對照: 不含該字者原樣
            let e = Object.assign(new Error('x'), { [k]: 3 })
            assert.strict.deepStrictEqual([k, maskDiagErr(e) === e], [k, true])
        }
    })

    it(`should treat empty, nullish and unreadable values under a cookie key as those under password`, function() {
        //值為空、getter拋錯者依各出口既有規則: 與password鍵逐值相同
        let vs = ['', null, undefined, 0, false, [], {}]
        for (let v of vs) {
            let [a, b] = ['cookie', 'password'].map((k) => Object.values(maskDiagErr({ [k]: v, id: 1 })))
            assert.strict.deepStrictEqual(a, b)
        }
        let [a, b] = ['cookie', 'password'].map((k) => Object.values(maskDiagErr(Object.defineProperty({ id: 1 }, k, {
            get() {
                throw new Error('getter')
            },
            enumerable: true,
        }))))
        assert.strict.deepStrictEqual(a, b)
    })

    describe(`elements of an array keep their class`, function() {
        //規則6: 副本內同一陣列之各元素同形: 類別之實例(原型非Object.prototype或null)而需處理者沿用其原型, 不需處理者為原物件

        let S = 'Secret99'
        let ss = getDiagSecrets({ values: [S] })

        //WriteError, 驅動之逐筆寫入錯誤: index、code只在原型之存取器, 資料在自有之err
        class WriteError {
            constructor(err) {
                this.err = err
            }

            get index() {
                return this.err.index
            }

            get code() {
                return this.err.code
            }
        }

        //DriverError, 同上而另有toJSON、toString(兩者之文字含整份文件)
        class DriverError extends WriteError {
            toJSON() {
                return { index: this.err.index, code: this.err.code, op: this.err.op }
            }

            toString() {
                return `DriverError(${JSON.stringify(this.toJSON())})`
            }
        }

        let doc = (n, v) => (n === 0 ? { v } : { n: doc(n - 1, v) })
        let mk = (C, n, v, m = 3) => Array.from({ length: m }, (x, i) => new C({ index: i, code: 11000 + i, op: doc(n, v) }))
        let state = (C, items) => items.map((x) => [x instanceof C, x.index, x.code])
        let want = (m = 3) => Array.from({ length: m }, (x, i) => [true, i, 11000 + i])
        let texts = (r) => [util.inspect(r, { depth: 30 }), JSON.stringify(r), ...r.writeErrors.map((x) => `${String(x)} ${JSON.stringify(x)}`)].join('\n')

        for (let C of [WriteError, DriverError]) {
            it(`${C.name}: 3 items × document depth 0 to 4 × with or without a secret × reachable by a deeper path or not`, function() {
                for (let n of [0, 1, 2, 3, 4]) {
                    for (let v of ['ok', S]) {
                        for (let shared of [true, false]) {
                            let lab = JSON.stringify([n, v, shared])
                            let items = mk(C, n, v)
                            let top = Object.assign(new Error('bulk write failed'), shared ? { result: { result: { writeErrors: items } } } : {}, { writeErrors: items })
                            let r = maskDiagErr(top, ss)
                            assert.strict.deepStrictEqual(state(C, r.writeErrors), want(), lab)
                            assert.strict.deepStrictEqual(texts(r).includes(S), false, lab)
                            assert.strict.deepStrictEqual(items.map((x) => x.err.index), [0, 1, 2], lab) //輸入不變
                            if (shared) {
                                //置於一般物件內之陣列依該物件之規則複製: 各筆亦同形
                                let ps = r.result.result.writeErrors.map((x) => Object.getPrototypeOf(x))
                                assert.strict.deepStrictEqual(ps.every((p) => p === ps[0]), true, lab)
                            }
                        }
                    }
                }
            })
        }

        it(`only one item has a secret: that one is a copy of the same class, the others are the original objects`, function() {
            for (let C of [WriteError, DriverError]) {
                let items = mk(C, 0, 'ok')
                items[1].err.op.v = S
                let r = maskDiagErr(Object.assign(new Error('x'), { writeErrors: items }), ss)
                assert.strict.deepStrictEqual(state(C, r.writeErrors), want())
                assert.strict.deepStrictEqual(r.writeErrors.map((x, i) => x === items[i]), [true, false, true])
                assert.strict.deepStrictEqual([texts(r).includes(S), r.writeErrors[1].err.op.v], [false, '***'])
            }
        })

        it(`the array itself, an array in an array and an array in a nested error follow the same rule`, function() {
            for (let C of [WriteError, DriverError]) {
                let r1 = maskDiagErr(mk(C, 1, S), ss)
                assert.strict.deepStrictEqual([Array.isArray(r1), state(C, r1)], [true, want()])
                let r2 = maskDiagErr(Object.assign(new Error('x'), { a: [mk(C, 0, S), mk(C, 3, 'ok')] }), ss)
                assert.strict.deepStrictEqual(r2.a.map((x) => state(C, x)), [want(), want()])
                let r3 = maskDiagErr(Object.assign(new Error('x'), { cause: Object.assign(new RangeError('y'), { items: mk(C, 0, S) }) }), ss)
                assert.strict.deepStrictEqual([r3.cause instanceof RangeError, state(C, r3.cause.items)], [true, want()])
                assert.strict.deepStrictEqual(util.inspect([r1, r2, r3], { depth: 30 }).includes(S), false)
                //非索引之鍵不是元素: 依一般屬性之規則(不沿用原型)
                let r4 = maskDiagErr(Object.assign(new Error('x'), { a: Object.assign(mk(C, 0, S), { extra: mk(C, 0, S)[0] }) }), ss)
                assert.strict.deepStrictEqual([state(C, r4.a), r4.a.extra instanceof C, r4.a.extra.err.op.v], [want(), false, '***'])
            }
        })

        it(`plain items stay plain, and items that are errors keep their class as before`, function() {
            class DbError extends Error {}
            let items = [{ v: S }, Object.assign(Object.create(null), { v: S }), Object.assign(new DbError(S), { index: 7 }), 'x', 1, null]
            let r = maskDiagErr(Object.assign(new Error('x'), { items }), ss)
            assert.strict.deepStrictEqual(r.items.map((x) => (x !== null && typeof x === 'object' ? [x instanceof DbError, Object.getPrototypeOf(x) === Object.prototype, x.v || x.message] : x)), [[false, true, '***'], [false, true, '***'], [true, false, '***'], 'x', 1, null])
        })

        it(`an item whose data is not a class instance's (a data object as the prototype) is not kept: its inherited data is not handed out`, function() {
            let base = { note: S }
            let items = [Object.assign(Object.create(base), { v: S }), Object.assign(Object.create(base), { v: 'ok' })]
            let r = maskDiagErr(Object.assign(new Error('x'), { items }), ss)
            assert.strict.deepStrictEqual([r.items[0].note, r.items[0].v], [undefined, '***'])
        })

        it(`items that are not class instances (plain, a data object as the prototype, a Proxy in the prototype chain) follow the rule of maskDiagCopy`, function() {
            //一般物件之規則: 函數為'[Function]'、下層之錯誤為內建類別、不沿用原型
            class DbError extends Error {}
            class ViaProxy {}
            let n = 0
            let hit = () => {
                n++
                return undefined
            }
            Object.setPrototypeOf(ViaProxy.prototype, new Proxy({}, { get: hit, has: hit, getOwnPropertyDescriptor: hit }))
            let own = () => ({ v: S, f: () => 1, e: new DbError('y') })
            for (let mkItem of [own, () => Object.assign(Object.create({ note: 'n' }), own()), () => Object.assign(Object.create(null), own()), () => Object.defineProperties(new ViaProxy(), Object.getOwnPropertyDescriptors(own()))]) {
                let r = maskDiagErr(Object.assign(new Error('x'), { items: [mkItem(), mkItem()] }), ss)
                assert.strict.deepStrictEqual(r.items.map((x) => [Object.getPrototypeOf(x) === Object.prototype, x.v, x.f, x.e instanceof Error, x.e instanceof DbError]), [0, 1].map(() => [true, '***', '[Function]', true, false]))
            }
            assert.strict.deepStrictEqual(n, 0)
        })

        it(`items that a shallower path also reaches, at the limit of depth: all items of the array have the same form`, function() {
            //規則6: 深度上限5; 只有首項另經較淺之路徑檢查過(不需處理)
            class DbError extends Error {}
            for (let mkItem of [(i) => Object.assign(new DbError('ok'), { index: i }), (i) => new WriteError({ index: i, code: 11000 + i })]) {
                for (let n of [0, 1, 2, 3, 4, 5, 6]) {
                    let items = [0, 1, 2].map(mkItem)
                    let e = Object.assign(new Error('x'), { items, note: S })
                    for (let i = 0; i < n; i++) {
                        e = Object.assign(new Error(`level ${i}`), { first: i === n - 1 ? items[0] : undefined, cause: e }) //first先於cause檢查
                    }
                    let r = maskDiagErr(e, ss)
                    for (let i = 0; i < n; i++) {
                        r = r.cause
                    }
                    let forms = r.items.map((x) => [Object.getPrototypeOf(x) === Object.getPrototypeOf(r.items[0]), Object.keys(x).join()])
                    assert.strict.deepStrictEqual(forms, forms.map(() => [true, forms[0][1]]), String(n))
                }
            }
        })

        it(`a class whose methods read a private field: String() and JSON.stringify() of the copied item do not throw`, function() {
            class Priv {
                #p = 'ok'
                constructor(note) {
                    this.note = note
                }

                toJSON() {
                    return { p: this.#p }
                }

                toString() {
                    return this.#p
                }
            }
            let r = maskDiagErr(Object.assign(new Error('x'), { items: [new Priv(S), new Priv('n')] }), ss)
            assert.strict.deepStrictEqual(r.items.map((x) => [x instanceof Priv, x.note, String(x), JSON.stringify(x)]), [[true, '***', '[object Object]', '{"note":"***"}'], [true, 'n', 'ok', '{"p":"ok"}']])
        })

        it(`an item whose own properties are toJSON and toString: the copy keeps the class and has neither of the functions nor their text`, function() {
            class Own {
                constructor(note) {
                    this.note = note
                    this.toJSON = () => ({ note })
                    this.toString = () => `Own(${note})`
                }
            }
            let items = [new Own(S), new Own('n')]
            let r = maskDiagErr(Object.assign(new Error('x'), { items }), ss)
            assert.strict.deepStrictEqual([r.items[0] instanceof Own, Object.keys(r.items[0]), String(r.items[0]), JSON.stringify(r.items[0])], [true, ['note'], '[object Object]', '{"note":"***"}'])
            assert.strict.deepStrictEqual(Object.getOwnPropertyNames(r.items[0]).sort(), ['note', 'toJSON', 'toString']) //同名鍵不另加序號
            assert.strict.deepStrictEqual(r.items[1] === items[1], true)
        })

        //attempt, 執行並回傳文字, 拋錯者為null
        let attempt = (f) => {
            try {
                return `${f()}`
            }
            catch (err) {
                return null
            }
        }

        for (let [name, mkItem] of SHAPES) {
            it(`every way to print a copied item, as an item of an error, of an array, of an AggregateError and of a nested array, neither throws nor shows the secret: ${name}`, function() {
                //規則6: 副本遮蔽類別自訂之取文字方法; 帶內部欄位之內建類別(含子類別)不沿用原型
                let places = [
                    [(x) => Object.assign(new Error('x'), { list: [x] }), (r) => r.list[0]],
                    [(x) => [x], (r) => r[0]],
                    [(x) => new AggregateError([x], 'x'), (r) => r.errors[0]],
                    [(x) => Object.assign(new Error('x'), { cause: Object.assign(new Error('y'), { list: [[x]] }) }), (r) => r.cause.list[0][0]],
                ]
                places.forEach(([put, get], i) => {
                    for (let [how, view] of VIEWS) {
                        let r = maskDiagErr(put(mkItem(S)), ss)
                        for (let f of [() => view(get(r)), () => view(r)]) {
                            let t = attempt(f)
                            //只有原物件亦拋錯者(BigInt之JSON、Symbol之字串等)得拋錯
                            if (t === null) {
                                assert.strict.deepStrictEqual(attempt(() => view(mkItem(S))), null, `${name} ${i} ${how}: throws`)
                            }
                            assert.strict.deepStrictEqual((t || '').includes(S), false, `${name} ${i} ${how}: ${t}`)
                        }
                    }
                })
            })
        }

        it(`the shapes above reach what they are meant to: at least 40 of them, and the text of the original shows the secret for every way`, function() {
            assert.strict.deepStrictEqual(SHAPES.length >= 40, true, String(SHAPES.length))
            for (let [how, view] of VIEWS) {
                assert.strict.deepStrictEqual(SHAPES.filter(([, mkItem]) => (attempt(() => view(mkItem(S))) || '').includes(S)).length >= 10, true, how)
            }
        })

        it(`a class that defines its own inspect, toPrimitive, valueOf, toLocaleString or toStringTag: the copied item has the built-in text; accessors that read own data still work`, function() {
            //規則6: 遮蔽以不可列舉之自有鍵為之; valueOf、toLocaleString、toString為Object.prototype之方法, 其餘為undefined
            class Rich {
                #p = 'x'
                constructor(note) {
                    this.note = note
                }

                get index() {
                    return this.note.length
                }

                get [Symbol.toStringTag]() {
                    return this.#p
                }

                valueOf() {
                    return this.#p
                }

                toLocaleString() {
                    return this.#p
                }

                [Symbol.toPrimitive]() {
                    return this.#p
                }

                [Symbol.for('nodejs.util.inspect.custom')]() {
                    return this.#p
                }
            }
            class Plain {
                constructor(note) {
                    this.note = note
                }
            }
            let r = maskDiagErr([new Rich(S), new Plain(S), new Rich('ok')], ss)
            let x = r[0]
            assert.strict.deepStrictEqual([x instanceof Rich, x.index, x.valueOf() === x, x.toLocaleString(), `${x}`, util.inspect(x)], [true, 3, true, '[object Object]', '[object Object]', `Rich { note: '***' }`])
            assert.strict.deepStrictEqual(Object.keys(x), ['note'])
            assert.strict.deepStrictEqual(Reflect.ownKeys(r[1]), ['note']) //沒有自訂者不加任何鍵
            assert.strict.deepStrictEqual([`${r[2]}`, util.inspect(r[2])], ['x', 'x']) //不需處理者為原物件
        })

        it(`a class extending null, and a class whose name holds a listed value: String() gives the built-in text, the name is not shown`, function() {
            class None extends null {}
            let r = maskDiagErr([Object.assign(Object.create(None.prototype), { note: S })], ss)
            assert.strict.deepStrictEqual([String(r[0]), r[0] instanceof None, r[0].note], ['[object Object]', true, '***'])
            let Named = { [S]: class {} }[S]
            class Sub extends Named {}
            for (let C of [Named, Sub]) {
                let r2 = maskDiagErr([Object.assign(new C(), { note: S })], ss)
                assert.strict.deepStrictEqual([Object.getPrototypeOf(r2[0]) === Object.prototype, util.inspect(r2)], [true, `[ { note: '***' } ]`])
            }
        })

        it(`an own toString that is a function is left out of a copy, other functions are the text [Function]; String() of the copy does not throw`, function() {
            //規則6: 副本不帶替換為字樣之自有toString; 物件、陣列元素、錯誤(函數本身需處理者)皆然
            let own = (f) => Object.assign(f, { note: S })
            let mk = () => ({ note: S, toString: own(() => S), f: own(() => S) })
            let r = maskDiagErr(Object.assign(new Error('x'), { a: mk(), list: [mk()], cause: Object.assign(new RangeError('y'), mk()) }), ss)
            for (let [x, text] of [[r.a, '[object Object]'], [r.list[0], '[object Object]'], [r.cause, 'RangeError: y']]) {
                assert.strict.deepStrictEqual([String(x), Object.hasOwn(x, 'toString'), x.note, x.f], [text, false, '***', '[Function]'])
            }
            //不是函數者為資料: 照其他欄位處理
            let r2 = maskDiagErr(Object.assign(new Error('x'), { a: { toString: S } }), ss)
            assert.strict.deepStrictEqual(r2.a.toString, '***')
        })

        it(`the class of an item is kept only when its name and its whole prototype chain can be checked`, function() {
            //規則6: 類別名稱須為字串資料屬性(含繼承者); 原型鏈於32層內走到底; 舊式錯誤類別之name、message、stack於原型鏈上須為不含憑證之字串資料
            let isKept = (x) => {
                let r = maskDiagErr([Object.assign(x, { note: S })], ss)
                let isSame = Object.getPrototypeOf(r[0]) === Object.getPrototypeOf(x)
                assert.strict.deepStrictEqual([r[0].note, isSame || Object.getPrototypeOf(r[0]) === Object.prototype, util.inspect(r).includes(S)], ['***', true, false])
                return isSame
            }
            let mkClass = (n) => {
                let C = class Base {
                    toString() {
                        return S
                    }
                }
                for (let i = 1; i < n; i++) {
                    C = class Upper extends C {}
                }
                return C
            }
            for (let [n, want] of [[1, true], [30, true], [31, true], [32, false], [33, false], [40, false]]) { //另有Object.prototype一層
                let x = new (mkClass(n))()
                assert.strict.deepStrictEqual([n, isKept(x)], [n, want])
                assert.strict.deepStrictEqual(String(maskDiagErr([x], ss)[0]), '[object Object]', String(n))
            }
            let named = (desc) => {
                let C = class Item {}
                Object.defineProperty(C, 'name', { configurable: true, ...desc })
                return C
            }
            let calls = 0
            let get = () => {
                calls++
                return 'Item'
            }
            let NoName = class Item {}
            delete NoName.name //繼承Function.prototype.name
            for (let [what, C, want] of [
                ['a text', named({ value: 'Item' }), true],
                ['no name of its own', NoName, true],
                ['no name at all', (() => {
                    let C = class {}
                    delete C.name
                    return Object.setPrototypeOf(C, null)
                })(), true],
                ['a text with a secret', named({ value: S }), false],
                ['an object', named({ value: { toString: () => 'Item' } }), false],
                ['an accessor', named({ get }), false],
                ['an accessor of the class it extends', (() => {
                    let C = class extends named({ get }) {}
                    delete C.name
                    return C
                })(), false],
                ['an accessor of a function that it inherits from, but not its items', (() => {
                    let C = class {}
                    delete C.name
                    return Object.setPrototypeOf(C, named({ get }))
                })(), false],
            ]) {
                assert.strict.deepStrictEqual([what, isKept(new C()), isKept(new (class Sub extends C {})())], [what, want, want])
            }
            assert.strict.deepStrictEqual(calls, 0) //判定類別名稱不執行存取器
            //舊式錯誤類別
            let legacy = (props = {}) => {
                function ReqError() {
                    this.note = 'm'
                }
                util.inherits(ReqError, Error)
                Object.defineProperties(ReqError.prototype, Object.getOwnPropertyDescriptors(props))
                return ReqError
            }
            let acc = (k) => Object.defineProperty({}, k, { get, enumerable: true, configurable: true })
            assert.strict.deepStrictEqual([isKept(new (legacy())()), isKept(new (legacy({ name: 'ReqError' }))())], [true, true])
            for (let k of ['name', 'message', 'stack']) {
                //資料欄位: 不含憑證之字串才沿用
                for (let [v, want] of [['m', true], ['', true], [`m ${S}`, false], [{ toString: () => S }, false], [Symbol(S), false], [7, false], [undefined, false], [null, false]]) {
                    assert.strict.deepStrictEqual([k, String(v), isKept(new (legacy({ [k]: v }))())], [k, String(v), want])
                }
                let C = legacy(acc(k))
                function Sub() {}
                util.inherits(Sub, C)
                function Data() {}
                util.inherits(Data, C)
                Data.prototype[Symbol.for('x')] = 1
                Object.defineProperty(Data.prototype, k, { value: 'd', configurable: true })
                assert.strict.deepStrictEqual([k, isKept(new C()), isKept(new Sub()), isKept(new Data())], [k, false, false, true]) //較近之原型以資料屬性蓋過存取器者, 讀取不到存取器
            }
            assert.strict.deepStrictEqual(isKept(new (class Item {
                get name() {
                    return 'n'
                }

                get message() {
                    return 'm'
                }
            })()), true) //不是錯誤者照留
        })

        it(`String() of a copy does not throw where String() of the original does not: own toString, Symbol.toPrimitive and valueOf in every form, for every kind of value and place`, function() {
            //規則6: 自有toString、Symbol.toPrimitive之存取器與替換為字樣者不帶入; 沒有可取文字之方法者補上固定文字
            let dirty = () => Object.assign(() => 'ok', { note: S })
            let forms = {
                none: null,
                clean: () => ({ value: () => 'ok' }),
                dirty: () => ({ value: dirty() }),
                accessor: () => ({ get: dirty }),
                text: () => ({ value: S }),
                undefined: () => ({ value: undefined }),
                null: () => ({ value: null }),
            }
            class Item {}
            class None extends null {}
            let bases = {
                'object': () => ({}),
                'null prototype': () => Object.create(null),
                'class': () => new Item(),
                'class extending null': () => Object.create(None.prototype),
                'error': () => new RangeError('m'),
                'error, null prototype': () => Object.setPrototypeOf(new Error('m'), null),
                'array': () => [1],
                'date': () => new Date(0),
                'map': () => new Map(),
            }
            let places = {
                top: [(x) => x, (r) => r],
                prop: [(x) => Object.assign(new Error('x'), { a: x }), (r) => r.a],
                item: [(x) => [x], (r) => r[0]],
                plain: [(x) => ({ a: { b: x } }), (r) => r.a.b],
                map: [(x) => new Map([['a', x]]), (r) => r.get('a')],
            }
            let n = 0
            let bad = []
            for (let [kind, mk] of Object.entries(bases)) {
                for (let [t, p, v] of Object.keys(forms).flatMap((t) => Object.keys(forms).flatMap((p) => Object.keys(forms).map((v) => [t, p, v])))) {
                    let make = () => {
                        let x = Object.assign(mk(), { note: S })
                        for (let [k, form] of [['toString', t], [Symbol.toPrimitive, p], ['valueOf', v]]) {
                            if (forms[form] !== null) {
                                Object.defineProperty(x, k, { ...forms[form](), enumerable: true, configurable: true })
                            }
                        }
                        return x
                    }
                    if (attempt(() => String(make())) === null) {
                        continue
                    }
                    for (let [place, [put, get]] of Object.entries(places)) {
                        n++
                        let text = attempt(() => String(get(maskDiagErr(put(make()), ss))))
                        if (text === null || text.includes(S)) {
                            bad.push([kind, place, t, p, v, text].join())
                        }
                    }
                }
            }
            assert.strict.deepStrictEqual(bad, [])
            assert.strict.deepStrictEqual(n > 5000, true, String(n))
        })

        it(`the text of the original does not come from a method of its class: neither does the text of the copy, for own toString, Symbol.toPrimitive and valueOf in every form`, function() {
            //規則6: 自有之取文字方法不帶入者, 其原先遮住之類別方法(可能取自閉包或私有欄位)於副本亦遮住
            let P = Symbol.toPrimitive
            let dirty = () => Object.assign(() => 'ok', { note: S })
            let forms = {
                none: null,
                clean: () => ({ value: () => 'ok' }),
                dirty: () => ({ value: dirty() }),
                accessor: () => ({ get: dirty }),
                text: () => ({ value: 't' }),
                undefined: () => ({ value: undefined }),
                null: () => ({ value: null }),
            }
            let calls = 0
            let mkClass = (Base, ways) => {
                let C = class Item extends Base {
                    #q = S
                    static read(x) {
                        return x.#q
                    }
                }
                for (let [k, way] of Object.entries(ways).concat([[P, ways.toPrimitive]])) {
                    if (k !== 'toPrimitive' && way !== 'none') {
                        Object.defineProperty(C.prototype, k, {
                            value: function() {
                                calls++
                                return way === 'closure' ? S : C.read(this)
                            },
                            writable: true,
                            configurable: true,
                        })
                    }
                }
                return C
            }
            let places = {
                top: [(x) => x, (r) => r],
                item: [(x) => Object.assign(new Error('x'), { l: [x] }), (r) => r.l[0]],
                errors: [(x) => new AggregateError([x], 'x'), (r) => r.errors[0]],
                cause: [(x) => new Error('x', { cause: x }), (r) => r.cause],
            }
            let views = [(x) => String(x), (x) => `${x}`, (x) => '' + x, (x) => util.format('%s', x)] // eslint-disable-line prefer-template
            let n = 0
            let bad = []
            let WAYS = ['none', 'closure', 'private']
            for (let Base of [Object, Error]) {
                for (let ways of WAYS.flatMap((toString) => WAYS.flatMap((toPrimitive) => WAYS.map((valueOf) => ({ toString, toPrimitive, valueOf }))))) {
                    let C = mkClass(Base, ways)
                    for (let [t, p, v] of Object.keys(forms).flatMap((t) => Object.keys(forms).flatMap((p) => ['none', 'clean'].map((v) => [t, p, v])))) {
                        let make = () => {
                            let x = Object.assign(new C(), { note: S })
                            for (let [k, form] of [['toString', t], [P, p], ['valueOf', v]]) {
                                if (forms[form] !== null) {
                                    Object.defineProperty(x, k, { ...forms[form](), enumerable: true, configurable: true })
                                }
                            }
                            return x
                        }
                        let x0 = make()
                        let vs = views.filter((view) => {
                            calls = 0
                            return attempt(() => view(x0)) !== null && calls === 0
                        })
                        for (let [place, [put, get]] of Object.entries(places)) {
                            let r = get(maskDiagErr(put(make()), ss))
                            for (let view of vs) {
                                n++
                                calls = 0
                                let text = attempt(() => view(r))
                                if (text === null || text.includes(S) || calls > 0) {
                                    bad.push([Base.name, place, ...Object.values(ways), t, p, v, view, text].join())
                                }
                            }
                        }
                    }
                }
            }
            assert.strict.deepStrictEqual([bad.length, bad.slice(0, 5)], [0, []])
            assert.strict.deepStrictEqual(n > 20000, true, String(n))
        })

        it(`the methods of the class that an own method was hiding are hidden by own keys that are not enumerable; an error keeps its text, a class without such methods gets no key`, function() {
            //規則6: 錯誤取內建之文字(副本已遮罩之name、message), 其餘為固定之文字
            let P = Symbol.toPrimitive
            let own = (x, k, desc) => Object.defineProperty(Object.assign(x, { note: S }), k, { enumerable: true, configurable: true, ...desc })
            let f = () => Object.assign(() => 'ok', { note: S })
            class E extends Error {
                toString() {
                    return S
                }
            }
            class Item {
                valueOf() {
                    return S
                }
            }
            class Bare extends Error {}
            class Clean extends Error {
                toString() {
                    return 'clean'
                }
            }
            let Deep = E
            for (let i = 0; i < 40; i++) { //原型鏈於32層內無從確認者亦遮住
                Deep = class DeepError extends Deep {}
            }
            for (let [x, k, text] of [
                [own(new E(`m ${S}`), 'toString', { value: f() }), 'toString', 'Error: m ***'],
                [own(new E(`m ${S}`), 'toString', { get: f }), 'toString', 'Error: m ***'],
                [own(new E(`m ${S}`), P, { value: f() }), P, 'Error: m ***'],
                [own(new Item(), P, { get: f }), P, '[object Object]'],
                [own(new Bare('m'), P, { value: f() }), null, 'Error: m'],
                [own(new Bare('m'), 'toString', { value: f() }), null, 'Error: m'],
                [own(new Deep(`m ${S}`), 'toString', { value: f() }), 'toString', '[Getter/Setter]: m ***'], //其name無從確認者為'[Getter/Setter]'
                [own(new Deep(`m ${S}`), P, { value: f() }), P, '[Getter/Setter]: m ***'],
                [own(new Clean('m'), P, { value: undefined }), null, 'clean'], //原物件即以類別之toString取文字
            ]) {
                let r = maskDiagErr(x, ss)
                let ks = Reflect.ownKeys(r).filter((q) => q === 'toString' || q === P)
                assert.strict.deepStrictEqual([ks, `${r}`, ks.some((q) => Object.prototype.propertyIsEnumerable.call(r, q)), util.inspect(r).includes(S)], [k === null ? [] : [k], text, false, false])
                assert.strict.deepStrictEqual([Object.getPrototypeOf(r) === Object.getPrototypeOf(x), maskDiagErr(r, ss) === r], [true, true]) //再次遮罩者為同一物件
            }
        })

        it(`a copy that already has a method for its text gets no fixed text: the copy of a Date is still a number in calculations`, function() {
            //規則6: 沒有可取文字之方法者才補; maskDiagErr與其內以maskDiagCopy同規則複製者同一判定
            for (let k of ['toString', 'valueOf']) {
                let mk = () => Object.assign(new Date(5), { [k]: 't', note: S })
                for (let [v, at] of [[mk(), (r) => r], [new Error('x', { cause: mk() }), (r) => r.cause], [[mk()], (r) => r[0]], [{ a: { b: mk() } }, (r) => r.a.b], [new Map([[1, mk()]]), (r) => r.get(1)]]) {
                    let r = at(maskDiagErr(v, ss))
                    let o = mk()
                    assert.strict.deepStrictEqual([r.note, r[k], Object.getOwnPropertySymbols(r), +r, r - 1, r < 6], ['***', 't', [], +o, o - 1, o < 6])
                    assert.strict.deepStrictEqual(k === 'valueOf' || String(r) === String(o), true)
                }
            }
            //自有toString為資料而另有可用之方法者不補, 沒有者補
            for (let [x, text] of [
                [Object.assign(new Map(), { toString: 't', note: S }), '[object Object]'],
                [Object.assign([1], { toString: 't', note: S }), '[object Object]'],
                [{ toString: 't', note: S }, '[object Object]'],
            ]) {
                let r = maskDiagErr(new Map([[1, x]]), ss).get(1)
                assert.strict.deepStrictEqual([r.toString, String(r), Object.getOwnPropertySymbols(r), Object.keys(r).includes('toString')], ['t', text, [Symbol.toPrimitive], true])
            }
        })

        it(`a class, a class that it extends or a prototype is a Proxy: nothing of the Proxy is executed, neither for the copy nor when the copy is printed`, function() {
            //規則6: 可偵測之Proxy不讀取(陷阱為使用端程式, 可能交出憑證或拋錯)
            let log = []
            let trap = (T) => new Proxy(T, {
                get: (t, k, r) => {
                    log.push('get')
                    return k === 'name' ? S : Reflect.get(t, k, r)
                },
                getOwnPropertyDescriptor: (t, k) => {
                    log.push('getOwnPropertyDescriptor')
                    return Reflect.getOwnPropertyDescriptor(t, k)
                },
                getPrototypeOf: (t) => {
                    log.push('getPrototypeOf')
                    return Reflect.getPrototypeOf(t)
                },
            })
            for (let [what, mk] of [
                ['the constructor of the class that it extends', () => {
                    class A {}
                    A.prototype.constructor = trap(A)
                    class B extends A {}
                    Object.defineProperty(B, 'name', { value: '' }) //無名稱者, 取上層類別之名稱
                    return new B()
                }],
                ['the class that it extends, and it has no name of its own', () => {
                    class A {}
                    let B = class extends trap(A) {}
                    delete B.name
                    return new B()
                }],
                ['a prototype whose own prototype is null', () => {
                    class A {}
                    class B extends A {}
                    Object.setPrototypeOf(B.prototype, trap(Object.assign(Object.create(null), { constructor: A })))
                    return new B()
                }],
            ]) {
                let x = Object.assign(mk(), { note: S })
                log.length = 0
                let r = maskDiagErr(Object.assign(new Error('x'), { l: [x] }), ss).l[0]
                assert.strict.deepStrictEqual([what, r.note, Object.getPrototypeOf(r) === Object.prototype, log], [what, '***', true, []])
                let texts = VIEWS.map(([, view]) => attempt(() => view(r)))
                assert.strict.deepStrictEqual([texts.every((t) => t !== null && !t.includes(S)), log], [true, []], what)
            }
        })

        it(`the text methods of a copy: a function without a secret is kept and can be called, a text is masked and kept, an accessor is left out`, function() {
            //規則6: 只有替換為字樣者與存取器不帶入
            let f = () => 'clean'
            for (let k of ['toString', Symbol.toPrimitive]) {
                for (let mk of [() => ({}), () => new Error('x'), () => []]) {
                    let r = maskDiagErr(Object.assign(mk(), { note: S, [k]: f }), ss)
                    assert.strict.deepStrictEqual([r.note, r[k] === f, String(r)], ['***', true, 'clean'])
                    let r2 = maskDiagErr(Object.defineProperty(Object.assign(mk(), { note: S }), k, { get: () => f, enumerable: true, configurable: true }), ss)
                    assert.strict.deepStrictEqual([r2.note, Object.hasOwn(r2, k)], ['***', false])
                }
            }
            for (let mk of [() => new Error('x'), () => ({}), () => []]) {
                let r = maskDiagErr(Object.assign(mk(), { toString: `t ${S}` }), ss)
                assert.strict.deepStrictEqual([r.toString, String(r)], ['t ***', '[object Object]'])
                assert.strict.deepStrictEqual(Object.keys(r), ['toString']) //補上之Symbol.toPrimitive不可列舉
                assert.strict.deepStrictEqual(util.inspect(r).includes('toPrimitive'), false)
            }
            //自有Symbol.toPrimitive為函數以外之值: 原物件取文字即拋錯, 不補固定文字, 副本帶遮罩後之值
            for (let mk of [() => new Error('x'), () => ({}), () => []]) {
                let v = Object.assign(mk(), { note: S, toString: 't', [Symbol.toPrimitive]: `p ${S}` })
                let r = maskDiagErr(v, ss)
                assert.strict.deepStrictEqual([r.toString, r[Symbol.toPrimitive]], ['t', 'p ***'])
                assert.strict.throws(() => String(v), TypeError)
                assert.strict.throws(() => String(r), TypeError)
            }
            //類別以存取器定義之方法、於原型鏈32層內無從確認者: 視為有取文字之方法, 不補固定文字(最外層之值與錯誤沿用類別)
            let Acc = class AccError extends Error {
                get toString() {
                    return f
                }
            }
            let Deep = class DeepError extends Error {
                toString() {
                    return f()
                }
            }
            for (let i = 0; i < 40; i++) {
                Deep = class DeepError extends Deep {}
            }
            for (let C of [Acc, Deep]) {
                let r = maskDiagErr(Object.assign(new C('x'), { note: S }), ss)
                assert.strict.deepStrictEqual([r.note, r instanceof C, String(r), Object.hasOwn(r, Symbol.toPrimitive)], ['***', true, 'clean', false])
            }
            //其餘函數型欄位仍為字樣
            let r = maskDiagErr(Object.assign(new Error('x'), { a: { note: S, valueOf: () => S, f: () => S } }), ss)
            assert.strict.deepStrictEqual([r.a.valueOf, r.a.f, String(r.a)], ['[Function]', '[Function]', '[object Object]'])
        })

        it(`1200 items: every item keeps its class and its data within the limit on keys, the rest is reported by [Truncated]`, function() {
            for (let C of [WriteError, DriverError]) {
                for (let extra of [0, 1, 2]) {
                    let items = mk(C, 0, S, 1200).map((x) => Object.assign(x, Object.fromEntries(Array.from({ length: extra }, (v, i) => [`k${i}`, i]))))
                    let r = maskDiagErr(Object.assign(new Error('x'), { writeErrors: items }), ss)
                    let rs = r.writeErrors.filter((x) => typeof x === 'object')
                    assert.strict.deepStrictEqual(rs.length > 400, true)
                    assert.strict.deepStrictEqual(rs.every((x) => x instanceof C), true)
                    assert.strict.deepStrictEqual(r.writeErrors.filter((x) => typeof x !== 'object').every((x) => x === '[Truncated]'), true)
                    //逐筆讀取原型之存取器不拋錯(資料不全者不以實例交出)
                    assert.strict.deepStrictEqual(state(C, r.writeErrors).slice(0, 3), want())
                    assert.strict.deepStrictEqual(r.writeErrors['[Truncated]'] > 0, true)
                    assert.strict.deepStrictEqual(util.inspect(r, { depth: 30, maxArrayLength: null }).includes(S), false)
                }
            }
        })

    })

    describe(`text given by toJSON and toString`, function() {
        //規則6: 錯誤、陣列、Map、Set以外之物件另以其自有或繼承之toJSON、toString所得之文字檢查(各至多呼叫一次): 含秘密、呼叫拋錯、該鍵為存取器、原型鏈有Proxy者為需處理, 副本依maskDiagCopy之規則; 不含秘密者為原物件

        let S = 'Secret99'
        let ss = getDiagSecrets({ values: [S] })
        let mask = (v) => maskDiagErr(v, ss)

        //textOf, 呼叫端可取得之文字; 副本之自有toString為'[Function]'字樣者String()拋錯(無文字)
        let textOf = (x) => [() => String(x), () => `${x}`, () => JSON.stringify(x), () => util.inspect(x, { depth: 30 })].map((f) => {
            try {
                return f()
            }
            catch (err) {
                return '(throws)'
            }
        }).join('\n')

        //mk, 帶計次之物件: own為自有, 否則繼承自類別; f(this)為方法之內容
        let mk = (own, k, f) => {
            let c = { n: 0 }
            let m = function(...args) {
                c.n++
                c.args = args
                return f(this)
            }
            if (own) {
                return { x: { [k]: m, id: 1 }, c }
            }
            class Foreign {
                constructor() {
                    this.id = 1
                }
            }
            Object.defineProperty(Foreign.prototype, k, { value: m, writable: true, enumerable: false, configurable: true })
            return { x: new Foreign(), c }
        }

        //places, 該物件之所在: 頂層、錯誤之屬性、cause、錯誤下之一般物件、陣列、Map之值
        let places = {
            top: (x) => [x, (r) => r],
            prop: (x) => [Object.assign(new Error('m'), { detail: x }), (r) => r.detail],
            cause: (x) => [new Error('m', { cause: x }), (r) => r.cause],
            plain: (x) => [Object.assign(new Error('m'), { a: { b: x } }), (r) => r.a.b],
            array: (x) => [Object.assign(new Error('m'), { items: [x] }), (r) => r.items[0]],
        }

        let bodies = {
            secret: () => `x ${S}`,
            clean: () => 'x ok',
            throws: () => {
                throw new Error(S)
            },
        }

        for (let own of [true, false]) {
            for (let k of ['toString', 'toJSON']) {
                for (let b of Object.keys(bodies)) {
                    it(`${own ? 'own' : 'inherited'} ${k}, ${b}: ${b === 'clean' ? 'the original object' : 'a copy without the secret'}, called once`, function() {
                        for (let p of Object.keys(places)) {
                            let { x, c } = mk(own, k, bodies[b])
                            let [v, at] = places[p](x)
                            let r = mask(v)
                            assert.strict.deepStrictEqual([p, c.n, r === v], [p, 1, b === 'clean'])
                            assert.strict.deepStrictEqual(c.args, k === 'toJSON' ? [''] : [])
                            if (b !== 'clean') {
                                assert.strict.deepStrictEqual([p, textOf(at(r)).includes(S), textOf(r).includes(S), at(r).id], [p, false, false, 1])
                            }
                        }
                    })
                }
            }
        }

        it(`the copy has neither the prototype nor the functions (rules of maskDiagCopy)`, function() {
            let r1 = mask(mk(false, 'toString', bodies.secret).x)
            assert.strict.deepStrictEqual([Object.getPrototypeOf(r1) === Object.prototype, String(r1), r1], [true, '[object Object]', { id: 1 }])
            let r2 = mask(mk(true, 'toJSON', bodies.secret).x)
            assert.strict.deepStrictEqual(r2, { toJSON: '[Function]', id: 1 })
        })

        it(`Date, RegExp, functions, boxed values and plain objects without these methods are the original objects`, function() {
            for (let x of [new Date(0), new Date(NaN), /a+/g, () => 1, class A {}, new String('ok'), new Number(3), Object(Symbol('s')), { a: { b: [1, { c: null }] } }, Object.create(null), new (class B {})()]) { // eslint-disable-line no-new-wrappers
                let e = Object.assign(new Error('m'), { x })
                assert.strict.deepStrictEqual([mask(x) === x, mask(e) === e], [true, true], util.inspect(x))
            }
        })

        it(`a Date whose digits happen to equal a listed value is the original object (its text comes from the built-in methods)`, function() {
            let d = new Date(Date.UTC(1970, 0, 1, 0, 0, 0))
            assert.strict.deepStrictEqual(maskDiagErr(d, ['1970']) === d, true)
        })

        it(`Date, RegExp, functions and boxed values with their own method are checked too`, function() {
            for (let mkx of [() => new Date(0), () => /a/, () => () => 1, () => new Number(3)]) { // eslint-disable-line no-new-wrappers
                for (let k of ['toString', 'toJSON']) {
                    let n = 0
                    let x = Object.assign(mkx(), {
                        [k]: () => {
                            n++
                            return S
                        }
                    })
                    let e = Object.assign(new Error('m'), { x })
                    let r = mask(e)
                    assert.strict.deepStrictEqual([n, r === e, textOf(r).includes(S), textOf(r.x).includes(S)], [1, false, false, false])
                }
            }
        })

        it(`toJSON that returns an object: every key and value as JSON.stringify gives it is checked, including nested toJSON, and each method is called once`, function() {
            let N = 'q7w8e9r0' //另一秘密: 作為鍵名時不屬憑證之鍵名
            let ssN = getDiagSecrets({ values: [S, N] })
            let run = (ret) => {
                let c = { n: 0 }
                let x = {
                    toJSON() {
                        c.n++
                        return ret(this)
                    },
                }
                let v = Object.assign(new Error('m'), { x })
                let r = maskDiagErr(v, ssN)
                return [c.n, r === v, textOf(r).includes(S) || textOf(r).includes(N)]
            }
            let deep = (n, v) => (n === 0 ? v : { n: deep(n - 1, v) })
            let inner = { n: 0 }
            let nested = {
                toJSON() {
                    inner.n++
                    return { v: S }
                },
            }
            //含秘密: 值、鍵、陣列之項、較深之值(深度不設限)、內層物件之toJSON、憑證鍵名之值、數字秘密
            for (let ret of [() => ({ m: S }), () => ({ [`x${N}`]: 1 }), () => [1, [S]], () => deep(12, S), () => ({ a: [nested] }), () => ({ password: 'zz' }), () => new String(S)]) { // eslint-disable-line no-new-wrappers
                assert.strict.deepStrictEqual(run(ret), [1, false, false], String(ret))
            }
            assert.strict.deepStrictEqual(inner.n, 1)
            //無從以文字檢查者亦為需處理: 存取器(不執行)、二進位、網址物件、可偵測之Proxy、鍵數超過上限
            let nGet = 0
            let acc = Object.defineProperty({}, 'g', {
                get: () => {
                    nGet++
                    return 'ok'
                },
                enumerable: true,
            })
            let many = (n) => Object.fromEntries(Array.from({ length: n }, (v, i) => [`k${i}`, i]))
            for (let ret of [() => acc, () => ({ b: Buffer.from('ok') }), () => new Uint8Array([1]), () => ({ u: new URL('http://h/x') }), () => new Proxy({}, {}), () => many(5000)]) {
                assert.strict.deepStrictEqual(run(ret), [1, false, false])
            }
            assert.strict.deepStrictEqual([nGet, run(() => many(4990))], [0, [1, true, false]])
            //不含秘密: 回傳自身、循環、較深、憑證鍵名之空值、函數與undefined(JSON.stringify略去)、不可列舉鍵
            let hid = Object.defineProperty({ a: 1 }, 'h', { value: S, enumerable: false })
            for (let ret of [(t) => t, (t) => ({ self: t }), () => deep(12, 'ok'), () => ({ token: null, cookie: '' }), () => ({ f: () => S, u: undefined }), () => hid, () => null, () => undefined, () => 5, () => new Map([[S, S]])]) {
                assert.strict.deepStrictEqual(run(ret), [1, true, false], String(ret))
            }
        })

        it(`the value of a method that is reachable in many places, also from the result of another toJSON, is taken once`, function() {
            let n = 0
            class Id {
                toJSON() {
                    n++
                    return 'id-1'
                }

                toString() {
                    n += 100
                    return 'id-1'
                }
            }
            let id = new Id()
            class Doc {
                constructor() {
                    this.id = id
                }

                toJSON() {
                    return { id: this.id, list: [this.id, { again: this.id }] }
                }
            }
            let e = new Error('m')
            Object.assign(e, { a: id, b: [id, id], c: new Doc(), d: { back: e, id }, f: { back: e, id } })
            assert.strict.deepStrictEqual([mask(e) === e, n], [true, 101])
        })

        it(`toJSON that gives an ancestor holding a secret: the object is not handed out as it is`, function() {
            let e = new Error('m')
            let x = { toJSON: () => ({ p: e }) }
            Object.assign(e, { x, later: S })
            let r = mask(e)
            assert.strict.deepStrictEqual([r === e, r.x === x, textOf(r).includes(S), textOf(r.x).includes(S)], [false, false, false, false])
        })

        it(`own keys added by the method are checked as well`, function() {
            for (let k of ['toString', 'toJSON']) {
                let x = {
                    [k]: function() {
                        this.added = S
                        return 'ok'
                    },
                }
                let r = mask(Object.assign(new Error('m'), { x }))
                assert.strict.deepStrictEqual([r.x === x, textOf(r).includes(S)], [false, false])
            }
        })

        it(`an accessor under these names, a method that is a Proxy and a Proxy in the prototype chain need a copy, and nothing of them is executed`, function() {
            let n = 0
            let hit = () => {
                n++
                return undefined
            }
            let hitProto = () => {
                n++
                return null
            }
            let trap = new Proxy({}, { get: hit, has: hit, getOwnPropertyDescriptor: hit, getPrototypeOf: hitProto })
            class Acc {
                get toString() {
                    n++
                    return () => 'ok'
                }
            }
            class ViaProxy {}
            Object.defineProperty(ViaProxy.prototype, 'toJSON', { value: new Proxy(() => 'ok', { apply: hit }), configurable: true })
            for (let x of [Object.defineProperty({}, 'toJSON', { get: hit, enumerable: true }), new Acc(), new ViaProxy(), Object.create(Object.create(trap))]) {
                for (let v of [x, Object.assign(new Error('m'), { x }), Object.assign(new Error('m'), { x: [x] })]) {
                    assert.strict.deepStrictEqual(mask(v) === v, false)
                }
            }
            assert.strict.deepStrictEqual(n, 0)
        })

        it(`a rejected Promise given or thrown by the method, also inside its result, does not become an unhandled rejection`, async function() {
            let got = []
            let on = (err) => got.push(err)
            process.on('unhandledRejection', on)
            try {
                for (let k of ['toString', 'toJSON']) {
                    let c = { n: 0 }
                    let x1 = {
                        [k]: () => {
                            c.n++
                            return Promise.reject(new Error('r1'))
                        }
                    }
                    //JSON.stringify對Promise所得之文字為'{}', 不含秘密
                    assert.strict.deepStrictEqual([mask(x1) === x1, c.n], [true, 1])
                    let x2 = {
                        [k]: () => {
                            throw Promise.reject(new Error('r2'))
                        }
                    }
                    assert.strict.deepStrictEqual(mask(x2) === x2, false)
                }
                let x3 = { toJSON: () => ({ p: Promise.reject(new Error('r3')) }) }
                assert.strict.deepStrictEqual(mask(x3) === x3, true)
                await new Promise((resolve) => setImmediate(() => setImmediate(resolve)))
            }
            finally {
                process.off('unhandledRejection', on)
            }
            assert.strict.deepStrictEqual(got, [])
        })

        it(`a shared connection resource is replaced without calling its methods`, function() {
            let n = 0
            let bare = () => Object.create(null)
            let agent = {
                sockets: bare(),
                freeSockets: bare(),
                requests: bare(),
                toString: () => {
                    n++
                    return 'agent'
                }
            }
            let r = mask(Object.assign(new Error('m'), { agent, list: [agent] }))
            assert.strict.deepStrictEqual([r.agent, r.list, n], ['[Object]', ['[Object]'], 0])
        })

        it(`the check of the results has its own limit of nodes: a clean error with many objects whose toJSON returns an object is still the original object, an endless result needs a copy`, function() {
            class Row {
                constructor(i) {
                    this.i = i
                }

                toJSON() {
                    return { i: this.i, a: 1, b: 2 }
                }
            }
            let e = Object.assign(new Error('m'), { rows: Array.from({ length: 600 }, (v, i) => new Row(i)) })
            assert.strict.deepStrictEqual(mask(e) === e, true)
            let x = { toJSON: () => Array.from({ length: 100000 }, (v, i) => i) }
            assert.strict.deepStrictEqual(mask(x) === x, false)
        })

    })

    diagSuite('maskDiagErr')

})
