import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { rollup } from 'rollup'
import { nodeResolve } from '@rollup/plugin-node-resolve'
import commonjs from '@rollup/plugin-commonjs'
import { launchBrowser, INSTALL_TIMEOUT, ROOT } from './tools/browserKit.mjs'


//domDropFiles之真瀏覽器測試(第1493項): 以CDP之Input.dispatchDragEvent把實體資料夾與檔案拖進頁面(瀏覽器自建dataTransfer, 與使用者拖曳同一條路)
//  三種頁面: http(localhost, 安全環境, 走項目讀法)、file://(安全環境, 走控制代碼讀法)、內網http位址(isSecureContext為false, 走項目讀法, 不得呼叫getAsFileSystemHandle)
//  另以內嵌框架(同源、沙箱、srcdoc、blob iframe)與CSP sandbox頁面驗不透明來源: 呼叫getAsFileSystemHandle會使分頁被瀏覽器結束, 故各步皆限時並於分頁崩潰時立即失敗, 每案獨立context, 不影響其他案
//  頁面程式為src/domDropFiles.mjs以rollup於記憶體打包之IIFE(file://頁面不能載入ES module)
//    環境變數WSEMI_DOMDROPFILES_SRC以他檔取代src/domDropFiles.mjs(修前紅驗證用); WSEMI_DOMDROPFILES_UMD改用指定之wsemi.umd.js(驗打包後行為)
//  localhost與內網頁面由page.route供應(不連網、不開埠); 內網位址取文件用保留位址(192.0.2.0/24), 即使攔截失效亦無主機回應
let LAN_ORIGIN = 'http://192.0.2.1'


//lim, 限時: 渲染行程若被瀏覽器結束, CDP與evaluate可能永不回覆, 每一步皆須限時
let lim = (pm, label, ms = 20000) => new Promise((resolve, reject) => {
    let t = setTimeout(() => reject(new Error(`timeout: ${label}`)), ms)
    pm.then((v) => {
        clearTimeout(t)
        resolve(v)
    }, (e) => {
        clearTimeout(t)
        reject(e)
    })
})


//buildCode, 組頁面要執行之程式
let buildCode = async () => {
    if (process.env.WSEMI_DOMDROPFILES_UMD) {
        let umd = fs.readFileSync(path.resolve(process.env.WSEMI_DOMDROPFILES_UMD), 'utf8')
        return `${umd}\n;window.WD = window.wsemi.domDropFiles`
    }
    let input = path.join(ROOT, 'src', 'domDropFiles.mjs')
    let override = process.env.WSEMI_DOMDROPFILES_SRC
    let bundle = await rollup({
        input,
        plugins: [
            {
                name: 'override-src',
                load: (id) => (override && path.resolve(id) === input ? fs.readFileSync(path.resolve(override), 'utf8') : null),
            },
            nodeResolve({ browser: true }),
            commonjs(),
        ],
        onwarn: (w) => {
            if (w.code === 'UNRESOLVED_IMPORT') {
                throw new Error(w.message)
            }
        },
    })
    try {
        let { output } = await bundle.generate({ format: 'iife', name: 'WD', exports: 'default' })
        return output[0].code
    }
    finally {
        await bundle.close()
    }
}


//buildHtml, 頁面: 拖放區＋被測函數; 監聽getFiles後呼叫cb; 包裝getAsFileSystemHandle以計數(NH)
let buildHtml = (code) => `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">
<div id="zone" style="position:absolute;left:0;top:0;width:400px;height:300px;background:#eee"></div>
<script>${code.replace(/<\/script/gi, '<\\/script')}</script>
<script>
window.LOG = []
window.R = []
window.NH = 0
if (window.DataTransferItem && DataTransferItem.prototype.getAsFileSystemHandle) {
    let f = DataTransferItem.prototype.getAsFileSystemHandle
    DataTransferItem.prototype.getAsFileSystemHandle = function() {
        window.NH++
        return f.call(this)
    }
}
let ev = window.WD(document.getElementById('zone'))
ev.on('dropIn', () => window.LOG.push('dropIn'))
ev.on('dropOut', () => window.LOG.push('dropOut'))
ev.on('error', (err) => window.LOG.push('error:' + (err && err.name)))
ev.on('getFiles', (m) => {
    window.LOG.push('getFiles')
    window.R.push(m)
    m.cb()
})
window.dump = async function() {
    let m = window.R[0]
    if (!m) {
        return null
    }
    let text = async (f) => (f ? f.text() : null)
    return {
        keys: Object.keys(m).sort(),
        files: await Promise.all(m.files.map(async (v) => ({ type: v.type, name: v.name, mime: v.file.type, text: await text(v.file) }))),
        entries: m.entries === undefined ? 'undefined' : await Promise.all(m.entries.map(async (e) => ({
            type: e.type,
            path: e.path,
            name: e.name,
            keys: Object.keys(e).sort().join(),
            entryNull: e.entry === null,
            handleNull: e.handle === null,
            text: await text(e.file),
        }))),
        filesTree: m.filesTree === undefined ? 'undefined' : m.filesTree.map((e) => e.path),
    }
}
</script>
</body></html>`


