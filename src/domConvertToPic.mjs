import { snapdom } from '@zumer/snapdom'
import get from 'lodash-es/get.js'
import isEle from './isEle.mjs'
import isbol from './isbol.mjs'
import isestr from './isestr.mjs'
import domRemove from './domRemove.mjs'
import domPrepend from './domPrepend.mjs'
import optVal from './_optVal.mjs'
import parseNumOpt from './_numOpt.mjs'
import { listAll, copyCanvas, copySelect, isolateRadio } from './_domCloneFix.mjs'


//scale: opt類參數, 有效數字且不小於1(isenum, min: 1), 非預期(含Infinity、'0x10'、包裝物件、非數字、小於1等超出範圍者)視為未給、改用預設1, 不報錯(K3超出範圍亦同; W-13, 使用者2026-11-16, 原小於1者reject)
let RULE_SCALE = { fn: 'domConvertToPic', name: 'opt.scale', kind: 'enum', chk: { min: 1 } }

//IMG_WAIT_MAX, 放入頁面後等待複本內<img>載入或失敗之上限毫秒(逾時不再等, 直接截圖, 不報錯)
let IMG_WAIT_MAX = 5000


//isCssColor, v是否為瀏覽器可用之CSS顏色字串: 指定給未放入頁面之元素之background-color, 不合語法者瀏覽器不採用而仍為空字串(url()等亦不採用)
function isCssColor(v) {
    if (!isestr(v)) {
        return false
    }
    let style = document.createElement('div').style
    style.backgroundColor = v
    return style.backgroundColor !== ''
}


//loadImgNow, 複本內之延遲載入(loading="lazy")之<img>改為即時載入: 複本置於頁面頂端, 其內遠離視窗者不會觸發延遲載入, 否則只能等到waitImg逾時
function loadImgNow(ele) {
    let imgs = listAll(ele, 'img', 'IMG')
    for (let img of imgs) {
        try {
            if (img.loading === 'lazy') {
                img.loading = 'eager'
            }
        }
        catch (err) {}
    }
}


//waitImg, 等待複本內尚未完成之<img>載入或失敗(複本放入頁面後會重新載入, 完成前之版面與完成後不同, 如載入失敗之圖由width/height屬性之盒變為替代文字盒); 逾ms不再等; 無須等待者即刻完成, 不建立計時器; 永不reject
function waitImg(ele, ms) {
    let imgs = listAll(ele, 'img', 'IMG').filter((img) => img.complete === false)
    if (imgs.length === 0) {
        return Promise.resolve()
    }
    return new Promise((resolve) => {
        let left = imgs.length
        let offs = []
        let timer = null
        let finish = () => {
            clearTimeout(timer)
            for (let off of offs) {
                off()
            }
            resolve()
        }
        for (let img of imgs) {
            let settled = false
            let h = () => {
                if (settled) {
                    return
                }
                settled = true
                left--
                if (left <= 0) {
                    finish()
                }
            }
            img.addEventListener('load', h)
            img.addEventListener('error', h)
            offs.push(() => {
                img.removeEventListener('load', h)
                img.removeEventListener('error', h)
            })
        }
        timer = setTimeout(finish, ms)
    })
}


