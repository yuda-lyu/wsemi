//domDetectBackKit: domDetect於延後發出之待送期間尺寸又改變、其後改回所報者之情境(R-DOM-DETECT-BACK-01), 供test/domDetectBack.test.mjs
//  以假環境與假時鐘逐步執行: 'frame'為一幀之ResizeObserver回報(同瀏覽器, 各觀察對象所觀察之盒與上次回報不同時才回報, 新建之觀察必回報一次),
//  延後發出為setTimeout 1毫秒, 故frame之後、tick 1之前改變尺寸即為待送期間改變; 監聽器讀取元素當下之尺寸, 同使用端依當下尺寸排版者
import { useFakeClock } from './timeKit.mjs'


class Ele {
    constructor(w, h) {
        this.nodeType = 1
        this.display = 'block'
        this.isConnected = true
        this.parentElement = null
        this.size(w, h)
    }

    size(w, h, cw = w, ch = h) {
        this.offsetWidth = w
        this.offsetHeight = h
        this.clientWidth = cw
        this.clientHeight = ch
    }
}


//mkEnv, 假window與document; ros為各ResizeObserver, calls為observe與unobserve之紀錄(盒與動作)
function mkEnv() {
    let env = { ros: [], calls: [], mos: [] }

    class RO {
        constructor(cb) {
            this.cb = cb
            this.targets = new Map()
            this.last = new Map()
            env.ros.push(this)
        }

        observe(t, opt) {
            let box = (opt && opt.box) ? opt.box : 'content-box'
            env.calls.push(`observe ${box}`)
            if (this.targets.get(t) === box) { //已以同一盒觀察者直接返回, 不重建觀察
                return
            }
            this.targets.set(t, box)
            this.last.set(t, undefined)
        }

        unobserve(t) {
            env.calls.push(`unobserve ${this.targets.get(t)}`)
            this.targets.delete(t)
            this.last.delete(t)
        }

        disconnect() {
            this.targets.clear()
            this.last.clear()
        }
    }

    class MO {
        constructor(cb) {
            this.cb = cb
            this.active = false
            env.mos.push(this)
        }

        observe() {
            this.active = true
        }

        disconnect() {
            this.active = false
        }
    }

    env.window = {
        innerWidth: 1200,
        innerHeight: 800,
        ResizeObserver: RO,
        MutationObserver: MO,
        addEventListener: () => {},
        removeEventListener: () => {},
        getComputedStyle: (e) => ({ display: e.isConnected ? e.display : '' }),
    }
    env.frame = () => {
        for (let ro of env.ros) {
            let entries = []
            for (let [t, box] of ro.targets) {
                let cur = box === 'border-box' ? `${t.offsetWidth}x${t.offsetHeight}` : `${t.clientWidth}x${t.clientHeight}`
                if (ro.last.get(t) !== cur) {
                    ro.last.set(t, cur)
                    entries.push({ target: t })
                }
            }
            if (entries.length > 0) {
                ro.cb(entries, ro)
            }
        }
    }
    env.fireMO = () => {
        for (let m of env.mos) {
            if (m.active) {
                m.cb([], m)
            }
        }
    }
    return env
}


/**
 * 依步驟執行一個偵測器
 *
 * @param {Function} dd 輸入domDetect函數
 * @param {Object} opt 輸入domDetect之設定; getBase給'used'者為監聽器讀到之尺寸(使用端套用之尺寸), 給'told'者為事件所報之尺寸, 給函數者照用
 * @param {Array} steps 輸入步驟陣列, 各為: [w, h]改變尺寸([w, h, cw, ch]另給內容區), 'frame'一幀之回報, 數字為推進之毫秒數, 'hide'、'show'(以隱藏前之尺寸顯示)、'remove'移出頁面(f回傳null)、'insert'插回、'swap'由f改回傳同尺寸之另一元素(原元素仍在頁面中)、'dom'為DOM變動、'refresh'、'clear', 函數則以(api)呼叫
 * @param {Object} [o={}] 輸入設定: onResize為監聽器內另執行之函數(msg, api), onTrace為觀察回調內另執行之函數(e, api), mode為'polling'者由opt.mode給
 * @returns {Object} 回傳{ log, trace, used, size, calls, nSize, nWith }: log為各事件'resize 寬x高(sold)>寬x高(snew) 方向 @監聽器讀到之尺寸'或'hide', trace為各觀察事件, used為監聽器最後讀到之尺寸, size為最後之尺寸, calls為開始觀察後之observe與unobserve, nSize為getSize之呼叫次數, nWith為來自元素之resizeWithWindow次數
 */