//FRAMES, 內嵌框架與CSP sandbox: outer為外框頁之內容(null表示不用外框), 其內以框架載入被測頁(url為被測頁之位址, html為其內容); csp為被測頁之回應標頭
//  各模式之結果: protocol為框架內之location.protocol、byHandle為是否以控制代碼讀取、folder為能否讀取資料夾、storage為來源能否讀取localStorage(不透明來源讀取即拋SecurityError)
let wrap = (attr, more = '') => `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><iframe id="f" ${attr} style="border:0;width:400px;height:300px"></iframe>${more}</body></html>`
let FRAMES = {
    sameOrigin: {
        label: 'an iframe of the same kind of page',
        outer: (url) => wrap(`src="${url}"`),
        http: { protocol: 'http:', byHandle: false, folder: true, storage: true },
        file: { protocol: 'file:', byHandle: true, folder: true, storage: true },
    },
    sandbox: {
        label: 'a sandboxed iframe (allow-scripts, no allow-same-origin)',
        outer: (url) => wrap(`sandbox="allow-scripts" src="${url}"`),
        http: { protocol: 'http:', byHandle: false, folder: false, storage: false },
        file: { protocol: 'file:', byHandle: false, folder: false, storage: false },
    },
    srcdoc: {
        label: 'a srcdoc iframe',
        outer: (url, html) => wrap(`srcdoc="${html.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`),
        http: { protocol: 'about:', byHandle: false, folder: true, storage: true },
        file: { protocol: 'about:', byHandle: false, folder: false, storage: true },
    },
    blob: {
        label: 'a blob iframe',
        outer: (url, html) => wrap('', `<script>document.getElementById('f').src = URL.createObjectURL(new Blob([${JSON.stringify(html).replace(/<\/script/gi, '<\\/script')}], { type: 'text/html' }))</script>`),
        http: { protocol: 'blob:', byHandle: false, folder: true, storage: true },
        file: { protocol: 'blob:', byHandle: false, folder: false, storage: false },
    },
    //file://無回應標頭, 而以meta給sandbox指令者依CSP規範忽略, 故只有http
    csp: {
        label: 'a page with a CSP sandbox header',
        outer: null,
        csp: 'sandbox allow-scripts',
        http: { protocol: 'http:', byHandle: false, folder: false, storage: false },
    },
}


//base, 實體資料夾夾具(測完刪除); 每個檔之內容為其相對路徑, 逐檔相異
let base = path.join(ROOT, 'test', '_tmp', 'domDropFilesBrowser')


let mkFiles = (dir, names) => {
    fs.mkdirSync(path.join(base, dir), { recursive: true })
    for (let n of names) {
        fs.writeFileSync(path.join(base, dir, n), `${dir}/${n}`, 'utf8')
    }
}


let many = (n, prefix) => Array.from({ length: n }, (v, i) => `${prefix}${String(i).padStart(3, '0')}.txt`)


let mkFixtures = () => {
    fs.rmSync(base, { recursive: true, force: true })
    for (let n of [99, 100, 101, 250]) {
        mkFiles(`n${n}`, many(n, 'f'))
    }
    mkFiles('big', ['x.txt'])
    mkFiles('big/sub', many(130, 's'))
    mkFiles('big/sub/deep', many(101, 'd'))
    mkFiles('big/sub/deep/deeper', ['last.txt', 'other.txt'])
    mkFiles('mix', ['a.txt', 'noext', 'odd.zzz9', '中文 檔.txt'])
    mkFiles('mix/中文 夾', ['空 格.txt'])
    fs.mkdirSync(path.join(base, 'mix', 'empty'))
    mkFiles('.', ['typed.txt', 'noext2', 'odd2.zzz9'])
    mkFiles('p1/dirA', ['one.txt'])
    mkFiles('p2/dirA', ['two.txt'])
}


