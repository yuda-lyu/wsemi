import assert from 'assert'
import path from 'path'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import fsExistsCore from '../src/fsExistsCore.mjs'
import fsIsFileCore from '../src/fsIsFileCore.mjs'
import fsIsFolderCore from '../src/fsIsFolderCore.mjs'
import fsIsSameFileCore from '../src/fsIsSameFileCore.mjs'
import fsRealPathCore from '../src/fsRealPathCore.mjs'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import fsAppendLineCore from '../src/fsAppendLineCore.mjs'


//具名管道不取狀態(排程第1012項: 原只涵蓋本機之\\.\pipe\、\\?\pipe\, 遠端\\伺服器\pipe\…與\\?\UNC\伺服器\pipe\…照常lstat、stat, 即連上管道並耗用一個連線)
//  本檔以只記錄之注入fs驗證, 不對任何實際路徑(含網路)呼叫
describe(`remote named pipes are not queried (ws1208)`, function() {

    let enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    let mkRec = () => {
        let calls = []
        let one = (name) => (p) => {
            calls.push(`${name} ${p}`)
            throw enoent()
        }
        return { calls, fs: { statSync: one('stat'), lstatSync: one('lstat'), realpathSync: one('realpath'), readlinkSync: one('readlink') } }
    }

    //pipes, 本機與遠端之具名管道寫法
    let remotes = [
        '\\\\srv\\pipe\\x',
        '\\\\SRV\\PIPE\\x',
        '\\\\10.0.0.1\\pipe\\x',
        '\\\\srv\\\\pipe\\x',
        '\\\\?\\UNC\\srv\\pipe\\x',
        '\\\\?\\unc\\srv\\pipe\\x',
        '\\\\.\\UNC\\srv\\pipe\\x',
    ]
    //slashRemotes, 以'/'起首之遠端寫法: 只於Windows視為管道(posix為一般路徑)
    let slashRemotes = ['//srv/pipe/x', '//?/UNC/srv/pipe/x', '//./UNC/srv/pipe/x']
    let locals = ['\\\\.\\pipe\\x', '\\\\?\\pipe\\x', '//./pipe/x']

    let judge = (fp, fs) => [
        fsExistsCore(fp, { fs }),
        fsIsFileCore(fp, { fs }),
        fsIsFolderCore(fp, { fs }),
        fsIsSameFileCore(fp, 'C:\\b', { fs, path: path.win32 }),
        fsRealPathCore(fp, { fs, path: path.win32 }),
    ]

    it(`should answer without any fs call for local and remote pipe paths`, function() {
        for (let fp of [...locals, ...remotes]) {
            let r = mkRec()
            assert.deepStrictEqual(judge(fp, r.fs), [false, false, false, false, null], fp)
            assert.deepStrictEqual(r.calls, [], fp)
        }
    })

    it(`should treat the '/'-leading remote forms as pipes on Windows`, function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        for (let fp of slashRemotes) {
            let r = mkRec()
            assert.deepStrictEqual(judge(fp, r.fs), [false, false, false, false, null], fp)
            assert.deepStrictEqual(r.calls, [], fp)
        }
    })

    it(`should keep querying non-pipe UNC paths and paths that only contain 'pipe' elsewhere`, function() {
        for (let fp of ['\\\\srv\\pipes\\x', '\\\\srv\\share\\pipe\\x', '\\\\?\\UNC\\srv\\share\\pipe\\x', '\\\\.\\UNC\\srv\\share\\pipe\\x', '\\\\?\\C:\\pipe\\x', 'C:\\pipe\\x', '\\\\.\\C:\\pipe\\x', '\\\\srv\\pipe']) {
            let r = mkRec()
            fsExistsCore(fp, { fs: r.fs })
            assert.ok(r.calls.length > 0, fp)
        }
    })

    it(`should apply the '/'-leading remote forms only on Windows (child process posing as linux)`, function() {
        this.timeout(60000)
        let url = pathToFileURL(path.resolve('./src/fsExistsCore.mjs')).href
        //queried為posix之一般路徑(照常查詢), skipped為以反斜線起首之遠端寫法與本機管道
        let queried = ['//data/pipe/x', ...slashRemotes.slice(1), '/\\srv\\pipe\\x']
        let skipped = ['\\\\srv\\pipe\\x', '\\/srv\\pipe\\x', '\\\\?\\UNC\\srv\\pipe\\x', '//./pipe/x']
        let code = [
            `Object.defineProperty(process, 'platform', { value: 'linux' })`,
            `let { default: fsExistsCore } = await import(${JSON.stringify(url)})`,
            `let out = ${JSON.stringify([...queried, ...skipped])}.map((p) => {`,
            `    let calls = []`,
            `    let fs = { lstatSync: (p) => { calls.push(p); return {} }, statSync: () => ({}) }`,
            `    return [p, fsExistsCore(p, { fs }), calls.length]`,
            `})`,
            `console.log(JSON.stringify(out))`,
        ].join('\n')
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 30000, windowsHide: true })
        assert.strictEqual(r.error, undefined, String(r.error))
        let exp = [...queried.map((p) => [p, true, 1]), ...skipped.map((p) => [p, false, 0])]
        assert.deepStrictEqual(JSON.parse(String(r.stdout).trim()), exp, String(r.stderr))
    })

    it(`should still allow writing to a local pipe`, function() {
        for (let fp of locals) {
            let r = mkRec()
            let writes = []
            let fs = { ...r.fs, writeFileSync: (p) => writes.push(p), mkdirSync: () => {} }
            assert.deepStrictEqual(fsWriteTextCore(fp, 'a', { fs }), { success: fp }, fp)
            assert.deepStrictEqual(writes, [fp], fp)
        }
    })

    it(`should still refuse to write to a remote pipe (local pipe outputs only are allowed)`, function() {
        let r = mkRec()
        let writes = []
        let fs = { ...r.fs, writeFileSync: (p) => writes.push(p), mkdirSync: (p) => writes.push(p) }
        for (let fp of [...remotes, ...slashRemotes]) {
            assert.deepStrictEqual(fsWriteTextCore(fp, 'a', { fs }), { error: 'invalid fp: must be a file path' }, fp)
            assert.deepStrictEqual(fsAppendLineCore(fp, 'a', { fs }), { error: 'invalid fp: must be a file path' }, fp)
        }
        assert.deepStrictEqual([writes, r.calls], [[], []])
    })

})
