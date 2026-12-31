import assert from 'assert'
import fs from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { runChildCase } from './tools/runChildCase.mjs'
import parseNumOpt from '../src/_numOpt.mjs'
import execCli from '../src/execCli.mjs'
import execCliJsonFile from '../src/execCliJsonFile.mjs'
import execCliCore from '../src/execCliCore.mjs'
import execProcess from '../src/execProcess.mjs'
import execProcessKillPid from '../src/execProcessKillPid.mjs'
import execProcessPortPids from '../src/execProcessPortPids.mjs'


//execOwnOpt.test.mjs: 第1176項(dspec V4, R-EXEC-OWNOPT-01) opt只讀自有屬性
//  規格: execCli、execCliSession、execCliJsonRpc、execCliJsonFile、execCliCore(buildSpawnArgs)、execProcess、execProcessKillPid、execProcessList、execProcessPortPids(後三者含opt.useSync之同步模式, 列名以UseSync結尾)
//        之opt只讀自有屬性, 不經原型鏈: 於(子行程內之)Object.prototype汙染各鍵後, 每個鍵之結果須與未汙染相同; 非一般物件(類別實例等)視為未給; 未知鍵之getter不被呼叫
//  兩種證據(見test/tools/ownOptRunner.mjs之檔頭):
//    behavior: 該鍵之毒值若被讀取即改變結果(逾時、錯誤、回調被呼叫、輸出不同), 比對clean與dirty兩次之摘要(結果、回調紀錄、警告紀錄)逐位相同
//    spy: 於Object.prototype設存取器(回傳undefined, 不改變行為)記錄被非node內建程式碼讀取之鍵, 須為0筆; 用於毒值不可行之鍵(如timeout與node之spawn選項同名)與只在特定路徑才讀之鍵
//  汙染一律在子行程內(不動mocha行程); 子行程之工作目錄為夾具資料夾(其內寫出腳本與結果檔, 測完刪除)


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'execOwnOpt')
let runner = join(__dirname, 'tools', 'ownOptRunner.mjs')

//DOC, 各函數JSDoc所列之opt鍵(規格全集; 每個鍵須被behavior或spy涵蓋, 否則涵蓋案失敗)
let DOC = {
    execCli: ['cwd', 'input', 'env', 'validate', 'onStdout', 'onStderr', 'timeoutMs', 'maxBuffer', 'exitGraceMs', 'keepFailOutput', 'failOnTruncated', 'maxRetries', 'retryDelayMs', 'stopRetryIf', 'beforeRetry', 'onTrace', 'debug', 'funLog'],
    execCliSession: ['cwd', 'env', 'timeoutMs', 'exitGraceMs', 'killWaitMs', 'stderrKeep', 'debug', 'funLog', 'onLine', 'onStdout', 'onStderr', 'onExit', 'onTrace'],
    execCliJsonRpc: ['timeoutMs', 'cwd', 'env', 'exitGraceMs', 'debug', 'funLog', 'jsonrpc', 'continueOnError', 'onNotify', 'onServerRequest', 'onStderr', 'onTrace'],
    execCliJsonFile: ['script', 'outputPath', 'args', 'exe', 'onProgress', 'progressPrefix', 'onTrace', 'timeoutMs', 'cwd', 'maxRetries', 'retryDelayMs', 'env', 'validate', 'stopRetryIf', 'beforeRetry', 'debug', 'funLog'],
    buildSpawnArgs: ['cwd', 'env'],
    execProcess: ['mode', 'cbStdout', 'cbStderr', 'codeCmd', 'useChcp', 'timeout', 'cwd', 'env', 'onTrace', 'debug', 'funLog'],
    execProcessKillPid: ['returnDetail', 'startMs', 'timeout', 'onTrace', 'debug', 'funLog'],
    execProcessKillPidUseSync: ['returnDetail', 'startMs', 'timeout', 'onTrace', 'debug', 'funLog'],
    execProcessPortPids: ['timeout', 'useBoth', 'returnDetail', 'platform', 'exec', 'onTrace', 'debug', 'funLog'],
    execProcessPortPidsUseSync: ['timeout', 'useBoth', 'returnDetail', 'platform', 'exec', 'onTrace', 'debug', 'funLog'],
    execProcessList: ['timeout', 'platform', 'exec', 'onTrace', 'debug', 'funLog'],
    execProcessListUseSync: ['timeout', 'platform', 'exec', 'onTrace', 'debug', 'funLog'],
}

