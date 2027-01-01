import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import getDiagBriefErr from '../src/getDiagBriefErr.mjs'
import { CODES } from '../src/_diagCodes.mjs'


//getDiagBriefErr之CODES.NODE集合收錄「模組載入失敗」類代碼(ws1215c第8項c; 規則見sgud/rule/rulebook_diag.md R-DIAG-01與rulebook_breaking_111on.md)
//原則(同第663項): 只列以本機Node實證者; 每個代碼各以一次真實之載入失敗取得(夾具於test/_tmp/diagNodeLoad, 不連網), 斷言:
//  ①真實觸發所得之err.code即該代碼(證觸發為真, 非手寫之Error) ②該代碼在CODES.NODE ③getDiagBriefErr之errCode為該代碼, 且摘要不含訊息(訊息帶本機路徑)
//只於特定旗標或特定匯入形態產生者(ERR_REQUIRE_ESM、ERR_DLOPEN_DISABLED、ERR_REQUIRE_CYCLE_MODULE)以子行程觸發(2027-01-01主控裁定補列)


let ROOT = path.resolve('test/_tmp/diagNodeLoad')
let URL_OF = (rel) => pathToFileURL(path.join(ROOT, rel)).href

//w, 於夾具根下寫檔
let w = (rel, txt) => {
    let fp = path.join(ROOT, rel)
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, txt)
    return fp
}

//catchErr, 執行fn(可為async)取其拋出之錯誤; 未拋錯者回null
let catchErr = async (fn) => {
    try {
        await fn()
    }
    catch (err) {
        return err
    }
    return null
}


