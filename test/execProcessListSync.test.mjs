import assert from 'assert'
import path from 'path'
import execProcessListSync from '../src/execProcessListSync.mjs'
import { FT, winRow, winOut, ok, PS_REAL } from './tools/procListKit.mjs'


//規格(JSDoc): 同execProcessList之指令與解析; 不拋錯, 查詢失敗回null(絕不以空陣列表示失敗), 訊息見onTrace之settle.msg


let T0 = Date.UTC(2026, 11, 4, 14, 0, 0, 123)


describe(`execProcessListSync`, function() {

    it(`should return the same parsed rows as the async version for Windows and ps outputs`, function() {
        let r = execProcessListSync({ platform: 'win32', exec: () => ok(winOut([winRow(8, 4, FT(T0), 2, 30000, 'a.exe'), winRow(4, 0, '0', 1, 0, 'System')])) })
        assert.strict.deepStrictEqual(r, [
            { pid: 4, ppid: 0, name: 'System', startMs: null, memBytes: 1, cpuMs: 0 },
            { pid: 8, ppid: 4, name: 'a.exe', startMs: T0, memBytes: 2, cpuMs: 3 },
        ])
        let u = execProcessListSync({ platform: 'linux', exec: () => ok(PS_REAL) })
        assert.strict.deepStrictEqual(u.map((p) => [p.pid, p.ppid, p.name]), [[1, 0, 'sh'], [7, 1, 'sh'], [8, 7, 'sleep'], [10, 7, 'ps']])
    })

    it(`should return null, never an empty array, on every failure`, function() {
        let bad = [
            () => ({ status: 1, stdout: '', error: null }),
            () => ok(winOut([])),
            () => ok('nonsense'),
            () => ({ status: null, stdout: '', error: Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' }) }),
            () => null,
            () => {
                throw new Error('boom')
            },
        ]
        for (let exec of bad) {
            assert.strict.strictEqual(execProcessListSync({ platform: 'win32', exec }), null)
        }
    })

    it(`should treat a Promise returned by exec as a failure without unhandled rejections`, async function() {
        let got = []
        let onRej = (e) => got.push(e)
        process.on('unhandledRejection', onRej)
        try {
            let msg = ''
            let r = execProcessListSync({
                platform: 'win32',
                exec: () => Promise.reject(new Error('later')),
                onTrace: (e) => {
                    if (e.type === 'settle') {
                        msg = e.msg
                    }
                }
            })
            assert.strict.strictEqual(r, null)
            assert.strict.strictEqual(msg, 'process list query failed: powershell exec failed: exec returned a Promise, which the sync version cannot wait for')
            //原型為null之原生Promise(無then屬性)亦視為Promise並承接其拒絕
            let r2 = execProcessListSync({
                platform: 'win32',
                exec: () => Object.setPrototypeOf(Promise.reject(new Error('null proto')), null),
                onTrace: (e) => {
                    if (e.type === 'settle') {
                        msg = e.msg
                    }
                }
            })
            assert.strict.strictEqual(r2, null)
            assert.strict.strictEqual(msg, 'process list query failed: powershell exec failed: exec returned a Promise, which the sync version cannot wait for')
            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))
            assert.strict.deepStrictEqual(got, [])
        }
        finally {
            process.off('unhandledRejection', onRej)
        }
    })

    it(`should attach a rejection handler to a non-native thenable returned by exec`, function() {
        //非原生之thenable(如其他Promise實作)以自身之then掛上拒絕處理器
        let handlers = []
        let r = execProcessListSync({ platform: 'win32', exec: () => ({ then: (a, b) => handlers.push([a, b]) }) })
        assert.strict.strictEqual(r, null)
        assert.strict.strictEqual(handlers.length, 1)
        assert.strict.strictEqual(typeof handlers[0][1], 'function')
    })

    it(`should give the failure message through onTrace`, function() {
        let ev = []
        let r = execProcessListSync({ platform: 'linux', timeout: 7000, exec: () => ({ status: 3, stdout: '', error: null }), onTrace: (e) => ev.push(e) })
        assert.strict.strictEqual(r, null)
        assert.strict.deepStrictEqual(ev, [
            { type: 'run', src: 'ps', timeout: 7000 },
            { type: 'result', src: 'ps', ok: false, reason: 'code', code: 3, via: '', count: null },
            { type: 'settle', ok: false, reason: 'code', src: 'ps', count: null, msg: 'process list query failed: ps code[3]' },
        ])
    })

    it(`should list this process on this machine`, function() {
        this.timeout(180000)
        let ev = []
        let list = execProcessListSync({ onTrace: (e) => ev.push(e) })
        assert.ok(Array.isArray(list), JSON.stringify(ev))
        let me = list.find((p) => p.pid === process.pid)
        assert.strict.strictEqual(me.ppid, process.ppid)
        assert.strict.strictEqual(me.name.toLowerCase(), path.basename(process.execPath).toLowerCase())
        assert.ok(me.memBytes > 1024 * 1024)
    })

})
