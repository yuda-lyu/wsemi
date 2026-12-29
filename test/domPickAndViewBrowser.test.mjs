import assert from 'assert/strict'
import path from 'path'
import fs from 'fs'
import { rollup } from 'rollup'
import { nodeResolve } from '@rollup/plugin-node-resolve'
import commonjs from '@rollup/plugin-commonjs'
import { launchBrowser, openPage, INSTALL_TIMEOUT, ROOT } from './tools/browserKit.mjs'


//domShowInputAndGetFiles同頁多處同時選檔, 與domShowImages圖片無法載入之真瀏覽器測試; 規格見兩函數之JSDoc
describe('domShowInputAndGetFiles, domShowImages in a real browser', function() {

    let browser = null

    before(async function() {
        this.timeout(INSTALL_TIMEOUT + 60000)
        browser = await launchBrowser()
    })
    after(async function() {
        if (browser !== null) {
            await browser.close()
        }
    })

    it('should let two file pickers of one page end separately, in any order', async function() {
        for (let order of [[0, 1], [1, 0]]) {
            let p = await openPage(browser, { mods: { d: '/src/domShowInputAndGetFiles.mjs' } })
            try {
                let choosers = []
                for (let i = 0; i < 2; i++) {
                    let pm = p.page.waitForEvent('filechooser', { timeout: 20000 })
                    await p.page.evaluate((i) => {
                        window.RS = window.RS || []
                        window.mods.d.default().then((r) => {
                            window.RS[i] = r.files.map((f) => f.name)
                        })
                    }, i)
                    choosers.push(await pm)
                }
                assert.equal(await p.page.locator('input[type=file]').count(), 2)
                for (let i of order) {
                    await choosers[i].setFiles({ name: `${i}.txt`, mimeType: 'text/plain', buffer: Buffer.from('x') })
                    await p.page.waitForFunction((i) => window.RS[i] !== undefined, i, { timeout: 20000 })
                }
                assert.deepEqual(await p.page.evaluate(() => window.RS), [['0.txt'], ['1.txt']])
                assert.equal(await p.page.locator('input[type=file]').count(), 0)
            }
            finally {
                await p.close()
            }
        }
    })

    describe('domShowImages opt.onImageError', function() {

        let png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
        let code = ''

        before(async function() {
            let bundle = await rollup({
                input: path.join(ROOT, 'src/domShowImages.mjs'),
                plugins: [{ name: 'css', load: (id) => (id.endsWith('.css') ? 'export default ""' : null) }, nodeResolve({ browser: true }), commonjs()],
                onwarn: () => {},
            })
            let { output } = await bundle.generate({ format: 'es' })
            await bundle.close()
            code = output[0].code
        })

        //view, 開啟檢視器至show()之判定成立, 回傳所收到之通知與畫面上是否仍有載入中圖示
        let open = async (body) => {
            let p = await openPage(browser, {
                body,
                head: `<style>${fs.readFileSync(path.join(ROOT, 'node_modules/viewerjs/dist/viewer.css'), 'utf8')}</style>`,
                mods: { d: '/code.mjs' },
                routes: {
                    '/code.mjs': { contentType: 'text/javascript', body: code },
                    '/ok.png': { contentType: 'image/png', body: png },
                    '/bad.png': { contentType: 'image/png', body: 'not a png' },
                    '/abort.png': (r) => r.abort(),
                },
            })
            await p.page.evaluate(() => {
                window.LOG = []
                window.show = (opt) => {
                    let g = document.querySelector('#g')
                    window.mods.d.default(document.querySelector('img'), g, {
                        onImageError: (m) => window.LOG.push(['error', m.index, m.originalImage.getAttribute('src'), m.image === document.querySelector('.viewer-canvas img')]),
                        viewed: (e) => window.LOG.push(['viewed', e.detail.index]),
                        ...opt,
                    }).then((v) => window.LOG.push([v]))
                }
            })
            let log = () => p.page.evaluate(() => window.LOG)
            let wait = (n) => p.page.waitForFunction((n) => window.LOG.length >= n, n, { timeout: 20000 })
            return { ...p, log, wait }
        }

        it('should notify once when the image can not be loaded, end the visible loading icon, and still resolve on close', async function() {
            for (let src of ['/none.png', '/bad.png', '/abort.png', 'data:image/png;base64,AAAA']) {
                let p = await open(`<img src="${src}">`)
                try {
                    await p.page.evaluate(() => window.show())
                    await p.wait(1)
                    await p.page.waitForTimeout(100)
                    assert.deepEqual(await p.log(), [['error', 0, src, true]], src)
                    assert.equal(await p.page.locator('.viewer-loading').filter({ visible: true }).count(), 0, src)
                    await p.page.keyboard.press('Escape')
                    await p.wait(2)
                    assert.deepEqual((await p.log())[1], ['close'])
                    assert.deepEqual(p.logs.pageerror, [])
                }
                finally {
                    await p.close()
                }
            }
        })

        it('should notify only for the images of a group that fail, and not when a fallback source loads', async function() {
            let p = await open('<div id="g"><img src="/ok.png"><img src="/none.png"><img src="/ok.png"></div>')
            try {
                await p.page.evaluate(() => window.show())
                await p.wait(1)
                for (let n of [2, 3]) {
                    await p.page.waitForTimeout(400) //等檢視器之顯示動畫結束才接受下一張
                    await p.page.keyboard.press('ArrowRight')
                    await p.wait(n)
                }
                assert.deepEqual(await p.log(), [['viewed', 0], ['error', 1, '/none.png', true], ['viewed', 2]])
            }
            finally {
                await p.close()
            }
            //有縮圖列者, 檢視器先試opt.url所給之來源, 失敗後改用縮圖之來源而成功
            let p2 = await open('<img src="/ok.png">')
            try {
                await p2.page.evaluate(() => window.show({ navbar: true, url: () => '/none.png' }))
                await p2.wait(1)
                await p2.page.waitForTimeout(200)
                assert.deepEqual(await p2.log(), [['viewed', 0]])
            }
            finally {
                await p2.close()
            }
        })

    })

})
