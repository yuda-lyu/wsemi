//scanCaseBudget.mjs: 盤查「案之時限小於該案依序所起各子行程時限之和加20000毫秒」者(R-TEST-PERF-01規則6之盤點指令; 非測試, 不帶.test.中綴)
//  為何: mocha於同步案結束時以實耗比時限, spawnSync期間逾時計時器不能觸發; 故各子行程皆未逾時而合計超過案之時限者, 案仍判失敗(只在全機忙碌時發生)
//用法: node test/tools/scanCaseBudget.mjs [測試資料夾, 預設./test] [--all, 連同其餘各案一併列出]
//輸出: 先列各類案數, 其後每案一列. 只列清單供人工判讀, 不作守門: 靜態判讀有誤判
//  不足: 案之時限小於合計; 或起2個以上子行程而案之時限小於合計加20000
//  單一: 只起1個子行程, 案之時限不小於該子行程之時限而餘裕未達20000; 不會發生「各自未逾時而合計超過」, 故只計數
//  待判讀: 合計無法靜態算出(子行程未給時限、迴圈次數或時限不明)
//作法: 以acorn解析, 自child_process之呼叫取選項timeout, 沿測試檔與test/tools內之輔助函數展開呼叫(帶入引數與預設值), for...of、for、陣列之map與forEach依可算得之次數累加,
//  Promise.all取最大者; 案之時限取案內之this.timeout, 無則取外層describe者, 再無則取package.json之--timeout. 迴圈內註冊之多案與鉤子(before等)皆逐一計, 同一列只列最大者
//已知盲點: 經src內函數所起之子行程不計(各函數之時限見其JSDoc); 依引數快取而不重起子行程者照每次呼叫計(偏多); if之條件不明時取較大之分支, 提前返回不計;
//  this.timeout於案內有多處者以最後一處為準, 不看其條件
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import * as acorn from 'acorn'


let CP_FUNS = new Set(['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'])
let CASES = new Set(['it', 'specify', 'before', 'after', 'beforeEach', 'afterEach'])
let SUITES = new Set(['describe', 'context'])
let MARGIN = 20000 //案之時限於子行程時限之和以外之餘裕(毫秒)
let FAIL_ONLY = new Set(['reapTree']) //只於失敗路徑呼叫之收尾函數(test/tools/execTraceKit.mjs), 其子行程不計

//值: 數字、字串、布林、陣列以原生值表示, 物件為Obj, 函數為Fn, child_process之函數為Cp, 算不出者為U
let U = Symbol('unknown')
class Fn {
    constructor(node, env) {
        this.node = node
        this.env = env
    }
}
class Cp {}
class Obj {
    constructor(get) {
        this.get = get //以鍵取值
    }
}

//Env, 變數範圍: 值於首次取用時才算, 計算中又取用自己者為U
class Env {
    constructor(parent, mod) {
        this.parent = parent
        this.mod = mod
        this.m = new Map()
    }

    set(name, thunk) {
        this.m.set(name, { thunk })
    }

    get(name) {
        let e = this.m.get(name)
        if (e === undefined) {
            return this.parent === null ? (name === 'undefined' ? undefined : U) : this.parent.get(name)
        }
        if (e.thunk !== undefined) {
            let f = e.thunk
            e.thunk = undefined
            e.v = U
            e.v = f()
        }
        return e.v
    }
}

let isNode = (v) => v !== null && typeof v === 'object' && typeof v.type === 'string'
let isFnNode = (n) => n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration'

//kids, 子節點
function kids(node) {
    return Object.values(node).flat().filter(isNode)
}

//walk, 走訪全部節點, fn回傳false者不再往下
function walk(node, fn) {
    if (fn(node) !== false) {
        for (let k of kids(node)) {
            walk(k, fn)
        }
    }
}


//======== 求值 ========

//bind, 把宣告之樣式(識別字、解構、預設值)綁到env, get為取得來源值之函數
function bind(pat, env, get) {
    if (pat.type === 'Identifier') {
        env.set(pat.name, get)
    }
    else if (pat.type === 'AssignmentPattern') {
        bind(pat.left, env, () => {
            let v = get()
            return v === undefined ? ev(pat.right, env) : v
        })
    }
    else if (pat.type === 'ArrayPattern') {
        pat.elements.forEach((p, i) => {
            if (p !== null) {
                bind(p, env, () => {
                    let v = get()
                    return p.type !== 'RestElement' && Array.isArray(v) ? v[i] : U
                })
            }
        })
    }
    else if (pat.type === 'ObjectPattern') {
        for (let p of pat.properties) {
            if (p.type === 'Property') {
                bind(p.value, env, () => {
                    let v = get()
                    return v instanceof Obj && !p.computed ? v.get(p.key.name ?? p.key.value) : U
                })
            }
            else {
                bind(p.argument, env, () => U)
            }
        }
    }
    else if (pat.type === 'RestElement') {
        bind(pat.argument, env, () => U)
    }
}

