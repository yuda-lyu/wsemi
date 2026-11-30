import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { scanSafeRule, countKinds, countCalls } from './tools/safeRuleScan.mjs'
import { mkRoot, rmRoot, mkErr } from './tools/fsSafeKit.mjs'


//規則: R-FS-ATOMIC-01規則2與R-FS-SAFE-01(sgud/rule/rulebook_fs.md、sgud/rule/rulebook_fssafe.md)——占用類錯誤碼(含資料夾刪除之ENOTEMPTY)、重試間隔、同步等待、暫存檔名、retries之讀取與「判種類＋刪除＋重試」之單一擁有者為src/_fsSafe.mjs, fsWriteTextAtomicCore與fs之Safe系6個Core皆經之(第741項收尾輪; 刪除之2個Core為ws765b); fsWriteTextAtomic之opt.debug(固定詞彙之警告)
let FAMILY = ['fsWriteTextAtomicCore', 'fsCopyFileSafeCore', 'fsRenameFileSafeCore', 'fsCopyFolderSafeCore', 'fsRenameFolderSafeCore', 'fsDeleteFileSafeCore', 'fsDeleteFolderSafeCore']
//FAMILY_KNOWN, 家族內已知之自有站點(檔 → 種類 → 數): fsWriteTextAtomicCore清除自己之暫存檔(單次unlinkSync, R-FS-ATOMIC-01之既有流程, 不屬刪除之重試規則)
let FAMILY_KNOWN = { fsWriteTextAtomicCore: { remove: 1 } }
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
            [`let c = ['ENOTEMPTY']`, 'busy'],
            ['fs.unlinkSync(a)', 'remove'],
            [`fs['rmSync'](a, { recursive: true })`, 'remove'],
            ['let { rmdirSync } = fs', 'remove'],
            ['x.retryBusy(() => fs.rmSync(a), {})', 'remove'],
        ]
        for (let [code, kind] of cases) {
            let ks = scanSafeRule(code).map((r) => r.kind)
            assert.ok(ks.includes(kind), `must find ${kind} in: ${code}`)
        }
        //允許之寫法(經共用重試之rename、取自共用模組之常數)不列
        let allowed = [
            'retryBusy(() => fs.renameSync(a, b), { retries, trace })',
            'retryBusy(function() { fs.renameSync(a, b) }, {})',
            'retryBusy((n) => { fs.unlinkSync(a) }, { codes })',
            `chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'unlinkSync'] })`,
            `import { BUSY_CODES } from './_fsSafe.mjs'; BUSY_CODES.includes(c)`,
            `let code = 'EEXIST'`,
        ]
        for (let code of allowed) {
            assert.deepStrictEqual(scanSafeRule(code), [], code)
        }
    })

    it(`should pin the owner's sites in src/_fsSafe.mjs (known positive: Atomics 1, busy codes 4 incl. ENOTEMPTY, '.tmp' name 1, iseint 2 incl. import; no delete outside retryBusy)`, function() {
        let c = countKinds(scanSafeRule(src(OWNER)))
        assert.deepStrictEqual(c, { atomics: 1, busy: 4, tmp: 1, iseint: 2 }) //各種類恰此數: 新增或消失皆紅(刪除只在removeEntry之retryBusy內)
    })

    it(`should find no own retry or delete rule in the ${FAMILY.length} family Cores (no Atomics, busy codes, '.tmp' names, iseint, nor renameSync/unlinkSync/rmSync/rmdirSync outside retryBusy), except the pinned known sites`, function() {
        let scanned = 0
        for (let n of FAMILY) {
            let c = countKinds(scanSafeRule(src(n)))
            scanned++
            assert.deepStrictEqual(c, FAMILY_KNOWN[n] || {}, `${n}: ${JSON.stringify(c)}`)
        }
        assert.strictEqual(scanned, 7) //掃描範圍: 7檔(範圍壞了即紅)
    })

    it(`should import the shared retry from _fsSafe in every family Core (retryBusy, commitFolder or deleteSafe; retries via readRetries or readSafeOpt, or inside deleteSafe)`, function() {
        for (let n of FAMILY) {
            let code = src(n)
            let m = /import \{([^}]*)\} from '\.\/_fsSafe\.mjs'/.exec(code)
            assert.ok(m, `${n} must import from ./_fsSafe.mjs`)
            let names = m[1].split(',').map((s) => s.trim())
            if (names.includes('deleteSafe')) {
                assert.deepStrictEqual(names, ['deleteSafe'], `${n}: the delete Cores delegate entirely to deleteSafe`)
                continue
            }
            assert.ok(names.includes('retryBusy') || names.includes('commitFolder'), `${n}: retryBusy or commitFolder`)
            assert.ok(names.includes('readRetries') || names.includes('readSafeOpt'), `${n}: readRetries or readSafeOpt`)
        }
    })

    it(`should route every delete of the Safe family (delete Cores and removeOwned) through removeEntry, and rmTree only from _fsLink (R-FS-REALDIR-01)`, function() {
        let owner = src(OWNER)
        //removeOwned與deleteSafe皆呼叫removeEntry; removeEntry內之資料夾刪除經rmTree
        let fnBody = (name) => {
            let i = owner.indexOf(`function ${name}(`)
            assert.ok(i >= 0, name)
            let j = owner.indexOf('\n}\n', i)
            return owner.slice(i, j)
        }
        assert.ok(/removeEntry\(/.test(fnBody('removeOwned')), 'removeOwned must call removeEntry')
        assert.ok(/removeEntry\(/.test(fnBody('deleteSafe')), 'deleteSafe must call removeEntry')
        assert.ok(/rmTree\(/.test(fnBody('removeEntry')), 'removeEntry must call rmTree for folders')
        assert.ok(!/^import [^\n]*fsDelete(File|Folder)Core/m.test(owner), '_fsSafe must not delete through the non-Safe Cores')
        //rmTree之單一實作: 只在_fsLink定義, fsCleanFolderCore與_fsSafe皆匯入之
        let defs = fs.readdirSync('./src').filter((f) => f.endsWith('.mjs') && /function rmTree\(/.test(fs.readFileSync(path.join('./src', f), 'utf8')))
        assert.deepStrictEqual(defs, ['_fsLink.mjs'])
        assert.ok(/import \{[^}]*\brmTree\b[^}]*\} from '\.\/_fsLink\.mjs'/.test(src('fsCleanFolderCore')))
    })

})


