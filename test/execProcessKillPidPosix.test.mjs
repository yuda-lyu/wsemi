import assert from 'assert'
import { fileURLToPath } from 'url'
import { runChildCase } from './tools/runChildCase.mjs'


//排程第487項①(ws835): execProcessKillPid之Linux/macOS路徑不經tree-kill
//規格(JSDoc 實作段): ①以`ps -A -o pid=,ppid=`一次取得父子關係, 求出PID之子孫後由深至淺逐一發SIGKILL, 最後發給PID本身; ②已不存在之程序(ESRCH)略過;
//  ③其他錯誤(如EPERM)不中斷其餘程序, 全部送完後以第一個錯誤reject; ④ps無法啟動(error事件、同步拋錯)、離開碼非0或輸出無法解析時, 仍對PID本身發SIGKILL, 其後reject(訊息註明只對PID本身發出), 不使呼叫端崩潰; ⑤本函數不同步拋錯
//驗法: 子行程執行器(test/tools/killPosixRunner.mjs)把process.platform換為'linux'並以攔截替身取代spawn與process.kill(不呼叫真實函數, 任何案例皆不可能真的殺程序);
//  修前之碼(tree-kill)於ps之error事件或零輸出時成為uncaught而使子行程崩潰(無結果行), runChildCase即拋錯而判為失敗
describe(`execProcessKillPid posix(排程第487項①)`, function() {

    let runner = fileURLToPath(new URL('./tools/killPosixRunner.mjs', import.meta.url))
    let runCase = (name) => {
        let { r } = runChildCase(runner, name, { timeout: 60000 })
        assert.strict.deepStrictEqual(r.out && Array.isArray(r.out.kills), true, JSON.stringify(r.out).slice(0, 300))
        return r.out
    }
    let PS = 'ps -A -o pid=,ppid='

    it(`should not crash and should still signal the pid itself when ps cannot be started (error event)`, function() {
        //規格④⑤: ps不存在(ENOENT之error事件)不使行程崩潰, 對PID本身發SIGKILL後reject, 訊息註明只對PID本身發出
        let o = runCase('psError')
        assert.strict.deepStrictEqual(o.spawns, [PS])
        assert.strict.deepStrictEqual(o.kills, [[100, 'SIGKILL']])
        assert.strict.deepStrictEqual(o.s, 'reject')
        assert.strict.deepStrictEqual(o.v.startsWith('pid[100] kill failed: '), true, o.v)
        assert.strict.deepStrictEqual(o.v.includes('only pid 100 was signalled'), true, o.v)
    })

    it(`should not throw synchronously and should still signal the pid itself when spawning ps throws`, function() {
        //規格④⑤: spawn同步拋錯(EMFILE等)不同步拋出, 對PID本身發SIGKILL後reject
        let o = runCase('psThrow')
        assert.strict.deepStrictEqual([o.s, o.kills], ['reject', [[100, 'SIGKILL']]])
        assert.strict.deepStrictEqual(o.v.includes('only pid 100 was signalled'), true, o.v)
    })

    it(`should signal the pid itself and reject when ps exits non-zero or prints nothing parseable`, function() {
        //規格④: 離開碼非0、離開碼0而無任一可解析之列, 皆無法得知子孫
        for (let name of ['psExit1', 'psEmpty']) {
            let o = runCase(name)
            assert.strict.deepStrictEqual([o.s, o.kills], ['reject', [[100, 'SIGKILL']]], name)
            assert.strict.deepStrictEqual(o.v.includes(PS), true, `${name}: ${o.v}`)
            assert.strict.deepStrictEqual(o.v.includes('only pid 100 was signalled'), true, `${name}: ${o.v}`)
        }
    })

    it(`should signal every descendant deepest first, then the pid itself, and nothing unrelated`, function() {
        //規格①: 100之子孫為101、102、103、104(104最深), 無關之1、200、205不發; 最後為100
        let o = runCase('psTree')
        assert.strict.deepStrictEqual(o.spawns, [PS])
        assert.strict.deepStrictEqual([o.s, o.v], ['resolve', 'pid[100] killed'])
        let pids = o.kills.map((k) => k[0])
        assert.strict.deepStrictEqual(o.kills.every((k) => k[1] === 'SIGKILL'), true)
        assert.strict.deepStrictEqual(pids.slice().sort((a, b) => a - b), [100, 101, 102, 103, 104])
        assert.strict.deepStrictEqual(pids[pids.length - 1], 100)
        //由深至淺: 整個序列之深度不遞增(較深之層一律先於較淺之層, 含不同分支: 102〔深1〕不得先於103〔深2〕)
        let depth = { 100: 0, 101: 1, 102: 1, 103: 2, 104: 3 }
        let ds = pids.map((p) => depth[p])
        assert.strict.deepStrictEqual(ds.every((d, i) => i === 0 || ds[i - 1] >= d), true, JSON.stringify(pids))
    })

    it(`should never signal pid 0 from the ps listing`, function() {
        //規格①防禦: pid為0之列(macOS之kernel_task、或植入之「0 100」)不成為對象(kill(0)為行程群組)
        let o = runCase('psPidZero')
        assert.strict.deepStrictEqual([o.s, o.kills.map((k) => k[0])], ['resolve', [101, 100]])
    })

    it(`should not treat a partly unparseable, oversized-pid or stream-error listing as complete, and signal only the pid itself`, function() {
        //規格④: 任一列無法解析、超過pid_t上限、stdout串流錯誤 -> 無法得知子孫, 只對pid本身發signal後reject
        let names = ['psPartial', 'psHuge', 'psStreamError']
        this.timeout(names.length * 60000 + 20000) //依序所起各子行程時限之和加20000(R-TEST-PERF-01規則6)
        for (let name of names) {
            let o = runCase(name)
            assert.strict.deepStrictEqual([o.s, o.kills], ['reject', [[100, 'SIGKILL']]], name)
            assert.strict.deepStrictEqual(o.v.includes('only pid 100 was signalled'), true, `${name}: ${o.v}`)
        }
    })

    it(`should settle once when ps emits error and then close`, function() {
        //規格④: error與close皆發出 -> 只對pid本身發一次、只落定一次
        let o = runCase('psErrorThenClose')
        assert.strict.deepStrictEqual([o.s, o.kills], ['reject', [[100, 'SIGKILL']]])
    })

    it(`should time out a hanging ps, stop it, and still signal the pid itself`, function() {
        //規格④: ps懸置 -> 逾時(15秒)後強制結束ps(SIGKILL)、只對pid本身發signal後reject; 本函數仍落定
        let o = runCase('psHang')
        assert.strict.deepStrictEqual([o.s, o.kills, o.psKills], ['reject', [[100, 'SIGKILL']], ['SIGKILL']])
        assert.strict.deepStrictEqual(o.v.includes('timeout after 15000ms'), true, o.v)
        assert.ok(o.ms >= 14900 && o.ms < 30000, `settled after ${o.ms}ms`)
    })

    it(`should stop ps once and settle once when its output exceeds the limit, ignoring later data, error and close`, function() {
        //規格④: 輸出逾16MB -> 定案(output exceeds)後才結束ps, 遲到之事件不覆蓋原因; 只對pid本身發一次
        let o = runCase('psOverflow')
        assert.strict.deepStrictEqual([o.s, o.kills, o.psKills], ['reject', [[100, 'SIGKILL']], ['SIGKILL']])
        assert.strict.deepStrictEqual([o.v.includes('output exceeds 16777216 bytes'), o.v.includes('late error')], [true, false], o.v)
    })

    it(`should not claim the pid was signalled when ps fails and the pid no longer exists`, function() {
        //規格④: 對pid本身發signal得ESRCH -> 註明已不存在(外審sol第2輪#03.3)
        let o = runCase('psErrorRootGone')
        assert.strict.deepStrictEqual(o.s, 'reject')
        assert.strict.deepStrictEqual([o.v.includes('pid 100 no longer exists'), o.v.includes('was signalled')], [true, false], o.v)
    })

    it(`should report truthfully when ps fails and signalling the pid itself also fails`, function() {
        //規格④: 對pid本身發signal亦失敗(EPERM)者, 訊息不得宣稱已發出
        let o = runCase('psErrorRootEperm')
        assert.strict.deepStrictEqual(o.s, 'reject')
        assert.strict.deepStrictEqual([o.v.includes('signalling pid 100 also failed'), o.v.includes('EPERM'), o.v.includes('was signalled')], [true, true, false], o.v)
    })

    it(`should reject with the first non-ESRCH error in signalling order`, function() {
        //規格③: 由深至淺之順序中104先於102 -> 以104之EACCES回報(不以後遇之EPERM覆蓋), 其餘照送
        let o = runCase('psTwoErrors')
        assert.strict.deepStrictEqual(o.kills.map((k) => k[0]).sort((a, b) => a - b), [100, 101, 102, 103, 104])
        assert.strict.deepStrictEqual([o.s, o.v.includes('EACCES'), o.v.includes('EPERM')], ['reject', true, false], o.v)
    })

    it(`should keep signalling the rest when one fails, ignore ESRCH, and reject with the first other error`, function() {
        //規格②③: 103拋EPERM、102拋ESRCH(已不存在) -> 其餘照送, 最後以EPERM reject
        let o = runCase('psTreeErrs')
        assert.strict.deepStrictEqual(o.kills.map((k) => k[0]).sort((a, b) => a - b), [100, 101, 102, 103, 104])
        assert.strict.deepStrictEqual(o.s, 'reject')
        assert.strict.deepStrictEqual(o.v.startsWith('pid[100] kill failed: '), true, o.v)
        assert.strict.deepStrictEqual(o.v.includes('EPERM'), true, o.v)
        //規格②: 全部皆已不存在 -> resolve(同修前tree-kill對ESRCH之處置)
        let g = runCase('psTreeGone')
        assert.strict.deepStrictEqual([g.s, g.v], ['resolve', 'pid[100] killed'])
    })

    it(`should not loop on a cyclic or self-parented ps listing`, function() {
        //規格①之防禦: 100與101互為父子、102自為其父 -> 只發101與100各一次
        let o = runCase('psCycle')
        assert.strict.deepStrictEqual([o.s, o.kills.map((k) => k[0])], ['resolve', [101, 100]])
    })

})
