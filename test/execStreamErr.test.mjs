import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import assert from 'assert/strict'
import { runChildCase } from './tools/runChildCase.mjs'


//規則帳本R-EXEC-FAIL-01規則17: 子行程各管線(stdin、stdout、stderr)之error一律接住
//  無法啟動時node除行程之error外, 另於已建立之管線發出error(ENOTCONN; Windows之工作目錄達260字元即可重現); 執行中之讀取失敗者輸出不完整, 以失敗落定並結束子行程
//  修前無人監聽管線之error, 成為未捕捉例外而結束執行者
describe('execStreamErr', function() {
    this.timeout(60000)

    let runner = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools', 'execStreamErrRunner.mjs')
    let run = (name) => {
        let { r } = runChildCase(runner, name, { timeout: 15000 })
        assert.equal(r.runnerError, undefined)
        return r
    }
    let targets = ['execProcess:spawn', 'execProcess:exec', 'execProcess:execFile', 'execCli', 'execCliSession']

    describe('工作目錄過長而無法啟動(僅Windows)', function() {
        before(function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
        })

        for (let t of targets) {
            it(`${t}: 工作目錄258字元可執行, 259、260與300字元以失敗結果回報工作目錄過長(R-EXEC-FAIL-01規則18), 無未捕捉例外`, function() {
                let ok = run(`${t}@258`)
                if (t.startsWith('execProcess')) {
                    assert.deepEqual(ok, { r: { ok: '258' }, uncaught: [], settles: ['settle:ok'], killed: null })
                }
                else if (t === 'execCli') {
                    assert.deepEqual([ok.r.ok, ok.r.stdout, ok.uncaught], [true, '258', []])
                }
                else {
                    assert.deepEqual([ok.r, ok.uncaught], [{ code: 0, error: '' }, []])
                }
                let msg = 'invalid cwd: must not be longer than 258 characters on Windows' //不含路徑
                for (let n of [259, 260, 300]) {
                    let bad = run(`${t}@${n}`)
                    assert.deepEqual(bad.uncaught, [])
                    if (t.startsWith('execProcess')) {
                        assert.deepEqual([bad.r, bad.settles], [{ err: `spawn[ENOENT]:\n${msg}` }, ['settle:spawn']])
                    }
                    else if (t === 'execCli') {
                        assert.deepEqual([bad.r, bad.settles], [{ ok: false, stdout: '', error: `ENOENT: ${msg}`, failReason: 'error', errorCode: 'ENOENT', attempts: 1 }, ['settle:error']])
                    }
                    else {
                        assert.deepEqual(bad.r, { code: null, error: `ENOENT: ${msg}` })
                    }
                }
            })
        }
    })

    describe('工作目錄過長之判定(不起子行程)', function() {
        let url = (n) => new URL(`../src/${n}.mjs`, import.meta.url).href

        it('258字元可用, 259字元起過長; 以整理前之長度計, 相對路徑接上目前工作目錄後計', async function() {
            let { isWinCwdLong } = await import(url('_winCwdLong'))
            let at = (n) => 'C:\\' + 'a'.repeat(n - 3)
            assert.deepEqual([257, 258, 259].map((n) => isWinCwdLong(at(n), path.win32)), [false, false, true])
            assert.deepEqual([`${at(200)}\\..${'\\.'.repeat(28)}`, `${at(200)}\\..${'\\.'.repeat(27)}\\`].map((s) => [s.length, isWinCwdLong(s, path.win32)]), [[259, true], [258, false]])
            let base = 'C:\\base' //7字元, 另加一個分隔符號
            let p = { resolve: (s) => s === '' ? base : path.win32.join(base, s) }
            assert.deepEqual([250, 251].map((n) => isWinCwdLong('a'.repeat(n), p)), [false, true])
        })

        it('工作目錄存在且不過長時, 執行檔不存在之訊息不改指工作目錄', async function() {
            let execSpawnError = (await import(url('_execSpawnError'))).default
            let err = Object.assign(new Error('spawn nofile ENOENT'), { code: 'ENOENT', errno: -4058 })
            assert.deepEqual(execSpawnError(err, { cwd: process.cwd() }), { code: 'ENOENT', message: 'spawn nofile ENOENT' })
        })

        it('工作目錄過長但以\\\\?\\起首者不受該上限, 執行檔不存在之訊息不改指工作目錄(僅Windows)', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let execSpawnError = (await import(url('_execSpawnError'))).default
            let err = Object.assign(new Error('spawn nofile ENOENT'), { code: 'ENOENT', errno: -4058 })
            let root = path.resolve('test/_tmp', `execStreamErrLong-${process.pid}`)
            let fd = path.join(root, 'a'.repeat(150), 'b'.repeat(150))
            fs.mkdirSync(fd, { recursive: true })
            try {
                assert.deepEqual(execSpawnError(err, { cwd: fd }).message, 'invalid cwd: must not be longer than 258 characters on Windows') //對照
                assert.deepEqual(execSpawnError(err, { cwd: `\\\\?\\${fd}` }), { code: 'ENOENT', message: 'spawn nofile ENOENT' })
            }
            finally {
                fs.rmSync(root, { recursive: true, force: true })
            }
        })
    })

    describe('執行中之管線讀取失敗', function() {
        for (let t of targets) {
            for (let k of ['midOut', 'midErr']) {
                it(`${t}: ${k === 'midOut' ? 'stdout' : 'stderr'}讀取失敗時以失敗落定一次並結束子行程`, function() {
                    let v = run(`${t}@${k}`)
                    assert.deepEqual([v.uncaught, v.killed], [[], true])
                    if (t.startsWith('execProcess')) {
                        assert.deepEqual([v.r, v.settles], [{ err: 'spawn[ECONNRESET]:\noperation failed (code ECONNRESET)' }, ['settle:spawn']])
                    }
                    else if (t === 'execCli') {
                        assert.deepEqual([v.r, v.settles], [{ ok: false, stdout: '', error: 'ECONNRESET: read ECONNRESET', failReason: 'error', errorCode: 'ECONNRESET', attempts: 1 }, ['settle:error']])
                    }
                    else {
                        assert.deepEqual(v.r, { code: null, error: 'ECONNRESET: read ECONNRESET' })
                    }
                })
            }
        }
    })

})
