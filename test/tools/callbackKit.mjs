//R-CALLBACK-01(選填回呼之呼叫錯誤承接)之測試共用工具


//captureRethrow, 攔下以queueMicrotask排入之重拋(src/_callUser.mjs之rethrowLater), 供斷言重拋之值; 須於finally呼叫restore
function captureRethrow() {
    let ori = globalThis.queueMicrotask
    let funs = []
    globalThis.queueMicrotask = (f) => {
        funs.push(f)
    }
    return {
        restore: () => {
            globalThis.queueMicrotask = ori
        },
        errors: () => funs.map((f) => {
            try {
                f()
                return null
            }
            catch (err) {
                return err
            }
        }),
    }
}


//collectUnhandled, 執行fn並收集其間之未處理拒絕值(mocha對案內之unhandledRejection不判失敗, 故自行收集); 斷言前讓出事件迴圈兩輪
//  同一拒絕可能收到兩次, 故去重
async function collectUnhandled(fn) {
    let got = []
    let on = (reason) => {
        got.push(reason)
    }
    process.on('unhandledRejection', on)
    let res
    try {
        res = await fn()
        await new Promise((resolve) => setImmediate(resolve))
        await new Promise((resolve) => setImmediate(resolve))
    }
    finally {
        process.off('unhandledRejection', on)
    }
    return { res, unhandled: [...new Set(got)] }
}


//settleOf, 取Promise之落定結果, 值包一層物件使Promise型之值不被採納
function settleOf(pm) {
    return pm.then((v) => ({ state: 'resolved', v }), (e) => ({ state: 'rejected', v: e }))
}


export { captureRethrow, collectUnhandled, settleOf }
