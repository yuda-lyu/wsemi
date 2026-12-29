import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import cp from 'child_process'
import { EventEmitter } from 'events'
import execProcess from '../src/execProcess.mjs'


//execProcess之標準輸入、opt.env與exec模式陣列args之引號(規格句見src/execProcess.mjs之JSDoc; R-EXEC-STDIN-01、R-EXEC-QUOTE-01)
describe(`execProcess 標準輸入、opt.env與exec模式之引號`, function() {
    let node = process.execPath
    let isWin = process.platform === 'win32'
    let fdt = path.resolve('./test/_tmp/execProcessStdinEnv')
    let fpEcho = path.join(fdt, 'echo.cjs')
    let fpEnd = path.join(fdt, 'end.cjs')
    let fpEnv = path.join(fdt, 'env.cjs')
    let modes = ['spawn', 'exec', 'execFile']

    before(function() {
        fs.mkdirSync(fdt, { recursive: true })
        fs.writeFileSync(fpEcho, `process.stdout.write(JSON.stringify(process.argv.slice(2)))`)
        fs.writeFileSync(fpEnd, `process.stdin.on('data',()=>{});process.stdin.on('end',()=>{process.stdout.write('END')})`)
        fs.writeFileSync(fpEnv, `process.stdout.write(JSON.stringify([process.env.WS_A,process.env.WS_B,process.env.PYTHONIOENCODING]))`)
    })
    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    for (let mode of modes) {

        it(`should close the standard input at once in ${mode} mode`, async function() {
            //規格: 三種模式之標準輸入皆於啟動後立即關閉(子程序讀取即得結尾); 未關閉者逾時而reject
            let r = await execProcess(node, [fpEnd], { mode, timeout: 20000 })
            assert.equal(r, 'END')
        })

        it(`should add opt.env after process.env in ${mode} mode without touching process.env`, async function() {
            //規格: 併入process.env之後(同名以此為準), 只作用於該次; undefined代表移除; 不另加PYTHONIOENCODING
            let old = { a: process.env.WS_A, b: process.env.WS_B, p: process.env.PYTHONIOENCODING }
            process.env.WS_A = 'parent'
            process.env.WS_B = 'parent'
            delete process.env.PYTHONIOENCODING
            try {
                assert.deepEqual(JSON.parse(await execProcess(node, [fpEnv], { mode })), ['parent', 'parent', null])
                assert.deepEqual(JSON.parse(await execProcess(node, [fpEnv], { mode, env: { WS_A: 'child' } })), ['child', 'parent', null])
                assert.deepEqual(JSON.parse(await execProcess(node, [fpEnv], { mode, env: { WS_A: undefined, WS_B: 5 } })), [null, '5', null])
                if (isWin) {
                    assert.deepEqual(JSON.parse(await execProcess(node, [fpEnv], { mode, env: { ws_a: 'lower' } })), ['lower', 'parent', null])
                }
                for (let env of ['x', 5, null, ['x']]) { //非物件視為未給
                    assert.deepEqual(JSON.parse(await execProcess(node, [fpEnv], { mode, env })), ['parent', 'parent', null])
                }
                assert.equal(process.env.WS_A, 'parent')
            }
            finally {
                for (let [k, v] of [['WS_A', old.a], ['WS_B', old.b], ['PYTHONIOENCODING', old.p]]) {
                    if (v === undefined) {
                        delete process.env[k]
                    }
                    else {
                        process.env[k] = v
                    }
                }
            }
        })

    }

    it(`should reject before starting when opt.env can not be read`, async function() {
        //規格: 鍵或值讀取拋錯時於建立子程序之前reject固定訊息(不含所拋之文字)
        let evs = []
        let env = Object.defineProperty({}, 'A', {
            enumerable: true,
            get: () => {
                throw new Error('SECRET')
            }
        })
        await assert.rejects(execProcess(node, [fpEcho], { env, onTrace: (e) => evs.push(e.type) }), (e) => e === 'invalid opt.env: must be a readable object')
        assert.deepEqual(evs, [])
    })

    it(`should survive an error on the standard input and settle by the exit of the child`, async function() {
        //規格: 子程序先結束而寫端出錯者不成為未處理之例外; 以替身重現寫端之'error', 並核對已呼叫end()
        let old = cp.spawn
        let ends = 0
        cp.spawn = () => {
            let c = new EventEmitter()
            c.stdout = new EventEmitter()
            c.stderr = new EventEmitter()
            c.stdin = new EventEmitter()
            c.pid = 4242
            c.stdin.end = () => {
                ends += 1
                setImmediate(() => {
                    c.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })) //沒有監聽者時拋出而成未捕捉例外
                    c.emit('close', 0)
                })
            }
            return c
        }
        try {
            assert.equal(await execProcess('x', []), '')
        }
        finally {
            cp.spawn = old
        }
        assert.equal(ends, 1)
    })

    it(`should pass each element of array args as one argument in exec mode`, async function() {
        //規格: 陣列型args之每個元素自動加引號而成為一個參數(以真實shell執行, 逐一回收參數)
        let list = ['a b', 'a&b', 'a|b', 'a<b', 'a>b', 'a^b', '(a)', 'a,b', 'a;b', 'a=b', 'a%b', '', 'C:\\a b\\', 'a&\\\\', 'a\\', `it's`, '$HOME', '*', '中文&空 白']
        assert.deepEqual(JSON.parse(await execProcess(node, [fpEcho, ...list, 'END'], { mode: 'exec', cwd: fdt })), [...list, 'END'])
        assert.deepEqual(fs.readdirSync(fdt).sort(), ['echo.cjs', 'end.cjs', 'env.cjs']) //沒有因導向符號而建立檔案
    })

    it(`should pass an element with delimiters of a batch file as one argument on Windows`, async function() {
        if (!isWin) {
            this.skip()
        }
        //規格: , ; = 使批次檔把一個參數拆成兩個, 包住後為一個
        let fpBat = path.join(fdt, 'e.bat')
        fs.writeFileSync(fpBat, `@echo off\r\necho [%~1][%~2]\r\n`)
        try {
            for (let s of ['a,b', 'a;b', 'a=b']) {
                assert.equal((await execProcess(fpBat, [s, 'END'], { mode: 'exec' })).trim(), `[${s}][END]`)
            }
        }
        finally {
            fs.unlinkSync(fpBat)
        }
    })

    it(`should keep elements with double quotes and string args as given in exec mode`, async function() {
        //規格: 元素已含雙引號者原樣串接; 字串型args原樣串接不加引號
        assert.deepEqual(JSON.parse(await execProcess(node, [`"${fpEcho}"`, '"x y"', 'z'], { mode: 'exec' })), ['x y', 'z'])
        assert.deepEqual(JSON.parse(await execProcess(node, `"${fpEcho}" x y`, { mode: 'exec' })), ['x', 'y'])
    })

    it(`should reject an element with a line break only in exec mode on Windows, before starting`, async function() {
        //規格: 含換行者cmd.exe無法表示, 於建立任何子程序之前reject; 其他模式與其他平台照字面傳入
        for (let s of ['x\ny', 'x\r', '"x\ny"']) {
            let evs = []
            let pm = execProcess(node, [fpEcho, s, 'END'], { mode: 'exec', onTrace: (e) => evs.push([e.type, e.reason]) })
            if (isWin) {
                await assert.rejects(pm, (e) => e === 'invalid args[1]: must not contain a line break in exec mode')
                assert.deepEqual(evs, [['settle', 'args']])
            }
            else {
                await pm
            }
        }
        for (let mode of ['spawn', 'execFile']) {
            assert.deepEqual(JSON.parse(await execProcess(node, [fpEcho, 'x\ny'], { mode })), ['x\ny'])
        }
    })

})
