import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import * as mod from 'module'
import { execFile } from 'child_process'
import getFileXxHash from '../src/getFileXxHash.mjs'
import hooksMode from './tools/hooksMode.mjs'


//注入相依之fs*Core於沒有Node內建模組且沒有Node全域變數(process、Buffer、global、setImmediate、clearImmediate)、沒有SharedArrayBuffer、Atomics.wait拋錯之環境(如打包至瀏覽器)可載入並執行(R-FS-DEPS-01)
//  於子行程執行(test/tools/fsNoNodeRunner.mjs), 預期值由本行程以Node之crypto另行計算
//  封鎖內建模組須用module.registerHooks: 主版本24以上(package.json之engines範圍)而沒有者以失敗案報出, 低於24者沒有時略過(標題寫明原因, 見hooksMode)
let mode = hooksMode(process.versions.node, mod.registerHooks)

describe(`condition to skip the cases that need module.registerHooks`, function() {

    it(`runs with registerHooks, skips on an older Node.js without it, fails on Node.js 24 or later without it`, function() {
        let f = () => {}
        let rs = [['26.0.0', f], ['22.14.0', f], ['20.0.0', undefined], ['23.4.0', undefined], ['24.0.0', undefined], ['100.1.0', undefined]].map((v) => hooksMode(...v))
        assert.strict.deepStrictEqual(rs, ['run', 'run', 'skip', 'skip', 'fail', 'fail'])
    })

    if (mode === 'fail') {
        it(`this Node.js (${process.versions.node}) should provide module.registerHooks`, function() {
            assert.fail('module.registerHooks is missing: the cases without Node built-in modules can not run')
        })
    }

})

