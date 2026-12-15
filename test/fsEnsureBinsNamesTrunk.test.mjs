import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import { spawn } from 'child_process'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import fsEnsureBinsCore, { fsEnsureBinsBudgetCore } from '../src/fsEnsureBinsCore.mjs'


//ws1215c第6項: opt.names含不在「採用之清單」內之名稱時之錯誤碼(規則見sgud/rule/rulebook_bin.md之R-BIN-ENSURE-01)
//採用之清單為主幹清單('remote')或其鏡像副本('mirror-last'; 皆非傳入之基準清單)且所有未知之名稱皆在基準清單內 → E_MANIFEST(step 'manifest'、field 'names', 固定訊息, 不帶名稱、網址、路徑):
//  呼叫端要求之名稱(隨套件版本)與主幹清單不符, 不是名稱之引數錯誤; 其餘(名稱兩份清單皆無、混合之情形、採用基準清單〔釘選模式、主幹取不到而退回〕)維持E_ARG; names未給不受影響; fsEnsureBinsBudget不變
//全部不連網: 清單與檔案之https網址一律經注入之fake fetch(以Response回應)


describe(`fsEnsureBins opt.names not in the adopted trunk manifest (ws1215c item 6)`, function() {
    this.timeout(60000)

    let FD = path.resolve('test/_tmp/fsEnsureBinsNamesTrunk')
    let RAW = 'https://raw.githubusercontent.com/yuda-lyu/w-f/master/'
    let TRUNK_URL = `${RAW}bin/manifest.json`
    let MSG_MANIFEST = 'fsEnsureBins[w-f]: the trunk manifest does not match this version of the package: update the package or try again later'
    let MSG_ARG = 'fsEnsureBins[w-f]: invalid opt.names: must only contain names in the manifest'

    let sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
    let buf = (n, k) => Buffer.from(Array.from({ length: n }, (v, i) => (i * k + 1) % 256))
    let bufA = buf(3000, 3)
    let bufB = buf(3100, 5)
    let bufC = buf(3200, 7)
    let fE = (name, b) => ({ name, path: `bin/${name}`, sha256: sha(b), size: b.length })
    let mf = (files, over = {}) => ({ schema: 1, pkg: 'w-f', mode: 'floating', repo: 'yuda-lyu/w-f', files, ...over })
    let json = (o) => Buffer.from(JSON.stringify(o))

    //基準清單(傳入之清單, 套件內)含a、b; 主幹舊(早於本套件版本, 尚無b)含a; 主幹新(晚於本套件版本, a已移除、新增c)含b、c
    let BASE = mf([fE('a.exe', bufA), fE('b.exe', bufB)])
    let TRUNK_OLD = mf([fE('a.exe', bufA)])
    let TRUNK_NEW = mf([fE('b.exe', bufB), fE('c.exe', bufC)])

    let routes = {}
    let fetchCalls = []
    let fakeFetch = (u) => {
        let url = String(u)
        fetchCalls.push(url)
        let body = routes[url]
        if (body === undefined) {
            return Promise.resolve(new Response('not found', { status: 404 }))
        }
        return Promise.resolve(new Response(body, { status: 200, headers: { 'content-length': String(body.length) } }))
    }

    let nfx = 0
    let fx = (name) => {
        nfx++
        let fd = path.join(FD, `${nfx}-${name}`)
        fs.mkdirSync(fd, { recursive: true })
        return fd
    }
    let ens = (manifest, opt = {}) => fsEnsureBinsCore(manifest, { fs, path, crypto, Readable, pipeline, spawn, env: {}, fetch: fakeFetch, retryDelayMs: 10, maxAttempts: 1, ...opt })
    let catchErr = async (pm) => {
        try {
            await pm
        }
        catch (err) {
            return err
        }
        return null
    }

    before(function() {
        fs.rmSync(FD, { recursive: true, force: true })
        fs.mkdirSync(FD, { recursive: true })
    })
    after(function() {
        fs.rmSync(FD, { recursive: true, force: true })
    })
    beforeEach(function() {
        routes = {}
        fetchCalls = []
    })

    //eManifest, 斷言為「清單不符」之固定錯誤: code、step、field、訊息、rejectText, 訊息不帶名稱、網址、路徑; 且未下載任何檔(只取過清單)
    let eManifest = (e, root, names) => {
        assert.ok(e !== null, 'should reject')
        assert.strict.deepStrictEqual([e.code, e.step, e.field], ['E_MANIFEST', 'manifest', 'names'])
        assert.strict.deepStrictEqual(e.message, MSG_MANIFEST)
        assert.strict.deepStrictEqual(e.rejectText, `[E_MANIFEST] ${MSG_MANIFEST}`)
        for (let v of [...names, 'raw.githubusercontent', 'github.com', root, FD, 'bin/']) {
            assert.ok(!e.message.includes(v) && !e.rejectText.includes(v), `the message should not carry ${v}`)
        }
        assert.ok(!fetchCalls.some((u) => /\/bin\/[abc]\.exe$/.test(u)), `no file should be downloaded: ${fetchCalls.join(' ')}`)
    }
    let eArg = (e, root, names) => {
        assert.ok(e !== null, 'should reject')
        assert.strict.deepStrictEqual([e.code, e.step, e.field], ['E_ARG', 'argument', undefined])
        assert.strict.deepStrictEqual(e.message, MSG_ARG)
        assert.strict.deepStrictEqual(e.rejectText, `[E_ARG] ${MSG_ARG}`)
        for (let v of [...names, 'raw.githubusercontent', root, FD]) {
            assert.ok(!e.message.includes(v), `the message should not carry ${v}`)
        }
    }

    describe(`the four cells: trunk older or newer than the package x name in or not in the baseline manifest`, function() {

        it(`trunk older (lacks b.exe), name in the baseline (b.exe) → E_MANIFEST`, async function() {
            routes[TRUNK_URL] = json(TRUNK_OLD)
            let root = fx('old-in')
            let e = await catchErr(ens(BASE, { pkgRoot: root, names: ['b.exe'] }))
            eManifest(e, root, ['b.exe'])
            assert.strict.deepStrictEqual(fetchCalls, [TRUNK_URL])
        })

        it(`trunk older (lacks b.exe), name in neither manifest (zzz.exe) → E_ARG`, async function() {
            routes[TRUNK_URL] = json(TRUNK_OLD)
            let root = fx('old-out')
            let e = await catchErr(ens(BASE, { pkgRoot: root, names: ['zzz.exe'] }))
            eArg(e, root, ['zzz.exe'])
        })

        it(`trunk newer (lacks a.exe, has c.exe), name in the baseline (a.exe) → E_MANIFEST`, async function() {
            routes[TRUNK_URL] = json(TRUNK_NEW)
            let root = fx('new-in')
            let e = await catchErr(ens(BASE, { pkgRoot: root, names: 'a.exe' })) //字串形式之names
            eManifest(e, root, ['a.exe'])
            assert.strict.deepStrictEqual(fetchCalls, [TRUNK_URL])
        })

        it(`trunk newer (lacks a.exe, has c.exe), name in neither manifest (zzz.exe) → E_ARG`, async function() {
            routes[TRUNK_URL] = json(TRUNK_NEW)
            let root = fx('new-out')
            let e = await catchErr(ens(BASE, { pkgRoot: root, names: ['zzz.exe'] }))
            eArg(e, root, ['zzz.exe'])
        })

    })

    describe(`mixed and unaffected situations`, function() {

        it(`should be E_ARG when one unknown name is in the baseline and another is in neither manifest (mixed)`, async function() {
            routes[TRUNK_URL] = json(TRUNK_OLD)
            let root = fx('mixed')
            let e1 = await catchErr(ens(BASE, { pkgRoot: root, names: ['b.exe', 'zzz.exe'] }))
            eArg(e1, root, ['b.exe', 'zzz.exe'])
            let e2 = await catchErr(ens(BASE, { pkgRoot: root, names: ['zzz.exe', 'b.exe'] })) //次序不影響
            eArg(e2, root, ['b.exe', 'zzz.exe'])
        })

        it(`should be E_MANIFEST when every unknown name is in the baseline, even if other selected names exist in the trunk manifest`, async function() {
            routes[TRUNK_URL] = json(TRUNK_OLD)
            let root = fx('partial')
            let e = await catchErr(ens(BASE, { pkgRoot: root, names: ['a.exe', 'b.exe'] })) //a.exe在主幹清單, 未知者只有b.exe(在基準清單)
            eManifest(e, root, ['a.exe', 'b.exe'])
        })

        it(`should accept a name that only the trunk manifest has (not in the baseline), and download only the selected file`, async function() {
            routes[TRUNK_URL] = json(TRUNK_NEW)
            routes[`${RAW}bin/c.exe`] = bufC
            let root = fx('trunk-only')
            let r = await ens(BASE, { pkgRoot: root, names: ['c.exe'] })
            assert.strict.deepStrictEqual(Object.keys(r), ['c.exe'])
            assert.strict.deepStrictEqual(fs.readFileSync(r['c.exe']).equals(bufC), true)
            assert.strict.deepStrictEqual(r.manifest.source, 'remote')
            assert.strict.deepStrictEqual(fetchCalls, [TRUNK_URL, `${RAW}bin/c.exe`])
        })

        it(`should not be affected when opt.names is not given: the files of the trunk manifest are taken`, async function() {
            routes[TRUNK_URL] = json(TRUNK_OLD)
            routes[`${RAW}bin/a.exe`] = bufA
            let root = fx('no-names')
            let r = await ens(BASE, { pkgRoot: root })
            assert.strict.deepStrictEqual(Object.keys(r), ['a.exe']) //主幹清單無b.exe, 未給names不報錯
            assert.strict.deepStrictEqual(r.manifest.source, 'remote')
            assert.strict.deepStrictEqual(fetchCalls, [TRUNK_URL, `${RAW}bin/a.exe`])
        })

        it(`should keep E_ARG when the adopted manifest is the baseline: the trunk manifest can not be got (fallback), or the manifest is pinned`, async function() {
            //主幹取不到(404)且無鏡像: 採用基準清單(source 'baseline'), 名稱不在基準清單 → E_ARG(同修前)
            let root = fx('fallback')
            let e1 = await catchErr(ens(BASE, { pkgRoot: root, names: ['zzz.exe'] }))
            eArg(e1, root, ['zzz.exe'])
            assert.strict.deepStrictEqual(fetchCalls, [TRUNK_URL])
            //釘選模式: 傳入之清單即採用之清單(source 'base')
            fetchCalls = []
            let pinned = { schema: 1, pkg: 'w-f', mode: 'pinned', repo: 'yuda-lyu/w-f', commit: '0123456789abcdef0123456789abcdef01234567', files: [fE('a.exe', bufA), fE('b.exe', bufB)] }
            let e2 = await catchErr(ens(pinned, { pkgRoot: fx('pinned'), names: ['zzz.exe'] }))
            eArg(e2, root, ['zzz.exe'])
            assert.strict.deepStrictEqual(fetchCalls, [])
        })

    })

    describe(`the mirror copy of the trunk manifest (manifest-last.json)`, function() {

        it(`should be E_MANIFEST when the adopted manifest is the mirror copy (trunk can not be got) that lacks a name of the baseline`, async function() {
            let mirror = fx('ml-mirror')
            fs.mkdirSync(path.join(mirror, 'w-f'), { recursive: true })
            fs.writeFileSync(path.join(mirror, 'w-f', 'manifest-last.json'), JSON.stringify(TRUNK_OLD))
            let root = fx('ml')
            let e = await catchErr(ens(BASE, { pkgRoot: root, mirror, names: ['b.exe'] })) //主幹清單404 → 鏡像之manifest-last.json(僅a.exe)
            eManifest(e, root, ['b.exe'])
            assert.strict.deepStrictEqual(fetchCalls, [TRUNK_URL])
            //對照: 名稱兩份清單皆無仍為E_ARG
            let e2 = await catchErr(ens(BASE, { pkgRoot: root, mirror, names: ['zzz.exe'] }))
            eArg(e2, root, ['zzz.exe'])
        })

    })

    describe(`fsEnsureBinsBudget is unchanged`, function() {

        it(`should throw E_ARG synchronously for a name not in the passed manifest, and not consult the trunk manifest`, function() {
            let root = fx('budget')
            let opt = { fs, path, crypto, Readable, pipeline, spawn, env: {}, fetch: fakeFetch, pkgRoot: root }
            let ea = null
            try {
                fsEnsureBinsBudgetCore(BASE, { ...opt, names: ['zzz.exe'] })
            }
            catch (err) {
                ea = err
            }
            assert.ok(ea !== null, 'should throw')
            assert.strict.deepStrictEqual([ea.code, ea.step, ea.field, ea.message], ['E_ARG', 'argument', undefined, MSG_ARG])
            //基準清單內之名稱(b.exe)正常回傳預算, 不因主幹清單有無而不同
            let ms = fsEnsureBinsBudgetCore(BASE, { ...opt, names: ['b.exe'] })
            assert.ok(Number.isFinite(ms) && ms > 0, `budget should be a positive number: ${ms}`)
            assert.strict.deepStrictEqual(fetchCalls, [])
        })

    })

})
