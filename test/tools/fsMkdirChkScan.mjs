//fsMkdirChkScan.mjs: 以acorn解析原始碼, 列出「建立資料夾而丟棄其結果物件」之呼叫(R-FS-MKDIR-CHK-01, sgud/rule/rulebook_fsdiag.md)
//  對象: 由'./fsCreateFolderCore.mjs'匯入之預設(fsCreateFolderCore)與具名createFolderWith, 由'./fsCreateFolder.mjs'匯入之預設(fsCreateFolder), 依各檔之本地名稱(含別名)追蹤
//  分類: discarded(結果被丟棄: 呼叫為運算式敘述本身、void之運算元、逗號運算式之非末項、for之初始與更新運算式、宣告之變數於其範圍內從未被引用)、used(其餘: 指派後引用、條件、回傳、引數、箭頭函數之簡寫本體等)、
//        unknown(非呼叫之引用: 另存別名、當作引數傳遞等, 無法靜態判定其後是否丟棄結果, 一律列出)、blind(命名空間匯入、動態import: 盲點寫法之出現處, 一律列出)
//  判定前先往上越過不改變「結果是否被使用」之包裝(外審C第7條、外審B第13條): 可選鏈(ChainExpression)、await、邏輯運算之右運算元(左運算元用於判斷, 為使用)、條件式之兩分支(測試部分為使用)、逗號運算式之末項
//  不計: 註解與字串內之字樣(AST不含)、createFolderRaw(拋原錯誤模式, 無結果物件可丟棄)
//  盲點(已知, 不抓): eval與Function字串碼、經其他模組轉匯出者; 命名空間匯入與動態import不判定而列為blind;
//    宣告之變數以「所屬範圍(let/const為區塊, var為函數)內有無同名識別字之引用」判定, 內層同名之另一變數之引用會被當成已使用(偏向少報); 解構宣告(let { error } = f(x))一律當成使用
//  用法: node test/tools/fsMkdirChkScan.mjs <資料夾> [--selfcheck]; 印出掃描之檔數與各檔之分類計數(資料夾不遞迴, 只取.mjs)
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import * as acorn from 'acorn'


//SOURCES, 匯入來源 → 追蹤之匯出名('default'或具名)
let SOURCES = {
    './fsCreateFolderCore.mjs': ['default', 'createFolderWith'],
    './fsCreateFolder.mjs': ['default'],
}


//walk, 走訪AST並帶上層節點
function walk(node, parent, fn) {
    if (!node || typeof node.type !== 'string') {
        return
    }
    fn(node, parent)
    for (let k of Object.keys(node)) {
        let v = node[k]
        if (Array.isArray(v)) {
            for (let x of v) {
                walk(x, node, fn)
            }
        }
        else if (v && typeof v === 'object' && typeof v.type === 'string') {
            walk(v, node, fn)
        }
    }
}


//climb, 由呼叫節點往上越過不改變「結果是否被使用」之包裝, 回傳{ node: 最外之包裝(或呼叫本身), parent: 其上層 }
function climb(call, parents) {
    let cur = call
    let p = parents.get(cur)
    for (;;) {
        if (!p) {
            break
        }
        let pass = p.type === 'ChainExpression' ||
            p.type === 'AwaitExpression' ||
            (p.type === 'LogicalExpression' && p.right === cur) ||
            (p.type === 'ConditionalExpression' && (p.consequent === cur || p.alternate === cur)) ||
            (p.type === 'SequenceExpression' && p.expressions[p.expressions.length - 1] === cur)
        if (!pass) {
            break
        }
        cur = p
        p = parents.get(cur)
    }
    return { node: cur, parent: p }
}


//isRef, 識別字節點是否為引用(非宣告之名稱、非物件之鍵名、非成員之屬性名)
function isRef(n, parent) {
    if (!parent) {
        return false
    }
    if (parent.type === 'VariableDeclarator' && parent.id === n) {
        return false
    }
    if (parent.type === 'Property' && parent.key === n && !parent.computed && !parent.shorthand) {
        return false
    }
    if (parent.type === 'MemberExpression' && parent.property === n && !parent.computed) {
        return false
    }
    if (parent.type === 'ImportDefaultSpecifier' || parent.type === 'ImportSpecifier' || parent.type === 'ImportNamespaceSpecifier') {
        return false
    }
    return true
}


//isUnusedDecl, 宣告(let r = 呼叫)之變數於其範圍內從未被引用; 解構宣告當成使用
function isUnusedDecl(decl, parents) {
    if (!decl.id || decl.id.type !== 'Identifier') {
        return false
    }
    let name = decl.id.name
    let declaration = parents.get(decl)
    let isVar = declaration && declaration.kind === 'var'
    let scope = declaration
    for (;;) {
        scope = parents.get(scope)
        if (!scope) {
            return false
        }
        if (scope.type === 'Program' || /Function/.test(scope.type) || (!isVar && (scope.type === 'BlockStatement' || scope.type === 'ForStatement' || scope.type === 'ForOfStatement' || scope.type === 'ForInStatement'))) {
            break
        }
    }
    let found = false
    walk(scope, parents.get(scope) || null, (n, parent) => {
        if (!found && n.type === 'Identifier' && n.name === name && n !== decl.id && isRef(n, parent)) {
            found = true
        }
    })
    return !found
}


