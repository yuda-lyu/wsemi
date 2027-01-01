import Viewer from 'viewerjs'
import 'viewerjs/dist/viewer.css'
import get from 'lodash-es/get.js'
import merge from 'lodash-es/merge.js'
import cloneDeep from 'lodash-es/cloneDeep.js'
import size from 'lodash-es/size.js'
import isEle from './isEle.mjs'
import iseobj from './iseobj.mjs'
import genPm from './genPm.mjs'
import waitFun from './waitFun.mjs'
import isfun from './isfun.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import optVal from './_optVal.mjs'
import getDiag from './getDiag.mjs'


//disTouchMoveToHide: opt類參數, 有效整數且為個數(iseint, use: 'count', 0~4294967295), 非預期(含負數、小數、Infinity、超出個數範圍、'0x10'、包裝物件等)視為未給、改用預設4, 不報錯
let RULE_DIS_TOUCH_MOVE_TO_HIDE = { fn: 'domShowImages', name: 'opt.disTouchMoveToHide', kind: 'eint', chk: { use: 'count' } }

//viewer.js工具指定值:
// 0: 隱藏
// 1: 永遠顯示
// 2: 螢幕寬度 ≥ 768px 才顯示
// 3: 螢幕寬度 ≥ 992px 才顯示
// 4: 螢幕寬度 ≥ 1200px 才顯示

function optOne() {
    return {
        button: false,
        navbar: false,
        title: false,
        toolbar: {
            zoomIn: 4,
            zoomOut: 4,
            oneToOne: 4,
            reset: 4,
            prev: 0, //關閉往前
            play: 0, //關閉播放
            next: 0, //關閉往後
            rotateLeft: 4,
            rotateRight: 4,
            flipHorizontal: 4,
            flipVertical: 4,
        },
        tooltip: false,
        movable: true,
        zoomable: true,
        rotatable: true,
        scalable: true,
        transition: true,
        fullscreen: false,
        keyboard: true,
        // url: 'src',
    }
}


function optMuti() {
    let r = optOne()
    r.navbar = true
    r.toolbar.prev = 4
    r.toolbar.next = 4
    return r
}


//genView, 建立viewer.js之view事件處理: 於其所建立之圖片載入失敗且不再改用其他來源時, 以onImageError通報一次; view為使用端原給之處理, 照常先呼叫; isClosed()為檢視器是否已關閉
//  viewer.js沒有載入失敗之事件, 但view事件帶其所建立之圖片元素; 該元素之error事件可能發生兩次(viewer.js先改用縮圖之來源再試), 亦可能由其清空來源而生(切換至他張), 故延後判定: 仍為顯示中之圖片且已確定失敗者才通報
function genView(onImageError, view, isClosed) {
    return function (ev) {
        let { image, index, originalImage } = get(ev, 'detail', {})
        let done = false
        image.addEventListener('error', () => {
            setTimeout(() => {
                if (done || isClosed() || !image.isConnected || !image.complete || image.naturalWidth !== 0) {
                    return
                }
                done = true
                onImageError({ index, originalImage, image })
            }, 0)
        })
        if (isfun(view)) {
            return view.call(this, ev)
        }
    }
}


