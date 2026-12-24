import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { runChildCase } from './tools/runChildCase.mjs'
import { scanCpHide } from './tools/cpHideScan.mjs'
import execSysRoot from '../src/_execSysRoot.mjs'
import { taskkillExe } from '../src/_execKillKit.mjs'


//R-EXEC-ABSPATH-01(排程第1186項): 起Windows內建程式(taskkill、netstat、powershell、cmd)一律以<SystemRoot>\System32之絕對路徑, 不以裸名
//  成因: Windows以裸名起程式時先搜父行程之工作目錄與PATH, 同名之taskkill.exe會取代系統程式, 樹殺失敗, 逾時之子進程未被結束(execCli逾時回'子進程未能結束'而子進程仍在; execProcess永不落定)
//  驗法: 子行程之工作目錄與PATH前端皆為夾具資料夾, 其內taskkill.exe為System32\whoami.exe之複本(收到/pid /T /F即以非0離開、不結束任何行程); 受害者為node行程加一個detached孫行程
//  修前紅: 環境變數WSEMI_KILLABS_SRC指向修前之src資料夾時, 子行程改載該處之模組(原始碼掃描同樣改掃該處)
let SRC = process.env.WSEMI_KILLABS_SRC ? path.resolve(process.env.WSEMI_KILLABS_SRC) : path.resolve(import.meta.dirname, '..', 'src')
let runner = fileURLToPath(new URL('./tools/killAbsPathRunner.mjs', import.meta.url))
let isWin = process.platform === 'win32'


//withEnv, 暫換環境變數SystemRoot後執行同步函數fn並還原(delete為移除), 回傳fn之結果; 只用於同步呼叫
function withSysRoot(v, fn) {
    let bak = process.env.SystemRoot
    try {
        if (v === undefined) {
            delete process.env.SystemRoot
        }
        else {
            process.env.SystemRoot = v
        }
        return fn()
    }
    finally {
        if (bak === undefined) {
            delete process.env.SystemRoot
        }
        else {
            process.env.SystemRoot = bak
        }
    }
}


