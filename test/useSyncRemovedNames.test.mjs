import assert from 'assert'
import fs from 'fs'
import { fileURLToPath } from 'url'


//R-SYNC-ASYNC-01 規則9: 五個舊*Sync名稱已移除(改用同名函數加opt.useSync: true), 不得再新增*Sync名稱之對外函數
//  index於Node內無法整份載入(viewerjs之css), 故解析匯出行


let fdSrc = fileURLToPath(new URL('../src/', import.meta.url))


//REMOVED, 已移除之舊名與其替代函數
let REMOVED = [
    ['execProcessKillPidSync', 'execProcessKillPid'],
    ['execProcessListSync', 'execProcessList'],
    ['execProcessPortPidsSync', 'execProcessPortPids'],
    ['fsGetFileHashSync', 'fsGetFileHash'],
    ['fsGetFileHashSyncCore', 'fsGetFileHashCore'],
]


//exportNames, 由index之原始碼取全部匯出名(整行, 被註解掉者不算)
let exportNames = (code) => [...code.matchAll(/^export \{ default as (\w+) \} from '\.\/\w+\.mjs'\r?$/gm)].map((m) => m[1])


//isSyncName, 是否為*Sync或*SyncCore之名稱(fsSyncFolder等以sync為動詞者不在此列)
let isSyncName = (name) => /Sync(?:Core)?$/.test(name)


describe(`useSync: 舊*Sync名稱已移除(R-SYNC-ASYNC-01 規則9)`, function() {

    let names = exportNames(fs.readFileSync(`${fdSrc}index.mjs`, 'utf8'))
    let files = fs.readdirSync(fdSrc)

    it(`掃描自測: 讀得到匯出行與各替代函數; 名稱判準命中舊名、不命中以sync為動詞者`, function() {
        assert.ok(names.length > 500, `${names.length}`)
        assert.strictEqual(new Set(names).size, names.length)
        for (let [, now] of REMOVED) {
            assert.ok(names.includes(now), now)
            assert.ok(files.includes(`${now}.mjs`), now)
        }
        let code = `export { default as aSync } from './aSync.mjs'\n//export { default as bSync } from './bSync.mjs'\nexport { default as c } from './c.mjs'\r\n`
        assert.deepStrictEqual(exportNames(code), ['aSync', 'c'])
        assert.deepStrictEqual(REMOVED.filter(([old]) => !isSyncName(old)), [])
        assert.deepStrictEqual(['fsSyncFolder', 'fsSyncFolderCore'].filter(isSyncName), [])
    })

    for (let [old, now] of REMOVED) {
        it(`${old}不再匯出亦無其檔(改用${now}加opt.useSync: true)`, function() {
            assert.strictEqual(names.includes(old), false)
            assert.strictEqual(files.includes(`${old}.mjs`), false)
        })
    }

    it(`沒有任何*Sync名稱之對外函數`, function() {
        assert.deepStrictEqual(names.filter(isSyncName), [])
        assert.deepStrictEqual(files.filter((f) => f[0] !== '_' && isSyncName(f.replace(/\.mjs$/, ''))), [])
    })

})