//topNames, 拖入項目於瀏覽器內之名稱: 同名者第二個起由瀏覽器加' (1)'(真瀏覽器實測)
let topNames = (drops) => {
    let seen = {}
    return drops.map((d) => {
        let n = path.basename(d)
        let k = seen[n] || 0
        seen[n] = k + 1
        return k === 0 ? n : `${n} (${k})`
    })
}


//walk, 由實體檔案推得之預期entries
let walk = (abs, rel) => {
    let name = rel.slice(rel.lastIndexOf('/') + 1)
    if (fs.statSync(abs).isDirectory()) {
        let rs = [{ type: 'folder', path: rel, name, text: null }]
        for (let n of fs.readdirSync(abs)) {
            rs.push(...walk(path.join(abs, n), `${rel}/${n}`))
        }
        return rs
    }
    return [{ type: 'file', path: rel, name, text: fs.readFileSync(abs, 'utf8') }]
}


let byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)


describe(`domDropFiles: 真瀏覽器拖曳實體檔案與資料夾(第1493項)`, function() {
    this.timeout(90 * 1000)

    let browser = null
    let html = ''
    let htmlFile = path.join(base, 'page.html')

    before(async function() {
        this.timeout(INSTALL_TIMEOUT + 120 * 1000)
        mkFixtures()
        html = buildHtml(await buildCode())
        fs.writeFileSync(htmlFile, html, 'utf8')
        for (let [k, f] of Object.entries(FRAMES)) {
            if (f.outer && f.file) {
                fs.writeFileSync(path.join(base, `outer-${k}.html`), f.outer(pathToFileURL(htmlFile).href, html), 'utf8')
            }
        }
        browser = await launchBrowser()
    })

    after(async function() {
        if (browser) {
            await lim(browser.close(), 'browser close')
        }
        fs.rmSync(base, { recursive: true, force: true })
    })

    //openDrop, mode為'http'(localhost)、'file'或'lan', kf為FRAMES之鍵(未給為一般頁面); 每案獨立context; crash為分頁崩潰時即reject之Promise, net為未由本檔供應而被擋下之請求
    let openDrop = async (mode, kf) => {
        let f = kf ? FRAMES[kf] : null
        let ctx = await browser.newContext()
        let page = await ctx.newPage()
        let st = { crashed: false, logs: [], net: [] }
        let crash = new Promise((resolve, reject) => {
            page.on('crash', () => {
                st.crashed = true
                reject(new Error('page crashed'))
            })
        })
        crash.catch(() => {})
        page.on('pageerror', (e) => st.logs.push(`pageerror: ${e.message}`))
        page.on('console', (m) => st.logs.push(`console.${m.type()}: ${m.text()}`))
        await page.route((u) => /^https?:$/.test(u.protocol), (r) => {
            st.net.push(r.request().url())
            return r.abort()
        })
        if (mode === 'file') {
            await page.goto(pathToFileURL(f && f.outer ? path.join(base, `outer-${kf}.html`) : htmlFile).href, { waitUntil: 'load' })
        }
        else {
            let origin = mode === 'http' ? 'http://localhost' : LAN_ORIGIN
            let url = `${origin}/page.html`
            let serve = (u, body, headers = {}) => page.route(u, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body, headers }))
            await serve(url, html, f && f.csp ? { 'content-security-policy': f.csp } : {})
            if (f && f.outer) {
                await serve(`${origin}/outer.html`, f.outer(url, html))
            }
            await page.goto(f && f.outer ? `${origin}/outer.html` : url, { waitUntil: 'load' })
        }
        //frame, 被測頁所在之框架; blob iframe由外框頁之程式載入, 故等到被測頁就緒
        let frame = page.mainFrame()
        if (f && f.outer) {
            let t0 = Date.now()
            for (;;) {
                frame = page.frames().find((v) => v.parentFrame() !== null)
                if (frame && await lim(frame.evaluate(() => typeof window.dump === 'function'), 'frame ready', 5000).catch(() => false)) {
                    break
                }
                if (Date.now() - t0 > 20000) {
                    throw new Error('timeout: frame ready')
                }
                await new Promise((resolve) => setTimeout(resolve, 50))
            }
            //框架內之程式執行完, 不代表依座標送出之輸入已能到達框架: 此時拖曳會送到外框頁, 框架永遠等不到離場(實測60次有2次); 故先以滑鼠移動確認能到達
            await lim(frame.evaluate(() => {
                window.MV = 0
                document.addEventListener('mousemove', () => window.MV++)
            }), 'frame input probe', 5000)
            for (let i = 0; ; i++) {
                await lim(page.mouse.move(100 + i % 2, 100), 'mouse move', 5000)
                if (await lim(frame.evaluate(() => window.MV > 0), 'frame input ready', 5000)) {
                    break
                }
                if (Date.now() - t0 > 20000) {
                    throw new Error('timeout: frame input ready')
                }
                await new Promise((resolve) => setTimeout(resolve, 10))
            }
        }
        let cdp = await ctx.newCDPSession(page)
        return { ctx, page, frame, cdp, st, crash }
    }

    //run, 拖入drops(夾具之相對路徑)與items(文字、連結), 等到離場後取回結果; o.frame為FRAMES之鍵、o.pre為拖入前於頁面內執行之函數(注入讀取失敗)
    let run = async (mode, drops, items = [], { frame: kf, pre } = {}) => {
        let o = await openDrop(mode, kf)
        let step = (pm, label, ms) => lim(Promise.race([pm, o.crash]), label, ms)
        try {
            if (pre) {
                await step(o.frame.evaluate(pre), 'pre')
            }
            let data = { items, files: drops.map((d) => path.join(base, d)), dragOperationsMask: 1 }
            for (let type of ['dragEnter', 'dragOver', 'drop']) {
                await step(o.cdp.send('Input.dispatchDragEvent', { type, x: 100, y: 100, data }), `send ${type}`)
            }
            await step(o.frame.waitForFunction(() => window.LOG.includes('dropOut'), null, { timeout: 30000 }), 'wait dropOut', 40000)
            let r = await step(o.frame.evaluate(() => window.dump()), 'dump', 60000)
            let info = await step(o.frame.evaluate(() => {
                //storage: 來源能否讀取localStorage; stored為其內之筆數(判定來源時不得寫入)
                let storage = true
                let stored = 0
                try {
                    stored = window.localStorage.length
                }
                catch (err) {
                    storage = false
                }
                return { LOG: window.LOG, NH: window.NH, secure: window.isSecureContext, protocol: window.location.protocol, storage, stored }
            }), 'info')
            return { ...info, r, crashed: o.st.crashed, logs: o.st.logs, net: o.st.net }
        }
        finally {
            await lim(o.ctx.close(), 'context close').catch(() => {})
        }
    }

    let ENV = {
        http: { protocol: 'http:', secure: true },
        file: { protocol: 'file:', secure: true },
        lan: { protocol: 'http:', secure: false },
    }

    //orders, 各案例(拖入內容)首次讀得之entries路徑順序; 同一內容之另一讀法須與之逐一相同
    let orders = new Map()

    //checkEnv, 頁面環境、分頁未崩潰、無console輸出與未預期之請求、未寫入localStorage、控制代碼之呼叫次數(以控制代碼讀取者各項目於drop事件內各取一次, 其他0次)
    let checkEnv = (mode, res, nItem, kf) => {
        let f = kf ? FRAMES[kf][mode] : { protocol: ENV[mode].protocol, byHandle: mode === 'file', storage: true }
        assert.strict.deepStrictEqual([res.protocol, res.storage, res.stored], [f.protocol, f.storage, 0])
        if (!kf) {
            assert.strict.deepStrictEqual(res.secure, ENV[mode].secure)
        }
        assert.strict.deepStrictEqual(res.crashed, false)
        assert.strict.deepStrictEqual(res.logs, [])
        assert.strict.deepStrictEqual(res.net, [])
        assert.strict.deepStrictEqual(res.NH, f.byHandle ? nItem : 0)
        return f
    }

    //check, 頁面環境、事件、路徑集合與逐檔內容; o.frame為FRAMES之鍵、o.rescued為改用已取得之File之最外層檔案名稱(以entry給出)
    let check = (mode, res, drops, nText = 0, { frame: kf, rescued = [] } = {}) => {
        let { byHandle } = checkEnv(mode, res, drops.length + nText, kf)
        assert.strict.deepStrictEqual(res.LOG, ['dropIn', 'getFiles', 'dropOut'])
        let names = topNames(drops)
        let exp = drops.flatMap((d, i) => walk(path.join(base, d), `/${names[i]}`)).sort(byPath)
        let m = res.r
        assert.strict.deepStrictEqual(m.keys, ['cb', 'entries', 'ev', 'files', 'filesTree'])
        assert.strict.deepStrictEqual(Array.isArray(m.entries), true)
        let got = m.entries.map((e) => ({ type: e.type, path: e.path, name: e.name, text: e.text })).sort(byPath)
        assert.strict.deepStrictEqual(got, exp)
        assert.strict.deepStrictEqual([...m.filesTree].sort(), exp.filter((e) => e.type === 'file').map((e) => e.path).sort())
        //兩種讀法之順序亦相同(http先跑而file://後跑, 同一拖入內容)
        let key = drops.join(',')
        let seq = m.entries.map((e) => e.path)
        if (orders.has(key)) {
            assert.strict.deepStrictEqual(seq, orders.get(key))
        }
        else {
            orders.set(key, seq)
        }
        for (let e of m.entries) {
            assert.strict.deepStrictEqual(e.keys, 'entry,file,handle,name,path,type')
            assert.strict.deepStrictEqual([e.entryNull, e.handleNull], byHandle && !rescued.includes(e.path) ? [true, false] : [false, true])
        }
        //前序: 每一子項排在其資料夾之後
        let seen = new Set()
        for (let e of m.entries) {
            let up = e.path.slice(0, e.path.lastIndexOf('/'))
            assert.strict.deepStrictEqual(up === '' || seen.has(up), true, `parent of ${e.path} must come first`)
            seen.add(e.path)
        }
        //files: 最外層之檔案(含類型為空者), 不含資料夾
        let tops = drops.map((d, i) => ({ d, name: names[i] })).filter((v) => !fs.statSync(path.join(base, v.d)).isDirectory())
        assert.strict.deepStrictEqual(m.files.map((v) => ({ type: v.type, name: v.name, mime: v.mime, text: v.text })), tops.map((v) => ({
            type: 'file',
            name: v.name,
            mime: v.name.endsWith('.txt') ? 'text/plain' : '',
            text: fs.readFileSync(path.join(base, v.d), 'utf8'),
        })))
    }

    let CASES = [
        ['a folder of 99 files', ['n99']],
        ['a folder of 100 files', ['n100']],
        ['a folder of 101 files', ['n101']],
        ['a folder of 250 files', ['n250']],
        ['130 files in a sub folder, 101 in a sub sub folder and a fourth level', ['big']],
        ['an empty folder, chinese and space names, no extension and an unknown extension inside a folder', ['mix']],
        ['two folders, a typed file, a file without extension and an unknown extension in one drop', ['typed.txt', 'n101', 'noext2', 'mix', 'odd2.zzz9']],
        ['only folders: two folders with the same name', ['p1/dirA', 'p2/dirA']],
    ]

    for (let mode of ['http', 'file']) {
        let label = mode === 'http' ? 'on an http (localhost) page, reading by entries' : 'on a file:// page, reading by file system handles'
        describe(label, function() {

            for (let [title, drops] of CASES) {
                it(`should read every file with its content when dropping ${title}`, async function() {
                    check(mode, await run(mode, drops), drops)
                })
            }

            //spec: 拖曳文字、連結: 不拋錯, 三個陣列皆空, 照常派發getFiles
            it(`should give empty arrays and still emit getFiles when dropping a text and a link`, async function() {
                let items = [{ mimeType: 'text/plain', data: 'hello' }, { mimeType: 'text/uri-list', data: 'http://example.invalid/' }]
                let res = await run(mode, [], items)
                check(mode, res, [], 2)
            })

            it(`should keep the correspondence when a text comes with files and a folder`, async function() {
                let drops = ['noext2', 'n99', 'typed.txt']
                let res = await run(mode, drops, [{ mimeType: 'text/plain', data: 'hello' }])
                check(mode, res, drops, 1)
            })

        })
    }

    //spec【讀法】【讀取失敗】【限制】: 不透明來源不呼叫getAsFileSystemHandle(分頁不得崩潰); 讀不到資料夾者, 拖入含資料夾時為error, 只拖檔案則取得各檔之名稱與內容
    describe('inside an embedded frame or a sandboxed page', function() {

        for (let mode of ['http', 'file']) {
            for (let [kf, f] of Object.entries(FRAMES)) {
                if (!f[mode]) {
                    continue
                }
                let where = `${f.label} on ${mode === 'http' ? 'an http (localhost)' : 'a file://'} page`

                it(`should give the names and the contents of the files without crashing the page when dropping only files, in ${where}`, async function() {
                    let drops = ['typed.txt', 'noext2', 'odd2.zzz9']
                    check(mode, await run(mode, drops, [], { frame: kf }), drops, 0, { frame: kf })
                })

                it(`should ${f[mode].folder ? 'read the whole folder' : 'emit error instead of getFiles, without crashing the page,'} when dropping files and a folder, in ${where}`, async function() {
                    let drops = ['typed.txt', 'mix', 'noext2']
                    let res = await run(mode, drops, [], { frame: kf })
                    if (f[mode].folder) {
                        check(mode, res, drops, 0, { frame: kf })
                        return
                    }
                    checkEnv(mode, res, drops.length, kf)
                    assert.strict.deepStrictEqual(res.LOG, ['dropIn', 'error:EncodingError', 'dropOut'])
                    assert.strict.deepStrictEqual(res.r, null)
                })

            }
        }

    })

    //spec【讀取失敗】: 最外層檔案讀不到時改用dataTransfer.files內對應之File; 以真瀏覽器之entry與File驗對應與內容, 只有「讀取失敗」為注入(改頁面內瀏覽器物件之方法, 僅對指定之檔案失敗)
    describe('when a top level file cannot be read', function() {

        let drops = ['typed.txt', 'mix', 'noext2']
        let text = [{ mimeType: 'text/plain', data: 'hello' }]

        it(`should use the File taken from dataTransfer.files when file() fails on an http page`, async function() {
            let pre = () => {
                let fun = window.DataTransferItem.prototype.webkitGetAsEntry
                window.DataTransferItem.prototype.webkitGetAsEntry = function() {
                    let entry = fun.call(this)
                    if (entry && entry.name === 'noext2') {
                        entry.file = (ok, ng) => setTimeout(() => ng(new DOMException('injected', 'NotReadableError')), 0)
                    }
                    return entry
                }
            }
            check('http', await run('http', drops, text, { pre }), drops, 1)
        })

        it(`should use the File taken from dataTransfer.files when getFile() fails on a file:// page`, async function() {
            let pre = () => {
                let fun = window.FileSystemFileHandle.prototype.getFile
                window.FileSystemFileHandle.prototype.getFile = function() {
                    if (this.name === 'noext2') {
                        return Promise.reject(new DOMException('injected', 'NotReadableError'))
                    }
                    return fun.call(this)
                }
            }
            check('file', await run('file', drops, text, { pre }), drops, 1, { rescued: ['/noext2'] })
        })

        it(`should use the File taken from dataTransfer.files when the handle is rejected on a file:// page`, async function() {
            let pre = () => {
                let fun = window.DataTransferItem.prototype.getAsFileSystemHandle
                window.DataTransferItem.prototype.getAsFileSystemHandle = function() {
                    let pm = fun.call(this)
                    return pm.then((h) => {
                        if (h && h.kind === 'file') {
                            throw new DOMException('injected', 'NotAllowedError')
                        }
                        return h
                    })
                }
            }
            check('file', await run('file', drops, text, { pre }), drops, 1, { rescued: ['/typed.txt', '/noext2'] })
        })

    })

    describe('on an intranet http page (isSecureContext false)', function() {

        //spec: 非安全環境不得呼叫getAsFileSystemHandle(呼叫會使分頁被瀏覽器結束), 仍取得全部檔案
        it(`should not crash the page nor call getAsFileSystemHandle, and should read all files`, async function() {
            let drops = ['typed.txt', 'n250', 'noext2', 'mix']
            check('lan', await run('lan', drops), drops)
        })

    })

})