describe(`execKillAbsPath (R-EXEC-ABSPATH-01)`, function() {

    describe(`_execSysRoot: SystemRoot之取得與有效性`, function() {

        it(`should return SystemRoot when it is an absolute Windows path (drive letter with \\ or /, or UNC), read at call time`, function() {
            assert.strict.deepStrictEqual(withSysRoot('D:\\WINNT', () => execSysRoot()), 'D:\\WINNT')
            assert.strict.deepStrictEqual(withSysRoot('d:/winnt', () => execSysRoot()), 'd:/winnt')
            assert.strict.deepStrictEqual(withSysRoot('\\\\srv\\share\\win', () => execSysRoot()), '\\\\srv\\share\\win')
            //每次呼叫當下讀取(不於載入時快取)
            assert.strict.deepStrictEqual([withSysRoot('E:\\A', () => execSysRoot()), withSysRoot('F:\\B', () => execSysRoot())], ['E:\\A', 'F:\\B'])
        })

        it(`should fall back to C:\\Windows when SystemRoot is unset, empty or not an absolute Windows path (a relative one would make the program path depend on the working directory)`, function() {
            for (let v of [undefined, '', 'Windows', '.', '..\\x', '\\Windows', 'C:Windows', 'C:', '\\\\', '\\\\\\x', ' C:\\Windows']) {
                assert.strict.deepStrictEqual(withSysRoot(v, () => execSysRoot()), 'C:\\Windows', `SystemRoot=${JSON.stringify(v)}`)
            }
        })

        it(`taskkillExe should be <SystemRoot>\\System32\\taskkill.exe`, function() {
            assert.strict.deepStrictEqual(withSysRoot('D:\\WINNT', () => taskkillExe()), 'D:\\WINNT\\System32\\taskkill.exe')
            assert.strict.deepStrictEqual(withSysRoot(undefined, () => taskkillExe()), 'C:\\Windows\\System32\\taskkill.exe')
        })

    })

    describe(`原始碼掃描(AST): child_process之第1引數為字串字面值(裸名)者只有已列舉之POSIX程式與chcp`, function() {

        it(`scanner self-test: should report the string literal of the first argument (null for non-literals)`, function() {
            let hit = (code) => scanCpHide(code).map((h) => `${h.fn}:${h.prog}`)
            assert.strict.deepStrictEqual(hit(`import cp from 'child_process'\ncp.spawn('taskkill', [], { windowsHide: true })`), ['spawn:taskkill'])
            assert.strict.deepStrictEqual(hit(`import cp from 'child_process'\ncp.spawn(exe(), [], { windowsHide: true })\ncp.exec(\`a \${b}\`, { windowsHide: true })`), ['spawn:null', 'exec:null'])
        })

        it(`should have no bare Windows program name in src (taskkill, cmd, netstat, powershell are absolute); the bare names left are pinned per file`, function() {
            let files = fs.readdirSync(SRC).filter((f) => f.endsWith('.mjs'))
            assert.ok(files.length > 400, `scanned file count too small: ${files.length}`)
            let bare = []
            for (let f of files) {
                let code = fs.readFileSync(path.join(SRC, f), 'utf8')
                if (!code.includes('child_process')) {
                    continue
                }
                for (let h of scanCpHide(code)) {
                    if (h.prog !== null) {
                        bare.push(`${f} ${h.fn} ${h.prog}`)
                    }
                }
            }
            //POSIX之ps: 依PATH(Linux/macOS無SystemRoot之等價物, 系統程式位置因發行版而異, 且行程列舉失敗時fail-closed回報);
            //chcp: 經cmd.exe之exec取系統字碼頁(列於規則帳本R-EXEC-ABSPATH-01之待改清單, 改法須同步改execProcess之stub斷言)
            assert.strict.deepStrictEqual(bare.sort(), [
                '_execKillSync.mjs spawnSync ps',
                '_execProcessCodec.mjs exec chcp',
                'execProcessKillPid.mjs spawn ps',
            ])
        })

    })

    describe(`同名taskkill.exe位於工作目錄與PATH前端時, 樹殺仍結束受害者與其孫行程(Windows)`, function() {

        let fdBase = path.resolve('./test/_tmp/killAbsPath')

        //runCase, 於夾具資料夾(cwd與PATH前端)以子行程執行案例; 夾具為System32\whoami.exe之複本, 命名taskkill.exe
        let runCase = (name) => {
            let fd = path.join(fdBase, name)
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
            fs.mkdirSync(fd, { recursive: true })
            fs.copyFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe'), path.join(fd, 'taskkill.exe'))
            let env = { ...process.env, WSEMI_KILLABS_SRC: SRC }
            let kp = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH'
            env[kp] = `${fd}${path.delimiter}${env[kp] || ''}` //只在子行程內改PATH
            return runChildCase(runner, name, { timeout: 120000, env, cwd: fd }).r
        }

        before(function() {
            if (!isWin) {
                this.skip()
            }
            fs.rmSync(fdBase, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        })

        after(function() {
            fs.rmSync(fdBase, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        })

        it(`control: the bare name 'taskkill' resolves to the planted exe (hijack is in effect), so the cases below are meaningful`, function() {
            this.timeout(130000)
            let r = runCase('control')
            //裸名解析到夾具之假程式(不輸出taskkill之說明), 絕對路徑者為系統之taskkill
            assert.strict.deepStrictEqual(r, { bareIsSystemTaskkill: false, absIsSystemTaskkill: true, errCode: null })
        })

        it(`execProcessKillPid should kill the victim and its detached grandchild`, function() {
            this.timeout(130000)
            let r = runCase('kill')
            assert.strict.deepStrictEqual(r, { ready: true, ok: true, victimGone: true, grandGone: true })
        })

        it(`execProcessKillPid with useSync should kill the victim and its detached grandchild`, function() {
            this.timeout(130000)
            let r = runCase('killSync')
            assert.strict.deepStrictEqual(r, { ready: true, ok: true, victimGone: true, grandGone: true })
        })

        it(`execCli timeout should end the child tree and report plain TIMEOUT (not the 'stuck' text of a failed tree kill)`, function() {
            this.timeout(130000)
            let r = runCase('execCliTimeout')
            assert.strict.deepStrictEqual(r, { ready: true, ok: false, error: 'TIMEOUT after 4s', victimGone: true, grandGone: true })
        })

        it(`execProcess timeout should end the child tree and reject with the timeout message (not hang)`, function() {
            this.timeout(130000)
            let r = runCase('execProcessTimeout')
            assert.ok(r.settled === true && r.msg.startsWith('timeout[4000ms]'), JSON.stringify(r))
            assert.ok(r.ready === true && r.victimGone === true && r.grandGone === true, JSON.stringify(r))
        })

        //外審F16(1215d): 受害者啟動慢於被測物之逾時值(忙碌機器)時, 逾時倒數須自孫行程就緒(pid檔出現)起算; 以受害者延後(逾時值+1.5秒)起孫行程決定性重現, 不靠機器負載
        it(`execCli timeout should count down from the moment the grandchild is ready, even when the victim starts slower than the timeout value (event-synchronized, F16)`, function() {
            this.timeout(130000)
            let r = runCase('execCliTimeoutSlowStart')
            assert.strict.deepStrictEqual(r, { ready: true, ok: false, error: 'TIMEOUT after 4s', victimGone: true, grandGone: true })
        })

        it(`execProcess timeout should count down from the moment the grandchild is ready, even when the victim starts slower than the timeout value (event-synchronized, F16)`, function() {
            this.timeout(130000)
            let r = runCase('execProcessTimeoutSlowStart')
            assert.ok(r.settled === true && r.msg.startsWith('timeout[4000ms]'), JSON.stringify(r))
            assert.ok(r.ready === true && r.victimGone === true && r.grandGone === true, JSON.stringify(r))
        })

    })

})
