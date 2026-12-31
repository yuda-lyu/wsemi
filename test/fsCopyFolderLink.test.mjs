import assert from 'assert'
import path from 'path'
import fs from 'fs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import makeMemFs from './tools/memPathFs.mjs'
import { makeLink, rmLink, snapshot, listLinks, removeSandbox } from './tools/linkSandbox.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規則: R-FS-COPY-LINK-01(sgud/rule/rulebook_fssync.md)
//  1. 寫入任何項目之前走訪全部來源: 來源任一層含連結(符號連結、Windows之junction)回error 'invalid fpSrc: must not contain a link'
//  2. 寫入目標之對應路徑(fpTar本身不查)任一段為連結回error 'invalid copy target: must not be or cross a link inside fpTar'; 兩者皆不寫入任何項目; fpTar本身為連結者允許
//  3. 複製期間每次建資料夾與寫檔前再核對, 不建立任何連結, 此時才發現者亦回上述訊息
//  4. lstat回ENOENT、ENOTDIR視為不存在, 其他錯誤即失敗; 判定不新增必要方法
let MSG_SRC = stateErr('invalid fpSrc: must not contain a link', 'EINVAL')
let MSG_TAR = stateErr('invalid copy target: must not be or cross a link inside fpTar', 'EINVAL')
let MSG_OVERLAP = stateErr('invalid fpTar: must not be the same as, inside, or contain fpSrc', 'EINVAL')

//w, 寫檔(上層資料夾不存在則建立)
let w = (fp, c) => {
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, c)
}

//modes, 同步與非同步兩模式; run一律回傳結果物件(非同步模式不得reject)
let modes = [
    { name: 'useSync=true', useSync: true },
    { name: 'useSync=false', useSync: false },
]
let call = async (f, a, b, opt) => {
    let r = f(a, b, opt)
    if (opt.useSync === false) {
        assert.ok(r instanceof Promise, '非同步模式應回傳Promise')
    }
    return await r
}