/**
 * 前端針對DOM元素轉圖片
 *
 * 作法: 將ele以cloneNode(true)複製後以絕對定位(不透明度0、z-index為-1)放入body最前, 再交snapdom截圖, 複本不受原本長寬限制故可截完整畫面; 截圖完成後移除本函數放入之節點(截圖失敗時亦移除)。輸出尺寸為複本之版面尺寸, 元素之外距(margin)亦計入。
 *
 * 複本之處理: cloneNode不複製canvas之位圖與單選select之選取, 本函數於複製後補回——各canvas於呼叫當下之內容畫入複本(跨源圖片使canvas被污染而內容無法讀出者, 輸出中該canvas區域為空白並由snapdom於四周畫灰框, 不reject; 控制權已轉移至OffscreenCanvas等無法複製者亦為空白、不reject), 各單選select之選取複製至複本(複選select之選取snapdom不呈現於輸出, 不處理); input與textarea之現值、核取與單選鈕之狀態cloneNode已複製(複本內有名稱之單選鈕改用本次呼叫專用之名稱, 免放入頁面後與同名之原件同組而取消原件之勾選, 原件之狀態不被改動)。複本內之img放入頁面後會重新載入, 載入完成(含失敗)前之版面與完成後不同(如載入失敗之img由width與height屬性之盒變為替代文字盒), 故先等複本之img皆載入或失敗再截圖, 等待至多5秒(逾時不再等、不報錯), loading為lazy者改為即時載入以免遠離視窗者空等至逾時。
 *
 * 背景: 輸出只含元素本身, 不含其後方之祖先背景; 元素沒有背景者, png與svg之該處為透明, jpeg為白色。深色頁面之淺色文字等須有底色才看得清楚者, 以opt.background指定。
 *
 * 限制: 元素內之捲動位置(scrollTop、scrollLeft)不帶入複本, 輸出為未捲動之內容; 其餘以snapdom之能力為準(如跨網域之iframe為占位)。複本放在body之下而不在原處, 故依祖先而定之樣式不生效: 選擇器含祖先者(如'.card .title')、自祖先繼承者(如設在祖先之字型、文字顏色)、宣告於祖先之CSS變數、容器查詢; 只依body、html或元素本身者不受影響。須保留者將該祖先元素作為ele傳入, 或把樣式設在元素本身。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/domConvertToPic.test.mjs Github}
 * @memberOf wsemi
 * @param {HTMLElement} ele 輸入元素
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number} [opt.scale=1] 輸入縮放比例數字，須為不小於1之有效數字(可為數字字串)，非預期之輸入(小於1、Infinity、'0x10'、包裝物件、非數字等)視為未給而改用預設1，不報錯、不reject，預設1
 * @param {String} [opt.background=null] 輸入輸出圖片之背景CSS顏色字串，例如'#fff'、'rgba(0, 0, 0, 0.5)'，鋪滿整張輸出(含元素之外距)而位於元素之後方，各picType皆適用；半透明者png與svg保留其透明度，jpeg再以白色為底；只收顏色，不收圖片與漸層；未給或非預期之輸入(非字串、空字串、非CSS顏色)不補背景，不報錯，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.scale(含小於1)、opt.background為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Boolean} [opt.toBase64=true] 輸入是否回傳圖片之data URL字串布林值，給true回傳字串(png與jpeg為base64編碼，svg為utf-8之URL編碼)，給false回傳img元素(HTMLImageElement)，預設true
 * @param {String} [opt.picType='image/png'] 輸入輸出圖片格式字串，可選'image/png'、'image/jpeg'(亦可給'image/jpg')與'svg'，png與svg保留透明背景，jpeg之透明處填白色，給其他值則使用'image/png'，預設'image/png'
 * @returns {Promise} 回傳Promise，resolve回傳產出圖片，toBase64為true時為data URL字串，否則為img元素，reject為失敗訊息字串(含輸入非元素之'invalid ele: must be an element'與取不到body元素之'can not find body element'，此時不截圖、不留DOM殘留)，截圖失敗時reject為snapdom拋出之錯誤(Error物件，同樣不留DOM殘留)
 * @example
 * need test in browser
 *
 * let ele = document.querySelector('#id')
 * domConvertToPic(ele, { scale: 3 })
 *     .then((b64)=>{
 *         // => data:image/png;base64,iVBORw0KGgoAAAANSU...
 *     })
 *
 */