/**
 * 前端呼叫viewer.js顯示指定元素內圖片或圖片陣列
 *
 * 圖片無法載入時(回應404、連線失敗、內容不是圖片等)檢視器仍開啟，載入中圖示於失敗時消失而畫面上沒有圖片，回傳之Promise仍於關閉後才resolve；要得知者給opt.onImageError。伺服器一直不回應者瀏覽器不發出失敗，載入中圖示持續顯示，無從得知
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/domShowImages.test.mjs Github}
 * @memberOf wsemi
 * @param {HTMLElement} eleImg 輸入圖片元素，非元素則reject固定字串'invalid eleImg: must be an element'
 * @param {HTMLElement} [eleGroup=null] 輸入元素內含有多圖片元素，須為元素，非預期之輸入(非元素，含undefined、null、字串、數字、物件等)視為未給而改用預設null(單圖模式)，不reject；為元素但其內無任何img則reject固定字串'invalid eleGroup: must contain at least one img element'，預設null
 * @param {Object} [opt={}] 輸入viewerjs設定物件，預設使用optOne或optMuti，若img僅一個則使用optOne，反之使用optMuti
 * @param {Integer} [opt.disTouchMoveToHide=4] 輸入手機touch觸發移動距離視為可隱藏整數，單位px，須為0至4294967295之有效整數(可為數字字串)，非預期之輸入(負數、小數、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯(給Infinity不代表永不因移動而隱藏)，預設4
 * @param {Function} [opt.onImageError=null] 輸入圖片無法載入時之通知函數，格式為(msg)=>{}，msg為{ index, originalImage, image }：index為圖片於群組內之順位(自0起)，originalImage為頁面上之圖片元素，image為檢視器內之圖片元素；每次檢視一張而失敗者通知一次，切換至他張或關閉後才失敗者不通知。其內拋錯不攔截，非函數者視為未給，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.disTouchMoveToHide為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一行程只警告一次，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入無法監聽觸控事件時之診斷輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入警告與診斷之出口函數：opt.debug之警告以(msg, { fn, reason, key })呼叫，無法監聽觸控事件時以(label, { errType, errCode? }, detail)呼叫(同getDiag)；給予時皆只交給它而不寫console，未給則警告用console.warn、診斷用console.error，預設null
 * @returns {Promise} 回傳Promise，resolve回傳close訊息，reject回傳固定錯誤訊息字串(不含輸入值)
 * @example
 * need test in browser
 *
 * <img src="001.jpg" onclick="domShowImages(this)">
 * <img src="002.jpg" onclick="domShowImages(this,this.parentElement)">
 *
 */
