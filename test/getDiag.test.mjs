import fs from 'fs'
import assert from 'assert'
import { spawnSync } from 'child_process'
import getDiag from '../src/getDiag.mjs'
import getDiagSecrets from '../src/getDiagSecrets.mjs'
import { getDiagEmit } from '../src/_getDiagEmit.mjs'
import { genDiagEmit } from '../src/_diagEmitCore.mjs'
import corpus from '../src/_diagCases.mjs'
import diagSuite from './tools/diagSuite.mjs'
import { names } from './tools/diagCaseRunner.mjs'


//getDiag為診斷輸出之出口, 規則見sgud/rule/rulebook_diag.md之R-DIAG-01(跨套件規格: 主控dspec〈診斷輸出與遮罩〉)


describe(`getDiag`, function() {

    it(`should export the 9 diag functions from index`, function() {
        //R-DIAG-01 規則1: 單一實作由wsemi對外匯出; index於Node內無法整份載入, 故檢查匯出行
        let c = fs.readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8')
        for (let n of names) {
            assert.strict.deepStrictEqual(c.includes(`export { default as ${n} } from './${n}.mjs'`), true, n)
        }
        assert.strict.deepStrictEqual(c.includes('_diag'), false)
    })

    it(`should not statically import any Node builtin module in the dependency closure`, function() {
        //R-DIAG-01 規則2(設計§6.1): 依賴閉包不得靜態import任何Node內建模組(瀏覽器亦可載入), util.types以process.getBuiltinModule探測
        let seen = new Set()
        let bad = []
        let walk = (fn) => {
            if (seen.has(fn)) {
                return
            }
            seen.add(fn)
            let c = fs.readFileSync(new URL(`../src/${fn}`, import.meta.url), 'utf8')
            for (let m of c.matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)) {
                let dep = m[1]
                if (dep.startsWith('./')) {
                    walk(dep.slice(2))
                }
                else {
                    bad.push(`${fn}: ${dep}`)
                }
            }
        }
        for (let n of names) {
            walk(`${n}.mjs`)
        }
        assert.strict.deepStrictEqual(bad, [])
        assert.strict.deepStrictEqual(seen.has('_diagKit.mjs') && seen.has('_diagCodes.mjs') && seen.has('_pmMarkHandled.mjs'), true)
    })

    it(`_diagIfAsked之相依閉包只含發送核心, 不帶入getDiag所附方法之相依(打包體積, 排程第1369項⓪之一)`, function() {
        //R-DIAG-01 規則1: 只需輸出診斷者取_getDiagEmit(發送程式_diagEmitCore與getDiag共用, 為單一實作); 帶入getDiag、maskDiagErr、maskDiagText或getDiagShape即約65個函數之打包變大
        let seen = new Set()
        let walk = (fn) => {
            if (seen.has(fn)) {
                return
            }
            seen.add(fn)
            let c = fs.readFileSync(new URL(`../src/${fn}`, import.meta.url), 'utf8')
            for (let m of c.matchAll(/^import\s(?:[^'"]|\n)*?from\s+['"]\.\/([^'"]+)['"]/gm)) {
                walk(m[1])
            }
        }
        walk('_diagIfAsked.mjs')
        assert.strict.deepStrictEqual(seen.has('_getDiagEmit.mjs') && seen.has('_diagEmitCore.mjs') && seen.has('maskDiagCopy.mjs') && seen.has('getDiagBriefErr.mjs'), true)
        assert.strict.deepStrictEqual(['getDiag.mjs', 'maskDiagErr.mjs', 'maskDiagText.mjs', 'getDiagShape.mjs'].filter((n) => seen.has(n)), [])
    })

    it(`should contain 213 corpus cases with unique ids in 13 groups`, function() {
        //R-DIAG-01 規則12(dspec D5): 共用語料213案(設計§5.2之99案、§6.9之35案, 與diag-run03外審新增之25案、diag-run04自審與外審新增之12案、wsemi小輪run01新增之8案: C14、U22、R23、R24、O25、A11、A12、A13; 診斷通報輪新增H01~H16共16案: 形狀摘要getDiagShape; 排程第1030項新增3案: R25、R26、O26; 其續新增1案: R27; 第1043項第2批新增1案: O27; 排程第1271項新增3案: U23、U24、R28; 任意層跳脫之JSON與cookie鍵新增5案: T25~T28、K11; cookie鍵之後另有憑證鍵新增2案: T29、T30; 陣列元素之保型、toString與toJSON、表單編碼新增3案: R29、R30、U25)
        let ids = corpus.cases.map((c) => c.id)
        assert.strict.deepStrictEqual(ids.length, 213)
        assert.strict.deepStrictEqual(new Set(ids).size, 213)
        let g = {}
        for (let c of corpus.cases) {
            g[c.group] = (g[c.group] || 0) + 1
        }
        assert.strict.deepStrictEqual(['T25', 'T26', 'T27', 'T28', 'T29', 'T30', 'K11', 'U25', 'R29', 'R30'].filter((id) => corpus.cases.find((c) => c.id === id).wire === true), []) //新增之案不設wire, 各套件之接線處置表不受影響
        assert.strict.deepStrictEqual(g, { T: 30, K: 11, V: 10, B: 3, E: 14, P: 9, S: 11, C: 14, U: 25, R: 30, O: 27, A: 13, H: 16 })
    })

    it(`should flag 5-character fragments of case-registered secrets and read cross-realm Maps in the corpus checker (diag-run03 terra #30, #31)`, async function() {
        //dspec D5: 判讀器之秘密殘留檢查涵蓋ctx.extra之可還原片段; collect以品牌檢查走訪跨realm之Map與Set
        let vm = await import('vm')
        let c = corpus.cases.find((x) => x.id === 'R02')
        let ctx = corpus.mkCtx({ util: true })
        c.make(ctx)
        assert.strict.deepStrictEqual(ctx.extra.indexOf('w0rdQ9') >= 0, true)
        //輸出物件滿足R02之check(副本、instanceof、code、帳號不遮、有***), 只殘留登錄秘密w0rdQ9之5字元片段: 須判失敗
        let out = { r: Object.assign(new Error('dbuser *** w0rdQ'), { code: '3D000' }), same: false, inst: true, code: '3D000' }
        assert.strict.deepStrictEqual(c.expect.check(out), true)
        assert.strict.deepStrictEqual(corpus.verify(c, out, ctx), 'secret leaked: "w0rdQ"')
        let m = vm.runInNewContext('new Map([["k", "Pw9xQ!z7"]])')
        let s = vm.runInNewContext('new Set(["Pw9xQ!z7"])')
        assert.strict.deepStrictEqual([corpus.collect(m).ss.indexOf('Pw9xQ!z7') >= 0, corpus.collect(s).ss.indexOf('Pw9xQ!z7') >= 0], [true, true])
    })

    it(`should inspect own properties of functions and fail when the walk limit is exceeded in the corpus checker (diag-run04 terra #16, #18)`, function() {
        //dspec D5: 判讀器之秘密殘留檢查走訪函數之自有屬性; 走訪超過上限時判失敗(不把未走訪之尾端視為乾淨)
        let ctx = corpus.mkCtx({ util: true })
        let fn = function() {}
        fn.note = ctx.sec.password
        let r15 = corpus.cases.find((x) => x.id === 'R15')
        let fake = { r1: { fn: '[Function]' }, rp: { v: fn }, top: '[Function]', keep: [true, true, true, true, true, true] }
        assert.strict.deepStrictEqual(r15.expect.check(fake), true)
        assert.strict.deepStrictEqual(corpus.verify(r15, fake, ctx), `secret leaked: ${JSON.stringify(ctx.sec.password)}`)
        let big = Array(200010).fill('OK').concat(ctx.sec.password)
        assert.strict.deepStrictEqual(corpus.verify({ expect: { noSecret: 'reject' } }, big, corpus.mkCtx({ util: true })), 'checker walk limit exceeded (output not fully inspected)')
        assert.strict.deepStrictEqual(corpus.verify({ expect: { noSecret: 'reject' } }, Array(1000).fill('OK'), corpus.mkCtx({ util: true })), null)
    })

    it(`should normalize safe in time linear in the number of keys (diag-run03 terra #26, process CPU time)`, function() {
        //dspec D4: 摘要正規化之成本與鍵數成線性(白名單以Set查); 同總規模(40次×1000對4次×10000)之CPU時間比: 線性約1倍、平方約10倍(各取3次之最小值)
        let run = (n, times) => {
            let keys = []
            let safe = {}
            for (let i = 0; i < n; i++) {
                keys.push(`k${i}`)
                safe[`k${i}`] = i
            }
            let diag = getDiag({ funLog: () => {} }, { safeKeys: keys })
            let best = Infinity
            for (let r = 0; r < 3; r++) {
                let t = process.cpuUsage()
                for (let j = 0; j < times; j++) {
                    diag('op', safe)
                }
                let d = process.cpuUsage(t)
                best = Math.min(best, d.user + d.system)
            }
            return best
        }
        let a = run(1000, 40)
        let b = run(10000, 4)
        assert.strict.deepStrictEqual(b <= Math.max(a, 32000) * 2.5, true, `${a} ${b}`)
    })

    it(`should give every wire case a make(ctx) that returns an input for downstream call sites`, function() {
        //設計§5.1: 各套件之接線測試以語料之make(ctx)經其真實呼叫點執行(外審terra #1: wire案缺make)
        let ws = corpus.cases.filter((c) => c.wire)
        assert.strict.deepStrictEqual(ws.length >= 20, true)
        for (let c of ws) {
            let v = c.make(corpus.mkCtx({}))
            assert.strict.notDeepStrictEqual(v, undefined, c.id)
        }
    })

    it(`should fail closed when the secrets source cannot be read (terra #19, #27)`, function() {
        //dspec D4: 秘密清單取不到時不把未知細節當成安全值輸出, 且方法永不拋錯
        let { proxy, revoke } = Proxy.revocable([], {})
        let d1 = getDiag({}, {
            secrets: () => {
                throw new Error('fail')
            }
        })
        let d2 = getDiag({}, { secrets: proxy })
        revoke()
        for (let d of [d1, d2]) {
            assert.strict.deepStrictEqual([d.mask('oops secret9'), d.copy({ x: 'secret9' }), d.err('secret9'), d.err(new Error('secret9')).message], ['***', '[Uncopyable]', '***', '***'])
        }
        let got = null
        getDiag({
            funLog: (...args) => {
                got = args
            }
        }, {
            secrets: () => {
                throw new Error('fail')
            }
        })('lb', {}, () => ({ x: 'secret9' }))
        assert.strict.deepStrictEqual(got, ['lb', {}, '(unprintable)'])
    })

    it(`should not run getters in the package declaration and never throw at construction (terra #26)`, function() {
        //設計§3.4.1: 不執行使用端getter; D4: getDiag不拋錯
        let n = 0
        let keys = ['mode']
        Object.defineProperty(keys, '1', {
            enumerable: true,
            get() {
                n++
                throw new Error('a')
            }
        })
        let pats = ['pragmaKey']
        Object.defineProperty(pats, 'slice', {
            get() {
                n++
                throw new Error('a')
            }
        })
        let d = getDiag({}, { safeKeys: keys, patterns: pats })
        assert.strict.deepStrictEqual([n, d.mask('PRAGMA key=\'k1\'')], [0, 'PRAGMA key=\'***\''])
    })

    it(`should not apply detailOnly path patterns to external values and keep storage paths in reject outputs (terra #12, #13, Q3)`, function() {
        //Q3: 對外錯誤值不遮儲存路徑; 路徑類具名樣式(fsPathTail、receivedTail)只用於診斷輸出
        let p = 'C:\\data\\db01'
        let diag = getDiag({}, { secrets: getDiagSecrets({ password: 'secret9', paths: [p] }), patterns: ['fsPathTail'] })
        let e = Object.assign(new Error(`ENOENT, open '${p}'`), { path: p })
        assert.strict.deepStrictEqual(diag.err(e), e)
        assert.strict.deepStrictEqual(diag.mask(`ENOENT, open '${p}'`), `ENOENT, open '${p}'`)
        assert.strict.deepStrictEqual(diag.copy(e).message, 'ENOENT, open \'***\'')
        let child = Object.assign(new Error('x secret9'), { path: 'D:\\data\\db02' })
        let outer = new Error('outer')
        outer.details = { child }
        let r = diag.err(outer)
        assert.strict.deepStrictEqual([r !== outer, r.details.child.message, r.details.child.path], [true, 'x ***', 'D:\\data\\db02'])
    })

    it(`should mark only non-Proxy return values without running traps (terra #29)`, function() {
        //設計§3.4.1: 可偵測之Proxy不觸發陷阱
        let n = 0
        let h = {
            getPrototypeOf(t) {
                n++
                return Reflect.getPrototypeOf(t)
            },
            get(t, k) {
                n++
                return Reflect.get(t, k)
            }
        }
        getDiag({ funLog: () => new Proxy({}, h) }, {})('lb', {})
        assert.strict.deepStrictEqual(n, 0)
    })

    it(`should mask a non-string external value given to diag.mask (capi #12d)`, function() {
        //設計§6.5第7條: webdata回遠端之{ state:'error', msg }經diag.mask(msg常為Error)
        let diag = getDiag({}, { secrets: getDiagSecrets({ password: 'Pw9xQ!z7' }) })
        let r = diag.mask(new Error('auth Pw9xQ!z7'))
        assert.strict.deepStrictEqual([r instanceof Error, r.message], [true, 'auth ***'])
    })

    it(`should only drop the unreadable cell of safe (capi #24)`, function() {
        //設計§3.8: 一格不可序列化只影響該格
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        let got = null
        getDiag({
            funLog: (l, s) => {
                got = s
            }
        }, { safeKeys: ['a', 'p'] })('lb', { a: 1, p: proxy })
        assert.strict.deepStrictEqual(got.a, 1)
    })

    it(`should merge extra sources with diag.with and keep the base`, function() {
        //設計§6.2第7條: diag.with(src)回傳併入額外來源之新diag(單次呼叫之帳密)
        let diag = getDiag({}, { secrets: getDiagSecrets({ password: 'basePw99' }) })
        let d2 = diag.with({ password: 'extraPw77' })
        assert.strict.deepStrictEqual(d2.mask('a basePw99 extraPw77'), 'a *** ***')
        assert.strict.deepStrictEqual(diag.mask('a basePw99 extraPw77'), 'a *** extraPw77')
    })

    it(`should call a function form of secrets on each output`, function() {
        //設計§3.2.1: secrets可為回傳清單之函數, 每次輸出時呼叫(權杖簿)
        let book = ['tokA123']
        let diag = getDiag({}, { secrets: () => getDiagSecrets({ values: book }) })
        assert.strict.deepStrictEqual(diag.mask('x tokA123 tokB456'), 'x *** tokB456')
        book.push('tokB456')
        assert.strict.deepStrictEqual(diag.mask('x tokA123 tokB456'), 'x *** ***')
    })

    it(`should mask external text and errors with the reject list and detail with the detail list`, function() {
        //dspec D3與Q3: 對外錯誤值(diag.err、diag.mask)只遮憑證, 不遮單獨帳號與儲存路徑; 診斷細節(diag.copy)遮全部來源
        let diag = getDiag({}, { secrets: getDiagSecrets({ username: 'dbuser', password: 'Pw9xQ!z7', paths: ['C:\\db\\x1'] }) })
        let s = 'user dbuser at C:\\db\\x1 pw Pw9xQ!z7'
        assert.strict.deepStrictEqual(diag.mask(s), 'user dbuser at C:\\db\\x1 pw ***')
        assert.strict.deepStrictEqual(diag.copy(s), 'user *** at *** pw ***')
        assert.strict.deepStrictEqual(diag.err(new Error(s)).message, 'user dbuser at C:\\db\\x1 pw ***')
    })

    diagSuite('getDiag')

})


//排程第610項⑥①(twsm1): level為'warn'寫console.warn(其餘通道不變, funLog之引數不變); diag.brief(err, { format: 'text' })回行內字串
describe(`getDiag warn level and brief text`, function() {

    //capture, 攔console.log/warn/error, 回傳各通道之呼叫引數
    let capture = (fn) => {
        let rec = { log: [], warn: [], error: [] }
        let raw = { log: console.log, warn: console.warn, error: console.error }
        for (let k of Object.keys(rec)) {
            console[k] = (...a) => rec[k].push(a)
        }
        try {
            fn()
        }
        finally {
            for (let k of Object.keys(rec)) {
                console[k] = raw[k]
            }
        }
        return rec
    }

    it(`should write to console.warn when level is 'warn' (label only, label with safe, and detail with logDetail)`, function() {
        let e = Object.assign(new Error('token=abc123 failed'), { code: 'ENOENT' })
        let r1 = capture(() => getDiag()('opt.kpOld was removed', undefined, undefined, 'warn'))
        let r2 = capture(() => {
            let diag = getDiag()
            diag('x failed', diag.brief(e), () => e, 'warn')
        })
        let r3 = capture(() => getDiag({ logDetail: true })('x failed', {}, () => e, 'warn'))
        assert.strict.deepStrictEqual([r1.warn, r1.log, r1.error], [[['opt.kpOld was removed']], [], []])
        assert.strict.deepStrictEqual([r2.warn, r2.log, r2.error], [[['x failed', { errType: 'Error', errCode: 'ENOENT' }]], [], []])
        assert.strict.deepStrictEqual([r3.warn.length, r3.log.length, r3.error.length], [1, 0, 0])
        assert.strict.deepStrictEqual(r3.warn[0][1] instanceof Error && r3.warn[0][1].message, 'token=*** failed')
    })

    it(`should keep other levels unchanged: 'error' to console.error, anything else (including 'WARN', 'warning', undefined) to console.log`, function() {
        for (let [lv, ch] of [['error', 'error'], ['WARN', 'log'], ['warning', 'log'], [undefined, 'log'], ['log', 'log'], [1, 'log']]) {
            let r = capture(() => getDiag()('lb', undefined, undefined, lv))
            let got = Object.keys(r).filter((k) => r[k].length > 0)
            assert.strict.deepStrictEqual(got, [ch], String(lv))
        }
    })

    it(`should not pass the level to funLog (funLog arguments unchanged: 2 without getDetail, 3 with getDetail)`, function() {
        let calls = []
        let fl = (...a) => calls.push(a.length)
        let r = capture(() => {
            let diag = getDiag({ funLog: fl })
            diag('a', { errType: 'Error' }, undefined, 'warn')
            diag('b', { errType: 'Error' }, () => 1, 'warn')
        })
        assert.strict.deepStrictEqual([calls, r.warn.length, r.log.length], [[2, 3], 0, 0])
    })

    it(`should return the inline text form from diag.brief(err, { format: 'text' }) using the declared codes, types and nested`, function() {
        let diag = getDiag({}, { codes: ['sqlstate'], types: ['DbError'], nested: ['cause'] })
        class DbError extends Error {}
        let e1 = Object.assign(new DbError('dup'), { name: 'error', code: '23505' })
        let e2 = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('c'), { code: 'ECONNREFUSED' }) })
        assert.strict.deepStrictEqual([diag.brief(e1, { format: 'text' }), diag.brief(e2, { format: 'text' })], ['(DbError 23505)', '(TypeError ECONNREFUSED)'])
        assert.strict.deepStrictEqual([diag.brief(e1), diag.brief(e1, 'text'), diag.brief(e1, { format: 'TEXT' })], [{ errType: 'DbError', errCode: '23505' }, { errType: 'DbError', errCode: '23505' }, { errType: 'DbError', errCode: '23505' }])
    })

})


