import assert from 'assert'
import { launchBrowser, openPage } from './tools/browserKit.mjs'


//isAbortSignal之真瀏覽器行為(排程第1025項): 他realm(iframe)之真signal為true且可addEventListener、可讀reason; 瀏覽器以內部槽判定, Proxy與Object.create(真signal)為false
//  另驗evEmit於瀏覽器之逐一派發(eventemitter3之瀏覽器ESM建置版): 首個監聽器拋錯, 其後者照呼叫
//  playwright-core之headless shell, 頁面以ES module載入本庫src, 不連外網


describe(`isAbortSignal與evEmit(真瀏覽器)`, function() {

    this.timeout(11 * 60 * 1000)

    let browser = null
    let h = null

    before(async function() {
        browser = await launchBrowser()
        h = await openPage(browser, {
            mods: {
                isAbortSignal: '/src/isAbortSignal.mjs',
                isCallbackFun: '/src/isCallbackFun.mjs',
                evEmit: '/src/evEmit.mjs',
                evem: '/src/evem.mjs',
            },
        })
    })

    after(async function() {
        if (h) {
            await h.close()
        }
        if (browser) {
            await browser.close()
        }
    })

    it(`本realm與iframe之真signal為true且可addEventListener(中止時收到)、可讀reason; 鴨子物件、Object.create、Proxy、已撤銷Proxy為false`, async function() {
        let r = await h.page.evaluate(async() => {
            let isAbortSignal = window.mods.isAbortSignal.default
            let frame = document.createElement('iframe')
            document.body.appendChild(frame)
            let W = frame.contentWindow
            let ac = new W.AbortController()
            let cross = ac.signal
            let isCross = !(cross instanceof AbortSignal)
            let judgedCross = isAbortSignal(cross)
            let hit = 0
            cross.addEventListener('abort', () => {
                hit += 1
            })
            ac.abort('why')
            let main = new AbortController()
            let revoked = Proxy.revocable(new AbortController().signal, {})
            revoked.revoke()
            return {
                isCross,
                judgedCross,
                hit,
                reason: cross.reason,
                aborted: cross.aborted,
                main: isAbortSignal(main.signal),
                crossAborted: isAbortSignal(cross),
                timeout: isAbortSignal(AbortSignal.timeout(100000)),
                duck: isAbortSignal({ aborted: false, addEventListener() {}, removeEventListener() {} }),
                proto: isAbortSignal(Object.create(AbortSignal.prototype)),
                createdFromReal: isAbortSignal(Object.create(main.signal)),
                proxy: isAbortSignal(new Proxy(main.signal, {})),
                revokedProxy: isAbortSignal(revoked.proxy),
                crossProxy: isAbortSignal(new Proxy(cross, {})),
            }
        })
        assert.strict.deepStrictEqual(r, {
            isCross: true,
            judgedCross: true,
            hit: 1,
            reason: 'why',
            aborted: true,
            main: true,
            crossAborted: true,
            timeout: true,
            duck: false,
            proto: false,
            createdFromReal: false,
            proxy: false,
            revokedProxy: false,
            crossProxy: false,
        })
    })

    it(`iframe之函數: isCallbackFun對一般與async函數true、async generator函數false`, async function() {
        let r = await h.page.evaluate(() => {
            let isCallbackFun = window.mods.isCallbackFun.default
            let frame = document.createElement('iframe')
            document.body.appendChild(frame)
            let W = frame.contentWindow
            let mk = (code) => W.eval(code)
            return [mk('(function() {})'), mk('(async () => {})'), mk('(async function*() {})')].map((f) => isCallbackFun(f))
        })
        assert.strict.deepStrictEqual(r, [true, true, false])
    })

    it(`evEmit於瀏覽器逐一派發: 首個監聽器拋錯, 其後者照呼叫, 回傳false, error事件收到`, async function() {
        let r = await h.page.evaluate(() => {
            let evEmit = window.mods.evEmit.default
            let ev = window.mods.evem.default()
            let seq = []
            ev.on('error', (m) => seq.push(`error:${m.msg.message}`))
            ev.on('ev', () => {
                throw new Error('boom')
            })
            ev.on('ev', () => seq.push('L2'))
            let b = evEmit(ev, 'ev', [])
            return { b, seq }
        })
        assert.strict.deepStrictEqual(r, { b: false, seq: ['error:boom', 'L2'] })
    })

})
