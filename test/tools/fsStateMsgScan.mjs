import fs from 'fs'
import path from 'path'
import * as acorn from 'acorn'


//fsStateMsgScan.mjs: 以acorn解析檔案類函數之原始碼(不計註解與JSDoc), 列出「狀態不合之固定訊息」未經fsStateErr或wantErr即交出之站點(R-FS-STATEERR-01: 狀態不合一律為帶code之Error, 只有以字面拒收者為字串)
//  取用點: 訊息之字面或樣板字串、存放該訊息之模組層級常數(含自他檔匯入者)、回傳該訊息之單行函數之呼叫
//  合規: 取用點位於fsStateErr或wantErr之引數內; 其餘一律列出, 種類(how)為 error(物件之error鍵)、reject、throw、return、assign、table(陣列元素)、prop <鍵名>、arg <函數名>、other
//  不計: 宣告本身(以其取用點計)與比較式(===、!==); 判別狀態訊息只看'invalid <參數>: '之後之文字, 樣板字串之嵌入值以'*'代之
//  盲點: 先存於函數內之變數再交出者只列為assign, 交出之形狀由各函數之測試核對


const RE_STATE = /^invalid [^:]*: (must be an existing (file|folder)|must be a (file|folder) or not exist|must be in an existing folder|must not already exist|must not be the same file as .+|must not be the same as, inside, or contain .+|must not contain a link|must not be or cross a link inside .+|must be strictly inside fdTar|must not repeat another item)$/
const MAKERS = ['fsStateErr', 'wantErr']


//textOf, 取字面或樣板字串之文字, 其他節點為null
function textOf(n) {
    if (n.type === 'Literal' && typeof n.value === 'string') {
        return n.value
    }
    if (n.type === 'TemplateLiteral') {
        return n.quasis.map((q) => q.value.cooked).join('*')
    }
    return null
}


//isState, 是否為狀態不合之固定訊息
function isState(n) {
    let s = textOf(n)
    return s !== null && RE_STATE.test(s)
}


//walk, 走訪語法樹各節點, 並給其各上層節點(由近至遠)
function walk(node, ups, fn) {
    fn(node, ups)
    for (let k of Object.keys(node)) {
        for (let x of Array.isArray(node[k]) ? node[k] : [node[k]]) {
            if (x !== null && typeof x === 'object' && typeof x.type === 'string') {
                walk(x, [node, ...ups], fn)
            }
        }
    }
}


//calleeOf, 取呼叫之函數名(成員呼叫取其末段)
function calleeOf(n) {
    return n.callee.type === 'MemberExpression' ? n.callee.property.name : n.callee.name
}


//declsOf, 取模組層級存放狀態訊息之名稱: 常數, 或回傳該訊息之單行函數
function declsOf(ast) {
    let names = new Set()
    for (let d of ast.body) {
        let v = d.type === 'ExportNamedDeclaration' && d.declaration ? d.declaration : d
        if (v.type !== 'VariableDeclaration') {
            continue
        }
        for (let { id, init } of v.declarations) {
            if (id.type === 'Identifier' && init && (isState(init) || (init.type === 'ArrowFunctionExpression' && isState(init.body)))) {
                names.add(id.name)
            }
        }
    }
    return names
}


//howOf, 由取用點往上取其交出之方式, 比較式為null; 經條件式、邏輯式、串接、樣板字串與new Error(...)者看其外層
function howOf(ups) {
    for (let i = 0; i < ups.length; i++) {
        let u = ups[i]
        if (u.type === 'BinaryExpression' && ['===', '!=='].includes(u.operator)) {
            return null //比較式, 不是交出
        }
        if (['ConditionalExpression', 'LogicalExpression', 'BinaryExpression', 'TemplateLiteral'].includes(u.type) || (u.type === 'NewExpression' && /Error$/.test(calleeOf(u)))) {
            continue
        }
        if (u.type === 'CallExpression') {
            let f = calleeOf(u)
            return f === 'reject' ? 'reject' : `arg ${f}`
        }
        if (u.type === 'Property') {
            let k = u.key.name || u.key.value
            return k === 'error' ? 'error' : `prop ${k}`
        }
        return { ThrowStatement: 'throw', ReturnStatement: 'return', ArrowFunctionExpression: 'return', AssignmentExpression: 'assign', VariableDeclarator: 'assign', ArrayExpression: 'table' }[u.type] || 'other'
    }
    return 'other'
}


