//revdepsTests.mjs: 列出「改動共用模組時須重跑之測試檔」(反向相依之測試全集; 只讀, 不寫檔)
//  用法: node test/tools/revdepsTests.mjs <模組名> [<模組名> ...]   (模組名為src內之檔名去.mjs, 如 _fsSafe getOptReader)
//  ①src之匯入圖: 靜態import/export from、動態import()、副作用import, 只認'./x.mjs'等相對路徑
//  ②自所給之模組求反向閉包: 直接或間接匯入它們之src模組(index.mjs重匯出全部, 不作為擴散之中繼)
//  ③測試檔: test/*.test.mjs 直接或經test/tools(遞迴)匯入閉包內任一模組者; 另列匯入src/index.mjs者與以'./src'掃描整個src之守門
//  stdout: 測試檔清單(一行一檔, 不含e2e-); stderr: 摘要(閉包大小、命中數、依原因之分計、e2e檔)
//  已知盲點: 以字串拼接組出之匯入路徑、由子行程以命令列參數載入之模組(未經test/tools之import者)、以其他寫法列舉src之守門, 不會被找到; 須與以名稱比對之盤點並用
import fs from 'fs'
import path from 'path'

let seeds = process.argv.slice(2)
if (seeds.length === 0) {
    process.stderr.write('usage: node test/tools/revdepsTests.mjs <module> [<module> ...]\n')
    process.exit(2)
}
let reImp = /(?:from\s+|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+\.mjs)['"]/g
let importsOf = (fp) => {
    let c = fs.readFileSync(fp, 'utf8')
    let out = []
    for (let m of c.matchAll(reImp)) {
        out.push(path.resolve(path.dirname(fp), m[1]))
    }
    return { out, c }
}

let fdSrc = path.resolve('./src')
let fdTest = path.resolve('./test')
let fdTools = path.join(fdTest, 'tools')
let nameOf = (abs) => path.basename(abs, '.mjs')
let srcFiles = fs.readdirSync(fdSrc).filter((f) => f.endsWith('.mjs'))
let rev = {}
for (let f of srcFiles) {
    for (let a of importsOf(path.join(fdSrc, f)).out) {
        if (path.dirname(a) === fdSrc) {
            (rev[nameOf(a)] = rev[nameOf(a)] || []).push(nameOf(f))
        }
    }
}
for (let s of seeds) {
    if (!srcFiles.includes(`${s}.mjs`)) {
        process.stderr.write(`module not found in src: ${s}\n`)
        process.exit(2)
    }
}
let closure = new Set(seeds)
let q = [...seeds]
while (q.length) {
    let x = q.shift()
    for (let p of rev[x] || []) {
        if (p !== 'index' && !closure.has(p)) {
            closure.add(p)
            q.push(p)
        }
    }
}

let memo = {}
let srcOfTool = (abs, seen = new Set()) => {
    if (memo[abs]) {
        return memo[abs]
    }
    if (seen.has(abs) || !fs.existsSync(abs)) {
        return []
    }
    seen.add(abs)
    let r = []
    for (let a of importsOf(abs).out) {
        if (path.dirname(a) === fdSrc) {
            r.push(nameOf(a))
        }
        else if (a.startsWith(fdTools)) {
            r.push(...srcOfTool(a, seen))
        }
    }
    memo[abs] = r
    return r
}
let reScan = /readdirSync\(\s*['"`]\.\/src['"`]|readdirSync\(\s*path\.(?:resolve|join)\(\s*['"`]\.\/src['"`]|['"`]\.\/src['"`]/
let out = []
let n = { module: 0, index: 0, scan: 0 }
let e2e = []
for (let f of fs.readdirSync(fdTest).filter((x) => x.endsWith('.test.mjs')).sort()) {
    let abs = path.join(fdTest, f)
    let { out: imps, c } = importsOf(abs)
    let srcs = []
    for (let a of imps) {
        if (path.dirname(a) === fdSrc) {
            srcs.push(nameOf(a))
        }
        else if (a.startsWith(fdTools)) {
            srcs.push(...srcOfTool(a))
        }
    }
    let byMod = srcs.some((s) => closure.has(s))
    let byIdx = srcs.includes('index')
    let byScan = reScan.test(c)
    if (!(byMod || byIdx || byScan)) {
        continue
    }
    n[byMod ? 'module' : (byIdx ? 'index' : 'scan')]++
    if (/e2e-/.test(f)) {
        e2e.push(`test/${f}`)
        continue
    }
    out.push(`test/${f}`)
}
process.stdout.write(out.join('\n') + '\n')
process.stderr.write(`closure ${closure.size} modules (seeds ${seeds.length}); tests ${out.length} (by module ${n.module}, index only ${n.index}, scan only ${n.scan}); e2e ${e2e.length}${e2e.length ? ': ' + e2e.join(' ') : ''}\n`)
