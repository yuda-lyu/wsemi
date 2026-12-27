import assert from 'assert'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsSyncFolder from '../src/fsSyncFolder.mjs'
import fsSyncFolderCore from '../src/fsSyncFolderCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { stateErr, sysErr } from './tools/fsErrExpect.mjs'


//規則: R-FS-HARDLINK-01(sgud/rule/rulebook_fssync.md)
//  1. 覆寫目標內連結數(nlink)大於1之檔案(硬連結)時, 先移除該目標路徑再寫入: 其他硬連結之內容與屬性不變, 該目標檔成為新檔
//  2. 目標與來源為同一檔(dev與ino相同)者不寫入(移除會刪掉來源本身, 覆寫會自我截斷)
//  3. 連結數為1之目標照舊就地覆寫(檔案識別碼不變); fsSyncFolder例外, 一律先寫暫存檔再改名就位而成為新檔(R-FS-SYNC-ATOMIC-01)
//  4. 適用fsCopyFolder(同步、非同步)與fsSyncFolder之差異同步、整份複製兩分支; unlinkSync於複製函數只在須覆寫硬連結檔時需要, 缺者於任何寫入前回報
//  5. dev、ino以bigint比較(超過2^53之識別碼以Number比較會誤判為相同)
let ok = (tar) => ({ success: `done: ${tar}` })

let w = (fp, c) => {
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, c)
}
let r8 = (fp) => fs.readFileSync(fp, 'utf8')
let ino = (fp) => fs.lstatSync(fp, { bigint: true }).ino
let nlink = (fp) => fs.lstatSync(fp).nlink
let link = (from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.linkSync(from, to)
}
let run = (pm) => pm.then((r) => ({ state: 'resolved', value: r }), (e) => ({ state: 'rejected', value: e }))


//ways, 覆寫目標檔之各入口: 呼叫後以expectOk核對成功結果
//  syncWhole以目標資料夾本身為連結(指向實際資料夾)使fsSyncFolder走整份複製分支
let ways = [
    {
        name: 'fsCopyFolder(useSync=true)',
        go: async (src, tar) => assert.deepStrictEqual(fsCopyFolder(src, tar), ok(tar)),
    },
    {
        name: 'fsCopyFolder(useSync=false)',
        go: async (src, tar) => assert.deepStrictEqual(await fsCopyFolder(src, tar, { useSync: false }), ok(tar)),
    },
    {
        name: 'fsSyncFolder差異同步',
        atomic: true,
        go: async (src, tar) => assert.deepStrictEqual(await run(fsSyncFolder(src, tar)), { state: 'resolved', value: true }),
    },
    {
        name: 'fsSyncFolder整份複製',
        atomic: true,
        viaLink: true,
        go: async (src, tar) => assert.deepStrictEqual(await run(fsSyncFolder(src, tar)), { state: 'resolved', value: true }),
    },
]