async function domShowImages(eleImg, eleGroup = null, opt = {}) {
    let one = true
    let img = null

    //pm
    let pm = genPm()

    //check
    if (!iseobj(opt)) {
        opt = {}
    }

    //disTouchMoveToHide, 有效則取Number(v), 非預期(含負數、小數、Infinity、'0x10'、包裝物件)改用預設4
    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①); 其後opt之讀取僅merge(cloneDeep(opt)), 故提早reject之路徑於回傳前flush, 其餘於cloneDeep後flush
    let col = optVal.defer()
    let disTouchMoveToHide = col.take(get(opt, 'disTouchMoveToHide', null), 4, RULE_DIS_TOUCH_MOVE_TO_HIDE)

    //img and check one
    if (!isEle(eleImg)) {
        col.flush(opt)
        pm.reject('invalid eleImg: must be an element')
        return pm
    }
    else {
        img = eleImg //預設先使用自己
    }

    //eleGroup, 帶預設值(null)之位置參數視同opt鍵(K2/K3): 非元素(含undefined、null與一切非預期之輸入)視為未給, 改用預設null(單圖模式), 不reject
    if (!isEle(eleGroup)) {
        eleGroup = null
    }
    if (eleGroup !== null) {
        one = false
        img = eleGroup //若有群組(父層)元素則使用群組(父層)元素
    }

    //check one
    if (!one) { //若有使用群組(父層)元素
        let imgs = eleGroup.querySelectorAll('img')
        let n = size(imgs)
        if (n === 0) {
            col.flush(opt)
            pm.reject('invalid eleGroup: must contain at least one img element')
            return pm
        }
        else if (n === 1) {
            one = true //eleGroup其內只有一張圖片
        }
    }

    //useOpt
    let useOpt = optOne()
    if (!one) {
        useOpt = optMuti()
    }
    let cOpt = cloneDeep(opt)
    useOpt = merge(useOpt, cOpt)
    col.flush(cOpt) //debug、funLog取自複本(cloneDeep已讀過呼叫端之opt一次, 不重讀; 函數值之funLog保留同一參照)

    //onImageError, 給了才掛view事件; 不交給viewer.js
    let bHide = false
    let onImageError = getOptReader('wsemi domShowImages', cOpt, { keys: ['onImageError'] })('onImageError', null, isfun, 'a function', 'null')
    delete useOpt.onImageError
    if (onImageError !== null) {
        useOpt.view = genView(onImageError, useOpt.view, () => bHide)
    }

    //shown
    useOpt.shown = function () {
        // console.log('shown')

        let core = async() => {

            //ele
            let ele = null

            //shown執行時未必有vw.viewer, 得須等待再掛載監聽
            await waitFun(() => {
                ele = vw.viewer
                let b = isEle(ele)
                return b
            })
            // console.log('ele', ele)

            // let img = ele.querySelector('img')
            // console.log('img', img)

            //isOnBackdrop
            let isOnBackdrop = (clientX, clientY) => {

                //eles
                let eles = document.elementsFromPoint(clientX, clientY)
                // console.log('eles', eles)

                //img
                let img = eles.find(el =>
                    el.tagName === 'IMG'
                )
                // console.log('img', img)

                //check
                if (!isEle(img)) {
                    return true
                }

                //b, 若img的class含有viewer-move, 代表點擊在viewer.js的img上
                let b = img?.classList?.contains('viewer-move')

                return !b
            }

            //偵測輕點
            let bTouch = false
            let x = 0
            let y = 0
            let dis = 0
            ele.addEventListener('touchstart', (ev) => {
                // console.log('touchstart', ev)

                //update
                let t = ev.touches[0]
                x = t.clientX
                y = t.clientY

                //check
                if (isOnBackdrop(x, y)) {
                    bTouch = true
                }

            }, { passive: false })
            ele.addEventListener('touchmove', (ev) => {
                // console.log('touchmove', ev)

                //check
                if (!bTouch) {
                    return
                }

                //dx, dy
                let t = ev.touches[0]
                let _x = t.clientX
                let _y = t.clientY
                let dx = _x - x
                let dy = _y - y

                //d
                let d = Math.sqrt(dx * dx + dy * dy)

                //累加移動距離
                dis += d
                // console.log('update dis', dx, dy, d, dis)

                //update
                x = t.clientX
                y = t.clientY

            }, { passive: false })
            ele.addEventListener('touchend', (ev) => {
                // console.log('touchend', ev)

                //check
                if (!bTouch) {
                    return
                }

                //check
                if (dis < disTouchMoveToHide) {
                    // console.log('vw.hide(from touch)')

                    //若點擊可顯示viewer.js圖片, 須阻止後續合成click觸發, 否則於手機會造成觸發WebKit的tap highlight, 使用者體驗不佳
                    ev.preventDefault()
                    ev.stopPropagation()

                    vw.hide(true) //立即關閉不用淡出動畫

                }
                else {
                    // console.log('drag')
                }

                //reset
                bTouch = false
                dis = 0

            }, { passive: false }) //必須使用passive=false否則無法cancel
            ele.addEventListener('touchcancel', (ev) => {
                // console.log('touchcancel', ev)

                //reset
                bTouch = false
                dis = 0

            })

        }
        core()
            .catch((err) => {
                let diag = getDiag(cOpt)
                diag('[wsemi domShowImages] can not listen to touch events', diag.brief(err), () => err, 'error') //錯誤只在此輸出, 經診斷出口(R-DIAG-01規則14、20)
            })

    }

    //hide
    useOpt.hide = function () {
        // console.log('hide')

        //因hide事件會被hide繼續調用而產生無限迴圈, 故需通過bHide紀錄是否強制隱藏狀態來避免此問題
        //隱藏時因有transition會淡出, 但此時又點擊圖片要顯示時, 因會點到半透明背景而使點擊失效, 故通過強制vw.hide(true)使能馬上再次點擊顯示圖片
        if (!bHide) {
            bHide = true
            vw.hide(true) //立即關閉不用淡出動畫
        }

    }

    //destroy at hidden
    useOpt.hidden = function () {
        //console.log('hidden')

        //destroy
        vw.destroy()

        //resolve
        pm.resolve('close')

    }

    //vw
    let vw = new Viewer(img, useOpt)

    //執行函數直接顯示
    vw.show()

    return pm
}


export default domShowImages