//inDecl, 是否為模組層級之宣告(常數之值, 或單行函數之回傳值)本身
function inDecl(ups) {
    let us = ups[0].type === 'ArrowFunctionExpression' ? ups.slice(1) : ups
    return us[0].type === 'VariableDeclarator' && ['Program', 'ExportNamedDeclaration'].includes(us[2].type)
}


//scanSource, 掃描單一原始碼; imported為自他檔匯入而存放狀態訊息之本地名稱; 回傳[{ line, how }]
function scanSource(code, imported = []) {
    let ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
    let decls = declsOf(ast)
    let names = new Set([...decls, ...imported])
    let out = []
    walk(ast, [], (n, ups) => {
        let isName = n.type === 'Identifier' && names.has(n.name)
        if (!isName && !isState(n)) {
            return
        }
        let up = ups[0]
        if (isName) {
            //略過宣告、匯入匯出與同名之屬性鍵
            if (['ImportSpecifier', 'ExportSpecifier'].includes(up.type) || (up.type === 'VariableDeclarator' && up.id === n) || (up.type === 'Property' && up.key === n && up.value !== n) || (up.type === 'MemberExpression' && up.property === n && !up.computed)) {
                return
            }
            //單行函數以其呼叫為取用點
            if (up.type === 'CallExpression' && up.callee === n) {
                ups = ups.slice(1)
            }
        }
        else if (inDecl(ups)) {
            return //宣告本身
        }
        if (ups.some((u) => u.type === 'CallExpression' && MAKERS.includes(calleeOf(u)))) {
            return
        }
        let how = howOf(ups)
        if (how !== null) {
            out.push({ line: n.loc.start.line, how })
        }
    })
    return out
}


//isFsSrc, 本掃描之檔: 檔案類函數及其共用檔, 與寫檔之downloadExcelFileFromData
function isFsSrc(f) {
    return /^_?fs.*\.mjs$/.test(f) || f === 'downloadExcelFileFromData.mjs'
}


//scanDir, 掃描資料夾下(不遞迴), 回傳{ files, hits: ['檔:行 how', ...], count: { 檔: { how: 數 } } }
function scanDir(dir) {
    let fns = fs.readdirSync(dir).filter(isFsSrc)
    let trees = new Map(fns.map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]))
    let decls = new Map([...trees].map(([f, code]) => [f, declsOf(acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }))]))
    let hits = []
    let count = {}
    for (let [f, code] of trees) {
        let imported = []
        for (let d of acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }).body) {
            if (d.type === 'ImportDeclaration') {
                let from = decls.get(path.basename(d.source.value)) || new Set()
                imported.push(...d.specifiers.filter((s) => s.type === 'ImportSpecifier' && from.has(s.imported.name)).map((s) => s.local.name))
            }
        }
        for (let { line, how } of scanSource(code, imported)) {
            hits.push(`${f}:${line} ${how}`)
            count[f] = count[f] || {}
            count[f][how] = (count[f][how] || 0) + 1
        }
    }
    return { files: fns.length, hits, count }
}


export { scanSource, scanDir }


//以指令列盤點: node test/tools/fsStateMsgScan.mjs ./src
if (process.argv[1] && path.basename(process.argv[1]) === 'fsStateMsgScan.mjs') {
    let r = scanDir(process.argv[2] || './src')
    console.log(`files ${r.files}, sites ${r.hits.length}`)
    r.hits.forEach((v) => console.log(v))
}
