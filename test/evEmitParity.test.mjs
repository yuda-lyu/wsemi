import assert from 'assert'
import evem from '../src/evem.mjs'
import evEmit from '../src/evEmit.mjs'


//evEmit之逐一派發與原生emit之對拍(排程第1024項): 全部監聽者皆正常時, 呼叫順序、次數、context、引數、once移除時點、監聽清單之演變與回傳值逐位相同
//  以固定種子之亂數建同一情境兩次(各自之ev與監聽器), 一次經原生ev.emit、一次經evEmit, 比對完整軌跡
//  組數: GROUPS(20000), 種子: SEED
//  負對照: 三種刻意做壞之派發(不快照清單、once於呼叫後才移除、context改用ev)須被本比對判出


const SEED = 0x5EED1024
const GROUPS = 20000


//rng, mulberry32
let rng = (a) => () => {
    a |= 0
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}


//play, 依seed建立情境並以dispatch派發, 回傳軌跡字串
function play(seed, dispatch) {
    let r = rng(seed)
    let int = (n) => Math.floor(r() * n)
    let trace = []

    let ev = evem()
    let symName = Symbol('s')
    let names = ['ev', 'other', symName, '__proto__', 'constructor']
    let name = names[int(names.length)]
    let ctxs = [null, { id: 'c1' }, { id: 'c2' }]
    let idOfThis = (t) => (t === ev ? 'ev' : t === undefined ? 'undef' : (t && t.id) || 'other')

    let fns = []
    let mkFn = (i) => {
        let ops = []
        let nOps = int(3)
        for (let k = 0; k < nOps; k++) {
            ops.push([int(8), int(6), int(3), int(2)]) //[動作, 目標序號, context序號, 是否once]
        }
        let ret = int(5)
        return function(...a) {
            trace.push(`call f${i} this=${idOfThis(this)} args=${a.map((x) => String(x)).join(',')} n=${ev.listenerCount(name)}`)
            for (let [op, j, c, o] of ops) {
                let target = fns[j % fns.length]
                if (op === 0) {
                    ev[o ? 'once' : 'on'](name, target, ctxs[c] || undefined)
                }
                else if (op === 1) {
                    ev.removeListener(name, target)
                }
                else if (op === 2) {
                    ev.removeListener(name, target, ctxs[c] || undefined, o === 1)
                }
                else if (op === 3) {
                    ev.removeAllListeners(name)
                }
                else if (op === 4) {
                    ev.removeAllListeners()
                }
                else if (op === 5 && trace.length < 40) {
                    //巢狀原生派發(兩邊相同), 限次數避免無窮遞迴
                    ev.emit(name, 'nested', i)
                }
            }
            trace.push(`after f${i} n=${ev.listenerCount(name)} ls=${ev.listeners(name).map((f) => f.fid).join('|')}`)
            if (ret === 0) {
                return 1
            }
            if (ret === 1) {
                return Promise.resolve(i)
            }
            if (ret === 2) {
                return {
                    then: () => {
                        trace.push(`then f${i}`)
                    },
                }
            }
            return undefined
        }
    }

    let nFns = 1 + int(5)
    for (let i = 0; i < nFns; i++) {
        let f = mkFn(i)
        f.fid = `f${i}`
        fns.push(f)
    }
    let nReg = int(8)
    for (let i = 0; i < nReg; i++) {
        let f = fns[int(fns.length)]
        let c = ctxs[int(ctxs.length)]
        ev[r() < 0.35 ? 'once' : 'on'](name, f, c || undefined)
    }
    if (r() < 0.2) {
        ev.on('error', () => {})
    }

    let nArgs = int(8)
    let args = []
    for (let i = 0; i < nArgs; i++) {
        args.push(int(100))
    }

    let ret = dispatch(ev, name, args)
    trace.push(`ret=${String(ret)} n=${ev.listenerCount(name)} ls=${ev.listeners(name).map((f) => f.fid).join('|')} names=${ev.eventNames().map(String).sort().join('|')}`)
    //再派發一次, once移除時點之差異於此顯現
    let ret2 = dispatch(ev, name, [])
    trace.push(`ret2=${String(ret2)} n=${ev.listenerCount(name)}`)
    return trace.join('\n')
}


let native = (ev, name, args) => ev.emit(name, ...args)
let underTest = (ev, name, args) => evEmit(ev, name, args)


//diffCount, 回傳不同之組數與首例種子
function diffCount(dispatch, groups) {
    let n = 0
    let first = null
    for (let k = 0; k < groups; k++) {
        let seed = (SEED + k) | 0
        let a = play(seed, native)
        let b = play(seed, dispatch)
        if (a !== b) {
            n += 1
            if (first === null) {
                first = { seed, native: a, other: b }
            }
        }
    }
    return { n, first }
}


describe(`evEmit 與原生emit對拍(種子${SEED}, ${GROUPS}組)`, function() {

    this.timeout(180000)

    it(`全部監聽者正常時軌跡逐位相同`, function() {
        let d = diffCount(underTest, GROUPS)
        assert.strict.deepStrictEqual([d.n, d.first], [0, null])
    })

    //負對照, 以刻意做壞之派發驗比對之鑑別力
    let broken = {
        //不快照清單: 逐次重讀目前之監聽清單
        liveList: (ev, name, args) => {
            if (!ev.listenerCount(name)) {
                return false
            }
            let i = 0
            let steps = 0 //總步數上限: once監聽器於執行中重新註冊自己者, 不快照之清單永遠走不完
            let cur = () => [].concat(ev._events[name] || [])
            while (i < cur().length && steps++ < 50) {
                let e = cur()[i]
                if (e.once) {
                    ev.removeListener(name, e.fn, undefined, true)
                }
                else {
                    i += 1
                }
                e.fn.apply(e.context, args)
            }
            return true
        },
        //once於呼叫後才移除
        onceAfter: (ev, name, args) => {
            let cur = ev._events[name]
            if (!cur) {
                return false
            }
            for (let e of cur.fn ? [cur] : cur.slice()) {
                e.fn.apply(e.context, args)
                if (e.once) {
                    ev.removeListener(name, e.fn, undefined, true)
                }
            }
            return true
        },
        //context一律用ev
        wrongContext: (ev, name, args) => {
            let cur = ev._events[name]
            if (!cur) {
                return false
            }
            for (let e of cur.fn ? [cur] : cur.slice()) {
                if (e.once) {
                    ev.removeListener(name, e.fn, undefined, true)
                }
                e.fn.apply(ev, args)
            }
            return true
        },
    }

    it(`負對照: 不快照清單、once呼叫後才移除、context改用ev三種做壞之派發皆被判出`, function() {
        for (let [label, f] of Object.entries(broken)) {
            let d = diffCount(f, 4000)
            assert.strict.ok(d.n > 0, `${label}: ${d.n}`)
        }
    })

})
