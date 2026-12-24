import evEmitCore from '../../src/_evEmitCore.mjs'
import { genDiagEmit } from '../../src/_diagEmitCore.mjs'


//evEmitBrief, src/evEmit.mjs之精簡版進入點, 供打包為wpf_evEmit而全文內嵌於他套件之worker產物(不自index.mjs匯出, 非公開函數); 規則見sgud/rule/rulebook_umd.md R-BUNDLE-LOWER-01
//  派發、通報、診斷之發送皆與evEmit共用同一份程式(_evEmitCore、_diagEmitCore), 只差不附細節之遮罩函數(maskDiagCopy)以縮小產物:
//  opt.logDetail無作用(恆只出安全摘要), opt.funLog只得(label, safe)而無第3引數detail; 其餘(tag、funSettle、funError、funEmit、error事件)同evEmit


//genDiagBrief, 只出安全摘要之診斷出口
let genDiagBrief = (o, safeKeys) => {
    return genDiagEmit(o, safeKeys, null)
}


function evEmit(ev, name, args = [], opt = {}) {
    return evEmitCore(ev, name, args, opt, false, genDiagBrief)
}


export default evEmit