//hoist, 把一段陳述式之宣告登記到env; 其後會被改寫之名稱(重新賦值、push等)之值為U
function hoist(body, env) {
    for (let s of body) {
        let d = s.type.startsWith('Export') && isNode(s.declaration) ? s.declaration : s
        if (d.type === 'VariableDeclaration') {
            for (let v of d.declarations) {
                let changed = v.id.type === 'Identifier' && env.mod.changed.has(v.id.name) && !(v.init && isFnNode(v.init))
                bind(v.id, env, () => (changed ? U : v.init ? ev(v.init, env) : undefined))
            }
        }
        else if (d.type === 'FunctionDeclaration' && d.id) {
            env.set(d.id.name, () => new Fn(d, env))
        }
        else if (d.type === 'ImportDeclaration') {
            for (let p of d.specifiers) {
                env.set(p.local.name, () => {
                    let ns = env.mod.load(d.source.value)
                    return p.type === 'ImportNamespaceSpecifier' ? ns : ns === U ? U : ns.get(p.type === 'ImportDefaultSpecifier' ? 'default' : p.imported.name)
                })
            }
        }
    }
    return env
}

//enter, 進入函數: 回傳已綁參數之env, vals為引數之值
function enter(f, vals) {
    let env = new Env(f.env, f.env.mod)
    f.node.params.forEach((p, i) => bind(p, env, () => vals[i]))
    return env
}

//evCall, 呼叫有單一回傳式之函數得其值, 其餘為U
function evCall(f, vals) {
    if (!(f instanceof Fn)) {
        return U
    }
    let env = enter(f, vals)
    let b = f.node.body
    if (b.type !== 'BlockStatement') {
        return ev(b, env)
    }
    let last = b.body[b.body.length - 1]
    let simple = last && last.type === 'ReturnStatement' && last.argument && b.body.slice(0, -1).every((s) => s.type === 'VariableDeclaration')
    return simple ? ev(last.argument, hoist(b.body, env)) : U
}

let BIN = {
    '+': (a, b) => a + b,
    '-': (a, b) => a - b,
    '*': (a, b) => a * b,
    '/': (a, b) => a / b,
    '===': (a, b) => a === b,
    '!==': (a, b) => a !== b,
    '<': (a, b) => a < b,
    '<=': (a, b) => a <= b,
    '>': (a, b) => a > b,
    '>=': (a, b) => a >= b,
}
let isPrim = (v) => v === undefined || v === null || ['number', 'string', 'boolean'].includes(typeof v)

//evList, 求值一串元素(含展開), 有展開而算不出者為U
function evList(nodes, env) {
    let r = []
    for (let n of nodes) {
        let v = n === null ? undefined : ev(n.type === 'SpreadElement' ? n.argument : n, env)
        if (n !== null && n.type === 'SpreadElement') {
            if (!Array.isArray(v)) {
                return U
            }
            r.push(...v)
        }
        else {
            r.push(v)
        }
    }
    return r
}

//evObj, 物件字面值; 展開之來源算不出者, 其前之鍵皆為U
function evObj(node, env) {
    let m = new Map()
    let open = false
    for (let p of node.properties) {
        if (p.type === 'SpreadElement') {
            let v = ev(p.argument, env)
            if (v instanceof Obj && v.m) {
                for (let [k, x] of v.m) {
                    m.set(k, x)
                }
            }
            else if (v !== undefined) {
                m.clear()
                open = true
            }
        }
        else if (!p.computed) {
            m.set(p.key.name ?? String(p.key.value), ev(p.value, env))
        }
    }
    let o = new Obj((k) => (m.has(k) ? m.get(k) : open ? U : undefined))
    o.m = open ? null : m
    return o
}