//主控裁定(twsm1b; R-DIAG-01規則16): label之正規化(_diagKit之normLabel)改用ctlToQ——Unicode類別Cc、Cf、Zl、Zp之每個碼位換成?(同maskDiagCtrl、getDiagShape之鍵名), 原只換C0、DEL、C1與U+2028/2029(不換雙向覆寫、零寬字元等Cf)
describe(`getDiag label之控制字元與格式字元(twsm1b)`, function() {

    it(`should replace every Cc, Cf, Zl and Zp character of the label with ? on console and in genDiagFunLog, the same as maskDiagCtrl`, async function() {
        let maskDiagCtrl = (await import('../src/maskDiagCtrl.mjs')).default
        let genDiagFunLog = (await import('../src/genDiagFunLog.mjs')).default
        let repl = [0x00, 0x1f, 0x7f, 0x85, 0x9f, 0xad, 0x61c, 0x200b, 0x200e, 0x202a, 0x202e, 0x2066, 0x2069, 0x206a, 0xfeff, 0x2028, 0x2029, 0xe0001]
        let keep = [0x20, 0xa0, 0x2027, 0x4e2d, 0x1f600]
        for (let cp of [...repl, ...keep]) {
            let c = String.fromCodePoint(cp)
            let label = `a${c}b`
            let want = repl.includes(cp) ? 'a?b' : label
            let got = null
            let ol = console.log
            console.log = (...a) => {
                got = a[0]
            }
            try {
                getDiag()(label)
            }
            finally {
                console.log = ol
            }
            let rs = []
            genDiagFunLog((o) => rs.push(o)).funLog(label, {})
            assert.strict.deepStrictEqual([got, rs[0].label, maskDiagCtrl(label)], [want, want, want], cp.toString(16))
        }
    })

    it(`should still cut the label to 200 characters after the replacement`, function() {
        let got = null
        let ol = console.log
        console.log = (...a) => {
            got = a[0]
        }
        try {
            getDiag()(`${String.fromCodePoint(0x202e)}${'x'.repeat(300)}`)
        }
        finally {
            console.log = ol
        }
        assert.strict.deepStrictEqual(got, `?${'x'.repeat(199)}`)
    })

    it(`should keep a lone surrogate of the input at the 200-character cut of the label and of a safe string, and drop only a pair split by it (R-STR-CUT-01)`, async function() {
        //R-STR-CUT-01規則2: 輸入本來就有之孤立代理碼元照留; console出口與genDiagFunLog同一規則
        let genDiagFunLog = (await import('../src/genDiagFunLog.mjs')).default
        let x = 'x'.repeat(199)
        for (let [s, want] of [[`${x}\ud83dyz`, `${x}\ud83d`], [`${x}\ude00yz`, `${x}\ude00`], [`${x}\ud83d\ude00z`, x]]) {
            let got = null
            let ol = console.log
            console.log = (...a) => {
                got = a
            }
            try {
                getDiag({}, { safeKeys: ['a'] })(s, { a: s })
            }
            finally {
                console.log = ol
            }
            let rs = []
            genDiagFunLog((o) => rs.push(o)).funLog(s, { a: s })
            assert.strict.deepStrictEqual([got[0], got[1], rs[0].label, rs[0].safe], [want, { a: want }, want, { a: want }], JSON.stringify(s.slice(198)))
        }
    })

})


