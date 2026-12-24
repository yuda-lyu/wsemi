import assert from 'assert'
import execProcessPortPids from '../src/execProcessPortPids.mjs'
import kit from '../src/_execPortPids.mjs'
import { ok, err, THROW, NS, PS, fakeExec, fakeExecAsync, CASES } from './tools/portPidsKit.mjs'


//排程第816項(ws835): opt.returnDetail
//規格(JSDoc opt.returnDetail): ①為true時查詢之結果(成功或失敗)一律回傳(非同步版resolve)物件{ ok, src, pids, msg, sources }; ②ok、src、msg同未給本鍵時之判定(useBoth時PowerShell失敗仍為false);
//  ③sources為依執行順序之各資料來源明細{ src, ok, reason, code, errorCode, pids }, 該來源失敗之pids為null, errorCode為reason為'error'時之錯誤碼字串, 其餘為null; ④可區分「全部來源皆失敗」(sources之ok皆為false)與「查到0個」(ok為true且pids為空陣列),
//  並於整體失敗時取得已成功之來源所查得之PID; ⑤埠號不合法與opt不可讀仍為原通道(非同步reject、同步拋Error); ⑥非布林視為false(原回傳形式)
describe(`execProcessPortPids returnDetail(排程第816項)`, function() {

    //settled, 取得結果: { ok, v }
    let settled = (pm) => pm.then((v) => ({ ok: true, v }), (v) => ({ ok: false, v }))

    //syncOf, 同步模式之結果, 拋錯者回傳{ thrown: 訊息 }
    let syncOf = (port, opt) => {
        try {
            return execProcessPortPids(port, { ...opt, useSync: true })
        }
        catch (e) {
            return { thrown: e.message }
        }
    }

    //兩種模式各跑一次: 回傳{ a, s }之結果(非同步模式為settled形)
    let both = async (port, opt, outs) => {
        let a = await settled(execProcessPortPids(port, { ...opt, exec: fakeExecAsync(outs, []) }))
        let s = syncOf(port, { ...opt, exec: fakeExec(outs, []) })
        return { a, s }
    }

    it(`should give the PIDs netstat already found when useBoth and PowerShell times out (overall still a failure)`, async function() {
        //規格②③④: 整體失敗(ok false、msg同reject訊息), netstat來源之pids為[1111], powershell來源為timeout且pids為null
        let outs = { netstat: ok(NS.v4), powershell: err('ETIMEDOUT') }
        let { a, s } = await both(8080, { platform: 'win32', useBoth: true, returnDetail: true }, outs)
        for (let d of [a.v, s]) {
            assert.strict.deepStrictEqual(d.ok, false)
            assert.strict.deepStrictEqual([d.src, d.pids], [null, null])
            assert.strict.deepStrictEqual(/^port\[8080\] listener query failed: netstat found 1, powershell timeout\[\d+ms\]$/.test(d.msg), true, d.msg)
            assert.strict.deepStrictEqual(d.sources, [
                { src: 'netstat', ok: true, reason: 'ok', code: 0, errorCode: null, pids: [1111] },
                { src: 'powershell', ok: false, reason: 'timeout', code: null, errorCode: null, pids: null },
            ])
        }
        //非同步版於查詢失敗亦resolve(規格①)
        assert.strict.deepStrictEqual(a.ok, true)
        //msg與未給returnDetail時之reject訊息相同(規格②)
        let r0 = await settled(execProcessPortPids(8080, { platform: 'win32', useBoth: true, exec: fakeExecAsync(outs, []) }))
        assert.strict.deepStrictEqual([r0.ok, r0.v], [false, a.v.msg])
    })

    it(`should distinguish all sources failed from found zero`, async function() {
        //規格④: 全部失敗 -> sources之ok皆false; 查到0個 -> ok true且pids為[], 各來源ok true且pids為[]
        let fail = await both(8080, { platform: 'win32', returnDetail: true }, { netstat: err('ENOENT'), powershell: err('ENOENT') })
        let zero = await both(8080, { platform: 'win32', returnDetail: true }, { netstat: ok(NS.none), powershell: ok(PS.none) })
        for (let d of [fail.a.v, fail.s]) {
            assert.strict.deepStrictEqual([d.ok, d.pids, d.sources.length, d.sources.every((x) => x.ok === false)], [false, null, 2, true])
            assert.strict.deepStrictEqual(d.sources.map((x) => [x.src, x.reason, x.pids]), [['netstat', 'error', null], ['powershell', 'error', null]])
        }
        for (let d of [zero.a.v, zero.s]) {
            assert.strict.deepStrictEqual(d, {
                ok: true,
                src: 'powershell',
                pids: [],
                msg: '',
                sources: [
                    { src: 'netstat', ok: true, reason: 'ok', code: 0, errorCode: null, pids: [] },
                    { src: 'powershell', ok: true, reason: 'ok', code: 0, errorCode: null, pids: [] },
                ],
            })
        }
    })

    it(`should agree with the default return form for every case of the decision table, and list the sources in execution order`, async function() {
        //規格②③: 以同一函數未給returnDetail之結果為對照(成功: pids相同; 失敗: msg同reject訊息與同步模式之拋錯訊息), sources之src依執行順序
        for (let c of CASES) {
            let opt = { platform: c.platform || 'win32', useBoth: c.useBoth }
            let a0 = await settled(execProcessPortPids(8080, { ...opt, exec: fakeExecAsync(c.outs, []) }))
            let s0 = syncOf(8080, { ...opt, exec: fakeExec(c.outs, []) })
            let { a, s } = await both(8080, { ...opt, returnDetail: true }, c.outs)
            assert.strict.deepStrictEqual(a.ok, true, c.name)
            for (let d of [a.v, s]) {
                assert.strict.deepStrictEqual(d.ok, c.pids !== null, c.name)
                assert.strict.deepStrictEqual(d.sources.map((x) => x.src), c.srcs, c.name)
                if (d.ok) {
                    assert.strict.deepStrictEqual([d.pids, d.src, d.msg], [c.pids, c.by, ''], c.name)
                }
                else {
                    assert.strict.deepStrictEqual([d.pids, d.src], [null, null], c.name)
                }
                //各來源明細: ok為true者pids為陣列, 否則為null
                for (let x of d.sources) {
                    assert.strict.deepStrictEqual(x.ok ? Array.isArray(x.pids) : x.pids === null, true, c.name)
                }
            }
            if (c.pids !== null) {
                assert.strict.deepStrictEqual([a0.v, s0], [a.v.pids, s.pids], c.name)
            }
            else {
                assert.strict.deepStrictEqual([a0.ok, a0.v, s0], [false, a.v.msg, { thrown: a.v.msg }], c.name)
                assert.strict.deepStrictEqual(s.msg, a.v.msg, c.name)
            }
        }
    })

    it(`should give each source its own PIDs when both sources succeed with different PIDs (useBoth union)`, async function() {
        //規格③: 兩來源皆成功而PID不同(D19: netstat 1111、PowerShell 2222) -> 各來源之pids為各自查得者(不互換), 整體為聯集; 陣列彼此獨立
        let { a, s } = await both(8080, { platform: 'win32', useBoth: true, returnDetail: true }, { netstat: ok(NS.v4), powershell: ok(PS.v6) })
        for (let d of [a.v, s]) {
            assert.strict.deepStrictEqual([d.ok, d.src, d.pids], [true, 'netstat+powershell', [1111, 2222]])
            assert.strict.deepStrictEqual(d.sources.map((x) => [x.src, x.pids]), [['netstat', [1111]], ['powershell', [2222]]])
            d.sources[0].pids.push(7)
            assert.strict.deepStrictEqual([d.pids, d.sources[1].pids], [[1111, 2222], [2222]])
        }
    })

    it(`should match the result events of onTrace source by source, and leave the event sequence unchanged`, async function() {
        //規格③: sources之src、ok、reason、code、errorCode與觀察回調之result事件逐項相同(count為pids之長度, 失敗為null); 給不給returnDetail, 事件序列相同(以另一通道交叉核對)
        for (let c of CASES) {
            let opt = { platform: c.platform || 'win32', useBoth: c.useBoth }
            for (let [lab, run] of [
                ['async', async (o) => (await settled(execProcessPortPids(8080, { ...o, exec: fakeExecAsync(c.outs, []) }))).v],
                ['sync', async (o) => syncOf(8080, { ...o, exec: fakeExec(c.outs, []) })],
            ]) {
                let ev1 = []
                let ev0 = []
                let d = await run({ ...opt, returnDetail: true, onTrace: (e) => ev1.push({ ...e }) })
                await run({ ...opt, onTrace: (e) => ev0.push({ ...e }) })
                let rs = ev1.filter((e) => e.type === 'result').map((e) => [e.src, e.ok, e.reason, e.code, e.errorCode, e.count])
                assert.strict.deepStrictEqual(d.sources.map((s) => [s.src, s.ok, s.reason, s.code, s.errorCode, s.ok ? s.pids.length : null]), rs, `${c.name} ${lab}`)
                assert.strict.deepStrictEqual(ev1, ev0, `${c.name} ${lab}`)
            }
        }
    })

    it(`should keep the original channel for an unreadable opt even when returnDetail is true`, async function() {
        //規格⑤: opt不可讀(其後之鍵之getter拋錯) -> 非同步reject固定訊息、同步拋同一訊息之Error
        let mk = () => {
            let o = { returnDetail: true, exec: fakeExec({ netstat: ok(NS.v4) }, []) }
            Object.defineProperty(o, 'platform', {
                enumerable: true,
                get() {
                    throw new Error('platform getter boom')
                },
            })
            return o
        }
        let a = await settled(execProcessPortPids(8080, mk()))
        assert.strict.deepStrictEqual(a, { ok: false, v: 'invalid opt: must be a readable object' })
        let s = null
        try {
            execProcessPortPids(8080, Object.defineProperty(mk(), 'useSync', { value: true, enumerable: true }))
        }
        catch (e) {
            s = e.message
        }
        assert.strict.deepStrictEqual(s, 'invalid opt: must be a readable object')
    })

    it(`should keep the original channel for an invalid port and keep the default form when returnDetail is not true`, async function() {
        //規格⑤: 埠號不合法 -> 非同步reject、同步拋Error
        let a = await settled(execProcessPortPids(0, { platform: 'win32', returnDetail: true, exec: fakeExecAsync({}, []) }))
        assert.strict.deepStrictEqual(a, { ok: false, v: 'invalid port: must be an integer from 1 to 65535' })
        assert.strict.deepStrictEqual(syncOf(0, { platform: 'win32', returnDetail: true, exec: fakeExec({}, []) }), { thrown: 'invalid port: must be an integer from 1 to 65535' })
        //規格⑥: 非布林(含字串'true'、1、{})與false皆為原回傳形式
        for (let v of [false, 'true', 1, {}, null, undefined]) {
            let r = await both(8080, { platform: 'win32', returnDetail: v }, { netstat: ok(NS.v4) })
            assert.strict.deepStrictEqual([r.a, r.s], [{ ok: true, v: [1111] }, [1111]], String(v))
            let f = await both(8080, { platform: 'win32', returnDetail: v }, { netstat: ok(NS.none), powershell: err('ENOENT') })
            assert.strict.deepStrictEqual([f.a.ok, typeof f.a.v, f.s], [false, 'string', { thrown: f.a.v }], String(v))
        }
    })

    it(`should return new arrays (the overall pids and each source's pids are separate copies)`, async function() {
        //規格③: 明細之陣列為回傳時之快照, 改動其一不影響其他
        let { a, s } = await both(8080, { platform: 'win32', returnDetail: true }, { netstat: ok(NS.v4) })
        for (let d of [a.v, s]) {
            assert.strict.deepStrictEqual(d.pids !== d.sources[0].pids, true)
            d.pids.push(9)
            assert.strict.deepStrictEqual(d.sources[0].pids, [1111])
        }
    })

    it(`should report the lsof source on other platforms, failure included`, async function() {
        //規格①③: 非Windows之單一來源lsof
        let { a, s } = await both(8080, { platform: 'linux', returnDetail: true }, { lsof: err('ENOENT') })
        for (let d of [a.v, s]) {
            assert.strict.deepStrictEqual([d.ok, d.sources], [false, [{ src: 'lsof', ok: false, reason: 'error', code: null, errorCode: 'ENOENT', pids: null }]])
        }
    })

    //規格(JSDoc): 各來源明細與result事件之errorCode: reason為'error'者為作業系統或node之錯誤碼字串, 取不到錯誤碼者、其餘reason與成功皆為null; 呼叫端以它分辨失敗原因, 不解析msg
    it(`should give the system error code of each source in errorCode only for the reason 'error' (null for every other reason and for success), in both modes and in the result events`, async function() {
        let noCode = { status: null, stdout: '', error: new Error('no code here') }
        let numCode = { status: null, stdout: '', error: Object.assign(new Error('numeric code'), { code: 5 }) }
        let rows = [
            //[說明, netstat之結果, 預期之reason, 預期之errorCode]
            ['cannot start', err('ENOENT'), 'error', 'ENOENT'],
            ['not permitted', err('EACCES'), 'error', 'EACCES'],
            ['output exceeds the limit', err('ENOBUFS'), 'error', 'ENOBUFS'],
            ['error without a code', noCode, 'error', null],
            ['error whose code is not a string', numCode, 'error', null],
            ['timeout', err('ETIMEDOUT'), 'timeout', null],
            ['exit code', ok('', 1), 'code', null],
            ['killed by signal', ok('', null), 'code', null],
            ['unparseable output', ok('garbage'), 'parse', null],
            ['exec throws', THROW, 'exec', null],
            ['success', ok(NS.none), 'ok', null],
        ]
        for (let [name, out, reason, errorCode] of rows) {
            let outs = { netstat: out, powershell: ok(PS.v4) }
            for (let useSync of [false, true]) {
                let label = `${name} useSync=${useSync}`
                let evs = []
                let opt = { platform: 'win32', returnDetail: true, exec: (useSync ? fakeExec : fakeExecAsync)(outs, []), onTrace: (e) => evs.push({ ...e }) }
                let d = useSync ? syncOf(8080, opt) : (await settled(execProcessPortPids(8080, opt))).v
                assert.strict.deepStrictEqual(Object.keys(d.sources[0]), ['src', 'ok', 'reason', 'code', 'errorCode', 'pids'], label)
                assert.strict.deepStrictEqual([d.sources[0].reason, d.sources[0].errorCode], [reason, errorCode], label)
                assert.strict.deepStrictEqual([d.sources[1].ok, d.sources[1].errorCode], [true, null], label)
                let rs = evs.filter((e) => e.type === 'result')
                assert.strict.deepStrictEqual(rs.map((e) => [e.src, e.errorCode]), [['netstat', errorCode], ['powershell', null]], label)
            }
        }
    })

    it(`should give ENOENT for both sources when the system folder does not exist (built-in executors, both modes), with the other fields and the message unchanged`, async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let bak = process.env.SystemRoot
        try {
            process.env.SystemRoot = 'C:\\wsemi-not-exist-sysroot'
            let s = syncOf(8080, { returnDetail: true })
            let a = await settled(execProcessPortPids(8080, { returnDetail: true }))
            let m = syncOf(8080, {})
            for (let d of [s, a.v]) {
                assert.strict.deepStrictEqual([d.ok, d.src, d.pids], [false, null, null]) //失敗不以空陣列表示
                assert.strict.deepStrictEqual(d.sources, [
                    { src: 'netstat', ok: false, reason: 'error', code: null, errorCode: 'ENOENT', pids: null },
                    { src: 'powershell', ok: false, reason: 'error', code: null, errorCode: 'ENOENT', pids: null },
                ])
                assert.strict.ok(/^port\[8080\] listener query failed: netstat error\[ENOENT\].*powershell error\[ENOENT\]/.test(d.msg), d.msg)
            }
            assert.strict.deepStrictEqual(Object.keys(m), ['thrown'])
            assert.strict.ok(/netstat error\[ENOENT\].*powershell error\[ENOENT\]/.test(m.thrown), m.thrown)
        }
        finally {
            process.env.SystemRoot = bak
        }
    })

    it(`should give ENOBUFS when the built-in executors stop an output above the limit, in both modes`, async function() {
        //以內建執行函數跑一個輸出超過上限之node子指令(上限取小值), 只驗錯誤碼之來源
        let big = ['-e', 'process.stdout.write("x".repeat(4096))']
        let mk = (run) => (prog, args, o) => run(process.execPath, big, { ...o, maxBuffer: 1024 })
        let s = syncOf(8080, { platform: 'linux', returnDetail: true, exec: mk(kit.runCmdSync) })
        let a = await settled(execProcessPortPids(8080, { platform: 'linux', returnDetail: true, exec: mk(kit.runCmd) }))
        for (let d of [s, a.v]) {
            assert.strict.deepStrictEqual(d.sources, [{ src: 'lsof', ok: false, reason: 'error', code: null, errorCode: 'ENOBUFS', pids: null }])
        }
    })

})