async function domConvertToPic(ele, opt = {}) {

    //check
    if (!isEle(ele)) {
        return Promise.reject('invalid ele: must be an element')
    }

    //scale, 有效且不小於1則取Number(v), 非預期(含Infinity、'0x10'、包裝物件、小於1)一律改用預設1(K3超出範圍亦同, W-13)
    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let scale = col.take(get(opt, 'scale', null), 1, RULE_SCALE)

    //picType
    let picType = get(opt, 'picType', null)
    if (picType !== 'image/jpg' && picType !== 'image/jpeg' && picType !== 'image/png' && picType !== 'svg') {
        picType = 'image/png'
    }

    //toBase64
    let toBase64 = get(opt, 'toBase64', null)
    if (!isbol(toBase64)) {
        toBase64 = true
    }

    //background, 非CSS顏色者視為未給
    let background = get(opt, 'background', null)
    let isBadBg = background !== null && background !== undefined && !isCssColor(background)

    let dbg = col.flush(opt, isBadBg)
    if (isBadBg) {
        background = null
        if (dbg.debug) {
            parseNumOpt.warnOnce('domConvertToPic|invalid|opt.background', '[wsemi domConvertToPic] invalid opt.background: must be a CSS color string, using no background', { fn: 'domConvertToPic', reason: 'invalid', key: 'opt.background' }, dbg.funLog)
        }
    }

    //body, 取不到body時reject(值為字串, 同上述各檢測), 須先於任何DOM作業
    let body = document.querySelector('body')
    if (!isEle(body)) {
        return Promise.reject('can not find body element')
    }

    //cloneNode
    let elePic = ele.cloneNode(true)

    //cloneNode不複製<canvas>之位圖與<select>之選取, 須補回(<input>與<textarea>之現值、核取狀態cloneNode已複製); 複本之radio改用專用名稱, 免放入頁面後取消同名原件之勾選
    copyCanvas(ele, elePic)
    copySelect(ele, elePic)
    isolateRadio(elePic, '__domConvertToPic')
    loadImgNow(elePic)

    //注意：放置ele的區塊用絕對定位顯示, 用z-index=-1避免遮蔽原畫面, 原本為預設的長寬限制會自動取消, 故可截圖為完整畫面
    //例如原本為受body寬度而出現橫向捲軸的div, 會因為複製並以position=absolute呈現時, 寬度自然會展開為原始寬度, 即可完整截圖, 高度也是

    //eleIn
    let eleIn = document.createElement('div')
    eleIn.style.position = 'absolute'
    eleIn.style.top = 0
    eleIn.style.left = 0
    // eleIn.style.width = `${ele.offsetWidth}px`
    // eleIn.style.height = `${ele.offsetHeight}px`
    eleIn.style.zIndex = -1
    if (background) {
        eleIn.style.backgroundColor = background //截圖之對象為eleIn, 故鋪滿整張輸出(snapdom之backgroundColor不適用於svg)
    }
    eleIn.appendChild(elePic)

    //eleOut
    let eleOut = document.createElement('div')
    eleOut.style.opacity = 0
    eleOut.style.position = 'relative'
    eleOut.appendChild(eleIn)

    //domPrepend, 塞入至body內最前
    domPrepend(body, eleOut)

    //pic
    let optCv = {
        scale, //anti-aliasing
        quality: 1, //for jpg
        cache: 'disabled', //禁用快取
    }
    let pic
    try {

        //複本之<img>放入頁面後重新載入, 完成(載入或失敗)前之版面與完成後不同, 截圖時機若落在其間則輸出尺寸不穩, 故等其完成(上限IMG_WAIT_MAX)
        await waitImg(elePic, IMG_WAIT_MAX)

        if (picType === 'image/jpg' || picType === 'image/jpeg') {
            pic = await snapdom.toJpg(eleIn, optCv)
        }
        else if (picType === 'image/png') {
            pic = await snapdom.toPng(eleIn, optCv)
        }
        else if (picType === 'svg') {
            pic = await snapdom.toSvg(eleIn, optCv)
        }

    }
    finally {

        //remove, 成功或失敗皆移除本函數放入之節點
        //div.remove() //IE11不支援element.remove()
        domRemove(eleOut)

    }

    if (toBase64) {
        pic = get(pic, 'src', '')
    }

    return pic
}


export default domConvertToPic
