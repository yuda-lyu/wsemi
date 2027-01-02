import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import getOptReader from '../src/getOptReader.mjs'
import { isProtectedPath, isProtectedFilePath } from '../src/_fsLink.mjs'
import { scanSafeRule, countKinds, countCalls } from './tools/safeRuleScan.mjs'
import { mkRoot, rmRoot, mkErr } from './tools/fsSafeKit.mjs'


//規則: R-FS-ATOMIC-01規則2與R-FS-SAFE-01(sgud/rule/rulebook_fs.md、sgud/rule/rulebook_fssafe.md)——占用類錯誤碼(含資料夾刪除之ENOTEMPTY)、重試間隔、同步等待、暫存檔名、opt之讀取(readCoreOpt)與「判種類＋刪除＋重試」之單一擁有者為src/_fsSafe.mjs, 原子寫入家族之單一流程_fsWriteAtomic(774b起fsWriteTextAtomic(Core)與fsWriteBufferAtomic(Core)皆經之, R-FS-ATOMIC-02)與fs之Safe系6個Core皆經之(第741項收尾輪; 刪除之2個Core為ws765b); fsWriteTextAtomic之opt.debug(固定詞彙之警告)
let FAMILY = ['_fsWriteAtomic', 'fsCopyFileSafeCore', 'fsRenameFileSafeCore', 'fsCopyFolderSafeCore', 'fsRenameFolderSafeCore', 'fsDeleteFileSafeCore', 'fsDeleteFolderSafeCore']
//FAMILY_KNOWN, 家族內已知之自有站點(檔 → 種類 → 數): 774b起原子寫入之暫存檔亦經_fsSafe之removeOwned清除, 家族內無自有站點
let FAMILY_KNOWN = {}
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
            ['x.busySteps(() => fs.renameSync(a, b), {})', 'rename'],
            ['function* f() { yield * otherSteps(() => fs.renameSync(a, b), {}) }', 'rename'],
            ['retryBusyOther(() => fs.renameSync(a, b), {})', 'rename'],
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
            'function* f() { yield * busySteps(() => { fs.renameSync(a, b) }, { retries, trace }) }',
            'retryBusy((n) => { fs.unlinkSync(a) }, { codes })',
            `chkFsDeps({ fs }, { fs: ['statSync', 'lstatSync', 'unlinkSync'] })`,
            `import { BUSY_CODES } from './_fsSafe.mjs'; BUSY_CODES.includes(c)`,
            `let code = 'EEXIST'`,
        ]
        for (let code of allowed) {
            assert.deepStrictEqual(scanSafeRule(code), [], code)
        }
    })

    it(`should pin the owner's sites in src/_fsSafe.mjs (known positive: busy codes 4 incl. ENOTEMPTY, '.tmp' name 0 here and 1 in src/_tmpName.mjs, the synchronous wait imported from the single owner src/_sleepSync.mjs, Atomics 1 there; retries read by rd.int, no own iseint since 774b; no delete outside retryBusy)`, function() {
        let c = countKinds(scanSafeRule(src(OWNER)))
        assert.deepStrictEqual(c, { busy: 4 }) //各種類恰此數: 新增或消失皆紅(刪除只在removeEntry之retryBusy內); 同步等待(Atomics)自ws1430起由delay之同步模式共用, 單一擁有者移至_sleepSync.mjs(規格〈同步與非同步模式之統一〉S8)
        assert.deepStrictEqual(countKinds(scanSafeRule(src('_tmpName'))), { tmp: 1 }, '_tmpName owns the only temporary name pattern') //R-FS-TMPRULE-01: 產生與辨認出自同一樣板
        assert.ok(/^import sleepSync from '\.\/_sleepSync\.mjs'$/m.test(src(OWNER)), '_fsSafe must import the shared synchronous wait')
        assert.deepStrictEqual(countKinds(scanSafeRule(src('_sleepSync'))), { atomics: 1 }, '_sleepSync owns the only Atomics site')
        assert.ok(/rd\.int\('retries', 3, \{ min: 0 \}, 'a non-negative integer'\)/.test(src(OWNER)), 'readRetries must use rd.int') //774b(原Number(rd(..iseint..)))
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

    it(`should import the shared retry from _fsSafe in every family Core (commitReplaceSteps, commitTmpSteps, commitTmp or deleteSafe; opt via readCoreOpt, or inside deleteSafe)`, function() {
        for (let n of FAMILY) {
            let code = src(n)
            let m = /import \{([^}]*)\} from '\.\/_fsSafe\.mjs'/.exec(code)
            assert.ok(m, `${n} must import from ./_fsSafe.mjs`)
            let names = m[1].split(',').map((s) => s.trim())
            if (names.includes('deleteSafe')) {
                assert.deepStrictEqual(names, ['deleteSafe'], `${n}: the delete Cores delegate entirely to deleteSafe`)
                continue
            }
            //原子寫入家族只有同步模式(commitTmp); 複製與改名4個Core之步驟由兩種模式共用(wl2135b, R-FS-SAFE-01規則21), 其流程須為產生器且只經runWork執行, 不得匯入同步執行者(等待即阻塞)
            assert.ok(names.includes(n === '_fsWriteAtomic' ? 'commitTmp' : 'commitTmpSteps') || names.includes('commitReplaceSteps') || names.includes('busySteps'), `${n}: shared retry`)
            if (n !== '_fsWriteAtomic') {
                assert.deepStrictEqual(names.filter((k) => ['retryBusy', 'commitReplace', 'commitTmp', 'removeOwned', 'removeEntry', 'finish'].includes(k)), [], `${n}: no synchronous runner`)
                assert.ok(/^function\* work\(/m.test(code) && countCalls(code, ['runWork']).runWork === 1, `${n}: steps through runWork`)
            }
            assert.ok(names.includes('readCoreOpt'), `${n}: readCoreOpt`)
        }
    })

    it(`should delegate the 4 atomic-write functions (fsWriteTextAtomic, fsWriteTextAtomicCore, fsWriteBufferAtomic, fsWriteBufferAtomicCore) to the single flow _fsWriteAtomic: no own site of the rules, exactly one fsWriteAtomic call each, fixed { fs, path } in the public ones and null in the Cores (R-FS-ATOMIC-02)`, function() {
        let scanned = 0
        for (let [n, pub] of [['fsWriteTextAtomicCore', false], ['fsWriteBufferAtomicCore', false], ['fsWriteTextAtomic', true], ['fsWriteBufferAtomic', true]]) {
            let code = src(n)
            scanned++
            assert.deepStrictEqual(countKinds(scanSafeRule(code)), {}, n) //無自寫之占用類碼、暫存名、重試、刪除
            assert.ok(/^import fsWriteAtomic, \{ KIND_(TEXT|BUF) \} from '\.\/_fsWriteAtomic\.mjs'/m.test(code), `${n} must import the single flow`)
            assert.deepStrictEqual(countCalls(code, ['fsWriteAtomic']), { fsWriteAtomic: 1 }, n)
            let body = code.slice(code.indexOf(`function ${n}(`))
            assert.ok(pub ? /fsWriteAtomic\(fp, (c|buf), opt, KIND_(TEXT|BUF), \{ fs, path \}\)/.test(body) : /fsWriteAtomic\(fp, (c|buf), opt, KIND_(TEXT|BUF), null\)/.test(body), `${n}: fixed`)
            assert.ok(!/\.\.\.opt\b/.test(body), `${n} must not spread opt`)
        }
        assert.strictEqual(scanned, 4) //掃描範圍: 4檔(範圍壞了即紅)
    })

    it(`should not spread opt in the 6 public Safe functions: each passes the built-in { fs, path } as fixed to runCore or deleteSafe exactly once (V4丙, 外審A-R23, 774b)`, function() {
        let pubs = { fsCopyFileSafe: 'runCore', fsRenameFileSafe: 'runCore', fsCopyFolderSafe: 'runCore', fsRenameFolderSafe: 'runCore', fsDeleteFileSafe: 'deleteSafe', fsDeleteFolderSafe: 'deleteSafe' }
        let scanned = 0
        for (let [n, callee] of Object.entries(pubs)) {
            let code = src(n)
            scanned++
            let body = code.slice(code.indexOf(`function ${n}(`))
            assert.ok(!/\.\.\.opt\b/.test(body), `${n} must not spread opt`)
            assert.deepStrictEqual(countCalls(code, [callee]), { [callee]: 1 }, n)
            //fsCopyFileSafe另固定內建crypto供opt.expected.sha256(排程第895項B10), 同樣不讀opt.crypto
            let fixed = n === 'fsCopyFileSafe' ? '\\{ fs, path, crypto \\}' : '\\{ fs, path \\}'
            assert.ok(new RegExp(`${callee}\\([^)]*opt, (true, |false, )?${fixed}\\)`).test(body), `${n}: fixed ${fixed}`)
            let core = src(`${n}Core`)
            assert.ok(/readCoreOpt|deleteSafe\([a-z]+, opt, (true|false), null\)/.test(core), `${n}Core reads opt through readCoreOpt (fixed null)`)
        }
        assert.strictEqual(scanned, 6)
    })

    it(`should route every delete of the Safe family (delete Cores and removeOwned) through removeEntry, and rmTree only from _fsLink (R-FS-REALDIR-01)`, function() {
        let owner = src(OWNER)
        //removeOwnedSteps與deleteSteps皆經removeEntrySteps(同步與不阻塞共用之步驟, wl2135b); removeEntrySteps內之資料夾刪除經rmTree
        let fnBody = (name) => {
            let i = owner.indexOf(`function* ${name}(`)
            assert.ok(i >= 0, name)
            let j = owner.indexOf('\n}\n', i)
            return owner.slice(i, j)
        }
        assert.ok(/removeEntrySteps\(/.test(fnBody('removeOwnedSteps')), 'removeOwnedSteps must call removeEntrySteps')
        assert.ok(/removeEntrySteps\([^\n]*confirm: true/.test(fnBody('deleteSteps')), 'deleteSteps must call removeEntrySteps and confirm (R-FS-SAFE-01 rule 20)')
        assert.ok(/rmTree\(/.test(fnBody('removeEntrySteps')), 'removeEntrySteps must call rmTree for folders')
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
        //規則帳本R-FS-PROTECTED-01站點全集: _fsProtected(定義內之遞迴2與isProtectedFilePath 1; 第1081項⑫自_fsLink移出)、_fsSafe(targetKind、deleteSafe)、fsDeleteFolderCore、fsDeleteFileCore(經isProtectedFilePath)、fsCleanFolderCore(ws765c)、fsRenameFolderCore(新路徑既存者)、fsRenameFolderSafeCore與fsCopyFolderSafeCore(目標, 重疊判定之後)、fsMergeFilesCore(經isProtectedFilePath: 入口之輸出與切片2、逐片使用處1, ws765d)
        //  c774(第769項其餘): 以檔案路徑為輸入之寫入類入口各經isProtectedFilePath, 每個路徑參數1處: fsWriteTextCore、fsWriteJson(序列化之前)、fsBuildWriteStreamText、fsCopyFileCore(fpSrc、fpTar)、fsRenameFileCore(fpOld、fpNew)、fsRenameFileSafeCore(fpOld、fpNew)、fsCreateFileCore、downloadExcelFileFromData(Node分支)、fsCopyFileSafeCore(fpSrc、fpTar)、fsDownloadFileCore、fsDownloadFileVerifyCore、execCliJsonFile(opt.outputPath)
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
            '_fsProtected.mjs': { isProtectedPath: 3 }, //定義內之遞迴2與isProtectedFilePath 1; 第1081項⑫自_fsLink移出(_fsLink僅匯入再匯出, 無呼叫), 使getOptReader之rd.strictPath經_chkPathMsg不匯入_fsLink而成循環匯入
            '_fsSafe.mjs': { isProtectedPath: 3, isProtectedFilePath: 1 }, //含deleteSafe之資料夾於展開'..'後再判定一次(R-FS-OVERLAP-01規則6)
            '_chkPathMsg.mjs': { isProtectedFilePath: 1 }, //排程第917項第6項: opt.file(可寫之檔案路徑)之判定; 第1081項⑫起判定之單一實作自chkPath.mjs移至此(chkPath與rd.strictPath共用)
            'downloadExcelFileFromData.mjs': { isProtectedFilePath: 1 },
            'execCliJsonFile.mjs': { isProtectedFilePath: 1 },
            'fsAcquireLock.mjs': { isProtectedPath: 1 }, //鎖資料夾(R-FS-LOCK-01): 取得鎖時會建立資料夾與鎖檔
            'fsAppendLineCore.mjs': { isProtectedFilePath: 1 }, //R-FS-APPEND-LINE-01: 本機具名管道亦拒收, 不在下案之例外站點
            'fsBuildWriteStreamText.mjs': { isProtectedFilePath: 1 },
            'fsCleanFolderCore.mjs': { isProtectedPath: 2 }, //展開'..'之前與之後各一次(R-FS-OVERLAP-01規則6)
            'fsCopyFileCore.mjs': { isProtectedFilePath: 2 },
            'fsCopyFileSafeCore.mjs': { isProtectedFilePath: 2 },
            'fsCopyFolderSafeCore.mjs': { isProtectedPath: 2 }, //目標(展開'..'之前與之後各一次): 重疊判定之後、種類判定之前(R-FS-STATEERR-01: 受保護路徑為引數無效, 以說明字串回報)
            'fsCreateFileCore.mjs': { isProtectedFilePath: 1 },
            'fsDeleteByRule.mjs': { isProtectedPath: 2 }, //同fsCleanFolderCore(R-FS-DELBYRULE-01規則2)
            'fsDeleteFileCore.mjs': { isProtectedFilePath: 1 },
            'fsDeleteFolderCore.mjs': { isProtectedPath: 2 }, //同fsCleanFolderCore
            'fsDownloadFileCore.mjs': { isProtectedFilePath: 1 },
            'fsDownloadFileVerifyCore.mjs': { isProtectedFilePath: 1 },
            'fsMergeFilesCore.mjs': { isProtectedFilePath: 3 },
            'fsRenameFileCore.mjs': { isProtectedFilePath: 2 },
            'fsRenameFileSafeCore.mjs': { isProtectedFilePath: 2 },
            'fsRenameFolderCore.mjs': { isProtectedPath: 1 }, //新路徑既存而為受保護路徑者以說明字串回報
            'fsRenameFolderSafeCore.mjs': { isProtectedPath: 2 }, //同fsCopyFolderSafeCore
            '_fsWriteAtomic.mjs': { isProtectedFilePath: 1 }, //774b: 原子寫入家族之fp(R-FS-ATOMIC-01規則1)
            'fsWriteJsonCore.mjs': { isProtectedFilePath: 1 },
            'fsWriteTextCore.mjs': { isProtectedFilePath: 1 },
        })
    })

    it(`should pin the local named pipe exception (isLocalPipeOut, R-FS-PROTECTED-01 rule 8) to its call sites: defined once in _fsLink, used only by the merge output and the direct writers (c774)`, function() {
        //主控裁示D11: 本機具名管道之例外擴及fsWriteTextCore／fsWriteJson、fsBuildWriteStreamText、fsCopyFileCore之目標; 原子寫入與Safe系不在其列(由種類判定拒收)
        let all = fs.readdirSync('./src').filter((f) => f.endsWith('.mjs'))
        let defs = all.filter((f) => /function isLocalPipeOut\(/.test(fs.readFileSync(path.join('./src', f), 'utf8')))
        assert.deepStrictEqual(defs, ['_fsLink.mjs'])
        let sites = {}
        for (let f of all) {
            let code = fs.readFileSync(path.join('./src', f), 'utf8')
            if (!code.includes('isLocalPipeOut')) {
                continue
            }
            let c = countCalls(code, ['isLocalPipeOut'])
            if (Object.keys(c).length > 0) {
                sites[f] = c
            }
        }
        assert.deepStrictEqual(sites, {
            'fsBuildWriteStreamText.mjs': { isLocalPipeOut: 1 },
            'fsCopyFileCore.mjs': { isLocalPipeOut: 1 },
            'fsMergeFilesCore.mjs': { isLocalPipeOut: 1 },
            'fsWriteJsonCore.mjs': { isLocalPipeOut: 1 },
            'fsWriteTextCore.mjs': { isLocalPipeOut: 2 }, //受保護判定與建立上層之前取目標狀態(管道不取狀態, R-FS-STATE-01規則1)各1
        })
    })

    //規格(R-FS-PROTECTED-01, 774b外審sol R08): \\.\與\\?\(非磁碟、非UNC)之裝置命名空間, 其後綴含換行等任何字元者仍受保護(原以.*擷取, 含換行即落入一般UNC判定而漏判)
    it(`should keep device namespace paths protected when their suffix contains a line break (\\\\.\\x<LF>y\\a\\b, \\\\?\\x<LF>y\\a\\b, //./x<LF>y/a/b), judged literally without touching the file system`, function() {
        let ps = ['\\\\.\\x\ny\\a\\b', '\\\\?\\x\ny\\a\\b', '//./x\ny/a/b', '\\\\.\\x\ry\\a\\b', '\\\\?\\Volume{x}\u2028\\a\\b']
        for (let p of ps) {
            assert.strictEqual(isProtectedPath(p), true, JSON.stringify(p))
            assert.strictEqual(isProtectedFilePath(p), true, JSON.stringify(p))
        }
        assert.strictEqual(isProtectedPath('\\\\?\\C:\\a\nb\\c'), false) //對照: \\?\磁碟路徑依內層判定(最末段為一般名稱)
    })

    //規格(R-FS-PROTECTED-01, 第1342項③): \\.\<磁碟>:\…比照\\?\<磁碟>:\…依內層路徑判定; 不含磁碟代號之\\.\與\\?\形式(UNC、Volume、GLOBALROOT、裝置名、管道)及磁碟代號後直接接名稱者仍受保護
    it(`should judge \\\\.\\<drive>: paths by their inner path like \\\\?\\ paths, keeping the other namespace forms protected`, function() {
        let ps = ['\\\\.\\C:\\w', '\\\\.\\c:\\w\\a.b', '//./C:/w', '\\\\.\\C:\\w\\', '\\\\?\\C:\\w']
        for (let p of ps) {
            assert.strictEqual(isProtectedPath(p), false, JSON.stringify(p))
        }
        let bads = ['\\\\.\\C:', '\\\\.\\C:\\', '//./C:/', '\\\\.\\C:.', '\\\\.\\C:..', '\\\\.\\C:\\w\\..', '\\\\.\\C:\\w\\.', '\\\\.\\C:w',
            '\\\\.\\UNC\\localhost\\C$\\w', '\\\\.\\Volume{00000000-0000-0000-0000-000000000000}\\w', '\\\\.\\GLOBALROOT\\w', '\\\\.\\NUL', '\\\\.\\PhysicalDrive0',
            '\\\\?\\Volume{00000000-0000-0000-0000-000000000000}\\w']
        for (let p of bads) {
            assert.strictEqual(isProtectedPath(p), true, JSON.stringify(p))
        }
    })

    //規格(R-FS-PROTECTED-01): Node對\\?\、\\.\起首之路徑化簡'..'而可退出磁碟或分享(\\?\C:\..\NUL即\\?\NUL、\\?\C:\..\C:\即C:之磁碟根), '..'退到根之上者受保護
    it(`should protect namespace paths whose '..' segments climb above the drive or share root, and keep ones that stay below it`, function() {
        let bads = [
            '\\\\?\\C:\\..\\NUL', '\\\\.\\C:\\..\\NUL', '\\\\?\\C:\\..\\C:\\', '\\\\.\\C:\\..\\C:\\w', '\\\\?\\C:\\w\\..\\..\\x', '//?/C:/../x', '\\\\?\\C:\\.\\..\\x',
            '\\\\?\\UNC\\localhost\\C$\\..\\..\\..\\C:\\w', '\\\\?\\UNC\\localhost\\C$\\..\\x', '\\\\?\\UNC\\..\\C:\\x', '\\\\?\\UNC\\localhost\\..\\x', '\\\\?\\UNC\\.\\C$\\x', '\\\\?\\UNC\\localhost\\.\\x',
        ]
        for (let p of bads) {
            assert.strictEqual(isProtectedPath(p), true, JSON.stringify(p))
        }
        let ps = ['\\\\?\\C:\\w\\..\\x', '\\\\.\\C:\\w\\.\\..\\x', '\\\\?\\C:\\w\\\\..\\x', '\\\\?\\UNC\\localhost\\C$\\w\\..\\x', '\\\\?\\C:\\..w\\x', '\\\\?\\UNC\\\\localhost\\C$\\w', 'C:\\..\\x', '\\\\localhost\\C$\\w\\..\\x', '\\\\?\\UNC\\localhost\\C$\\.\\w']
        for (let p of ps) {
            assert.strictEqual(isProtectedPath(p), false, JSON.stringify(p))
        }
    })

    //規格(R-FS-PROTECTED-01): Node於呼叫作業系統前把'\\?\UNC\\伺服器\分享'之連續分隔字元收斂為分享根, 'UNC'後多於一個分隔字元者不得使分享根、只有伺服器名、管道或內層命名空間漏判
    it(`should still protect UNC share roots, bare servers, pipes and nested prefixes written with doubled separators after UNC`, function() {
        let bads = [
            '\\\\?\\UNC\\\\localhost\\C$', '\\\\?\\UNC\\\\localhost\\C$\\', '//?/UNC//localhost/C$', '\\\\?\\UNC\\\\\\localhost\\C$', '\\\\?\\UNC\\\\localhost', '\\\\?\\UNC\\\\localhost\\pipe\\x',
            '\\\\?\\UNC\\\\?\\Volume{00000000-0000-0000-0000-000000000000}\\x', '\\\\?\\UNC\\\\?\\C:\\x', '\\\\?\\UNC\\\\.\\C$\\x',
        ]
        for (let p of bads) {
            assert.strictEqual(isProtectedPath(p), true, JSON.stringify(p))
        }
        for (let p of ['\\\\?\\UNC\\\\localhost\\C$\\w', '//?/UNC//localhost/C$/w']) {
            assert.strictEqual(isProtectedPath(p), false, JSON.stringify(p))
        }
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

    it(`should warn once through opt.funLog with fixed wording for an unexpected retries, without the input value; the removed fallbackOverwrite is neither read nor warned (K3、K9, D10)`, function() {
        getOptReader.resetWarned()
        let logs = []
        let o = { retries: 'SECRET-123', fallbackOverwrite: 'SECRET-456', debug: true, funLog: (msg, info) => logs.push([msg, info.key]) }
        let r1 = fsWriteTextAtomic(fpOf(), 'x', o)
        let r2 = fsWriteTextAtomic(fpOf(), 'y', o) //同一行程同鍵只警告一次
        assert.ok(r1.success && r2.success)
        assert.deepStrictEqual(logs, [
            ['[wsemi fsWriteTextAtomic] invalid opt.retries: must be a non-negative integer, using default 3', 'retries'],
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

    it(`should not warn and behave the same when opt.debug is not exactly true (undefined, false, 'true', 1; console.warn untouched); the diagnosis of the failure still goes to the same opt.funLog (R-FS-DIAG-01, no opt.debug needed)`, function() {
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
                let r = fsWriteTextAtomicCore(fpOf(), 'x', { fs: b.fs, retries: 'x', debug, funLog: (...a) => logs.push(a) })
                assert.strictEqual(r.error.code, 'EBUSY')
                assert.strictEqual(b.k.rename, 4) //非預期之retries取預設3: 嘗試4次
                //主控裁示6: 只比對警告(第2引數帶reason者), 診斷另斷言
                let warns = logs.filter((a) => a[1] !== null && typeof a[1] === 'object' && 'reason' in a[1])
                assert.deepStrictEqual(warns, [], `debug=${String(debug)}`)
                //R-FS-DIAG-01: 同一funLog收到診斷恰1次(label依對外函數名, safe為{ errType, errCode }, detail.step為'commit')
                let diags = logs.filter((a) => a[1] !== null && typeof a[1] === 'object' && 'errType' in a[1])
                assert.deepStrictEqual(diags.map((a) => [a[0], a[1], a[2].step, a[2].err.code]), [['[wsemi fsWriteTextAtomic] can not write file', { errType: 'Error', errCode: 'EBUSY' }, 'commit', 'EBUSY']], `debug=${String(debug)}`)
                assert.strictEqual(logs.length, 1)
            }
        }
        finally {
            console.warn = orig
        }
        assert.strictEqual(warned, 0)
    })

    it(`should treat a throwing opt.debug, opt.funLog or retries getter as not given (774b: the key-level read error takes the default, V5、V11)`, function() {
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
        let b = busyFs(10, 'EBUSY')
        let o3 = throwing({ fs: b.fs }, 'retries')
        let r3 = fsWriteTextAtomicCore(fpOf(), 'x', o3)
        assert.ok(r3.error && r3.error.code === 'EBUSY')
        assert.strictEqual(b.k.rename, 4) //讀取拋錯之retries取預設3: 嘗試4次
    })

    it(`should give the events of fsWriteTextAtomicCore a step field like the Safe family ('commit' for the rename; 774b)`, function() {
        let evs = []
        let b = busyFs(1, 'EPERM')
        let r = fsWriteTextAtomicCore(fpOf(), 'x', { fs: b.fs, onTrace: (e) => evs.push(e) })
        assert.ok(r.success)
        assert.deepStrictEqual(evs.map((e) => ({ ...e })), [
            { type: 'attempt', step: 'commit', n: 1 },
            { type: 'retry', step: 'commit', n: 2, ms: 50, code: 'EPERM' },
            { type: 'attempt', step: 'commit', n: 2 },
            { type: 'done', ok: true, reason: 'renamed' },
        ])
    })

    it(`should read the error code only once per failed attempt in retryBusy (a code getter is not read again for the retry event; 外審B-R14, 774b)`, function() {
        let reads = 0
        let b = { k: { rename: 0 } }
        let fsx = {
            ...fs,
            renameSync: (...a) => {
                b.k.rename++
                if (b.k.rename <= 2) {
                    let e = new Error('busy')
                    Object.defineProperty(e, 'code', {
                        get() {
                            reads++
                            return reads === 1 ? 'EBUSY' : 'EIO' //只有第1次讀到占用類: 重讀者會改判
                        },
                    })
                    throw e
                }
                return fs.renameSync(...a)
            },
        }
        let evs = []
        let r = fsWriteTextAtomicCore(fpOf(), 'x', { fs: fsx, onTrace: (e) => evs.push(e) })
        //第1次失敗: 讀1次得EBUSY → 重試, retry事件之code沿用該值; 第2次失敗: 讀1次得EIO → 停止
        assert.deepStrictEqual(evs.filter((e) => e.type === 'retry').map((e) => e.code), ['EBUSY'])
        assert.strictEqual(b.k.rename, 2)
        assert.ok(r.error)
        assert.ok(reads >= 2)
    })

})


describe(`Safe系Core之opt鍵: 只讀所支援者且依序預讀(readCoreOpt)`, function() {

    //各鍵以存取器記錄讀取順序; 路徑給''使各Core讀完opt即回錯, 不碰磁碟
    let readsOf = (core, useSync = true) => {
        let reads = []
        let o = {}
        for (let [k, v] of Object.entries({ fs, path, onTrace: null, retries: 0, overwrite: false, useBackupFallback: false, backupFallbackCodes: [], backupName: null, createParent: true, followLink: false, name: 'a', nameOld: 'b', nameNew: 'c', funLog: null, logDetail: false, useSync, debug: false })) {
            Object.defineProperty(o, k, {
                enumerable: true,
                get() {
                    reads.push(k)
                    return v
                },
            })
        }
        let r = core('', '', o)
        assert.ok(useSync ? r.error : r instanceof Promise)
        return reads
    }

    let HEAD_KEYS = ['fs', 'path', 'onTrace', 'retries']
    let TAIL_KEYS = ['funLog', 'logDetail']

    for (let [name, core, mid] of [
        ['fsCopyFileSafeCore', fsCopyFileSafeCore, []],
        ['fsCopyFolderSafeCore', fsCopyFolderSafeCore, ['overwrite']],
        ['fsRenameFileSafeCore', fsRenameFileSafeCore, ['overwrite', 'useBackupFallback', 'backupFallbackCodes', 'backupName', 'followLink', 'nameOld', 'nameNew']],
        ['fsRenameFolderSafeCore', fsRenameFolderSafeCore, ['overwrite', 'backupName']],
        ['fsWriteTextAtomicCore', fsWriteTextAtomicCore, ['createParent', 'followLink', 'name']],
    ]) {
        it(`should read the supported opt keys of ${name} once each in order, and no others`, function() {
            //useSync為複製與改名各Core所有(排於各業務鍵之最後、debug之前, 既有各鍵之次序不變), 原子寫入家族只有同步模式而不讀
            assert.deepStrictEqual(readsOf(core), [...HEAD_KEYS, ...mid, ...TAIL_KEYS, ...(name === 'fsWriteTextAtomicCore' ? [] : ['useSync']), 'debug'])
        })
    }

    it(`should read the supported opt keys of the two delete Cores once each in order, and opt.path of fsDeleteFileSafeCore only when opt.useSync is false`, function() {
        let keysFile = ['fs', 'onTrace', 'retries', ...TAIL_KEYS, 'useSync', 'debug']
        let keysFolder = [...HEAD_KEYS, ...TAIL_KEYS, 'useSync', 'debug']
        let del = (core) => (a, b, o) => core('', o)
        assert.deepStrictEqual(readsOf(del(fsDeleteFileSafeCore)), keysFile)
        assert.deepStrictEqual(readsOf(del(fsDeleteFileSafeCore), false), [...keysFile, 'path'])
        assert.deepStrictEqual(readsOf(del(fsDeleteFolderSafeCore)), keysFolder)
        assert.deepStrictEqual(readsOf(del(fsDeleteFolderSafeCore), false), keysFolder)
    })

})