let des = mode === 'run' ? describe : describe.skip
des(`fs*Core without Node built-in modules and Node globals${mode === 'run' ? '' : ' (skipped: this Node.js has no module.registerHooks)'}`, function() {

    let run = (group, ...args) => new Promise((resolve, reject) => {
        execFile(process.execPath, [path.resolve('./test/tools/fsNoNodeRunner.mjs'), group, ...args], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) {
                reject(new Error(`runner failed: ${stderr || err.message}`))
                return
            }
            resolve(JSON.parse(stdout.trim().split('\n').pop()))
        })
    })

    it(`every src/fs*Core.mjs can be loaded without any Node built-in module`, async function() {
        this.timeout(60000)
        let rs = await run('load')
        let names = fs.readdirSync('./src').filter((n) => /^fs.*Core\.mjs$/.test(n))
        assert.strict.ok(names.length >= 44) //2026-12-24移除fsGetFileHashSyncCore(R-SYNC-ASYNC-01規則9), 另加fsAppendLineCore(R-FS-APPEND-LINE-01)
        assert.strict.deepStrictEqual(rs, Object.fromEntries(names.map((n) => [n, 'function'])))
    })

    describe(`writing with the injected Node modules`, function() {

        let fdt = path.resolve('./test/_tmp/fsNoNode')
        let fp = (...n) => path.join(fdt, ...n)
        let read = (...n) => fs.readFileSync(fp(...n), 'utf8')
        let rs = null

        before(async function() {
            this.timeout(60000)
            fs.rmSync(fdt, { recursive: true, force: true })
            fs.mkdirSync(fdt, { recursive: true })
            rs = await run('write', fdt)
        })

        after(function() {
            fs.rmSync(fdt, { recursive: true, force: true })
        })

        it(`the runner really has no Node globals and can not wait synchronously`, function() {
            assert.strict.deepStrictEqual(rs.globals, [])
        })

        it(`fsWriteJsonCore, fsWriteTextAtomicCore and fsWriteBufferAtomicCore write the file`, function() {
            assert.strict.deepStrictEqual(rs.writeJson, { success: fp('wj', 'a.json') })
            assert.strict.strictEqual(read('wj', 'a.json'), '{"a":"測試"}')
            assert.strict.strictEqual(rs.writeTextAtomic.error, undefined)
            assert.strict.strictEqual(read('wta', 'a.txt'), 'abc')
            assert.strict.strictEqual(rs.writeBufferAtomic.error, undefined)
            assert.strict.deepStrictEqual([...fs.readFileSync(fp('wba', 'a.bin'))], [1, 2])
        })

        it(`fsAppendLineCore creates the file and appends to it`, function() {
            assert.strict.deepStrictEqual([rs.appendLine, rs.appendLine2], [{ success: fp('al', 'a.txt') }, { success: fp('al', 'a.txt') }])
            assert.strict.strictEqual(read('al', 'a.txt'), '測試\nb\nc\n')
        })

        it(`fsCopyFileSafeCore, fsCopyFolderSafeCore, fsRenameFolderSafeCore (overwrite) and fsRenameFileSafeCore (fallback for a busy target) succeed and leave no temporary entry`, function() {
            assert.strict.deepStrictEqual([rs.copyFileSafe, rs.copyFolderSafe, rs.renameFolderSafe, rs.renameFileSafe].map((r) => [r.thrown, r.error]), [1, 2, 3, 4].map(() => [undefined, undefined]))
            assert.strict.strictEqual(read('cf', 'b.txt'), 'abc')
            assert.strict.strictEqual(read('cd', 't', 'x', 'a.txt'), 'abc')
            assert.strict.strictEqual(read('rd', 't', 'a.txt'), 'new')
            assert.strict.strictEqual(read('rf', 't.txt'), 'new')
            assert.strict.deepStrictEqual(['cf', 'cd', 'rd', 'rf', 'wta', 'wba', 'dl'].map((n) => fs.readdirSync(fp(n)).sort()), [['a.txt', 'b.txt'], ['s', 't'], ['t'], ['t.txt'], ['a.txt'], ['a.bin'], ['a.bin']])
        })

        it(`fsMergeFilesCore merges under backpressure without the events module and removes the parts`, function() {
            assert.strict.deepStrictEqual(rs.mergeFiles, { filename: 'out', path: fp('mg', 'out') })
            assert.strict.strictEqual(read('mg', 'out'), '1'.repeat(300000) + '2'.repeat(200000))
            assert.strict.deepStrictEqual(fs.readdirSync(fp('mg')), ['out'])
        })

        it(`fsDownloadFileCore writes the response`, function() {
            assert.strict.strictEqual(rs.downloadFile.thrown, undefined)
            assert.strict.strictEqual(read('dl', 'a.bin'), 'hello')
        })

        it(`the temporary names keep the format '<name>.<pid>-<time>-<random>.tmp' with 0 in place of the pid`, function() {
            let ts = rs.tmps.filter((n) => n.endsWith('.tmp'))
            assert.strict.ok(ts.length >= 6, JSON.stringify(rs.tmps))
            for (let n of ts) {
                assert.strict.match(n, /^[\w.]+\.0-[0-9a-z]+-[0-9a-z]{1,4}\.tmp$/)
            }
        })

    })

    describe(`writing with an in-memory fs in plain JavaScript (no Node built-in module is used at all)`, function() {

        let rs = null

        before(async function() {
            this.timeout(60000)
            rs = await run('mem')
        })

        it(`the runner really has no Node globals and can not wait synchronously`, function() {
            assert.strict.deepStrictEqual(rs.globals, [])
        })

        it(`the 10 writing Cores succeed`, function() {
            let names = ['writeJson', 'appendLine', 'appendLine2', 'writeTextAtomic', 'writeBufferAtomic', 'copyFileSafe', 'copyFolderSafe', 'renameFolderSafe', 'renameFileSafe']
            assert.strict.deepStrictEqual(names.map((k) => [k, Object.keys(rs[k])]), names.map((k) => [k, ['success']]))
            assert.strict.deepStrictEqual(rs.mergeFiles, { filename: 'out', path: '/mg/out' })
            assert.strict.ok(!(rs.downloadFile && 'thrown' in Object(rs.downloadFile)), JSON.stringify(rs.downloadFile))
        })

        it(`the content is right and no temporary entry is left`, function() {
            assert.strict.deepStrictEqual(rs.tree, {
                '/al': null,
                '/al/a.txt': '測試\nb\nc\n',
                '/cd': null,
                '/cd/s': null,
                '/cd/s/x': null,
                '/cd/s/x/a.txt': 'abc',
                '/cd/t': null,
                '/cd/t/x': null,
                '/cd/t/x/a.txt': 'abc',
                '/cf': null,
                '/cf/a.txt': 'abc',
                '/cf/b.txt': 'abc',
                '/dl': null,
                '/dl/a.bin': 'hello',
                '/mg': null,
                '/mg/out': '1'.repeat(150000) + '2'.repeat(1000),
                '/rd': null,
                '/rd/t': null,
                '/rd/t/a.txt': 'new',
                '/rf': null,
                '/rf/t.txt': 'new',
                '/wba': null,
                '/wba/a.bin': 'AB',
                '/wj': null,
                '/wj/a.json': '{"a":"測試"}',
                '/wta': null,
                '/wta/a.txt': 'abc',
            })
            assert.strict.ok(rs.tmps.filter((n) => n.endsWith('.tmp')).length >= 6, JSON.stringify(rs.tmps)) //確有經暫存名
        })

    })

    it(`an fs whose stat gives no ino: replacing a folder succeeds and reports the moved old folder in leftovers instead of deleting it`, async function() {
        this.timeout(60000)
        let rs = await run('memNoIno')
        for (let name of ['fsRenameFolderSafeCore', 'fsCopyFolderSafeCore']) {
            let r = rs[name]
            assert.strict.deepStrictEqual(Object.keys(r).sort(), ['leftovers', 'success'], name)
            assert.strict.strictEqual(r.leftovers.length, 1, name)
            let tree = rs[`${name} tree`]
            assert.strict.strictEqual(tree['/t/a.txt'], 'new', name)
            assert.strict.ok(!('/t/b.txt' in tree), name)
            assert.strict.deepStrictEqual(Object.entries(tree).filter(([, v]) => v === 'old').length, 1, name) //舊內容仍在leftovers所列之處
        }
    })

    describe(`reading with a read-only fs backed by Blobs (the content can only be read asynchronously)`, function() {

        let rs = null
        let zero = new Uint8Array(0)
        let a = new TextEncoder().encode('abc 測試中文')
        let j = new TextEncoder().encode('\uFEFF{"a":[1,"測試"]}')
        let bad = new TextEncoder().encode('{bad')
        let b = new Uint8Array(70000).map((v, i) => i % 251)
        let hash = (type, u8a) => crypto.createHash(type).update(u8a).digest('hex')

        before(async function() {
            this.timeout(60000)
            rs = await run('read')
        })

        it(`the runner really has no Node globals and can not wait synchronously`, function() {
            assert.strict.deepStrictEqual(rs.globals, [])
        })

        it(`fsReadTextCore with useSync false reads the text; a missing file is { error }; the sync mode reports the error of the fs`, function() {
            assert.strict.deepStrictEqual(rs.readText, { success: 'abc 測試中文' })
            assert.strict.deepStrictEqual(rs['readText missing'], { error: 'operation failed (code ENOENT)' })
            assert.strict.deepStrictEqual(rs['readText sync'], { error: 'operation failed (code ENOSYS)' })
        })

        it(`fsReadJsonCore with useSync false reads the JSON (BOM removed); invalid JSON and a missing file are { error }`, function() {
            assert.strict.deepStrictEqual(rs.readJson, { success: { a: [1, '測試'] } })
            assert.strict.deepStrictEqual(rs['readJson bad'], { error: 'invalid json: must be a valid JSON text' })
            assert.strict.deepStrictEqual(rs['readJson missing'], { error: 'operation failed (code ENOENT)' })
        })

        it(`the file hashes equal those of the Node crypto module`, async function() {
            for (let type of ['md5', 'sha1', 'sha256', 'sha384', 'sha512']) {
                assert.strict.strictEqual(rs[`fileHash ${type}`], hash(type, b), type)
            }
            assert.strict.strictEqual(rs.fileBasicHash, hash('sha512', a))
            assert.strict.strictEqual(rs['fileBasicHash zero'], hash('sha512', zero))
            let xx = await getFileXxHash(new Blob([b]))
            assert.strict.strictEqual(rs['fileHash xxhash64'], xx)
            assert.strict.strictEqual(rs.fileXxHash, xx)
            assert.strict.deepStrictEqual(rs['fileHash missing'], { thrown: 'invalid fp: must be an existing file' })
        })

        it(`the folder functions list and hash every file`, function() {
            let files = [['/p/a.txt', a], ['/p/a.json', j], ['/p/bad.json', bad], ['/p/sub/zero.bin', zero], ['/p/sub/b.bin', b]]
            let sort = (vs) => [...vs].sort((x, y) => (x[0] < y[0] ? -1 : 1))
            assert.strict.deepStrictEqual(sort(rs.filesWithHash), sort(files.map(([p, u]) => [p, 'md5', hash('md5', u)])))
            assert.strict.deepStrictEqual(sort(rs.treeWithHash), sort([...files.map(([p, u]) => [p, false, hash('sha256', u)]), ['/p/sub', true, ''], ['/p/emptyDir', true, '']]))
            assert.strict.strictEqual(rs.folderHash, `${hash('md5', zero)}|${hash('md5', b)}`)
        })

    })

})
