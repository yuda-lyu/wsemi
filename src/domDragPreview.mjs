import get from 'lodash-es/get.js'
import genID from './genID.mjs'
import isestr from './isestr.mjs'
import domGetPointFromEvent from './domGetPointFromEvent.mjs'
import domGetBoudRect from './domGetBoudRect.mjs'
import optVal from './_optVal.mjs'
import getTrace from './getTrace.mjs'
import { copyCanvas, copySelect } from './_domCloneFix.mjs'


//containerOpacity, containerBorderWidth: opt類參數, 有效數字(isenum, 不限範圍), 非預期(含Infinity、'0x10'、包裝物件、非數字等)視為未給、改用預設0.4與1, 不報錯
let RULE_CONTAINER_OPACITY = { fn: 'domDragPreview', name: 'opt.containerOpacity', kind: 'enum' }
let RULE_CONTAINER_BORDER_WIDTH = { fn: 'domDragPreview', name: 'opt.containerBorderWidth', kind: 'enum' }


/**
 * 前端針對DOM元素拖曳時產生其預覽(拷貝)對象
 *
 * 同一時間只有一個預覽，createPreview時若已有預覽則先移除；預覽存在期間才監聽視窗之mousemove、touchmove(capture，內層元素stopPropagation仍跟隨指標)並定期確認來源元素仍在頁面中，來源被移出(例如可自我刪除之按鈕)時一併移除預覽；removeDragPreview與clear皆移除預覽並停止上述監聽與確認，可重複呼叫
 *
 * 預覽為來源元素之深拷貝：拷貝內之radio移除name，避免已勾選之拷貝插入頁面後取消原件之勾選；cloneNode不複製canvas之位圖與單選select之選取，拷貝時補回(各canvas於建立預覽當下之內容畫入拷貝，無法讀出者如跨源污染之canvas為空白；單選select之選取複製至拷貝，複選select不處理)；input與textarea之現值、核取狀態cloneNode已複製
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/domDragPreview.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.attIdentify='dragprevid'] 輸入儲存於DOM的識別欄位名稱字串，預覽之拷貝會清除此欄位使其不與來源元素重複，預設'dragprevid'
 * @param {Number} [opt.containerOpacity=0.4] 輸入預覽元素透明度數字，須為有效數字(可為數字字串)，非預期之輸入(Infinity、'0x10'、包裝物件等)視為未給而改用預設，不報錯，預設0.4
 * @param {String} [opt.containerBackground='white'] 輸入預覽元素背景顏色字串，預設'white'
 * @param {Number} [opt.containerBorderWidth=1] 輸入預覽元素邊框寬度數字，須為有效數字(可為數字字串)，非預期之輸入視為未給而改用預設，不報錯，預設1
 * @param {String} [opt.containerBorderColor='#f26'] 輸入預覽元素邊框顏色字串，預設'#f26'
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.containerOpacity、opt.containerBorderWidth為非預期之輸入而改用預設時輸出警告布林值，須為true才生效，警告為固定詞彙(不含輸入值)，同一參數每個行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'create'時為createPreview已建立預覽並完成監聽、定位與確認來源之計時器排定(含replaced為布林，代表建立前已有預覽而被替換)，'skip'時為createPreview無法建立預覽(含reason；reason為'no-box'代表無法取得來源位置、'build-error'代表建構預覽時拋錯如來源按鈕已自我刪除)，'tick'時為每500毫秒確認來源元素是否仍在頁面中之一次判定(含connected為布林，false時緊接著通知reason為'source-gone'之remove)，'remove'時為確有預覽而已被移除並已停止監聽與計時器(含reason；reason為'remove'代表removeDragPreview、'clear'代表clear、'replace'代表createPreview替換既有預覽、'source-gone'代表來源已被移出頁面；無預覽時重複呼叫不通知)；事件皆於對應動作完成後通知(通知當下預覽、監聽與計時器之狀態已一致)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響預覽，預設null
 * @returns {Object} 回傳物件，內含createPreview、updateDragPreview、pauseDragPreview、removeDragPreview、setNodeStyle、setCoverStyle、setSellStyle、setContainerStyle、clear事件，clear同removeDragPreview
 * @example
 * need test in browser
 *
 * let pv = domDragPreview({
 *     attIdentify,
 *     containerOpacity: previewOpacity,
 *     containerBackground: previewBackground,
 *     containerBorderWidth: previewBorderWidth,
 *     containerBorderColor: previewBorderColor,
 * })
 * pv.createPreview()
 * pv.removeDragPreview()
 * pv.clear()
 *
 */