describe(`getDiagBriefErr node module load codes`, function() {

    let req = null

    before(function() {
        fs.rmSync(ROOT, { recursive: true, force: true })
        w('package.json', '{ "name": "diagnodeload", "type": "module" }')
        w('bad.node', 'this is not a native binary')
        w('node_modules/badcfg/package.json', '{ not json')
        w('node_modules/badcfg/index.js', 'export default 1')
        w('node_modules/noexp/package.json', '{ "name": "noexp", "version": "1.0.0", "exports": { ".": "./index.js" } }')
        w('node_modules/noexp/index.js', 'export default 1')
        w('node_modules/noexp/sub.js', 'export default 2')
        w('unk.xyz', 'hello')
        w('esm.mjs', 'export default 1')
        w('tla.mjs', 'await 0; export default 1')
        w('imp_notfound.mjs', 'import \'./nope.mjs\'')
        w('imp_badcfg.mjs', 'import \'badcfg\'')
        w('imp_notexported.mjs', 'import \'noexp/sub.js\'')
        w('imp_badspec.mjs', 'import \'./a%2fb.mjs\'')
        w('imp_unk.mjs', 'import \'./unk.xyz\'')
        req = createRequire(path.join(ROOT, 'x.cjs'))
    })

    after(function() {
        fs.rmSync(ROOT, { recursive: true, force: true })
    })

    //table, 每個代碼之真實觸發方式
    let table = [
        { code: 'ERR_DLOPEN_FAILED', how: 'process.dlopen of a file that is not a native binary', run: () => process.dlopen({ exports: {} }, path.join(ROOT, 'bad.node')) },
        { code: 'ERR_DLOPEN_FAILED', how: 'require of a .node file that is not a native binary', run: () => req('./bad.node') },
        { code: 'MODULE_NOT_FOUND', how: 'require of a package that does not exist', run: () => req('no-such-pkg-xyz') },
        { code: 'ERR_MODULE_NOT_FOUND', how: 'import of a module file that does not exist', run: () => import(URL_OF('imp_notfound.mjs')) },
        { code: 'ERR_INVALID_PACKAGE_CONFIG', how: 'import of a package whose package.json is not valid JSON', run: () => import(URL_OF('imp_badcfg.mjs')) },
        { code: 'ERR_INVALID_PACKAGE_CONFIG', how: 'require of a package whose package.json is not valid JSON', run: () => req('badcfg') },
        { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED', how: 'import of a subpath the package exports map does not define', run: () => import(URL_OF('imp_notexported.mjs')) },
        { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED', how: 'require of a subpath the package exports map does not define', run: () => req('noexp/sub.js') },
        { code: 'ERR_INVALID_MODULE_SPECIFIER', how: 'import of a specifier with an encoded path separator', run: () => import(URL_OF('imp_badspec.mjs')) },
        { code: 'ERR_UNKNOWN_FILE_EXTENSION', how: 'import of a file with an unknown extension', run: () => import(URL_OF('imp_unk.mjs')) },
        { code: 'ERR_REQUIRE_ASYNC_MODULE', how: 'require of an ES module with top-level await', run: () => req('./tla.mjs') }
    ]

    for (let t of table) {
        it(`should list ${t.code} (real trigger: ${t.how})`, async function() {
            let err = await catchErr(t.run)
            assert.ok(err !== null, `the trigger should fail (${t.how})`)
            assert.ok(err instanceof Error, 'the trigger should throw an Error')
            assert.strict.deepStrictEqual(err.code, t.code) //①真實觸發所得之代碼即該代碼
            assert.ok(CODES.NODE.includes(t.code), `${t.code} should be listed in CODES.NODE`) //②
            let r = getDiagBriefErr(err)
            assert.strict.deepStrictEqual(Object.keys(r).sort(), ['errCode', 'errType']) //③只有類型與代碼, 訊息(含本機路徑)不入摘要
            assert.strict.deepStrictEqual(r.errCode, t.code)
            assert.ok(!JSON.stringify(r).includes(ROOT), 'the brief should not carry the local path')
            assert.strict.deepStrictEqual(getDiagBriefErr(err, { format: 'text' }), `(${r.errType} ${t.code})`)
        })
    }

    it(`should list each of the eight codes (every one has a real trigger above)`, function() {
        let want = ['ERR_DLOPEN_FAILED', 'MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND', 'ERR_INVALID_PACKAGE_CONFIG', 'ERR_PACKAGE_PATH_NOT_EXPORTED', 'ERR_INVALID_MODULE_SPECIFIER', 'ERR_UNKNOWN_FILE_EXTENSION', 'ERR_REQUIRE_ASYNC_MODULE']
        let triggered = new Set(table.map((t) => t.code))
        assert.strict.deepStrictEqual([...triggered].sort(), [...want].sort()) //表內每碼皆有真實觸發, 與應列之集合相同
        assert.strict.deepStrictEqual(want.filter((c) => !CODES.NODE.includes(c)), [])
    })

    it(`should list ERR_UNKNOWN_BUILTIN_MODULE (real trigger: require and import of a node: module that does not exist)`, async function() {
        for (let run of [() => req('node:no_such_builtin'), () => import('node:no_such_builtin')]) {
            let err = await catchErr(run)
            assert.strict.deepStrictEqual(err && err.code, 'ERR_UNKNOWN_BUILTIN_MODULE')
            assert.strict.deepStrictEqual(getDiagBriefErr(err).errCode, 'ERR_UNKNOWN_BUILTIN_MODULE')
        }
    })

    //child, 以子行程(可帶旗標)執行code, 回其拋出錯誤之code
    let child = (flags, code) => {
        let r = spawnSync(process.execPath, [...flags, '--input-type=commonjs', '-e', code], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
        return r.stdout.trim()
    }

    let CHILD_CASES = [
        ['ERR_REQUIRE_ESM', 'require of an ES module with require(esm) turned off', ['--no-experimental-require-module'], `try { require('./esm.mjs') } catch (e) { console.log(e.code) }`],
        ['ERR_DLOPEN_DISABLED', 'process.dlopen with --no-addons', ['--no-addons'], `try { process.dlopen({ exports: {} }, require('path').resolve('bad.node')) } catch (e) { console.log(e.code) }`],
        ['ERR_REQUIRE_CYCLE_MODULE', 'an ES module imported by a CommonJS module that requires it back', [], `import('./cycle.mjs').catch((e) => console.log(e.code))`],
    ]

    for (let [code, how, flags, src] of CHILD_CASES) {
        it(`should list ${code} (real trigger in a child process: ${how})`, function() {
            w('cycle.mjs', 'import \'./cycle.cjs\'')
            w('cycle.cjs', 'require(\'./cycle.mjs\')')
            let got = child(flags, src)
            assert.strict.deepStrictEqual(got, code) //①真實觸發
            assert.strict.deepStrictEqual(getDiagBriefErr(Object.assign(new Error('x'), { code: got })).errCode, code) //②③
        })
    }

    it(`should list ERR_FS_EISDIR (real trigger: rmSync of a folder without recursive)`, async function() {
        let err = await catchErr(() => fs.rmSync(ROOT))
        assert.strict.deepStrictEqual(err && err.code, 'ERR_FS_EISDIR')
        assert.strict.deepStrictEqual(getDiagBriefErr(err).errCode, 'ERR_FS_EISDIR')
    })

    it(`should list the codes of errors that ordinary calls cannot produce, and the three system codes`, function() {
        let f = (c) => getDiagBriefErr(Object.assign(new Error('x'), { code: c })).errCode
        let want = ['ERR_INTERNAL_ASSERTION', 'ERR_WORKER_INIT_FAILED', 'ESTALE', 'ENETRESET', 'EDQUOT']
        assert.strict.deepStrictEqual(want.map(f), want)
    })

    it(`should load a plain ES module fixture by require (the premise of the list: require(esm) is on, as mocha itself needs it)`, async function() {
        //前提: 本測試所用之mocha自身即須require(esm)(停用時mocha無法啟動), 故夾具之載入模式恆為可require(esm); 此案使前提於日後Node行為改變時現形
        let err = await catchErr(() => req('./esm.mjs'))
        assert.strict.deepStrictEqual(err, null)
    })

})