//discardedBy, 呼叫節點之結果是否被丟棄(先越過包裝)
function discardedBy(call, parents) {
    let { node, parent } = climb(call, parents)
    if (!parent) {
        return false
    }
    if (parent.type === 'ExpressionStatement') {
        return true
    }
    if (parent.type === 'UnaryExpression' && parent.operator === 'void') {
        return true
    }
    if (parent.type === 'SequenceExpression' && parent.expressions[parent.expressions.length - 1] !== node) {
        return true
    }
    if (parent.type === 'ForStatement' && (parent.init === node || parent.update === node)) {
        return true
    }
    if (parent.type === 'VariableDeclarator' && parent.init === node) {
        return isUnusedDecl(parent, parents)
    }
    return false
}


//scanCode, 回傳{ discarded: [行], used: [行], unknown: [行], blind: [行] }
function scanCode(code) {
    let ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true })

    //locals, 追蹤之本地名稱
    let locals = new Set()
    let r = { discarded: [], used: [], unknown: [], blind: [] }
    for (let n of ast.body) {
        if (n.type !== 'ImportDeclaration' || !Object.prototype.hasOwnProperty.call(SOURCES, n.source.value)) {
            continue
        }
        let names = SOURCES[n.source.value]
        for (let s of n.specifiers) {
            if (s.type === 'ImportDefaultSpecifier' && names.includes('default')) {
                locals.add(s.local.name)
            }
            else if (s.type === 'ImportSpecifier' && names.includes(s.imported.name)) {
                locals.add(s.local.name)
            }
            else if (s.type === 'ImportNamespaceSpecifier') {
                r.blind.push(s.loc.start.line)
            }
        }
    }

    //parents, 各節點 → 其上層(走訪時記錄; 越過包裝與找宣告之範圍用)
    let parents = new Map()
    walk(ast, null, (n, parent) => {
        parents.set(n, parent)
    })

    walk(ast, null, (n, parent) => {
        if (n.type === 'ImportExpression') {
            //動態import: 來源為追蹤之模組, 或來源非字面值(無從判定)者列為盲點
            let src = n.source
            if (!(src.type === 'Literal' && typeof src.value === 'string') || Object.prototype.hasOwnProperty.call(SOURCES, src.value)) {
                r.blind.push(n.loc.start.line)
            }
            return
        }
        if (n.type !== 'Identifier' || !locals.has(n.name) || !parent) {
            return
        }
        //宣告處(import之本地名稱)、物件之鍵名、成員之屬性名不是引用
        if (parent.type === 'ImportDefaultSpecifier' || parent.type === 'ImportSpecifier') {
            return
        }
        if (parent.type === 'Property' && parent.key === n && !parent.computed && !parent.shorthand) {
            return
        }
        if (parent.type === 'MemberExpression' && parent.property === n && !parent.computed) {
            return
        }
        let line = n.loc.start.line
        if (!(parent.type === 'CallExpression' && parent.callee === n)) {
            r.unknown.push(line)
            return
        }
        r[discardedBy(parent, parents) ? 'discarded' : 'used'].push(line)
    })
    return r
}


//scanDir, 掃描資料夾下(不遞迴)之.mjs, 回傳{ n: 檔數, files: { 檔名: 結果 } }(只列有命中者)
function scanDir(dir) {
    let names = fs.readdirSync(dir).filter((v) => v.endsWith('.mjs')).sort()
    let files = {}
    for (let name of names) {
        let r = scanCode(fs.readFileSync(path.join(dir, name), 'utf8'))
        if (r.discarded.length + r.used.length + r.unknown.length + r.blind.length > 0) {
            files[name] = r
        }
    }
    return { n: names.length, files }
}