//evMethod, 陣列之方法與少數全域函數之結果
function evMethod(node, env) {
    let c = node.callee
    if (c.type === 'MemberExpression' && !c.computed) {
        let k = c.property.name
        if (c.object.type === 'Identifier' && c.object.name === 'Object') {
            let o = ev(node.arguments[0], env)
            if (o instanceof Obj && o.m) {
                return k === 'keys' ? [...o.m.keys()] : k === 'values' ? [...o.m.values()] : k === 'entries' ? [...o.m] : U
            }
            return U
        }
        let a = ev(c.object, env)
        if (Array.isArray(a)) {
            let vals = evList(node.arguments, env)
            if (k === 'map') {
                return a.map((x, i) => evCall(vals[0], [x, i]))
            }
            if (k === 'filter') {
                let r = a.map((x, i) => evCall(vals[0], [x, i]))
                return r.every(isPrim) ? a.filter((x, i) => r[i]) : U
            }
            if (k === 'slice' || k === 'concat') {
                return vals !== U && !vals.includes(U) ? a[k](...vals) : U
            }
            return U
        }
    }
    return evCall(ev(c, env), evList(node.arguments, env))
}

//ev, 求值; 算不出者為U
function ev(node, env) {
    switch (node.type) {
    case 'Literal': return node.value
    case 'Identifier': return env.get(node.name)
    case 'TemplateLiteral': {
        let vs = node.expressions.map((x) => ev(x, env))
        return vs.every(isPrim) ? node.quasis.map((q, i) => q.value.cooked + (i < vs.length ? String(vs[i]) : '')).join('') : U
    }
    case 'ArrowFunctionExpression':
    case 'FunctionExpression': return new Fn(node, env)
    case 'ArrayExpression': return evList(node.elements, env)
    case 'ObjectExpression': return evObj(node, env)
    case 'AwaitExpression': return ev(node.argument, env)
    case 'ImportExpression': return node.source.type === 'Literal' ? env.mod.load(node.source.value) : U
    case 'UnaryExpression': {
        let v = ev(node.argument, env)
        return node.operator === '!' && isPrim(v) ? !v : node.operator === '-' && typeof v === 'number' ? -v : U
    }
    case 'BinaryExpression': {
        let a = ev(node.left, env)
        let b = ev(node.right, env)
        return BIN[node.operator] && isPrim(a) && isPrim(b) ? BIN[node.operator](a, b) : U
    }
    case 'LogicalExpression': {
        let a = ev(node.left, env)
        if (a === U) {
            return U
        }
        let takeRight = node.operator === '||' ? !a : node.operator === '&&' ? !!a : a === undefined || a === null
        return takeRight ? ev(node.right, env) : a
    }
    case 'ConditionalExpression': {
        let t = ev(node.test, env)
        return t === U ? U : ev(t ? node.consequent : node.alternate, env)
    }
    case 'MemberExpression': {
        let o = ev(node.object, env)
        let k = node.computed ? ev(node.property, env) : node.property.name
        if (Array.isArray(o)) {
            return k === 'length' || k === 'size' ? o.length : typeof k === 'number' ? o[k] : U
        }
        return o instanceof Obj && isPrim(k) ? o.get(String(k)) : U
    }
    case 'NewExpression': {
        if (node.callee.name === 'Set' && node.arguments.length === 1) {
            let a = ev(node.arguments[0], env)
            return Array.isArray(a) && a.every(isPrim) ? [...new Set(a)] : U
        }
        return U
    }
    case 'CallExpression': return evMethod(node, env)
    default: return U
    }
}


//======== 合計子行程之時限 ========

//合計: ms為時限之和, n為子行程數, none為未給時限之子行程數, vague為有算不出之時限或迴圈次數
let ZERO = { ms: 0, n: 0, none: 0, vague: false }
let add = (a, b) => ({ ms: a.ms + b.ms, n: a.n + b.n, none: a.none + b.none, vague: a.vague || b.vague })
let sum = (cs) => cs.reduce(add, ZERO)
let par = (cs) => ({ ...sum(cs), ms: Math.max(0, ...cs.map((c) => c.ms)) }) //並行: 取最大者
let worse = (a, b) => (b.ms > a.ms || (b.ms === a.ms && b.n > a.n) ? b : a) //二擇一之分支: 取較大者

//each, 依迴圈之各項合計; items非陣列者次數不明, 以1次計並註記
function each(items, fn, merge = sum) {
    if (!Array.isArray(items)) {
        let c = fn(U, U)
        return c.n > 0 ? { ...c, vague: true } : c
    }
    return merge(items.map((x, i) => fn(x, i)))
}

