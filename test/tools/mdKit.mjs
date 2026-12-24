import fs from 'fs'
import vm from 'vm'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import markdownit from 'markdown-it'
import { marked } from 'marked'


//md系列函數(mdTable、mdQuote、mdCode、mdCodeBlock、mdGetSections)測試之共用工具: 解析器、固定種子之隨機危險文字、解析結果之讀取、JSDoc範例之執行
//  解析器由既有之開發依賴帶入(w-package-tools之jsdoc所用之markdown-it與marked), 不另宣告


//parsers, 各解析器(名稱 -> 轉html函數); html為閱讀端是否允許HTML標籤
let miHtml = markdownit({ html: true })
let miText = markdownit({ html: false })
let parsers = [
    { name: 'markdown-it(允許HTML)', html: true, toHtml: (s) => miHtml.render(s) },
    { name: 'markdown-it(不允許HTML)', html: false, toHtml: (s) => miText.render(s) },
    { name: 'marked', html: true, toHtml: (s) => marked.parse(s, { mangle: false, headerIds: false }) },
]


//genRnd, 固定種子之線性同餘亂數, 回傳rnd(n)為0至n-1之整數
function genRnd(seed) {
    return (n) => {
        seed = (seed * 1103515245 + 12345) % 2147483648
        return Math.floor(seed / 65536) % n
    }
}


//DANGER, 危險文字之片段: 表格、跳脫、程式碼、換行、標籤、區塊起首、連結、實體
let LS = String.fromCodePoint(0x2028)
let DANGER = [
    '|', '|--|', '\\', '\\|', '\\<', '`', '``', '```', '~~~',
    '`p|q`', '`<b>`', '`', '`',
    '\n', '\r\n', '\r', LS, '\t', ' ',
    '<b>', '</td>', '</tr>', '</table>', '<script>', '<!--', '<br>', '<?', '<',
    '# x', '- ', '1. ', '> ', '---', '===', '***', '_x_',
    '[a](b)', '[', ']', '](', '(', ')', '![', '"', '\'',
    '&lt;', '&amp;', '$', '甲', 'a b', 'c',
]


//genDanger, 由亂數函數取1至nMax個片段組成一段危險文字
function genDanger(rnd, nMax = 10, frags = DANGER) {
    return Array.from({ length: 1 + rnd(nMax) }, () => frags[rnd(frags.length)]).join('')
}


//decode, html內之文字還原(去標籤、解實體)
function decode(h) {
    return h.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&amp;/g, '&')
}


//readTable, 讀html內唯一之表格: 回傳{ rows, tail }, rows為各列各格之內層html, tail為表格之後之html; 表格之標籤數不符(有值之標籤生效)者拋錯
function readTable(html) {
    let count = (re) => (html.match(re) || []).length
    let nr = count(/<tr>/g)
    let nc = count(/<t[dh][ >]/g)
    let ok = count(/<table>/g) === 1 && count(/<\/table>/g) === 1 && count(/<\/tr>/g) === nr && count(/<\/t[dh]>/g) === nc && count(/<(?:script|b|br)>|<!--|<\?/g) === 0
    if (!ok) {
        throw new Error(`table is broken: ${JSON.stringify(html)}`)
    }
    let rows = [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((x) => x[1]))
    return { rows, tail: html.slice(html.indexOf('</table>') + 8).trim() }
}


//readExample, 執行src/<name>.mjs之JSDoc範例, 回傳[{ got, expected }]: got為console.log之輸入值, expected為其後註解所寫之結果(輸出為字串者取文字, 其餘以運算式求值)
function readExample(name, fun) {
    let fp = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', `${name}.mjs`)
    let c = fs.readFileSync(fp, 'utf8').replace(/\r\n/g, '\n')
    let i = c.indexOf('@example')
    let ls = c.slice(i + 8, c.indexOf('*/', i)).split('\n').map((l) => l.replace(/^ \* ?/, ''))

    //gots
    let gots = []
    vm.runInThisContext(`(function(console, ${name}) {${ls.join('\n')}\n})`)({ log: (v) => gots.push(v) }, fun)

    //exps, 「// => 」起首, 其後連續之註解行為續行(輸出為字串者內文起於第6字)
    let exps = []
    let cur = null
    for (let l of ls) {
        if (l.startsWith('// => ')) {
            cur = [l.slice(6)]
            exps.push(cur)
        }
        else if (cur !== null && l.startsWith('//')) {
            cur.push(l)
        }
        else {
            cur = null
        }
    }

    return gots.map((got, k) => {
        if (exps[k] === undefined) {
            return { got, expected: undefined }
        }
        let [h, ...rs] = exps[k]
        return { got, expected: typeof got === 'string' ? [h, ...rs.map((l) => l.slice(6))].join('\n') : vm.runInThisContext(`(${[h, ...rs.map((l) => l.slice(2))].join('\n')})`) }
    }).concat(exps.slice(gots.length).map((e) => ({ got: undefined, expected: e.join('\n') })))
}


export { parsers, genRnd, DANGER, genDanger, decode, readTable, readExample }
