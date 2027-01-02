import assert from 'assert/strict'
import execCli from '../src/execCli.mjs'
import execCliJsonRpc from '../src/execCliJsonRpc.mjs'
import execCliSession from '../src/execCliSession.mjs'
import { traceRec, useFakeClock } from './tools/timeKit.mjs'
import { scHolder, gpidOf, waitGone, killPid } from './tools/execCliTraceKit.mjs'


//durationMs以單調時鐘相減(R-TIME-MONO-01): 系統時鐘撥回、撥快、不動三種, 皆得單調時鐘所走之毫秒數
//  以替身取代Date.now(每次讀取皆再改動shift)與performance.now(只由step前進), 觀察回調收到計時起點之後之第一個事件, 或讀取opt之途中前進一次


//useClock, 系統時鐘與單調時鐘之替身: step把單調時鐘推進251.3毫秒, 只前進一次; 系統時鐘每讀一次即改動shift, 故以其相減者必得shift之倍數
let useClock = (shift) => {
    let dateNow = Date.now
    let wall = 1700000000000
    let mono = 1000.9
    let stepped = false
    Date.now = () => {
        wall += shift
        return wall
    }
    Object.defineProperty(performance, 'now', { value: () => mono, configurable: true, writable: true })
    let step = () => {
        if (!stepped) {
            stepped = true
            mono += 251.3
        }
    }
    return {
        step,
        //stepIn, 供execCli之觀察回調: attempt事件早於該次嘗試之計時起點, 不於其時前進
        stepIn: (e) => {
            if (e.type !== 'attempt') {
                step()
            }
        },
        isStepped: () => stepped,
        restore: () => {
            Date.now = dateNow
            delete performance.now //還原為原型上之原函數
        },
    }
}

let nodeBin = process.execPath

//一行一則JSON之伺服器: 方法fail回error, 其餘回result; 收到EOF即結束
let scServer = `
    let rl = require('readline').createInterface({ input: process.stdin })
    rl.on('line', (l) => {
        let m = JSON.parse(l)
        let r = m.method === 'fail' ? { id: m.id, error: { message: 'bad' } } : { id: m.id, result: 1 }
        process.stdout.write(JSON.stringify(r) + '\\n')
    })
    rl.on('close', () => process.exit(0))
`

//throwOpt, 讀取某鍵時使時鐘前進後拋錯之opt
let throwOpt = (clock, key) => Object.defineProperty({}, key, {
    enumerable: true,
    get: () => {
        clock.step()
        throw new Error('read failed')
    },
})