//排程第1030項(2026-12-09): console出口之回傳值同funLog出口標記已處理——console被換成非同步記錄器(回傳被reject之原生Promise)時, 行程不因未處理之拒絕結束
//以子行程驗(Node預設對未處理之拒絕即結束行程; mocha行程內不判失敗): 各出口各一案, 子行程須離開碼0且印出各通道之呼叫次數
describe(`getDiag console出口之回傳值(排程第1030項)`, function() {

    this.timeout(20000)

    let dir = new URL('../src/', import.meta.url).href
    let run = (body, impl) => {
        let code = [
            `import getDiag from '${dir}getDiag.mjs'`,
            `import evEmit from '${dir}evEmit.mjs'`,
            `import evem from '${dir}evem.mjs'`,
            `let n = { log: 0, warn: 0, error: 0 }`,
            impl || `for (let m of ['log', 'warn', 'error']) { console[m] = () => { n[m]++; return Promise.reject(new Error('logger down')) } }`,
            body,
            `for (let i = 0; i < 3; i++) { await new Promise((r) => setImmediate(r)) }`,
            `process.stdout.write(JSON.stringify(n))`,
        ].join('\n')
        //未處理之拒絕之處置固定為Node預設(throw): 不隨外部之NODE_OPTIONS改變, 否則缺陷版亦可能通過
        let o = spawnSync(process.execPath, ['--unhandled-rejections=throw', '--input-type=module', '-e', code], { encoding: 'utf8', timeout: 15000, windowsHide: true })
        return [o.status, o.stdout, o.stderr.includes('logger down')]
    }

    it(`摘要出口(label與safe): console.error回傳被reject之Promise不使行程結束`, function() {
        let r = run(`getDiag()('lb', { errType: 'Error' }, undefined, 'error')`)
        assert.strict.deepStrictEqual(r, [0, '{"log":0,"warn":0,"error":1}', false])
    })

    it(`只有label之出口: console.warn回傳被reject之Promise不使行程結束`, function() {
        let r = run(`getDiag()('lb', undefined, undefined, 'warn')`)
        assert.strict.deepStrictEqual(r, [0, '{"log":0,"warn":1,"error":0}', false])
    })

    it(`logDetail之細節出口: console.log回傳被reject之Promise不使行程結束`, function() {
        let r = run(`getDiag({ logDetail: true })('lb', {}, () => 'd')`)
        assert.strict.deepStrictEqual(r, [0, '{"log":1,"warn":0,"error":0}', false])
    })

    it(`console拋錯即放棄(ws1043c B07: 不再以(label, '(unprintable)')再寫第二次), 行程不結束`, function() {
        //JSDoc: 先組好引數再呼叫console恰一次，console拋錯即放棄(不再寫第二次)
        let impl = `console.error = (...a) => { n.error++; if (n.error === 1) { throw new Error('sync') } n.args = a; return Promise.reject(new Error('logger down')) }`
        let r = run(`getDiag()('lb', { errType: 'Error' }, undefined, 'error')`, impl)
        assert.strict.deepStrictEqual(r, [0, '{"log":0,"warn":0,"error":1}', false])
    })

    it(`funLog回傳之原生Promise其constructor之getter拋錯者仍標記已處理(ws1043c B06): 繼承之getter、自有可設定之getter、constructor非物件, 行程不結束且自有屬性還原`, function() {
        //JSDoc(pmMarkHandled): then因讀constructor或其Symbol.species失敗而拋錯者, 暫設自有constructor為undefined後掛上處理即還原
        let body = [
            //繼承之getter拋錯(子類別之原型)
            `class P2 extends Promise {}`,
            `Object.defineProperty(P2.prototype, 'constructor', { get() { throw new Error('ctor getter') }, configurable: true })`,
            `let p1 = Promise.reject(new Error('logger down'))`,
            `Object.setPrototypeOf(p1, P2.prototype)`,
            `getDiag({ funLog: () => p1 })('lb', { errType: 'Error' }, () => 'd')`,
            //自有可設定之getter拋錯
            `let g = function() { throw new Error('own getter') }`,
            `let p2 = Promise.reject(new Error('logger down'))`,
            `Object.defineProperty(p2, 'constructor', { get: g, configurable: true })`,
            `getDiag({ funLog: () => p2 })('lb', { errType: 'Error' })`,
            //constructor為字串(species取得時拋TypeError)
            `let p3 = Promise.reject(new Error('logger down'))`,
            `Object.defineProperty(p3, 'constructor', { value: 'x', writable: true, configurable: true })`,
            `getDiag({ funLog: () => p3 })('lb', { errType: 'Error' })`,
            //還原: p1無自有constructor, p2之getter與p3之值原樣
            `n.own1 = Object.getOwnPropertyNames(p1).includes('constructor')`,
            `let d2 = Object.getOwnPropertyDescriptor(p2, 'constructor')`,
            `n.own2 = d2.get === g && d2.configurable === true && d2.enumerable === false`,
            `let d3 = Object.getOwnPropertyDescriptor(p3, 'constructor')`,
            `n.own3 = d3.value === 'x' && d3.writable === true && d3.configurable === true`,
        ].join('\n')
        let r = run(body)
        assert.strict.deepStrictEqual(r, [0, '{"log":0,"warn":0,"error":0,"own1":false,"own2":true,"own3":true}', false])
    })

    it(`funLog回傳之原生Promise其自有constructor為不可設定而可寫之非物件值者仍標記已處理(ws1043c外審B F09), 值與屬性特徵還原`, function() {
        //JSDoc(pmMarkHandled): 自有constructor不可設定而可寫者只暫改其值(暫設undefined), 掛上處理即還原
        let body = [
            `let p4 = Promise.reject(new Error('logger down'))`,
            `Object.defineProperty(p4, 'constructor', { value: 5, writable: true, configurable: false })`,
            `getDiag({ funLog: () => p4 })('lb', { errType: 'Error' })`,
            `let d4 = Object.getOwnPropertyDescriptor(p4, 'constructor')`,
            `n.own4 = d4.value === 5 && d4.writable === true && d4.configurable === false && d4.enumerable === false`,
        ].join('\n')
        let r = run(body)
        assert.strict.deepStrictEqual(r, [0, '{"log":0,"warn":0,"error":0,"own4":true}', false])
    })

    it(`evEmit之預設通報(無error監聽者)經console出口: 回傳被reject之Promise不使行程結束`, function() {
        let r = run(`let ev = evem()\nev.on('x', () => { throw new Error('listener') })\nevEmit(ev, 'x')`)
        assert.strict.deepStrictEqual(r, [0, '{"log":0,"warn":0,"error":1}', false])
    })

    it(`console出口以console為this呼叫(同直接呼叫console[method])`, function() {
        let seen = null
        let ol = console.log
        console.log = function() {
            seen = this
        }
        try {
            getDiag()('lb')
        }
        finally {
            console.log = ol
        }
        assert.ok(seen === console, 'console method was not called with console as this')
    })

    it(`console回傳一般thenable(非原生Promise)者不呼叫其then(同funLog出口)`, function() {
        let called = 0
        let ol = console.log
        console.log = () => ({
            then: () => {
                called++
            },
        })
        try {
            getDiag()('lb')
        }
        finally {
            console.log = ol
        }
        assert.strict.deepStrictEqual(called, 0)
    })

})


