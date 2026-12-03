//scanOptValCalls.mjs: 盤點src內optVal之呼叫站點(R-OPT-VAL-DEFER-01之盤點指令; 非測試, 不帶.test.中綴)
//用法: node test/tools/scanOptValCalls.mjs [src資料夾, 預設./src]
//輸出: ①`optVal(`之直接呼叫: 各站之引數個數(應皆≤3; 4個以上即舊寫法〔當下讀debug〕); ②各檔`optVal.defer()`之個數與`.flush(`之個數; ③總計
//作法: 以識別字`optVal(`定位, 去除行註解後以括號配對數最外層之逗號(非AST)
//已知盲點(偏向少報): 以別名呼叫(let f = optVal; f(...))、經解構或動態屬性取得者不計; 字串或正規式字面中之括號可能使配對偏移(本庫之站點未見); 區塊註解內之寫法會被計入(偏向多報)
//  故本工具只作盤點; 行為上之保證由各函數之debug警告測試(test/tools/optValKit.mjs之debug案)與test/optValDeferDebug.test.mjs負責
import fs from 'fs'
import path from 'path'

let fd = path.resolve(process.argv[2] || './src')
let files = fs.readdirSync(fd).filter((n) => n.endsWith('.mjs') && n !== '_optVal.mjs').sort()
let calls = []
let perFile = []
for (let n of files) {
    let t = fs.readFileSync(path.join(fd, n), 'utf8')
    let clean = t.split(/\r?\n/).map((s) => s.replace(/(^|[^:'"`])\/\/.*$/, '$1')).join('\n')
    let re = /\boptVal(\.defer\(\)|)\s*\(/g
    let m
    while ((m = re.exec(clean)) !== null) {
        if (m[1] !== '') {
            continue
        }
        let i = m.index + m[0].length
        let depth = 1
        let args = 1
        let empty = true
        let j = i
        while (j < clean.length && depth > 0) {
            let c = clean[j]
            if (c === '(' || c === '[' || c === '{') {
                depth++
            }
            else if (c === ')' || c === ']' || c === '}') {
                depth--
            }
            else if (c === ',' && depth === 1) {
                args++
            }
            else if (!/\s/.test(c)) {
                empty = false
            }
            j++
        }
        let line = clean.slice(0, m.index).split('\n').length
        calls.push({ file: n, line, args: empty ? 0 : args })
    }
    let nDefer = (clean.match(/\boptVal\.defer\(\)/g) || []).length
    let nFlush = (clean.match(/\.flush\(/g) || []).length
    if (nDefer > 0 || nFlush > 0) {
        perFile.push({ file: n, defer: nDefer, flush: nFlush })
    }
}
let bad = calls.filter((c) => c.args >= 4)
console.log(`scanned files: ${files.length}`)
console.log(`optVal( direct calls: ${calls.length}, with 4+ args (old form): ${bad.length}`)
for (let c of bad) {
    console.log(`  OLD ${c.file}:${c.line} args=${c.args}`)
}
console.log(`files using optVal.defer(): ${perFile.filter((r) => r.defer > 0).length}`)
for (let r of perFile) {
    console.log(`  ${r.file}\tdefer=${r.defer}\tflush=${r.flush}`)
}