//forItems, for (let i = a; i < b; i += k)之各次i值, 不合此形者為U
function forItems(node, env) {
    let { init, test, update } = node
    let d = init && init.type === 'VariableDeclaration' && init.declarations[0]
    if (!d || !d.init || !test || test.type !== 'BinaryExpression' || test.left.name !== d.id.name || !update) {
        return U
    }
    let a = ev(d.init, env)
    let b = ev(test.right, env)
    let k = update.type === 'UpdateExpression' && update.operator === '++' ? 1 : update.type === 'AssignmentExpression' && update.operator === '+=' ? ev(update.right, env) : U
    if (![a, b, k].every((v) => typeof v === 'number') || !(k > 0) || !['<', '<='].includes(test.operator)) {
        return U
    }
    let r = []
    for (let i = a; test.operator === '<' ? i < b : i <= b; i += k) {
        r.push(i)
        if (r.length > 10000) {
            return U
        }
    }
    return r
}

//loopEnv, 迴圈一次之env
function loopEnv(node, env, v) {
    let e = new Env(env, env.mod)
    let d = node.type === 'ForStatement' ? node.init : node.left
    if (d && d.type === 'VariableDeclaration') {
        bind(d.declarations[0].id, e, () => v)
    }
    return e
}
let isLoop = (node) => /^(For|While|DoWhile)/.test(node.type)
let loopItems = (node, env) => (node.type === 'ForOfStatement' ? ev(node.right, env) : node.type === 'ForStatement' ? forItems(node, env) : U)

//costFn, 執行一個函數之合計
function costFn(f, vals, deep) {
    if (deep > 20 || !f.env.mod.spawny(f.node)) {
        return ZERO
    }
    return cost(f.node.body, enter(f, vals), deep + 1)
}

//costCall, 呼叫之合計
function costCall(node, env, deep) {
    let c = node.callee
    if (FAIL_ONLY.has(c.name)) {
        return ZERO
    }
    let f = ev(c, env)
    let args = node.arguments
    if (f instanceof Cp) {
        let opt = args.slice(1).map((a) => ev(a, env)).filter((v) => v === U || v instanceof Obj).pop() //首個引數為程式, 不是選項
        let ms = opt === undefined ? undefined : opt === U ? U : opt.get('timeout')
        return { ms: typeof ms === 'number' ? ms : 0, n: 1, none: ms === undefined || ms === 0 ? 1 : 0, vague: ms === U }
    }
    //引數本身之呼叫(如assert.ok(run())), 函數字面值另依被呼叫之函數處置
    let own = sum(args.filter((a) => !isFnNode(a)).map((a) => cost(a, env, deep)))
    if (f instanceof Fn) {
        return add(own, costFn(f, args.map((a) => ev(a, env)), deep))
    }
    let k = c.type === 'MemberExpression' && !c.computed ? c.property.name : ''
    if (['all', 'allSettled', 'any', 'race'].includes(k) && c.object.name === 'Promise' && args.length === 1) {
        let a = args[0]
        if (a.type === 'ArrayExpression') {
            return par(a.elements.map((x) => cost(x, env, deep)))
        }
        return a.type === 'CallExpression' && a.callee.property?.name === 'map' ? costEach(a, env, deep, par) : own
    }
    if (['map', 'forEach', 'filter', 'some', 'every', 'find', 'flatMap'].includes(k) && args.length > 0) {
        return add(own, costEach(node, env, deep, sum))
    }
    //其餘函數(如new Promise、assert.throws): 所給之函數以執行1次計
    let head = c.type === 'MemberExpression' ? cost(c.object, env, deep) : ZERO
    return sum([head, own, ...args.map((a) => ev(a, env)).filter((v) => v instanceof Fn).map((v) => costFn(v, [], deep))])
}

//costEach, 陣列方法之回呼依各元素合計
function costEach(node, env, deep, merge) {
    let f = ev(node.arguments[0], env)
    let head = cost(node.callee.object, env, deep)
    return f instanceof Fn ? add(head, each(ev(node.callee.object, env), (x, i) => costFn(f, [x, i], deep), merge)) : head
}

