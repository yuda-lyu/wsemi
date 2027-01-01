/* eslint-disable no-new-wrappers -- 測試刻意以包裝物件驗證非預期之輸入 */
import assert from 'assert'
import { mock } from 'node:test'
import { mkBrowserFake, clearBrowserFake, track, flush } from './tools/browserFakeKit.mjs'
import { monoFollowDate } from './tools/timeKit.mjs'


//規格: 主控dspec〈輸入參數之檢測機制〉§11 Q1-g〈domAlert〔使用者2026-11-12定:「domAlert D1~D7依你建議」〕〉
//  D1 msg無效不顯示、回已完成之Promise; D2 opt非物件視為{}; D3 time須為有限且非負之數字否則預設4000; D4 按✕亦resolve(先resolve再移除);
//  D5 數值類opt逐一檢查、無效用該欄預設; D5b paddingStyle(及closeIconShift)部分給鍵其餘保留預設; D6 行為不改(HTML插入); D7 ✕以addEventListener綁定、移除行內事件與全域ttWAlert*
//以最小假window/document(test/tools/browserFakeKit.mjs)觀察元素、樣式字串與事件; 計時以假時鐘(mock.timers之setInterval、setTimeout、Date), 以「推進虛擬時間後Promise是否已完成」判定, 不以真實延時
//domAlert有模組層之佇列與計時器, 每案以查詢字串載入新的模組實例(互不影響); 外觀、版面與淡入淡出之實際呈現另以真Chromium實測


let nLoad = 0
async function load() {
    nLoad++
    return (await import(`../src/domAlert.mjs?ws430=${nLoad}`)).default
}


//styleTexts, 彈窗內全部樣式字串(元素之style屬性, 及innerHTML內之style="..."), 去多餘空白; 與DOM建構方式無關
function styleTexts(root) {
    let out = []
    let walk = (e) => {
        let s = e.getAttribute('style')
        if (s !== null) {
            out.push(s)
        }
        for (let m of String(e.innerHTML).matchAll(/style="([^"]*)"/g)) {
            out.push(m[1])
        }
        for (let c of e.children) {
            walk(c)
        }
    }
    walk(root)
    return out.map((s) => s.replace(/\s+/g, ' ').trim())
}


//allHtml, 彈窗內全部innerHTML字串
function allHtml(root) {
    let out = String(root.innerHTML)
    for (let c of root.children) {
        out += allHtml(c)
    }
    return out
}


//findCancel, 關閉按鈕(id為alt-開頭且非彈窗本身之元素)
function findCancel(panel) {
    return panel.find((e) => typeof e.id === 'string' && e.id.startsWith('alt-') && e.id !== panel.id)
}