//SELF, 盲點寫法自測: [說明, 原始碼, 期望之[discarded, used, unknown, blind]筆數]
let SELF = [
    ['預設匯入之運算式敘述', `import f from './fsCreateFolderCore.mjs'\nf(x, { fs })`, [1, 0, 0, 0]],
    ['預設匯入改名', `import g from './fsCreateFolderCore.mjs'\ng(x)`, [1, 0, 0, 0]],
    ['具名createFolderWith與別名', `import { createFolderWith as cw } from './fsCreateFolderCore.mjs'\ncw(a, b, c)`, [1, 0, 0, 0]],
    ['對外fsCreateFolder', `import fsCreateFolder from './fsCreateFolder.mjs'\nfsCreateFolder(fd)`, [1, 0, 0, 0]],
    ['巢狀區塊內之運算式敘述', `import f from './fsCreateFolderCore.mjs'\nfunction h() { if (a) { try { f(x) } catch (e) {} } }`, [1, 0, 0, 0]],
    ['void之運算元', `import f from './fsCreateFolderCore.mjs'\nvoid f(x)`, [1, 0, 0, 0]],
    ['逗號運算式之非末項', `import f from './fsCreateFolderCore.mjs'\nlet r = (f(x), 1)`, [1, 0, 0, 0]],
    ['指派後引用、條件、回傳、引數、箭頭簡寫本體為使用', `import f from './fsCreateFolderCore.mjs'\nlet r = f(x)\nk(r)\nif (f(x).error) {}\nfunction h() { return f(x) }\nk(f(x))\nlet q = () => f(x)\nk(q)`, [0, 5, 0, 0]],
    ['可選鏈呼叫之運算式敘述(外審C第7條)', `import f from './fsCreateFolderCore.mjs'\nf?.(x)`, [1, 0, 0, 0]],
    ['邏輯運算: 右運算元為丟棄, 左運算元為使用', `import f from './fsCreateFolderCore.mjs'\na && f(x)\nk(f(x) || 0)`, [1, 1, 0, 0]],
    ['條件式: 分支之運算式敘述為丟棄, 測試部分為使用', `import f from './fsCreateFolderCore.mjs'\na ? f(x) : 0\nf(x) ? 1 : 0`, [1, 1, 0, 0]],
    ['await之運算式敘述為丟棄, await後指派並引用為使用', `import f from './fsCreateFolderCore.mjs'\nasync function h() { await f(x)\nlet r = await f(x)\nreturn r }`, [1, 1, 0, 0]],
    ['宣告後從未引用為丟棄, 引用者為使用', `import f from './fsCreateFolderCore.mjs'\nlet r = f(x)\nlet q = f(x)\nif (q.error) {}\nlet o = { r: 1 }`, [1, 1, 0, 0]],
    ['for之初始與更新運算式為丟棄', `import f from './fsCreateFolderCore.mjs'\nfor (f(x); a; f(y)) {}`, [2, 0, 0, 0]],
    ['逗號運算式之末項再看其上層', `import f from './fsCreateFolderCore.mjs'\n(a, f(x))\nlet r = (a, f(x))\nk(r)`, [1, 1, 0, 0]],
    ['另存別名、當作引數傳遞為無法判定', `import f from './fsCreateFolderCore.mjs'\nlet h = f\nh(x)\nk(f)`, [0, 0, 2, 0]],
    ['註解與字串內之字樣不計', `import f from './fsCreateFolderCore.mjs'\n// f(x)\n/* f(x) */\nlet s = 'f(x)'`, [0, 0, 0, 0]],
    ['非追蹤來源匯入之同名函數不計', `import fsCreateFolderCore from './other.mjs'\nfsCreateFolderCore(x)`, [0, 0, 0, 0]],
    ['物件鍵名與成員屬性名不是引用', `import f from './fsCreateFolderCore.mjs'\nlet o = { f: 1 }\no.f(x)`, [0, 0, 0, 0]],
    ['命名空間匯入與動態import列為盲點', `import * as m from './fsCreateFolderCore.mjs'\nm.default(x)\nimport('./fsCreateFolderCore.mjs')`, [0, 0, 0, 2]],
    ['來源非字面值之動態import列為盲點, 其他字面值來源不列', `let a = import(name)\nlet b = import('./other.mjs')`, [0, 0, 0, 1]],
]


//selfcheck, 回傳不符之項目(空陣列為通過)
function selfcheck() {
    let bad = []
    for (let [name, code, exp] of SELF) {
        let r = scanCode(code)
        let got = [r.discarded.length, r.used.length, r.unknown.length, r.blind.length]
        if (got.join(',') !== exp.join(',')) {
            bad.push({ name, exp, got })
        }
    }
    return bad
}


//main
let isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
    let args = process.argv.slice(2)
    if (args.includes('--selfcheck')) {
        let bad = selfcheck()
        console.log(`[fsMkdirChkScan] selfcheck ${SELF.length - bad.length}/${SELF.length}`)
        for (let b of bad) {
            console.log(`  FAIL ${b.name}: expect ${b.exp.join(',')} got ${b.got.join(',')}`)
        }
        process.exitCode = bad.length > 0 ? 1 : 0
    }
    let dir = args.find((v) => !v.startsWith('--'))
    if (dir) {
        let { n, files } = scanDir(dir)
        console.log(`[fsMkdirChkScan] scanned ${n} files`)
        for (let [name, r] of Object.entries(files)) {
            console.log(`  ${name}: discarded ${r.discarded.length} [${r.discarded.join(',')}], used ${r.used.length}, unknown ${r.unknown.length} [${r.unknown.join(',')}], blind ${r.blind.length}`)
        }
    }
}


export { scanCode, scanDir, selfcheck, SELF }
