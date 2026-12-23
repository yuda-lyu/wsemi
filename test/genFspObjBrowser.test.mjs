import assert from 'assert'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { rollup } from 'rollup'
import { nodeResolve } from '@rollup/plugin-node-resolve'
import commonjs from '@rollup/plugin-commonjs'
import { launchBrowser, INSTALL_TIMEOUT, ROOT } from './tools/browserKit.mjs'


//genFspObj之真瀏覽器測試: 實體資料夾分別以<input webkitdirectory>選入、拖曳後取domDropFiles之filesTree與entries, 交給genFspObj, 再以fs*Core列舉、讀文字、讀JSON與計算雜湊
//  頁面程式為src以rollup於記憶體打包之IIFE(瀏覽器解析, 有未解析之匯入如fs者即拋錯), 頁面由page.route供應(不連網、不開埠)
//  只驗Chromium; Firefox與Safari未測


//base, 實體資料夾夾具(測完刪除)
let base = path.join(ROOT, 'test', '_tmp', 'genFspObjBrowser')


//NAMES, 頁面使用之函數
let NAMES = ['genFspObj', 'domDropFiles', 'fsTreeFolderCore', 'fsReadTextCore', 'fsReadJsonCore', 'fsWriteJsonCore', 'fsGetFileHashCore', 'fsGetFileXxHashCore', 'fsGetFilesWithHashInFolderCore']


//lim, 限時: 渲染行程若被瀏覽器結束, CDP與evaluate可能永不回覆
let lim = (pm, label, ms = 30000) => new Promise((resolve, reject) => {
    let t = setTimeout(() => reject(new Error(`timeout: ${label}`)), ms)
    pm.then(resolve, reject).finally(() => clearTimeout(t))
})


//buildCode, 以瀏覽器解析打包頁面使用之函數, 取{ code, imports }; imports為仍留有之外部匯入
let buildCode = async (names) => {
    let id = path.join(ROOT, 'src', '__genFspObjBrowser.mjs')
    let bundle = await rollup({
        input: id,
        plugins: [
            {
                name: 'entry',
                resolveId: (v) => (v === id ? id : null),
                load: (v) => (v === id ? names.map((n) => `export { default as ${n} } from './${n}.mjs'`).join('\n') : null),
            },
            nodeResolve({ browser: true, preferBuiltins: false }),
            commonjs(),
        ],
        onwarn: (w) => {
            if (w.code === 'UNRESOLVED_IMPORT') {
                throw new Error(w.message)
            }
        },
    })
    try {
        let { output } = await bundle.generate({ format: 'iife', name: 'W' })
        return { code: output[0].code, imports: output[0].imports }
    }
    finally {
        await bundle.close()
    }
}


let buildHtml = (code) => `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">
<div id="zone" style="position:absolute;left:0;top:0;width:400px;height:300px;background:#eee"></div>
<input id="inp" type="file" webkitdirectory style="position:absolute;left:0;top:400px">
<input id="one" type="file" style="position:absolute;left:0;top:450px">
<script>${code.replace(/<\/script/gi, '<\\/script')}</script>
<script>
window.DROP = null
window.W.domDropFiles(document.getElementById('zone')).on('getFiles', (m) => {
    window.DROP = m
    m.cb()
})
//read, 以選入之檔案列舉並讀取全部內容
window.read = async function(files) {
    let fsp = window.W.genFspObj(files)
    window.FSP = fsp
    let tree = window.W.fsTreeFolderCore('/', { ...fsp, levelLimit: null })
    let texts = {}
    let hashes = {}
    for (let v of tree) {
        if (!v.isFolder) {
            texts[v.path] = await window.W.fsReadTextCore(v.path, { ...fsp, useSync: false })
            hashes[v.path] = await window.W.fsGetFileHashCore(v.path, { ...fsp, type: 'sha256' })
        }
    }
    return {
        tree: tree.map((v) => [v.path, v.isFolder]),
        texts,
        hashes,
        json: await window.W.fsReadJsonCore('/big/a.json', { ...fsp, useSync: false }),
        folder: (await window.W.fsGetFilesWithHashInFolderCore('/big/sub', { ...fsp, type: 'md5' })).map((v) => [v.path, v.hash]),
        sync: window.W.fsReadTextCore('/big/a.json', fsp).error,
        write: window.W.fsWriteJsonCore('/big/n.json', {}, fsp).error,
    }
}
</script>
</body></html>`


