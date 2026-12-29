import get from 'lodash-es/get.js'
import isEle from './isEle.mjs'
import isenum from './isenum.mjs'
import genID from './genID.mjs'
import optVal from './_optVal.mjs'
import diagIfAsked from './_diagIfAsked.mjs'


//opt.duration: opt類參數, 須為有效數字且大於等於0(isenum, use: 'nonnegative', 0為瞬間完成), 非預期(含負數、Infinity、'0x10'、包裝物件等)視為未給、改用預設500, 不報錯
let RULE_DURATION = { fn: 'domFadeOut', name: 'opt.duration', kind: 'enum', chk: { use: 'nonnegative' } }

//opt.delay: opt類參數, 須為有效數字且為計時毫秒(isenum, use: 'timer', 0至2147483647可帶小數, 交給setTimeout), 非預期(含負數、超出計時器上限、Infinity、'0x10'、包裝物件等)視為未給、改用預設0, 不夾限、不報錯(Q1-h)
let RULE_DELAY = { fn: 'domFadeOut', name: 'opt.delay', kind: 'enum', chk: { use: 'timer' } }

//opt.opacityIni: opt類參數, 須為有效數字且介於0至1(isenum, use: 'ratio'), 非預期(含超出範圍、Infinity、'0x10'、包裝物件等)視為未給、改用預設1, 不夾限、不報錯(K3超出範圍亦同)
let RULE_OPACITY_INI = { fn: 'domFadeOut', name: 'opt.opacityIni', kind: 'enum', chk: { use: 'ratio' } }


/**
 * 前端針對DOM元素執行淡出效果
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/domFadeOut.test.mjs Github}
 * @memberOf wsemi
 * @param {HTMLElement} ele 輸入取得dom函數
 * 動畫進行中更新元素失敗(元素被換成無法寫入者等)時即停止該次動畫，診斷經getDiag(opt)之出口輸出固定詞彙'domFadeOut timer failed'與安全摘要{ errType, errCode }，不直接印出錯誤
 *
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number|String} [opt.duration=500] 輸入動畫持續時間毫秒，opt類參數(有效數字，大於等於0，可帶小數，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效數字、負數、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯，預設500
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.duration、opt.delay、opt.opacityIni為非預期之輸入而改用預設時輸出警告，非布林視為false，警告為固定詞彙(不含傳入之值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告出口函數，以(msg, { fn, reason, key })呼叫，未給則用console.warn；動畫進行中之診斷亦交給它，以(label, safe, detail)呼叫，未給則用console.log，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入動畫進行中之診斷輸出至console時是否改列遮罩後之錯誤細節，須恰為true才生效，預設false
 * @param {Number|String} [opt.delay=0] 輸入動畫延遲啟動時間毫秒，opt類參數(有效數字，0至2147483647，可帶小數，數字字串亦可，去頭尾空白後取值)，非預期之輸入(非有效數字、負數、超過2147483647、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不夾限、不報錯，預設0
 * @param {Number|String} [opt.opacityIni=1] 輸入初始透明度，opt類參數(有效數字，介於0至1之間，數字字串亦可)，非預期之輸入(非有效數字、小於0或大於1、Infinity、'0x10'、包裝物件等)視為未給而改用預設，不夾限、不報錯，預設1；元素現行style.opacity為有效數字時改以其為漸變起點
 * @example
 * need test in browser
 *
 * domFadeOut(document.querySelector('#id'))
 *
 * domFadeOut(document.querySelector('#id'), { duration: 500, delay: 100, opacityIni: 0.8 })
 *
 */
function domFadeOut(ele, opt = {}) {

    //check
    if (!isEle(ele)) {
        return
    }

    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()

    //duration, 非預期(含負數)改用預設500
    let duration = col.take(get(opt, 'duration', 500), 500, RULE_DURATION)

    //delay, 非預期(含負數、超出計時器上限)改用預設0
    let delay = col.take(get(opt, 'delay', null), 0, RULE_DELAY)

    //useOpacity, 非預期(含超出0至1)改用預設1
    let useOpacity = col.take(get(opt, 'opacityIni', null), 1, RULE_OPACITY_INI)
    col.flush(opt)
    if (isenum(ele.style.opacity)) { //元素現行不透明度(有效數字才作漸變起點)
        useOpacity = Number(ele.style.opacity)
    }

    //更新週期(ms)
    let ss = 10

    //每次調整opacity
    let s = ss / duration

    //tag
    let tag = `tag-${genID()}`

    //set tag
    ele.setAttribute('dom-fade-tag', tag)

    //timer
    setTimeout(() => {
        let t = setInterval(() => {

            try {

                //check tag, 標記已換(元素上另有後起之淡入淡出)即停止並返回: 不得再寫opacity或移除標記, 否則恰為本次最後一格時會把後起者之標記刪掉, 使其停在半途
                let tagTemp = ele.getAttribute('dom-fade-tag')
                if (tagTemp !== tag) {
                    clearInterval(t)
                    return
                }

                //update
                ele.style.opacity = useOpacity

                //clear
                if (useOpacity <= 0) {
                    clearInterval(t)
                    ele.removeAttribute('dom-fade-tag')
                }

                //add
                useOpacity -= s
                if (useOpacity < 0) {
                    useOpacity = 0
                }

            }
            catch (err) {
                clearInterval(t)
                diagIfAsked(opt, 'domFadeOut timer failed', err, true)
            }

        }, ss)
    }, delay)

}


export default domFadeOut