for (let mode of modes) {

    describe(`fsCopyFolder ${mode.name}: 實體檔案系統之連結(Windows之junction; 其他平台為符號連結)(R-FS-COPY-LINK-01)`, function() {

        let root = path.resolve(`./test/_tmp/fsCopyFolderLink-${mode.useSync}`)
        let n = 0
        let box = () => {
            n++
            let b = path.join(root, `c${n}`)
            fs.mkdirSync(b, { recursive: true })
            return (...a) => path.join(b, ...a)
        }
        let copy = (src, tar, opt = {}) => call(fsCopyFolder, src, tar, { useSync: mode.useSync, ...opt })

        before(function() {
            removeSandbox(root)
        })

        after(function() {
            removeSandbox(root)
        })

        it(`來源深層含目錄連結: 回來源訊息, 目標不建立, 排在其前之檔案亦不寫入, 連結指向處無變動(規則1)`, async function() {
            let J = box()
            w(J('outside', 'x'), 'OUT')
            w(J('src', 'a'), 'a')
            w(J('src', 'd', 'e'), 'e')
            makeLink(J('outside'), J('src', 'd', 'zlink'))
            let r = await copy(J('src'), J('tar'))
            assert.deepStrictEqual(r, { error: MSG_SRC })
            assert.strictEqual(fs.existsSync(J('tar')), false)
            assert.deepStrictEqual(snapshot(J('outside')), ['f x=OUT'])
        })

        it(`來源含懸空目錄連結而目標已有內容: 回來源訊息, 目標無任何變動(規則1)`, async function() {
            let J = box()
            w(J('gone', 'x'), 'x')
            w(J('src', 'a'), 'a-new')
            makeLink(J('gone'), J('src', 'link'))
            fs.rmSync(J('gone'), { recursive: true })
            w(J('tar', 'a'), 'a-old')
            let t = snapshot(J('tar'))
            let r = await copy(J('src'), J('tar'))
            assert.deepStrictEqual(r, { error: MSG_SRC })
            assert.deepStrictEqual(snapshot(J('tar')), t)
        })

        it(`來源含連結(舊版於有建連結權限之環境會原樣建到目標): 不建連結, 下一輪來源同名處換成真資料夾後之複製不越界(規則1、3)`, async function() {
            let J = box()
            w(J('outside', 'x'), 'OUT')
            w(J('src', 'a'), 'a')
            makeLink(J('outside'), J('src', 'link'))
            let fsPriv = { ...fs, symlinkSync: (to, fp) => fs.symlinkSync(to, fp, 'junction') } //模擬有建立符號連結權限
            let r1 = await call(fsCopyFolderCore, J('src'), J('tar'), { fs: fsPriv, path, useSync: mode.useSync })
            assert.deepStrictEqual(r1, { error: MSG_SRC })
            assert.strictEqual(fs.existsSync(J('tar')), false)
            rmLink(J('src', 'link')) //只移除連結本身
            w(J('src', 'link', 'x'), 'FROM-SRC')
            let r2 = await call(fsCopyFolderCore, J('src'), J('tar'), { fs: fsPriv, path, useSync: mode.useSync })
            assert.deepStrictEqual(r2, { success: `done: ${J('tar')}` })
            assert.deepStrictEqual(snapshot(J('tar')), ['f a=a', 'd link', 'f link/x=FROM-SRC'])
            assert.deepStrictEqual(snapshot(J('outside')), ['f x=OUT'])
        })

        it(`目標內之目錄連結位於寫入路徑上(第一層與較深層): 回目標訊息, 兩處皆無任何寫入(規則2)`, async function() {
            for (let rel of [['link'], ['p', 'q', 'link']]) {
                let J = box()
                w(J('outside', 'x'), 'OUT')
                w(J('src', 'a'), 'a-new')
                w(J('src', ...rel, 'x'), 'FROM-SRC')
                w(J('src', ...rel, 'n'), 'NEW')
                w(J('tar', 'a'), 'a-old')
                fs.mkdirSync(J('tar', ...rel.slice(0, -1)), { recursive: true })
                makeLink(J('outside'), J('tar', ...rel))
                let t = snapshot(J('tar'))
                let r = await copy(J('src'), J('tar'))
                assert.deepStrictEqual(r, { error: MSG_TAR }, rel.join('/'))
                assert.deepStrictEqual(snapshot(J('outside')), ['f x=OUT'], rel.join('/'))
                assert.deepStrictEqual(snapshot(J('tar')), t, rel.join('/'))
            }
        })

        it(`來源之空資料夾對應目標內之連結: 亦回目標訊息(規則2)`, async function() {
            let J = box()
            w(J('outside', 'x'), 'OUT')
            fs.mkdirSync(J('src', 'link'), { recursive: true })
            w(J('src', 'a'), 'a')
            fs.mkdirSync(J('tar'))
            makeLink(J('outside'), J('tar', 'link'))
            let r = await copy(J('src'), J('tar'))
            assert.deepStrictEqual(r, { error: MSG_TAR })
            assert.deepStrictEqual(snapshot(J('tar')), ['l link'])
        })

        it(`來源之檔案對應目標內之連結(含懸空連結): 回目標訊息(規則2)`, async function() {
            for (let dangling of [false, true]) {
                let J = box()
                w(J('outside', 'x'), 'OUT')
                w(J('src', 'f'), 'FROM-SRC')
                fs.mkdirSync(J('tar'))
                makeLink(J('outside'), J('tar', 'f'))
                if (dangling) {
                    fs.rmSync(J('outside'), { recursive: true })
                }
                let r = await copy(J('src'), J('tar'))
                assert.deepStrictEqual(r, { error: MSG_TAR }, `dangling=${dangling}`)
                assert.strictEqual(fs.existsSync(J('outside', 'x')), !dangling)
            }
        })

        it(`目標內未被寫入經過之連結: 照常複製, 連結保留, 指向處無變動(規則2)`, async function() {
            let J = box()
            w(J('outside', 'x'), 'OUT')
            w(J('src', 'a'), 'a-new')
            w(J('src', 'd', 'e'), 'e')
            w(J('tar', 'a'), 'a-old')
            makeLink(J('outside'), J('tar', 'other'))
            let r = await copy(J('src'), J('tar'))
            assert.deepStrictEqual(r, { success: `done: ${J('tar')}` })
            assert.deepStrictEqual(snapshot(J('tar')), ['f a=a-new', 'd d', 'f d/e=e', 'l other'])
            assert.deepStrictEqual(snapshot(J('outside')), ['f x=OUT'])
        })

        it(`目標資料夾本身為使用者給定之連結(含以分隔字元結尾): 允許, 寫入其指向之資料夾; 其內之連結仍受檢(規則2)`, async function() {
            let J = box()
            w(J('real', 'old'), 'old')
            w(J('src', 'a'), 'a')
            w(J('src', 'd', 'e'), 'e')
            makeLink(J('real'), J('tar'))
            let r1 = await copy(J('src'), J('tar'))
            assert.deepStrictEqual(r1, { success: `done: ${J('tar')}` })
            let r2 = await copy(J('src'), `${J('tar')}${path.sep}`)
            assert.strictEqual(r2.error, undefined)
            assert.deepStrictEqual(snapshot(J('real')), ['f a=a', 'd d', 'f d/e=e', 'f old=old'])
            //其內之連結
            w(J('outside', 'x'), 'OUT')
            fs.rmSync(J('real', 'd'), { recursive: true })
            makeLink(J('outside'), J('real', 'd'))
            let r3 = await copy(J('src'), `${J('tar')}${path.sep}`)
            assert.deepStrictEqual(r3, { error: MSG_TAR })
            assert.deepStrictEqual(snapshot(J('outside')), ['f x=OUT'])
        })

        it(`來源資料夾本身為連結: 沿既有行為視為非資料夾`, async function() {
            let J = box()
            w(J('real', 'a'), 'a')
            makeLink(J('real'), J('src'))
            let r = await copy(J('src'), J('tar'))
            assert.deepStrictEqual(r, { error: stateErr('invalid fpSrc: must be an existing folder', 'ENOTDIR') })
            assert.strictEqual(fs.existsSync(J('tar')), false)
        })

        it(`來源位於目標指向處之內(原為複製途中才經過目標內連結): 事前以重疊拒收, 指向處無任何寫入(R-FS-OVERLAP-01)`, async function() {
            let J = box()
            w(J('outside', 'k'), 'k')
            w(J('P', 's', 's', 'z', 'n', 'm', 'f'), 'FROM-SRC')
            fs.mkdirSync(J('P', 's', 'z'))
            fs.mkdirSync(J('P', 'z'))
            makeLink(J('outside'), J('P', 'z', 'n'))
            makeLink(J('P'), J('tar'))
            let r = await copy(J('P', 's'), J('tar'))
            assert.deepStrictEqual(r, { error: MSG_OVERLAP })
            assert.deepStrictEqual(snapshot(J('outside')), ['f k=k'])
        })

        it(`複製途中目標內某路徑才換成連結(事前核對之後): 寫該處之前回目標訊息(規則3)`, async function() {
            let J = box()
            w(J('outside', 'x'), 'OUT')
            w(J('src', 'a'), 'a')
            w(J('src', 'd', 'x'), 'FROM-SRC')
            fs.mkdirSync(J('tar', 'd'), { recursive: true })
            //寫入a時把tar/d換成指向outside之連結
            let swapped = false
            let swap = () => {
                if (!swapped) {
                    swapped = true
                    fs.rmdirSync(J('tar', 'd'))
                    makeLink(J('outside'), J('tar', 'd'))
                }
            }
            let fs2 = {
                ...fs,
                copyFileSync: (s, d) => {
                    fs.copyFileSync(s, d)
                    swap()
                },
                createWriteStream: (fp) => {
                    swap()
                    return fs.createWriteStream(fp)
                },
            }
            let r = await call(fsCopyFolderCore, J('src'), J('tar'), { fs: fs2, path, useSync: mode.useSync })
            assert.deepStrictEqual(r, { error: MSG_TAR })
            assert.deepStrictEqual(snapshot(J('outside')), ['f x=OUT'])
        })

        it(`複製途中目標之上層資料夾才換成連結(其下之項目本身不是連結): 寫該項目前回目標訊息(規則3)`, async function() {
            for (let rel of [['d'], ['p', 'd']]) { //上層位於第一層與第二層
                let J = box()
                w(J('outside', 'k'), 'k')
                w(J('src', ...rel, 'a'), 'a')
                w(J('src', ...rel, 'b'), 'FROM-SRC')
                //a寫完後、處理b之前, 把其上層換成指向outside之連結
                let swapped = false
                let fs2 = {
                    ...fs,
                    lstatSync: (fp, ...args) => {
                        if (!swapped && path.resolve(fp) === J('src', ...rel, 'b') && fs.existsSync(J('tar', ...rel, 'a'))) {
                            swapped = true
                            fs.rmSync(J('tar', ...rel), { recursive: true })
                            makeLink(J('outside'), J('tar', ...rel))
                        }
                        return fs.lstatSync(fp, ...args)
                    },
                }
                let r = await call(fsCopyFolderCore, J('src'), J('tar'), { fs: fs2, path, useSync: mode.useSync })
                assert.strictEqual(swapped, true, rel.join('/'))
                assert.deepStrictEqual(r, { error: MSG_TAR }, rel.join('/'))
                assert.deepStrictEqual(snapshot(J('outside')), ['f k=k'], rel.join('/'))
            }
        })

        it(`複製途中目標之上層資料夾才換成連結, 其下接著要建資料夾: 建立前回目標訊息(規則3)`, async function() {
            let J = box()
            w(J('outside', 'k'), 'k')
            w(J('src', 'd', 'a'), 'a')
            w(J('src', 'd', 'e', 'f'), 'FROM-SRC')
            let swapped = false
            let fs2 = {
                ...fs,
                lstatSync: (fp, ...args) => {
                    if (!swapped && path.resolve(fp) === J('src', 'd', 'e') && fs.existsSync(J('tar', 'd', 'a'))) {
                        swapped = true
                        fs.rmSync(J('tar', 'd'), { recursive: true })
                        makeLink(J('outside'), J('tar', 'd'))
                    }
                    return fs.lstatSync(fp, ...args)
                },
            }
            let r = await call(fsCopyFolderCore, J('src'), J('tar'), { fs: fs2, path, useSync: mode.useSync })
            assert.strictEqual(swapped, true)
            assert.deepStrictEqual(r, { error: MSG_TAR })
            assert.deepStrictEqual(snapshot(J('outside')), ['f k=k'])
        })

        it(`複製途中來源項目變成連結: 回來源訊息, 不把連結建到目標(規則3)`, async function() {
            let J = box()
            w(J('outside', 'x'), 'OUT')
            w(J('src', 'a'), 'a')
            fs.mkdirSync(J('src', 'z'))
            let swapped = false
            let swap = () => {
                if (!swapped) {
                    swapped = true
                    fs.rmdirSync(J('src', 'z'))
                    makeLink(J('outside'), J('src', 'z'))
                }
            }
            let fs2 = {
                ...fs,
                copyFileSync: (s, d) => {
                    fs.copyFileSync(s, d)
                    swap()
                },
                createWriteStream: (fp) => {
                    swap()
                    return fs.createWriteStream(fp)
                },
                symlinkSync: (to, fp) => fs.symlinkSync(to, fp, 'junction'),
            }
            let r = await call(fsCopyFolderCore, J('src'), J('tar'), { fs: fs2, path, useSync: mode.useSync })
            assert.deepStrictEqual(r, { error: MSG_SRC })
            assert.deepStrictEqual(listLinks(J('tar')), [])
        })

        it(`事前核對之lstat回非不存在類之錯誤: 固定詞彙加錯誤碼, 不寫入任何項目(規則4)`, async function() {
            for (let target of ['src', 'tar']) {
                let J = box()
                w(J('src', 'a'), 'a-new')
                w(J('src', 'd', 'e'), 'e')
                w(J('tar', 'a'), 'a-old')
                let bad = target === 'src' ? J('src', 'd') : J('tar', 'd')
                let fs2 = {
                    ...fs,
                    lstatSync: (fp, ...args) => {
                        if (path.resolve(fp) === bad) {
                            throw Object.assign(new Error('denied'), { code: 'EPERM' })
                        }
                        return fs.lstatSync(fp, ...args)
                    },
                }
                let t = snapshot(J('tar'))
                let r = await call(fsCopyFolderCore, J('src'), J('tar'), { fs: fs2, path, useSync: mode.useSync })
                assert.strictEqual(r.success, undefined, target)
                assert.strictEqual(r.error.message, 'operation failed (code EPERM)', target)
                assert.deepStrictEqual(snapshot(J('tar')), t, target)
            }
        })

        it(`不含連結之注入fs不需readlinkSync、symlinkSync、unlinkSync(另需realpathSync以判定重疊), 注入之path只需dirname與${mode.useSync ? 'resolve' : 'join'}`, async function() {
            let J = box()
            w(J('src', 'a'), 'a')
            w(J('src', 'd', 'e'), 'e')
            w(J('tar', 'a'), 'a-old')
            let fs2 = { statSync: fs.statSync, lstatSync: fs.lstatSync, readdirSync: fs.readdirSync, mkdirSync: fs.mkdirSync, copyFileSync: fs.copyFileSync, createReadStream: fs.createReadStream, createWriteStream: fs.createWriteStream, realpathSync: fs.realpathSync }
            let p2 = mode.useSync ? { dirname: path.dirname, resolve: path.resolve } : { dirname: path.dirname, join: path.join }
            let r = await call(fsCopyFolderCore, J('src'), J('tar'), { fs: fs2, path: p2, useSync: mode.useSync })
            assert.deepStrictEqual(r, { success: `done: ${J('tar')}` })
            assert.deepStrictEqual(snapshot(J('tar')), ['f a=a', 'd d', 'f d/e=e'])
        })

    })


    describe(`fsCopyFolderCore ${mode.name}: 記憶體fs之符號連結(posix與Windows語意)(R-FS-COPY-LINK-01)`, function() {

        let copy = (m, p, src, tar) => call(fsCopyFolderCore, src, tar, { fs: m.fs, path: p, useSync: mode.useSync })
        let checkRejected = async (m, p, src, tar, msg) => {
            let s = m.snapshot()
            let r = await copy(m, p, src, tar)
            assert.deepStrictEqual(r, { error: msg })
            assert.deepStrictEqual(m.ops, [])
            assert.deepStrictEqual(m.snapshot(), s)
        }

        it(`posix: 來源含檔案或目錄符號連結(任一層、含懸空): 回來源訊息, 無任何寫入(規則1)`, async function() {
            for (let [fp, to] of [['/r/src/link', '/r/outside'], ['/r/src/d/e/fl', '/r/outfile'], ['/r/src/d/gone', '/r/nowhere']]) {
                let m = makeMemFs(path.posix, { files: { '/r/outside/x': 'OUT', '/r/outfile': 'OUT', '/r/src/a': 'a', '/r/src/d/e/b': 'b' }, links: { [fp]: to } })
                await checkRejected(m, path.posix, '/r/src', '/r/tar', MSG_SRC)
            }
        })

        it(`posix: 目標內之檔案或目錄符號連結(含相對指向)位於寫入路徑上: 回目標訊息, 指向處與目標皆無變動(規則2)`, async function() {
            for (let [src, links] of [
                ['/r/src/f', { '/r/tar/f': '/r/outfile' }],
                ['/r/src/link/x', { '/r/tar/link': '/r/outside' }],
                ['/r/src/a/link/x', { '/r/tar/a/link': '../../outside' }],
            ]) {
                let m = makeMemFs(path.posix, { files: { '/r/outside/x': 'OUT', '/r/outfile': 'OUT', [src]: 'src', '/r/src/b': 'b' }, dirs: ['/r/tar/a'], links })
                await checkRejected(m, path.posix, '/r/src', '/r/tar', MSG_TAR)
            }
        })

        it(`Windows語意: 目標內較深層之連結位於寫入路徑上: 回目標訊息, 無任何寫入(規則2)`, async function() {
            let m = makeMemFs(path.win32, { files: { 'C:\\r\\outside\\x': 'OUT', 'C:\\r\\src\\a': 'a', 'C:\\r\\src\\p\\link\\x': 'src' }, dirs: ['C:\\r\\tar\\p'], links: { 'C:\\r\\tar\\p\\link': 'C:\\r\\outside' } })
            await checkRejected(m, path.win32, 'C:\\r\\src', 'C:\\r\\tar', MSG_TAR)
        })

        it(`posix: 目標為連結(使用者給定): 允許, 寫入其指向之資料夾(規則2)`, async function() {
            let m = makeMemFs(path.posix, { files: { '/r/real/old': 'old', '/r/src/a': 'a', '/r/src/d/e': 'e' }, links: { '/r/tar': '/r/real' } })
            let r = await copy(m, path.posix, '/r/src', '/r/tar')
            assert.deepStrictEqual(r, { success: 'done: /r/tar' })
            assert.strictEqual(m.read('/r/real/a'), 'a')
            assert.strictEqual(m.read('/r/real/d/e'), 'e')
            assert.strictEqual(m.read('/r/real/old'), 'old')
        })

    })

}
