import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { scanSafeRule, countKinds } from './tools/safeRuleScan.mjs'
import { mkRoot, rmRoot, mkErr } from './tools/fsSafeKit.mjs'


//規則: R-FS-ATOMIC-01規則2與R-FS-SAFE-01(sgud/rule/rulebook_fs.md、sgud/rule/rulebook_fssafe.md)——占用類錯誤碼、重試間隔、同步等待、暫存檔名與retries之讀取之單一擁有者為src/_fsSafe.mjs, fsWriteTextAtomicCore與fs之Safe系4個Core皆經之(第741項收尾輪); fsWriteTextAtomic之opt.debug(固定詞彙之警告)
let FAMILY = ['fsWriteTextAtomicCore', 'fsCopyFileSafeCore', 'fsRenameFileSafeCore', 'fsCopyFolderSafeCore', 'fsRenameFolderSafeCore']
let OWNER = '_fsSafe'
let src = (n) => fs.readFileSync(path.resolve('./src', `${n}.mjs`), 'utf8')


describe(`占用類重試規則只有一份(src/_fsSafe.mjs)`, function() {

    it(`scanner self test: should find each known form (Atomics via alias and brackets, busy codes as string and template, '.tmp' names, renameSync outside retryBusy via dot, brackets and destructuring, iseint)`, function() {
        let cases = [
            ['Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)', 'atomics'],
            [`let A = Atomics; A['wait'](x, 0, 0, 5)`, 'atomics'],
            [`let c = ['EPERM']`, 'busy'],
            ['let c = `EBUSY`', 'busy'],
            [`if (code === 'EACCES') {}`, 'busy'],
            ['let t = `$' + '{fp}.$' + '{process.pid}.tmp`', 'tmp'], //樣板字面值之原始碼(以串接寫出, 免被當成本檔之樣板)
            [`let t = fp + '.x.tmp'`, 'tmp'],
            ['fs.renameSync(a, b)', 'rename'],
            [`fs['renameSync'](a, b)`, 'rename'],
            ['let { renameSync } = fs', 'rename'],
            ['x.retryBusy(() => fs.renameSync(a, b), {})', 'rename'],
            ['retryBusy({}, () => fs.renameSync(a, b))', 'rename'],
            ['iseint(v, { min: 0 })', 'iseint'],
        ]
        for (let [code, kind] of cases) {
            let ks = scanSafeRule(code).map((r) => r.kind)
            assert.ok(ks.includes(kind), `must find ${kind} in: ${code}`)
        }
        //允許之寫法(經共用重試之rename、取自共用模組之常數)不列
        let allowed = [
            'retryBusy(() => fs.renameSync(a, b), { retries, trace })',
            'retryBusy(function() { fs.renameSync(a, b) }, {})',
            `import { BUSY_CODES } from './_fsSafe.mjs'; BUSY_CODES.includes(c)`,
            `let code = 'EEXIST'`,
        ]
        for (let code of allowed) {
            assert.deepStrictEqual(scanSafeRule(code), [], code)
        }
    })

    it(`should pin the owner's sites in src/_fsSafe.mjs (known positive: Atomics 1, busy codes 3, '.tmp' name 1, iseint 2 incl. import)`, function() {
        let c = countKinds(scanSafeRule(src(OWNER)))
        assert.deepStrictEqual(c, { atomics: 1, busy: 3, tmp: 1, iseint: 2 }) //各種類恰此數: 新增或消失皆紅
    })

    it(`should find no own retry rule in the ${FAMILY.length} family Cores (no Atomics, busy codes, '.tmp' names, iseint, nor renameSync outside retryBusy)`, function() {
        let scanned = 0
        for (let n of FAMILY) {
            let rs = scanSafeRule(src(n))
            scanned++
            assert.deepStrictEqual(rs, [], `${n}: ${JSON.stringify(rs)}`)
        }
        assert.strictEqual(scanned, 5) //掃描範圍: 5檔(範圍壞了即紅)
    })

    it(`should import the shared retry from _fsSafe in every family Core (retryBusy or commitFolder; retries via readRetries or readSafeOpt)`, function() {
        for (let n of FAMILY) {
            let code = src(n)
            let m = /import \{([^}]*)\} from '\.\/_fsSafe\.mjs'/.exec(code)
            assert.ok(m, `${n} must import from ./_fsSafe.mjs`)
            let names = m[1].split(',').map((s) => s.trim())
            assert.ok(names.includes('retryBusy') || names.includes('commitFolder'), `${n}: retryBusy or commitFolder`)
            assert.ok(names.includes('readRetries') || names.includes('readSafeOpt'), `${n}: readRetries or readSafeOpt`)
        }
    })

})