//只以spy涵蓋之鍵(毒值不可行或只在特定路徑才讀, 理由見ownOptRunner.mjs): 以此表釘住, 日後若補了behavior列須自表中移除
let SPY_ONLY = {
    execCliJsonRpc: ['env', 'exitGraceMs'],
    buildSpawnArgs: ['cwd', 'env'],
    execProcess: ['useChcp', 'timeout'],
    execProcessKillPid: ['timeout'],
    execProcessKillPidUseSync: ['timeout'],
    execProcessPortPids: ['exec'],
    execProcessPortPidsUseSync: ['exec'],
    execProcessList: ['exec'],
    execProcessListUseSync: ['exec'],
}

//SPY_PORT, 查詢監聽者而子指令之輸出為空: Windows(netstat與PowerShell)之空輸出為查詢失敗, 其他平台(lsof)之空輸出為沒有監聽者(成功)
let SPY_PORT = process.platform === 'win32' ? { 'all-but-exec': /^port\[8080\] listener query failed: / } : {}

//SPY_ERR, spy情境預期之失敗(被測函數之拒絕或失敗物件之訊息); 未列之情境須不拋錯
let SPY_ERR = {
    execCliJsonFile: { all: /^invalid opt\.script: must be a non-empty string$/ }, //script未給: 回報缺漏之失敗, 讀取在檢查之前
    execProcessPortPids: { //非同步模式以字串拒絕
        ...SPY_PORT,
        'exec': /^invalid port: must be an integer from 1 to 65535$/,
    },
    execProcessPortPidsUseSync: { //同步模式拋Error
        ...SPY_PORT,
        'exec': /^invalid port: must be an integer from 1 to 65535$/,
    },
}


