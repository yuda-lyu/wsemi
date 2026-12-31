import assert from 'assert'
import fs from 'fs'
import path from 'path'
import getOptReader from '../src/getOptReader.mjs'
import execOptRead, { execOptChk } from '../src/_execOptRead.mjs'
import execCli from '../src/execCli.mjs'
import execCliCore from '../src/execCliCore.mjs'
import execCliSession from '../src/execCliSession.mjs'
import execCliJsonRpc from '../src/execCliJsonRpc.mjs'
import execCliJsonFile from '../src/execCliJsonFile.mjs'
import execProcess from '../src/execProcess.mjs'
import execProcessPortPids from '../src/execProcessPortPids.mjs'
import execProcessList from '../src/execProcessList.mjs'
import execProcessKillPid from '../src/execProcessKillPid.mjs'
import { resetWarned } from './tools/numOptKit.mjs'
import { ok } from './tools/procListKit.mjs'


//execOptRead.test.mjs: src/_execOptRead.mjs(外部程序函數共用之opt讀取薄包裝, R-EXEC-OWNOPT-01)之單元測試
//  規格: 內部模組只包一層getOptReader之rd.status與rd.read(讀取之單一實作仍在getOptReader), 於不可讀時一律拋出固定訊息
//        'invalid opt: must be a readable object'(dspec V19、V20: 不含getter所拋之文字), 由各函數既有之try以其原有失敗形狀回報
//    execOptRead(rd, key): 該鍵之getter拋錯(取描述子或讀值失敗)時拋出; 未給、非一般物件之opt回undefined; 各鍵各自判定
//    execOptChk(rd): opt本身不可讀(已撤銷之Proxy、getPrototypeOf陷阱拋錯)時拋出, 其餘(未給、陣列、類別實例)不拋
//  診斷用之opt.debug、opt.funLog不經本模組: 各函數直接取rd.debug、rd.funLog, 不可讀者視為未給(照常執行); 本檔以真實呼叫鎖定全家族一致
//  各函數對上列兩個函數之接線與回報形狀由test/execOwnOpt.test.mjs與各函數之測試鎖定; 本檔鎖定模組本身之訊息與條件(mutcheck存活者之補案)


let MSG = 'invalid opt: must be a readable object'

//badGetter, 於o上設一個可列舉之自有存取器, 讀取時拋出含SECRET之錯誤(用以驗訊息不含getter所拋之文字)
let badGetter = (o, k) => {
    Object.defineProperty(o, k, {
        enumerable: true,
        configurable: true,
        get() {
            throw new Error('SECRET-getter')
        },
    })
    return o
}

//expectFixedMsg, 斷言fun拋出Error且訊息恰為固定訊息(不含getter所拋之文字)
let expectFixedMsg = (fun) => {
    let err = null
    try {
        fun()
    }
    catch (e) {
        err = e
    }
    assert.strict.deepStrictEqual(err instanceof Error, true)
    assert.strict.deepStrictEqual(err.message, MSG)
    assert.strict.deepStrictEqual(err.message.includes('SECRET'), false)
}

//revoked, 已撤銷之Proxy
let revoked = () => {
    let p = Proxy.revocable({}, {})
    p.revoke()
    return p.proxy
}