describe(`domAlert`, function() {

    let env = null
    let restoreMono = null
    let act = null //存活之setInterval
    let si = null
    let ci = null

    beforeEach(function() {
        env = mkBrowserFake()
        mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 0 })
        restoreMono = monoFollowDate()
        si = globalThis.setInterval
        ci = globalThis.clearInterval
        act = new Set()
        globalThis.setInterval = (fn, ms) => {
            let id = si(fn, ms)
            act.add(id)
            return id
        }
        globalThis.clearInterval = (id) => {
            act.delete(id)
            return ci(id)
        }
    })

    afterEach(function() {
        globalThis.setInterval = si
        globalThis.clearInterval = ci
        restoreMono()
        mock.timers.reset()
        clearBrowserFake()
        env = null
    })

    //正常用法: 時間到resolve並移除, 計時器停止(行為不改)
    it(`should show a panel, resolve after opt.time(1000ms) and remove the panel, then stop the interval [正常用法]`, async function() {
        let domAlert = await load()
        let st = track(domAlert('msg', { time: 1000 }))
        let n0 = env.body.children.length
        mock.timers.tick(950)
        await flush()
        let v1 = st.v
        mock.timers.tick(150)
        await flush()
        assert.strict.deepStrictEqual([n0, v1, st.v, env.body.children.length, act.size], [1, 'pending', 'resolved', 0, 0])
    })

    //規格: R-TIME-MONO-01, 顯示多久以單調時鐘計, 系統時鐘被調整時照常於opt.time關閉
    for (let shift of [-3600000, 3600000]) {
        it(`should close after opt.time when the system clock is moved ${shift < 0 ? 'back' : 'forward'} by an hour while the panel is shown`, async function() {
            let domAlert = await load()
            let st = track(domAlert('msg', { time: 1000 }))
            mock.timers.tick(500)
            let now = Date.now
            Date.now = () => now() + shift //假時鐘之Date, 於afterEach隨mock.timers.reset還原
            mock.timers.tick(450)
            await flush()
            let v1 = st.v
            mock.timers.tick(150)
            await flush()
            assert.strict.deepStrictEqual([v1, st.v, env.body.children.length, act.size], ['pending', 'resolved', 0, 0])
        })
    }

    //D1 msg非非空字串: 不顯示、回已完成之Promise(修前: 回undefined)
    it(`should not show and return a resolved Promise when msg is not a non-empty string [D1]`, async function() {
        let domAlert = await load()
        //包裝字串(規格§3.4 S1)與不可讀之Proxy、拋錯之存取器亦無效, 仍回已完成之Promise而不拋錯(外審terra 3、4)
        let pr = Proxy.revocable({}, {})
        pr.revoke()
        let throwingTag = {
            get [Symbol.toStringTag]() {
                throw new Error('SENSITIVE')
            },
        }
        let vs = [undefined, null, '', 123, {}, [], new String(''), new String('x'), pr.proxy, throwingTag]
        let sts = vs.map((v) => track(domAlert(v)))
        await flush()
        assert.strict.deepStrictEqual([sts.map((s) => s.v), env.body.children.length, act.size], [vs.map(() => 'resolved'), 0, 0])
    })

    //D2 opt非物件視為{}(修前: opt=null拋TypeError)
    it(`should treat non-object opt(null, string, number, array) as {} [D2]`, async function() {
        let domAlert = await load()
        let out = []
        for (let o of [null, 'abc', 123, [], true]) {
            let r = null
            try {
                r = track(domAlert('msg', o)).v
            }
            catch (err) {
                r = 'throw'
            }
            out.push(r)
        }
        let sts = styleTexts(env.body.children[0] || env.body)
        assert.strict.deepStrictEqual([out, env.body.children.length, sts.includes('position:relative; padding:14px 26px 14px 14px;')], [['pending', 'pending', 'pending', 'pending', 'pending'], 5, true])
        mock.timers.tick(5000)
    })

    //D2、V11: opt為不可讀之Proxy視為{}; opt之鍵讀取拋錯視為未給而用該欄預設(外審terra 4)
    it(`should treat an unreadable opt(revoked Proxy) as {} and a throwing getter of a key as not given [D2, V11]`, async function() {
        let domAlert = await load()
        let pr = Proxy.revocable({}, {})
        pr.revoke()
        let r1 = 'pending'
        try {
            r1 = track(domAlert('a', pr.proxy)).v
        }
        catch (err) {
            r1 = 'throw'
        }
        let opt = {
            get time() {
                throw new Error('SENSITIVE')
            },
            get borderWidth() {
                throw new Error('SENSITIVE')
            },
            get position() {
                throw new Error('SENSITIVE')
            },
        }
        let st = 'pending'
        try {
            st = track(domAlert('b', opt))
        }
        catch (err) {
            st = { v: 'throw' }
        }
        let p2 = env.body.children[1]
        let s = p2 ? styleTexts(p2)[0] : ''
        mock.timers.tick(3950)
        await flush()
        let v1 = st.v
        mock.timers.tick(200)
        await flush()
        assert.strict.deepStrictEqual([r1, s.includes('border:1px solid'), p2 ? p2.style.right : null, v1, st.v], ['pending', true, '16px', 'pending', 'resolved'])
    })

    //D2: 帶自訂Symbol.toStringTag之一般物件仍為設定物件(同修前; 外審terra複核N4), 陣列視為{}
    it(`should treat a plain object with a custom Symbol.toStringTag as opt, and an array as {} [D2, 外審terra複核N4]`, async function() {
        let domAlert = await load()
        domAlert('a', { [Symbol.toStringTag]: 'MyOptions', position: 'bottom-left' })
        let arr = []
        arr.position = 'bottom-left'
        domAlert('b', arr)
        let [p1, p2] = env.body.children
        assert.strict.deepStrictEqual([p1.style.left, p1.style.bottom, p2.style.right, p2.style.top], ['16px', '16px', '16px', '16px'])
        mock.timers.tick(5000)
    })

    //V11: 數值類opt之debug於全部鍵讀完後才讀一次(外審terra第5條: debug之存取器不得影響其後鍵之讀取)
    it(`should read opt.debug at most once and only after all numeric opts are read [V11, 外審terra 5]`, async function() {
        let parseNumOpt = (await import('../src/_numOpt.mjs')).default
        parseNumOpt.resetWarned()
        let domAlert = await load()
        let order = []
        let ms = []
        let opt = {
            get time() {
                order.push('time')
                return 'bad'
            },
            get borderWidth() {
                order.push('borderWidth')
                return this._bw
            },
            _bw: 2,
            get debug() {
                order.push('debug')
                this._bw = 99 //若早於borderWidth讀取即會改變其值
                return true
            },
            funLog: (m) => ms.push(m),
        }
        domAlert('a', opt)
        let s = styleTexts(env.body.children[0])[0]
        assert.strict.deepStrictEqual([order.filter((k) => k === 'debug').length, order.indexOf('debug') > order.indexOf('borderWidth'), s.includes('border:2px solid'), ms.filter((m) => m.startsWith('[wsemi domAlert] invalid opt.time')).length], [1, true, true, 1])
        parseNumOpt.resetWarned()
        mock.timers.tick(5000)
    })

    it(`should not read opt.debug when all numeric opts are valid [V11]`, async function() {
        let domAlert = await load()
        let n = 0
        domAlert('a', {
            time: 1000,
            borderWidth: 2,
            get debug() {
                n++
                return true
            },
        })
        assert.strict.deepStrictEqual(n, 0)
        mock.timers.tick(5000)
    })

    //D3 time非有限或為負: 用預設4000(修前: NaN、Infinity永不自動關閉、全域計時器空轉)
    it(`should use default 4000ms when opt.time is NaN, Infinity, -Infinity, negative, non-numeric or a wrapper object [D3]`, async function() {
        let vs = [NaN, Infinity, -Infinity, -1, 'abc', {}, new Number(100), '0x10']
        let out = []
        for (let v of vs) {
            let domAlert = await load()
            let st = track(domAlert('msg', { time: v }))
            mock.timers.tick(3950)
            await flush()
            let v1 = st.v
            mock.timers.tick(200)
            await flush()
            out.push([v1, st.v, act.size])
        }
        assert.strict.deepStrictEqual(out, vs.map(() => ['pending', 'resolved', 0]))
    })

    //D3 time為數字字串(有效數字, 同R-OPT-VAL-01之K4: 數值輸入支援字串型數字): 採用其值(修前: 非number型別一律4000)
    it(`should accept a numeric string opt.time('100') as 100ms [D3, K4]`, async function() {
        let domAlert = await load()
        let st = track(domAlert('msg', { time: '100' }))
        mock.timers.tick(200)
        await flush()
        assert.strict.deepStrictEqual([st.v, act.size], ['resolved', 0])
    })

    //D3 time為0: 有效(非負), 於下一次偵測即關閉(行為不改)
    it(`should accept opt.time 0 and close at the next detection [D3 非負]`, async function() {
        let domAlert = await load()
        let st = track(domAlert('msg', { time: 0 }))
        mock.timers.tick(100)
        await flush()
        assert.strict.deepStrictEqual(st.v, 'resolved')
    })

    //D4 按✕關閉: 先resolve再移除(修前: Promise永不完成); 以事件同步(click後只執行微任務, 不推進時間)
    it(`should resolve the returned Promise when the close button(✕) is clicked, then remove the panel [D4]`, async function() {
        let domAlert = await load()
        let st = track(domAlert('msg', { time: 4000 }))
        let st2 = track(domAlert('msg2', { time: 4000 }))
        let panel = env.body.children[0]
        let btn = findCancel(panel)
        assert.ok(btn, 'close button element exists')
        btn.click()
        let connected = panel.isConnected
        await flush()
        //只關閉被按之彈窗, 另一則不受影響
        assert.strict.deepStrictEqual([st.v, connected, st2.v, env.body.children.length], ['resolved', false, 'pending', 1])
        mock.timers.tick(5000)
        await flush()
        assert.strict.deepStrictEqual([st2.v, env.body.children.length, act.size], ['resolved', 0, 0])
    })

    it(`should resolve before removing the panel when the close button is clicked [D4 先resolve再移除]`, async function() {
        let domAlert = await load()
        let p = domAlert('msg', { time: 4000 })
        let panel = env.body.children[0]
        let order = []
        let r0 = p.resolve
        p.resolve = (...args) => {
            order.push(['resolve', panel.isConnected])
            return r0(...args)
        }
        findCancel(panel).click()
        order.push(['after', panel.isConnected])
        assert.strict.deepStrictEqual(order, [['resolve', true], ['after', false]])
    })

    it(`should ignore later timeout after the close button closed it(no error, resolved once) [D4]`, async function() {
        let domAlert = await load()
        let p = domAlert('msg', { time: 1000 })
        let n = 0
        p.then(() => {
            n++
        })
        findCancel(env.body.children[0]).click()
        mock.timers.tick(3000)
        await flush()
        assert.strict.deepStrictEqual([n, env.body.children.length, act.size], [1, 0, 0])
    })

    //預設樣式(行為不改)
    it(`should render default styles unchanged [D5 預設, 外觀不變]`, async function() {
        let domAlert = await load()
        domAlert('msg')
        let sts = styleTexts(env.body.children[0])
        let e = [
            'display:inline-block; color:#000; background:#fff; border:1px solid #ebeef5; border-radius:8px; box-shadow:0 2px 12px 0 rgba(0,0,0,.1);',
            'position:relative; padding:14px 26px 14px 14px;',
            'display:flex; align-items:center;',
            'margin-right:10px;',
            'display:flex;',
            'position:absolute; top:10px; right:10px;',
            'display:flex; margin:0; padding:0; border:0; background:transparent; cursor:pointer; opacity:0;',
        ]
        assert.strict.deepStrictEqual(e.filter((s) => !sts.includes(s)), [])
        mock.timers.tick(5000)
    })

    //D5 數值類opt逐一檢查, 無效用該欄預設(修前: 原樣寫入樣式如'xpx'、'[object Object]px')
    it(`should use default 1 for invalid opt.borderWidth and default 8 for invalid opt.borderRadius [D5]`, async function() {
        let vs = ['x', {}, NaN, Infinity, -1, '0x10', new Number(2), [], true]
        let out = []
        for (let v of vs) {
            let domAlert = await load()
            domAlert('msg', { borderWidth: v, borderRadius: v })
            let s = styleTexts(env.body.children[env.body.children.length - 1])[0]
            out.push([s.includes('border:1px solid #ebeef5;'), s.includes('border-radius:8px;')])
            mock.timers.tick(5000)
        }
        assert.strict.deepStrictEqual(out, vs.map(() => [true, true]))
    })

    it(`should accept valid numbers(including 0 and numeric strings) for opt.borderWidth and opt.borderRadius [D5 有效值]`, async function() {
        let domAlert = await load()
        domAlert('msg', { borderWidth: 15, borderRadius: 0 })
        domAlert('msg', { borderWidth: '2', borderRadius: '3.5' })
        let s1 = styleTexts(env.body.children[0])[0]
        let s2 = styleTexts(env.body.children[1])[0]
        assert.strict.deepStrictEqual([s1.includes('border:15px solid'), s1.includes('border-radius:0px;'), s2.includes('border:2px solid'), s2.includes('border-radius:3.5px;')], [true, true, true, true])
        mock.timers.tick(5000)
    })

    it(`should use each key's default for invalid keys of opt.paddingStyle, and defaults for non-object opt.paddingStyle [D5]`, async function() {
        let cs = [
            [{ top: 'abc', left: {} }, 'padding:14px 26px 14px 14px;'],
            [{ top: NaN, right: Infinity, bottom: -1, left: '0x10' }, 'padding:14px 26px 14px 14px;'],
            ['abc', 'padding:14px 26px 14px 14px;'],
            [123, 'padding:14px 26px 14px 14px;'],
            [{ top: '3', right: 0 }, 'padding:3px 0px 14px 14px;'],
        ]
        let out = []
        for (let [v] of cs) {
            let domAlert = await load()
            domAlert('msg', { paddingStyle: v })
            out.push(styleTexts(env.body.children[env.body.children.length - 1])[1])
            mock.timers.tick(5000)
        }
        assert.strict.deepStrictEqual(out, cs.map(([, e]) => `position:relative; ${e}`))
    })

    //D5b paddingStyle部分給鍵其餘保留預設(修前: 其餘變0)
    it(`should keep defaults for keys not given in opt.paddingStyle [D5b]`, async function() {
        let domAlert = await load()
        domAlert('msg', { paddingStyle: { top: 5 } })
        domAlert('msg', { paddingStyle: { right: 2, left: 7 } })
        let a = styleTexts(env.body.children[0])[1]
        let b = styleTexts(env.body.children[1])[1]
        assert.strict.deepStrictEqual([a, b], ['position:relative; padding:5px 26px 14px 14px;', 'position:relative; padding:14px 2px 14px 7px;'])
        mock.timers.tick(5000)
    })

    //D5 closeIconShift各鍵逐一檢查(可為負), D5b部分給鍵其餘保留預設; 同軸已給有效值者不套另一端之預設(保留置於左下等之用法)
    it(`should check each key of opt.closeIconShift and keep defaults(top:10, right:10) for keys not given, except the opposite key on the same axis [D5, D5b]`, async function() {
        let cs = [
            [{ top: 5 }, 'position:absolute; top:5px; right:10px;'],
            [{ right: 20 }, 'position:absolute; top:10px; right:20px;'],
            [{ top: '5px', right: NaN }, 'position:absolute; top:10px; right:10px;'],
            [{ top: Infinity, right: {} }, 'position:absolute; top:10px; right:10px;'],
            [{ bottom: 5, left: 6 }, 'position:absolute; bottom:5px; left:6px;'],
            [{ bottom: 5 }, 'position:absolute; right:10px; bottom:5px;'],
            [{ top: -3, right: '-4' }, 'position:absolute; top:-3px; right:-4px;'],
            [{}, 'position:absolute; top:10px; right:10px;'],
            ['abc', 'position:absolute; top:10px; right:10px;'],
            [null, 'position:absolute; top:10px; right:10px;'],
            [{ top: 'x', bottom: 5 }, 'position:absolute; right:10px; bottom:5px;'], //無效之top視為未給, 有效之bottom使top不套預設(外審terra 18)
            [{ top: 1, bottom: 2, left: 3, right: 4 }, 'position:absolute; top:1px; right:4px; bottom:2px; left:3px;'], //兩端皆有效者皆設
            [{ left: 6 }, 'position:absolute; top:10px; left:6px;'],
        ]
        let out = []
        for (let [v] of cs) {
            let domAlert = await load()
            domAlert('msg', { closeIconShift: v })
            let sts = styleTexts(env.body.children[env.body.children.length - 1])
            out.push(sts.find((s) => s.startsWith('position:absolute;')))
            mock.timers.tick(5000)
        }
        assert.strict.deepStrictEqual(out, cs.map(([, e]) => e))
    })

    //D6 行為不改: msg與icon以HTML插入
    it(`should insert msg and opt.icon as HTML unchanged [D6 行為不改]`, async function() {
        let domAlert = await load()
        domAlert('<b>bold</b>', { icon: '<i>ic</i>' })
        let h = allHtml(env.body.children[0])
        assert.strict.deepStrictEqual([h.includes('<div><b>bold</b></div>'), h.includes('<i>ic</i>')], [true, true])
        mock.timers.tick(5000)
    })

    //D7 移除掛於全域之ttWAlert*與行內事件屬性(修前: 載入即掛於全域, ✕與移入移出以onclick/onmouseenter/onmouseleave呼叫)
    it(`should not define global ttWAlertCancel/ttWAlertFadeIn/ttWAlertFadeOut [D7]`, async function() {
        //保存既有之全域描述符(同行程他檔可能載入修前版), 測完還原(外審terra 12)
        let ks = ['ttWAlertCancel', 'ttWAlertFadeIn', 'ttWAlertFadeOut']
        let ds = ks.map((k) => Object.getOwnPropertyDescriptor(globalThis, k))
        try {
            for (let k of ks) {
                delete globalThis[k]
                delete env.window[k]
            }
            let domAlert = await load()
            domAlert('msg')
            assert.strict.deepStrictEqual(ks.filter((k) => k in globalThis || k in env.window), [])
            mock.timers.tick(5000)
        }
        finally {
            ks.forEach((k, i) => {
                delete globalThis[k]
                if (ds[i] !== undefined) {
                    Object.defineProperty(globalThis, k, ds[i])
                }
            })
        }
    })

    it(`should not use inline event handler attributes(onclick, onmouseenter, onmouseleave) [D7]`, async function() {
        let domAlert = await load()
        domAlert('msg')
        let panel = env.body.children[0]
        let attrs = []
        let walk = (e) => {
            for (let k of e.attrs.keys()) {
                attrs.push(k)
            }
            for (let c of e.children) {
                walk(c)
            }
        }
        walk(panel)
        assert.strict.deepStrictEqual([attrs.filter((k) => /^on/i.test(k)), /\son[a-z]+\s*=/i.test(allHtml(panel))], [[], false])
        mock.timers.tick(5000)
    })

    it(`should bind the close button with addEventListener('click') and fade it in/out on mouseenter/mouseleave of the box [D7, 淡入淡出不變]`, async function() {
        let domAlert = await load()
        domAlert('msg', { time: 4000 })
        let panel = env.body.children[0]
        let btn = findCancel(panel)
        assert.ok(btn, 'close button element exists')
        let box = panel.children[0]
        let ns = [btn.nListeners('click'), btn.nListeners('focus'), btn.nListeners('blur'), box.nListeners('mouseenter'), box.nListeners('mouseleave')]
        //淡入淡出於事件當下才建立計時器(setTimeout再setInterval), 假時鐘以小步推進使其依序觸發
        let advance = (ms) => {
            for (let t = 0; t < ms; t += 10) {
                mock.timers.tick(10)
            }
        }
        box.dispatch('mouseenter')
        advance(700)
        let o1 = btn.style.opacity
        box.dispatch('mouseleave')
        advance(700)
        let o2 = btn.style.opacity
        assert.strict.deepStrictEqual([ns, o1, o2], [[1, 1, 1, 1, 1], 1, 0])
        mock.timers.tick(5000)
    })

    //多則排列不變: 同位置依開始時間由上而下間距16px; 關閉其一後其餘上移
    it(`should stack panels at the same position and move up the rest after one is closed by the close button [多則排列不變, D4]`, async function() {
        let domAlert = await load()
        domAlert('a', { time: 4000 })
        mock.timers.tick(10)
        domAlert('b', { time: 4000 })
        let [p1, p2] = env.body.children
        let t0 = [p1.style.top, p2.style.top, p1.style.right, p2.style.right]
        findCancel(p1).click()
        let t1 = [env.body.children.length, p2.style.top]
        assert.strict.deepStrictEqual([t0, t1], [['16px', '72px', '16px', '16px'], [1, '16px']])
        mock.timers.tick(5000)
    })

    it(`should place panels by opt.position(bottom-left) unchanged [位置不變]`, async function() {
        let domAlert = await load()
        domAlert('a', { position: 'bottom-left' })
        let p = env.body.children[0]
        assert.strict.deepStrictEqual([p.style.bottom, p.style.left, p.style.position, p.style.zIndex], ['16px', '16px', 'fixed', 200000])
        mock.timers.tick(5000)
    })

    //opt.debug: 非預期之數值類opt改用預設時警告, 固定詞彙不含值(R-OPT-VAL-01規則5)
    it(`should warn via opt.funLog without the input value when a numeric opt is invalid and opt.debug is true [R-OPT-VAL-01 debug]`, async function() {
        let parseNumOpt = (await import('../src/_numOpt.mjs')).default
        parseNumOpt.resetWarned()
        let domAlert = await load()
        let ms = []
        domAlert('msg', { time: 'SECRET-T', borderWidth: 'SECRET-B', debug: true, funLog: (m) => ms.push(m) })
        domAlert('msg', { time: 'abc' }) //未給debug不警告
        assert.strict.deepStrictEqual([
            ms.filter((m) => m.startsWith('[wsemi domAlert] invalid opt.time: must be')).length,
            ms.filter((m) => m.startsWith('[wsemi domAlert] invalid opt.borderWidth: must be')).length,
            ms.length,
            ms.some((m) => m.includes('SECRET')),
        ], [1, 1, 2, false])
        parseNumOpt.resetWarned()
        mock.timers.tick(5000)
    })

})