describe(`fsWriteTextAtomic: opt.debug(固定詞彙之警告)與未給時不變`, function() {

    this.timeout(60000)
    let NAME = 'sharedRule'
    let root = ''
    let nCase = 0
    let fpOf = () => {
        nCase++
        return path.join(root, `c${nCase}`, 'a.txt')
    }

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
        getOptReader.resetWarned()
    })

    //busyFs, 前n次renameSync拋code之fs(其餘照常), 並計數
    let busyFs = (n, code) => {
        let k = { rename: 0 }
        return {
            k,
            fs: {
                ...fs,
                renameSync: (...a) => {
                    k.rename++
                    if (k.rename <= n) {
                        throw mkErr(code)
                    }
                    return fs.renameSync(...a)
                },
            },
        }
    }

    it(`should warn once through opt.funLog with fixed wording for unexpected retries and fallbackOverwrite, without the input value (K3、K9)`, function() {
        getOptReader.resetWarned()
        let logs = []
        let o = { retries: 'SECRET-123', fallbackOverwrite: 'SECRET-456', debug: true, funLog: (msg, info) => logs.push([msg, info.key]) }
        let r1 = fsWriteTextAtomic(fpOf(), 'x', o)
        let r2 = fsWriteTextAtomic(fpOf(), 'y', o) //同一行程同鍵只警告一次
        assert.ok(r1.success && r2.success)
        assert.deepStrictEqual(logs, [
            ['[wsemi fsWriteTextAtomic] invalid opt.retries: must be a non-negative integer, using default 3', 'retries'],
            ['[wsemi fsWriteTextAtomic] invalid opt.fallbackOverwrite: must be a boolean, using default false', 'fallbackOverwrite'],
        ])
        assert.ok(!JSON.stringify(logs).includes('SECRET')) //不含輸入值
    })

    it(`should warn through the Core as well (opt.debug read by getOptReader) and not for valid values`, function() {
        getOptReader.resetWarned()
        let logs = []
        let fp = fpOf()
        fsWriteTextAtomicCore(fp, 'x', { fs, retries: 2, fallbackOverwrite: true, debug: true, funLog: (msg) => logs.push(msg) })
        assert.deepStrictEqual(logs, []) //合格之值不警告
        fsWriteTextAtomicCore(fp, 'x', { fs, retries: -1, debug: true, funLog: (msg) => logs.push(msg) })
        assert.deepStrictEqual(logs, ['[wsemi fsWriteTextAtomic] invalid opt.retries: must be a non-negative integer, using default 3'])
    })

    it(`should not warn and behave the same when opt.debug is not exactly true (undefined, false, 'true', 1; console.warn untouched)`, function() {
        let warned = 0
        let orig = console.warn
        console.warn = () => {
            warned++
        }
        try {
            for (let debug of [undefined, false, 'true', 1]) {
                getOptReader.resetWarned()
                let logs = []
                let b = busyFs(10, 'EBUSY')
                let r = fsWriteTextAtomicCore(fpOf(), 'x', { fs: b.fs, retries: 'x', debug, funLog: (msg) => logs.push(msg) })
                assert.strictEqual(r.error.code, 'EBUSY')
                assert.strictEqual(b.k.rename, 4) //非預期之retries取預設3: 嘗試4次
                assert.deepStrictEqual(logs, [], `debug=${String(debug)}`)
            }
        }
        finally {
            console.warn = orig
        }
        assert.strictEqual(warned, 0)
    })

    it(`should treat a throwing opt.debug or opt.funLog getter as not given, while a throwing retries getter still returns { error } (既有契約)`, function() {
        getOptReader.resetWarned()
        let throwing = (o, key) => Object.defineProperty(o, key, {
            enumerable: true,
            get() {
                throw new Error(`${key} getter`)
            },
        })
        let o1 = throwing({ fs, retries: 'x' }, 'debug')
        assert.ok(fsWriteTextAtomicCore(fpOf(), 'x', o1).success)
        let o2 = throwing({ fs, retries: 'x', debug: true }, 'funLog')
        let orig = console.warn
        let warned = []
        console.warn = (m) => warned.push(m)
        try {
            assert.ok(fsWriteTextAtomicCore(fpOf(), 'x', o2).success)
        }
        finally {
            console.warn = orig
        }
        assert.deepStrictEqual(warned, ['[wsemi fsWriteTextAtomic] invalid opt.retries: must be a non-negative integer, using default 3']) //funLog取不到時用console.warn
        let o3 = throwing({ fs }, 'retries')
        let r3 = fsWriteTextAtomicCore(fpOf(), 'x', o3)
        assert.ok(r3.error && r3.success === undefined)
    })

    it(`should keep the event shape of fsWriteTextAtomicCore without a step field (retryBusy without step)`, function() {
        let evs = []
        let b = busyFs(1, 'EPERM')
        let r = fsWriteTextAtomicCore(fpOf(), 'x', { fs: b.fs, onTrace: (e) => evs.push(e) })
        assert.ok(r.success)
        assert.deepStrictEqual(evs.map((e) => ({ ...e })), [
            { type: 'attempt', n: 1 },
            { type: 'retry', n: 2, ms: 50, code: 'EPERM' },
            { type: 'attempt', n: 2 },
            { type: 'done', ok: true, reason: 'renamed' },
        ])
        assert.ok(evs.every((e) => !Object.prototype.hasOwnProperty.call(e, 'step')))
    })

})
