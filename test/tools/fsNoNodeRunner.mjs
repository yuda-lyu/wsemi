//fsNoNodeRunner.mjs: 於子行程封鎖全部Node內建模組並拿掉Node之全域變數(process、Buffer、global、setImmediate、clearImmediate)與SharedArrayBuffer、使Atomics.wait拋錯(同瀏覽器主執行緒)後, 才載入src之Core並以注入之相依執行(由fsNoNode.test.mjs起)
//  驗R-FS-DEPS-01: Core及其相依閉包不得靜態或動態匯入Node內建模組, 亦不得直接取用Node之全域變數(打包至瀏覽器等無此內建模組與全域之環境)
//  用法: node fsNoNodeRunner.mjs <組別> [暫存資料夾]; 結果以一行JSON寫至stdout: { 案名: 結果 }, 拋錯或reject者為{ thrown: 訊息 }
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { registerHooks, isBuiltin } from 'module'
import mkBlobFs, { blobPath } from './blobFsKit.mjs'
import mkMemFs, { memPath } from './memFsKit.mjs'


let [group, fdt] = process.argv.slice(2)
let write = process.stdout.write.bind(process.stdout)
let resDl = new Response('hello', { status: 200, headers: { 'content-length': '5' } }) //先建立: Node內建之fetch系於首次使用時才載入, 其內部取用全域Buffer


//封鎖Node內建模組: 其後載入之模組凡匯入內建模組者即拋錯
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (isBuiltin(specifier)) {
            throw new Error(`BLOCKED ${specifier}`)
        }
        return nextResolve(specifier, context)
    },
})


//拿掉Node之全域變數與SharedArrayBuffer, 載入與執行期皆沒有; 主執行緒不可同步等待
let NAMES = ['process', 'Buffer', 'global', 'setImmediate', 'clearImmediate', 'SharedArrayBuffer']
for (let k of NAMES) {
    delete globalThis[k]
}
Atomics.wait = () => {
    throw new TypeError('Atomics.wait cannot be called in this context')
}


let imp = async (name) => (await import(`../../src/${name}.mjs`)).default

let toPlain = (r) => (r && r.error instanceof Error ? { error: r.error.message } : r)

//globals, 回傳仍可取得之全域變數名稱(應為空陣列), 並確認Atomics.wait會拋錯
let globals = () => {
    let rs = NAMES.filter((k) => k in globalThis)
    try {
        Atomics.wait()
        rs.push('Atomics.wait')
    }
    catch (err) {}
    return rs
}

let rs = {}
let one = async (name, f) => {
    try {
        rs[name] = toPlain(await f())
    }
    catch (err) {
        rs[name] = { thrown: err instanceof Error ? err.message : err }
    }
}


