import assert from 'assert'
import vm from 'vm'
import getOptReader from '../src/getOptReader.mjs'
import isPlainObj from '../src/isPlainObj.mjs'
import iseint from '../src/iseint.mjs'
import isbol from '../src/isbol.mjs'
import isnum from '../src/isnum.mjs'
import isfun from '../src/isfun.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import { hostileValues, withGetter, revoked, boom } from './tools/hostileValues.mjs'


//第663項(排程第492項批11): 公開之opt讀取函數 getOptReader(tag, opt) (dspec〈輸入參數之檢測機制〉§7之opt解析, K3、V5、V11、K9)
//  收錄: 判準1(使用端w-gis、w-ftp、w-dwdata-ftp各自寫一份「讀取拋錯視為未給」之取鍵; w-dwdata-ftp之optReader含debug警告)、判準2(延伸_optVal之警告出口至非數字種類)、判準3(wsemi內opt鍵型別不符改預設者203處); 見sgud/rule/rulebook_judge_nothrow.md R-OPT-READER-01
//  需求(斷言註解以此編號對應):
//  R1 永不拋錯: opt為任意值(含已撤銷之Proxy)、鍵之存取器拋錯、check拋錯皆不拋錯, 讀取拋錯視為未給
//  R2 rd(key, def, check, desc, defDesc): undefined、null取def; check(v)為true才回原值(檢測之值即使用之值, 不轉換); 其餘取def
//  R3 每個鍵於每次rd只讀一次(V11); debug、funLog於建立時讀一次; funLog只於debug為true時讀
//  R4 debug為true(嚴格)時, 非預期輸入另輸出警告, 固定詞彙不含值(K9): '[<tag>] invalid opt.<key>: must be <desc>, using default <defDesc>'; 出口為funLog(msg, { fn, reason, key })或console.warn; 同一tag、同一key每個行程只警告一次
//  R5 rd.read(key): 安全讀取原值(不檢測、不警告)
//  第774項(排程第770項①; ws774審計報告§3.1、§3.3; dspec §4 V4 使用者2026-11-30裁示丙):
//  R6 opt須為一般物件(isPlainObj同一判定): rd.opt為'absent'|'object'|'invalid'|'unreadable'; 非一般物件或判型拋錯時一般之鍵全部視為未給
//  R7 只讀自有屬性(含不可列舉; 不讀繼承鍵), 每鍵只取一次描述子並快取(Proxy只觸發getOwnPropertyDescriptor, get陷阱不被諮詢), rd/strict/read/status/int共用
//  R8 keys預讀: 建立時依序讀keys之各鍵(快照於入口), 再讀debug、funLog(已讀者不重讀); 未列者首次存取時讀
//  R9 rd.strict: opt為invalid/unreadable拋'invalid opt: must be a readable object'; key非字串拋'invalid opt.?: must be <desc>'; 未給取def; 讀取拋錯或未通過check拋'invalid opt.<key>: must be <desc>'
//  R10 rd.status(key): 'absent'|'given'|'unreadable'(opt非一般物件一律'absent'); key非字串(Symbol等)寬鬆視為未給
//  R11 check回傳Promise視為未通過, 其rejection標記為已處理; debug時讀取拋錯亦警告(reason為'unreadable')
//  R12 rd.int(key, def, spec, desc): iseint(v, spec)判定, 有效者去頭尾空白後以Number取值(同iseint判定所用之值, 不經cint; 排程第917項b輪)(-0為0), 無效或讀取拋錯取def(debug時警告, 預設值描述為String(def))
//  第805項④(K3例外之整數鍵; 使用端回饋: 自組rd.strict＋iseint＋cint(現行轉值不經cint, 值相同)):
//  R13 rd.strictInt(key, def, spec, desc): 判定同R12, 拋錯之條件與訊息同R9(未給取def原樣; 給了而無效、讀取拋錯即拋; opt非一般物件即拋), 有效者轉值同R12(-0為0), 不警告; rd.int不變
//  第1037項①(K3例外之非整數數值鍵):
//  R14 rd.strictNum(key, def, spec, desc): isenum(v, spec)判定(同rd.num), 拋錯之條件與訊息同R9, 有效者以Number取值(-0為0), 未給原樣回傳def, 不警告; rd.num不變
//  第1081項(①④見本檔檔尾之describe; ⑦⑫見test/getOptReaderEnumPath.test.mjs): ①警告結尾未給defDesc為', using the default'; ④rd與rd.strict之check非函數於呼叫當下拋'invalid check: must be a function'; ⑦rd.enum、rd.strictEnum; ⑫rd.strictPath


let hv = hostileValues()
let SECRET = 'SECRET-opt-value-663'


//capture, 暫時攔截console.warn
let capture = (f) => {
    let saved = console.warn
    let out = []
    console.warn = (...a) => out.push(a)
    try {
        f()
    }
    finally {
        console.warn = saved
    }
    return out
}


