import fs from 'fs'
import path from 'path'
import * as acorn from 'acorn'


//errCodeScan.mjs: 以acorn解析原始碼(不計註解), 列出本套件自訂之固定錯誤代碼'E_XXX'字面, 供核對CODES.WSEMI是否列齊(R-DIAG-01規則7)
//  計: 整個字串恰為E_加大寫英數與底線者(單引號、雙引號、無嵌入之樣板字串)
//  另列dynamic: 以E_起頭而嵌入變數之樣板字串、或'E_XXX'字面與他值以+串接者(代碼須為固定字面, 組成之代碼核對不到)
//  不計: 字串內含其他文字者(訊息、說明), 及以空白分隔多個代碼之清單(_diagCodes.mjs)


const RE_CODE = /^E_[A-Z0-9_]+$/


//walk, 走訪語法樹各節點, 並給其上層節點
function walk(node, parent, fn) {
    fn(node, parent)
    for (let k of Object.keys(node)) {
        for (let x of Array.isArray(node[k]) ? node[k] : [node[k]]) {
            if (x !== null && typeof x === 'object' && typeof x.type === 'string') {
                walk(x, node, fn)
            }
        }
    }
}


//scanCode, 回傳{ codes: [{ code, line }], dynamic: [line] }
function scanCode(code) {
    let ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
    let codes = []
    let dynamic = []
    walk(ast, null, (n, parent) => {
        let s = null
        if (n.type === 'Literal' && typeof n.value === 'string') {
            s = n.value
        }
        else if (n.type === 'TemplateLiteral') {
            s = n.quasis[0].value.cooked
            if (n.expressions.length > 0) {
                if (s.startsWith('E_')) {
                    dynamic.push(n.loc.start.line)
                }
                return
            }
        }
        if (s === null || !(RE_CODE.test(s) || s === 'E_')) {
            return
        }
        if (parent !== null && parent.type === 'BinaryExpression' && parent.operator === '+') {
            dynamic.push(n.loc.start.line)
        }
        else if (s !== 'E_') {
            codes.push({ code: s, line: n.loc.start.line })
        }
    })
    return { codes, dynamic }
}


//scanDir, 掃描資料夾下(不遞迴)之.mjs檔, 回傳{ files, sites: Map(代碼 → ['檔:行', ...]), dynamic: ['檔:行', ...] }
function scanDir(dir) {
    let fns = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs'))
    let sites = new Map()
    let dynamic = []
    for (let f of fns) {
        let r = scanCode(fs.readFileSync(path.join(dir, f), 'utf8'))
        for (let { code, line } of r.codes) {
            sites.set(code, [...(sites.get(code) || []), `${f}:${line}`])
        }
        dynamic.push(...r.dynamic.map((line) => `${f}:${line}`))
    }
    return { files: fns.length, sites, dynamic }
}


export { scanCode, scanDir }