//read, 以Blob為內容之唯讀fs(blobFsKit)執行讀取與雜湊
let groups = {
    read: async () => {
        let { fs } = mkBlobFs({
            '/p/a.txt': 'abc 測試中文',
            '/p/a.json': '\uFEFF{"a":[1,"測試"]}',
            '/p/bad.json': '{bad',
            '/p/sub/zero.bin': new Uint8Array(0),
            '/p/sub/b.bin': new Uint8Array(70000).map((v, i) => i % 251),
        }, ['/p/emptyDir'])
        let path = blobPath
        await one('globals', globals)
        await one('readText', async () => (await imp('fsReadTextCore'))('/p/a.txt', { fs, useSync: false }))
        await one('readText missing', async () => (await imp('fsReadTextCore'))('/p/nope.txt', { fs, useSync: false }))
        await one('readText sync', async () => (await imp('fsReadTextCore'))('/p/a.txt', { fs }))
        await one('readJson', async () => (await imp('fsReadJsonCore'))('/p/a.json', { fs, useSync: false }))
        await one('readJson bad', async () => (await imp('fsReadJsonCore'))('/p/bad.json', { fs, useSync: false }))
        await one('readJson missing', async () => (await imp('fsReadJsonCore'))('/p/nope.json', { fs, useSync: false }))
        for (let type of ['md5', 'sha1', 'sha256', 'sha384', 'sha512', 'xxhash64']) {
            await one(`fileHash ${type}`, async () => (await imp('fsGetFileHashCore'))('/p/sub/b.bin', { fs, type }))
        }
        await one('fileBasicHash', async () => (await imp('fsGetFileBasicHashCore'))('/p/a.txt', { fs }))
        await one('fileBasicHash zero', async () => (await imp('fsGetFileBasicHashCore'))('/p/sub/zero.bin', { fs }))
        await one('fileXxHash', async () => (await imp('fsGetFileXxHashCore'))('/p/sub/b.bin', { fs }))
        await one('fileHash missing', async () => (await imp('fsGetFileHashCore'))('/p/nope', { fs }))
        await one('filesWithHash', async () => (await (await imp('fsGetFilesWithHashInFolderCore'))('/p', { fs, path })).map((v) => [v.path, v.hashType, v.hash]))
        await one('treeWithHash', async () => (await (await imp('fsTreeFolderWithHashCore'))('/p', { fs, path, type: 'sha256' })).map((v) => [v.path, v.isFolder, v.hash]))
        await one('folderHash', async () => (await imp('fsGetFolderBasicHashCore'))('/p/sub', { fs, path }))
    },

    //load, 全部fs*Core皆可載入
    load: async () => {
        for (let n of fs.readdirSync(new URL('../../src/', import.meta.url)).filter((v) => /^fs.*Core\.mjs$/.test(v))) {
            await one(n, async () => typeof (await imp(n.replace('.mjs', ''))))
        }
    },

    //write, 以先取得之Node內建模組注入(只驗Core本身不取用Node之內建模組與全域變數), 於暫存資料夾實際寫入
    write: async () => {
        let p = (...ns) => path.join(fdt, ...ns)
        let put = (fp, c) => {
            fs.mkdirSync(path.dirname(fp), { recursive: true })
            fs.writeFileSync(fp, c)
        }

        //fsx, 另記錄改名之來源檔名(暫存名)
        let tmps = []
        let fsx = {
            ...fs,
            renameSync: (a, b) => {
                tmps.push(path.basename(a))
                return fs.renameSync(a, b)
            },
        }
        let o = { fs: fsx, path, crypto }

        await one('globals', globals)
        await one('writeJson', async () => (await imp('fsWriteJsonCore'))(p('wj', 'a.json'), { a: '測試' }, o))
        await one('appendLine', async () => (await imp('fsAppendLineCore'))(p('al', 'a.txt'), '測試', o))
        await one('appendLine2', async () => (await imp('fsAppendLineCore'))(p('al', 'a.txt'), ['b', 'c'], o))
        await one('writeTextAtomic', async () => (await imp('fsWriteTextAtomicCore'))(p('wta', 'a.txt'), 'abc', o))
        await one('writeBufferAtomic', async () => (await imp('fsWriteBufferAtomicCore'))(p('wba', 'a.bin'), new Uint8Array([1, 2]), o))

        put(p('cf', 'a.txt'), 'abc')
        await one('copyFileSafe', async () => (await imp('fsCopyFileSafeCore'))(p('cf', 'a.txt'), p('cf', 'b.txt'), o))

        put(p('cd', 's', 'x', 'a.txt'), 'abc')
        await one('copyFolderSafe', async () => (await imp('fsCopyFolderSafeCore'))(p('cd', 's'), p('cd', 't'), o))

        put(p('rd', 's', 'a.txt'), 'new')
        put(p('rd', 't', 'a.txt'), 'old')
        await one('renameFolderSafe', async () => (await imp('fsRenameFolderSafeCore'))(p('rd', 's'), p('rd', 't'), { ...o, overwrite: true }))

        //目標被占用而不能直接取代: 走移開目標之退路(暫存名於此用到)
        put(p('rf', 's.txt'), 'new')
        put(p('rf', 't.txt'), 'old')
        let fsBusy = {
            ...fsx,
            renameSync: (a, b) => {
                if (fs.existsSync(b)) {
                    throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
                }
                tmps.push(path.basename(b))
                return fs.renameSync(a, b)
            },
        }
        await one('renameFileSafe', async () => (await imp('fsRenameFileSafeCore'))(p('rf', 's.txt'), p('rf', 't.txt'), { ...o, fs: fsBusy, retries: 0, overwrite: true, useBackupFallback: true }))

        //切片大於寫入流之緩衝(16KB), 必等待drain
        put(p('mg', '1'), new Uint8Array(300000).fill(49))
        put(p('mg', '2'), new Uint8Array(200000).fill(50))
        await one('mergeFiles', async () => (await imp('fsMergeFilesCore'))([p('mg', '1'), p('mg', '2')], p('mg', 'out'), o))

        globalThis.fetch = async () => resDl //不連網
        await one('downloadFile', async () => (await imp('fsDownloadFileCore'))('http://127.0.0.1/a', p('dl', 'a.bin'), { ...o, Readable, pipeline }))

        rs.tmps = tmps
    },

    //mem, 以純JS之記憶體fs(不經Node之任何內建模組)執行同10支寫入
    mem: async () => {
        let { fs, dump, Readable, pipeline } = mkMemFs({
            '/cf/a.txt': 'abc',
            '/cd/s/x/a.txt': 'abc',
            '/rd/s/a.txt': 'new',
            '/rd/t/b.txt': 'old',
            '/rf/s.txt': 'new',
            '/rf/t.txt': 'old',
            '/mg/1': '1'.repeat(150000),
            '/mg/2': '2'.repeat(1000),
        })
        let path = memPath
        let tmps = []
        let fsx = {
            ...fs,
            renameSync: (a, b) => {
                tmps.push(memPath.basename(a), memPath.basename(b))
                return fs.renameSync(a, b)
            },
        }
        let o = { fs: fsx, path }
        await one('globals', globals)
        await one('writeJson', async () => (await imp('fsWriteJsonCore'))('/wj/a.json', { a: '測試' }, o))
        await one('appendLine', async () => (await imp('fsAppendLineCore'))('/al/a.txt', '測試', o))
        await one('appendLine2', async () => (await imp('fsAppendLineCore'))('/al/a.txt', ['b', 'c'], o))
        await one('writeTextAtomic', async () => (await imp('fsWriteTextAtomicCore'))('/wta/a.txt', 'abc', o))
        await one('writeBufferAtomic', async () => (await imp('fsWriteBufferAtomicCore'))('/wba/a.bin', new Uint8Array([65, 66]), o))
        await one('copyFileSafe', async () => (await imp('fsCopyFileSafeCore'))('/cf/a.txt', '/cf/b.txt', o))
        await one('copyFolderSafe', async () => (await imp('fsCopyFolderSafeCore'))('/cd/s', '/cd/t', o))
        await one('renameFolderSafe', async () => (await imp('fsRenameFolderSafeCore'))('/rd/s', '/rd/t', { ...o, overwrite: true }))

        //目標被占用而不能直接取代: 用盡預設之重試(不能等待)後走移開目標之退路
        let fsBusy = {
            ...fsx,
            renameSync: (a, b) => {
                let has = true
                try {
                    fs.statSync(b)
                }
                catch (err) {
                    has = false
                }
                if (has) {
                    throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
                }
                return fsx.renameSync(a, b)
            },
        }
        await one('renameFileSafe', async () => (await imp('fsRenameFileSafeCore'))('/rf/s.txt', '/rf/t.txt', { ...o, fs: fsBusy, overwrite: true, useBackupFallback: true }))
        await one('mergeFiles', async () => (await imp('fsMergeFilesCore'))(['/mg/1', '/mg/2'], '/mg/out', o))
        globalThis.fetch = async () => resDl //不連網
        await one('downloadFile', async () => (await imp('fsDownloadFileCore'))('http://127.0.0.1/a', '/dl/a.bin', { ...o, Readable, pipeline }))
        rs.tree = dump()
        rs.tmps = tmps
    },

    //memNoIno, 同一記憶體fs而stat不帶ino: 無從確認被移開之舊目標為本次所移者, 不刪除而列入leftovers
    memNoIno: async () => {
        let mk = () => mkMemFs({ '/s/a.txt': 'new', '/t/b.txt': 'old' }, { ino: false })
        let path = memPath
        for (let name of ['fsRenameFolderSafeCore', 'fsCopyFolderSafeCore']) {
            let { fs, dump } = mk()
            await one(name, async () => (await imp(name))('/s', '/t', { fs, path, overwrite: true }))
            rs[`${name} tree`] = dump()
        }
    },
}


await groups[group]()
write(JSON.stringify(rs) + '\n')
