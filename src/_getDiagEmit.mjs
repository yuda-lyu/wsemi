import maskDiagCopy from './maskDiagCopy.mjs'
import { genDiagEmit } from './_diagEmitCore.mjs'


//getDiagEmit, 只輸出之診斷出口(內部模組不進index): 同getDiag(opt, { safeKeys })之diag(label, safe, getDetail, level)與diag.brief, 不附shape、mask、copy、err、with; 發送程式與getDiag共用(_diagEmitCore), 規則見sgud/rule/rulebook_diag.md R-DIAG-01
//自getDiag分出之目的: 只需輸出診斷者(經_diagIfAsked之fs、轉換類函數, 與evEmit、fsEvem之監聽器拋錯通報)打包時不帶入getDiag所附方法之相依(排程第1369項⓪之一)
let getDiagEmit = (opt, safeKeys = []) => {
    return genDiagEmit(opt, safeKeys, maskDiagCopy)
}


export { getDiagEmit }
