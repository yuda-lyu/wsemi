//safeRuleScan.mjs: 以acorn解析原始碼, 列出「占用類重試規則」之自寫站點(R-FS-ATOMIC-01規則2、R-FS-SAFE-01: 單一擁有者為src/_fsSafe.mjs), 供test/fsSafeSharedRule.test.mjs守門
//  站點種類:
//    atomics : 識別字Atomics之任何引用(含別名、括號存取; 同步等待之實作)
//    busy    : 值為EPERM、EBUSY、EACCES、ENOTEMPTY之字串字面值或無插值之樣板字面值(占用類錯誤碼與資料夾刪除之可重試碼之列舉)
//    tmp     : 字串或樣板之文字段含'.tmp'(暫存名之格式)
//    iseint  : 識別字iseint之任何引用(retries之檢測)
//    rename  : 屬性名renameSync之存取(點、括號字串)或解構, 且不在「以識別字retryBusy或retryBusyAsync呼叫之第1個引數(函數)」之內(未經共用重試之rename)
//    remove  : 屬性名unlinkSync、rmSync、rmdirSync之存取或解構, 且不在該第1個引數之內(未經共用之判種類＋刪除＋重試之刪除; ws765b)
//  盲點(已知, 不抓): 以動態鍵存取(fs[name])、eval與Function字串碼、自他模組轉匯入之別名
import * as acorn from 'acorn'


let BUSY = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'])
let REMOVE = new Set(['unlinkSync', 'rmSync', 'rmdirSync'])


//walk, 走訪節點, fn(node, parents)
function walk(node, fn, parents = []) {
    if (!node || typeof node.type !== 'string') {
        return
    }
    fn(node, parents)
    let ps = [...parents, node]
    for (let k of Object.keys(node)) {
        let v = node[k]
        if (Array.isArray(v)) {
            for (let x of v) {
                walk(x, fn, ps)
            }
        }
        else if (v && typeof v === 'object' && typeof v.type === 'string') {
            walk(v, fn, ps)
        }
    }
}


//inRetryBusy, 節點是否位於retryBusy(<函數>, …)或不阻塞之retryBusyAsync(<函數>, …)之第1個引數之內
let RETRY = new Set(['retryBusy', 'retryBusyAsync'])
function inRetryBusy(parents) {
    for (let i = parents.length - 1; i >= 1; i--) {
        let p = parents[i]
        let up = parents[i - 1]
        let isFn = p.type === 'ArrowFunctionExpression' || p.type === 'FunctionExpression'
        if (isFn && up.type === 'CallExpression' && up.callee.type === 'Identifier' && RETRY.has(up.callee.name) && up.arguments[0] === p) {
            return true
        }
    }
    return false
}


//propName, 成員存取之屬性名(點存取或括號內之字串字面值), 其餘為null
function propName(n) {
    if (n.type !== 'MemberExpression') {
        return null
    }
    if (!n.computed && n.property.type === 'Identifier') {
        return n.property.name
    }
    if (n.computed && n.property.type === 'Literal' && typeof n.property.value === 'string') {
        return n.property.value
    }
    return null
}


/**
 * 掃描原始碼字串, 回傳[{ kind, line }]
 *
 * @param {String} code 輸入原始碼(ES module)
 * @returns {Array} 回傳站點陣列
 */
function scanSafeRule(code) {
    let ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
    let rs = []
    let add = (kind, n) => rs.push({ kind, line: n.loc.start.line })
    walk(ast, (n, parents) => {
        if (n.type === 'Identifier' && n.name === 'Atomics') {
            add('atomics', n)
        }
        if (n.type === 'Identifier' && n.name === 'iseint') {
            let up = parents[parents.length - 1]
            let isImportName = up && (up.type === 'ImportSpecifier' || up.type === 'ImportDefaultSpecifier')
            if (!isImportName || up.local === n) {
                add('iseint', n)
            }
        }
        if (n.type === 'Literal' && typeof n.value === 'string') {
            let up = parents[parents.length - 1]
            let isSource = up && (up.type === 'ImportDeclaration' || up.type === 'ExportNamedDeclaration' || up.type === 'ExportAllDeclaration')
            if (BUSY.has(n.value)) {
                add('busy', n)
            }
            if (!isSource && n.value.includes('.tmp')) {
                add('tmp', n)
            }
        }
        if (n.type === 'TemplateLiteral') {
            if (n.expressions.length === 0 && BUSY.has(n.quasis[0].value.cooked)) {
                add('busy', n)
            }
            if (n.quasis.some((q) => q.value.cooked.includes('.tmp'))) {
                add('tmp', n)
            }
        }
        let pn = propName(n)
        if (pn === 'renameSync' && !inRetryBusy(parents)) {
            add('rename', n)
        }
        if (REMOVE.has(pn) && !inRetryBusy(parents)) {
            add('remove', n)
        }
        if (n.type === 'Property' && n.key) {
            let kn = n.key.type === 'Identifier' ? n.key.name : (n.key.type === 'Literal' ? n.key.value : null)
            let up = parents[parents.length - 1]
            if (up && up.type === 'ObjectPattern') {
                if (kn === 'renameSync') {
                    add('rename', n)
                }
                if (REMOVE.has(kn)) {
                    add('remove', n)
                }
            }
        }
    })
    return rs
}


//countKinds, 站點依種類計數
function countKinds(rs) {
    let c = {}
    for (let r of rs) {
        c[r.kind] = (c[r.kind] || 0) + 1
    }
    return c
}


/**
 * 呼叫站點計數(ws765c, R-FS-PROTECTED-01之站點全集): 以acorn解析, 計呼叫名稱在names內之函數之次數(依名稱; 識別字呼叫、成員呼叫x.name()、x['name'](), 及匯入時改名之別名import { name as alias })
 *  盲點(已知, 不抓): 以動態鍵存取、eval與Function字串碼、先賦值給變數再呼叫
 *
 * @param {String} code 輸入原始碼(ES module)
 * @param {Array} names 輸入函數名稱陣列
 * @returns {Object} 回傳{ 名稱: 次數 }(只列次數大於0者)
 */
function countCalls(code, names) {
    let ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' })
    let alias = new Map(names.map((n) => [n, n]))
    walk(ast, (n) => {
        if (n.type === 'ImportSpecifier' && n.imported && names.includes(n.imported.name)) {
            alias.set(n.local.name, n.imported.name)
        }
    })
    let c = {}
    walk(ast, (n) => {
        if (n.type !== 'CallExpression') {
            return
        }
        let nm = n.callee.type === 'Identifier' ? n.callee.name : propName(n.callee)
        let real = n.callee.type === 'Identifier' ? alias.get(nm) : (names.includes(nm) ? nm : undefined)
        if (real) {
            c[real] = (c[real] || 0) + 1
        }
    })
    return c
}


export { scanSafeRule, countKinds, countCalls }