describe(`getDiag console出口寫出後才拋錯者只輸出一次(ws1043c B07)`, function() {

    //rec, 期間把console[m]換成「記錄後拋錯」, 回傳記錄; 結束一律還原
    let rec = (m, fn) => {
        let got = []
        let keep = console[m]
        console[m] = (...a) => {
            got.push(a)
            throw new Error('after write')
        }
        try {
            fn()
        }
        finally {
            console[m] = keep
        }
        return got
    }

    it(`logDetail之細節出口: console.log記錄後拋錯, 同一次失敗只記錄一次(label, detail)`, function() {
        //JSDoc: 先組好引數再呼叫console恰一次(寫出後才拋錯者亦只輸出一次)
        let got = rec('log', () => getDiag({ logDetail: true })('lb', { errType: 'Error' }, () => 'd'))
        assert.strict.deepStrictEqual(got, [['lb', 'd']])
    })

    it(`摘要出口: console.error記錄後拋錯, 同一次失敗只記錄一次(label, safe)`, function() {
        let got = rec('error', () => getDiag()('lb', { errType: 'Error' }, undefined, 'error'))
        assert.strict.deepStrictEqual(got, [['lb', { errType: 'Error' }]])
    })

    it(`只有label之出口: console.warn記錄後拋錯, 只記錄一次(label)`, function() {
        let got = rec('warn', () => getDiag()('lb', undefined, undefined, 'warn'))
        assert.strict.deepStrictEqual(got, [['lb']])
    })

})


