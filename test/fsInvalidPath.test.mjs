import assert from 'assert'
import fs from 'fs'
import path from 'path'
import chkFsPath from '../src/_chkFsPath.mjs'
import { runChildCase } from './tools/runChildCase.mjs'
import { bads, sites, expMsg } from './tools/fsPathSites.mjs'


//R-FS-INVALID-PATH-01 / 輸入規格 §5.3 C12、P4: fs系函數之路徑參數無效(非字串、空字串、含NUL字元)時,
//  依各函數之失敗通道回報(結果物件{ error }、Promise reject、同步拋出、判斷類回false), 訊息不帶輸入值, 與「路徑不存在」分開, 且不得動到任何檔案;
//  不得被當成「不存在」而回成功(原: fsDeleteFile(null)回{ success: 'file does not exist: null' }, fsCopyFolder(src, '')把內容複製進工作目錄)
//  站點全集見test/tools/fsPathSites.mjs, 於子行程之夾具資料夾內逐站點餵各種無效值(見fsInvalidPathRunner.mjs)
describe(`fs invalid path (R-FS-INVALID-PATH-01)`, function() {

    let fdTmp = path.resolve('./test/_tmp/fsInvalidPath')
    let runner = path.resolve('./test/tools/fsInvalidPathRunner.mjs')
    let results = []

    before(function() {
        this.timeout(300000)
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(fdTmp, { recursive: true })
        let r = runChildCase(runner, 'all', { cwd: fdTmp, timeout: 240000 })
        results = r.r
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    describe(`_chkFsPath`, function() {

        it(`should return the fixed message without the input value for every invalid value`, function() {
            for (let [bn, bv] of bads) {
                let m = chkFsPath(bv, 'pah')
                assert.strict.deepStrictEqual(m, expMsg('pah', bn), bn)
            }
        })

        it(`should return null for valid path strings, including whitespace-only and non-ASCII ones`, function() {
            //空白字串於POSIX為合法檔名, 屬「有效但可能不存在」, 不歸無效(P4: 無效、不存在分開)
            let valids = ['a', ' ', '   ', 'x y', '中文', '.', '..', 'C:\\x\\y', '/tmp/x', './a/b', 'a'.repeat(5000), 'a\u0001b', 'a\uD800b', '\u0000'.slice(1) + 'ok']
            for (let v of valids) {
                assert.strict.deepStrictEqual(chkFsPath(v, 'pah'), null, JSON.stringify(v).slice(0, 20))
            }
        })

        it(`should name the given parameter in the message`, function() {
            assert.strict.deepStrictEqual(chkFsPath(null, 'fpSrc'), 'invalid fpSrc: must be a non-empty string')
            assert.strict.deepStrictEqual(chkFsPath('a\0', 'fpsIn[3]'), 'invalid fpsIn[3]: must not contain a NUL character')
        })

    })

    describe(`site list`, function() {

        it(`should cover every src/fs*.mjs or list it as excluded with a reason`, function() {
            //站點全集之完整性: 新增fs*函數時須加入fsPathSites.mjs或於此列為排除(含理由)
            let excluded = {
                fsEvem: '路徑為opt.fd(有預設值之opt類選項; 第784項起給了而無效即拒, R-OPT-WRITE-TARGET-01, 測試見fsLevelLimitOptPath), 無路徑必要參數',
                fsSrlog: '路徑為opt.fdSys與opt.fdLog(有預設值之opt類選項; fdLog第784項起給了而無效即拒, R-OPT-WRITE-TARGET-01), 無路徑必要參數',
                fsEnsureBins: '路徑為清單內之相對路徑與opt.cache等, 另由清單檢核(E_MANIFEST, R-BIN-ENSURE-01)',
                fsEnsureBinsCore: '同fsEnsureBins',
                fsEnsureBinsBudget: '同fsEnsureBins(清單與選項之檢核與fsEnsureBins共用同一組函數, 清單檔路徑無效為E_ARG; twsm3)',
                fsGetAbsPath: '純路徑字串轉換, 不存取檔案系統之項目, 沒有失敗通道: 非字串、空字串、只有空白者原樣回傳, 含NUL者照轉而由其後之檔案操作回報, 逐值另由fsGetAbsPath.test.mjs驗(R-FS-ABSPATH-01)',
                fsGetEntryKind: '無效路徑(非字串、空字串、含NUL)為使用者2026-12-12裁示之單一固定字面{ error: \'invalid fp: must be a non-empty string without NUL\' }(判定仍為_chkFsPath, 與expMsg之分句訊息不同), 逐值另由fsGetEntryKind.test.mjs驗(第1081項⑧, R-FS-ENTRYKIND-01)',
                fsGetEntryKindCore: '同fsGetEntryKind',
                fsChkFileTarget: '本身即檢查函數(回字串): 字面不合回chkPath(fp, name, { nonBlank: true, file: true })之訊息(含純空白與非合法檔名, 較_chkFsPath嚴), 逐值另由fsChkFileTarget.test.mjs驗(R-FS-TARGET-01)',
                fsChkFileTargetCore: '同fsChkFileTarget',
                fsIsPathOverlap: '路徑參數為字串陣列(逐元素經_chkFsPath; 訊息為排程第1461項指定之單一固定字面, 與expMsg之分句訊息不同), 逐值另由fsIsPathOverlap.test.mjs驗(R-FS-PATHOVERLAP-01)',
                fsIsPathOverlapCore: '同fsIsPathOverlap',
                fsFindPkgRoot: '沒有必要之路徑參數: name為套件名稱, 無效回null; opt.fdFrom為有預設值之選項, 無效視為未給(不寫入), 逐值另由fsFindPkgRoot.test.mjs驗(R-FS-PKGROOT-01)',
                fsIsRoot: '本身即判斷函數(回布林): 無效路徑一律回false, 沒有訊息, 逐值另由fsIsRoot.test.mjs驗(R-FS-ROOT-01)',
            }
            let files = fs.readdirSync(path.resolve('./src')).filter((n) => /^fs.*\.mjs$/.test(n)).map((n) => n.replace(/\.mjs$/, ''))
            let covered = new Set(sites.map((s) => s.fn))
            let missing = files.filter((n) => !covered.has(n) && !(n in excluded))
            assert.strict.deepStrictEqual(missing, [])
            assert.strict.deepStrictEqual(Object.keys(excluded).filter((n) => !files.includes(n)), []) //排除名單之檔須存在
            assert.strict.deepStrictEqual([...covered].filter((n) => !files.includes(n)), []) //站點之檔須存在
        })

        it(`should have run every site with every invalid value`, function() {
            //防子行程少跑而使逐站點之斷言空轉
            let want = 0
            for (let s of sites) {
                want += s.params.length * (bads.length + (s.ctl === null ? 0 : 1))
            }
            assert.strict.deepStrictEqual(results.length, want)
        })

    })

    describe(`sites`, function() {

        let msgOf = (val) => (typeof val === 'string' ? val : (val && val.__error) || '')

        for (let s of sites) {
            for (let p of s.params) {

                it(`${s.name}(${p.name}) should report an invalid path per its failure channel (${s.kind}) without echoing the value and without touching any file, and keep invalid apart from absent`, function() {
                    let diffs = []
                    for (let [bn] of bads) {
                        let rec = results.find((x) => x.site === s.name && x.param === p.name && x.bad === bn)
                        assert.strict.deepStrictEqual(rec !== undefined, true, `no result for ${bn}`)
                        let em = expMsg(p.name, bn)
                        let ok = false
                        if (s.kind === 'bool') {
                            ok = rec.type === 'return' && rec.val === false
                        }
                        else if (s.kind === 'env') {
                            let state = ['fsReadJson', 'fsReadJsonCore'].includes(s.name) ? { state: 'invalid' } : {} //此二函數之失敗結果另帶state(第1627項; 路徑無效者為'invalid', 使用端回報)
                            ok = rec.type === 'return' && JSON.stringify(rec.val) === JSON.stringify({ error: em, ...state })
                        }
                        else if (s.kind === 'rej') {
                            ok = rec.type === 'reject' && rec.val === em
                        }
                        else if (s.kind === 'rejErr') {
                            ok = rec.type === 'reject' && rec.val.__error === em && rec.val.code === 'EINVAL'
                        }
                        else if (s.kind === 'thr') {
                            ok = rec.type === 'throw' && rec.val.__error === em
                        }
                        else if (s.kind === 'null') {
                            ok = rec.type === 'return' && rec.val === null
                        }
                        else if (s.kind === 'own') {
                            ok = rec.type === 'reject' && s.own.re.test(msgOf(rec.val))
                        }
                        if (!ok || rec.fx.length > 0) {
                            diffs.push(`${bn}: ${rec.type} ${JSON.stringify(rec.val).slice(0, 110)}${rec.fx.length ? ' fx=' + JSON.stringify(rec.fx).slice(0, 80) : ''}`)
                        }
                    }
                    assert.strict.deepStrictEqual(diffs, [])

                    //對照: 有效但不存在之路徑, 結果(若為失敗)之訊息不得是無效路徑之訊息
                    //  第492項第3批(V19、V20)起「不是檔案/不是資料夾」之訊息(如'invalid fpSrc: must be an existing file')亦以'invalid '起頭, 不能再以/^invalid /區分,
                    //  改為: (1)訊息不得等於該參數之任一無效路徑訊息(expMsg之全部值); (2)有固定訊息者(fsPathSites.mjs之ctlMsg)須逐字相符, 即確為新訊息之一;
                    //  (3)未註明ctlMsg者仍不得以'invalid '起頭(使新增之'invalid ...'對照訊息須註明於ctlMsg, 不被默默放過)
                    if (s.ctl !== null) {
                        let rc = results.find((x) => x.site === s.name && x.param === p.name && x.bad === '__ctl__')
                        let m = ''
                        if (s.kind === 'env' && rc.val && rc.val.error !== undefined) {
                            m = String(msgOf(rc.val.error))
                        }
                        else if (rc.type === 'reject' || rc.type === 'throw') {
                            m = msgOf(rc.val)
                        }
                        let info = `control(${s.ctl}): ${rc.type} ${JSON.stringify(rc.val).slice(0, 100)}`
                        let badMsgs = bads.map(([bn]) => expMsg(p.name, bn))
                        assert.strict.deepStrictEqual(badMsgs.includes(m), false, info)
                        if (s.kind === 'null') {
                            //回傳值類(無效路徑回null者): 有效之對照路徑須回其實際位置(絕對路徑, 尾段依所給之寫法), 不得同為null
                            assert.strict.deepStrictEqual(rc.type, 'return', info)
                            assert.strict.ok(typeof rc.val === 'string' && path.isAbsolute(rc.val) && path.basename(rc.val) === path.basename(String(s.ctl)), info)
                        }
                        if (p.ctlMsg !== undefined) {
                            assert.strict.deepStrictEqual(m, p.ctlMsg, info)
                            if (s.kind === 'env') {
                                assert.strict.deepStrictEqual(rc.val.error.code, 'ENOENT', info) //有ctlMsg之結果物件函數, 其對照皆為來源不存在(R-FS-STATEERR-01)
                            }
                        }
                        else {
                            assert.strict.deepStrictEqual(/^invalid /.test(m), false, info)
                        }
                    }
                })

            }
        }

    })

})