//cost, 執行一個節點之合計; 函數字面值只在被呼叫時計
function cost(node, env, deep) {
    if (node === null || isFnNode(node) || !env.mod.spawny(node)) {
        return ZERO
    }
    if (node.type === 'CallExpression' || node.type === 'NewExpression') {
        return costCall(node, env, deep)
    }
    if (node.type === 'BlockStatement') {
        let e = hoist(node.body, new Env(env, env.mod))
        return sum(node.body.map((s) => cost(s, e, deep)))
    }
    if (isLoop(node)) {
        let head = node.right ? cost(node.right, env, deep) : ZERO
        return add(head, each(loopItems(node, env), (v) => cost(node.body, loopEnv(node, env, v), deep)))
    }
    if (node.type === 'IfStatement' || node.type === 'ConditionalExpression') {
        let t = ev(node.test, env)
        let [a, b] = [node.consequent, node.alternate].map((x) => cost(x, env, deep))
        return add(cost(node.test, env, deep), t === U ? worse(a, b) : t ? a : b)
    }
    return sum(kids(node).map((k) => cost(k, env, deep)))
}


//======== 模組與案 ========

//Mod, 一個原始碼檔: 變數範圍、匯出、會起子行程之名稱; 只展開同資料夾樹之相對路徑模組(src內者不展開)
class Mod {
    constructor(code, fp, cache) {
        this.fp = fp
        this.cache = cache
        this.ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
        this.changed = new Set()
        this.memo = new WeakMap()
        this.names = new Set() //會(直接或間接)起子行程之名稱
        walk(this.ast, (n) => {
            let t = n.type === 'AssignmentExpression' ? n.left : n.type === 'UpdateExpression' ? n.argument : n.type === 'CallExpression' && ['push', 'unshift', 'splice', 'pop', 'shift'].includes(n.callee.property?.name) ? n.callee.object : null
            while (t !== null && t.type === 'MemberExpression') {
                t = t.object
            }
            if (t !== null && t.type === 'Identifier') {
                this.changed.add(t.name)
            }
        })
        this.findNames()
        this.env = hoist(this.ast.body, new Env(null, this))
    }

    //load, 取模組之命名空間: child_process為Cp之集合, 相對路徑者為該檔之匯出, 其餘為U
    load(src) {
        if (/^(node:)?child_process$/.test(src)) {
            let ns = new Obj((k) => (k === 'default' ? ns : CP_FUNS.has(k) ? new Cp() : U))
            return ns
        }
        let m = this.modOf(src)
        return m === null ? U : new Obj((k) => m.exported(k))
    }

    modOf(src) {
        let fp = path.resolve(path.dirname(this.fp), src)
        if (!src.startsWith('.') || /[\\/]src[\\/]/.test(fp) || !/\.mjs$/.test(fp) || !fs.existsSync(fp)) {
            return null
        }
        if (!this.cache.has(fp)) {
            this.cache.set(fp, null) //循環匯入者視為不展開
            this.cache.set(fp, new Mod(fs.readFileSync(fp, 'utf8'), fp, this.cache))
        }
        return this.cache.get(fp)
    }

    //localOf, 匯出名稱對應之本地名稱, default為運算式者回傳其節點
    localOf(name) {
        for (let s of this.ast.body) {
            if (s.type === 'ExportDefaultDeclaration' && name === 'default') {
                return s.declaration.type === 'Identifier' ? s.declaration.name : s.declaration.id ? s.declaration.id.name : s.declaration
            }
            let p = s.type === 'ExportNamedDeclaration' && s.specifiers.find((x) => x.exported.name === name)
            if (p) {
                return p.local.name
            }
        }
        return name
    }

    exported(name) {
        let l = this.localOf(name)
        return typeof l === 'string' ? this.env.get(l) : ev(l, this.env)
    }