//各回報耗時之路徑: 名稱、執行而得durationMs之函數(含結果之檢查)、單調時鐘所走之毫秒數
//  值為單調時鐘各取整數後之差(floor(1252.2)-floor(1000.9)); spawn當下即拋錯者於計時起點後沒有可前進之處, 應為0
let CASES = [
    ['execCli: exit code 0', async (c) => {
        let r = await execCli(nodeBin, ['-e', ''], { onTrace: c.stepIn })
        assert.deepStrictEqual(r.ok, true)
        return r
    }],
    ['execCli: exit code 3', async (c) => {
        let r = await execCli(nodeBin, ['-e', 'process.exit(3)'], { onTrace: c.stepIn })
        assert.deepStrictEqual([r.ok, r.code], [false, 3])
        return r
    }],
    ['execCli: the program is not found (error event)', async (c) => {
        let r = await execCli('wsemi-no-such-program.exe', [], { onTrace: c.stepIn })
        assert.deepStrictEqual([r.ok, r.code], [false, null])
        return r
    }],
    ['execCli: refused by the argument check of node (thrown by spawn)', async (c) => {
        let r = await execCli(nodeBin, ['-e', ''], { env: { A: 'a\u0000b' } })
        assert.deepStrictEqual([r.ok, r.code], [false, null])
        return r
    }, 0],
    ['execCli: opt can not be read', async (c) => {
        let r = await execCli(nodeBin, [], throwOpt(c, 'timeoutMs'))
        assert.deepStrictEqual([r.ok, r.failReason], [false, 'params'])
        return r
    }],
    ['execCli: timeout', async (c) => {
        let r = await execCli(nodeBin, ['-e', 'setInterval(() => {}, 1000)'], { timeoutMs: 300, onTrace: c.stepIn })
        assert.deepStrictEqual([r.ok, r.failReason], [false, 'timeout'])
        return r
    }],
    ['execCliSession', async (c) => {
        let s = execCliSession(nodeBin, ['-e', ''], { onTrace: c.step })
        let r = await s.stop()
        assert.deepStrictEqual(r.code, 0)
        return r
    }],
    ['execCliJsonRpc: success', async (c) => {
        let r = await execCliJsonRpc(nodeBin, ['-e', scServer], [{ method: 'a' }], { onTrace: c.step })
        assert.deepStrictEqual(r.ok, true)
        return r
    }],
    ['execCliJsonRpc: a request answered with an error', async (c) => {
        let r = await execCliJsonRpc(nodeBin, ['-e', scServer], [{ method: 'fail' }], { onTrace: c.step })
        assert.deepStrictEqual([r.ok, r.errorType], [false, 'rpc'])
        return r
    }],
    ['execCliJsonRpc: a request answered with an error, continueOnError', async (c) => {
        let r = await execCliJsonRpc(nodeBin, ['-e', scServer], [{ method: 'fail' }, { method: 'a' }], { onTrace: c.step, continueOnError: true })
        assert.deepStrictEqual([r.ok, r.errorType, r.responses.length], [false, 'rpc', 2])
        return r
    }],
    ['execCliJsonRpc: opt can not be read', async (c) => {
        let r = await execCliJsonRpc(nodeBin, ['-e', scServer], [{ method: 'a' }], throwOpt(c, 'timeoutMs'))
        assert.deepStrictEqual([r.ok, r.errorType], [false, 'params'])
        return r
    }],
    ['execCliJsonRpc: the program is not found', async (c) => {
        let r = await execCliJsonRpc('wsemi-no-such-program.exe', [], [{ method: 'a' }], { onTrace: c.step })
        assert.deepStrictEqual([r.ok, r.errorType], [false, 'notfound'])
        return r
    }],
]


describe(`durationMs of execCli, execCliSession and execCliJsonRpc (R-TIME-MONO-01)`, function() {

    this.timeout(60000)

    for (let [name, run, ms = 252] of CASES) {
        for (let [title, shift] of [['set back one hour', -3600000], ['set forward one hour', 3600000], ['not moved', 0]]) {
            it(`${name}: the system clock is ${title}`, async function() {
                //spec: 耗時毫秒, 為0以上之整數, 不受系統時鐘調整影響
                let c = useClock(shift)
                let r = null
                try {
                    r = await run(c)
                }
                finally {
                    c.restore()
                }
                assert.deepStrictEqual(c.isStepped(), ms > 0)
                assert.deepStrictEqual(r.durationMs, ms)
            })
        }
    }

    it(`execCli: settled by force 3000ms after the kill, because a process outside the tree keeps the pipes open`, async function() {
        //spec: 逾時樹殺後滿3秒仍未收到close者強制定案, 其結果亦帶durationMs; 假時鐘(單調時鐘隨之前進)下為timeoutMs加3000
        let clock = useFakeClock()
        let gpid = null
        try {
            let tr = traceRec()
            let p = execCli(nodeBin, ['-e', scHolder], {
                timeoutMs: 1000,
                onStdout: (chunk) => {
                    gpid = gpidOf(chunk) || gpid
                },
                onTrace: tr.on,
            })
            let sp = await tr.wait((e) => e.type === 'spawn')
            await tr.wait((e) => e.type === 'data') //孫行程pid已輸出
            assert.deepStrictEqual(await waitGone(sp.pid), true) //子進程已結束, 孫行程握住管線
            await clock.advance(4000)
            let r = await p
            assert.deepStrictEqual([r.ok, r.failReason, r.durationMs], [false, 'stuck', 4000])
        }
        finally {
            clock.restore()
            assert.deepStrictEqual(await killPid(gpid), true)
        }
    })

})
