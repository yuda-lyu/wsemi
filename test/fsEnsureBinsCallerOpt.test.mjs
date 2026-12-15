import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { spawn } from 'child_process'
import assert from 'assert'
import fsEnsureBins from '../src/fsEnsureBins.mjs'
import fsEnsureBinsBudget from '../src/fsEnsureBinsBudget.mjs'
import ensureBinsOpt, { isCallerOptErr } from '../src/_ensureBinsOpt.mjs'
import runInject from './tools/ensureBinsInject.mjs'


//ws1215c第1項(排程第1188項①): fsEnsureBins與fsEnsureBinsBudget之opt.callerOpt(規則見sgud/rule/rulebook_bin.md之R-BIN-ENSURE-01規則24)
//套件之ensureBins(opt)把使用者給的opt原樣以callerOpt交來, 由本函數一處檢核與過濾; 行為表(主控已定):
//  ①未給(undefined、null)與現行完全相同; ②一般物件: 自有屬性(含不可列舉; 不含繼承與Symbol鍵)視同使用者給的opt, 每鍵只讀一次, 存取器以callerOpt為this;
//  ③callerOpt內之pkgRoot、floatingManifestUrl、callerOpt、path、fs、crypto、Readable、pipeline、spawn九鍵不讀不採用(path與fs自ws1215e, crypto、Readable、pipeline、spawn自ws1215e-r1); ④非一般物件或不可讀: E_ARG、step argument、訊息恰為'invalid opt: must be a readable object'(無前綴、無cause), 先於讀清單、連網、建資料夾;
//  ⑤同鍵於外層與callerOpt皆給: 外層優先, 外層undefined視為未給; ⑥callerOpt內某鍵無效: 同直接給在opt之處置, 訊息不提callerOpt; ⑦合併後與直接給在opt者逐項相同(結果、事件序列、錯誤欄位、併發共用之判定)
//全部不連網: 全域fetch換為記錄並拒絕之替身(afterEach斷言未被呼叫), 清單檔案之https網址一律經注入之fake fetch(以Response回應)