describe(`硬連結: 覆寫目標內連結數大於1之檔案(實體檔案系統)(R-FS-HARDLINK-01)`, function() {

    let root = path.resolve('./test/_tmp/fsHardLink')
    let n = 0
    //box, 每案專屬沙盒; viaLink者tar為指向tar-real之目錄連結, 回傳{ J, tar, real }
    let box = (viaLink = false) => {
        n++
        let b = path.join(root, `c${n}`)
        fs.mkdirSync(b, { recursive: true })
        let J = (...a) => path.join(b, ...a)
        let real = viaLink ? J('tar-real') : J('tar')
        fs.mkdirSync(real)
        let tar = J('tar')
        if (viaLink) {
            makeLink(real, tar)
        }
        return { J, tar, real }
    }

    before(function() {
        removeSandbox(root)
    })

    after(function() {
        removeSandbox(root)
    })

    for (let way of ways) {

        it(`${way.name}: 目標內之檔(含深層)與目標外之檔互為硬連結: 目標外內容不變, 目標得新內容且成為新檔(規則1)`, async function() {
            let { J, tar, real } = box(way.viaLink)
            w(J('outside', 'o1'), 'OUT1')
            w(J('outside', 'o2'), 'OUT2')
            w(J('src', 'f'), 'NEW-F')
            w(J('src', 'd', 'e', 'g'), 'NEW-G-longer')
            link(J('outside', 'o1'), path.join(real, 'f'))
            link(J('outside', 'o2'), path.join(real, 'd', 'e', 'g'))
            let i1 = ino(J('outside', 'o1'))
            await way.go(J('src'), tar)
            assert.strictEqual(r8(J('outside', 'o1')), 'OUT1')
            assert.strictEqual(r8(J('outside', 'o2')), 'OUT2')
            assert.strictEqual(r8(path.join(real, 'f')), 'NEW-F')
            assert.strictEqual(r8(path.join(real, 'd', 'e', 'g')), 'NEW-G-longer')
            assert.strictEqual(ino(J('outside', 'o1')), i1)
            assert.notStrictEqual(ino(path.join(real, 'f')), i1)
            assert.strictEqual(nlink(J('outside', 'o1')), 1)
            assert.strictEqual(nlink(path.join(real, 'f')), 1)
        })

        it(`${way.name}: 目標內兩名稱互為硬連結而只其一需改: 另一名稱內容不被連帶改掉(規則1)`, async function() {
            let { J, tar, real } = box(way.viaLink)
            w(J('src', 'a'), 'NEW-A')
            w(J('src', 'b'), 'OLD')
            w(path.join(real, 'a'), 'OLD')
            link(path.join(real, 'a'), path.join(real, 'b'))
            await way.go(J('src'), tar)
            assert.strictEqual(r8(path.join(real, 'a')), 'NEW-A')
            assert.strictEqual(r8(path.join(real, 'b')), 'OLD')
        })

        it(`${way.name}: 連結數為1之目標檔${way.atomic ? '成為新檔, 檔案識別碼不同(R-FS-SYNC-ATOMIC-01)' : '照舊就地覆寫, 檔案識別碼不變(規則3)'}`, async function() {
            let { J, tar, real } = box(way.viaLink)
            w(J('src', 'f'), 'NEW')
            w(path.join(real, 'f'), 'OLD')
            let i = ino(path.join(real, 'f'))
            await way.go(J('src'), tar)
            assert.strictEqual(r8(path.join(real, 'f')), 'NEW')
            assert.strictEqual(ino(path.join(real, 'f')) === i, way.atomic !== true)
        })

        it(`${way.name}: 目標外之硬連結為唯讀: 該目標檔被取代, 目標外內容與唯讀屬性不變(規則1)`, async function() {
            let { J, tar, real } = box(way.viaLink)
            w(J('outside', 'o'), 'OUT')
            w(J('src', 'f'), 'NEW')
            link(J('outside', 'o'), path.join(real, 'f'))
            fs.chmodSync(J('outside', 'o'), 0o444)
            try {
                await way.go(J('src'), tar)
                assert.strictEqual(r8(J('outside', 'o')), 'OUT')
                assert.strictEqual(fs.statSync(J('outside', 'o')).mode & 0o222, 0)
                assert.strictEqual(r8(path.join(real, 'f')), 'NEW')
            }
            finally {
                fs.chmodSync(J('outside', 'o'), 0o666)
            }
        })

    }

    for (let useSync of [true, false]) {

        it(`fsCopyFolder(useSync=${useSync}): 目標檔即來源檔(兩者互為硬連結): 成功且不寫入, 來源內容不被截斷, 仍為同一檔(規則2)`, async function() {
            let { J, tar } = box()
            w(J('src', 'f'), 'SOURCE-CONTENT')
            w(J('src', 'g'), 'g')
            link(J('src', 'f'), path.join(tar, 'f'))
            let r = await fsCopyFolder(J('src'), tar, { useSync })
            assert.deepStrictEqual(r, ok(tar))
            assert.strictEqual(r8(J('src', 'f')), 'SOURCE-CONTENT')
            assert.strictEqual(r8(path.join(tar, 'f')), 'SOURCE-CONTENT')
            assert.strictEqual(ino(path.join(tar, 'f')), ino(J('src', 'f')))
            assert.strictEqual(r8(path.join(tar, 'g')), 'g')
        })

        it(`fsCopyFolder(useSync=${useSync}): 來源即目標且其內有硬連結檔: 以重疊拒收, 來源之檔不被移除, 內容不變(R-FS-OVERLAP-01)`, async function() {
            let { J } = box()
            w(J('src', 'f'), 'KEEP')
            link(J('src', 'f'), J('outside', 'f2'))
            let r = await fsCopyFolder(J('src'), J('src'), { useSync })
            assert.deepStrictEqual(r, { error: stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL') })
            assert.strictEqual(r8(J('src', 'f')), 'KEEP')
            assert.strictEqual(r8(J('outside', 'f2')), 'KEEP')
        })

        it(`fsCopyFolderCore(useSync=${useSync}): 注入之fs缺unlinkSync而須覆寫硬連結檔: 於任何寫入前回報相依訊息(規則4)`, async function() {
            let { J, tar } = box()
            w(J('outside', 'o'), 'OUT')
            w(J('src', 'a'), 'NEW-A')
            w(J('src', 'z'), 'NEW-Z')
            w(path.join(tar, 'a'), 'OLD-A')
            link(J('outside', 'o'), path.join(tar, 'z'))
            let fs2 = { ...fs, unlinkSync: undefined }
            let r = await fsCopyFolderCore(J('src'), tar, { fs: fs2, path, useSync })
            assert.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing unlinkSync' })
            assert.strictEqual(r8(path.join(tar, 'a')), 'OLD-A')
            assert.strictEqual(r8(J('outside', 'o')), 'OUT')
        })

        it(`fsCopyFolderCore(useSync=${useSync}): 移除硬連結目標失敗(EBUSY): 回固定詞彙加錯誤碼, 目標外與目標檔皆不變(規則1)`, async function() {
            let { J, tar } = box()
            w(J('outside', 'o'), 'OUT')
            w(J('src', 'f'), 'NEW')
            link(J('outside', 'o'), path.join(tar, 'f'))
            let fs2 = {
                ...fs,
                unlinkSync: () => {
                    throw Object.assign(new Error('busy'), { code: 'EBUSY' })
                },
            }
            let r = await fsCopyFolderCore(J('src'), tar, { fs: fs2, path, useSync })
            assert.strictEqual(r.error.message, 'operation failed (code EBUSY)')
            assert.strictEqual(r8(J('outside', 'o')), 'OUT')
            assert.strictEqual(r8(path.join(tar, 'f')), 'OUT')
        })

    }

    it(`fsSyncFolderCore差異同步: 改名取代硬連結目標失敗(EBUSY): reject固定詞彙加錯誤碼, 目標外不變(規則1、R-FS-SYNC-ATOMIC-01)`, async function() {
        let { J, tar } = box()
        w(J('outside', 'o'), 'OUT')
        w(J('src', 'f'), 'NEW')
        link(J('outside', 'o'), path.join(tar, 'f'))
        let fs2 = {
            ...fs,
            renameSync: () => {
                throw Object.assign(new Error('busy'), { code: 'EBUSY' })
            },
        }
        let r = await run(fsSyncFolderCore(J('src'), tar, { fs: fs2, path, crypto }))
        assert.deepStrictEqual(r, { state: 'rejected', value: sysErr('EBUSY') })
        assert.strictEqual(r8(J('outside', 'o')), 'OUT')
    })

})


describe(`硬連結: 記憶體fs(R-FS-HARDLINK-01)`, function() {

    let px = path.posix

    it(`posix差異同步與整份複製: 目標外之硬連結不受影響(規則1)`, async function() {
        for (let way of ['diff', 'copy-sync', 'copy-async']) {
            let m = makeMemFs(px, { files: { '/r/outfile': 'OUT', '/r/src/f': 'NEW', '/r/src/g': 'g' }, dirs: ['/r/tar'], hardLinks: { '/r/tar/f': '/r/outfile' } })
            if (way === 'diff') {
                assert.deepStrictEqual(await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: m.fs, crypto })), { state: 'resolved', value: true })
            }
            else {
                let r = await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: m.fs, useSync: way === 'copy-sync' })
                assert.deepStrictEqual(r, ok('/r/tar'), way)
            }
            assert.strictEqual(m.read('/r/outfile'), 'OUT', way)
            assert.strictEqual(m.read('/r/tar/f'), 'NEW', way)
            assert.strictEqual(m.fs.lstatSync('/r/outfile').nlink, 1, way)
        }
    })

    //wrapStat, 讓lstatSync回報指定之ino與dev(bigint選項時為BigInt, 否則為Number, 同Node)
    let wrapStat = (m, table) => ({
        ...m.fs,
        lstatSync: (fp, opt) => {
            let s = m.fs.lstatSync(fp, opt)
            if (!(fp in table)) {
                return s
            }
            let v = table[fp]
            if (v === null) {
                return { ...s, ino: undefined, dev: undefined }
            }
            let cv = (opt && opt.bigint) ? (x) => BigInt(x) : (x) => Number(x)
            return { ...s, ino: cv(v.ino), dev: cv(v.dev) }
        },
    })

    it(`識別碼超過2^53且僅差1之兩檔: 判為不同檔而照常覆寫(規則5)`, async function() {
        for (let useSync of [true, false]) {
            let m = makeMemFs(px, { files: { '/r/outfile': 'OUT', '/r/src/f': 'NEW' }, dirs: ['/r/tar'], hardLinks: { '/r/tar/f': '/r/outfile' } })
            let fs2 = wrapStat(m, { '/r/tar/f': { ino: '1152921504606846976', dev: '1' }, '/r/src/f': { ino: '1152921504606846977', dev: '1' } })
            let r = await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: fs2, useSync })
            assert.deepStrictEqual(r, ok('/r/tar'))
            assert.strictEqual(m.read('/r/tar/f'), 'NEW')
            assert.strictEqual(m.read('/r/outfile'), 'OUT')
        }
    })

    it(`ino相同而dev不同(不同磁碟區): 判為不同檔而照常覆寫(規則2)`, async function() {
        let m = makeMemFs(px, { files: { '/r/outfile': 'OUT', '/r/src/f': 'NEW' }, dirs: ['/r/tar'], hardLinks: { '/r/tar/f': '/r/outfile' } })
        let fs2 = wrapStat(m, { '/r/tar/f': { ino: '7', dev: '1' }, '/r/src/f': { ino: '7', dev: '2' } })
        let r = await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: fs2, useSync: true })
        assert.deepStrictEqual(r, ok('/r/tar'))
        assert.strictEqual(m.read('/r/tar/f'), 'NEW')
        assert.strictEqual(m.read('/r/outfile'), 'OUT')
    })

    it(`lstat未回報ino(無從判定同一檔): 依硬連結處理(移除後寫入); ino為0者亦同(規則1)`, async function() {
        for (let v of [null, { ino: '0', dev: '1' }]) {
            let m = makeMemFs(px, { files: { '/r/outfile': 'OUT', '/r/src/f': 'NEW' }, dirs: ['/r/tar'], hardLinks: { '/r/tar/f': '/r/outfile' } })
            let fs2 = wrapStat(m, { '/r/tar/f': v, '/r/src/f': v })
            let r = await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: fs2, useSync: true })
            assert.deepStrictEqual(r, ok('/r/tar'))
            assert.strictEqual(m.read('/r/tar/f'), 'NEW')
            assert.strictEqual(m.read('/r/outfile'), 'OUT')
        }
    })

    it(`移除硬連結目標之前來源已換成連結或資料夾: 回報錯誤且不寫入, 目標與目標外皆不變(規則1)`, async function() {
        for (let way of ['diff', 'copy-sync', 'copy-async']) {
            for (let becomes of ['link', 'dir']) {
                let m = makeMemFs(px, { files: { '/r/outfile': 'OUT', '/r/other': 'OTHER', '/r/src/f': 'NEW' }, dirs: ['/r/tar'], hardLinks: { '/r/tar/f': '/r/outfile' } })
                let done = false
                let nSeen = 0
                let nAt = way === 'diff' ? 1 : 2 //整份複製之事前走訪先以bigint取一次目標, 寫入前判定為第2次
                let fs2 = {
                    ...m.fs,
                    lstatSync: (fp, opt) => {
                        if (!done && fp === '/r/tar/f' && opt && opt.bigint && ++nSeen === nAt) { //寫入前判定目標之際, 來源被他行程換掉
                            done = true
                            if (becomes === 'link') {
                                m.setLink('/r/src/f', '/r/other')
                            }
                            else {
                                m.fs.unlinkSync('/r/src/f')
                                m.fs.mkdirSync('/r/src/f')
                            }
                        }
                        return m.fs.lstatSync(fp, opt)
                    },
                }
                let tag = `${way} ${becomes}`
                if (way === 'diff') {
                    let want = becomes === 'link' ? stateErr('invalid fdSrc: must not contain a link', 'EINVAL') : stateErr('invalid fdSrc: must not change during the sync', 'EISDIR') //以本函數之參數名稱呼
                    let r = await run(fsSyncFolderCore('/r/src', '/r/tar', { path: px, fs: fs2, crypto }))
                    assert.deepStrictEqual(r, { state: 'rejected', value: want }, tag)
                }
                else {
                    let want = becomes === 'link' ? stateErr('invalid fpSrc: must not contain a link', 'EINVAL') : stateErr('invalid fpSrc: must be an existing file', 'EISDIR')
                    let r = await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: fs2, useSync: way === 'copy-sync' })
                    assert.deepStrictEqual(r, { error: want }, tag)
                }
                assert.strictEqual(done, true, tag)
                assert.strictEqual(m.read('/r/tar/f'), 'OUT', tag)
                assert.strictEqual(m.read('/r/outfile'), 'OUT', tag)
            }
        }
    })

    it(`整份複製途中目標才成為硬連結(事前走訪之後): 寫入前仍先移除(規則1)`, async function() {
        let m = makeMemFs(px, { files: { '/r/outfile': 'OUT', '/r/src/a': 'A', '/r/src/b': 'B' }, dirs: ['/r/tar'] })
        let done = false
        let fs2 = {
            ...m.fs,
            createReadStream: (fp) => {
                if (!done && fp === '/r/src/a') { //寫a時, 把tar/b做成指向目標外之硬連結
                    done = true
                    m.fs.linkInto('/r/outfile', '/r/tar/b')
                }
                return m.fs.createReadStream(fp)
            },
        }
        let r = await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: fs2, useSync: false })
        assert.deepStrictEqual(r, ok('/r/tar'))
        assert.strictEqual(m.read('/r/outfile'), 'OUT')
        assert.strictEqual(m.read('/r/tar/b'), 'B')
    })

    it(`整份複製途中目標才成為硬連結而fs缺unlinkSync: 該次寫入前回報相依訊息, 目標外不變(規則4)`, async function() {
        let m = makeMemFs(px, { files: { '/r/outfile': 'OUT', '/r/src/a': 'A', '/r/src/b': 'B' }, dirs: ['/r/tar'] })
        let done = false
        let fs2 = {
            ...m.fs,
            unlinkSync: undefined,
            createReadStream: (fp) => {
                if (!done && fp === '/r/src/a') {
                    done = true
                    m.fs.linkInto('/r/outfile', '/r/tar/b')
                }
                return m.fs.createReadStream(fp)
            },
        }
        let r = await fsCopyFolderCore('/r/src', '/r/tar', { path: px, fs: fs2, useSync: false })
        assert.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing unlinkSync' })
        assert.strictEqual(m.read('/r/outfile'), 'OUT')
    })

})