    findNames() {
        walk(this.ast, (n) => {
            if (n.type === 'ImportDeclaration' || n.type === 'ImportExpression') {
                let src = n.source.value
                if (typeof src !== 'string') {
                    return
                }
                let isCp = /^(node:)?child_process$/.test(src)
                if (n.type === 'ImportExpression') {
                    if (isCp) {
                        CP_FUNS.forEach((k) => this.names.add(k)) //動態匯入之child_process: 解構名稱視同原名
                    }
                    return
                }
                let m = isCp ? null : this.modOf(src)
                for (let p of n.specifiers) {
                    let k = p.type === 'ImportDefaultSpecifier' ? 'default' : p.type === 'ImportNamespaceSpecifier' ? '*' : p.imported.name
                    let l = m === null || k === '*' ? k : m.localOf(k)
                    if (isCp ? (k === 'default' || k === '*' || CP_FUNS.has(k)) : m !== null && (k === '*' ? m.names.size > 0 : typeof l === 'string' ? m.names.has(l) : m.spawny(l))) {
                        this.names.add(p.local.name)
                    }
                }
            }
        })
        //宣告為函數或含函數之物件, 而其內用到此等名稱者, 亦為此等名稱; 反覆至不再增加
        let decls = []
        walk(this.ast, (n) => {
            if (n.type === 'FunctionDeclaration' && n.id) {
                decls.push([n.id.name, n])
            }
            else if (n.type === 'VariableDeclarator' && n.init && n.id.type === 'Identifier' && (isFnNode(n.init) || n.init.type === 'ObjectExpression')) {
                decls.push([n.id.name, n.init])
            }
        })
        let n0 = -1
        while (this.names.size > 0 && n0 !== this.names.size) {
            n0 = this.names.size
            this.memo = new WeakMap()
            for (let [name, node] of decls) {
                if (this.spawny(node)) {
                    this.names.add(name)
                }
            }
        }
        this.memo = new WeakMap()
    }

    //spawny, 節點內是否出現會起子行程之名稱
    spawny(node) {
        if (this.names.size === 0) {
            return false
        }
        if (!this.memo.has(node)) {
            this.memo.set(node, node.type === 'Identifier' ? this.names.has(node.name) : kids(node).some((k) => this.spawny(k)))
        }
        return this.memo.get(node)
    }
}

//nameOf, 註冊呼叫之名稱(it、it.only、describe等), it.skip與非註冊者為''
function nameOf(node) {
    let c = node.callee
    let id = c.type === 'MemberExpression' && c.object.type === 'Identifier' ? c.object : c
    if (c !== id && c.property.name !== 'only') {
        return ''
    }
    return id.type === 'Identifier' && (CASES.has(id.name) || SUITES.has(id.name)) ? id.name : ''
}

//limitArg, 節點為this.timeout(x)者回傳x, 否則null
function limitArg(node) {
    let ok = node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.type === 'ThisExpression' && node.callee.property.name === 'timeout'
    return ok ? node.arguments[0] : null
}


/**
 * 盤查一份測試原始碼內, 各案之時限是否足夠容納其依序所起之子行程
 *
 * @param {String} code 輸入測試檔原始碼字串
 * @param {Object} [opt={}] 輸入設定物件
 * @param {String} [opt.fp='./test/x.test.mjs'] 輸入該檔之路徑, 供解析相對路徑之匯入
 * @param {Number} [opt.limit=180000] 輸入未以this.timeout指定時之案時限毫秒數, 0為不限時
 * @param {Map} [opt.cache=new Map()] 輸入跨檔共用之模組快取
 * @returns {Object} 回傳{ nCase, rows }, nCase為案與鉤子數(同一列不重複計), rows為會起子行程者之陣列[{ line, limit, need, ms, n, none, vague, state }], need為合計加20000, state為'ok'、'不足'、'單一'或'待判讀'(見檔首)
 */