describe(`R-FS-PROTECTED-01之站點全集與非Safe之資料夾刪除經rmTree(ws765c)`, function() {

    let NAMES = ['isProtectedPath', 'isProtectedFilePath']

    it(`scanner self test: countCalls should find direct, member, bracket and renamed-import calls, and ignore strings and comments`, function() {
        let code = [
            `import { isProtectedPath as ip, rmTree } from './_fsLink.mjs'`,
            'ip(a)',
            'x.isProtectedPath(b)',
            `x['isProtectedFilePath'](c)`,
            'isProtectedPath(d)',
            `let s = 'isProtectedPath(e)' //isProtectedPath(f)`,
            '/* isProtectedFilePath(g) */',
        ].join('\n')
        assert.deepStrictEqual(countCalls(code, NAMES), { isProtectedPath: 3, isProtectedFilePath: 1 })
    })

    it(`should pin the call sites of isProtectedPath and isProtectedFilePath in src/ per file (a new or vanished site turns red)`, function() {
        //規則帳本R-FS-PROTECTED-01站點全集: _fsLink(定義內之遞迴2與isProtectedFilePath 1)、_fsSafe(targetKind、deleteSafe)、fsDeleteFolderCore、fsDeleteFileCore(經isProtectedFilePath)、fsCleanFolderCore(ws765c)、fsMergeFilesCore(經isProtectedFilePath: 入口之輸出與切片2、逐片使用處1, ws765d)
        let all = fs.readdirSync('./src').filter((f) => f.endsWith('.mjs'))
        let sites = {}
        let parsed = 0
        for (let f of all) {
            let code = fs.readFileSync(path.join('./src', f), 'utf8')
            if (!code.includes('isProtected')) {
                continue
            }
            parsed++
            let c = countCalls(code, NAMES)
            if (Object.keys(c).length > 0) {
                sites[f] = c
            }
        }
        assert.ok(all.length > 500 && parsed > 0, `scan range: ${all.length} files, parsed ${parsed}`) //範圍壞了即紅(站點之增減由下句判定)
        assert.deepStrictEqual(sites, {
            '_fsLink.mjs': { isProtectedPath: 3 },
            '_fsSafe.mjs': { isProtectedPath: 2, isProtectedFilePath: 1 },
            'fsCleanFolderCore.mjs': { isProtectedPath: 1 },
            'fsDeleteFileCore.mjs': { isProtectedFilePath: 1 },
            'fsDeleteFolderCore.mjs': { isProtectedPath: 1 },
            'fsMergeFilesCore.mjs': { isProtectedFilePath: 3 },
        })
    })

    it(`should delete in fsDeleteFolderCore only through rmTree imported from _fsLink (no own rmSync, rmdirSync or unlinkSync; R-FS-REALDIR-01)`, function() {
        let code = src('fsDeleteFolderCore')
        assert.ok(/import \{[^}]*\brmTree\b[^}]*\} from '\.\/_fsLink\.mjs'/.test(code), 'fsDeleteFolderCore must import rmTree from _fsLink')
        assert.deepStrictEqual(countCalls(code, ['rmTree']), { rmTree: 1 })
        assert.deepStrictEqual(countKinds(scanSafeRule(code)), {}) //無自寫之刪除(remove)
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
