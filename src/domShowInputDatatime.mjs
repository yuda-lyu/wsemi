import get from 'lodash-es/get.js'
import genPm from './genPm.mjs'
import genID from './genID.mjs'
import isestr from './isestr.mjs'
import isday from './isday.mjs'
import istime from './istime.mjs'
import isEle from './isEle.mjs'
import domRemove from './domRemove.mjs'
import domFind from './domFind.mjs'
import getTrace from './getTrace.mjs'
import getDiag from './getDiag.mjs'


/**
 * 前端開啟選擇時間視窗並回傳新時間
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/domShowInputDatatime.test.mjs Github}
 * @memberOf wsemi
 * @param {String} [time=''] 輸入時間字串，可不提供，時間視窗預設為今日，預設為''；type為'date'時須為'YYYY-MM-DD'，否則須為'YYYY-MM-DDTHH:mm:ss'，不合者視為未給(輸入框不帶預設值)，不報錯
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Element} [opt.eleRef=null] 輸入觸發點擊Element元素，須已接於DOM下，若不給或非元素則使用document.activeElement取得，預設為null；兩者皆非可用之元素(非元素或未接於DOM下)時不建立輸入框、不變動DOM，回傳被reject之Promise
 * @param {String} [opt.type='datetime-local'] 輸入時間類型字串，可選為'datetime-local'與'date'，其餘值視為未給，預設為'datetime-local'
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'mount'時為已將時間輸入框放入頁面而排定1ms後延遲彈出(含inpType為生效後之輸入框類型'datetime-local'或'date'、withValue為輸入框是否帶有time之預設值)，'picker'時為延遲(1ms)後已綁定change監聽而即將彈出日曆視窗，'focusout'時為觸發元素收到focusout(取消選取之偵測)而排定50ms後觸發(含ms固定為50)，'change'時為收到輸入框之change事件(含value為此次取得之值字串，取值失敗時沿用先前之值，初始為空字串)，'skip'時為觸發時已有先前之觸發而略過(含by為'change'或'focusout'代表略過者之來源)，'settle'時為首次觸發而即將結束(含by為'change'或'focusout'代表觸發來源、changed為是否取得變更時間、value為將resolve之新時間字串，未變更時為null且Promise不會resolve)；事件皆於對應動作之前通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響時間選取，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入無法讀取輸入框之值時之診斷輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，格式為(label, safe, detail)=>{}：無法讀取輸入框之值時以(label, { errType, errCode? }, detail)呼叫(同getDiag)而不寫console，未給則用console.error，預設null
 * @returns {Promise} 回傳Promise，resolve回傳選擇新時間(使用者取消選取時不會resolve)；opt.eleRef與document.activeElement皆非可用之元素時，先於任何DOM變動以固定字串'invalid opt.eleRef: must be an element, or document.activeElement must be an element'(不含輸入值)reject，其餘情形無reject
 * @example
 * need test in browser
 *
 * let timePrev
 *
 * timePrev = '2000-01-01T00:00:00'
 * domShowInputDatatime(timePrev)
 *     .then((timeNew)=>{
 *         console.log('timeNew', timeNew)
 *     })
 *
 * timePrev = '2000-01-01'
 * domShowInputDatatime(timePrev, { type: 'date' })
 *     .then((timeNew)=>{
 *         console.log('timeNew', timeNew)
 *     })
 *
 */