//R-DOMALERT-01之D8: 關閉按鈕為原生button, 可由Tab到達並於聚焦時顯示, Enter與空白鍵由瀏覽器觸發click
//  本檔以假DOM派送focus、blur、click驗證監聽器之行為; 「Tab停駐」「Enter與空白鍵觸發click」「焦點外框」為瀏覽器對原生button之語義, 非假DOM所能驗證, 以「標籤為BUTTON且type為button、無tabindex、無自寫之鍵盤監聽器」判定
describe(`domAlert 關閉按鈕之鍵盤到達與顯示條件(D8)`, function() {

    let env = null
    let restoreMono = null
    let domAlert = null

    beforeEach(async function() {
        domAlert = await load()
        env = mkBrowserFake()
        mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 0 })
        restoreMono = monoFollowDate()
    })

    afterEach(function() {
        restoreMono()
        mock.timers.reset()
        clearBrowserFake()
        env = null
    })

    //advance, 逐毫秒推進(淡入淡出於事件當下才建立計時器)
    let advance = (ms) => {
        for (let t = 0; t < ms; t++) {
            mock.timers.tick(1)
        }
    }

    //show, 顯示一則, 回傳{ st, panel, box, btn, on }; on為四種事件之派送
    let show = (time = 60000) => {
        let st = track(domAlert('msg', { time }))
        let panel = env.body.children[env.body.children.length - 1]
        let btn = findCancel(panel)
        let box = panel.children[0]
        let on = {
            enter: () => box.dispatch('mouseenter'),
            leave: () => box.dispatch('mouseleave'),
            focus: () => btn.dispatch('focus'),
            blur: () => btn.dispatch('blur'),
        }
        return { st, panel, box, btn, on }
    }

    //play, 依序派送事件與推進時間(數字為毫秒), 靜止後回傳✕之opacity(未曾淡入淡出者為undefined, 即樣式字串所設之0)
    let play = (o, evs) => {
        for (let e of evs) {
            if (typeof e === 'number') {
                advance(e)
            }
            else {
                o.on[e]()
            }
        }
        advance(700)
        return o.btn.style.opacity
    }

    it(`should build the close button as a native button with a fixed accessible name`, function() {
        let { panel, btn } = show()
        assert.strict.deepStrictEqual([btn.tagName, btn.getAttribute('type'), btn.getAttribute('aria-label'), btn.id.startsWith('alt-')], ['BUTTON', 'button', 'Close', true])
        //位置與內容不變: 為平移外層之唯一子元素, 內含12×12之svg
        assert.strict.deepStrictEqual([btn.parentNode.children.length, btn.parentNode.getAttribute('style').startsWith('position:absolute;'), btn.innerHTML.includes('width:12px; height:12px;')], [1, true, true])
        //不自寫鍵盤監聽器、不改Tab順序; 提示容器不加role(屬通知, 不搶焦點: 假元素無focus方法, 呼叫即拋錯)
        assert.strict.deepStrictEqual([btn.listeners.map((l) => l.name).sort(), btn.getAttribute('tabindex'), panel.getAttribute('role')], [['blur', 'click', 'focus'], null, null])
    })

    it(`should cancel the built-in look of the button but keep the browser's focus outline`, function() {
        let s = show().btn.getAttribute('style')
        assert.strict.deepStrictEqual(['display:flex;', 'margin:0;', 'padding:0;', 'border:0;', 'background:transparent;', 'cursor:pointer;', 'opacity:0;'].filter((v) => !s.includes(v)), [])
        assert.strict.deepStrictEqual(s.includes('outline'), false)
    })

    //行為表: 事件序列 → 靜止後✕之opacity
    for (let [label, evs, want] of [
        ['neither hovered nor focused', [], undefined],
        ['hovered', ['enter'], 1],
        ['hovered then left', ['enter', 700, 'leave'], 0],
        ['focused', ['focus'], 1],
        ['focused then blurred', ['focus', 700, 'blur'], 0],
        ['focused, and the pointer leaves the panel', ['enter', 700, 'focus', 700, 'leave'], 1],
        ['focused, the pointer leaves, then blurred', ['enter', 700, 'focus', 700, 'leave', 700, 'blur'], 0],
        ['blurred while the pointer is still inside', ['enter', 700, 'focus', 700, 'blur'], 1],
        ['blurred while inside, then the pointer leaves', ['enter', 700, 'focus', 700, 'blur', 700, 'leave'], 0],
        ['focused first, then hovered and left', ['focus', 700, 'enter', 700, 'leave'], 1],
    ]) {
        it(`should end with opacity ${want === undefined ? '0 from the style (untouched)' : want} when ${label}`, function() {
            let o = show()
            assert.strict.deepStrictEqual([play(o, evs), o.st.v, o.panel.isConnected], [want, 'pending', true])
        })
    }

    it(`should close and resolve on click while focused, and stay quiet when the browser fires blur for the removed button`, async function() {
        //Enter與空白鍵由瀏覽器觸發click; 部分瀏覽器於移除聚焦中之元素時另觸發blur
        let o = show()
        play(o, ['focus'])
        o.btn.click()
        assert.strict.deepStrictEqual([o.panel.isConnected, env.body.children.length], [false, 0])
        play(o, ['blur'])
        await flush()
        assert.strict.deepStrictEqual([o.st.v, env.body.children.length], ['resolved', 0])
    })

    it(`should still close when opt.time is reached while focused (focus does not pause the countdown)`, async function() {
        let o = show(1000)
        o.on.focus()
        advance(950)
        let c1 = o.panel.isConnected
        advance(150)
        await flush()
        assert.strict.deepStrictEqual([c1, o.panel.isConnected, o.st.v], [true, false, 'resolved'])
    })

    it(`should not close when the button is focused without a click (pressed, dragged out and released)`, function() {
        let o = show()
        let v1 = play(o, ['enter', 'focus', 700, 'leave'])
        let c1 = o.panel.isConnected
        let v2 = play(o, ['blur'])
        assert.strict.deepStrictEqual([v1, c1, v2, o.panel.isConnected], [1, true, 0, true])
    })

    it(`should keep separate hover and focus states for each panel`, function() {
        let a = show()
        let b = show()
        assert.strict.deepStrictEqual([play(a, ['focus']), b.btn.style.opacity], [1, undefined])
        assert.strict.deepStrictEqual([play(b, ['enter', 700, 'leave']), a.btn.style.opacity], [0, 1])
        a.btn.click()
        assert.strict.deepStrictEqual([a.panel.isConnected, b.panel.isConnected, play(b, ['focus'])], [false, true, 1])
    })

    //前一次淡入淡出(500ms)將結束時切換, 不得停在半途(逐毫秒); 依據domFadeIn、domFadeOut之標記不符即停止
    for (let [label, evs, want] of [
        ['focus → blur', (d) => ['focus', d, 'blur'], 0],
        ['blur → focus', (d) => ['focus', 700, 'blur', d, 'focus'], 1],
        ['mouseenter → mouseleave', (d) => ['enter', d, 'leave'], 0],
        ['mouseleave → mouseenter', (d) => ['enter', 700, 'leave', d, 'enter'], 1],
        ['mouseenter → focus', (d) => ['enter', d, 'focus'], 1],
    ]) {
        it(`should settle at ${want} when ${label} happens 495 to 515 ms after the previous fade started`, function() {
            let bad = []
            for (let d = 495; d <= 515; d++) {
                let o = show()
                let v = play(o, evs(d))
                if (v !== want) {
                    bad.push([d, v])
                }
                o.btn.click()
            }
            assert.strict.deepStrictEqual(bad, [])
        })
    }

})