describe(`getOptReader`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    describe(`R1 永不拋錯`, function() {

        for (let h of hv) {
            it(`opt為 ${h.name}: 不拋錯, 各鍵視為未給(取預設), debug為false`, function() {
                let rd = null
                assert.doesNotThrow(() => {
                    rd = getOptReader('t', h.value)
                })
                let r = null
                assert.doesNotThrow(() => {
                    r = [rd('k663', 5, isnum, 'a number', '5'), rd.read('k663'), rd.debug, rd.funLog] //惡意值夾具之目標物件含鍵a(可讀), 故用夾具中不存在之鍵k663
                })
                assert.ok(r[0] === 5 && r[1] === undefined && r[2] === false && r[3] === null, `reader for ${h.name}`)
            })
        }

        //第774項改: 函數非一般物件(V4丙), 其屬性不再被讀(原釘住「函數視為物件可讀其屬性」)
        it(`opt為非物件(undefined、null、數字、字串、布林)與函數: 不拋錯; 函數非一般物件, 其屬性不讀(視為未給)`, function() {
            for (let v of [undefined, null, 5, 'abc', true, Symbol('s'), 10n]) {
                let rd = getOptReader('t', v)
                assert.strict.deepStrictEqual([rd('a', 'd', (x) => typeof x === 'string', 'a string', `'d'`), rd.read('length'), rd.debug], ['d', undefined, false])
            }
            let f = () => {}
            f.a = 'fromFunction'
            f.debug = true
            let rdf = getOptReader('t', f)
            assert.strict.deepStrictEqual([rdf.read('a'), rdf.status('a'), rdf.opt, rdf.debug], [undefined, 'absent', 'invalid', false])
        })

        it(`鍵之存取器拋錯視為未給(取預設), 其餘鍵照常; debug之存取器拋錯視為false; funLog之存取器拋錯視為null`, function() {
            let rd = getOptReader('t', withGetter({ b: 7 }, 'a'))
            assert.strict.deepStrictEqual([rd('a', 1, isnum, 'a number', '1'), rd('b', 1, isnum, 'a number', '1'), rd.read('a'), rd.read('b')], [1, 7, undefined, 7])
            let rd2 = getOptReader('t', withGetter({ a: 7 }, 'debug'))
            assert.strict.deepStrictEqual([rd2.debug, rd2('a', 1, isnum, 'a number', '1')], [false, 7])
            let rd3 = getOptReader('t', withGetter({ debug: true }, 'funLog'))
            assert.strict.deepStrictEqual([rd3.debug, rd3.funLog], [true, null])
        })

        //第1081項④: check非函數(程式誤用)不再取預設而於呼叫當下拋錯(見R15); 拋錯與回傳非true仍視為非預期(取預設)
        it(`check拋錯、check回傳非true皆視為非預期(取預設)`, function() {
            let rd = getOptReader('t', { a: 3 })
            assert.strict.deepStrictEqual(rd('a', 'd', () => {
                throw new Error(SECRET)
            }, 'x', `'d'`), 'd')
            assert.strict.deepStrictEqual(rd('a', 'd', () => 1, 'x', `'d'`), 'd') //須恰為true
        })

        it(`警告字樣之淨化: tag、key、desc內之C0與C1控制字元、零寬與方向控制字元、孤立代理碼元換成?; 截斷不留孤立代理碼元; tag與key含分隔字元不使去重碰撞`, function() {
            let out = []
            let funLog = (m, info) => out.push([m, info])
            let tag = `a\u{85}b\u{2028}c\u{202e}d\u{200b}e\u{9f}f\u{7f}g\u{0}h`
            getOptReader(tag, { debug: true, funLog, k: 'x' })('k', 1, isnum, 'a\u{2029}number', '1')
            assert.strict.deepStrictEqual(out[0][0], '[a?b?c?d?e?f?g?h] invalid opt.k: must be a?number, using default 1')
            assert.strict.deepStrictEqual(out[0][1], { fn: 'a?b?c?d?e?f?g?h', reason: 'invalid', key: 'k' })
            //截斷於代理對之中間(第64字元為高代理, 其低代理被截掉): 不留孤立代理碼元
            let out2 = []
            let tag2 = 'x'.repeat(63) + '\u{1f600}'
            getOptReader(tag2, { debug: true, funLog: (m) => out2.push(m), k: 'x' })('k', 1, isnum, 'a number', '1')
            assert.strict.deepStrictEqual(out2, [`[${'x'.repeat(63)}?] invalid opt.k: must be a number, using default 1`])
            //去重id: tag為'a|b'、key為'c'與tag為'a'、key為'b|c'為不同項
            let out3 = []
            let fl = (m) => out3.push(m)
            getOptReader('a|b', { debug: true, funLog: fl, c: 'x' })('c', 1, isnum, 'a number', '1')
            getOptReader('a', { 'debug': true, 'funLog': fl, 'b|c': 'x' })('b|c', 1, isnum, 'a number', '1')
            assert.strict.deepStrictEqual(out3.length, 2)
        })

        it(`tag非有效字串(空字串、非字串)時label前綴改用'opt'; 過長之tag只取前64字元`, function() {
            let out = []
            let funLog = (m) => out.push(m)
            for (let tg of ['', 5, null, undefined, {}]) {
                getOptReader(tg, { debug: true, funLog, a: 'x' })('a', 1, isnum, 'a number', '1')
                parseNumOpt.resetWarned()
            }
            assert.strict.deepStrictEqual(out, new Array(5).fill('[opt] invalid opt.a: must be a number, using default 1'))
            let long = 'x'.repeat(100)
            let out2 = []
            getOptReader(long, { debug: true, funLog: (m) => out2.push(m), a: 'x' })('a', 1, isnum, 'a number', '1')
            assert.strict.deepStrictEqual(out2, [`[${'x'.repeat(64)}] invalid opt.a: must be a number, using default 1`])
        })

    })

    describe(`R2 取值與預設`, function() {

        it(`undefined、null取預設; 有效值原樣回傳(不轉換: 字串'5'經isnum仍為字串'5'); 無效取預設`, function() {
            let rd = getOptReader('t', { u: undefined, n: null, ok: 5, str: '5', bad: 'abc', f: false, z: 0, e: '' })
            assert.strict.deepStrictEqual(rd('u', 1, isnum, 'a number', '1'), 1)
            assert.strict.deepStrictEqual(rd('n', 1, isnum, 'a number', '1'), 1)
            assert.strict.deepStrictEqual(rd('miss', 1, isnum, 'a number', '1'), 1)
            assert.strict.deepStrictEqual(rd('ok', 1, isnum, 'a number', '1'), 5)
            assert.strict.deepStrictEqual(rd('str', 1, isnum, 'a number', '1'), '5')
            assert.strict.deepStrictEqual(rd('bad', 1, isnum, 'a number', '1'), 1)
            //null為未給: 即使check全收(含null), 仍取預設且不警告(K3: opt與各鍵為undefined或null時取預設)
            let out = capture(() => {
                let rd2 = getOptReader('t', { debug: true, n: null })
                assert.strict.deepStrictEqual(rd2('n', 1, () => true, 'anything', '1'), 1)
                assert.strict.deepStrictEqual(rd2('n', 1, isnum, 'a number', '1'), 1)
            })
            assert.strict.deepStrictEqual(out, [])
            //假值: false、0、''為給了之值, 經check判定(isbol收false、isnum收0), 不被當未給
            assert.strict.deepStrictEqual([rd('f', true, isbol, 'a boolean', 'true'), rd('z', 9, isnum, 'a number', '9'), rd('e', 'd', (x) => typeof x === 'string', 'a string', `'d'`)], [false, 0, ''])
            assert.strict.deepStrictEqual([rd('f', 1, isnum, 'a number', '1'), rd('z', 'd', isbol, 'a boolean', `'d'`)], [1, 'd'])
        })

        //第774項改: 每鍵只取一次並快取, rd()之後之rd.read()不再重讀(原釘住重讀: reads.a為2)
        it(`每個鍵只讀一次並快取(V4、V11): rd後再rd.read不重讀; debug、funLog於建立時讀一次, funLog僅debug為true時才讀`, function() {
            let reads = { a: 0, debug: 0, funLog: 0 }
            let mk = (o) => {
                let t = { ...o }
                for (let k of Object.keys(reads)) {
                    let v = t[k]
                    Object.defineProperty(t, k, {
                        enumerable: true,
                        get() {
                            reads[k] += 1
                            return v
                        },
                    })
                }
                return t
            }
            let rd = getOptReader('t', mk({ a: 3 }))
            rd('a', 1, isnum, 'a number', '1')
            assert.strict.deepStrictEqual(reads, { a: 1, debug: 1, funLog: 0 })
            assert.strict.deepStrictEqual(rd.read('a'), 3)
            assert.strict.deepStrictEqual(reads, { a: 1, debug: 1, funLog: 0 })
            reads = { a: 0, debug: 0, funLog: 0 }
            let rd2 = getOptReader('t', mk({ a: 'x', debug: true, funLog: () => {} }))
            rd2('a', 1, isnum, 'a number', '1')
            assert.strict.deepStrictEqual(reads, { a: 1, debug: 1, funLog: 1 })
        })

    })

    describe(`R4 debug警告`, function() {

        it(`debug為false(含未給、'true'、1、包裝物件)時非預期輸入靜默改用預設, 不警告`, function() {
            for (let dbg of [undefined, false, 'true', 1, 'yes', new Boolean(true)]) { // eslint-disable-line no-new-wrappers
                let out = capture(() => {
                    let rd = getOptReader('t', { debug: dbg, a: 'x' })
                    assert.strict.deepStrictEqual(rd('a', 1, isnum, 'a number', '1'), 1)
                })
                assert.strict.deepStrictEqual(out, [])
            }
        })

        it(`debug為true: 非預期輸入警告(console.warn), 訊息為固定詞彙且不含輸入值; 同一tag同一key只警告一次(跨建立之reader)`, function() {
            let out = capture(() => {
                let rd = getOptReader('w-demo fn1', { debug: true, a: SECRET })
                assert.strict.deepStrictEqual(rd('a', 1, isnum, 'a number', '1'), 1)
                assert.strict.deepStrictEqual(rd('a', 1, isnum, 'a number', '1'), 1)
                let rd2 = getOptReader('w-demo fn1', { debug: true, a: SECRET })
                rd2('a', 1, isnum, 'a number', '1')
            })
            assert.strict.deepStrictEqual(out, [['[w-demo fn1] invalid opt.a: must be a number, using default 1']])
            assert.ok(!JSON.stringify(out).includes(SECRET), 'the message must not echo the value')
        })

        it(`不同tag、不同key各警告一次; 有效值與未給不警告`, function() {
            let out = capture(() => {
                getOptReader('t1', { debug: true, a: 'x', b: 'y', c: 3 })
                let rd1 = getOptReader('t1', { debug: true, a: 'x', b: 'y', c: 3 })
                rd1('a', 1, isnum, 'a number', '1')
                rd1('b', 1, isnum, 'a number', '1')
                rd1('c', 1, isnum, 'a number', '1')
                rd1('none', 1, isnum, 'a number', '1')
                getOptReader('t2', { debug: true, a: 'x' })('a', 1, isnum, 'a number', '1')
            })
            assert.strict.deepStrictEqual(out.map((a) => a[0]), [
                '[t1] invalid opt.a: must be a number, using default 1',
                '[t1] invalid opt.b: must be a number, using default 1',
                '[t2] invalid opt.a: must be a number, using default 1',
            ])
        })

        it(`funLog為函數時警告只交給它(msg, { fn, reason, key }), 不寫console; funLog非函數時改用console.warn; funLog之同步拋錯與回傳rejection皆忽略`, async function() {
            let got = []
            let out = capture(() => {
                getOptReader('t', { debug: true, funLog: (msg, info) => got.push([msg, info]), a: 'x' })('a', 1, isnum, 'a number', '1')
            })
            assert.strict.deepStrictEqual(out, [])
            assert.strict.deepStrictEqual(got, [['[t] invalid opt.a: must be a number, using default 1', { fn: 't', reason: 'invalid', key: 'a' }]])

            let out2 = capture(() => {
                getOptReader('t2', { debug: true, funLog: 'notfun', a: 'x' })('a', 1, isnum, 'a number', '1')
            })
            assert.strict.deepStrictEqual(out2.length, 1)

            let unhandled = []
            let on = (v) => unhandled.push(v)
            process.on('unhandledRejection', on)
            try {
                let funThrow = () => {
                    throw new Error(SECRET)
                }
                let funReject = () => Promise.reject(new Error(SECRET))
                getOptReader('t3', { debug: true, funLog: funThrow, a: 'x' })('a', 1, isnum, 'a number', '1')
                getOptReader('t4', { debug: true, funLog: funReject, a: 'x' })('a', 1, isnum, 'a number', '1')
                await new Promise((resolve) => setImmediate(resolve))
                await new Promise((resolve) => setImmediate(resolve))
            }
            finally {
                process.off('unhandledRejection', on)
            }
            assert.strict.deepStrictEqual(unhandled, [])
        })

        it(`desc、defDesc非字串時改用固定詞彙; 訊息只含tag、key、desc、defDesc`, function() {
            let out = capture(() => {
                getOptReader('t', { debug: true, a: 'x' })('a', 1, isnum, undefined, undefined)
            })
            assert.strict.deepStrictEqual(out.map((a) => a[0]), ['[t] invalid opt.a: must be a valid value, using the default'])
        })

    })

    describe(`R5 rd.read`, function() {

        it(`rd.read回傳原值(不檢測、不警告、不改用預設), 未給為undefined, 讀取拋錯為undefined`, function() {
            let out = capture(() => {
                let rd = getOptReader('t', { debug: true, a: SECRET, n: null, o: { x: 1 } })
                assert.strict.deepStrictEqual([rd.read('a'), rd.read('n'), rd.read('o'), rd.read('none')], [SECRET, null, { x: 1 }, undefined])
            })
            assert.strict.deepStrictEqual(out, [])
        })

    })

    describe(`公開性與重設`, function() {

        it(`getOptReader為函數, 具resetWarned(供測試重設已警告之紀錄)`, function() {
            assert.ok(isfun(getOptReader) && isfun(getOptReader.resetWarned))
            let out = capture(() => {
                getOptReader('t', { debug: true, a: 'x' })('a', 1, isnum, 'a number', '1')
                getOptReader.resetWarned()
                getOptReader('t', { debug: true, a: 'x' })('a', 1, isnum, 'a number', '1')
            })
            assert.strict.deepStrictEqual(out.length, 2)
        })

    })

    //規格: getOptReader之JSDoc規則6(第747項②): 通過檢測之值原樣回傳(陣列以參照回傳); 檢測當下之副本以check內複製並檢測副本之作法取得, 複製拋錯視為非預期而取預設
    describe(`陣列型之鍵: 參照回傳與檢測當下之副本(規則6)`, function() {

        let snapReader = () => {
            let st = { names: [] }
            let ok = (v) => {
                let c = Array.isArray(v) ? [...v] : null
                if (c === null || c.length > 3 || !c.every((s) => typeof s === 'string' && s !== '')) {
                    return false
                }
                st.names = c
                return true
            }
            return { st, ok }
        }

        it(`the value that passed check is returned as is (the same array, not a copy)`, function() {
            let src = ['a', 'b']
            let { ok } = snapReader()
            assert.strict.strictEqual(getOptReader('t', { names: src })('names', [], ok, 'an array of at most 3 non-empty strings', '[]'), src)
        })

        it(`copying inside check gives the snapshot taken at the check, unaffected by later changes of the given array`, function() {
            let src = ['a', 'b']
            let { st, ok } = snapReader()
            getOptReader('t', { names: src })('names', [], ok, 'an array of at most 3 non-empty strings', '[]')
            src.push('')
            src[0] = 'z'
            assert.strict.deepStrictEqual(st.names, ['a', 'b'])
        })

        it(`each element is read once (by the copy), and a copy that throws (revoked Proxy) falls back to the default without throwing`, function() {
            let reads = 0
            let arr = new Proxy(['a', 'b'], {
                get(t, k, r) {
                    if (k === '0' || k === '1') {
                        reads++
                    }
                    return Reflect.get(t, k, r)
                },
            })
            let { st, ok } = snapReader()
            getOptReader('t', { names: arr })('names', [], ok, 'an array of at most 3 non-empty strings', '[]')
            assert.strict.deepStrictEqual(st.names, ['a', 'b'])
            assert.strict.strictEqual(reads, 2)
            let p = Proxy.revocable([], {})
            p.revoke()
            let s2 = snapReader()
            assert.strict.deepStrictEqual(getOptReader('t', { names: p.proxy })('names', [], s2.ok, 'an array of at most 3 non-empty strings', '[]'), [])
            assert.strict.deepStrictEqual(s2.st.names, [])
        })

    })

    //以下為第774項(R6~R12)

    let MSG_OPT = 'invalid opt: must be a readable object'
    let isRet = (v) => iseint(v, { min: 0 })

    //counting, 計數各陷阱之Proxy(over內之陷阱改用指定處置, 其餘走Reflect); log記錄getOwnPropertyDescriptor之鍵順序
    let TRAPS = ['get', 'set', 'has', 'ownKeys', 'getPrototypeOf', 'getOwnPropertyDescriptor', 'defineProperty', 'deleteProperty', 'isExtensible', 'preventExtensions', 'setPrototypeOf']
    let counting = (target, over = {}) => {
        let cnt = {}
        let log = []
        let h = {}
        for (let t of TRAPS) {
            h[t] = (...a) => {
                cnt[t] = (cnt[t] || 0) + 1
                if (t === 'getOwnPropertyDescriptor') {
                    log.push(a[1])
                }
                if (over[t]) {
                    return over[t](...a)
                }
                return Reflect[t](...a)
            }
        }
        return { p: new Proxy(target, h), cnt, log }
    }

    //strictOutcome, 執行rd.strict並回傳['ok', 值]或['throw', 訊息](訊息為固定字串, 不含值)
    let strictOutcome = (f) => {
        try {
            return ['ok', f()]
        }
        catch (err) {
            return ['throw', err instanceof Error ? err.message : 'non-Error']
        }
    }

    //ws774審計報告§3.3預期結果表, 丙欄(V4使用者2026-11-30裁示): [列號, 說明, 產生opt, rd.opt, rd('retries')之結果, retries鍵之狀態]
    //代表鍵retries(預設3, 非負整數); rd.strict於opt為invalid/unreadable時拒MSG_OPT, 鍵讀取拋錯時拒鍵層訊息, 其餘同rd
    let ROWS = [
        [1, 'undefined', () => undefined, 'absent', 3, 'absent'],
        [2, 'null', () => null, 'absent', 3, 'absent'],
        [3, '{}', () => ({}), 'object', 3, 'absent'],
        [4, '[]', () => [], 'invalid', 3, 'absent'],
        [5, `'x'`, () => 'x', 'invalid', 3, 'absent'],
        [6, '1', () => 1, 'invalid', 3, 'absent'],
        [7, 'true', () => true, 'invalid', 3, 'absent'],
        [8, 'Object.create(null) with retries 0', () => Object.assign(Object.create(null), { retries: 0 }), 'object', 0, 'given'],
        [9, 'new Object() with retries 0', () => Object.assign(new Object(), { retries: 0 }), 'object', 0, 'given'], // eslint-disable-line no-new-object
        [10, 'class instance with own retries 0 (changed: was 0)', () => {
            class C {
                constructor() {
                    this.retries = 0
                }
            }
            return new C()
        }, 'invalid', 3, 'absent'],
        [11, 'Map with entry retries 0', () => new Map([['retries', 0]]), 'invalid', 3, 'absent'],
        [12, 'function with property retries 0 (changed)', () => Object.assign(() => {}, { retries: 0 }), 'invalid', 3, 'absent'],
        [13, 'array with property retries 0 (changed)', () => Object.assign([], { retries: 0 }), 'invalid', 3, 'absent'],
        [14, 'frozen plain object', () => Object.freeze({ retries: 0 }), 'object', 0, 'given'],
        [15, 'plain object with Symbol.toStringTag', () => ({ retries: 0, [Symbol.toStringTag]: 'Array' }), 'object', 0, 'given'],
        [16, 'non-enumerable own retries 0', () => Object.defineProperty({}, 'retries', { value: 0, enumerable: false }), 'object', 0, 'given'],
        [17, 'plain object of another realm', () => vm.runInNewContext('({ retries: 0 })'), 'object', 0, 'given'],
        [18, 'Proxy whose get throws, target {}', () => new Proxy({}, { get: boom }), 'object', 3, 'absent'],
        [19, 'Proxy whose get throws, target {retries:0} (get trap not consulted)', () => new Proxy({ retries: 0 }, { get: boom }), 'object', 0, 'given'],
        [20, 'Proxy whose getPrototypeOf throws', () => new Proxy({ retries: 0 }, { getPrototypeOf: boom }), 'unreadable', 3, 'absent'],
        [21, 'Proxy whose ownKeys throws (ownKeys not called)', () => new Proxy({ retries: 0 }, { ownKeys: boom }), 'object', 0, 'given'],
        [22, 'Proxy whose getOwnPropertyDescriptor throws (key level)', () => new Proxy({ retries: 0 }, { getOwnPropertyDescriptor: boom }), 'object', 3, 'unreadable'],
        [23, 'retries is a throwing getter (key level)', () => withGetter({}, 'retries'), 'object', 3, 'unreadable'],
        [24, 'revoked Proxy', () => revoked({}), 'unreadable', 3, 'absent'],
    ]

    describe(`R6 opt本身: §3.3預期結果表(丙)`, function() {

        for (let [no, title, mk, wOpt, wVal, wStatus] of ROWS) {
            it(`#${no} ${title}: rd.opt '${wOpt}', rd/rd.int ${wVal}, status '${wStatus}', rd.strict ${wOpt === 'invalid' || wOpt === 'unreadable' ? 'rejects the opt' : (wStatus === 'unreadable' ? 'rejects the key' : `gives ${wVal}`)}`, function() {
                let rd = getOptReader('t', mk())
                assert.ok(rd.opt === wOpt, `rd.opt of #${no}`)
                assert.ok(rd('retries', 3, isRet, 'a non-negative integer', '3') === wVal, `rd of #${no}`)
                assert.ok(rd.int('retries', 3, { min: 0 }, 'a non-negative integer') === wVal, `rd.int of #${no}`)
                assert.ok(rd.status('retries') === wStatus, `rd.status of #${no}`)
                let out = strictOutcome(() => rd.strict('retries', 3, isRet, 'a non-negative integer'))
                let want = (wOpt === 'invalid' || wOpt === 'unreadable') ? ['throw', MSG_OPT] : (wStatus === 'unreadable' ? ['throw', 'invalid opt.retries: must be a non-negative integer'] : ['ok', wVal])
                assert.strict.deepStrictEqual(out, want)
            })
        }

        it(`#25 一般物件帶K3例外鍵而無效(fdData為''): rd.strict拒'invalid opt.fdData: must be a non-empty string', rd取預設`, function() {
            let rd = getOptReader('t', { fdData: '' })
            let ok = (v) => typeof v === 'string' && v !== ''
            assert.strict.deepStrictEqual(strictOutcome(() => rd.strict('fdData', './data', ok, 'a non-empty string')), ['throw', 'invalid opt.fdData: must be a non-empty string'])
            assert.strict.deepStrictEqual(rd('fdData', './data', ok, 'a non-empty string', `'./data'`), './data')
        })

        it(`#26 類別實例帶K3例外鍵(fdData為'./x'): rd.strict拒MSG_OPT(不取'./x', 亦不取預設'./data'而寫到他處)`, function() {
            class C {
                constructor() {
                    this.fdData = './x'
                }
            }
            let rd = getOptReader('t', new C())
            assert.strict.deepStrictEqual(strictOutcome(() => rd.strict('fdData', './data', (v) => typeof v === 'string' && v !== '', 'a non-empty string')), ['throw', MSG_OPT])
        })

        it(`rd.opt之'object'與isPlainObj同一判定(惡意值集、表列之opt): 非undefined、null者 rd.opt === 'object' 恰為 isPlainObj(opt)`, function() {
            let vs = [...hostileValues().map((h) => h.value), ...ROWS.map((r) => r[2]())].filter((v) => v !== undefined && v !== null)
            let bad = []
            for (let i = 0; i < vs.length; i++) {
                if ((getOptReader('t', vs[i]).opt === 'object') !== isPlainObj(vs[i])) {
                    bad.push(i)
                }
            }
            assert.strict.deepStrictEqual(bad, [])
        })

        it(`已撤銷之函數Proxy: typeof為function而不經陷阱, 判為非一般物件(rd.opt 'invalid'), rd.strict拒MSG_OPT; 已撤銷之物件Proxy為'unreadable'`, function() {
            let rf = getOptReader('t', revoked(function() {}))
            let ro = getOptReader('t', revoked({}))
            assert.strict.deepStrictEqual([rf.opt, ro.opt, strictOutcome(() => rf.strict('a', 1, isnum, 'a number'))], ['invalid', 'unreadable', ['throw', MSG_OPT]])
        })

        it(`opt為非一般物件或不可讀時: 自有之debug與funLog亦不讀(rd.debug為false、不警告)`, function() {
            let out = capture(() => {
                for (let o of [Object.assign([], { debug: true, a: 'x' }), Object.assign(() => {}, { debug: true, a: 'x' }), new Map([['debug', true]])]) {
                    let rd = getOptReader('t', o)
                    assert.ok(rd.debug === false && rd.funLog === null && rd('a', 1, isnum, 'a number', '1') === 1, 'debug of a non-plain opt')
                }
            })
            assert.strict.deepStrictEqual(out, [])
        })

    })

    describe(`R7 只讀自有屬性、每鍵只取一次描述子並快取`, function() {

        it(`Proxy只觸發getPrototypeOf(判型)與getOwnPropertyDescriptor(每鍵一次); get、has、ownKeys、set等不被觸發; 同鍵經rd、rd.read、rd.status、rd.strict、rd.int共用一次`, function() {
            let { p, cnt, log } = counting({ a: 5 })
            let rd = getOptReader('t', p)
            assert.strict.deepStrictEqual([
                rd('a', 1, isnum, 'a number', '1'),
                rd('a', 1, isnum, 'a number', '1'),
                rd.read('a'),
                rd.status('a'),
                rd.strict('a', 1, isnum, 'a number'),
                rd.int('a', 1, {}, 'an integer'),
            ], [5, 5, 5, 'given', 5, 5])
            assert.strict.deepStrictEqual(cnt, { getPrototypeOf: 1, getOwnPropertyDescriptor: 2 })
            assert.strict.deepStrictEqual(log, ['debug', 'a'])
        })

        it(`存取器之getter只呼叫一次且this為opt; 只有setter之存取器為未給`, function() {
            let calls = []
            let o = {}
            Object.defineProperty(o, 'a', {
                get() {
                    calls.push(this)
                    return 7
                },
                enumerable: true,
            })
            Object.defineProperty(o, 's', { set() {}, enumerable: true }) // eslint-disable-line accessor-pairs
            let rd = getOptReader('t', o)
            assert.strict.deepStrictEqual([rd('a', 1, isnum, 'a number', '1'), rd.read('a'), rd.status('a'), rd.status('s'), rd.read('s')], [7, 7, 'given', 'absent', undefined])
            assert.ok(calls.length === 1 && calls[0] === o, 'getter called once with this === opt')
        })

        it(`繼承鍵不讀(含Object.prototype上之鍵與被汙染之鍵, 含debug); 他realm之一般物件之原型鍵亦不讀`, function() {
            /* eslint-disable no-extend-native */
            Object.prototype.k774inherit = 'inherited'
            Object.prototype.debug = true
            try {
                let rd = getOptReader('t', { own: 1 })
                assert.strict.deepStrictEqual([rd.read('k774inherit'), rd.status('k774inherit'), rd.debug, rd.read('toString'), rd.read('constructor'), rd.read('hasOwnProperty'), rd.read('own')], [undefined, 'absent', false, undefined, undefined, undefined, 1])
                let rdNull = getOptReader('t', Object.assign(Object.create(null), { own: 1 }))
                assert.strict.deepStrictEqual([rdNull.read('k774inherit'), rdNull.read('own')], [undefined, 1])
            }
            finally {
                delete Object.prototype.k774inherit
                delete Object.prototype.debug
            }
            /* eslint-enable no-extend-native */
            let rdRealm = getOptReader('t', vm.runInNewContext('({ a: 1 })'))
            assert.strict.deepStrictEqual([rdRealm.read('a'), rdRealm.read('constructor'), rdRealm.read('toString')], [1, undefined, undefined])
        })

        it(`自有之null與undefined為未給(status 'absent'), rd.read照回其值; 不可列舉之自有屬性照讀`, function() {
            let o = { n: null, u: undefined }
            Object.defineProperty(o, 'hid', { value: 'h', enumerable: false })
            let rd = getOptReader('t', o)
            assert.strict.deepStrictEqual([rd.status('n'), rd.read('n'), rd.status('u'), rd.read('u'), rd.status('hid'), rd.read('hid'), rd('n', 'd', () => true, 'x', 'd')], ['absent', null, 'absent', undefined, 'given', 'h', 'd'])
        })

        it(`快照: 首次讀取後opt被改寫或刪除不影響其後之讀取; 未讀過之鍵於首次存取時讀(見改寫後之值)`, function() {
            let o = { a: 1 }
            let rd = getOptReader('t', o)
            assert.strict.deepStrictEqual(rd('a', 0, isnum, 'a number', '0'), 1)
            o.a = 2
            o.b = 3
            assert.strict.deepStrictEqual([rd('a', 0, isnum, 'a number', '0'), rd.read('a'), rd.read('b')], [1, 1, 3])
            delete o.a
            assert.strict.deepStrictEqual([rd.status('a'), rd.read('a')], ['given', 1])
        })

        it(`讀取拋錯之鍵: status 'unreadable'、rd.read為undefined, 只讀一次(不重試)`, function() {
            let n = 0
            let o = {}
            Object.defineProperty(o, 'a', {
                get() {
                    n++
                    throw new Error(SECRET)
                },
            })
            let rd = getOptReader('t', o)
            assert.strict.deepStrictEqual([rd.status('a'), rd.read('a'), rd('a', 1, isnum, 'a number', '1'), rd.int('a', 2, {}, 'an integer')], ['unreadable', undefined, 1, 2])
            assert.strict.deepStrictEqual(n, 1)
        })

        it(`陷阱回傳不合Proxy不變式之描述子(引擎拋TypeError)視為讀取拋錯`, function() {
            let t = {}
            Object.defineProperty(t, 'a', { value: 1, configurable: false })
            let p = new Proxy(t, {
                getOwnPropertyDescriptor() {
                    return undefined //不可設定之自有屬性回報為不存在: 違反不變式
                },
            })
            let rd = getOptReader('t', p)
            assert.strict.deepStrictEqual([rd.opt, rd.status('a'), rd('a', 9, isnum, 'a number', '9')], ['object', 'unreadable', 9])
        })

    })

    describe(`R8 keys預讀`, function() {

        it(`依keys之順序預讀(重複者只讀一次), 再讀debug與funLog(已讀者不重讀); 建立後不再讀已預讀之鍵`, function() {
            let { p, log } = counting({ a: 1, b: 2, debug: true, funLog: () => {} })
            let rd = getOptReader('t', p, { keys: ['b', 'a', 'debug', 'b'] })
            assert.strict.deepStrictEqual(log, ['b', 'a', 'debug', 'funLog'])
            rd('a', 0, isnum, 'a number', '0')
            rd.read('b')
            rd.strict('debug', false, isbol, 'a boolean')
            assert.strict.deepStrictEqual(log, ['b', 'a', 'debug', 'funLog'])
        })

        it(`未給keys: 建立時只讀debug(debug非true不讀funLog), 其餘鍵於首次存取時讀`, function() {
            let { p, log } = counting({ a: 1, funLog: () => {} })
            let rd = getOptReader('t', p)
            assert.strict.deepStrictEqual(log, ['debug'])
            rd('a', 0, isnum, 'a number', '0')
            assert.strict.deepStrictEqual(log, ['debug', 'a'])
        })

        it(`快照於入口: keys內之鍵於建立後被改寫不影響, 未列之鍵於首次存取時讀(見改寫後之值)`, function() {
            let o = { a: 1, c: 1 }
            let rd = getOptReader('t', o, { keys: ['a'] })
            o.a = 2
            o.c = 2
            assert.strict.deepStrictEqual([rd('a', 0, isnum, 'a number', '0'), rd('c', 0, isnum, 'a number', '0')], [1, 2])
        })

        it(`keys內之鍵於建立時不存在: 其「未給」亦為快照(其後補上之值不讀)`, function() {
            let o = {}
            let rd = getOptReader('t', o, { keys: ['a'] })
            o.a = 5
            assert.strict.deepStrictEqual([rd.status('a'), rd.read('a'), rd('a', 1, isnum, 'a number', '1')], ['absent', undefined, 1])
        })

        it(`keys預讀時讀取拋錯之鍵: 其後rd.strict拒鍵層訊息、rd取預設(拋錯之getter只呼叫一次)`, function() {
            let n = 0
            let o = {}
            Object.defineProperty(o, 'fdData', {
                get() {
                    n++
                    throw new Error(SECRET)
                },
            })
            let rd = getOptReader('t', o, { keys: ['fdData'] })
            assert.strict.deepStrictEqual(n, 1)
            assert.strict.deepStrictEqual(strictOutcome(() => rd.strict('fdData', './data', (v) => typeof v === 'string', 'a non-empty string')), ['throw', 'invalid opt.fdData: must be a non-empty string'])
            assert.strict.deepStrictEqual([rd('fdData', './data', (v) => typeof v === 'string', 'a string', `'./data'`), n], ['./data', 1])
        })

        it(`同一鍵先讀取拋錯(unreadable)後再以他種check讀: 警告只一次(去重以tag與key)`, function() {
            let got = []
            let rd = getOptReader('t2', withGetter({ debug: true, funLog: (m, info) => got.push(info.reason) }, 'a'))
            rd('a', 1, isnum, 'a number', '1')
            rd('a', 1, isbol, 'a boolean', '1')
            rd.int('a', 1, {}, 'an integer')
            assert.strict.deepStrictEqual(got, ['unreadable'])
        })

        it(`keys非陣列、第3參數非一般物件或不可讀、keys為存取器(不呼叫)、元素非字串: 略過且不拋錯`, function() {
            let getterCalls = 0
            let ropts = [
                undefined, null, 'a', ['a'], { keys: 'a' }, { keys: new Set(['a']) }, revoked({}),
                Object.defineProperty({}, 'keys', {
                    get() {
                        getterCalls++
                        return ['a']
                    },
                }),
            ]
            for (let ro of [...ropts, ...hostileValues().map((h) => h.value)]) {
                let { p, log } = counting({ a: 1 })
                assert.doesNotThrow(() => getOptReader('t', p, ro))
                assert.strict.deepStrictEqual(log, ['debug'])
            }
            assert.strict.deepStrictEqual(getterCalls, 0)
            let { p, log } = counting({ a: 1 })
            getOptReader('t', p, { keys: [1, Symbol('s'), null, 'a', {}] })
            assert.strict.deepStrictEqual(log, ['a', 'debug'])
        })

        it(`keys為讀取元素即拋錯之Proxy陣列: 已取得之鍵照預讀, 其餘略過, 不拋錯`, function() {
            let ks = new Proxy(['a', 'b', 'c'], {
                get(t, k, r) {
                    if (k === '1') {
                        throw new Error('boom')
                    }
                    return Reflect.get(t, k, r)
                },
            })
            let { p, log } = counting({ a: 1, b: 2, c: 3 })
            assert.doesNotThrow(() => getOptReader('t', p, { keys: ks }))
            assert.strict.deepStrictEqual(log, ['a', 'debug'])
        })

        it(`keys至多預讀1024個(其後之鍵改為首次存取時讀)`, function() {
            let ks = Array.from({ length: 1030 }, (v, i) => `k${i}`)
            let { p, log } = counting({})
            let rd = getOptReader('t', p, { keys: ks })
            assert.strict.deepStrictEqual([log.length, log[0], log[1023], log[1024]], [1025, 'k0', 'k1023', 'debug'])
            rd.read('k1029')
            assert.strict.deepStrictEqual(log.length, 1026)
        })

        it(`opt非一般物件時keys不讀任何鍵(函數之存取器不被呼叫)`, function() {
            let n = 0
            let f = () => {}
            Object.defineProperty(f, 'a', {
                get() {
                    n++
                    return 1
                },
            })
            let rd = getOptReader('t', f, { keys: ['a', 'debug'] })
            assert.strict.deepStrictEqual([n, rd.read('a'), rd.status('a')], [0, undefined, 'absent'])
        })

    })

    describe(`R9 rd.strict`, function() {

        let isstr = (v) => typeof v === 'string'

        it(`未給(鍵不存在、undefined、null; opt為undefined、null)取def(原樣回傳def, 不檢測)`, function() {
            let def = { d: 1 }
            for (let o of [undefined, null, {}, { a: undefined }, { a: null }]) {
                assert.ok(getOptReader('t', o).strict('a', def, () => false, 'never') === def, 'absent gives def')
            }
        })

        it(`通過check原樣回傳(同一參照); check拋錯、回傳非true(false、1、'true')皆拒'invalid opt.<key>: must be <desc>'(check非函數另見第1081項④: 呼叫時即拋'invalid check: must be a function')`, function() {
            let v = ['x']
            let rd = getOptReader('t', { a: v, b: 'b' })
            assert.ok(rd.strict('a', null, Array.isArray, 'an array') === v, 'same reference')
            for (let ck of [() => false, () => 1, () => 'true', () => {
                throw new Error(SECRET)
            }]) {
                assert.strict.deepStrictEqual(strictOutcome(() => rd.strict('b', '', ck, 'a string')), ['throw', 'invalid opt.b: must be a string'])
            }
        })

        it(`opt為非一般物件(陣列、函數、類別實例、Map、原始值)或不可讀(已撤銷之Proxy、getPrototypeOf陷阱拋錯)即拒MSG_OPT(不論鍵是否存在)`, function() {
            class C {}
            let os = [[], () => {}, new C(), new Map(), 'x', 0, false, revoked({}), new Proxy({}, { getPrototypeOf: boom }), ...hostileValues().filter((h) => h.unjudgeable && h.name !== 'toStringTag-getter-throws').map((h) => h.value)]
            for (let o of os) {
                assert.strict.deepStrictEqual(strictOutcome(() => getOptReader('t', o).strict('a', 'd', isstr, 'a string')), ['throw', MSG_OPT])
            }
        })

        it(`key非字串(Symbol、數字、物件)為程式誤用: 拒'invalid opt.?: must be <desc>'(opt未給亦然; 自有之Symbol鍵不讀)`, function() {
            let sym = Symbol('s')
            for (let o of [{ [sym]: 'v', 1: 'one' }, undefined]) {
                let rd = getOptReader('t', o)
                for (let k of [sym, 1, {}, null]) {
                    assert.strict.deepStrictEqual(strictOutcome(() => rd.strict(k, 'd', isstr, 'a string')), ['throw', 'invalid opt.?: must be a string'])
                }
            }
        })

        it(`訊息只含程式常數: 不含值(含check拋出之訊息); desc非字串改用'a valid value'; key與desc之控制字元換成?; 拋Error(非TypeError)`, function() {
            let rd = getOptReader('t', { 'a': SECRET, 'k\u{202e}x': 1 })
            let out = strictOutcome(() => rd.strict('a', '', () => {
                throw new Error(SECRET)
            }, undefined))
            assert.strict.deepStrictEqual(out, ['throw', 'invalid opt.a: must be a valid value'])
            assert.strict.deepStrictEqual(strictOutcome(() => rd.strict('k\u{202e}x', '', isstr, 'a\u{0}string')), ['throw', 'invalid opt.k?x: must be a?string'])
            try {
                rd.strict('a', '', isnum, 'a number')
                assert.fail('should throw')
            }
            catch (err) {
                assert.ok(err.constructor === Error && !String(err.message).includes(SECRET), 'Error without the value')
            }
        })

        it(`不警告(debug為true亦然): 拒絕以拋錯告知, 不另寫console或funLog`, function() {
            let got = []
            let out = capture(() => {
                let rd = getOptReader('t', { debug: true, funLog: (m) => got.push(m), a: 5 })
                strictOutcome(() => rd.strict('a', '', isstr, 'a string'))
                strictOutcome(() => rd.strict(Symbol('s'), '', isstr, 'a string'))
            })
            assert.strict.deepStrictEqual([out, got], [[], []])
        })

    })

    describe(`R10 rd.status與非字串之鍵(寬鬆)`, function() {

        it(`status: given/absent/unreadable; opt非一般物件時一律absent`, function() {
            let rd = getOptReader('t', withGetter({ g: 0, f: false, e: '' }, 'x'))
            assert.strict.deepStrictEqual([rd.status('g'), rd.status('f'), rd.status('e'), rd.status('none'), rd.status('x')], ['given', 'given', 'given', 'absent', 'unreadable'])
            let rdArr = getOptReader('t', Object.assign([], { g: 1 }))
            assert.strict.deepStrictEqual([rdArr.status('g'), rdArr.status('length'), rdArr.status('0')], ['absent', 'absent', 'absent'])
        })

        it(`key非字串(Symbol、數字): rd取def、rd.int取def、status為absent、rd.read為undefined(不讀自有之Symbol鍵與數字鍵)`, function() {
            let sym = Symbol('s')
            let rd = getOptReader('t', { [sym]: 5, 1: 5 })
            for (let k of [sym, 1]) {
                assert.strict.deepStrictEqual([rd(k, 'd', isnum, 'a number', 'd'), rd.int(k, 7, {}, 'an integer'), rd.status(k), rd.read(k)], ['d', 7, 'absent', undefined])
            }
        })

    })

    describe(`R11 Promise之check與讀取拋錯之警告`, function() {

        it(`check回傳Promise(resolve為true、async函數、reject)皆視為未通過: rd取def、rd.strict拒; reject不成為未處理之rejection`, async function() {
            let unhandled = []
            let on = (v) => unhandled.push(v)
            process.on('unhandledRejection', on)
            try {
                let rd = getOptReader('t', { a: 'x' })
                assert.strict.deepStrictEqual([
                    rd('a', 'd', () => Promise.resolve(true), 'x', 'd'),
                    rd('a', 'd', async () => true, 'x', 'd'),
                    rd('a', 'd', () => Promise.reject(new Error(SECRET)), 'x', 'd'),
                ], ['d', 'd', 'd'])
                assert.strict.deepStrictEqual(strictOutcome(() => rd.strict('a', 'd', () => Promise.reject(new Error(SECRET)), 'a string')), ['throw', 'invalid opt.a: must be a string'])
                assert.strict.deepStrictEqual(strictOutcome(() => rd.strict('a', 'd', async () => true, 'a string')), ['throw', 'invalid opt.a: must be a string'])
                await new Promise((resolve) => setImmediate(resolve))
                await new Promise((resolve) => setImmediate(resolve))
            }
            finally {
                process.off('unhandledRejection', on)
            }
            assert.strict.deepStrictEqual(unhandled.length, 0)
        })

        it(`debug為true時讀取拋錯之鍵亦警告(第774項改: 原不警告), reason為'unreadable', 訊息同格式且不含值; 同鍵只警告一次`, function() {
            let got = []
            let o = withGetter({ debug: true, funLog: (m, info) => got.push([m, info]) }, 'a')
            let rd = getOptReader('t774', o)
            assert.strict.deepStrictEqual([rd('a', 1, isnum, 'a number', '1'), rd('a', 1, isnum, 'a number', '1')], [1, 1])
            assert.strict.deepStrictEqual(got, [['[t774] invalid opt.a: must be a number, using default 1', { fn: 't774', reason: 'unreadable', key: 'a' }]])
        })

        it(`debug之存取器拋錯視為false: 讀取拋錯之鍵不警告`, function() {
            let out = capture(() => {
                let rd = getOptReader('t', withGetter(withGetter({}, 'debug'), 'a'))
                assert.strict.deepStrictEqual([rd.debug, rd('a', 1, isnum, 'a number', '1')], [false, 1])
            })
            assert.strict.deepStrictEqual(out, [])
        })

    })

    describe(`R12 rd.int`, function() {

        let SPEC = { min: 0, max: 2000 }

        it(`有效(數字或數字字串)轉為數值(去頭尾空白後以Number取值): '20'→20、' 7 '→7、'1e3'→1000、'-0'→0、-0→0(非-0)、5→5`, function() {
            let rd = getOptReader('t', { s: '20', w: ' 7 ', e: '1e3', mz: '-0', nz: -0, n: 5 })
            let r = ['s', 'w', 'e', 'mz', 'nz', 'n'].map((k) => rd.int(k, 99, SPEC, 'an integer from 0 to 2000'))
            assert.strict.deepStrictEqual(r, [20, 7, 1000, 0, 0, 5])
            assert.ok(r.every((x) => typeof x === 'number') && Object.is(r[3], 0) && Object.is(r[4], 0), 'numbers without -0')
        })

        it(`無效(非整數、超出範圍、'0x10'、包裝物件、bigint、空字串、布林、物件、NaN、Infinity)、未給、讀取拋錯、opt非一般物件: 原樣回傳def`, function() {
            let def = { d: 1 }
            let vals = [5.5, -1, 3000, '0x10', new Number(5), 5n, '', 'abc', true, {}, [], NaN, Infinity] // eslint-disable-line no-new-wrappers
            for (let v of vals) {
                assert.ok(getOptReader('t', { a: v }).int('a', def, SPEC, 'an integer') === def, `invalid value ${typeof v}`)
            }
            for (let o of [undefined, { a: null }, {}, withGetter({}, 'a'), Object.assign([], { a: 5 }), Object.assign(() => {}, { a: 5 })]) {
                assert.ok(getOptReader('t', o).int('a', def, SPEC, 'an integer') === def, 'absent or unreadable')
            }
        })

        it(`spec交iseint判定(範圍外取def); spec為惡意值不拋錯(iseint之opt視為未給)`, function() {
            let rd = getOptReader('t', { a: '15' })
            assert.strict.deepStrictEqual([rd.int('a', 0, { max: 10 }, 'x'), rd.int('a', 0, { min: 10 }, 'x')], [0, 15])
            for (let h of hostileValues()) {
                assert.doesNotThrow(() => getOptReader('t', { a: '15' }).int('a', 0, h.value, 'x'))
            }
        })

        it(`debug為true時無效值警告: 預設值描述為String(def)(數字、null; -0為'0'), 其他種類之def用'the default'`, function() {
            let got = []
            let fl = (m) => got.push(m)
            getOptReader('ti', { debug: true, funLog: fl, a: 'x', b: 'x', c: 'x', d: 'x' }).int('a', 100, { min: 1, max: 1000 }, 'an integer from 1 to 1000')
            getOptReader('ti', { debug: true, funLog: fl, b: 'x' }).int('b', -0, {}, 'an integer')
            getOptReader('ti', { debug: true, funLog: fl, c: 'x' }).int('c', null, {}, 'an integer')
            getOptReader('ti', { debug: true, funLog: fl, d: 'x' }).int('d', { o: 1 }, {}, 'an integer')
            assert.strict.deepStrictEqual(got, [
                '[ti] invalid opt.a: must be an integer from 1 to 1000, using default 100',
                '[ti] invalid opt.b: must be an integer, using default 0',
                '[ti] invalid opt.c: must be an integer, using default null',
                '[ti] invalid opt.d: must be an integer, using the default',
            ])
        })

    })

    describe(`R13 rd.strictInt(第805項④)`, function() {

        //規格: getOptReader之JSDoc規則10「rd.strictInt(key, def, spec, desc)嚴格版之整數讀取: 判定同規則6(iseint(v, spec)), 拋錯之條件與訊息同規則5(opt為'invalid'或'unreadable'拋'invalid opt: must be a readable object'; key非字串拋'invalid opt.?: must be <desc>'; 讀取拋錯或未通過判定拋'invalid opt.<key>: must be <desc>'; 訊息不含傳入之值, 不警告); 未給(undefined、null)原樣回傳def; 有效者轉為數值後回傳(同規則6，-0為0)。rd.int之行為不變」
        let SPEC = { min: 0, max: 2000 }
        let DESC = 'an integer from 0 to 2000'
        let MSG = `invalid opt.a: must be ${DESC}`
        let msgOf = (f) => {
            try {
                f()
            }
            catch (err) {
                return err instanceof Error ? err.message : 'not an Error'
            }
            return 'no throw'
        }

        it(`有效(數字或數字字串)轉為數值(去頭尾空白後以Number取值): '20'→20、' 7 '→7、'1e3'→1000、'-0'→0、-0→0(非-0)、5→5`, function() {
            let rd = getOptReader('t', { s: '20', w: ' 7 ', e: '1e3', mz: '-0', nz: -0, n: 5 })
            let r = ['s', 'w', 'e', 'mz', 'nz', 'n'].map((k) => rd.strictInt(k, 99, SPEC, DESC))
            assert.strict.deepStrictEqual(r, [20, 7, 1000, 0, 0, 5])
            assert.ok(r.every((x) => typeof x === 'number') && Object.is(r[3], 0) && Object.is(r[4], 0), 'numbers without -0')
        })

        it(`未給(省略、undefined、null、opt為undefined或null)原樣回傳def(V5; def不轉換)`, function() {
            let def = { d: 1 }
            for (let o of [undefined, null, {}, { a: undefined }, { a: null }]) {
                assert.ok(getOptReader('t', o).strictInt('a', def, SPEC, DESC) === def, 'absent')
            }
        })

        it(`給了而無效(非整數、超出範圍、'0x10'、包裝物件、bigint、空字串、文字、布林、物件、陣列、NaN、Infinity)即拋'invalid opt.<key>: must be <desc>'(K3例外; 不取預設)`, function() {
            let vals = [5.5, -1, 3000, '0x10', new Number(5), 5n, '', 'abc', true, {}, [], NaN, Infinity, -Infinity, '5.5'] // eslint-disable-line no-new-wrappers
            for (let v of vals) {
                assert.strictEqual(msgOf(() => getOptReader('t', { a: v }).strictInt('a', 0, SPEC, DESC)), MSG, `invalid value ${typeof v}`)
            }
        })

        it(`spec交iseint判定: 範圍外即拋, 範圍內轉值`, function() {
            let rd = getOptReader('t', { a: '15' })
            assert.strictEqual(msgOf(() => rd.strictInt('a', 0, { max: 10 }, 'an integer up to 10')), 'invalid opt.a: must be an integer up to 10')
            assert.strictEqual(rd.strictInt('a', 0, { min: 10 }, 'an integer from 10'), 15)
            assert.strictEqual(msgOf(() => getOptReader('t', { a: 2 ** 53 }).strictInt('a', 0, { use: 'safe' }, 'a safe integer')), 'invalid opt.a: must be a safe integer')
        })

        it(`讀取拋錯(存取器拋錯)即拋'invalid opt.<key>: must be <desc>'(V11)`, function() {
            assert.strictEqual(msgOf(() => getOptReader('t', withGetter({}, 'a')).strictInt('a', 0, SPEC, DESC)), MSG)
        })

        it(`opt給了而非一般物件(陣列、函數、類別實例、Map、數字、字串)或不可讀(已撤銷之Proxy)即拋'invalid opt: must be a readable object'(V4丙), 未給之鍵亦然`, function() {
            class C {
                constructor() {
                    this.a = 5
                }
            }
            for (let o of [Object.assign([], { a: 5 }), Object.assign(() => {}, { a: 5 }), new C(), new Map([['a', 5]]), 5, 'a', revoked({ a: 5 })]) {
                assert.strictEqual(msgOf(() => getOptReader('t', o).strictInt('a', 0, SPEC, DESC)), 'invalid opt: must be a readable object')
                assert.strictEqual(msgOf(() => getOptReader('t', o).strictInt('none', 0, SPEC, DESC)), 'invalid opt: must be a readable object')
            }
        })

        it(`key非字串(Symbol、數字)拋'invalid opt.?: must be <desc>'; desc非字串時用'a valid value'`, function() {
            let rd = getOptReader('t', { a: 5 })
            assert.strictEqual(msgOf(() => rd.strictInt(Symbol('a'), 0, SPEC, DESC)), `invalid opt.?: must be ${DESC}`)
            assert.strictEqual(msgOf(() => rd.strictInt(1, 0, SPEC, DESC)), `invalid opt.?: must be ${DESC}`)
            assert.strictEqual(msgOf(() => getOptReader('t', { a: 'x' }).strictInt('a', 0, SPEC, 123)), 'invalid opt.a: must be a valid value')
        })

        it(`訊息不含傳入之值(K9、V20), 不警告(debug為true亦不呼叫funLog、不console.warn)`, function() {
            let got = []
            let warned = capture(() => {
                let m = msgOf(() => getOptReader('t', { debug: true, funLog: (s) => got.push(s), a: SECRET }).strictInt('a', 0, SPEC, DESC))
                assert.strictEqual(m, MSG)
                assert.ok(!m.includes(SECRET))
            })
            assert.strict.deepStrictEqual([got, warned], [[], []])
        })

        it(`與rd、rd.int、rd.status共用同一份快照(同鍵只取一次描述子); rd.int之行為不變(同一無效值取預設而不拋)`, function() {
            let n = 0
            let o = {
                get a() {
                    n++
                    return 'x'
                },
            }
            let rd = getOptReader('t', o)
            assert.strictEqual(msgOf(() => rd.strictInt('a', 0, SPEC, DESC)), MSG)
            assert.strictEqual(rd.int('a', 7, SPEC, DESC), 7) //rd.int: 無效取預設(規則6, 不改)
            assert.strictEqual(rd.status('a'), 'given')
            assert.strictEqual(n, 1)
        })

        it(`spec為惡意值不使判定拋出非預期之錯誤(iseint之opt視為未給, 依'safe'判定)`, function() {
            for (let h of hostileValues()) {
                assert.strictEqual(getOptReader('t', { a: '15' }).strictInt('a', 0, h.value, 'x'), 15, h.name)
                assert.strictEqual(msgOf(() => getOptReader('t', { a: 1.5 }).strictInt('a', 0, h.value, 'x')), 'invalid opt.a: must be x', h.name)
            }
        })

    })

    describe(`R14 rd.strictNum(第1037項①)`, function() {

        //規格: getOptReader之JSDoc規則14「rd.strictNum(key, def, spec, desc)嚴格版之非整數數值讀取: 判定同規則11(isenum(v, spec)), 拋錯之條件與訊息同規則5(opt為'invalid'或'unreadable'拋'invalid opt: must be a readable object'; key非字串拋'invalid opt.?: must be <desc>'; 讀取拋錯或未通過判定拋'invalid opt.<key>: must be <desc>'; 訊息不含傳入之值, 不警告); 未給(undefined、null)原樣回傳def(def為null時維持null); 有效者以Number轉為數值後回傳(-0為0)。rd.num之行為不變」
        let SPEC = { gt: 0, max: 100 }
        let DESC = 'a number greater than 0 and at most 100'
        let MSG = `invalid opt.a: must be ${DESC}`
        let msgOf = (f) => {
            try {
                f()
            }
            catch (err) {
                return err instanceof Error ? err.message : 'not an Error'
            }
            return 'no throw'
        }

        it(`有效(數字或小數之數字字串)以Number轉為數值: '2.5'→2.5、' 7.25 '→7.25、'1e1'→10、5→5`, function() {
            let rd = getOptReader('t', { s: '2.5', w: ' 7.25 ', e: '1e1', n: 5 })
            let r = ['s', 'w', 'e', 'n'].map((k) => rd.strictNum(k, 99, SPEC, DESC))
            assert.strict.deepStrictEqual(r, [2.5, 7.25, 10, 5])
            assert.ok(r.every((x) => typeof x === 'number'), 'numbers')
        })

        it(`-0與'-0'轉為0(非-0); 未給spec即任意有限數(含負數)`, function() {
            let rd = getOptReader('t', { mz: '-0', nz: -0, neg: '-3.5' })
            assert.ok(Object.is(rd.strictNum('mz', 1), 0) && Object.is(rd.strictNum('nz', 1), 0), 'without -0')
            assert.strictEqual(rd.strictNum('neg', 1), -3.5)
        })

        it(`未給(省略、undefined、null、opt為undefined或null)原樣回傳def(def不轉換; def為null維持null)`, function() {
            let def = { d: 1 }
            for (let o of [undefined, null, {}, { a: undefined }, { a: null }]) {
                assert.ok(getOptReader('t', o).strictNum('a', def, SPEC, DESC) === def, 'absent')
                assert.strictEqual(getOptReader('t', o).strictNum('a', null, SPEC, DESC), null)
            }
        })

        it(`給了而無效(超出範圍、'0x10'、包裝物件、bigint、空字串、文字、布林、物件、陣列、NaN、Infinity、'1e400')即拋'invalid opt.<key>: must be <desc>'(不取預設)`, function() {
            let vals = [0, -1, 100.5, '0x10', new Number(5), 5n, '', '  ', 'abc', true, false, {}, [], [5], NaN, Infinity, -Infinity, '1e400'] // eslint-disable-line no-new-wrappers
            for (let v of vals) {
                assert.strictEqual(msgOf(() => getOptReader('t', { a: v }).strictNum('a', 1, SPEC, DESC)), MSG, `invalid value ${typeof v}`)
            }
        })

        it(`讀取拋錯(存取器拋錯)即拋'invalid opt.<key>: must be <desc>'`, function() {
            assert.strictEqual(msgOf(() => getOptReader('t', withGetter({}, 'a')).strictNum('a', 0, SPEC, DESC)), MSG)
        })

        it(`opt給了而非一般物件(陣列、函數、類別實例、Map、數字、字串)或不可讀(已撤銷之Proxy)即拋'invalid opt: must be a readable object', 未給之鍵亦然`, function() {
            class C {
                constructor() {
                    this.a = 5
                }
            }
            for (let o of [Object.assign([], { a: 5 }), Object.assign(() => {}, { a: 5 }), new C(), new Map([['a', 5]]), 5, 'a', revoked({ a: 5 })]) {
                assert.strictEqual(msgOf(() => getOptReader('t', o).strictNum('a', 0, SPEC, DESC)), 'invalid opt: must be a readable object')
                assert.strictEqual(msgOf(() => getOptReader('t', o).strictNum('none', 0, SPEC, DESC)), 'invalid opt: must be a readable object')
            }
        })

        it(`key非字串拋'invalid opt.?: must be <desc>'; desc非字串時用'a valid value'; 訊息不含傳入之值且不警告(debug為true亦然)`, function() {
            let rd = getOptReader('t', { a: 5 })
            assert.strictEqual(msgOf(() => rd.strictNum(Symbol('a'), 0, SPEC, DESC)), `invalid opt.?: must be ${DESC}`)
            assert.strictEqual(msgOf(() => getOptReader('t', { a: 'x' }).strictNum('a', 0, SPEC, 123)), 'invalid opt.a: must be a valid value')
            let got = []
            let warned = capture(() => {
                let m = msgOf(() => getOptReader('t', { debug: true, funLog: (s) => got.push(s), a: SECRET }).strictNum('a', 0, SPEC, DESC))
                assert.strictEqual(m, MSG)
                assert.ok(!m.includes(SECRET))
            })
            assert.strict.deepStrictEqual([got, warned], [[], []])
        })

        it(`與rd.num、rd.status共用同一份快照(同鍵只取一次描述子); rd.num之行為不變(同一無效值取預設而不拋)`, function() {
            let n = 0
            let o = {
                get a() {
                    n++
                    return 'x'
                },
            }
            let rd = getOptReader('t', o)
            assert.strictEqual(msgOf(() => rd.strictNum('a', 0, SPEC, DESC)), MSG)
            assert.strictEqual(rd.num('a', 7.5, SPEC, DESC), 7.5)
            assert.strictEqual(rd.status('a'), 'given')
            assert.strictEqual(n, 1)
        })

        it(`spec為惡意值不使判定拋出非預期之錯誤(isenum之opt視為未給, 任意有限數)`, function() {
            for (let h of hostileValues()) {
                assert.strictEqual(getOptReader('t', { a: '1.5' }).strictNum('a', 0, h.value, 'x'), 1.5, h.name)
                assert.strictEqual(msgOf(() => getOptReader('t', { a: 'y' }).strictNum('a', 0, h.value, 'x')), 'invalid opt.a: must be x', h.name)
            }
        })

    })

    //接線(R6): Safe系之Core經_fsSafe之readCoreOpt以getOptReader讀opt(774b起fs、retries、onTrace同一份); 注入之fs於unlinkSync恆拋EBUSY(只記錄, 不動真實檔案), 以嘗試次數觀察retries之取值(預設3 → 4次, 0 → 1次)
    describe(`接線: Safe系Core之opt.retries經getOptReader(§3.3代表函數之丙欄)`, function() {

        let mkFs = () => {
            let st = { n: 0 }
            let stat = { isSymbolicLink: () => false, isDirectory: () => false, isFile: () => true }
            let fs = {
                statSync: () => stat,
                lstatSync: () => stat,
                unlinkSync: () => {
                    st.n++
                    let e = new Error('busy')
                    e.code = 'EBUSY'
                    throw e
                },
            }
            return { fs, st }
        }
        class C {
            constructor(fs) {
                this.fs = fs
                this.retries = 0
            }
        }
        //774b起Core之opt(fs、retries、onTrace等)全部經同一份getOptReader(_fsSafe之readCoreOpt): 非一般物件之opt各鍵皆視為未給, 連opt.fs亦取不到而為相依無效(0次嘗試, 不動注入之fs)
        let MSG_DEPS = 'invalid opt.fs: must be an object providing statSync, lstatSync, unlinkSync'
        let cases = [
            ['plain object { retries: 0 } → 1 attempt', (fs) => ({ fs, retries: 0 }), 1, null],
            ['plain object without retries → default 3, 4 attempts', (fs) => ({ fs }), 4, null],
            ['function with fs and retries 0 (not a plain object) → no key is read, opt.fs is missing, 0 attempts', (fs) => Object.assign(() => {}, { fs, retries: 0 }), 0, MSG_DEPS],
            ['class instance with own fs and retries 0 → no key is read, 0 attempts', (fs) => new C(fs), 0, MSG_DEPS],
            ['object whose prototype carries retries 0 (not a plain object) → no key is read, 0 attempts', (fs) => Object.assign(Object.create({ retries: 0 }), { fs }), 0, MSG_DEPS],
        ]
        for (let [title, mk, want, msg] of cases) {
            it(title, function() {
                let { fs, st } = mkFs()
                let r = fsDeleteFileSafeCore('C:/a774/t.txt', mk(fs))
                assert.ok(r.error !== undefined && st.n === want, `attempts ${st.n}`)
                if (msg !== null) {
                    assert.strictEqual(r.error, msg)
                }
            })
        }

    })

    describe(`第774項: 永不拋錯之擴充(rd.status、rd.read、rd.int、第3參數)`, function() {

        it(`opt、第3參數、tag為惡意值時getOptReader與rd、rd.status、rd.read、rd.int皆不拋錯`, function() {
            for (let h of hostileValues()) {
                for (let args of [['t', h.value], ['t', {}, h.value], [h.value, h.value, h.value]]) {
                    assert.doesNotThrow(() => {
                        let rd = getOptReader(...args)
                        rd('a', 1, isnum, 'a number', '1')
                        rd.status('a')
                        rd.read('a')
                        rd.int('a', 1, {}, 'an integer')
                    }, h.name)
                }
            }
        })

        it(`載入後改寫全域之Object.getOwnPropertyDescriptor與Reflect.apply不影響讀取(載入時取得之內建)`, function() {
            let saved = [Object.getOwnPropertyDescriptor, Reflect.apply, Object.getPrototypeOf]
            Object.getOwnPropertyDescriptor = boom
            Reflect.apply = boom
            Object.getPrototypeOf = boom
            let r
            try {
                let o = {
                    get a() {
                        return 3
                    },
                }
                let rd = getOptReader('t', o)
                r = [rd.opt, rd('a', 0, isnum, 'a number', '0')]
            }
            finally {
                [Object.getOwnPropertyDescriptor, Reflect.apply, Object.getPrototypeOf] = saved
            }
            assert.strict.deepStrictEqual(r, ['object', 3])
        })

    })

})


