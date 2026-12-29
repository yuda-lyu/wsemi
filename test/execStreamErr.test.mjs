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
            it(`${t}: 工作目錄258字元可執行, 260與300字元以失敗結果回報, 無未捕捉例外`, function() {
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
                for (let n of [260, 300]) {
                    let bad = run(`${t}@${n}`)
                    assert.deepEqual(bad.uncaught, [])
                    if (t.startsWith('execProcess')) {
                        assert.deepEqual([bad.r, bad.settles], [{ err: 'spawn[ENOENT]:\noperation failed (code ENOENT)' }, ['settle:spawn']])
                    }
                    else if (t === 'execCli') {
                        assert.deepEqual([bad.r, bad.settles], [{ ok: false, stdout: '', error: 'ENOENT: spawn <node> ENOENT', failReason: 'error', errorCode: 'ENOENT', attempts: 1 }, ['settle:error']])
                    }
                    else {
                        assert.deepEqual(bad.r, { code: null, error: 'ENOENT: spawn <node> ENOENT' })
                    }
                }
            })
        }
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