function domDragPreview(opt = {}) {
    let _attId = 'dragpreviewid'
    let _cur = null //目前之預覽: ele(來源)、node(拷貝)、cover、shell、container、timer(確認來源之計時器)、offs(視窗監聽之移除函數)
    let _pause = false

    //trace, 觀察回調(opt.onTrace), 未給時為null
    let trace = getTrace(opt)

    //attIdentify, 預覽之拷貝清除此欄位, 使全域只有來源元素帶有此識別
    let attIdentify = get(opt, 'attIdentify', null)
    if (!isestr(attIdentify)) {
        attIdentify = 'dragprevid'
    }

    //containerOpacity, 數字或數字字串, 非預期者用預設
    //數值類opt判定時只收集, 業務鍵全部讀完後才至多讀一次opt.debug(V11, 排程第437項①)
    let col = optVal.defer()
    let containerOpacity = col.take(get(opt, 'containerOpacity', null), 0.4, RULE_CONTAINER_OPACITY)

    //containerBackground
    let containerBackground = get(opt, 'containerBackground', null)
    if (!isestr(containerBackground)) {
        containerBackground = 'white'
    }

    //containerBorderWidth, 數字或數字字串, 非預期者用預設
    let containerBorderWidth = col.take(get(opt, 'containerBorderWidth', null), 1, RULE_CONTAINER_BORDER_WIDTH)

    //containerBorderColor
    let containerBorderColor = get(opt, 'containerBorderColor', null)
    if (!isestr(containerBorderColor)) {
        containerBorderColor = '#f26'
    }

    col.flush(opt)

    //pid
    let pid = `c${genID(8)}`

    function cloneNode(ele, x, y) {
        //console.log('cloneNode')

        //domGetBoudRect
        let rt = domGetBoudRect(ele)
        if (!rt) {
            return null
        }

        //深複製
        let nd = ele.cloneNode(true)

        //cloneNode不複製<canvas>之位圖與單選<select>之選取(拷貝為空白位圖、回到預設選取), 補回(與domConvertToPic同一出處_domCloneFix; 排程第647項)
        copyCanvas(ele, nd)
        copySelect(ele, nd)

        //儲存資訊
        nd.tShiftX = x - rt.left
        nd.tShiftY = y - rt.top
        nd.tWidth = ele.offsetWidth
        nd.tHeight = ele.offsetHeight
        nd.tParent = ele.parentNode
        nd.setAttribute(attIdentify, '') //清除attIdentify欄位, 使全域存在唯一識別元素

        //拷貝內之radio移除name: 已勾選之拷貝以同名插入頁面時, 瀏覽器會取消同群組其他radio(即原件)之勾選
        let radios = []
        try {
            radios = Array.from(nd.querySelectorAll('input[type=radio]'))
            if (nd.matches('input[type=radio]')) {
                radios.push(nd)
            }
        }
        catch (err) {}
        for (let r of radios) {
            r.removeAttribute('name')
        }

        return nd
    }

    //build, 建立預覽並塞入body, 回傳預覽狀態; 無法取得來源位置時回傳null
    function build(ele, x, y) {

        //複製ele
        let node = cloneNode(ele, x, y)

        //check
        if (node === null) {
            return null
        }

        //創建遮罩cover
        let cover = document.createElement('div')
        cover.style.position = 'absolute'
        cover.style.zIndex = 1
        cover.style.top = 0
        cover.style.left = 0
        cover.style.width = '100%'
        cover.style.height = '100%'

        //將複製的ele(node)塞入cover
        cover.appendChild(node)

        //創建殼層shell
        let shell = document.createElement('div')
        shell.style.position = 'relative'

        //將cover塞入shell
        shell.appendChild(cover)

        //創建container
        let container = document.createElement('div')
        container.setAttribute(_attId, pid)
        container.style.position = 'fixed'
        container.style.zIndex = 100000
        container.style.width = `${node.tWidth + 2 * containerBorderWidth}px`
        container.style.height = `${node.tHeight + 2 * containerBorderWidth}px`
        container.style.opacity = containerOpacity
        container.style.background = containerBackground
        container.style.border = `${containerBorderWidth}px solid ${containerBorderColor}`
        container.style.pointerEvents = 'none' //會導致游標樣式失效, 也會使子元素游標樣式失效

        //將shell塞入container
        container.appendChild(shell)

        //將container塞入body
        //node.tParent.appendChild(container) //原本ele的父層可能也有relative與fixed, 故塞入原本ele的父層內可能會出錯
        document.querySelector('body').appendChild(container)

        return {
            ele,
            node,
            cover,
            shell,
            container,
            timer: null,
            offs: [],
        }
    }

    //listen, 預覽存在期間之視窗監聽(capture), 登記其移除函數
    function listen(cur, name, fun) {
        window.addEventListener(name, fun, true)
        cur.offs.push(() => {
            window.removeEventListener(name, fun, true)
        })
    }

    function createPreview(ele, x, y) {
        //console.log('createPreview')

        //同一時間只有一個預覽, 先移除前一個
        let replaced = _cur !== null
        removeCur('replace')

        //build, 須try catch因可能原dom例如是按鈕要自我刪除故會導致出錯
        let cur = null
        let failed = false
        try {
            cur = build(ele, x, y)
        }
        catch (err) {
            cur = null
            failed = true
        }
        if (cur === null) {
            if (trace) {
                trace('skip', { reason: failed ? 'build-error' : 'no-box' })
            }
            return
        }
        _cur = cur

        //跟隨指標
        listen(cur, 'mousemove', (e) => {
            updateDragPreview(e.clientX, e.clientY, 'window mousemove')
        })
        listen(cur, 'touchmove', (e) => {
            let p = domGetPointFromEvent(e)
            if (p) {
                updateDragPreview(p.clientX, p.clientY, 'window touchmove')
            }
        })

        //updateDragPreview
        updateDragPreview(x, y, 'createPreview')

        //檢查來源元素是否仍在頁面中, 若例如拖曳項目是可自我刪除的按鈕, 就有可能產生preview後原始元素被刪除, 故需跟著清除preview
        cur.timer = setInterval(() => {
            if (_cur !== cur) {
                clearInterval(cur.timer)
                return
            }
            let connected = cur.ele.isConnected
            if (trace) {
                trace('tick', { connected: !!connected })
            }
            if (!connected) {
                removeCur('source-gone')
            }
        }, 500)

        //create, 預覽、監聽與確認來源之計時器皆已就緒
        if (trace) {
            trace('create', { replaced })
        }

    }

    function updateDragPreview(x, y, from) {
        //console.log('updateDragPreview', x, y, from)

        //check
        if (!_cur || _pause) {
            return
        }

        //update
        _cur.container.style.top = `${y - _cur.node.tShiftY}px`
        _cur.container.style.left = `${x - _cur.node.tShiftX}px`

    }

    function pauseDragPreview(b) { //主要供debug用
        //console.log('pauseDragPreview', b)
        _pause = b
    }

    //removeCur, 移除目前之預覽並停止監聽與確認來源之計時器, 可重複呼叫; reason為通知用之移除原因
    function removeCur(reason) {
        //console.log('removeDragPreview')

        //check
        let cur = _cur
        if (!cur) {
            return
        }
        _cur = null

        //停止確認來源之計時器與視窗監聽
        clearInterval(cur.timer)
        for (let off of cur.offs) {
            off()
        }
        cur.offs = []

        //移除預覽容器, 已被外部移出者略過
        let c = cur.container
        if (c.parentNode) {
            c.parentNode.removeChild(c)
        }

        //remove, 預覽、監聽與計時器皆已移除
        if (trace) {
            trace('remove', { reason })
        }

    }

    function removeDragPreview() {
        removeCur('remove')
    }

    //setStyle, 對目前預覽之指定層設定樣式, 無預覽時不動作
    function setStyle(key, st) {
        if (!_cur) {
            return
        }
        try {
            for (let k of Object.keys(st)) {
                _cur[key].style[k] = st[k]
            }
        }
        catch (err) {}
    }

    function setNodeStyle(st) {
        setStyle('node', st)
    }

    function setCoverStyle(st) {
        setStyle('cover', st)
    }

    function setSellStyle(st) {
        setStyle('shell', st)
    }

    function setContainerStyle(st) {
        setStyle('container', st)
    }

    function clear() {
        removeCur('clear')
    }

    return {
        createPreview,
        updateDragPreview,
        pauseDragPreview,
        removeDragPreview,
        setNodeStyle,
        setCoverStyle,
        setSellStyle,
        setContainerStyle,
        clear,
    }
}


export default domDragPreview