async function play(dd, opt, steps, o = {}) {
    let raws = [globalThis.window, globalThis.document]
    let clk = useFakeClock()
    let env = mkEnv()
    globalThis.window = env.window
    globalThis.document = { documentElement: {} }
    let d = null
    try {
        let ele = new Ele(0, 0)
        let gone = false
        let log = []
        let trace = []
        let used = null
        let told = null
        let nSize = 0
        let nWith = 0
        let op = {
            ...opt,
            onTrace: (e) => {
                trace.push(Object.keys(e).map((k) => `${k === 'type' ? '' : `${k}=`}${e[k]}`).join(' '))
                if (o.onTrace) {
                    o.onTrace(e, api)
                }
            },
        }
        if (opt.getSize) {
            op.getSize = (p) => {
                nSize++
                return opt.getSize(p)
            }
        }
        if (typeof opt.getBase === 'string') {
            op.getBase = () => ((opt.getBase === 'used' ? used : told) || { width: 0, height: 0 })
        }
        let api = {
            size: (...s) => ele.size(...s),
            inline: () => {
                ele.display = 'inline'
            },
            get d() {
                return d
            },
        }
        let last = [0, 0]
        let run = async (s) => {
            if (Array.isArray(s)) {
                ele.size(...s)
            }
            else if (typeof s === 'number') {
                await clk.advance(s)
            }
            else if (typeof s === 'function') {
                s(api)
            }
            else if (s === 'frame') {
                env.frame()
            }
            else if (s === 'hide') {
                last = [ele.offsetWidth, ele.offsetHeight]
                ele.display = 'none'
                ele.size(0, 0)
            }
            else if (s === 'show') {
                ele.display = 'block'
                ele.size(...last)
            }
            else if (s === 'remove') {
                gone = true
                last = [ele.offsetWidth, ele.offsetHeight]
                ele.isConnected = false
                ele.size(0, 0)
            }
            else if (s === 'insert') {
                gone = false
                ele.isConnected = true
                ele.size(...last)
            }
            else if (s === 'swap') {
                ele = new Ele(ele.offsetWidth, ele.offsetHeight)
            }
            else if (s === 'dom') {
                env.fireMO()
            }
            else if (s === 'refresh') {
                d.refresh()
            }
            else if (s === 'clear') {
                d.clear()
            }
            else {
                throw new Error(`invalid step ${s}`)
            }
        }
        await run(steps[0]) //第一步於建立偵測器前執行, 為初始尺寸
        d = dd(() => (gone ? null : ele), op)
        let n0 = env.calls.length
        let sz = (s) => `${s.width}x${s.height}`
        d.on('resize', (m) => {
            let read = opt.getSize ? opt.getSize(ele) : { width: ele.offsetWidth, height: ele.offsetHeight }
            used = read
            told = { width: m.snew.width, height: m.snew.height }
            log.push(`resize ${sz(m.sold)}>${sz(m.snew)} ${m.smode.width || '-'},${m.smode.height || '-'} @${sz(read)}`)
            if (o.onResize) {
                o.onResize(m, api)
            }
        })
        d.on('resizeWithWindow', (m) => {
            nWith += m.from === 'dom' ? 1 : 0
        })
        d.on('hide', (m) => log.push(`hide ${sz(m.sold)}>${sz(m.snew)}`))
        for (let s of steps.slice(1)) {
            await run(s)
        }
        return { log, trace, used: used ? sz(used) : null, size: `${ele.offsetWidth}x${ele.offsetHeight}`, calls: env.calls.slice(n0), nSize, nWith }
    }
    finally {
        if (d) {
            d.clear()
        }
        clk.restore()
        globalThis.window = raws[0]
        globalThis.document = raws[1]
    }
}


export {
    play
}