describe(`execOptRead(_execOptRead.mjs, R-EXEC-OWNOPT-01)`, function() {

    describe(`execOptRead`, function() {

        it(`should return the own value of a key and undefined for a key that is not given`, function() {
            let f = () => 1
            let rd = getOptReader('test execOptRead', { n: 12, f })
            assert.strict.deepStrictEqual(execOptRead(rd, 'n'), 12)
            assert.strict.deepStrictEqual(execOptRead(rd, 'f'), f)
            assert.strict.deepStrictEqual(execOptRead(rd, 'absent'), undefined)
        })

        it(`should throw the fixed message (without the text thrown by the getter) when the getter of the key throws`, function() {
            let rd = getOptReader('test execOptRead', badGetter({}, 'k'))
            expectFixedMsg(() => execOptRead(rd, 'k'))
        })

        it(`should judge each key by itself: an unreadable key does not make the other keys unreadable`, function() {
            let rd = getOptReader('test execOptRead', badGetter({ ok: 5 }, 'bad'))
            assert.strict.deepStrictEqual(execOptRead(rd, 'ok'), 5)
            expectFixedMsg(() => execOptRead(rd, 'bad'))
            assert.strict.deepStrictEqual(execOptRead(rd, 'ok'), 5)
        })

        it(`should return undefined (not throw) when opt is not given or not a plain object`, function() {
            class A {
                constructor() {
                    this.k = 1
                }
            }
            for (let opt of [undefined, null, 'str', 12, [1, 2], new A(), revoked()]) {
                let rd = getOptReader('test execOptRead', opt)
                assert.strict.deepStrictEqual(execOptRead(rd, 'k'), undefined)
            }
        })

    })

    describe(`外部程序函數對getter拋錯之opt.debug、opt.funLog處置一致: 視為未給, 照常執行(R-EXEC-OWNOPT-01規則4; dspec: 讀不出者取預設)`, function() {

        //各函數以同一份輸入呼叫, 各帶一個非預期之逾時值(使debug為true時恰有一則警告); 不真的殺程序(pid無效, 於任何殺程序之動作前即拒絕), 查詢類以注入之exec代替系統指令
        let SC = 'process.stdout.write("RAN")'
        let fdTmp = path.resolve('./test/_tmp/execOptRead') //夾具(子行程腳本與結果檔), after刪除
        before(function() {
            fs.mkdirSync(fdTmp, { recursive: true })
            fs.writeFileSync(path.join(fdTmp, 'w.js'), 'require("fs").writeFileSync(process.argv[2], JSON.stringify({ r: "RAN" }))')
            fs.writeFileSync(path.join(fdTmp, 'rpc.js'), 'require("readline").createInterface({ input: process.stdin }).on("line", (l) => { let m = JSON.parse(l); process.stdout.write(JSON.stringify({ id: m.id, result: "RAN" }) + String.fromCharCode(10)) })')
        })
        after(function() {
            fs.rmSync(fdTmp, { recursive: true, force: true })
        })

        let fns = {
            execCli: async (opt) => {
                let r = await execCli(process.execPath, ['-e', SC], opt)
                return [r.ok, r.stdout, r.error, r.failReason]
            },
            execCliSession: async (opt) => {
                let out = ''
                opt.onStdout = (t) => {
                    out += t
                }
                let r = await execCliSession(process.execPath, ['-e', SC], opt).stop()
                return [r.code, out, r.error]
            },
            execCliJsonRpc: async (opt) => {
                let r = await execCliJsonRpc(process.execPath, [path.join(fdTmp, 'rpc.js')], [{ method: 'm' }], opt)
                return [r.ok, r.results.m, r.error, r.errorType]
            },
            execCliJsonFile: async (opt) => {
                opt.script = path.join(fdTmp, 'w.js')
                opt.outputPath = path.join(fdTmp, 'out.json')
                opt.exe = process.execPath
                return await execCliJsonFile(opt)
            },
            execProcess: async (opt) => await execProcess(process.execPath, ['-e', SC], opt),
            execProcessPortPids: async (opt) => {
                opt.platform = 'linux'
                opt.exec = async () => ok('42\n')
                return await execProcessPortPids(8080, opt)
            },
            execProcessList: async (opt) => {
                opt.platform = 'linux'
                opt.exec = () => ok('  9     1   100 0:01 Mon Jan  5 01:02:03 2026 x\n')
                return (await execProcessList(opt)).map((v) => [v.pid, v.name])
            },
            execProcessKillPid: async (opt) => await execProcessKillPid('abc', opt).then(() => 'resolved', (msg) => msg),
            buildSpawnArgs: (opt) => { //execCliCore之建置函數不宣告debug, 不受其影響(無警告)
                let r = execCliCore.buildSpawnArgs(process.execPath, ['-e', SC], opt)
                return JSON.parse(JSON.stringify(r))
            },
        }
        let wants = {
            execCli: [true, 'RAN', '', undefined],
            execCliSession: [0, 'RAN', ''],
            execCliJsonRpc: [true, 'RAN', '', ''],
            execCliJsonFile: { r: 'RAN' },
            execProcess: 'RAN',
            execProcessPortPids: [42],
            execProcessList: [[9, 'x']],
            execProcessKillPid: 'invalid pid: must be an integer from 1 to 2147483647',
        }

        //call, 以一份opt呼叫, 回{ r: 結果, cons: 經console.warn之訊息 }; 先重設警告去重表(同一警告每行程只輸出一次)
        let call = async (name, opt) => {
            resetWarned()
            let cons = []
            let ow = console.warn
            console.warn = (msg) => {
                cons.push(msg)
            }
            try {
                return { r: await fns[name](opt), cons }
            }
            finally {
                console.warn = ow
            }
        }
        let mk = (o = {}) => ({ timeoutMs: 'abc-x', timeout: 'abc-x', ...o })

        for (let name of Object.keys(fns)) {

            it(`${name}: an opt.debug whose getter throws should give the same result as no opt.debug, without a warning`, async function() {
                let logs = []
                let funLog = (msg) => {
                    logs.push(msg)
                }
                let c0 = await call(name, mk({ funLog }))
                let c1 = await call(name, badGetter(mk({ funLog }), 'debug'))
                assert.strict.deepStrictEqual(c1, c0)
                if (wants[name] !== undefined) {
                    assert.strict.deepStrictEqual(c1.r, wants[name])
                }
                assert.strict.deepStrictEqual([logs, c1.cons], [[], []])
            })

            it(`${name}: an opt.funLog whose getter throws should give the same result and the same warnings as no opt.funLog, whatever opt.debug is`, async function() {
                //debug之四種形態: 未給、false、true、getter拋錯; funLog只於debug為true時讀(恰一次), 其時同未給: 警告改經console.warn輸出
                let dbgs = {
                    absent: () => mk(),
                    false: () => mk({ debug: false }),
                    true: () => mk({ debug: true }),
                    throws: () => badGetter(mk(), 'debug'),
                }
                for (let k of Object.keys(dbgs)) {
                    let reads = 0
                    let o = dbgs[k]()
                    Object.defineProperty(o, 'funLog', {
                        enumerable: true,
                        configurable: true,
                        get() {
                            reads++
                            throw new Error('SECRET-getter')
                        },
                    })
                    let c0 = await call(name, dbgs[k]())
                    let c1 = await call(name, o)
                    assert.strict.deepStrictEqual(c1, c0, k)
                    if (wants[name] !== undefined) {
                        assert.strict.deepStrictEqual(c1.r, wants[name], k)
                    }
                    //buildSpawnArgs於非Windows原樣回傳檔案與參數, 不讀opt
                    let nRead = k === 'true' && (name !== 'buildSpawnArgs' || process.platform === 'win32') ? 1 : 0
                    assert.strict.deepStrictEqual(reads, nRead, k)
                    let nWarn = k === 'true' && name !== 'buildSpawnArgs' ? 1 : 0
                    assert.strict.deepStrictEqual([c1.cons.length, c1.cons.every((m) => /invalid opt\.timeout/.test(m) && !/SECRET|abc-x/.test(m))], [nWarn, true], `${k}: ${JSON.stringify(c1.cons)}`)
                }
            })

        }

        it(`should still report an unreadable business key as before: only opt.debug and opt.funLog are taken as not given`, async function() {
            //對照: 業務鍵(cwd)之getter拋錯, execCli、execCliJsonFile仍以固定訊息回報(未啟動子進程)
            let r = await execCli(process.execPath, ['-e', SC], badGetter({ debug: true }, 'cwd'))
            assert.strict.deepStrictEqual([r.ok, r.stdout, r.error, r.failReason], [false, '', MSG, 'params'])
            let fp = path.join(fdTmp, 'biz.json')
            let j = await execCliJsonFile(badGetter({ script: path.join(fdTmp, 'w.js'), outputPath: fp, exe: process.execPath }, 'cwd'))
            assert.strict.deepStrictEqual([j, fs.existsSync(fp)], [{ status: 'error', message: MSG, failReason: 'params' }, false])
        })

    })

    describe(`execOptChk`, function() {

        it(`should throw the fixed message when opt itself is unreadable (revoked Proxy, getPrototypeOf trap that throws)`, function() {
            expectFixedMsg(() => execOptChk(getOptReader('test execOptChk', revoked())))
            let px = new Proxy({}, {
                getPrototypeOf() {
                    throw new Error('SECRET-trap')
                },
            })
            expectFixedMsg(() => execOptChk(getOptReader('test execOptChk', px)))
        })

        it(`should not throw when opt is not given, is not a plain object, or is a plain object (even one with an unreadable key)`, function() {
            class A {
                constructor() {
                    this.k = 1
                }
            }
            for (let opt of [undefined, null, 'str', 12, [1, 2], new A(), {}, { k: 1 }, badGetter({}, 'k')]) {
                execOptChk(getOptReader('test execOptChk', opt))
            }
        })

    })

})