//walk, 由實體資料夾推得之全部項目[路徑, 是否為資料夾], 次序同fsTreeFolderCore
let walk = (abs, rel) => {
    let rs = [[rel, true]]
    for (let v of fs.readdirSync(abs, { withFileTypes: true })) {
        rs.push(...(v.isDirectory() ? walk(path.join(abs, v.name), `${rel}/${v.name}`) : [[`${rel}/${v.name}`, false]]))
    }
    return rs
}


describe(`genFspObj in a real browser (Chromium)`, function() {
    this.timeout(90 * 1000)

    let browser = null
    let html = ''
    let eq = assert.strict.deepStrictEqual
    let abs = (rel) => path.join(base, ...rel.split('/').filter((v) => v !== ''))
    let sha = (type, fp) => crypto.createHash(type).update(fs.readFileSync(fp)).digest('hex')

    before(async function() {
        this.timeout(INSTALL_TIMEOUT + 120 * 1000)
        fs.rmSync(base, { recursive: true, force: true })
        let put = (rel, c) => {
            fs.mkdirSync(path.dirname(abs(rel)), { recursive: true })
            fs.writeFileSync(abs(rel), c)
        }
        put('big/a.json', '\uFEFF{"n":[1,"測試"]}')
        put('big/zero.txt', '')
        put('big/中文 檔.txt', '內容')
        for (let i = 0; i < 130; i++) { //逾100個: 瀏覽器每次只列舉一批
            put(`big/sub/f${String(i).padStart(3, '0')}.txt`, `content ${i}`)
        }
        fs.mkdirSync(abs('big/empty'))
        put('del/a.txt', 'abc')
        put('del/b.txt', 'abc')
        html = buildHtml((await buildCode(NAMES)).code)
        browser = await launchBrowser()
    })

    after(async function() {
        if (browser) {
            await lim(browser.close(), 'browser close')
        }
        fs.rmSync(base, { recursive: true, force: true })
    })

    //withPage, 開新頁面執行f(page), 結束時斷言頁面沒有錯誤與未預期之請求
    let withPage = async (f) => {
        let ctx = await browser.newContext()
        try {
            let page = await ctx.newPage()
            let bad = []
            page.on('pageerror', (e) => bad.push(`pageerror: ${e.message}`))
            page.on('crash', () => bad.push('crash'))
            await page.route((u) => /^https?:$/.test(u.protocol), (r) => {
                bad.push(r.request().url())
                return r.abort()
            })
            await page.route('http://localhost/page.html', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
            await page.goto('http://localhost/page.html', { waitUntil: 'load' })
            let r = await lim(f(page), 'page', 80000)
            eq(bad, [])
            return r
        }
        finally {
            await lim(ctx.close(), 'context close').catch(() => {})
        }
    }

    //drop, 以CDP把實體資料夾拖進頁面(瀏覽器自建dataTransfer, 與使用者拖曳同一條路)
    let drop = async (page, rel) => {
        let cdp = await page.context().newCDPSession(page)
        let data = { items: [], files: [abs(rel)], dragOperationsMask: 1 }
        for (let type of ['dragEnter', 'dragOver', 'drop']) {
            await cdp.send('Input.dispatchDragEvent', { type, x: 100, y: 100, data })
        }
        await page.waitForFunction(() => window.DROP !== null, null, { timeout: 30000 })
    }

    //check, 三種來源之結果皆與實體資料夾相同; hasEmpty為該來源是否給出空資料夾
    let check = (r, hasEmpty) => {
        let exp = walk(abs('big'), '/big').filter((v) => hasEmpty || v[0] !== '/big/empty')
        assert.strict.ok(exp.length > 130)
        let sort = (vs) => [...vs].sort((a, b) => (a[0] < b[0] ? -1 : 1))
        eq(sort(r.tree), sort(exp))
        if (process.platform === 'win32') { //次序同Windows之Node
            eq(r.tree, exp)
        }
        let fps = exp.filter((v) => !v[1]).map((v) => v[0])
        eq(r.texts, Object.fromEntries(fps.map((fp) => [fp, { success: fs.readFileSync(abs(fp), 'utf8') }])))
        eq(r.hashes, Object.fromEntries(fps.map((fp) => [fp, sha('sha256', abs(fp))])))
        eq(r.json, { success: { n: [1, '測試'] } })
        eq(r.folder, fps.filter((fp) => fp.startsWith('/big/sub/')).map((fp) => [fp, sha('md5', abs(fp))]))
        eq(r.sync, 'invalid opt.fs: must be an object providing readFileSync')
        eq(r.write, 'invalid opt.fs: must be an object providing statSync, lstatSync, writeFileSync')
    }

    it(`the bundles of genFspObj, fsReadJsonCore and fsWriteJsonCore, each alone and together, import no module`, async function() {
        for (let names of [['genFspObj'], ['fsReadJsonCore'], ['fsWriteJsonCore'], NAMES]) {
            eq((await buildCode(names)).imports, [], names.join())
        }
        //對照: 匯入內建模組之函數打包時會被擋下
        await assert.rejects(buildCode(['fsReadJson']), /fs/)
    })

    it(`a folder of more than 100 files selected with <input webkitdirectory> (it does not give empty folders)`, async function() {
        let r = await withPage(async (page) => {
            await page.setInputFiles('#inp', abs('big'))
            return page.evaluate(() => window.read(document.getElementById('inp').files))
        })
        check(r, false)
    })

    it(`a dropped folder of more than 100 files, filesTree of domDropFiles (it does not hold empty folders)`, async function() {
        let r = await withPage(async (page) => {
            await drop(page, 'big')
            return page.evaluate(() => window.read(window.DROP.filesTree))
        })
        check(r, false)
    })

    it(`a dropped folder of more than 100 files, entries of domDropFiles (it holds empty folders)`, async function() {
        let r = await withPage(async (page) => {
            await drop(page, 'big')
            return page.evaluate(() => window.read(window.DROP.entries))
        })
        check(r, true)
    })

    it(`an invalid list throws the same message as in Node.js; an empty list and an input without a selection give only the root folder`, async function() {
        let r = await withPage((page) => page.evaluate(() => {
            let f = (...args) => {
                try {
                    return window.W.genFspObj(...args).fs.readdirSync('/')
                }
                catch (err) {
                    return err.message
                }
            }
            return [f(), f(undefined), f(null), f(1), f('a'), f(true), f({}), f({ length: 0 }), f([]), f(document.getElementById('one').files)]
        }))
        eq(r, [...Array(8).fill('invalid files: must be a FileList or an array'), [], []])
    })

    it(`a file deleted or changed after it was selected is reported, never read as empty`, async function() {
        let r = await withPage(async (page) => {
            await page.setInputFiles('#inp', abs('del'))
            let get = () => page.evaluate(async () => {
                window.FSP = window.FSP || window.W.genFspObj(document.getElementById('inp').files)
                let code = (pm) => pm.then(() => 'ok', (err) => err.code || err)
                let rs = []
                for (let fp of ['del/a.txt', 'del/b.txt']) {
                    rs.push([
                        await code(window.FSP.fs.promises.readFile(fp)),
                        await code(window.FSP.fs.openAsBlob(fp)),
                        await window.W.fsReadTextCore(fp, { ...window.FSP, useSync: false }).then((v) => ('error' in v ? 'error' : v.success)),
                        await window.W.fsGetFileHashCore(fp, { ...window.FSP, type: 'md5' }).then(() => 'hash', () => 'reject'),
                        await window.W.fsGetFileXxHashCore(fp, window.FSP).then(() => 'hash', () => 'reject'),
                    ])
                }
                return rs
            })
            let before = await get()
            fs.rmSync(abs('del/a.txt'))
            fs.writeFileSync(abs('del/b.txt'), 'changed content')
            fs.utimesSync(abs('del/b.txt'), 1800000000, 1800000000)
            return [before, await get()]
        })
        let ok = ['ok', 'ok', 'abc', 'hash', 'hash']
        eq(r, [[ok, ok], [['ENOENT', 'ENOENT', 'error', 'reject', 'reject'], ['EIO', 'EIO', 'error', 'reject', 'reject']]])
    })

})
