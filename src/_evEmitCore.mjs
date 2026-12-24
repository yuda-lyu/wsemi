import isfun from './isfun.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import pmMarkHandled, { pmOnRejected } from './_pmMarkHandled.mjs'
import evDispatch, { findEmitProto, plainEeProto, evEntries } from './_evDispatch.mjs'
import { headCu } from './_strCp.mjs'


//evEmit之本體, 內部共用不對外(evEmit與fsEvem使用); 語意與通報規則見evEmit之說明
//  獨立成檔: evEmit.mjs須只有預設匯出, 方可由toolparfor/gDistRollup.mjs直接打包


//evEmitCore, evEmit之本體; bForce為true者不判定ev之形狀而一律逐一派發, 且不呼叫ev.emit(內部用: 已覆寫ev.emit之fsEvem本地派發, 其ev為evem所建立者)
//  genDiag, 建診斷出口之函數genDiag(o, safeKeys), 由進入點傳入(evEmit、fsEvem傳getDiagEmit; 供內嵌之toolparfor/src/evEmitBrief.mjs傳只出安全摘要者), 本檔不得匯入getDiag或getDiagEmit, 亦不得以其為本參數之預設值: 否則內嵌產物會帶入細節遮罩之相依(R-BUNDLE-LOWER-01規則5)
function evEmitCore(ev, name, args, opt, bForce, genDiag) {

    let funSettle = opt.funSettle
    //funError, 只讀一次
    let funError = opt.funError
    let bFunError = isfun(funError)
    //tag, 只讀一次(讀取時之值即用之值); 限64字元(不切開代理對)使label之固定詞彙後綴不被normLabel之200字元上限擠掉
    let tg = opt.tag
    let tag = typeof tg === 'string' && tg !== '' ? headCu(tg, 64) : 'evem'

    //emit, 預設用ev.emit; 已覆寫ev.emit者須指定funEmit, 否則通報之error亦會走覆寫後之路徑
    let emit = (nm, ...a) => {
        return ev.emit(nm, ...a)
    }
    let funEmit = opt.funEmit //只讀一次
    let bFunEmit = isfun(funEmit)
    if (bFunEmit) {
        emit = funEmit
    }

    //eeProto, 逐一派發者為ev之emit所在原型, 否則null; 判定拋錯視為否(走整次try)
    let eeProto = null
    try {
        if (bForce) {
            eeProto = findEmitProto(ev)
        }
        else if (!bFunEmit) {
            eeProto = plainEeProto(ev)
        }
    }
    catch (err) {}

    //optDiag, 診斷之兩鍵, 首次需要通報時讀一次(一次派發可能通報多次)
    let od = null
    let optDiag = () => {
        if (od === null) {
            od = pickDiagOpt(opt)
        }
        return od
    }

    //reportDouble, 通報本身亦拋錯(error監聽器拋錯或ev已損壞): 摘要含此拋錯與原拋錯之類型, 細節為[此拋錯, 原拋錯]; diag永不拋錯, 外層try為最後防線
    let reportDouble = (err2, err) => {
        try {
            let diag = genDiag(optDiag(), ['origErrType', 'origErrCode'])
            let b0 = diag.brief(err)
            let safe = { ...diag.brief(err2), origErrType: b0.errType }
            if (b0.errCode !== undefined) {
                safe.origErrCode = b0.errCode
            }
            diag(`[wsemi ${tag}] listener threw, and reporting it also threw`, safe, () => ({ event: name, err2, err }), 'error')
        }
        catch (err3) {
        }
    }

    //report, 通報一個拋出值, 本身不拋錯: funError、'error'事件、診斷輸出三擇一
    //  對error事件本身之監聽器拋錯者不再重發, 避免無限遞迴
    //  診斷輸出經genDiag所建之出口(R-DIAG-01): 預設只出固定詞彙label與安全摘要, 拋出值只在logDetail或funLog時以遮罩後細節交出; 事件名不入label(可能帶識別)只入細節
    let report = (err) => {
        try {
            if (bFunError) {
                pmOnRejected(funError(err), (err2) => reportDouble(err2, err))
                return
            }
            if (name !== 'error' && ev.listenerCount('error') > 0) {
                let info = { fun: 'listener', name, msg: err, args }
                let es = eeProto === null ? null : evEntries(ev, 'error', eeProto)
                if (es !== null) {
                    evDispatch(ev, 'error', es, [info], (err2) => reportDouble(err2, err), false)
                    return
                }
                if (!bForce) {
                    let re = emit('error', info)
                    if (bFunEmit) {
                        pmOnRejected(re, (err2) => reportDouble(err2, err))
                    }
                    return
                }
            }
            let diag = genDiag(optDiag(), [])
            diag(`[wsemi ${tag}] listener threw`, diag.brief(err), () => ({ event: name, err }), 'error')
        }
        catch (err2) {
            reportDouble(err2, err)
        }
    }

    //onFail, 收尾與通報, 本身不拋錯
    //  funSettle須排在通報之前, 整次派發至多一次, 且其自身拋錯(或回傳之Promise被reject)亦須隔離
    //  否則呼叫端(常為timer或watcher之回呼)會收到該拋錯而成uncaughtException, 等於防護於自身破功
    let bSettled = false
    let onFail = (err) => {
        if (!bSettled && isfun(funSettle)) {
            bSettled = true
            try {
                pmMarkHandled(funSettle(err))
            }
            catch (err2) {
            }
        }
        report(err)
    }

    try {
        let a = args
        if (eeProto !== null) {
            a = [...args] //派發前快照; args不可迭代者於此拋出, 不呼叫任何監聽器
            let es = evEntries(ev, name, eeProto)
            if (es !== null) {
                //bThrew只反映同步拋錯: 拒絕之處理必在本函數回傳之後
                let bThrew = false
                let onErr = (err) => {
                    bThrew = true
                    onFail(err)
                }
                evDispatch(ev, name, es, a, onErr, isfun(funSettle))
                return !bThrew
            }
            if (bForce) {
                return false //無監聽器; 不呼叫已被覆寫之ev.emit
            }
        }
        let r = emit(name, ...a)
        if (bFunEmit) {
            //funEmit回傳之原生Promise被reject視同派發拋錯(同一收尾與通報, 不留未處理之拒絕); 回傳值照舊原樣交回
            pmOnRejected(r, onFail)
        }
        return r
    }
    catch (err) {
        onFail(err)
        return false
    }
}


export default evEmitCore