//ws492e: W-14(使用者2026-11-16「甲」; 縮限2026-11-12 D6之「行為不改」): 四個樣式字串opt(textColor、backgroundColor、borderColor、shadowStyle)給null、非字串、包裝物件 ⇒ K3改用JSDoc之預設; 空字串為合法值(不要該樣式); opt.type只認列出之類型(不經原型鏈判定)
//  規格: dspec〈輸入參數之檢測機制〉§11〈domAlert之樣式opt〉、K3、V5; 原判型以haskey之key in obj含原型鏈, 'toString'等被判為有效type而icon變成函數(被${icon}插入函數原始碼文字)
//  測試作法: 同上, 以最小假window/document(browserFakeKit)與假時鐘, 樣式以styleTexts收集; 外觀之實際呈現另以真Chromium實測
describe(`domAlert 樣式字串opt與type(W-14)`, function() {

    let env = null
    let restoreMono = null

    beforeEach(function() {
        env = mkBrowserFake()
        mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 0 })
        restoreMono = monoFollowDate()
    })

    afterEach(function() {
        restoreMono()
        mock.timers.reset()
        clearBrowserFake()
        env = null
    })

    //boxStyle, 外框之樣式字串
    let boxStyle = (panel) => styleTexts(panel).find((s) => s.startsWith('display:inline-block;'))

    //DEF, 四個樣式opt之預設與對應之樣式片段
    let DEF = {
        textColor: { def: '#000', seg: (v) => `color:${v};` },
        backgroundColor: { def: '#fff', seg: (v) => `background:${v};` },
        borderColor: { def: '#ebeef5', seg: (v) => `border:1px solid ${v};` },
        shadowStyle: { def: '0 2px 12px 0 rgba(0,0,0,.1)', seg: (v) => `box-shadow:${v};` },
    }

    //BAD, 非預期之值(null、非字串、包裝物件、函數、Symbol等)
    let BAD = [
        ['null', null],
        ['0', 0],
        ['5', 5],
        ['NaN', NaN],
        ['true', true],
        ['false', false],
        ['{}', {}],
        ['[]', []],
        [`['red']`, ['red']],
        ['function', () => 'red'],
        ['Symbol', Symbol('red')],
        ['new String', new String('red')], // eslint-disable-line no-new-wrappers
    ]

    for (let key of Object.keys(DEF)) {
        for (let [label, v] of BAD) {
            it(`should use the default of opt.${key} when it is ${label}`, async function() {
                let domAlert = await load()
                domAlert('msg', { [key]: v })
                let s = boxStyle(env.body.children[0])
                assert.strict.deepStrictEqual(s.includes(DEF[key].seg(DEF[key].def)), true, s)
                assert.strict.deepStrictEqual(s.includes('[object'), false)
                assert.strict.deepStrictEqual(s.includes('function'), false)
                mock.timers.tick(5000)
            })
        }

        //空字串為合法值: 表示不要該樣式(樣式片段之值為空)
        it(`should keep the empty string of opt.${key} as a valid value that means no style`, async function() {
            let domAlert = await load()
            domAlert('msg', { [key]: '' })
            let s = boxStyle(env.body.children[0])
            assert.strict.deepStrictEqual(s.includes(DEF[key].seg('')), true, s)
            assert.strict.deepStrictEqual(s.includes(DEF[key].seg(DEF[key].def)), false, s)
            mock.timers.tick(5000)
        })

        //有效字串照用, 去除分號(D6行為不改)
        it(`should use a valid string of opt.${key} and remove semicolons`, async function() {
            let domAlert = await load()
            domAlert('msg', { [key]: 'RED;GREEN' })
            let s = boxStyle(env.body.children[0])
            assert.strict.deepStrictEqual(s.includes(DEF[key].seg('REDGREEN')), true, s)
            mock.timers.tick(5000)
        })

        //讀取拋錯(拋錯之getter)視為未給, 用預設
        it(`should use the default of opt.${key} when reading it throws`, async function() {
            let domAlert = await load()
            let opt = {}
            Object.defineProperty(opt, key, {
                get() {
                    throw new Error('getter-boom')
                },
            })
            domAlert('msg', opt)
            let s = boxStyle(env.body.children[0])
            assert.strict.deepStrictEqual(s.includes(DEF[key].seg(DEF[key].def)), true, s)
            mock.timers.tick(5000)
        })
    }

    //四個鍵同時給無效值: 外框樣式與全預設相同(外觀不變)
    it(`should render exactly the default box style when all four style options are invalid`, async function() {
        let domAlert = await load()
        domAlert('msg', { textColor: null, backgroundColor: 5, borderColor: {}, shadowStyle: new String('x') }) // eslint-disable-line no-new-wrappers
        assert.strict.deepStrictEqual(boxStyle(env.body.children[0]), 'display:inline-block; color:#000; background:#fff; border:1px solid #ebeef5; border-radius:8px; box-shadow:0 2px 12px 0 rgba(0,0,0,.1);')
        mock.timers.tick(5000)
    })

    //type: 內建圖標之自有鍵(success、warning、error、infor、cancel)照用
    let ICON_MARK = {
        success: 'fill:#6ac259',
        error: 'fill:#e04f5f',
        warning: 'fill:#ffcc4d',
        infor: 'fill="#25B7D3"',
        cancel: 'viewBox="0 0 512.001 512.001"',
    }
    let iconHtml = (panel) => {
        let out = ''
        let walk = (e) => {
            out += String(e.innerHTML)
            for (let c of e.children) {
                walk(c)
            }
        }
        walk(panel)
        return out
    }
    let count = (s, sub) => s.split(sub).length - 1
    for (let [type, mark] of Object.entries(ICON_MARK)) {
        it(`should use the built-in icon of type ${type}`, async function() {
            let domAlert = await load()
            domAlert('msg', { type })
            //cancel之圖標與關閉按鈕之圖標相同, 故出現2次, 其餘型別之圖標只出現1次
            assert.strict.deepStrictEqual(count(iconHtml(env.body.children[0]), mark), type === 'cancel' ? 2 : 1)
            mock.timers.tick(5000)
        })
    }

    //type: 非自有鍵(原型鏈成員名)、非字串、包裝物件改用預設'success', 不把函數原始碼插入HTML
    let BAD_TYPE = [
        ['toString', 'toString'],
        ['constructor', 'constructor'],
        ['valueOf', 'valueOf'],
        ['hasOwnProperty', 'hasOwnProperty'],
        ['__proto__', '__proto__'],
        ['isPrototypeOf', 'isPrototypeOf'],
        ['an unknown name', 'zzz-unknown'],
        ['an upper-case name', 'ERROR'],
        ['the empty string', ''],
        ['null', null],
        ['5', 5],
        ['true', true],
        ['{}', {}],
        ['[]', ['error']],
        ['function', () => 'error'],
        ['new String', new String('error')], // eslint-disable-line no-new-wrappers
    ]
    for (let [label, v] of BAD_TYPE) {
        it(`should use the default type success when opt.type is ${label}`, async function() {
            let domAlert = await load()
            domAlert('msg', { type: v })
            let html = iconHtml(env.body.children[0])
            assert.strict.deepStrictEqual(html.includes(ICON_MARK.success), true)
            assert.strict.deepStrictEqual(html.includes(ICON_MARK.error), false)
            assert.strict.deepStrictEqual(html.includes('function'), false) //不插入函數原始碼
            assert.strict.deepStrictEqual(html.includes('[native code]'), false)
            mock.timers.tick(5000)
        })
    }

})
