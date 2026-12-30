//debounceHoldRunner.mjs: 以弱參考與強制回收計數debounce仍持有哪幾筆之引數與函數, 供test/debounce.test.mjs
//  約定同runChildCase: node --expose-gc debounceHoldRunner.mjs all, 結果以一行'@@R@@'開頭之JSON輸出至stdout
import debounce from '../../src/debounce.mjs'


let evs = {}
let dbc = debounce(50, {
    onTrace: (e) => {
        evs[e.type] = e
    }
})

//push, 排入k筆, 各帶一個物件引數, 回傳引數與函數之弱參考
let push = (k) => {
    let args = []
    let funcs = []
    for (let i = 0; i < k; i++) {
        let arg = { i }
        let func = () => {}
        args.push(new WeakRef(arg))
        funcs.push(new WeakRef(func))
        dbc(func, arg)
    }
    return { args, funcs }
}

//alive, 回收後仍存在者之序號; 弱參考之目標於建立或讀取它之同一工作內不回收, 故先讓出
let alive = async (refs) => {
    await new Promise((resolve) => setImmediate(resolve))
    globalThis.gc()
    return refs.map((r, i) => (r.deref() === undefined ? -1 : i)).filter((i) => i >= 0)
}
let until = async (type) => {
    while (evs[type] === undefined) {
        await new Promise((resolve) => setTimeout(resolve, 5))
    }
}

let a = push(50)
let r = { pending: await alive(a.args), funcs: await alive(a.funcs), size: evs.push.size }
await until('stop')
r.dropped = evs.run.dropped
r.afterRun = await alive([...a.args, ...a.funcs])
let b = push(3)
r.pending2 = await alive(b.args)
dbc.cancel()
r.afterCancel = await alive([...b.args, ...b.funcs])
r.droppedCancel = evs.cancel.dropped
console.log('@@R@@' + JSON.stringify(r))
