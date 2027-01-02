import fs from 'fs'
import path from 'path'
import { fork } from 'child_process'
import { fileURLToPath } from 'url'


//fsLockKit.mjs: fsAcquireLock測試與競爭探測共用之夾具: 起動另一方行程(fsLockChild.mjs)、反覆競爭並強制結束之探測(race)
//  每一方皆為獨立行程; 判定其已結束一律以'exit'事件為準, 不以行程編號查詢


let FD_TOOLS = path.dirname(fileURLToPath(import.meta.url))
let FD_SRC = path.resolve(FD_TOOLS, '../../src')


/**
 * 起動另一方行程, 就緒後回傳{ pid, ask(op, args), kill(), alive() }
 *
 * @param {Object} [opt={}] 輸入設定物件
 * @param {String} [opt.fdSrc] 輸入被測src資料夾, 預設為本專案之src
 * @param {Array} [opt.execArgv=[]] 輸入node執行參數陣列
 * @returns {Promise} 回傳Promise, resolve另一方之操作物件
 */
async function startPeer(opt = {}) {
    let cp = fork(path.join(FD_TOOLS, 'fsLockChild.mjs'), [opt.fdSrc || FD_SRC], { execArgv: opt.execArgv || [], silent: true, windowsHide: true })
    let waits = new Map()
    let errs = ''
    cp.stderr.on('data', (d) => {
        errs += d
    })
    cp.stdout.resume()
    let exited = new Promise((resolve) => cp.once('exit', resolve))
    cp.on('message', (m) => {
        let w = waits.get(m.id)
        waits.delete(m.id)
        if (w !== undefined) {
            'err' in m ? w.reject(new Error(m.err)) : w.resolve(m.r)
        }
    })
    exited.then(() => {
        for (let w of waits.values()) {
            w.reject(new Error(`the other process ended: ${errs.slice(0, 300)}`))
        }
        waits.clear()
    })
    let wait = (id) => new Promise((resolve, reject) => {
        waits.set(id, { resolve, reject })
    })
    let seq = 0
    await wait(0)
    return {
        pid: cp.pid,
        cp,
        ask: (op, args = {}) => {
            let id = ++seq
            let pm = wait(id)
            cp.send({ id, op, ...args }, () => {}) //對方已結束者由exit事件回報
            return pm
        },
        exited,
        kill: async () => { //強制結束並等其確實結束
            cp.kill('SIGKILL')
            await exited
        },
    }
}


/**
 * 多個行程反覆競爭同一把鎖並隨機強制結束其中一方, 計重疊持有與停滯
 *
 * 只強制結束已取得過鎖者: 行程啟動較慢之機器上, 尚未就緒即被結束者永遠輪不到取得, 會被誤判為停滯
 * 重疊持有以兩種方式偵測: ①持有者於持有期間在標記檔寫入自己之識別, 釋放前須仍為自己; ②取得時標記檔內為他人之識別, 而該方未曾被本函數強制結束
 *
 * @param {String} fd 輸入專用之暫存資料夾, 鎖建於其下之lk
 * @param {Object} opt 輸入設定物件
 * @param {Number} opt.total 輸入取得次數, 達到即結束
 * @param {Number} opt.peers 輸入行程數
 * @param {String} [opt.fdSrc] 輸入被測src資料夾, 供以改壞之版本驗證本探測測得出
 * @param {Boolean} [opt.readonly=false] 輸入鎖檔是否先建為唯讀
 * @param {Number} [opt.killEveryMs=60] 輸入強制結束之平均間隔毫秒數, 0代表不強制結束
 * @param {Number} [opt.stallMs=10000] 輸入多久沒有任何一方取得即判為停滯
 * @param {Number} [opt.maxMs=120000] 輸入總時限毫秒數
 * @returns {Promise} 回傳Promise, resolve為{ acquired, overlaps, stalled, kills, codes, tookSum }
 */
async function race(fd, opt) {
    let { total, peers, fdSrc = FD_SRC, readonly = false, killEveryMs = 60, stallMs = 10000, maxMs = 120000 } = opt
    fs.mkdirSync(path.join(fd, 'lk'), { recursive: true })
    let fpMark = path.join(fd, 'mark')
    fs.writeFileSync(fpMark, '')
    if (readonly) {
        fs.writeFileSync(path.join(fd, 'lk', 'lock'), '')
        fs.chmodSync(path.join(fd, 'lk', 'lock'), 0o444)
    }

    let st = { acquired: 0, overlaps: 0, stalled: false, kills: 0, codes: {}, tookSum: 0 }
    let live = new Map() //識別對應子行程
    let killed = new Set()
    let ready = new Set() //已取得過鎖者之識別
    let t0 = performance.now()
    let tLast = t0
    let stop = false
    let seq = 0

    let start = () => {
        let id = `p${++seq}`
        let cp = fork(path.join(FD_TOOLS, 'fsLockRacer.mjs'), [fdSrc, path.join(fd, 'lk'), fpMark, id], { silent: true, windowsHide: true })
        cp.stderr.on('data', (d) => {
            st.stderr = `${st.stderr || ''}${d}`.slice(0, 500)
        })
        cp.stdout.resume()
        live.set(id, cp)
        cp.on('message', (m) => {
            if (m.code) {
                st.codes[m.code] = (st.codes[m.code] || 0) + 1
                return
            }
            tLast = performance.now()
            ready.add(id)
            st.acquired++
            st.tookSum += m.took
            if (!m.kept || (m.prev !== '' && !killed.has(m.prev))) {
                st.overlaps++
            }
        })
        cp.once('exit', () => {
            live.delete(id)
            ready.delete(id)
            if (!stop) {
                start()
            }
        })
    }
    for (let i = 0; i < peers; i++) {
        start()
    }

    let tKill = t0
    while (st.acquired < total && !st.stalled && performance.now() - t0 < maxMs) {
        await new Promise((resolve) => setTimeout(resolve, 5))
        let now = performance.now()
        st.stalled = now - tLast > stallMs
        if (killEveryMs > 0 && now - tKill > killEveryMs * (0.5 + Math.random())) {
            tKill = now
            let ids = [...ready].filter((id) => live.has(id) && !killed.has(id))
            let id = ids[Math.floor(Math.random() * ids.length)]
            if (id !== undefined) {
                killed.add(id) //先登記再結束: 其標記檔內容自此不算重疊
                st.kills++
                live.get(id).kill('SIGKILL')
            }
        }
    }
    stop = true
    await Promise.all([...live.entries()].map(([id, cp]) => new Promise((resolve) => {
        killed.add(id)
        cp.once('exit', resolve)
        cp.kill('SIGKILL')
    })))
    st.ms = Math.round(performance.now() - t0)
    return st
}


export { startPeer, race, FD_SRC }