describe(`getOptReader rd.num, rd.warn, ropt.known (排程第895項B3)`, function() {

    beforeEach(function() {
        getOptReader.resetWarned()
    })
    after(function() {
        getOptReader.resetWarned()
    })

    //rd.num: isenum判定後回轉換值(K4), 對稱rd.int
    it(`rd.num should return the converted number for valid values`, function() {
        let rd = getOptReader('t', { a: '0.25', b: ' 12.5 ', c: -0, d: '1e3', e: 7, f: 'NaN', g: Infinity, h: '0x10', i: true, j: new Number(1), k: null }) //eslint-disable-line no-new-wrappers
        assert.strict.deepStrictEqual(rd.num('a', 1), 0.25)
        assert.strict.deepStrictEqual(rd.num('b', 1), 12.5)
        assert.strict.ok(Object.is(rd.num('c', 1), 0))
        assert.strict.deepStrictEqual(rd.num('d', 1), 1000)
        assert.strict.deepStrictEqual(rd.num('e', 1), 7)
        for (let k of ['f', 'g', 'h', 'i', 'j', 'k', 'none']) {
            assert.strict.deepStrictEqual(rd.num(k, 'def'), 'def', k)
        }
    })

    it(`rd.num should apply the isenum range spec and warn like rd.int`, function() {
        let msgs = []
        let rd = getOptReader('t', { a: 120, b: 0, c: '0.5', debug: true, funLog: (m, info) => msgs.push([m, info]) })
        assert.strict.deepStrictEqual(rd.num('a', 90, { gt: 0, max: 100 }, 'a number greater than 0 and at most 100'), 90)
        assert.strict.deepStrictEqual(rd.num('b', 5, { gt: 0 }, 'a positive number'), 5)
        assert.strict.deepStrictEqual(rd.num('c', 1, { use: 'ratio' }, 'a ratio'), 0.5)
        assert.strict.deepStrictEqual(msgs.map((x) => x[0]), [
            '[t] invalid opt.a: must be a number greater than 0 and at most 100, using default 90',
            '[t] invalid opt.b: must be a positive number, using default 5',
        ])
        assert.strict.deepStrictEqual(msgs[0][1], { fn: 't', reason: 'invalid', key: 'a' })
    })

    //rd.warn: 同一出口與去重表, 僅debug
    it(`rd.warn should use the same outlet once per message and only with debug`, function() {
        let msgs = []
        let f = (m, info) => msgs.push([m, info])
        let orig = console.warn
        let cw = []
        console.warn = (m) => cw.push(m)
        try {
            getOptReader('t', { funLog: f }).warn('x', 'a thing', 'y') //debug非true: funLog不讀, 亦不得退到console.warn
            getOptReader('t', {}).warn('x2', 'a thing', 'y')
        }
        finally {
            console.warn = orig
        }
        assert.strict.deepStrictEqual([msgs, cw], [[], []])
        let rd = getOptReader('t', { debug: true, funLog: f })
        assert.strict.deepStrictEqual(rd.warn('notes', 'a non-empty object', 'built-in'), undefined)
        rd.warn('notes', 'a non-empty object', 'built-in')
        rd.warn('notes', 'a heading string', 'built-in') //同鍵不同訊息各一次
        rd.warn('notes', 'a non-empty object') //無預設描述
        rd.warn(Symbol('s'), null, 5)
        assert.strict.deepStrictEqual(msgs.map((x) => x[0]), [
            '[t] invalid opt.notes: must be a non-empty object, using default built-in',
            '[t] invalid opt.notes: must be a heading string, using default built-in',
            '[t] invalid opt.notes: must be a non-empty object, ignored',
            '[t] invalid opt.?: must be a valid value, ignored',
        ])
        assert.strict.deepStrictEqual(msgs[0][1], { fn: 't', reason: 'invalid', key: 'notes' })
        getOptReader('t', { debug: true, funLog: f }).warn('notes', 'a non-empty object', 'built-in')
        assert.strict.deepStrictEqual(msgs.length, 4) //每行程一次
        getOptReader('t', {
            debug: true,
            funLog: () => {
                throw new Error('x')
            }
        }).warn('z', 'q') //出口拋錯不外拋
    })

    //ropt.known: 僅debug, 列鍵名不取值
    it(`ropt.known should report undeclared keys only with debug, without reading their values`, function() {
        let msgs = []
        let f = (m, info) => msgs.push([m, info.reason, info.key])
        let n = 0
        let opt = { 'aa': 1, 'funLog': f, 'debug': true, 'nmae': 'secret-value', 'bad key!': 2 }
        Object.defineProperty(opt, 'getter', {
            get: () => {
                n++
                return 1
            },
            enumerable: true
        })
        getOptReader('t', opt, { known: ['aa'] })
        assert.strict.deepStrictEqual(msgs, [
            ['[t] invalid opt.nmae: unknown option, ignored', 'unknown', 'nmae'],
            ['[t] invalid opt: unknown option, ignored', 'unknown', ''],
            ['[t] invalid opt.getter: unknown option, ignored', 'unknown', 'getter'],
        ])
        assert.strict.deepStrictEqual(n, 0)
        msgs.length = 0
        getOptReader.resetWarned()
        getOptReader('t', { zz: 1, funLog: f }, { known: [] }) //debug非true
        getOptReader('t', { zz: 1, debug: true, funLog: f }) //未給known
        getOptReader('t', { zz: 1, debug: true, funLog: f }, { known: 'zz' }) //known非陣列
        assert.strict.deepStrictEqual(msgs, [])
        getOptReader('t', { zz: 1, debug: true, funLog: f }, { known: [] })
        assert.strict.deepStrictEqual(msgs.map((x) => x[0]), ['[t] invalid opt.zz: unknown option, ignored'])
    })

})