function scanCaseBudget(code, opt = {}) {
    let mod = new Mod(code, path.resolve(opt.fp || './test/x.test.mjs'), opt.cache || new Map())
    let limitDef = opt.limit === undefined ? 180000 : opt.limit
    let seen = new Set()
    let rows = new Map()

    let onCase = (node, env, limit) => {
        let line = node.loc.start.line
        seen.add(line)
        let f = node.arguments.map((a) => ev(a, env)).find((v) => v instanceof Fn)
        if (f === undefined || !f.env.mod.spawny(f.node)) {
            return
        }
        //案內之this.timeout, 以最後1個為準
        let e = f.node.body.type === 'BlockStatement' ? hoist(f.node.body.body, enter(f, [])) : f.env
        walk(f.node.body, (n) => {
            let a = limitArg(n)
            if (a !== null) {
                limit = ev(a, e)
            }
            return n.type !== 'FunctionExpression'
        })
        let c = costFn(f, [], 0)
        if (c.n === 0) {
            return
        }
        let need = c.ms + MARGIN
        let state = c.vague || c.none > 0 || limit === U ? '待判讀' : 'ok'
        if (typeof limit === 'number' && limit > 0 && c.ms > 0 && limit < need) {
            state = c.n > 1 || limit < c.ms ? '不足' : '單一'
        }
        let row = { line, limit: limit === U ? null : limit, need, ...c, state }
        let old = rows.get(line)
        if (old === undefined || old.need - old.limit < row.need - row.limit) {
            rows.set(line, row)
        }
    }

    //suite, 依序走describe內之陳述式; st.limit為當下之時限, 於其後註冊之案適用
    let suite = (node, env, st) => {
        if (node.type === 'BlockStatement' || node.type === 'Program') {
            let e = node.type === 'Program' ? env : hoist(node.body, new Env(env, env.mod))
            node.body.forEach((s) => suite(s, e, st))
        }
        else if (isLoop(node)) {
            let items = loopItems(node, env)
            for (let v of Array.isArray(items) ? items : [U]) {
                suite(node.body, loopEnv(node, env, v), st)
            }
        }
        else if (node.type === 'IfStatement') {
            suite(node.consequent, env, st)
            if (node.alternate) {
                suite(node.alternate, env, st)
            }
        }
        else if (node.type === 'ExpressionStatement') {
            suite(node.expression, env, st)
        }
        else if (node.type === 'CallExpression') {
            let a = limitArg(node)
            let name = nameOf(node)
            if (a !== null) {
                st.limit = ev(a, env)
            }
            else if (CASES.has(name)) {
                onCase(node, env, st.limit)
            }
            else if (SUITES.has(name)) {
                let f = node.arguments.map((x) => ev(x, env)).find((v) => v instanceof Fn)
                if (f !== undefined) {
                    suite(f.node.body, enter(f, []), { limit: st.limit })
                }
            }
            else {
                //於陣列之forEach或輔助函數內註冊之案
                let f = ev(node.callee, env)
                let g = node.arguments.map((x) => ev(x, env))
                let items = node.callee.property?.name === 'forEach' ? ev(node.callee.object, env) : U
                if (f instanceof Fn && (f.env.mod.spawny(f.node) || node.arguments.some((x) => env.mod.spawny(x)))) {
                    suite(f.node.body, enter(f, g), st)
                }
                else if (Array.isArray(items) && g[0] instanceof Fn) {
                    items.forEach((x, i) => suite(g[0].node.body, enter(g[0], [x, i]), st))
                }
                else if (node.callee.type === 'Identifier') {
                    //依條件選用describe或describe.skip之別名(let des = ok ? describe : describe.skip), 視同describe
                    let h = g.find((v) => v instanceof Fn)
                    if (h !== undefined) {
                        suite(h.node.body, enter(h, []), { limit: st.limit })
                    }
                }
            }
        }
    }
    suite(mod.ast, mod.env, { limit: limitDef })
    return { nCase: seen.size, rows: [...rows.values()].sort((a, b) => a.line - b.line) }
}


//main, 命令列: 掃整個測試資料夾; listAll為true時連同其餘各案一併列出
function main(fd, listAll) {
    let fpPkg = path.join(fd, '..', 'package.json')
    let m = fs.existsSync(fpPkg) ? /--timeout (\d+)/.exec(JSON.parse(fs.readFileSync(fpPkg, 'utf8')).scripts?.test || '') : null
    let limit = m ? Number(m[1]) : 2000 //2000為mocha之預設
    let files = fs.readdirSync(fd).filter((n) => n.endsWith('.test.mjs')).sort()
    let cache = new Map()
    let all = []
    let nCase = 0
    for (let n of files) {
        let fp = path.join(fd, n)
        let r = scanCaseBudget(fs.readFileSync(fp, 'utf8'), { fp, limit, cache })
        nCase += r.nCase
        all.push(...r.rows.map((x) => ({ file: n, ...x })))
    }
    let states = ['不足', '待判讀', '單一', 'ok']
    console.log(`files: ${files.length}, cases and hooks: ${nCase}, with child processes: ${all.length}, ${states.map((s) => `${s}: ${all.filter((x) => x.state === s).length}`).join(', ')}`)
    for (let s of listAll ? states : states.slice(0, 2)) {
        for (let x of all.filter((v) => v.state === s)) {
            console.log(`${s}  ${x.file}:${x.line}  limit ${x.limit}  need ${x.need}  children ${x.n}${x.none > 0 ? `  no timeout ${x.none}` : ''}${x.vague ? '  (loop count or timeout unknown)' : ''}`)
        }
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    let args = process.argv.slice(2)
    main(path.resolve(args.find((a) => a !== '--all') || './test'), args.includes('--all'))
}


export { scanCaseBudget }