describe(`fsEnsureBins and fsEnsureBinsBudget opt.callerOpt (ws1215c item 1)`, function() {
    this.timeout(60000)

    let FD = path.resolve('test/_tmp/fsEnsureBinsCallerOpt')
    let MSG = 'invalid opt: must be a readable object'
    let COMMIT = '0123456789abcdef0123456789abcdef01234567'
    let RAW = 'https://raw.githubusercontent.com/yuda-lyu/w-co/'
    let urlOf = (name) => `${RAW}${COMMIT}/bin/${name}`

    let sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
    let mkBuf = (n, k) => Buffer.from(Array.from({ length: n }, (v, i) => (i * k + 1) % 256))
    let bufA = mkBuf(2000, 3)
    let bufB = mkBuf(2100, 5)
    let fE = (name, b) => ({ name, path: `bin/${name}`, sha256: sha(b), size: b.length })
    let MF = { schema: 1, pkg: 'w-co', mode: 'pinned', repo: 'yuda-lyu/w-co', commit: COMMIT, files: [fE('a.exe', bufA), fE('b.exe', bufB)] }
    let MF_FLOAT = { schema: 1, pkg: 'w-co', mode: 'floating', repo: 'yuda-lyu/w-co', files: [fE('a.exe', bufA)] }
    let TRUNK_URL = `${RAW}master/bin/manifest.json`

    let deferred = () => {
        let o = {}
        o.promise = new Promise((resolve) => {
            o.resolve = resolve
        })
        return o
    }

    //全域fetch之守門: 任何測試皆不得走到全域fetch(未讀到callerOpt內之fetch時即會走到, 於修前版轉紅而非連網)
    let realFetch = globalThis.fetch
    let netCalls = []
    let leaks = []
    before(function() {
        leaks = []
        fs.rmSync(FD, { recursive: true, force: true })
        fs.mkdirSync(FD, { recursive: true })
        globalThis.fetch = (u) => {
            netCalls.push(String(u))
            return Promise.reject(new Error('network is blocked in this test'))
        }
    })
    after(function() {
        globalThis.fetch = realFetch
        fs.rmSync(FD, { recursive: true, force: true })
        //afterEach只記錄、after才失敗(首個違規不中斷其餘案; 失敗時列出案名)
        assert.ok(leaks.length === 0, `the global fetch must not be reached, tests: ${leaks.map((v) => v.title).join(' | ')}`)
    })
    beforeEach(function() {
        netCalls = []
    })
    afterEach(function() {
        if (netCalls.length > 0) {
            leaks.push({ title: this.currentTest.title, calls: netCalls.slice() })
        }
    })

    //mkFetch, fake fetch(記錄請求之網址; 可設閘門使回應暫停至放行)
    let mkFetch = (over = {}) => {
        let calls = []
        let routes = { [urlOf('a.exe')]: bufA, [urlOf('b.exe')]: bufB, ...over }
        let gate = null
        let fetch = async (u) => {
            let url = String(u)
            calls.push(url)
            if (gate !== null) {
                await gate.promise
            }
            let body = routes[url]
            if (body === undefined) {
                return new Response('not found', { status: 404 })
            }
            return new Response(body, { status: 200, headers: { 'content-length': String(body.length) } })
        }
        return {
            fetch,
            calls,
            setGate: (g) => {
                gate = g
            }
        }
    }

    let nfx = 0
    let fx = (name) => {
        nfx++
        let fd = path.join(FD, `${nfx}-${name}`)
        fs.mkdirSync(fd, { recursive: true })
        return fd
    }
    //never, 不建立之套件根(其後應仍不存在: 以證先於建立資料夾)
    let never = (name) => {
        nfx++
        return path.join(FD, `${nfx}-never-${name}`)
    }

    //base, 不連網且不重試之設定
    let base = (F, over = {}) => ({ env: {}, fetch: F.fetch, mirror: '', offline: false, retryDelayMs: 10, maxAttempts: 1, ...over })

    //give, 同一組設定之兩種給法: direct(直接給在opt)與caller(經callerOpt, 外層只有pkgRoot)
    let give = (mode, manifest, root, settings, outer = {}) => {
        if (mode === 'direct') {
            return fsEnsureBins(manifest, { pkgRoot: root, ...settings, ...outer })
        }
        return fsEnsureBins(manifest, { pkgRoot: root, callerOpt: settings, ...outer })
    }

    let catchErr = async (pm) => {
        try {
            await pm
        }
        catch (err) {
            return err
        }
        return null
    }
    let catchSync = (f) => {
        try {
            f()
        }
        catch (err) {
            return err
        }
        return null
    }

    //san, 深度取代字串內之根路徑(兩種給法使用不同之根, 比對前取代為<ROOT>)
    let san = (v, root) => {
        if (typeof v === 'string') {
            return v.split(root).join('<ROOT>')
        }
        if (Array.isArray(v)) {
            return v.map((x) => san(x, root))
        }
        if (v !== null && typeof v === 'object') {
            let o = {}
            for (let k of Object.keys(v)) {
                o[k] = san(v[k], root)
            }
            return o
        }
        return v
    }
    let resSnap = (r, root) => san({ r: { ...r }, manifest: r.manifest, entries: r.entries, leftovers: r.leftovers }, root)
    let errSnap = (e, root) => san({
        code: e.code,
        step: e.step,
        message: e.message,
        rejectText: e.rejectText,
        pkg: e.pkg,
        bin: e.bin,
        field: e.field,
        expected: e.expected,
        actual: e.actual,
        missing: e.missing,
        keys: Object.keys(e).sort(),
        hasCause: Object.prototype.hasOwnProperty.call(e, 'cause'),
    }, root)

    //eArg, 斷言為callerOpt之固定錯誤(code、step、訊息恰為固定字串、無cause、無多餘欄位、不帶值與路徑); fsEnsureBins之reject另有rejectText(單一失敗出口附上), fsEnsureBinsBudget(同步拋出)現行即不附rejectText, 故以isReject區分
    let eArg = (e, label, isReject = true) => {
        assert.ok(e !== null, `${label}: should fail`)
        assert.ok(e instanceof Error, `${label}: should be an Error`)
        assert.ok(e.code === 'E_ARG' && e.step === 'argument', `${label}: code and step, got ${e.code} ${e.step} ${e.message}`)
        assert.ok(e.message === MSG, `${label}: message should be exactly the fixed text, got ${e.message}`)
        if (isReject) {
            assert.ok(e.rejectText === `[E_ARG] ${MSG}`, `${label}: rejectText, got ${e.rejectText}`)
        }
        assert.ok(!Object.prototype.hasOwnProperty.call(e, 'cause') && e.cause === undefined, `${label}: should have no cause`)
        let want = isReject ? 'code,rejectText,step' : 'code,step'
        assert.ok(Object.keys(e).sort().join(',') === want, `${label}: own fields, got ${Object.keys(e).join(',')}`)
    }

    //INVALID, callerOpt為非一般物件或不可讀之值之工廠(每次新建: 已撤銷之Proxy等不可重用)
    let revoked = () => {
        let r = Proxy.revocable({}, {})
        r.revoke()
        return r.proxy
    }
    let boom = () => Object.assign(new Error('EPERM: operation not permitted, open secret-path-xyz'), { code: 'EPERM', path: 'secret-path-xyz' })
    let INVALID = [
        ['string', () => 'abc'],
        ['empty string', () => ''],
        ['number', () => 5],
        ['zero', () => 0],
        ['NaN', () => NaN],
        ['true', () => true],
        ['false', () => false],
        ['bigint', () => 10n],
        ['symbol', () => Symbol('s')],
        ['function', () => () => ({})],
        ['async function', () => async () => ({})],
        ['array', () => []],
        ['array with an object', () => [{ names: ['a.exe'] }]],
        ['class instance', () => new (class X {
            constructor() {
                this.names = ['a.exe']
            }
        })()],
        ['Map', () => new Map()],
        ['Date', () => new Date(0)],
        ['RegExp', () => /x/],
        ['String object', () => new String('s')], // eslint-disable-line no-new-wrappers
        ['object with a non-Object prototype', () => Object.create({ names: ['a.exe'] })],
        ['Proxy whose prototype is Array.prototype', () => new Proxy({}, {
            getPrototypeOf() {
                return Array.prototype
            }
        })],
        ['revoked Proxy', revoked],
        ['Proxy whose getPrototypeOf throws', () => new Proxy({}, {
            getPrototypeOf() {
                throw boom()
            }
        })],
        //ws1215d外審: 原型被改為null之真陣列、陣列之Proxy(回報一般物件之原型)亦為陣列(Array.isArray), 不得因原型判定而被當一般物件
        ['array with a null prototype', () => Object.setPrototypeOf([], null)],
        ['array with a null prototype and own keys', () => Object.assign(Object.setPrototypeOf([], null), { names: ['a.exe'] })],
        ['array with an Object.prototype prototype', () => Object.setPrototypeOf([], Object.prototype)],
        ['Proxy of an array that reports a plain prototype', () => new Proxy([], {
            getPrototypeOf() {
                return Object.prototype
            }
        })],
        ['Proxy of a null-prototype array', () => new Proxy(Object.setPrototypeOf([], null), {})],
        ['Proxy whose ownKeys throws', () => new Proxy({}, {
            ownKeys() {
                throw boom()
            }
        })],
        ['Proxy whose getOwnPropertyDescriptor throws', () => new Proxy({ names: ['a.exe'] }, {
            getOwnPropertyDescriptor() {
                throw boom()
            }
        })],
        ['getter of a key the function reads throws', () => ({
            get names() {
                throw boom()
            }
        })],
        ['getter of an unknown key throws (each own key is read at the call)', () => ({
            get zzz() {
                throw boom()
            }
        })],
        ['non-enumerable getter throws', () => Object.defineProperty({}, 'zzz', {
            get() {
                throw boom()
            },
            enumerable: false
        })],
        ['getter throws a non-Error value', () => ({
            get names() {
                throw 'secret-path-xyz' // eslint-disable-line no-throw-literal
            }
        })],
    ]

    describe(`callerOpt is not given (undefined, null): identical to the current behavior`, function() {

        it(`should give the same result and event sequence whether the key is omitted, undefined or null`, async function() {
            let snaps = []
            for (let v of ['omitted', undefined, null]) {
                let root = fx('absent')
                let F = mkFetch()
                let evs = []
                let outer = { pkgRoot: root, ...base(F), onTrace: (ev) => evs.push({ ...ev }), onProgress: (ev) => evs.push({ p: true, ...ev }) }
                if (v !== 'omitted') {
                    outer.callerOpt = v
                }
                let r = await fsEnsureBins(MF, outer)
                snaps.push({ res: resSnap(r, root), evs: san(evs, root), calls: F.calls.length })
            }
            //前提: 事件序列不是空的(含下載與就緒), 比對才有鑑別力
            assert.ok(snaps[0].evs.some((e) => e.type === 'download') && snaps[0].evs.some((e) => e.type === 'ready') && snaps[0].calls === 2, 'premise: a real download sequence')
            assert.strict.deepStrictEqual(snaps[1], snaps[0])
            assert.strict.deepStrictEqual(snaps[2], snaps[0])
        })

        //ws1215d外審F3: opt.callerOpt只讀外層之自有屬性(原型鏈上之callerOpt不採用、其存取器不執行), 與未給相同
        it(`should not use or run a callerOpt that is only on Object.prototype (inherited: same as not given)`, function() {
            let DEF = { fs, path }
            let plain = ensureBinsOpt(DEF, { pkgRoot: 'p' })
            let ran = 0
            let merged
            let mergedGetter
            Object.defineProperty(Object.prototype, 'callerOpt', { value: { offline: true, names: ['a.exe'] }, configurable: true, writable: true }) // eslint-disable-line no-extend-native -- 外審F3: 以原型污染驗只讀自有callerOpt, finally內刪除
            try {
                merged = ensureBinsOpt(DEF, { pkgRoot: 'p' })
            }
            finally {
                delete Object.prototype.callerOpt
            }
            Object.defineProperty(Object.prototype, 'callerOpt', { // eslint-disable-line no-extend-native -- 外審F3: 拋錯存取器之原型污染, finally內刪除
                get() {
                    ran++; throw new Error('inherited getter ran')
                },
                configurable: true
            })
            try {
                mergedGetter = ensureBinsOpt(DEF, { pkgRoot: 'p' })
            }
            finally {
                delete Object.prototype.callerOpt
            }
            assert.strict.deepStrictEqual(Object.keys(merged), Object.keys(plain))
            assert.ok(!Object.hasOwn(merged, 'offline') && !Object.hasOwn(merged, 'names'), 'an inherited callerOpt should not be adopted')
            assert.strictEqual(isCallerOptErr(catchSync(() => merged.fs)), false)
            assert.strictEqual(ran, 0)
            assert.strict.deepStrictEqual(Object.keys(mergedGetter), Object.keys(plain))
            assert.strictEqual(mergedGetter.fs, fs)
        })

        it(`should use the own callerOpt even when Object.prototype has another callerOpt`, function() {
            let DEF = { fs, path }
            let merged
            Object.defineProperty(Object.prototype, 'callerOpt', { value: { offline: true }, configurable: true, writable: true }) // eslint-disable-line no-extend-native -- 外審F3: 以原型污染驗只讀自有callerOpt, finally內刪除
            try {
                merged = ensureBinsOpt(DEF, { pkgRoot: 'p', callerOpt: { names: ['a.exe'] } })
            }
            finally {
                delete Object.prototype.callerOpt
            }
            assert.strict.deepStrictEqual(merged.names, ['a.exe'])
            assert.ok(!Object.hasOwn(merged, 'offline'))
        })

        it(`should not mutate the given opt`, async function() {
            let root = fx('nomut')
            let F = mkFetch()
            let outer = { pkgRoot: root, ...base(F), callerOpt: undefined }
            let keys = Object.keys(outer)
            await fsEnsureBins(MF, outer)
            assert.strict.deepStrictEqual(Object.keys(outer), keys)
            assert.ok('callerOpt' in outer && outer.callerOpt === undefined)
        })

    })

    describe(`callerOpt is a plain object: its own properties act as the opt the user gave`, function() {

        it(`should adopt the data properties (fetch, env, mirror, offline, cacheDir, names)`, async function() {
            let root = fx('data')
            let F = mkFetch()
            let cacheDir = path.join(root, 'my-cache')
            let r = await fsEnsureBins(MF, { pkgRoot: root, callerOpt: { ...base(F), cacheDir, names: ['b.exe'] } })
            assert.strict.deepStrictEqual(Object.keys(r), ['b.exe']) //names
            assert.ok(r['b.exe'].startsWith(cacheDir), `cacheDir should be adopted, got ${r['b.exe']}`)
            assert.strict.deepStrictEqual(F.calls, [urlOf('b.exe')]) //fetch與names
            assert.ok(fs.readFileSync(r['b.exe']).equals(bufB))
        })

        it(`should adopt an object with a null prototype`, async function() {
            let root = fx('nullproto')
            let F = mkFetch()
            let co = Object.assign(Object.create(null), base(F), { names: 'a.exe' })
            let r = await fsEnsureBins(MF, { pkgRoot: root, callerOpt: co })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe'])
            assert.strict.deepStrictEqual(F.calls, [urlOf('a.exe')])
        })

        it(`should adopt non-enumerable own properties`, async function() {
            let root = fx('nonenum')
            let F = mkFetch()
            let co = { ...base(F) }
            Object.defineProperty(co, 'names', { value: ['a.exe'], enumerable: false, writable: true, configurable: true })
            Object.defineProperty(co, 'fetch', { value: F.fetch, enumerable: false, writable: true, configurable: true })
            let r = await fsEnsureBins(MF, { pkgRoot: root, callerOpt: co })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe'])
            assert.strict.deepStrictEqual(F.calls, [urlOf('a.exe')])
        })

        it(`should skip a key that the own keys list but has no own descriptor (ghost key of a Proxy) and an accessor without a getter, as if not given`, async function() {
            let root = fx('ghost')
            let F = mkFetch()
            let target = { ...base(F), names: ['a.exe'] }
            Object.defineProperty(target, 'onProgress', { set() {}, enumerable: true, configurable: true }) // eslint-disable-line accessor-pairs -- 只有setter: 讀為undefined(未給)
            let co = new Proxy(target, {
                ownKeys(t) {
                    return [...Reflect.ownKeys(t), 'ghost']
                },
            })
            let r = await fsEnsureBins(MF, { pkgRoot: root, callerOpt: co })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe'])
            assert.strict.deepStrictEqual(F.calls, [urlOf('a.exe')])
        })

        it(`should read each own key once, with the callerOpt itself as this (accessors of read keys and of unknown keys)`, async function() {
            let root = fx('getter')
            let F = mkFetch()
            let reads = { names: 0, zzz: 0, fetch: 0 }
            let thisIs = {}
            let co = {
                get names() {
                    reads.names++
                    thisIs.names = this
                    return ['b.exe']
                },
                get zzz() {
                    reads.zzz++
                    thisIs.zzz = this
                    return 1
                },
                get fetch() {
                    reads.fetch++
                    thisIs.fetch = this
                    return F.fetch
                },
                ...Object.fromEntries(Object.entries(base(F)).filter(([k]) => k !== 'fetch')),
            }
            let r = await fsEnsureBins(MF, { pkgRoot: root, callerOpt: co })
            assert.strict.deepStrictEqual(Object.keys(r), ['b.exe'])
            assert.strict.deepStrictEqual(reads, { names: 1, zzz: 1, fetch: 1 })
            assert.ok(thisIs.names === co && thisIs.zzz === co && thisIs.fetch === co, 'this should be the callerOpt')
        })

        it(`should ignore the properties of the prototype chain and the Symbol keys (own descriptors only, no get or has traps)`, async function() {
            let root = fx('own-only')
            let F = mkFetch()
            let sym = Symbol('names')
            let symBoom = Symbol('boom')
            let traps = { get: 0, has: 0, desc: 0, ownKeys: 0 }
            let target = { ...base(F), names: ['a.exe'], [sym]: ['b.exe'] }
            Object.defineProperty(target, symBoom, {
                get() {
                    throw new Error('a Symbol key should not be read')
                },
                enumerable: true
            })
            let co = new Proxy(target, {
                get(t, k, rcv) {
                    traps.get++
                    return Reflect.get(t, k, rcv)
                },
                has(t, k) {
                    traps.has++
                    return Reflect.has(t, k)
                },
                getOwnPropertyDescriptor(t, k) {
                    traps.desc++
                    return Reflect.getOwnPropertyDescriptor(t, k)
                },
                ownKeys(t) {
                    traps.ownKeys++
                    return Reflect.ownKeys(t)
                },
            })
            let r = await fsEnsureBins(MF, { pkgRoot: root, callerOpt: co })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe']) //Symbol鍵之names不採用
            assert.strict.deepStrictEqual([traps.get, traps.has], [0, 0])
            assert.ok(traps.ownKeys >= 1 && traps.desc >= 1, 'premise: the traps of own keys are used')
        })

        it(`should not mutate the callerOpt or the given opt`, async function() {
            let root = fx('nomut2')
            let F = mkFetch()
            let co = { ...base(F), names: ['a.exe'] }
            let outer = { pkgRoot: root, callerOpt: co }
            let k1 = Object.keys(co)
            let v1 = k1.map((k) => co[k])
            await fsEnsureBins(MF, outer)
            assert.strict.deepStrictEqual(Object.keys(co), k1)
            assert.ok(k1.every((k, i) => co[k] === v1[i]))
            assert.strict.deepStrictEqual(Object.keys(outer), ['pkgRoot', 'callerOpt'])
            assert.ok(outer.callerOpt === co)
        })

    })

    describe(`pkgRoot, floatingManifestUrl and callerOpt inside callerOpt are not read or adopted`, function() {

        it(`should not read them (their accessors are never called) and should use the pkgRoot of the outer opt`, async function() {
            let root = fx('excluded')
            let other = never('other-root')
            let F = mkFetch()
            let reads = { pkgRoot: 0, floatingManifestUrl: 0, callerOpt: 0 }
            let co = {
                ...base(F),
                get pkgRoot() {
                    reads.pkgRoot++
                    return other
                },
                get floatingManifestUrl() {
                    reads.floatingManifestUrl++
                    return 42 //無效值: 若被讀取即E_ARG
                },
                get callerOpt() {
                    reads.callerOpt++
                    return { names: ['a.exe'] }
                },
            }
            let r = await fsEnsureBins(MF, { pkgRoot: root, callerOpt: co })
            assert.strict.deepStrictEqual(reads, { pkgRoot: 0, floatingManifestUrl: 0, callerOpt: 0 })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe', 'b.exe']) //內層callerOpt之names不採用
            assert.ok(r['a.exe'].startsWith(root), `should be under the outer pkgRoot, got ${r['a.exe']}`)
            assert.ok(!fs.existsSync(other), 'the pkgRoot inside callerOpt should not be used')
        })

        it(`should fail with E_ARG for the missing pkgRoot of the outer opt even if callerOpt has one`, async function() {
            let other = fx('callerOpt-pkgRoot')
            let F = mkFetch()
            let e = await catchErr(fsEnsureBins(MF, { callerOpt: { ...base(F), pkgRoot: other } }))
            assert.ok(e !== null && e.code === 'E_ARG' && e.message === 'fsEnsureBins: invalid opt.pkgRoot: must be a non-empty string', `got ${e && e.message}`)
            assert.strict.deepStrictEqual(F.calls, [])
        })

        it(`should keep the trust anchor: the floatingManifestUrl inside callerOpt is not used (floating mode)`, async function() {
            let root = fx('float')
            let evil = `${RAW}master/evil.json`
            let F = mkFetch({ [TRUNK_URL]: Buffer.from(JSON.stringify(MF_FLOAT)), [`${RAW}master/bin/a.exe`]: bufA, [evil]: Buffer.from(JSON.stringify({ schema: 1 })) })
            let r = await fsEnsureBins(MF_FLOAT, { pkgRoot: root, callerOpt: { ...base(F), floatingManifestUrl: evil } })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe'])
            assert.ok(F.calls.includes(TRUNK_URL), `the default trunk manifest url should be used: ${F.calls.join(' ')}`)
            assert.ok(!F.calls.includes(evil), 'the floatingManifestUrl inside callerOpt should not be fetched')
        })

    })

    //ws1215e F5採(b)(主控已定): callerOpt內之path、fs與pkgRoot、floatingManifestUrl、callerOpt同類, 不讀取、不採用(不執行其存取器); 基準清單之讀取位置與套件根只由套件端決定
    //測試需要之注入(替身fs、path)改走只供測試之通道(test/tools/ensureBinsInject.mjs: 併入ensureBinsOpt之defaults), 不經callerOpt
    //ws1215e-r1(主控裁示〈十〉1採A): crypto、Readable、pipeline、spawn與path、fs同類(皆為Core綁入上下文之Node內建模組注入鍵), 同樣不讀取、不採用(下方巢狀describe); 外層opt(套件端)之注入鍵不變
    describe(`fs and path inside callerOpt are not read or adopted (the baseline manifest location and the file access are decided by the package side)`, function() {

        let counted = (mod, box) => new Proxy(mod, {
            get(t, k, rcv) {
                box.n++; return Reflect.get(t, k, rcv)
            }
        })

        //KEYS4, ws1215e-r1增列之四個模組注入鍵; REAL為其內建值(併入defaults者); decoy為採用即可觀察之假替身(資料屬性形態), box.n為被讀取或被呼叫之次數(不採用則恆為0)
        let KEYS4 = ['crypto', 'Readable', 'pipeline', 'spawn']
        let REAL = { crypto, Readable, pipeline, spawn }
        let decoyBad = (what) => () => {
            throw new Error(`decoy ${what} used`)
        }
        //fakeHasher, 任何內容之雜湊皆為指定值(預設全0): 採用時清單之sha256對不上而E_HASH_MISMATCH, 與未給之下載成功可分辨; 指定為清單之值時則錯誤之內容亦被接受(見crypto專案)
        let fakeHasher = (hex = '0'.repeat(64)) => () => ({
            update() {
                return this
            },
            digest: () => hex,
        })
        let decoy = {
            crypto: (box) => counted({ createHash: fakeHasher() }, box),
            Readable: (box) => counted({ toWeb: decoyBad('Readable.toWeb'), fromWeb: decoyBad('Readable.fromWeb'), from: decoyBad('Readable.from') }, box),
            pipeline: (box) => (...a) => {
                box.n++; return decoyBad('pipeline')(...a)
            },
            //spawn只於解壓時使用, 本檔之下載流程不走到; 其「不採用」由存取器之讀取次數與無效值之處置驗證(見下方各形態)
            spawn: (box) => (...a) => {
                box.n++; return decoyBad('spawn')(...a)
            },
        }
        //mkExtra, 單一鍵之屬性描述子來源(不經展開, 存取器不被執行), 供withProps併入callerOpt
        let mkExtra = (k, d) => Object.defineProperty({}, k, { enumerable: true, configurable: true, ...d })
        let DECOY = { schema: 1, pkg: 'w-co', mode: 'pinned', repo: 'yuda-lyu/w-co', commit: COMMIT, files: [fE('c.exe', mkBuf(1500, 7))] }
        let writeManifest = (root, m) => {
            fs.mkdirSync(path.join(root, 'bin'), { recursive: true })
            fs.writeFileSync(path.join(root, 'bin', 'manifest.json'), JSON.stringify(m))
        }
        //withProps, 把extra之屬性描述子原樣定義到co(不經展開, 存取器不被執行)
        let withProps = (co, extra) => Object.defineProperties(co, Object.getOwnPropertyDescriptors(extra))
        //runWith, 以callerOpt(base加extra)跑一次完整之下載, 回傳結果、事件與請求之快照
        let runWith = async (extra, label) => {
            let root = fx(label)
            let F = mkFetch()
            let evs = []
            let co = withProps({ ...base(F), onTrace: (ev) => evs.push({ ...ev }) }, extra)
            let r = await fsEnsureBins(MF, { pkgRoot: root, callerOpt: co })
            return { res: resSnap(r, root), evs: san(evs, root), calls: F.calls.slice() }
        }

        //各形態: extra為要併入callerOpt之描述子來源, reads()回傳其被讀取之次數(皆須為0)
        let SHAPES = [
            ['data properties holding counted fs and path modules', () => {
                let b1 = { n: 0 }
                let b2 = { n: 0 }
                return { extra: { fs: counted(fs, b1), path: counted(path, b2) }, reads: () => b1.n + b2.n }
            }],
            ['accessors that count their reads', () => {
                let n = 0
                return {
                    extra: {
                        get fs() {
                            n++; return fs
                        },
                        get path() {
                            n++; return path
                        },
                    },
                    reads: () => n,
                }
            }],
            ['accessors that throw (a read would reject with E_ARG)', () => {
                let n = 0
                return {
                    extra: {
                        get fs() {
                            n++; throw boom()
                        },
                        get path() {
                            n++; throw boom()
                        },
                    },
                    reads: () => n,
                }
            }],
            ['non-enumerable accessors', () => {
                let n = 0
                return {
                    extra: Object.defineProperties({}, {
                        fs: {
                            get() {
                                n++; return fs
                            },
                            enumerable: false
                        },
                        path: {
                            get() {
                                n++; return path
                            },
                            enumerable: false
                        },
                    }),
                    reads: () => n,
                }
            }],
            ['invalid values (a direct opt.fs or opt.path of the same value is E_ARG)', () => ({ extra: { fs: {}, path: 1 }, reads: () => 0 })],
        ]
        for (let [label, make] of SHAPES) {
            it(`should not read them and should give the same result, events and requests as not given: ${label}`, async function() {
                let c = make()
                let plain = await runWith({}, 'fp-plain')
                //前提: 對照之情境為真正之下載序列, 比對才有鑑別力
                assert.ok(plain.calls.length === 2 && plain.evs.some((e) => e.type === 'download') && plain.evs.some((e) => e.type === 'ready'), 'premise: a real download sequence')
                let got = await runWith(c.extra, 'fp-given')
                assert.strictEqual(c.reads(), 0)
                assert.strict.deepStrictEqual(got, plain)
            })
        }

        it(`should not read them through a Proxy callerOpt (no descriptor read of fs, path, crypto, Readable, pipeline or spawn), while the other keys are read`, async function() {
            let F = mkFetch()
            let seen = []
            let co = new Proxy({ ...base(F), fs: counted(fs, { n: 0 }), path: counted(path, { n: 0 }), crypto: decoy.crypto({ n: 0 }), Readable: decoy.Readable({ n: 0 }), pipeline: decoy.pipeline({ n: 0 }), spawn: decoy.spawn({ n: 0 }), names: ['a.exe'] }, {
                getOwnPropertyDescriptor(t, k) {
                    seen.push(k); return Reflect.getOwnPropertyDescriptor(t, k)
                },
                get(t, k, rcv) {
                    seen.push(k); return Reflect.get(t, k, rcv)
                },
                has(t, k) {
                    seen.push(k); return Reflect.has(t, k)
                },
            })
            let r = await fsEnsureBins(MF, { pkgRoot: fx('fp-proxy'), callerOpt: co })
            assert.ok(seen.includes('names') && seen.includes('fetch'), `premise: the traps see the adopted keys, got ${seen.join(',')}`)
            for (let k of ['fs', 'path', ...KEYS4]) {
                assert.ok(!seen.includes(k), `${k} should not be read, got ${seen.join(',')}`)
            }
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe'])
        })

        it(`should keep reading the baseline manifest by the real fs: a fs inside callerOpt that serves another manifest is not used`, async function() {
            let root = fx('fp-decoy-fs')
            writeManifest(root, MF)
            let F = mkFetch()
            let box = { n: 0 }
            let decoyFs = new Proxy(fs, {
                get(t, k, rcv) {
                    box.n++
                    if (k === 'readFileSync') {
                        return (p, ...a) => (String(p).endsWith('manifest.json') ? JSON.stringify(DECOY) : t.readFileSync(p, ...a))
                    }
                    return Reflect.get(t, k, rcv)
                }
            })
            let r = await fsEnsureBins('bin/manifest.json', { pkgRoot: root, callerOpt: { ...base(F), fs: decoyFs } })
            assert.strictEqual(box.n, 0)
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe', 'b.exe'])
            assert.ok(r['a.exe'].startsWith(root), `should be under the outer pkgRoot, got ${r['a.exe']}`)
            assert.ok(!F.calls.some((u) => u.endsWith('c.exe')), 'the manifest of the decoy should not be used')
        })

        it(`should keep the location of the baseline manifest and the package root: a path inside callerOpt that redirects them is not used`, async function() {
            let root = fx('fp-decoy-path-root')
            let other = fx('fp-decoy-path-other')
            writeManifest(root, MF)
            writeManifest(other, DECOY)
            let F = mkFetch()
            let box = { n: 0 }
            let decoyPath = new Proxy(path, {
                get(t, k, rcv) {
                    box.n++
                    if (k === 'resolve') {
                        return (...a) => {
                            let p = t.resolve(...a)
                            return p.startsWith(root) ? t.join(other, p.slice(root.length)) : p
                        }
                    }
                    return Reflect.get(t, k, rcv)
                }
            })
            let r = await fsEnsureBins('bin/manifest.json', { pkgRoot: root, callerOpt: { ...base(F), path: decoyPath } })
            assert.strictEqual(box.n, 0)
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe', 'b.exe'])
            assert.ok(r['a.exe'].startsWith(root), `should be under the outer pkgRoot, got ${r['a.exe']}`)
            assert.ok(!fs.existsSync(path.join(other, 'bin-cache')), 'the redirected root should not be used')
            assert.ok(!F.calls.some((u) => u.endsWith('c.exe')), 'the manifest of the decoy should not be used')
        })

        it(`should keep validating a direct opt.fs, path, crypto, Readable, pipeline and spawn (the outer opt is the package side), unlike the ones inside callerOpt`, async function() {
            let F = mkFetch()
            for (let [k, v] of [['fs', {}], ['path', 1], ['crypto', 1], ['Readable', 1], ['pipeline', 1], ['spawn', 1]]) {
                let e = await catchErr(fsEnsureBins(MF, { pkgRoot: never(`fp-direct-${k}`), ...base(F), [k]: v }))
                assert.ok(e !== null && e.code === 'E_ARG' && e.step === 'argument' && e.message.startsWith('fsEnsureBins: invalid opt.'), `direct ${k}: got ${e && e.message}`)
            }
            assert.strict.deepStrictEqual(F.calls, [])
        })

        it(`ensureBinsOpt keeps the defaults for fs, path, crypto, Readable, pipeline and spawn whatever callerOpt gives, and still adopts the other keys`, function() {
            //主控裁示〈十〉1採A(ws1215e-r1): 六個模組注入鍵(fs、path與crypto、Readable、pipeline、spawn)之callerOpt內者一律不採用; 其餘(fetch、env、names、mirror等使用者設定)照舊採用
            let INJ = ['fs', 'path', ...KEYS4]
            let DEF = { fs, path, crypto, Readable, pipeline, spawn }
            let fakes = Object.fromEntries(INJ.map((k) => [k, { fake: k }]))
            let fakeFetch = () => {}
            let fakeEnv = { W_BIN_OFFLINE: '1' }
            let merged = ensureBinsOpt(DEF, { pkgRoot: 'p', callerOpt: { ...fakes, names: ['a.exe'], mirror: 'm', fetch: fakeFetch, env: fakeEnv } })
            for (let k of INJ) {
                assert.strictEqual(merged[k], DEF[k], `${k} of callerOpt should not be adopted`)
            }
            assert.strictEqual(merged.names.length, 1)
            assert.strictEqual(merged.mirror, 'm')
            assert.strictEqual(merged.fetch, fakeFetch)
            assert.strictEqual(merged.env, fakeEnv)
            //外層opt(套件端)之注入鍵不變: 照採用, 且外層優先於callerOpt(callerOpt內者為無效值亦不報錯)
            let invalid = Object.fromEntries(INJ.map((k) => [k, 1]))
            let outer = ensureBinsOpt(DEF, { pkgRoot: 'p', ...fakes, callerOpt: invalid })
            for (let k of INJ) {
                assert.strictEqual(outer[k], fakes[k], `${k} of the outer opt should be adopted`)
            }
            //合併結果之該鍵仍為defaults之資料屬性(不是存取器, 不帶callerOpt之值)
            let m2 = ensureBinsOpt(DEF, { callerOpt: fakes })
            for (let k of INJ) {
                let d = Object.getOwnPropertyDescriptor(m2, k)
                assert.strictEqual(d.value, DEF[k], k)
                assert.strictEqual(d.get, undefined, k)
            }
        })

        //ws1215e-r1(主控裁示〈十〉1採A): crypto、Readable、pipeline、spawn四鍵各自之形態(與上方fs、path之SHAPES同形: 結果、事件、請求與未給逐項相同, 且讀取次數為0)
        describe(`crypto, Readable, pipeline and spawn inside callerOpt are not read or adopted either (the same class as fs and path)`, function() {

            //各形態: make(k)回傳{ extra, reads }, extra為要併入callerOpt之描述子來源, reads()為被讀取或被呼叫之次數(皆須為0); 第3元為適用之鍵
            let SHAPES4 = [
                ['a data property holding a decoy that breaks the work when adopted', (k) => {
                    let box = { n: 0 }
                    return { extra: mkExtra(k, { value: decoy[k](box), writable: true }), reads: () => box.n }
                }, ['crypto', 'Readable', 'pipeline']],
                ['an accessor that counts its reads and returns the real module', (k) => {
                    let n = 0
                    return {
                        extra: mkExtra(k, {
                            get() {
                                n++; return REAL[k]
                            }
                        }),
                        reads: () => n,
                    }
                }, KEYS4],
                ['an accessor that throws (a read would reject with E_ARG)', (k) => {
                    let n = 0
                    return {
                        extra: mkExtra(k, {
                            get() {
                                n++; throw boom()
                            }
                        }),
                        reads: () => n,
                    }
                }, KEYS4],
                ['a non-enumerable accessor', (k) => {
                    let n = 0
                    return {
                        extra: mkExtra(k, {
                            get() {
                                n++; return REAL[k]
                            },
                            enumerable: false,
                        }),
                        reads: () => n,
                    }
                }, KEYS4],
                ['an invalid value (a direct opt value of the same kind is E_ARG)', (k) => ({ extra: mkExtra(k, { value: 1, writable: true }), reads: () => 0 }), KEYS4],
            ]
            for (let k of KEYS4) {
                for (let [label, make, applies] of SHAPES4) {
                    if (!applies.includes(k)) {
                        continue
                    }
                    it(`${k}: should not read it and should give the same result, events and requests as not given: ${label}`, async function() {
                        let c = make(k)
                        let plain = await runWith({}, `k4-plain-${k}`)
                        //前提: 對照之情境為真正之下載序列, 比對才有鑑別力
                        assert.ok(plain.calls.length === 2 && plain.evs.some((e) => e.type === 'download') && plain.evs.some((e) => e.type === 'ready'), 'premise: a real download sequence')
                        let got = await runWith(c.extra, `k4-given-${k}`)
                        assert.strictEqual(c.reads(), 0)
                        assert.strict.deepStrictEqual(got, plain)
                    })
                }
            }

            it(`crypto: a fake crypto inside callerOpt that vouches for any content does not make a wrong download pass (the outer opt.crypto of the package side would)`, async function() {
                let wrong = mkBuf(2000, 7) //與a.exe同大小而內容不同
                assert.ok(wrong.length === bufA.length && !wrong.equals(bufA) && sha(wrong) !== sha(bufA), 'premise: same size, different content and hash')
                let attempt = async (label, make) => {
                    let root = fx(label)
                    let F = mkFetch({ [urlOf('a.exe')]: wrong })
                    let box = { n: 0 }
                    let fake = counted({ createHash: fakeHasher(sha(bufA)) }, box) //對任何內容回清單之sha256
                    let opt = make(fake, base(F, { names: ['a.exe'] }))
                    let e = await catchErr(fsEnsureBins(MF, { pkgRoot: root, ...opt }))
                    return { e, box, root }
                }
                //前提(對照): 套件端以外層opt給之假crypto被採用而錯誤之內容通過, 才能證明下列之被拒是因callerOpt內者未被採用
                let outer = await attempt('k4-crypto-outer', (fake, s) => ({ ...s, crypto: fake }))
                assert.ok(outer.e === null, `premise: the fake crypto of the outer opt should vouch for the wrong content, got ${outer.e && outer.e.code}`)
                assert.ok(outer.box.n > 0, 'premise: the fake crypto of the outer opt is used')
                let plain = await attempt('k4-crypto-plain', (fake, s) => s)
                assert.ok(plain.e !== null && plain.e.code === 'E_HASH_MISMATCH', `a wrong download should be rejected, got ${plain.e && plain.e.code}`)
                let given = await attempt('k4-crypto-caller', (fake, s) => ({ callerOpt: { ...s, crypto: fake } }))
                assert.strictEqual(given.box.n, 0)
                assert.ok(given.e !== null && given.e.code === 'E_HASH_MISMATCH', `the wrong download should still be rejected, got ${given.e && given.e.code}`)
                assert.strict.deepStrictEqual(errSnap(given.e, given.root), errSnap(plain.e, plain.root))
            })

        })

        describe(`the test-only injection channel (test/tools/ensureBinsInject.mjs): the defaults of ensureBinsOpt, not callerOpt`, function() {

            it(`should use the injected fs and path, and never the ones inside callerOpt`, async function() {
                let F = mkFetch()
                let inj = { fs: { n: 0 }, path: { n: 0 } }
                let cal = { fs: { n: 0 }, path: { n: 0 } }
                let r = await runInject(MF, { pkgRoot: fx('inj'), callerOpt: { ...base(F), fs: counted(fs, cal.fs), path: counted(path, cal.path) } }, { fs: counted(fs, inj.fs), path: counted(path, inj.path) })
                assert.strict.deepStrictEqual(Object.keys(r), ['a.exe', 'b.exe'])
                assert.ok(inj.fs.n > 0 && inj.path.n > 0, `the injected modules should be used, got ${JSON.stringify(inj)}`)
                assert.ok(cal.fs.n === 0 && cal.path.n === 0, `the modules of callerOpt should not be used, got ${JSON.stringify(cal)}`)
            })

            it(`should run the same flow as fsEnsureBins when nothing is injected (guards the drift of the channel)`, async function() {
                let snaps = []
                for (let mode of ['public', 'channel']) {
                    let root = fx(`inj-same-${mode}`)
                    let F = mkFetch()
                    let evs = []
                    let opt = { pkgRoot: root, callerOpt: { ...base(F), onTrace: (ev) => evs.push({ ...ev }) } }
                    let r = mode === 'public' ? await fsEnsureBins(MF, opt) : await runInject(MF, opt)
                    snaps.push({ res: resSnap(r, root), evs: san(evs, root), calls: F.calls.slice() })
                }
                assert.ok(snaps[0].calls.length === 2 && snaps[0].evs.some((e) => e.type === 'download'), 'premise: a real download sequence')
                assert.strict.deepStrictEqual(snaps[1], snaps[0])
            })

            it(`should not be reachable from the package entry: src/index.mjs exports fsEnsureBins and fsEnsureBinsBudget but not ensureBinsOpt (the owner of the defaults)`, function() {
                let lines = fs.readFileSync('src/index.mjs', 'utf8').split(/\r?\n/)
                let exportsOf = (name) => lines.filter((s) => /^\s*export\b/.test(s) && s.includes(name))
                //前提(已知正例): 掃得到對外之fsEnsureBins、fsEnsureBinsBudget與fsEnsureBinsCore之匯出列, 掃描才有鑑別力
                assert.ok(lines.length > 100 && exportsOf('./fsEnsureBins.mjs').length === 1 && exportsOf('./fsEnsureBinsBudget.mjs').length === 1 && exportsOf('./fsEnsureBinsCore.mjs').length === 1, 'premise: the scan sees the known export lines')
                assert.strictEqual(exportsOf('ensureBinsOpt').length, 0)
                assert.strictEqual(lines.filter((s) => /^\s*export\b/.test(s) && /from\s+'\.\/_/.test(s)).length, 0, 'no internal module (leading underscore) is exported')
            })

            it(`should let the unusable callerOpt marker beat an injected fs (E_ARG with the fixed message, the injected fs untouched)`, async function() {
                let F = mkFetch()
                let box = { n: 0 }
                let e = await catchErr(runInject('bin/manifest.json', { pkgRoot: never('inj-marker'), callerOpt: 'x' }, { fs: counted(fs, box) }))
                eArg(e, 'marker through the channel')
                assert.strictEqual(box.n, 0)
                assert.strict.deepStrictEqual(F.calls, [])
            })

        })

    })

    describe(`callerOpt is not a plain object or is unreadable: E_ARG with the fixed message`, function() {

        for (let [label, make] of INVALID) {

            it(`fsEnsureBins rejects (not throws) with the fixed error before reading the manifest or touching the disk: ${label}`, async function() {
                let root = never('invalid')
                let F = mkFetch()
                let evs = []
                let touched = 0
                let spyFs = new Proxy(fs, {
                    get(t, k, rcv) {
                        touched++; return Reflect.get(t, k, rcv)
                    }
                })
                //前提(對照): 同一份清單檔路徑(不存在)於有效之callerOpt時不是E_ARG, 才能證明invalid之案是先於讀清單(fs之替身經只供測試之注入通道, 不經callerOpt)
                let ctl = await catchErr(runInject('bin/manifest.json', { pkgRoot: root, callerOpt: base(F) }, { fs: spyFs }))
                assert.ok(ctl !== null && ctl.code !== 'E_ARG', `premise: a valid callerOpt reads the manifest first, got ${ctl && ctl.code}`)
                touched = 0
                let pm = null
                assert.doesNotThrow(() => {
                    pm = fsEnsureBins('bin/manifest.json', { pkgRoot: root, fs: spyFs, fetch: F.fetch, onTrace: (ev) => evs.push({ ...ev }), callerOpt: make() })
                })
                let e = await catchErr(pm)
                eArg(e, label)
                assert.ok(!JSON.stringify([e.message, e.rejectText]).includes('secret-path-xyz'), 'should not leak the value of the error')
                assert.strict.deepStrictEqual(F.calls, [])
                assert.ok(touched === 0, `the injected fs should not be used, touched ${touched}`)
                assert.ok(!fs.existsSync(root), 'should not create the folder of pkgRoot')
                assert.strict.deepStrictEqual(evs.map((ev) => [ev.type, ev.ok, ev.code]), [['settle', false, 'E_ARG']]) //onTrace: 失敗出口照常通知settle
            })

            it(`fsEnsureBinsBudget throws synchronously with the fixed error: ${label}`, function() {
                let e = catchSync(() => fsEnsureBinsBudget('bin/manifest.json', { pkgRoot: never('invalid-budget'), callerOpt: make() }))
                eArg(e, label, false)
                assert.ok(!JSON.stringify([e.message, e.rejectText]).includes('secret-path-xyz'), 'should not leak the value of the error')
            })

        }

        it(`should keep the message with the prefix and the cause when the opt itself is unreadable (distinguished from callerOpt)`, async function() {
            let F = mkFetch()
            let e = await catchErr(fsEnsureBins(MF, {
                pkgRoot: never('outer'),
                fetch: F.fetch,
                get names() {
                    throw boom()
                }
            }))
            assert.ok(e !== null && e.code === 'E_ARG' && e.step === 'argument', `got ${e && e.code}`)
            assert.ok(e.message === `fsEnsureBins: ${MSG}`, `got ${e.message}`)
            assert.ok(Object.prototype.hasOwnProperty.call(e, 'cause'), 'the cause is kept for the opt itself')
        })

        it(`should read each own key of a plain callerOpt at the call, so a throwing getter of any key rejects (read once)`, async function() {
            let F = mkFetch()
            let reads = 0
            let co = {
                ...base(F),
                get zzz() {
                    reads++; throw new Error('x')
                }
            }
            let e = await catchErr(fsEnsureBins(MF, { pkgRoot: never('eager'), callerOpt: co }))
            eArg(e, 'throwing getter')
            assert.strict.deepStrictEqual(reads, 1)
            assert.strict.deepStrictEqual(F.calls, [])
        })

    })

    describe(`a key given in both the outer opt and callerOpt: the outer opt wins; outer undefined counts as not given`, function() {

        it(`should take names from the outer opt and not read the key of callerOpt`, async function() {
            let root = fx('outer-wins')
            let F = mkFetch()
            let reads = 0
            let co = {
                ...base(F),
                get names() {
                    reads++; return ['b.exe']
                }
            }
            let r = await fsEnsureBins(MF, { pkgRoot: root, names: ['a.exe'], callerOpt: co })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe'])
            assert.strict.deepStrictEqual(F.calls, [urlOf('a.exe')])
            assert.strict.deepStrictEqual(reads, 0)
        })

        it(`should take names from callerOpt when the outer opt gives undefined`, async function() {
            let root = fx('outer-undefined')
            let F = mkFetch()
            let r = await fsEnsureBins(MF, { pkgRoot: root, names: undefined, callerOpt: { ...base(F), names: ['b.exe'] } })
            assert.strict.deepStrictEqual(Object.keys(r), ['b.exe'])
        })

        it(`should treat the outer null as given (null is not undefined): callerOpt names are not taken`, async function() {
            let root = fx('outer-null')
            let F = mkFetch()
            let r = await fsEnsureBins(MF, { pkgRoot: root, names: null, callerOpt: { ...base(F), names: ['b.exe'] } })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe', 'b.exe']) //names為null即取全部
        })

        it(`should let the outer injected fetch win over the fetch of callerOpt, and use the fetch of callerOpt when the outer has none`, async function() {
            let FA = mkFetch()
            let FB = mkFetch()
            await fsEnsureBins(MF, { pkgRoot: fx('inj-outer'), ...base(FA), names: ['a.exe'], callerOpt: { ...base(FB) } })
            assert.strict.deepStrictEqual([FA.calls.length, FB.calls.length], [1, 0])
            await fsEnsureBins(MF, { pkgRoot: fx('inj-caller'), callerOpt: { ...base(FB), names: ['a.exe'] } })
            assert.strict.deepStrictEqual([FA.calls.length, FB.calls.length], [1, 1])
        })

        //ws1215e(第1215輪E段F5採(b)): callerOpt內之fs、path不讀取、不採用(見下一個describe); 注入之fs只來自套件端之外層opt(或只供測試之注入通道), 外層優先之判定不再與callerOpt之fs競爭
        it(`should take an injected module (fs) from the outer opt, never from callerOpt (the fs of callerOpt is not read)`, async function() {
            let uses = { caller: 0, outer: 0 }
            let spy = (key) => new Proxy(fs, {
                get(t, k, rcv) {
                    uses[key]++; return Reflect.get(t, k, rcv)
                }
            })
            let F = mkFetch()
            await fsEnsureBins(MF, { pkgRoot: fx('fs-caller'), callerOpt: { ...base(F), fs: spy('caller'), names: ['a.exe'] } })
            assert.ok(uses.caller === 0, `the fs of callerOpt should not be used, got ${JSON.stringify(uses)}`)
            await fsEnsureBins(MF, { pkgRoot: fx('fs-outer'), fs: spy('outer'), callerOpt: { ...base(F), fs: spy('caller'), names: ['a.exe'] } })
            assert.ok(uses.outer > 0 && uses.caller === 0, `the outer fs should be used, got ${JSON.stringify(uses)}`)
        })

        it(`should take the env of callerOpt (offline by W_BIN_OFFLINE) and not connect`, async function() {
            let F = mkFetch()
            let e = await catchErr(fsEnsureBins(MF, { pkgRoot: fx('env-caller'), callerOpt: { fetch: F.fetch, mirror: '', env: { W_BIN_OFFLINE: '1' } } }))
            assert.ok(e !== null && e.code === 'E_OFFLINE_MISSING', `got ${e && e.code}`)
            assert.strict.deepStrictEqual(F.calls, [])
        })

    })

    describe(`an invalid value of a key inside callerOpt is handled as if given directly`, function() {

        let SECURITY = [
            ['mirror', 5],
            ['offline', 'yes'],
            ['fetch', 'x'],
            ['names', [1]],
            ['names', ['']],
            ['cacheDir', ''],
            ['cacheDir', 'a\0b'],
            ['env', null],
            //spawn自ws1215e-r1起為callerOpt內不讀取、不採用之鍵(主控裁示〈十〉1採A), 無效值不報錯: 移至「crypto, Readable, pipeline and spawn inside callerOpt…」describe之「an invalid value」形態; 直接給在外層opt之無效spawn仍E_ARG(見「should keep validating a direct opt.fs…」案)
        ]
        for (let [k, v] of SECURITY) {
            it(`security key ${k} = ${typeof v === 'string' ? JSON.stringify(v) : String(v)}: same E_ARG as direct, and the message does not mention callerOpt`, async function() {
                let F = mkFetch()
                let pair = []
                for (let mode of ['direct', 'caller']) {
                    let root = never(`sec-${k}-${mode}`)
                    let e = await catchErr(give(mode, MF, root, { ...base(F), [k]: v }))
                    assert.ok(e !== null && e.code === 'E_ARG', `${mode}: should be E_ARG, got ${e && e.code}`)
                    assert.ok(!/callerOpt/i.test(`${e.message} ${e.rejectText}`), 'the message should not mention callerOpt')
                    pair.push(errSnap(e, root))
                }
                assert.strict.deepStrictEqual(pair[1], pair[0])
                assert.strict.deepStrictEqual(F.calls, [])
            })
        }

        for (let [k, v] of [['onProgress', 5], ['stallMs', -1], ['totalMs', 'x'], ['maxAttempts', 0], ['retryDelayMs', 'x'], ['onTrace', 'x']]) {
            it(`non-security key ${k} = ${JSON.stringify(v)}: treated as not given (default), same result as direct`, async function() {
                let snaps = []
                for (let mode of ['direct', 'caller']) {
                    let root = fx(`nonsec-${k}-${mode}`)
                    let F = mkFetch()
                    let r = await give(mode, MF, root, { ...base(F), [k]: v })
                    snaps.push({ res: resSnap(r, root), calls: F.calls.length })
                }
                assert.ok(snaps[0].calls === 2, 'premise: files are downloaded')
                assert.strict.deepStrictEqual(snaps[1], snaps[0])
            })
        }

    })

    describe(`differential: the same settings given directly or by callerOpt give the same result, events and error fields`, function() {

        //run, 同一組情境於兩種給法各跑一遍(各自之根與fake fetch), 取結果或錯誤之快照與事件
        let run = async (mode, scenario) => {
            let root = fx(`diff-${mode}`)
            let F = mkFetch(scenario.routes || {})
            let evs = []
            let settings = { ...base(F), onTrace: (ev) => evs.push({ ...ev }), onProgress: (ev) => evs.push({ p: true, ...ev }), ...(scenario.settings ? scenario.settings(root) : {}) }
            if (scenario.prepare) {
                scenario.prepare(root, F)
            }
            let out = []
            for (let i = 0; i < (scenario.times || 1); i++) {
                try {
                    let r = await give(mode, scenario.manifest || MF, root, settings)
                    out.push({ ok: true, res: resSnap(r, root) })
                }
                catch (e) {
                    out.push({ ok: false, err: errSnap(e, root) })
                }
            }
            return { out, evs: san(evs, root), calls: F.calls.map((u) => u) }
        }

        let mirrorFiles = (root) => {
            let md = path.join(root, 'the-mirror')
            for (let [name, b] of [['a.exe', bufA], ['b.exe', bufB]]) {
                let fd = path.join(md, 'w-co', sha(b))
                fs.mkdirSync(fd, { recursive: true })
                fs.writeFileSync(path.join(fd, name), b)
            }
            return md
        }

        let SCENARIOS = [
            { name: 'fresh download of both files, then the cache hit', times: 2, expect: { download: true } },
            { name: 'names selects one file', settings: () => ({ names: ['b.exe'] }), expect: { download: true } },
            { name: 'local mirror hit', settings: (root) => ({ mirror: mirrorFiles(root) }), expect: { mirror: true } },
            { name: 'E_HASH_MISMATCH of a.exe', routes: { [urlOf('a.exe')]: mkBuf(2000, 7) }, expect: { code: 'E_HASH_MISMATCH' } },
            { name: 'E_HTTP of a.exe (404)', routes: { [urlOf('a.exe')]: undefined }, expect: { code: 'E_HTTP' } },
            { name: 'E_OFFLINE_MISSING (offline, nothing in the cache or the mirror)', settings: () => ({ offline: true }), expect: { code: 'E_OFFLINE_MISSING' } },
            { name: 'E_ARG of an unknown name', settings: () => ({ names: ['zzz.exe'] }), expect: { code: 'E_ARG' } },
        ]
        for (let sc of SCENARIOS) {
            it(`${sc.name}`, async function() {
                let d = await run('direct', sc)
                let c = await run('caller', sc)
                //前提: 情境確為所稱之形(結果或錯誤碼、事件), 比對才有鑑別力
                if (sc.expect.code) {
                    assert.ok(d.out.every((o) => !o.ok && o.err.code === sc.expect.code), `premise: ${sc.expect.code}, got ${JSON.stringify(d.out.map((o) => o.ok ? 'ok' : o.err.code))}`)
                }
                else {
                    assert.ok(d.out.every((o) => o.ok), 'premise: success')
                }
                if (sc.expect.download) {
                    assert.ok(d.evs.some((e) => e.type === 'download') && d.evs.some((e) => e.type === 'settle'), 'premise: download events')
                }
                if (sc.expect.mirror) {
                    assert.ok(d.evs.some((e) => e.type === 'mirror' && e.result === 'ok') && d.calls.length === 0, 'premise: mirror hit without a request')
                }
                assert.strict.deepStrictEqual(c.out, d.out)
                assert.strict.deepStrictEqual(c.evs, d.evs)
                assert.strict.deepStrictEqual(c.calls, d.calls)
            })
        }

        it(`should have the discriminating power: a different setting by callerOpt gives a different snapshot`, async function() {
            let d = await run('direct', { settings: () => ({}) })
            let c = await run('caller', { settings: () => ({ names: ['b.exe'] }) })
            assert.notDeepStrictEqual(c.out, d.out)
            assert.notDeepStrictEqual(c.calls, d.calls)
        })

    })

    describe(`same-process sharing is judged on the merged settings`, function() {

        let twoCalls = async (secondOpt) => {
            let root = fx('share')
            let F = mkFetch()
            let gate = deferred()
            F.setGate(gate)
            let evs1 = []
            let evs2 = []
            let j1 = deferred()
            let j2 = deferred()
            let p1 = fsEnsureBins(MF, {
                pkgRoot: root,
                ...base(F),
                names: ['a.exe'],
                onTrace: (ev) => {
                    evs1.push({ ...ev }); if (ev.type === 'job') {
                        j1.resolve()
                    }
                }
            })
            await j1.promise //第1次已登記取得(事件同步, 不以延時)
            let p2 = fsEnsureBins(MF, {
                pkgRoot: root,
                callerOpt: {
                    ...base(F),
                    names: ['a.exe'],
                    ...secondOpt,
                    onTrace: (ev) => {
                        evs2.push({ ...ev }); if (ev.type === 'job') {
                            j2.resolve()
                        }
                    }
                }
            })
            await j2.promise
            gate.resolve()
            await Promise.all([p1, p2])
            return { modes: [evs1.find((e) => e.type === 'job').mode, evs2.find((e) => e.type === 'job').mode], calls: F.calls.filter((u) => u === urlOf('a.exe')).length }
        }

        it(`should share one get between a direct call and a callerOpt call with the same merged settings`, async function() {
            let r = await twoCalls({})
            assert.strict.deepStrictEqual(r, { modes: ['new', 'join'], calls: 1 })
        })

        it(`should not share when a setting given by callerOpt differs (retryDelayMs)`, async function() {
            let r = await twoCalls({ retryDelayMs: 11 })
            assert.strict.deepStrictEqual(r.modes, ['new', 'new'])
        })

    })

    describe(`ensureBinsOpt (the single owner of the merge): the failure marker, untouched inputs and the default env`, function() {

        let DEF = { fs, path }

        it(`should give an enumerable and configurable accessor fs that throws the marker error when callerOpt is unusable`, function() {
            let o = ensureBinsOpt(DEF, { pkgRoot: 'p', callerOpt: 'x' })
            let d = Object.getOwnPropertyDescriptor(o, 'fs')
            assert.strictEqual(typeof d.get, 'function')
            assert.strictEqual(d.enumerable, true)
            assert.strictEqual(d.configurable, true)
            let e = catchSync(() => o.fs)
            assert.ok(e instanceof Error && isCallerOptErr(e))
            //其他鍵照舊
            assert.strictEqual(o.pkgRoot, 'p')
            assert.strictEqual(o.path, path)
        })

        it(`should keep the marker through a spread copy of the merged object (an enumerable fs is not dropped, so no fallback to the default fs)`, function() {
            let o = ensureBinsOpt(DEF, { pkgRoot: 'p', callerOpt: 5 })
            assert.ok(Object.keys(o).includes('fs'))
            let e = catchSync(() => ({ ...o }))
            assert.ok(e !== null && isCallerOptErr(e))
        })

        it(`should let the marker fs be redefined and deleted (configurable)`, function() {
            let o = ensureBinsOpt(DEF, { callerOpt: [] })
            assert.strictEqual(Reflect.deleteProperty(o, 'fs'), true)
            assert.ok(!('fs' in o))
            let o2 = ensureBinsOpt(DEF, { callerOpt: [] })
            Object.defineProperty(o2, 'fs', { value: fs, enumerable: true, writable: true, configurable: true })
            assert.strictEqual(o2.fs, fs)
        })

        it(`should create a distinct marker error per call and recognize only its own`, function() {
            let o1 = ensureBinsOpt(DEF, { callerOpt: 'x' })
            let o2 = ensureBinsOpt(DEF, { callerOpt: 'x' })
            let e1 = catchSync(() => o1.fs)
            let e2 = catchSync(() => o2.fs)
            assert.ok(isCallerOptErr(e1) && isCallerOptErr(e2) && e1 !== e2)
            for (let v of [new Error('invalid callerOpt'), new Error(), 'invalid callerOpt', null, undefined, 0, {}]) {
                assert.strictEqual(isCallerOptErr(v), false)
            }
        })

        it(`should not mark a usable callerOpt (fs stays the default data property)`, function() {
            let o = ensureBinsOpt(DEF, { callerOpt: { names: ['a.exe'] } })
            let d = Object.getOwnPropertyDescriptor(o, 'fs')
            assert.strictEqual(d.value, fs)
            assert.strictEqual(d.get, undefined)
        })

        it(`should give the adopted keys as plain writable, enumerable and configurable data properties`, function() {
            let o = ensureBinsOpt(DEF, { callerOpt: { names: ['a.exe'], mirror: '' } })
            for (let k of ['names', 'mirror']) {
                let d = Object.getOwnPropertyDescriptor(o, k)
                assert.strict.deepStrictEqual([d.writable, d.enumerable, d.configurable], [true, true, true], k)
            }
        })

        it(`should not write to the given opt or callerOpt (frozen inputs are accepted and left unchanged)`, function() {
            let names = ['a.exe']
            let co = Object.freeze({
                names,
                mirror: '',
                get offline() {
                    return false
                }
            })
            let opt = Object.freeze({ pkgRoot: 'p', callerOpt: co })
            let before = Object.getOwnPropertyDescriptors(co)
            let o = ensureBinsOpt(DEF, opt)
            assert.strict.deepStrictEqual(Object.getOwnPropertyDescriptors(co), before)
            assert.strictEqual(opt.callerOpt, co)
            assert.strict.deepStrictEqual(Object.keys(opt), ['pkgRoot', 'callerOpt'])
            assert.ok(!('callerOpt' in o))
            assert.strictEqual(o.names, names)
            assert.strictEqual(o.mirror, '')
            assert.strictEqual(o.offline, false)
            assert.strictEqual(o.fs, fs)
            assert.strictEqual(o.pkgRoot, 'p')
        })

        it(`should run fsEnsureBins and fsEnsureBinsBudget with a frozen opt and a frozen callerOpt`, async function() {
            let root = fx('frozen')
            let F = mkFetch()
            let co = Object.freeze({ ...base(F), names: ['a.exe'] })
            let r = await fsEnsureBins(MF, Object.freeze({ pkgRoot: root, callerOpt: co }))
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe'])
            assert.strict.deepStrictEqual(F.calls, [urlOf('a.exe')])
            let co2 = Object.freeze({ env: {}, mirror: '', offline: false, totalMs: 1000, names: ['a.exe'] })
            let v = fsEnsureBinsBudget(MF, Object.freeze({ pkgRoot: '.', callerOpt: co2 }))
            assert.strict.deepStrictEqual(v, fsEnsureBinsBudget(MF, { pkgRoot: '.', env: {}, mirror: '', offline: false, totalMs: 1000, names: ['a.exe'] }))
        })

        it(`should read process.env when neither the opt nor callerOpt gives env (fsEnsureBinsBudget)`, function() {
            let old = process.env.W_BIN_MIRROR
            let viaEnv, viaEnvCaller
            try {
                process.env.W_BIN_MIRROR = 'the-mirror'
                viaEnv = fsEnsureBinsBudget(MF, { pkgRoot: '.', offline: false, totalMs: 1000 })
                viaEnvCaller = fsEnsureBinsBudget(MF, { pkgRoot: '.', callerOpt: { offline: false, totalMs: 1000 } })
            }
            finally {
                if (old === undefined) {
                    delete process.env.W_BIN_MIRROR
                }
                else {
                    process.env.W_BIN_MIRROR = old
                }
            }
            let viaMirror = fsEnsureBinsBudget(MF, { pkgRoot: '.', env: {}, mirror: 'the-mirror', offline: false, totalMs: 1000 })
            let none = fsEnsureBinsBudget(MF, { pkgRoot: '.', env: {}, mirror: '', offline: false, totalMs: 1000 })
            //前提: 有無鏡像之預算不同, 比對才有鑑別力
            assert.ok(viaMirror !== none, `premise: the budget differs with and without a mirror, got ${viaMirror} and ${none}`)
            assert.strictEqual(viaEnv, viaMirror)
            assert.strictEqual(viaEnvCaller, viaMirror)
        })

    })

    describe(`fsEnsureBinsBudget`, function() {

        let SETS = [
            { totalMs: 1000, mirror: '', offline: false },
            { totalMs: 1000, mirror: '', offline: false, names: ['a.exe'] },
            { totalMs: 1000, mirror: '', offline: false, concurrent: true },
            { totalMs: 1000, mirror: 'the-mirror', offline: false },
            { mirror: '', offline: false },
            { totalMs: 1000, mirror: '', offline: false, names: [] },
        ]

        it(`should give the same budget whether the settings are given directly or by callerOpt`, function() {
            let vals = []
            for (let s of SETS) {
                let direct = fsEnsureBinsBudget(MF, { pkgRoot: '.', env: {}, ...s })
                let caller = fsEnsureBinsBudget(MF, { pkgRoot: '.', callerOpt: { env: {}, ...s } })
                assert.strict.deepStrictEqual(caller, direct)
                vals.push(direct)
            }
            assert.ok(new Set(vals).size >= 4, `premise: the budgets differ across the settings, got ${vals.join(',')}`)
        })

        it(`should let the outer opt win and not read pkgRoot, floatingManifestUrl or callerOpt inside callerOpt`, function() {
            let reads = 0
            let co = {
                env: {},
                mirror: '',
                offline: false,
                totalMs: 1000,
                get pkgRoot() {
                    reads++; return 5
                },
                get floatingManifestUrl() {
                    reads++; return 42
                },
                get callerOpt() {
                    reads++; return 7
                },
                get names() {
                    reads++; return ['b.exe']
                },
            }
            let v = fsEnsureBinsBudget(MF, { pkgRoot: '.', names: ['a.exe'], callerOpt: co })
            assert.strict.deepStrictEqual(v, fsEnsureBinsBudget(MF, { pkgRoot: '.', env: {}, mirror: '', offline: false, totalMs: 1000, names: ['a.exe'] }))
            assert.strict.deepStrictEqual(reads, 0)
        })

        it(`should keep E_ARG for an invalid key of callerOpt as for the opt (not mentioning callerOpt)`, function() {
            let e1 = catchSync(() => fsEnsureBinsBudget(MF, { pkgRoot: '.', env: {}, mirror: 5 }))
            let e2 = catchSync(() => fsEnsureBinsBudget(MF, { pkgRoot: '.', callerOpt: { env: {}, mirror: 5 } }))
            assert.ok(e1 !== null && e1.code === 'E_ARG')
            assert.strict.deepStrictEqual(errSnap(e2, '.'), errSnap(e1, '.'))
            assert.ok(!/callerOpt/i.test(e2.message))
        })

        //ws1215e F5採(b): fsEnsureBinsBudget亦不讀callerOpt內之fs、path(同一個ensureBinsOpt), 拋錯存取器與無效值皆與未給相同
        //ws1215e-r1(主控裁示〈十〉1採A): crypto、Readable、pipeline、spawn同
        it(`should not read fs, path, crypto, Readable, pipeline or spawn inside callerOpt (accessors that throw, invalid values): the budget equals the one without them`, function() {
            let reads = 0
            let KEYS6 = ['fs', 'path', 'crypto', 'Readable', 'pipeline', 'spawn']
            let co = {
                env: {},
                mirror: '',
                offline: false,
                totalMs: 1000,
            }
            for (let k of KEYS6) {
                Object.defineProperty(co, k, {
                    get() {
                        reads++; throw boom()
                    },
                    enumerable: true,
                    configurable: true,
                })
            }
            let plain = fsEnsureBinsBudget(MF, { pkgRoot: '.', env: {}, mirror: '', offline: false, totalMs: 1000 })
            assert.strictEqual(fsEnsureBinsBudget(MF, { pkgRoot: '.', callerOpt: co }), plain)
            assert.strictEqual(reads, 0)
            assert.strictEqual(fsEnsureBinsBudget(MF, { pkgRoot: '.', callerOpt: { env: {}, mirror: '', offline: false, totalMs: 1000, ...Object.fromEntries(KEYS6.map((k) => [k, 1])) } }), plain)
            //對照: 直接給在外層opt之無效fs仍為E_ARG
            let e = catchSync(() => fsEnsureBinsBudget(MF, { pkgRoot: '.', env: {}, mirror: '', offline: false, totalMs: 1000, fs: {} }))
            assert.ok(e !== null && e.code === 'E_ARG', `direct opt.fs should still be E_ARG, got ${e && e.code}`)
        })

    })

})