//排程第1369項⓪之一: 發送核心(diag與brief)自getDiag分出, 由getDiag、_getDiagEmit(_diagIfAsked、evEmit、fsEvem用)與供內嵌之精簡進入點共用(_diagEmitCore); 下列固定其行為(R-DIAG-01)
describe(`getDiag emit core`, function() {

    //funCap, 收funLog之引數
    let funCap = (props) => {
        let calls = []
        let funLog = (...a) => {
            calls.push(a)
        }
        Object.assign(funLog, props)
        return { calls, funLog }
    }

    //seq, 依序回傳各次之清單(最後一組之後持續回傳最後一組)
    let seq = (lists) => {
        let i = 0
        return () => lists[Math.min(i++, lists.length - 1)]
    }

    it(`should pass (label, safe) without calling getDetail only when funLog.noDetail is true`, function() {
        //設計§6.7第5條: funLog帶noDetail===true(恰為true)者不呼叫getDetail; 無getDetail者為2引數
        let n = 0
        let getDetail = () => {
            n++
            return 'd'
        }
        let a = funCap({ noDetail: true })
        getDiag({ funLog: a.funLog })('lbA', { errCode: 'E1' }, getDetail)
        let b = funCap({ noDetail: 'yes' })
        getDiag({ funLog: b.funLog })('lbB', { errCode: 'E1' }, getDetail)
        let c = funCap()
        getDiag({ funLog: c.funLog })('lbC', { errCode: 'E1' })
        assert.strict.deepStrictEqual([n, a.calls, b.calls, c.calls], [1, [['lbA', { errCode: 'E1' }]], [['lbB', { errCode: 'E1' }, 'd']], [['lbC', { errCode: 'E1' }]]])
    })

    it(`should not run traps of a Proxy given as diag.brief options`, function() {
        //diag.brief之第2引數只讀其自有資料屬性format, 可偵測之Proxy不讀(不觸發陷阱)
        let n = 0
        let handler = new Proxy({}, {
            get(t, trap) {
                return (...a) => {
                    n++
                    return Reflect[trap](...a)
                }
            },
        })
        let r = getDiag().brief(new TypeError('x'), new Proxy({ format: 'text' }, handler))
        assert.strict.deepStrictEqual([n, r], [0, { errType: 'TypeError' }])
    })

    it(`should mark a rejected promise returned by getDetail as handled when the lists are unreadable`, async function() {
        //getDetail回傳之原生Promise(含rejected)標記已處理; 秘密取不到時細節為'(unprintable)'而不經maskDiagCopy
        let seen = []
        let onRej = (e) => {
            seen.push(e)
        }
        let a = funCap()
        process.on('unhandledRejection', onRej)
        try {
            getDiag({ funLog: a.funLog }, { secrets: () => undefined })('lb', {}, () => Promise.reject(new Error('probe-detail')))
            await new Promise((resolve) => setTimeout(resolve, 20))
        }
        finally {
            process.removeListener('unhandledRejection', onRej)
        }
        assert.strict.deepStrictEqual([seen, a.calls], [[], [['lb', {}, '(unprintable)']]])
    })

    it(`should apply the package patterns to details and to copy, mask and err`, function() {
        //cfg.patterns(同maskDiagText)用於診斷細節與各遮罩方法
        let a = funCap()
        let diag = getDiag({ funLog: a.funLog }, { patterns: [{ src: 'SESS-[0-9]+' }] })
        diag('lb', {}, () => 'id SESS-123')
        assert.strict.deepStrictEqual([a.calls[0][2], diag.copy('SESS-9'), diag.mask('SESS-9'), diag.err(new Error('SESS-9')).message], ['id ***', '***', '***', '***'])
    })

    it(`should reuse the merged list of diag.with only for the very same frozen lists`, function() {
        //併入額外來源(diag.with)且secrets為函數: 兩清單皆與前次為同一份時沿用合併結果, 任一份換新即重新合併
        let A = Object.freeze(['tokAAA111'])
        let B = Object.freeze(['tokBBB222'])
        let R = Object.freeze(['tokRRR333'])
        let S = Object.freeze(['tokSSS444'])
        let s = 'tokAAA111 tokBBB222 tokRRR333 tokSSS444 extraPw77'
        let secrets = seq([{ detail: A, reject: R }, { detail: A, reject: R }, { detail: B, reject: R }, { detail: B, reject: S }])
        let diag = getDiag({}, { secrets }).with({ password: 'extraPw77' })
        let out = [diag.copy(s), diag.copy(s), diag.copy(s), diag.mask(s)]
        assert.strict.deepStrictEqual(out, [
            '*** tokBBB222 tokRRR333 tokSSS444 ***',
            '*** tokBBB222 tokRRR333 tokSSS444 ***',
            'tokAAA111 *** tokRRR333 tokSSS444 ***',
            'tokAAA111 tokBBB222 tokRRR333 *** ***',
        ])
    })

    it(`should not reuse the merged list when one of the lists is not frozen`, function() {
        //未凍結之清單(如權杖簿)可被原地修改, 每次重新合併
        let detail = ['tokAAA111']
        let reject1 = Object.freeze(['tokRRR333'])
        let d1 = getDiag({}, { secrets: () => ({ detail, reject: reject1 }) }).with({ password: 'extraPw77' })
        let r1 = [d1.copy('tokAAA111 tokBBB222')]
        detail.push('tokBBB222')
        r1.push(d1.copy('tokAAA111 tokBBB222'))
        let detail2 = Object.freeze(['tokAAA111'])
        let reject2 = ['tokRRR333']
        let d2 = getDiag({}, { secrets: () => ({ detail: detail2, reject: reject2 }) }).with({ password: 'extraPw77' })
        let r2 = [d2.mask('tokRRR333 tokSSS444')]
        reject2.push('tokSSS444')
        r2.push(d2.mask('tokRRR333 tokSSS444'))
        assert.strict.deepStrictEqual([r1, r2], [['*** tokBBB222', '*** ***'], ['*** tokSSS444', '*** ***']])
    })

    it(`should stay fail-closed for inconsistent Proxy lists when util.types is unavailable`, function() {
        //無util.types(瀏覽器退路)時Proxy不可偵測: 併入時清單以嚴格方式讀取(改回報存取器之項即取不到), isFrozen拋錯之清單視為未凍結而不沿用合併結果
        let code = `
            process.getBuiltinModule = undefined
            let { default: getDiag } = await import(${JSON.stringify(new URL('../src/getDiag.mjs', import.meta.url).href)})
            //flip, 索引0第1次回報資料屬性, 第2次起回報存取器屬性
            let flip = () => {
                let n = 0
                return new Proxy(['tokAAA111'], {
                    getOwnPropertyDescriptor(t, k) {
                        if (k === '0' && ++n > 1) {
                            return { get: () => 'tokAAA111', configurable: true, enumerable: true }
                        }
                        return Reflect.getOwnPropertyDescriptor(t, k)
                    },
                })
            }
            let plain = () => Object.freeze(['tokRRR333'])
            let run = (detail, reject) => getDiag({}, { secrets: () => ({ detail, reject }) }).with({ password: 'extraPw77' })
            let out = []
            out.push(run(flip(), plain()).copy('tokAAA111'))
            out.push(run(plain(), flip()).mask('tokAAA111'))
            let list = ['tokAAA111']
            let odd = new Proxy(list, {
                isExtensible() {
                    throw new Error('x')
                },
            })
            let d = run(odd, odd)
            out.push(d.copy('tokAAA111 tokBBB222'))
            list.push('tokBBB222')
            out.push(d.copy('tokAAA111 tokBBB222'))
            console.log(JSON.stringify(out))
        `
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
        assert.strict.deepStrictEqual([r.status, r.stdout.trim()], [0, JSON.stringify(['[Uncopyable]', '***', '*** tokBBB222', '*** ***'])], r.stderr)
    })

    it(`should keep getDiagEmit equal to getDiag(opt) without package declarations`, function() {
        //_diagIfAsked用之只輸出版: diag與brief同getDiag(opt)(safe只留errType、errCode), 不附其餘方法
        let a = funCap()
        let b = funCap()
        let safe = { errType: 'E', errCode: 'C', user: 'u1' }
        getDiagEmit({ funLog: a.funLog })('lb', safe)
        getDiag({ funLog: b.funLog })('lb', safe)
        let e = getDiagEmit({})
        assert.strict.deepStrictEqual([a.calls, b.calls], [[['lb', { errType: 'E', errCode: 'C' }]], [['lb', { errType: 'E', errCode: 'C' }]]])
        assert.strict.deepStrictEqual([e.brief(new TypeError('x')), Object.keys(e)], [{ errType: 'TypeError' }, ['brief']])
    })

    it(`should keep getDiagEmit(opt, safeKeys) equal to getDiag(opt, { safeKeys }), details included`, function() {
        //evEmit、fsEvem之通報以第2引數給safeKeys(原為getDiag之cfg.safeKeys): 白名單內之鍵保留, 細節照經遮罩
        let a = funCap()
        let b = funCap()
        let safe = { errType: 'E', origErrType: 'O', other: 1 }
        let detail = () => ({ err: new Error('token=abc123'), n: 1 })
        getDiagEmit({ funLog: a.funLog }, ['origErrType'])('lb', safe, detail)
        getDiag({ funLog: b.funLog }, { safeKeys: ['origErrType'] })('lb', safe, detail)
        let pick = (calls) => calls.map(([lb, sf, d]) => [lb, sf, d.err.message, d.n])
        assert.strict.deepStrictEqual([pick(a.calls), pick(b.calls)], [[['lb', { errType: 'E', origErrType: 'O' }, 'token=***', 1]], [['lb', { errType: 'E', origErrType: 'O' }, 'token=***', 1]]])
    })

    it(`should give only the safe summary and never call getDetail when the masking function for details is null`, function() {
        //供內嵌之精簡進入點(R-BUNDLE-LOWER-01規則5): 沒有細節之遮罩函數即不取細節, 不得以未遮罩者代之
        let n = 0
        let detail = () => {
            n++
            return 'token=abc123'
        }
        let a = funCap()
        genDiagEmit({ logDetail: true, funLog: a.funLog }, ['k'], null)('lb', { errType: 'E', k: 1, z: 2 }, detail)
        let logs = []
        let raw = console.error
        console.error = (...args) => logs.push(args)
        try {
            genDiagEmit({ logDetail: true }, [], null)('lb', { errType: 'E' }, detail, 'error')
        }
        finally {
            console.error = raw
        }
        assert.strict.deepStrictEqual([n, a.calls, logs], [0, [['lb', { errType: 'E', k: 1 }]], [['lb', { errType: 'E' }]]])
    })

    it(`should read logDetail, funLog and funLog.noDetail once each, in this order, at construction`, function() {
        //讀法之單一實作為_diagKit之readOpt: 各鍵只讀一次, 建構後不再讀
        for (let [name, make] of [['getDiag', (o) => getDiag(o)], ['getDiagEmit', (o) => getDiagEmit(o)]]) {
            let seen = []
            let calls = 0
            let funLog = Object.defineProperty(() => {
                calls++
            }, 'noDetail', {
                get() {
                    seen.push('noDetail')
                    return false
                },
            })
            let opt = {
                get funLog() {
                    seen.push('funLog')
                    return funLog
                },
                get logDetail() {
                    seen.push('logDetail')
                    return false
                },
            }
            let diag = make(opt)
            diag('lb', {}, () => 'd')
            diag('lb', {}, () => 'd')
            assert.strict.deepStrictEqual([seen, calls], [['logDetail', 'funLog', 'noDetail'], 2], name)
        }
    })

})
