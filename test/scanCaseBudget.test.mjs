import assert from 'assert/strict'
import path from 'path'
import { scanCaseBudget } from './tools/scanCaseBudget.mjs'


//R-TEST-PERF-01規則6之盤點工具(test/tools/scanCaseBudget.mjs)之自測: 以夾具原始碼驗其判讀, 不對現有測試檔作守門(工具只列清單供人工判讀, 既有之誤判見該規則)
describe(`scanCaseBudget (R-TEST-PERF-01規則6)`, function() {

    let opt = { fp: path.resolve('./test/x.test.mjs') }
    let HEAD = `import { spawnSync, spawn } from 'child_process'\n` //夾具第1行, 案由第2行起
    let RUN = `let run = (a, t = 60000) => spawnSync(process.execPath, [a], { encoding: 'utf8', timeout: t })\n`

    //scan, 掃描一段夾具; 各列取[案之時限, 時限之和, 子行程數, 判讀]
    let scan = (code, o = {}) => scanCaseBudget(HEAD + code, { ...opt, ...o }).rows.map((r) => [r.limit, r.ms, r.n, r.state])

    //ofBody, 只有1個案之夾具, body為案內之陳述式; 案時限limit
    let ofBody = (body, limit = 180000) => scan(`${RUN}it('x', async function() {\nthis.timeout(${limit})\n${body}\n})`)

    it(`should require the case limit to be at least the sum of the child limits plus 20000`, function() {
        //規則6: 案之時限不小於依序所起各子行程時限之和加20000; 等於者足夠, 少1毫秒者不足
        let two = `run('a')\nrun('b')`
        assert.deepEqual(ofBody(two, 140000), [[140000, 120000, 2, 'ok']])
        assert.deepEqual(ofBody(two, 139999), [[139999, 120000, 2, '不足']])
        assert.deepEqual(ofBody(two, 119999), [[119999, 120000, 2, '不足']])
        assert.deepEqual(ofBody(two, 0), [[0, 120000, 2, 'ok']]) //0為不限時
        assert.deepEqual(scanCaseBudget(`${HEAD}${RUN}it('x', function() {\n${two}\n})`, opt), {
            nCase: 1,
            rows: [{ line: 3, limit: 180000, need: 140000, ms: 120000, n: 2, none: 0, vague: false, state: 'ok' }],
        })
    })

    it(`should only count a case with one child process whose own limit fits`, function() {
        //只起1個子行程者不會發生「各自未逾時而合計超過」: 另列'單一'; 子行程之時限大於案之時限者仍為不足
        assert.deepEqual(ofBody(`run('a')`, 80000), [[80000, 60000, 1, 'ok']])
        assert.deepEqual(ofBody(`run('a')`, 79999), [[79999, 60000, 1, '單一']])
        assert.deepEqual(ofBody(`run('a')`, 60000), [[60000, 60000, 1, '單一']])
        assert.deepEqual(ofBody(`run('a')`, 59999), [[59999, 60000, 1, '不足']])
    })

    it(`should take the limit from the case, then the describe block, then the default`, function() {
        let two = `function() {\nrun('a')\nrun('b')\n}`
        assert.deepEqual(scan(`${RUN}it('x', ${two})`, { limit: 100000 }), [[100000, 120000, 2, '不足']])
        assert.deepEqual(scan(`${RUN}it('x', ${two})`), [[180000, 120000, 2, 'ok']]) //預設180000
        assert.deepEqual(scan(`${RUN}describe('d', function() {\nthis.timeout(90000)\nit('x', ${two})\n})\nit('y', ${two})`), [[90000, 120000, 2, '不足'], [180000, 120000, 2, 'ok']]) //只適用該describe
        assert.deepEqual(scan(`${RUN}describe('d', function() {\nthis.timeout(90000)\nit('x', function() {\nthis.timeout(150000)\nrun('a')\nrun('b')\n})\n})`), [[150000, 120000, 2, 'ok']]) //案內者優先
        assert.deepEqual(scan(`${RUN}describe('d', function() {\nthis.timeout(90000)\ndescribe('e', function() {\nit('x', ${two})\n})\n})`), [[90000, 120000, 2, '不足']]) //內層沿用外層
    })

    it(`should not read a limit from a string or from another function`, function() {
        //夾具字串內之this.timeout(0)不是該案之時限(以樣式比對原始碼者會誤讀為不限時)
        assert.deepEqual(ofBody(`let code = "it('y', function() { this.timeout(0) })"\nrun(code)\nrun(code)`, 130000), [[130000, 120000, 2, '不足']])
        assert.deepEqual(ofBody(`let f = function() { this.timeout(0) }\nrun('a')\nrun('b')`, 130000), [[130000, 120000, 2, '不足']])
    })

    it(`should evaluate a limit written as a formula`, function() {
        let loop = `for (let z of zs) {\nrun(z)\n}`
        assert.deepEqual(ofBody(loop, `zs.length * 60000 + 20000`), [[null, 60000, 1, '待判讀']]) //zs不明, 次數以1次計
        assert.deepEqual(scan(`${RUN}let zs = ['a', 'b', 'c']\nit('x', function() {\nthis.timeout(zs.length * 60000 + 20000)\n${loop}\n})`), [[200000, 180000, 3, 'ok']])
        assert.deepEqual(scan(`${RUN}let ps = [['a', 1], ['b', 2], ['a', 3]]\nlet zs = [...new Set(ps.map(([z]) => z)), 'UTC']\nit('x', function() {\nthis.timeout(zs.length * 60000 + 19999)\n${loop}\n})`), [[199999, 180000, 3, '不足']]) //去重後2項加1項
        assert.deepEqual(scan(`${RUN}let big = true\nit('x', function() {\nthis.timeout((big ? 2 : 1) * 60000 + 20000)\nrun('a')\nif (big) {\nrun('b')\n}\n})`), [[140000, 120000, 2, 'ok']])
    })

    it(`should add up the children started in a loop`, function() {
        let want = [[180000, 180000, 3, '不足']]
        assert.deepEqual(ofBody(`for (let z of ['a', 'b', 'c']) {\nrun(z)\n}`), want)
        assert.deepEqual(ofBody(`for (let i = 0; i < 3; i++) {\nrun(i)\n}`), want)
        assert.deepEqual(ofBody(`for (let i = 1; i <= 5; i += 2) {\nrun(i)\n}`), want)
        assert.deepEqual(ofBody(`let zs = ['a', 'b', 'c']\nzs.forEach((z) => run(z))`), want)
        assert.deepEqual(ofBody(`let rs = ['a', 'b', 'c'].map((z) => run(z))`), want)
        assert.deepEqual(ofBody(`for (let k of Object.keys({ a: 1, b: 2, c: 3 })) {\nrun(k)\n}`), want)
        assert.deepEqual(ofBody(`for (let [z, t] of [['a', 10000], ['b', 20000]]) {\nrun(z, t)\n}`), [[180000, 30000, 2, 'ok']]) //時限隨各項
    })

    it(`should follow helper functions with their arguments and default values`, function() {
        assert.deepEqual(ofBody(`run('a', 1000)\nrun('b')`), [[180000, 61000, 2, 'ok']])
        assert.deepEqual(scan(`${RUN}function both(a, o = {}) {\nlet t = o.timeout || 30000\nreturn [run(a, t), run(a, t)]\n}\nit('x', function() {\nboth('a')\nboth('b', { timeout: 70000 })\n})`), [[180000, 200000, 4, '不足']])
        assert.deepEqual(ofBody(`assert.ok(run('a').status === 0)\nassert.throws(() => run('b'))`), [[180000, 120000, 2, 'ok']]) //引數內之呼叫
        assert.deepEqual(ofBody(`let f = () => run('a')`), []) //只宣告而未呼叫者不計
    })

    it(`should follow a helper imported from test/tools`, function() {
        //test/tools/runChildCase.mjs之預設時限15000, natural模式8000
        let two = `let a = runChildCase('r', 'a')\nlet b = runChildCase('r', 'b', { exitMode: 'natural' })\nlet c = runChildCase('r', 'c', { timeout: 40000 })`
        let code = `import { runChildCase } from './tools/runChildCase.mjs'\nit('x', function() {\nthis.timeout(60000)\n${two}\n})`
        assert.deepEqual(scanCaseBudget(code, opt).rows.map((r) => [r.line, r.limit, r.ms, r.n, r.state]), [[2, 60000, 63000, 3, '不足']])
    })

    it(`should take the longest child of a Promise.all`, function() {
        //規則6: 並行者取最大者加20000
        let pm = `let go = (t) => new Promise((resolve) => {\nspawn('x', [], { timeout: t }).on('close', resolve)\n})\n`
        let of = (body, limit) => scan(`${pm}it('x', async function() {\nthis.timeout(${limit})\n${body}\n})`)
        assert.deepEqual(of(`await Promise.all([go(30000), go(50000), go(40000)])`, 70000), [[70000, 50000, 3, 'ok']])
        assert.deepEqual(of(`await Promise.all([go(30000), go(50000), go(40000)])`, 69999), [[69999, 50000, 3, '不足']])
        assert.deepEqual(of(`await Promise.all([1, 2, 3].map((i) => go(i * 10000)))`, 50000), [[50000, 30000, 3, 'ok']])
        assert.deepEqual(of(`await go(30000)\nawait go(50000)`, 70000), [[70000, 80000, 2, '不足']]) //依序者仍為和
    })

    it(`should leave to the reader what it cannot work out`, function() {
        assert.deepEqual(ofBody(`spawnSync('x', [])`), [[180000, 0, 1, '待判讀']]) //未給時限
        assert.deepEqual(ofBody(`spawnSync('x', [], { timeout: Number(process.env.T) })`), [[180000, 0, 1, '待判讀']]) //時限不明
        assert.deepEqual(ofBody(`for (let z of list()) {\nrun(z)\n}`), [[180000, 60000, 1, '待判讀']]) //次數不明
        assert.deepEqual(ofBody(`let zs = ['a']\nzs.push('b')\nfor (let z of zs) {\nrun(z)\n}`), [[180000, 60000, 1, '待判讀']]) //會被改寫之陣列
        assert.deepEqual(ofBody(`run('a')\nrun('b')`, `Number(process.env.T)`), [[null, 120000, 2, '待判讀']]) //案之時限不明
        assert.deepEqual(ofBody(`run('a')\nrun('b')\nrun('c')\nspawnSync('x', [])`), [[180000, 180000, 4, '不足']]) //可知部分已超過者仍列不足
    })

    it(`should take the larger branch when a condition is unknown`, function() {
        assert.deepEqual(ofBody(`if (process.env.T) {\nrun('a')\n}\nelse {\nrun('a')\nrun('b')\nrun('c')\n}`), [[180000, 180000, 3, '不足']])
        assert.deepEqual(ofBody(`if (false) {\nrun('a')\nrun('b')\nrun('c')\n}`), [])
    })

    it(`should cover hooks, cases registered in a loop and an aliased describe`, function() {
        let two = `function() {\nrun('a')\nrun('b')\n}`
        assert.deepEqual(scan(`${RUN}describe('d', function() {\nthis.timeout(100000)\nbefore(${two})\nit('x', function() {})\n})`), [[100000, 120000, 2, '不足']])
        assert.deepEqual(scan(`${RUN}for (let [k, n] of [['a', 1], ['b', 3], ['c', 2]]) {\nit(k, function() {\nfor (let i = 0; i < n; i++) {\nrun(k)\n}\n})\n}`), [[180000, 180000, 3, '不足']]) //同一列之多案只列最大者
        assert.deepEqual(scan(`${RUN}let des = process.env.T ? describe : describe.skip\ndes('d', function() {\nthis.timeout(100000)\nit('x', ${two})\n})`), [[100000, 120000, 2, '不足']])
        assert.deepEqual(scan(`${RUN}it.only('x', ${two})`), [[180000, 120000, 2, 'ok']])
    })

    it(`should ignore strings, injected functions and cleanup that runs only on failure`, function() {
        assert.deepEqual(ofBody(`let s = "spawnSync('x', [])"`), [])
        assert.deepEqual(scan(`it('x', function() {\nlet calls = []\nf({ spawn: (...a) => calls.push(a) })\n})`), [])
        assert.deepEqual(scan(`${RUN}function reapTree(pid) {\nreturn run(pid)\n}\nit('x', function() {\nreapTree(1)\nrun('a')\n})`), [[180000, 60000, 1, 'ok']])
        assert.deepEqual(scanCaseBudget(`it('x', function() {})\nit('y', function() {})`, opt), { nCase: 2, rows: [] })
    })

    it(`should recognise the other ways of loading child_process`, function() {
        let of = (head, call, pre = '') => scanCaseBudget(`${head}\nit('x', async function() {\nthis.timeout(30000)\n${pre}\n${call}\n${call}\n})`, opt).rows.map((r) => [r.ms, r.n, r.state])
        let want = [[40000, 2, '不足']]
        assert.deepEqual(of(`import cp from 'node:child_process'`, `cp.execFileSync('x', [], { timeout: 20000 })`), want)
        assert.deepEqual(of(`import * as cp from 'child_process'`, `cp.execSync('x', { timeout: 20000 })`), want)
        assert.deepEqual(of(`import { spawnSync as sp } from 'child_process'`, `sp('x', [], { timeout: 20000 })`), want)
        assert.deepEqual(of(``, `cp.spawnSync('x', [], { timeout: 20000 })`, `let cp = await import('child_process')`), want)
    })

})
