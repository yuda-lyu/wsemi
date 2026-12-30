import assert from 'assert/strict'
import path from 'path'
import { launchBrowser, openPage, INSTALL_TIMEOUT } from './tools/browserKit.mjs'


//domAlert關閉按鈕之鍵盤操作(真瀏覽器: playwright-core驅動之headless Chromium, 頁面以ES module載入本庫src, 不依賴./dist, 不連外網, 不比對標準圖)
//  規格來源: src/domAlert.mjs之JSDoc第5、5a點(R-DOMALERT-01之D8): 原生button, 可由Tab到達, 聚焦中按Enter或空白鍵即關閉, 可讀名稱為'Close', 取得焦點時✕淡入, 不自動取得焦點
//  「Tab停駐」「Enter與空白鍵觸發click」「可讀名稱之計算」「焦點外框」為瀏覽器之語義, test/domAlert.test.mjs之假DOM驗不到
//  修前紅驗證: 環境變數WSEMI_DOMALERT_SRC指向他版檔案時, 頁面改載該檔(取代/src/domAlert.mjs)


let SRC_OVERRIDE = null
if (process.env.WSEMI_DOMALERT_SRC) {
    SRC_OVERRIDE = { '/src/domAlert.mjs': path.resolve(process.env.WSEMI_DOMALERT_SRC) }
}


describe(`domAlert (real browser)`, function() {
    this.timeout(60000)

    let browser = null
    let opened = []

    before(async function() {
        this.timeout(INSTALL_TIMEOUT + 60 * 1000)
        browser = await launchBrowser()
    })

    after(async function() {
        if (browser) {
            await browser.close()
        }
    })

    afterEach(async function() {
        for (let o of opened.splice(0)) {
            try {
                await o.close()
            }
            catch (err) {}
        }
    })

    //open, 開頁(頁面內有一個輸入框#ipt並先取得焦點), 顯示一則彈窗(時間給很長, 關閉只來自鍵盤操作), 關閉時記於window.nClosed
    let open = async () => {
        let o = await openPage(browser, { body: `<input id="ipt">`, mods: { domAlert: '/src/domAlert.mjs' }, overrides: SRC_OVERRIDE })
        opened.push(o)
        await o.page.focus('#ipt')
        await o.page.evaluate(() => {
            window.nClosed = 0 //window.closed為瀏覽器之唯讀屬性
            window.mods.domAlert.default('hello message', { time: 600000 }).then(() => {
                window.nClosed++
            })
        })
        return o.page
    }

    let state = (page) => page.evaluate(() => {
        let e = document.activeElement
        return { tag: e.tagName, panels: document.querySelectorAll('[id^="alt-"]').length, closed: window.nClosed }
    })

    it(`should not take the focus when shown, be reached by Tab, have the accessible name 'Close' and a visible focus outline`, async function() {
        let page = await open()
        assert.deepEqual((await state(page)).tag, 'INPUT') //不自動取得焦點
        await page.keyboard.press('Tab')
        assert.deepEqual((await state(page)).tag, 'BUTTON')
        assert.equal(await page.getByRole('button', { name: 'Close', exact: true }).count(), 1) //可讀名稱由瀏覽器依無障礙規則計算
        assert.equal(await page.getByRole('button', { name: 'Close', exact: true }).evaluate((e) => e === document.activeElement), true)
        await page.waitForFunction(() => Number(getComputedStyle(document.activeElement).opacity) === 1) //取得焦點即淡入
        let outline = await page.evaluate(() => {
            let s = getComputedStyle(document.activeElement)
            return [s.outlineStyle !== 'none', parseFloat(s.outlineWidth) > 0]
        })
        assert.deepEqual(outline, [true, true])
        await page.keyboard.press('Shift+Tab') //可離開: 不困住焦點
        assert.deepEqual((await state(page)).tag, 'INPUT')
    })

    for (let [key, label] of [['Enter', 'Enter'], ['Space', '空白鍵']]) {
        it(`should close the panel once and resolve the Promise when ${label} is pressed on the focused close button`, async function() {
            let page = await open()
            await page.keyboard.press(key) //對照: 焦點在輸入框時按鍵不關閉
            assert.deepEqual(await state(page), { tag: 'INPUT', panels: 2, closed: 0 }) //2: 彈窗與其關閉按鈕之id皆以alt-起頭
            await page.keyboard.press('Tab')
            await page.keyboard.press(key)
            await page.waitForFunction(() => window.nClosed === 1)
            assert.deepEqual(await state(page), { tag: 'BODY', panels: 0, closed: 1 })
        })
    }

})