function domShowInputDatatime(time, opt = {}) {

    //type
    let type = get(opt, 'type', '')
    if (type !== 'date' && type !== 'datetime-local') {
        type = 'datetime-local'
    }

    //trace, 觀察回調(opt.onTrace), 未給時為null
    let trace = getTrace(opt)

    //eleRef
    let eleRef = get(opt, 'eleRef', null)
    if (!isEle(eleRef)) {
        try {
            eleRef = document.activeElement
        }
        catch (err) {
            eleRef = null //無document(非瀏覽器環境)
        }
    }
    // console.log('eleRef', eleRef)

    //check, 須有可插入輸入框之參考元素(opt.eleRef或document.activeElement, 須為元素且已接於DOM下), 否則reject固定訊息, 先於任何DOM變動(回傳Promise者reject不同步throw, 同domShowInputAndGetFiles)
    if (!isEle(eleRef) || !eleRef.parentNode) {
        return Promise.reject('invalid opt.eleRef: must be an element, or document.activeElement must be an element')
    }

    //pm
    let pm = genPm()

    //id
    let id = 'drf' + genID() //若全英文數字可能會導致出現特例如hex問題, 添加字首以避免

    //gname
    let gname = 'GrpDomShowDatatime'

    //remove
    domRemove(`[name=${gname}]`)

    //v, inp顯示用時間
    let b = false
    let v = ''
    if (type === 'date') {
        if (isday(time)) {
            b = true
            v = time
        }
    }
    else {
        if (istime(time)) {
            b = true
            v = time.slice(0, 16) //直接取字串中之時刻欄位'YYYY-MM-DDTHH:mm'(time已經istime驗證為標準寫法), 不經本機時間解析(原以本機時間解析再format, 於本機時區之夏令空窗內差1小時; 排程第428項)
        }
    }
    if (isestr(v)) {
        // console.log(type, 'v', v)
        v = `value="${v}"`
    }
    // console.log(type, 'v', v)

    //div, inp會放在div內, div會依照有無提供
    let div = document.createElement('div')
    div.setAttribute('name', gname) //div非表單元素沒有name, 不能使用div.name = gname
    div.style.width = 0
    div.style.height = 0
    div.style.overflow = 'hidden'
    div.innerHTML = `
        <div style="transform:translateY(-100%);">
            <input id="${id}" type="${type}" style="opacity:0;" ${b ? v : ''} />
        </div>
    `

    //inp, 函數內取用
    let inp = null

    //insertBefore
    eleRef.parentNode.insertBefore(div, eleRef.nextSibling)

    //trace
    if (trace) {
        trace('mount', { inpType: type, withValue: b })
    }

    //bTrigger
    let bTrigger = false

    //trigger, by為觸發來源('change'或'focusout')
    function trigger(by) {

        //check, 因可能change與focusout皆會觸發, 故通過bTrigger只觸發1次
        if (bTrigger) {
            if (trace) {
                trace('skip', { by })
            }
            return
        }
        bTrigger = true

        //removeEventListener
        try {
            inp.removeEventListener('change', evChange, true)
            eleRef.removeEventListener('focusout', evFocusout, true)
            // console.log('removeEventListener')
        }
        catch (err) {}

        //remove element
        domRemove(`[name=${gname}]`)
        // console.log('domRemove')

        //check
        if (isestr(timeChange)) {
            // console.log('取得變更時間')

            //timeNew
            let timeNew = ''
            if (type === 'date') {
                timeNew = timeChange
            }
            else {
                timeNew = `${timeChange}:00`
            }
            // console.log(type, 'timeNew', timeNew)

            //trace
            if (trace) {
                trace('settle', { by, changed: true, value: timeNew })
            }

            //resolve
            pm.resolve(timeNew)

        }
        else {
            // console.log('未變更時間')
            if (trace) {
                trace('settle', { by, changed: false, value: null })
            }
        }

    }

    //evChange
    let timeChange = ''
    function evChange(msg) {
        // console.log('evChange', msg)

        //save
        try {
            timeChange = msg.target.value
            // console.log('timeChange', timeChange)
        }
        catch (err) {
            let diag = getDiag(opt)
            diag('[wsemi domShowInputDatatime] can not read the value of the input', diag.brief(err), () => err, 'error') //錯誤只在此輸出, 經診斷出口(R-DIAG-01規則14、20)
        }

        //trace
        if (trace) {
            trace('change', { value: typeof timeChange === 'string' ? timeChange : null })
        }

        //trigger
        trigger('change')

    }

    //evFocusout
    function evFocusout(msg) {
        // console.log('evFocusout', msg)

        //trace
        if (trace) {
            trace('focusout', { ms: 50 })
        }

        //setTimeout, picker取消時靠觸發元素的focusout事件來得知, focusout會比change觸發還快, 故得要延遲觸發
        setTimeout(() => {
            trigger('focusout')
        }, 50) //不能給1, 觸發時間最小可能為20ms, 手速過快, 可能會導致focusout仍比change還快觸發, 導致無法接收與處理change事件

    }

    //setTimeout, 因若是順發太快, 瀏覽器inp位置尚未出現, 挑選日曆時間視窗無法定位會出現至瀏覽器左上角, 故須延遲觸發
    setTimeout(() => {

        //inp, 須更新函數內取用, 才能於結束階段inp取消監聽
        inp = domFind('#' + id)

        //change
        inp.addEventListener('change', evChange, true)

        //trace
        if (trace) {
            trace('picker', {})
        }

        //showPicker
        inp.showPicker() //彈出日曆視窗
        // inp.focus() //自動聚焦至年選項

    }, 1)

    //監聽觸發者取消焦點
    eleRef.addEventListener('focusout', evFocusout, true)

    return pm
}


export default domShowInputDatatime