describe(`getOptReader ropt.known先濾後限 (排程第895項外審)`, function() {

    it(`should report an unknown key that comes after 1024 declared ones`, function() {
        let opt = { debug: true }
        let known = []
        for (let i = 0; i < 1023; i++) {
            opt[`k${i}`] = 1
            known.push(`k${i}`)
        }
        opt.extra = 1 //自有鍵第1025個
        let msgs = []
        opt.funLog = (msg) => msgs.push(msg)
        opt.typo895 = 1
        getOptReader('t895 known', opt, { known: [...known, 'extra'] })
        assert.strict.deepStrictEqual(msgs, ['[t895 known] invalid opt.typo895: unknown option, ignored'])
    })

})


//第1081項①④(JSDoc規則4、5、7): 規格
//  ① 警告結尾: 未給defDesc(非非空字串)時為', using the default'(原', using default the default'); 給了defDesc者不變(', using default <defDesc>')
//  ④ rd與rd.strict之check非函數(漏給或給錯, 程式誤用)於呼叫當下同步拋Error('invalid check: must be a function'), 不論opt狀態(absent/object/invalid/unreadable)、不論鍵是否給了或讀取拋錯、不論key是否字串, 先於其餘判定; rd.int、rd.num、rd.strictInt、rd.strictNum等內部以函數呼叫者不受影響
describe(`getOptReader 第1081項①警告結尾與④check非函數`, function() {

    beforeEach(function() {
        parseNumOpt.resetWarned()
    })

    afterEach(function() {
        parseNumOpt.resetWarned()
    })

    let msgOf = (f) => {
        try {
            f()
        }
        catch (err) {
            return err instanceof Error ? err.message : 'not an Error'
        }
        return 'no throw'
    }
    let MSG_CHECK = 'invalid check: must be a function'
    let isStr = (v) => typeof v === 'string'

    //opt之四種狀態與鍵之三種狀態(給了而有效、給了而無效、不存在、讀取拋錯)
    let OPTS = [
        ['absent(undefined)', () => undefined],
        ['absent(null)', () => null],
        ['object, key absent', () => ({})],
        ['object, key given', () => ({ a: 'x' })],
        ['object, key given invalid', () => ({ a: 5 })],
        ['object, key unreadable', () => withGetter({}, 'a')],
        ['invalid(array)', () => Object.assign([], { a: 'x' })],
        ['invalid(function)', () => Object.assign(() => {}, { a: 'x' })],
        ['invalid(number)', () => 5],
        ['unreadable(revoked Proxy)', () => revoked({ a: 'x' })],
    ]
    let BAD_CHECKS = [
        ['omitted(undefined)', undefined],
        ['null', null],
        ['string', 'notfun'],
        ['number', 1],
        ['boolean true', true],
        ['object', {}],
        ['array of function', [() => true]],
        ['Symbol', Symbol('c')],
        ['bigint', 1n],
    ]

    describe(`④ rd與rd.strict之check非函數: 呼叫當下同步拋錯`, function() {

        for (let [on, mk] of OPTS) {
            it(`opt=${on}: 9種非函數之check(省略、null、字串、數字、布林、物件、陣列、Symbol、bigint), rd與rd.strict皆拋'${MSG_CHECK}'(key給了/未給/非字串皆然)`, function() {
                let rd = getOptReader('t', mk())
                for (let [cn, c] of BAD_CHECKS) {
                    for (let key of ['a', 'zz', Symbol('s'), undefined, 5]) {
                        assert.strictEqual(msgOf(() => rd(key, 'd', c, 'x', `'d'`)), MSG_CHECK, `rd check=${cn} key=${String(key)}`)
                        assert.strictEqual(msgOf(() => rd.strict(key, 'd', c, 'x')), MSG_CHECK, `rd.strict check=${cn} key=${String(key)}`)
                    }
                }
            })
        }

        it(`省略check(只給兩個引數)即拋; 拋出者為Error實例且為同步拋錯(非reject之Promise)`, function() {
            let rd = getOptReader('t', { a: 'x' })
            assert.throws(() => rd('a', 'd'), (err) => err instanceof Error && err.message === MSG_CHECK)
            assert.throws(() => rd.strict('a', 'd'), (err) => err instanceof Error && err.message === MSG_CHECK)
            assert.throws(() => rd('a'), (err) => err instanceof Error && err.message === MSG_CHECK)
            assert.throws(() => rd.strict('a'), (err) => err instanceof Error && err.message === MSG_CHECK)
        })

        it(`rd.strict: check非函數先於opt非一般物件之判定(opt為invalid時拋check之訊息, 不是'invalid opt: must be a readable object')`, function() {
            let rd = getOptReader('t', [1, 2])
            assert.strictEqual(rd.opt, 'invalid')
            assert.strictEqual(msgOf(() => rd.strict('a', 'd', undefined, 'x')), MSG_CHECK)
            assert.strictEqual(msgOf(() => rd.strict('a', 'd', isStr, 'x')), 'invalid opt: must be a readable object') //有函數時維持原行為
        })

        it(`拋錯之訊息不含傳入之值與check之內容(check為含機密之字串或物件亦然)`, function() {
            let rd = getOptReader('t', { a: SECRET })
            for (let c of [SECRET, { s: SECRET }, [SECRET]]) {
                let m1 = msgOf(() => rd('a', 'd', c, 'x', `'d'`))
                let m2 = msgOf(() => rd.strict('a', 'd', c, 'x'))
                assert.strictEqual(m1, MSG_CHECK)
                assert.strictEqual(m2, MSG_CHECK)
            }
        })

        it(`拋錯前不讀opt之鍵(未讀者不被取描述子, 無副作用): 以存取器計數`, function() {
            let n = 0
            let o = {
                get a() {
                    n++
                    return 'x'
                },
            }
            let rd = getOptReader('t', o)
            assert.strictEqual(msgOf(() => rd('a', 'd', undefined, 'x')), MSG_CHECK)
            assert.strictEqual(msgOf(() => rd.strict('a', 'd', 7, 'x')), MSG_CHECK)
            assert.strictEqual(n, 0)
            assert.strictEqual(rd('a', 'd', isStr, 'x'), 'x') //之後正常讀取, 只取一次
            assert.strictEqual(n, 1)
        })

        it(`函數型check(一般函數、箭頭函數、async函數、generator函數、有屬性之函數)不拋check之錯: 行為同修前(通過回原值, 否則取預設或拋鍵之錯)`, function() {
            let rd = getOptReader('t', { a: 'x' })
            //[名稱, check, rd.strict是否因check回傳非true而拋'invalid opt.a: must be x']
            let fs = [
                ['arrow', (v) => typeof v === 'string', false],
                ['function', function(v) {
                    return typeof v === 'string'
                }, false],
                ['function with props', Object.assign(() => true, { p: 1 }), false],
                ['async(回傳Promise視為未通過)', async() => true, true],
                ['generator(回傳非true)', function*() {}, true],
            ]
            for (let [n, f, strictThrows] of fs) {
                assert.strictEqual(msgOf(() => rd('a', 'd', f, 'x')), 'no throw', `rd ${n}`)
                assert.strictEqual(msgOf(() => rd.strict('a', 'd', f, 'x')), strictThrows ? 'invalid opt.a: must be x' : 'no throw', `rd.strict ${n}`)
            }
            assert.strictEqual(rd('a', 'd', (v) => typeof v === 'string', 'x'), 'x')
            assert.strictEqual(rd('a', 'd', async() => true, 'x'), 'd') //回傳Promise視為未通過(規則4), 取def
        })

        it(`rd.int、rd.num、rd.strictInt、rd.strictNum、rd.warn、rd.status、rd.read不受影響(內部以函數呼叫check): 有效/無效/spec為惡意值皆不拋check之錯`, function() {
            let rd = getOptReader('t', { n: '5', bad: 'x', debug: false })
            assert.strictEqual(rd.int('n', 1, { min: 0 }, 'an integer'), 5)
            assert.strictEqual(rd.int('bad', 1, { min: 0 }, 'an integer'), 1)
            assert.strictEqual(rd.num('n', 1, undefined, 'a number'), 5)
            assert.strictEqual(rd.num('bad', 1.5, undefined, 'a number'), 1.5)
            assert.strictEqual(rd.strictInt('n', 1, { min: 0 }, 'an integer'), 5)
            assert.strictEqual(rd.strictNum('n', 1, undefined, 'a number'), 5)
            assert.strictEqual(msgOf(() => rd.strictInt('bad', 1, { min: 0 }, 'an integer')), 'invalid opt.bad: must be an integer')
            assert.strictEqual(msgOf(() => rd.strictNum('bad', 1, undefined, 'a number')), 'invalid opt.bad: must be a number')
            assert.strictEqual(rd.warn('n', 'x', 'y'), undefined)
            assert.strictEqual(rd.status('n'), 'given')
            assert.strictEqual(rd.read('n'), '5')
            for (let h of hostileValues()) {
                assert.notStrictEqual(msgOf(() => rd.int('n', 1, h.value, 'x')), MSG_CHECK, h.name)
                assert.notStrictEqual(msgOf(() => rd.num('n', 1, h.value, 'x')), MSG_CHECK, h.name)
                assert.notStrictEqual(msgOf(() => rd.strictInt('n', 1, h.value, 'x')), MSG_CHECK, h.name)
                assert.notStrictEqual(msgOf(() => rd.strictNum('n', 1, h.value, 'x')), MSG_CHECK, h.name)
            }
        })

    })

    describe(`① 警告結尾: 未給defDesc為', using the default', 給了者不變`, function() {

        let run = (opt, f) => {
            let out = []
            let o = Object.assign({ debug: true, funLog: (m, info) => out.push([m, info]) }, opt)
            f(getOptReader('t', o))
            return out
        }

        it(`rd: defDesc省略、undefined、空字串、非字串(數字、物件、null)皆為', using the default'`, function() {
            let calls = [
                ['omitted', (rd) => rd('a', 1, isStr, 'a string')],
                ['undefined', (rd) => rd('a', 1, isStr, 'a string', undefined)],
                ['empty string', (rd) => rd('a', 1, isStr, 'a string', '')],
                ['number', (rd) => rd('a', 1, isStr, 'a string', 5)],
                ['object', (rd) => rd('a', 1, isStr, 'a string', {})],
                ['null', (rd) => rd('a', 1, isStr, 'a string', null)],
                ['true', (rd) => rd('a', 1, isStr, 'a string', true)],
            ]
            for (let [n, f] of calls) {
                parseNumOpt.resetWarned()
                let out = run({ a: 5 }, f)
                assert.strict.deepStrictEqual(out.map((x) => x[0]), ['[t] invalid opt.a: must be a string, using the default'], `defDesc ${n}`)
                assert.strict.deepStrictEqual(out[0][1], { fn: 't', reason: 'invalid', key: 'a' })
            }
        })

        it(`rd: 給了非空字串之defDesc者不變(', using default <defDesc>'), 含defDesc恰為'the default'者`, function() {
            for (let [dd, tail] of [['1', 'using default 1'], [`'x'`, `using default 'x'`], ['the default', 'using default the default'], ['built-in notes', 'using default built-in notes']]) {
                parseNumOpt.resetWarned()
                let out = run({ a: 5 }, (rd) => rd('a', 1, isStr, 'a string', dd))
                assert.strict.deepStrictEqual(out.map((x) => x[0]), [`[t] invalid opt.a: must be a string, ${tail}`], dd)
            }
        })

        it(`rd: 讀取拋錯(unreadable)之警告同結尾(reason為unreadable)`, function() {
            let out = []
            let o = withGetter({ debug: true, funLog: (m, info) => out.push([m, info]) }, 'a')
            getOptReader('t', o)('a', 1, isStr, 'a string')
            assert.strict.deepStrictEqual(out, [['[t] invalid opt.a: must be a string, using the default', { fn: 't', reason: 'unreadable', key: 'a' }]])
        })

        it(`rd.int、rd.num: def為數字、布林、bigint、null、undefined者defDesc為String(def)(不變); def為字串、物件、函數、Symbol者結尾為', using the default'`, function() {
            let sym = Symbol('d')
            let cases = [
                [5, 'using default 5'], [-0, 'using default 0'], [true, 'using default true'], [10n, 'using default 10'], [null, 'using default null'], [undefined, 'using default undefined'],
                ['str', 'using the default'], [{}, 'using the default'], [() => 1, 'using the default'], [sym, 'using the default'], [[1], 'using the default'],
            ]
            for (let [def, tail] of cases) {
                parseNumOpt.resetWarned()
                let o1 = run({ a: 'x' }, (rd) => rd.int('a', def, { min: 0 }, 'an integer'))
                assert.strict.deepStrictEqual(o1.map((x) => x[0]), [`[t] invalid opt.a: must be an integer, ${tail}`], `int def=${String(typeof def === 'symbol' ? 'symbol' : def)}`)
                parseNumOpt.resetWarned()
                let o2 = run({ a: 'x' }, (rd) => rd.num('a', def, { min: 0 }, 'a number'))
                assert.strict.deepStrictEqual(o2.map((x) => x[0]), [`[t] invalid opt.a: must be a number, ${tail}`], `num def=${String(typeof def === 'symbol' ? 'symbol' : def)}`)
            }
        })

        it(`rd.warn(自訂警告)之結尾不變: 給了defDesc為', using default <defDesc>', 未給為', ignored'`, function() {
            let out = run({}, (rd) => {
                rd.warn('k1', 'a thing', 'built-in')
                rd.warn('k2', 'a thing')
            })
            assert.strict.deepStrictEqual(out.map((x) => x[0]), ['[t] invalid opt.k1: must be a thing, using default built-in', '[t] invalid opt.k2: must be a thing, ignored'])
        })

        it(`rd: defDesc超過200字元者取前200字元(恰200字元者原樣; mutcheck補案: 長度上限之邊界)`, function() {
            for (let len of [199, 200, 201, 500]) {
                parseNumOpt.resetWarned()
                let out = run({ a: 5 }, (rd) => rd('a', 1, isStr, 'a string', 'y'.repeat(len)))
                assert.strict.deepStrictEqual(out.map((x) => x[0]), [`[t] invalid opt.a: must be a string, using default ${'y'.repeat(Math.min(len, 200))}`], `defDesc長度${len}`)
            }
        })

        it(`警告仍每行程一次、不含傳入之值(K9)、不因結尾改變而重複`, function() {
            parseNumOpt.resetWarned()
            let out = []
            let rd = getOptReader('t', { debug: true, funLog: (m) => out.push(m), a: { s: SECRET } })
            rd('a', 1, isStr, 'a string')
            rd('a', 1, isStr, 'a string')
            assert.strict.deepStrictEqual(out, ['[t] invalid opt.a: must be a string, using the default'])
            assert.ok(!out[0].includes(SECRET))
        })

        it(`desc非有效字串時仍為'a valid value'(與結尾獨立): 兩者皆缺為'must be a valid value, using the default'`, function() {
            let out = run({ a: 5 }, (rd) => rd('a', 1, isStr))
            assert.strict.deepStrictEqual(out.map((x) => x[0]), ['[t] invalid opt.a: must be a valid value, using the default'])
        })

    })

})