describe(`opt只讀自有屬性(第1176項, dspec V4, R-EXEC-OWNOPT-01)`, function() {

    this.timeout(300000)

    before(function() {
        fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(fdFix, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    it(`should detect reads through the prototype chain by non-node code and ignore the reads of node itself (self-test of the spy)`, function() {
        //spy之自驗: 正例(本檔函數讀被偵測之鍵須被記錄), 負例(node之spawn讀同名選項timeout不記)
        let { r } = runChildCase(runner, 'spySelf', { cwd: fdFix })
        assert.strict.deepStrictEqual(r.hits, ['zzSpyKey'])
    })

    for (let [fn, keys] of Object.entries(DOC)) {

        describe(fn, function() {

            let res = null

            before(function() {
                let out = runChildCase(runner, fn, { cwd: fdFix, timeout: 240000 })
                res = out.r
            })

            //spy列之讀取紀錄(依鍵)
            let hitsOf = (key) => {
                let all = []
                for (let row of Object.values(res.spies)) {
                    if (row.keys.includes(key)) {
                        all.push(...row.hits.filter((h) => h.startsWith(`${key} <- `)))
                    }
                }
                return all
            }
            let spied = (key) => Object.values(res.spies).some((row) => row.keys.includes(key))

            it(`should cover every documented opt key by a behavior row or a spy, and only the pinned keys by the spy alone`, function() {
                let behaviors = Object.keys(res.behaviors).filter((k) => !k.startsWith('@'))
                let missing = keys.filter((k) => !behaviors.includes(k) && !spied(k))
                assert.strict.deepStrictEqual(missing, [])
                //只以spy涵蓋者, 與釘住之表一致(補了behavior列須自表移除, 不留過時之說明)
                let spyOnly = keys.filter((k) => !behaviors.includes(k))
                assert.strict.deepStrictEqual(spyOnly.sort(), (SPY_ONLY[fn] || []).slice().sort())
                //behavior列之鍵皆為規格所列(防列表與規格脫節)
                assert.strict.deepStrictEqual(behaviors.filter((k) => !keys.includes(k)), [])
            })

            for (let key of keys) {
                it(`should read only the own property for opt.${key}: a polluted Object.prototype.${key} changes nothing`, function() {
                    let b = res.behaviors[key]
                    if (b) {
                        //spec: 每個鍵於Object.prototype被汙染下之結果同未汙染(結果、回調紀錄、警告紀錄逐位相同)
                        assert.strict.deepStrictEqual(b.dirty, b.clean, `${fn}.${key}: the result changed when Object.prototype.${key} was polluted`)
                    }
                    if (spied(key)) {
                        assert.strict.deepStrictEqual(hitsOf(key), [], `${fn}.${key}: read through the prototype chain`)
                    }
                    assert.strict.deepStrictEqual(Boolean(b) || spied(key), true)
                })
            }

            it(`should have run every spy scenario to the expected outcome (an error from the runner itself would make "0 reads" meaningless)`, function() {
                //spy情境之err為被測函數之拒絕(情境刻意不起真實外部指令: 無效埠號、缺script), 以SPY_ERR逐情境明列; 未列者須為null(未拋錯)
                for (let [name, row] of Object.entries(res.spies)) {
                    let want = (SPY_ERR[fn] || {})[name]
                    if (want) {
                        assert.strict.deepStrictEqual(want.test(String(row.err)), true, `${fn} spy ${name}: ${row.err}`)
                    }
                    else {
                        assert.strict.deepStrictEqual(row.err, null, `${fn} spy ${name}: ${row.err}`)
                    }
                }
            })

        })

    }

    describe(`其他V4面向(execCli)`, function() {

        let res = null

        before(function() {
            res = runChildCase(runner, 'execCli', { cwd: fdFix, timeout: 240000 }).r
        })

        it(`should treat a non-plain opt (class instance) as unset: its own timeoutMs is not applied`, function() {
            //spec(V4): 非一般物件(陣列、類別實例、已撤銷之Proxy等)視為未給; 若被讀取則timeoutMs為1而逾時
            let s = res.behaviors['@classInstance'].clean.summary
            assert.strict.deepStrictEqual([s.ok, s.stdout, s.attempts], [true, 'done', 1])
        })

        it(`should not call the getter of an unknown own key (only the declared keys are read)`, function() {
            //spec(V4): 只讀宣告之鍵, 未知鍵之存取器不被呼叫(修前以展開opt讀全部自有可列舉鍵而呼叫之)
            let b = res.behaviors['@unknownGetter'].clean
            assert.strict.deepStrictEqual([b.leak, b.summary.ok], [[], true])
        })

    })

    describe(`opt本身為已撤銷之Proxy(判型即拋錯)時各函數之處置同修前`, function() {

        //revoked, 已撤銷之Proxy(typeof為object, 判型即拋TypeError; 在mocha行程內建立無副作用)
        let revoked = () => {
            let p = Proxy.revocable({}, {})
            p.revoke()
            return p.proxy
        }
        let MSG = 'invalid opt: must be a readable object'

        it(`should report the fixed message for execCliJsonFile (failure object), execProcess and execProcessPortPids (rejection string), and throw it from buildSpawnArgs on win32`, async function() {
            //修前此類函數於讀第一個鍵時即因opt本身不可讀而回報固定訊息(execCli、execCliSession、execCliJsonRpc則依批6裁定③視為未給, 由各自之測試釘住)
            assert.strict.deepStrictEqual(await execCliJsonFile(revoked()), { status: 'error', message: MSG, failReason: 'params' })
            assert.strict.deepStrictEqual(await execProcess('node', ['-v'], revoked()).then(() => 'resolved', (e) => e), MSG)
            assert.strict.deepStrictEqual(await execProcessPortPids(8080, revoked()).then(() => 'resolved', (e) => e), MSG)
            if (process.platform === 'win32') {
                //非Windows於讀opt之前即直接回傳, 不涉及opt
                assert.strict.throws(() => execCliCore.buildSpawnArgs('node', [], revoked()), { message: MSG })
            }
        })

        it(`should treat it as unset for execProcessKillPid (the invalid pid is reported, no kill is attempted)`, async function() {
            //pid無效(字串)於讀opt之後判定, 結果只能來自pid之檢查而非opt: opt不可讀視為未給, 不拋出
            let a = await execProcessKillPid('abc', revoked()).then(() => 'resolved', (e) => e)
            assert.strict.deepStrictEqual(a, 'invalid pid: must be an integer from 1 to 2147483647')
        })

    })

    describe(`opt.debug晚於全部業務鍵且只讀一次(V11, 排程第437項①; getOptReader入口以keys預讀業務鍵)`, function() {

        //recOpt, 各鍵為可列舉之自有存取器並記錄讀取順序; 末尾附debug(true)與funLog(收集警告)
        let recOpt = (pairs) => {
            let order = []
            let warns = []
            let o = {}
            for (let [k, v] of [...pairs, ['debug', true], ['funLog', (msg) => warns.push(msg)]]) {
                Object.defineProperty(o, k, {
                    enumerable: true,
                    configurable: true,
                    get() {
                        order.push(k)
                        return v
                    },
                })
            }
            return { o, order, warns }
        }

        //check, debug恰讀一次、晚於全部業務鍵(funLog除外: 由警告出口讀); 每個業務鍵只讀一次; 只有一則警告且不含值
        let check = (keys, order, warns) => {
            let iDbg = order.indexOf('debug')
            let biz = order.filter((k) => k !== 'debug' && k !== 'funLog')
            assert.strict.deepStrictEqual(order.filter((k) => k === 'debug').length, 1, `debug read count, order=${order.join(',')}`)
            assert.strict.deepStrictEqual(order.slice(0, iDbg).filter((k) => k !== 'funLog').length, biz.length, `business keys after debug, order=${order.join(',')}`)
            assert.strict.deepStrictEqual([...biz].sort(), [...keys].sort(), `each business key read once, order=${order.join(',')}`)
            assert.strict.deepStrictEqual(warns.length, 1, `warns=${JSON.stringify(warns)}`)
            assert.strict.deepStrictEqual(warns.every((m) => !m.includes('SECRET')), true)
        }

        beforeEach(function() {
            parseNumOpt.resetWarned()
        })

        it(`execProcess: an unexpected timeout should read debug once, after every business key`, async function() {
            let keys = ['mode', 'cbStdout', 'cbStderr', 'codeCmd', 'useChcp', 'timeout', 'cwd', 'env', 'useTmpFolder', 'onTrace']
            let { o, order, warns } = recOpt(keys.map((k) => [k, k === 'timeout' ? 'SECRET' : undefined]))
            let r = await execProcess(process.execPath, ['-e', ''], o)
            assert.strict.deepStrictEqual(typeof r, 'string')
            check(keys, order, warns)
        })

        it(`execCli: an unexpected timeoutMs should read debug once, after every business key`, async function() {
            let keys = ['cwd', 'input', 'env', 'validate', 'onStdout', 'onStderr', 'maxRetries', 'retryDelayMs', 'timeoutMs', 'maxBuffer', 'exitGraceMs', 'keepFailOutput', 'failOnTruncated', 'stopRetryIf', 'beforeRetry', 'onTrace']
            let { o, order, warns } = recOpt(keys.map((k) => [k, k === 'timeoutMs' ? 'SECRET' : undefined]))
            let r = await execCli(process.execPath, ['-e', ''], o)
            assert.strict.deepStrictEqual(r.ok, true)
            check(keys, order, warns)
        })

    })

})
