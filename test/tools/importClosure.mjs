//importClosure, 自一或多個進入點走訪原始碼之靜態相依, 供「某進入點不得帶入某模組」之守門(打包體積)
//  以acorn解析(開發環境之間接相依, 同scanConsoleSites): 收import、export { … } from、export * from與字面字串之import(), 只追相對路徑(./與../, 依所在檔解析), 套件名與Node內建不追
//  只收import開頭或只收./之比對式遇「export { default as x } from '../../src/x.mjs'」會走不下去而使守門恆綠, 故取用者須另斷言結果含已知模組
import fs from 'fs'
import path from 'path'
import * as acorn from 'acorn'


//sourcesOf, 單一檔案內之相依路徑(原文)
let sourcesOf = (code) => {
    let r = []
    let walk = (node) => {
        if (Array.isArray(node)) {
            node.forEach(walk)
            return
        }
        if (!node || typeof node.type !== 'string') {
            return
        }
        if (/^(ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration|ImportExpression)$/.test(node.type) && node.source && typeof node.source.value === 'string') {
            r.push(node.source.value)
        }
        Object.keys(node).forEach((k) => walk(node[k]))
    }
    walk(acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true }))
    return r
}


/**
 * @param {Array} fps 輸入進入點檔案路徑陣列
 * @returns {Set} 回傳走訪到之檔名(不含資料夾)集合, 含進入點本身
 */
function importClosure(fps) {
    let seen = new Set()
    let visit = (fp) => {
        if (seen.has(fp)) {
            return
        }
        seen.add(fp)
        for (let s of sourcesOf(fs.readFileSync(fp, 'utf8'))) {
            if (/^\.{1,2}\//.test(s)) {
                visit(path.resolve(path.dirname(fp), s))
            }
        }
    }
    fps.forEach((fp) => visit(path.resolve(fp)))
    return new Set([...seen].map((fp) => path.basename(fp)))
}


export default importClosure
export { sourcesOf }