//第1393項: 訊息名稱由ropt.name指定(呼叫端之設定物件非opt時, 如cfg.claims.staleMs; 預設'opt', 既有訊息逐位不變)
//  需求(斷言註解以此編號對應):
//  N1 ropt.name取代訊息中之'opt': 嚴格讀取之'invalid <name>.<key>: …'、'invalid <name>.?: …'、'invalid <name>: must be a readable object', 警告之'[tag] invalid <name>.<key>: …'與未宣告鍵之'<name>.<鍵>'／'<name>', 含rd.strictPath
//  N2 ropt.name讀法同keys、known(一般物件之自有資料屬性; 存取器不呼叫; 讀取拋錯不拋); 非非空字串者用'opt'; 淨化(控制字元等換成?)、至多64字元; 建立時讀一次
//  N3 未給name或給'opt'者訊息與去重識別與原本相同; 警告之funLog資訊({ fn, reason, key })不因name改變
//  N4 不同name之同tag、同鍵之警告各自成立(去重識別含name)
describe(`getOptReader ropt.name (第1393項)`, function() {

    beforeEach(function() {
        getOptReader.resetWarned()
    })

    afterEach(function() {
        getOptReader.resetWarned()
    })

    let isStr = (v) => typeof v === 'string' && v !== ''
    let msgOf = (f) => {
        try {
            f()
        }
        catch (err) {
            return err.message
        }
        return '(未拋錯)'
    }

    //同一組呼叫(每個訊息出處各一), 回傳[拋錯訊息陣列, 警告陣列]
    let runAll = (ropt) => {
        getOptReader.resetWarned()
        let warns = []
        let funLog = (m, info) => warns.push([m, info])
        let opt = { 'a': 5, 'i': 'x', 'n': 'x', 'e': 'z', 'p': '', 'p2': 'a/b', 'bad key': 1, 'zz': 1, 'debug': true, funLog }
        let rd = getOptReader('t', opt, ropt === undefined ? { known: ['a', 'i', 'n', 'e', 'p', 'p2'] } : { ...ropt, known: ['a', 'i', 'n', 'e', 'p', 'p2'] })
        let errs = [
            msgOf(() => rd.strict('a', '', isStr, 'a string')),
            msgOf(() => rd.strict(Symbol('k'), '', isStr, 'a string')),
            msgOf(() => rd.strictInt('i', 0, {}, 'an integer')),
            msgOf(() => rd.strictNum('n', 0, {}, 'a number')),
            msgOf(() => rd.strictEnum('e', 'x', ['x', 'y'])),
            msgOf(() => rd.strictPath('p', './d')),
            msgOf(() => rd.strictPath('p2', './d', { segment: true })),
        ]
        rd('a', 1, isStr, 'a string', '\'\'')
        rd.int('i', 0, {}, 'an integer')
        rd.num('n', 0, {}, 'a number')
        rd.enum('e', 'x', ['x', 'y'])
        rd.warn('w', 'a thing', 'built-in')
        rd.warn('w', 'a thing')
        return { errs, warns: warns.map((x) => x[0]), infos: warns.map((x) => x[1]) }
    }

    //各訊息出處之預期(name為訊息中之名稱)
    let expErrs = (nm) => [
        `invalid ${nm}.a: must be a string`,
        `invalid ${nm}.?: must be a string`,
        `invalid ${nm}.i: must be an integer`,
        `invalid ${nm}.n: must be a number`,
        `invalid ${nm}.e: must be one of 'x', 'y'`,
        `invalid ${nm}.p: must be a non-empty string`,
        `invalid ${nm}.p2: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)`,
    ]
    let expWarns = (nm) => [
        `[t] invalid ${nm}: unknown option, ignored`,
        `[t] invalid ${nm}.zz: unknown option, ignored`,
        `[t] invalid ${nm}.a: must be a string, using default ''`,
        `[t] invalid ${nm}.i: must be an integer, using default 0`,
        `[t] invalid ${nm}.n: must be a number, using default 0`,
        `[t] invalid ${nm}.e: must be one of 'x', 'y', using default 'x'`,
        `[t] invalid ${nm}.w: must be a thing, using default built-in`,
        `[t] invalid ${nm}.w: must be a thing, ignored`,
    ]

    it(`N1 各訊息出處(嚴格6種、警告4類)皆以name取代'opt'`, function() {
        let r = runAll({ name: 'cfg.claims' })
        assert.strict.deepStrictEqual(r.errs, expErrs('cfg.claims'))
        assert.strict.deepStrictEqual(r.warns, expWarns('cfg.claims'))
    })

    it(`N3 未給name與name為'opt'者訊息逐位同原本, 且funLog資訊不因name改變`, function() {
        let a = runAll(undefined)
        assert.strict.deepStrictEqual(a.errs, expErrs('opt'))
        assert.strict.deepStrictEqual(a.warns, expWarns('opt'))
        let b = runAll({ name: 'opt' })
        assert.strict.deepStrictEqual(b, a)
        let c = runAll({ name: 'cfg' })
        assert.strict.deepStrictEqual(c.infos, a.infos)
        //未宣告鍵之資訊: fn為tag, key為鍵名(鍵名非短識別字者為'')
        assert.strict.deepStrictEqual(a.infos.filter((x) => x.reason === 'unknown'), [{ fn: 't', reason: 'unknown', key: '' }, { fn: 't', reason: 'unknown', key: 'zz' }])
    })

    it(`N1 opt非一般物件或不可讀: rd.strict之訊息為'invalid <name>: must be a readable object'`, function() {
        for (let o of ['x', 5, [], () => 1, new Map(), revoked({})]) {
            let rd = getOptReader('t', o, { name: 'cfg.claims' })
            assert.strict.deepStrictEqual(msgOf(() => rd.strict('staleMs', 1, isStr, 'a string')), 'invalid cfg.claims: must be a readable object')
            assert.strict.deepStrictEqual(msgOf(() => rd.strictPath('fd', './d')), 'invalid cfg.claims: must be a readable object')
        }
        assert.strict.deepStrictEqual(msgOf(() => getOptReader('t', 'x').strict('staleMs', 1, isStr, 'a string')), 'invalid opt: must be a readable object')
    })

    it(`N1 使用端之情境: 區段讀取器組出'cfg.<區段>'與'cfg.<區段>.<鍵>'`, function() {
        let cfg = { claims: { staleMs: 'x' }, generation: 'bad' }
        let isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
        let rdCfg = getOptReader('w-demo run', cfg, { name: 'cfg' })
        let claims = rdCfg.strict('claims', {}, isObj, 'a readable object')
        let rdClaims = getOptReader('w-demo run', claims, { name: 'cfg.claims' })
        assert.strict.deepStrictEqual(msgOf(() => rdClaims.strictInt('staleMs', 1, { min: 0 }, 'a non-negative integer')), 'invalid cfg.claims.staleMs: must be a non-negative integer')
        assert.strict.deepStrictEqual(msgOf(() => rdCfg.strict('generation', {}, isObj, 'a readable object')), 'invalid cfg.generation: must be a readable object')
    })

    it(`N2 name非非空字串、ropt非一般物件、讀取拋錯者用'opt', 皆不拋錯`, function() {
        let trapThrow = new Proxy({}, {
            getOwnPropertyDescriptor: () => {
                throw new Error('boom')
            },
        })
        let inherited = Object.create({ name: 'cfg' })
        class C {
            constructor() {
                this.name = 'cfg'
            }
        }
        // eslint-disable-next-line no-new-wrappers
        let cases = [undefined, null, 'cfg', 5, [], ['name'], new C(), inherited, revoked({}), trapThrow, {}, { name: '' }, { name: 5 }, { name: null }, { name: undefined }, { name: {} }, { name: Symbol('s') }, { name: ['cfg'] }, { name: new String('cfg') }, { name: true }]
        cases.forEach((ropt, i) => {
            let rd = getOptReader('t', { a: 5 }, ropt)
            assert.strict.deepStrictEqual(msgOf(() => rd.strict('a', '', isStr, 'a string')), 'invalid opt.a: must be a string', `第${i}個ropt`)
        })
    })

    it(`N2 name為存取器者不呼叫getter而用'opt'; null原型之ropt之自有name採用`, function() {
        let n = 0
        let ropt = {}
        Object.defineProperty(ropt, 'name', {
            get: () => {
                n++
                return 'cfg'
            },
            enumerable: true,
        })
        let rd = getOptReader('t', { a: 5 }, ropt)
        assert.strict.deepStrictEqual(msgOf(() => rd.strict('a', '', isStr, 'a string')), 'invalid opt.a: must be a string')
        assert.strict.deepStrictEqual(n, 0)
        //存取器之描述子沒有自有之value: 不得取到Object.prototype上之同名屬性
        let rdPoison
        // eslint-disable-next-line no-extend-native
        Object.defineProperty(Object.prototype, 'value', { value: 'poison', configurable: true, writable: true })
        try {
            rdPoison = getOptReader('t', { a: 5 }, ropt)
        }
        finally {
            delete Object.prototype.value
        }
        assert.strict.deepStrictEqual(msgOf(() => rdPoison.strict('a', '', isStr, 'a string')), 'invalid opt.a: must be a string')
        let bare = Object.create(null)
        bare.name = 'cfg'
        let rd2 = getOptReader('t', { a: 5 }, bare)
        assert.strict.deepStrictEqual(msgOf(() => rd2.strict('a', '', isStr, 'a string')), 'invalid cfg.a: must be a string')
    })

    it(`N2 name經淨化且至多200字元(200原樣、201截斷; wb1930, 原為64); 建立後改ropt.name不影響`, function() {
        let cases = [
            ['a\nb', 'a?b'], ['a\u200Bb', 'a?b'], ['\uD800', '?'],
            ['x'.repeat(65), 'x'.repeat(65)], ['x'.repeat(200), 'x'.repeat(200)], ['x'.repeat(201), 'x'.repeat(200)],
        ]
        for (let [name, shown] of cases) {
            let rd = getOptReader('t', { a: 5 }, { name })
            assert.strict.deepStrictEqual(msgOf(() => rd.strict('a', '', isStr, 'a string')), `invalid ${shown}.a: must be a string`)
        }
        let ropt = { name: 'cfg' }
        let rd = getOptReader('t', { a: 5 }, ropt)
        ropt.name = 'zzz'
        assert.strict.deepStrictEqual(msgOf(() => rd.strict('a', '', isStr, 'a string')), 'invalid cfg.a: must be a string')
    })

    it(`N1 rd.strictPath之<name>.<key>整串至多64字元(同chkPath之名稱上限)`, function() {
        let key = 'k'.repeat(64)
        let rd = getOptReader('t', { [key]: '' }, { name: 'cfg' })
        assert.strict.deepStrictEqual(msgOf(() => rd.strictPath(key, './d')), `invalid ${`cfg.${key}`.slice(0, 64)}: must be a non-empty string`)
        let rd2 = getOptReader('t', { [key]: '' })
        assert.strict.deepStrictEqual(msgOf(() => rd2.strictPath(key, './d')), `invalid ${`opt.${key}`.slice(0, 64)}: must be a non-empty string`)
    })

    it(`N4 同tag同鍵而name不同者各警告一次(含rd.warn與未宣告鍵); 同name只一次; 'opt'與未給共用去重`, function() {
        let out = []
        let funLog = (m) => out.push(m)
        let mk = (ropt) => getOptReader('t', { a: 5, zz: 1, debug: true, funLog }, ropt)
        for (let ropt of [undefined, { name: 'opt' }, { name: 'cfg.a' }, { name: 'cfg.a' }, { name: 'cfg.b' }]) {
            let rd = mk(ropt === undefined ? { known: ['a'] } : { ...ropt, known: ['a'] })
            rd('a', 1, isStr, 'a string')
            rd.warn('w', 'a thing')
        }
        assert.strict.deepStrictEqual(out, [
            '[t] invalid opt.zz: unknown option, ignored',
            '[t] invalid opt.a: must be a string, using the default',
            '[t] invalid opt.w: must be a thing, ignored',
            '[t] invalid cfg.a.zz: unknown option, ignored',
            '[t] invalid cfg.a.a: must be a string, using the default',
            '[t] invalid cfg.a.w: must be a thing, ignored',
            '[t] invalid cfg.b.zz: unknown option, ignored',
            '[t] invalid cfg.b.a: must be a string, using the default',
            '[t] invalid cfg.b.w: must be a thing, ignored',
        ])
    })

})
