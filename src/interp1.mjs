import size from 'lodash-es/size.js'
import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import map from 'lodash-es/map.js'
import filter from 'lodash-es/filter.js'
import reverse from 'lodash-es/reverse.js'
import toPath from 'lodash-es/toPath.js'
import isenum from './isenum.mjs'
import chkValue from './chkValue.mjs'
import cdbl from './cdbl.mjs'
import isarr from './isarr.mjs'
import isestr from './isestr.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import errToStr from './_errToStr.mjs'


let inXRange = 'in x-range'
let outOfXRange = 'out of x-range'
let orderList = 'order list'
let reverseOrderList = 'reverse order list'


//isStrObj, 以內部槽判定字串包裝物件(不讀Symbol.toStringTag)
let strValueOf = String.prototype.valueOf
function isStrObj(v) {
    try {
        strValueOf.call(v)
        return true
    }
    catch (err) {
        return false
    }
}


//ownField, ps與px之物件元素之欄位只讀自有屬性(排程第1009項②), 無者回null: 字串沒有資料欄位; 元素本身為陣列、函數或字串包裝物件者, 其length是型別本身之屬性, 不是資料欄位
//  key之寫法同lodash之路徑(物件有同名之自有鍵者取該鍵, 否則依路徑逐段取), 各段皆須為自有屬性, 每段只讀一次
let hasOwn = Object.prototype.hasOwnProperty
function ownField(v, key) {
    if (v === null || (typeof v !== 'object' && typeof v !== 'function')) {
        return null
    }
    if (key === 'length' && (isarr(v) || typeof v === 'function' || isStrObj(v))) {
        return null
    }
    let o = v
    for (let k of (hasOwn.call(v, key) ? [key] : toPath(key))) {
        if (o === null || o === undefined || !hasOwn.call(o, k)) {
            return null
        }
        o = o[k]
    }
    return o
}


function toArrayX(ps, opt = {}) {

    //若無數據回傳空陣列
    if (size(ps) <= 0) {
        return []
    }

    //keyX
    let keyX = get(opt, 'keyX')
    if (!isestr(keyX)) {
        keyX = 'x'
    }

    //rs, 與ps逐位對齊(長度恆等於ps長度), 無效元素(chkValue之N2)於原位記錄err(不帶值), 不丟棄
    let rs = []
    each(ps, (v, k) => {
        let x = null
        if (isenum(v)) {
            x = v
        }
        else if (isarr(v) && size(v) >= 1) {
            x = get(v, 0)
        }
        else {
            x = ownField(v, keyX)
        }
        let c = chkValue(x, 'N2', `px[${k}]`)
        if (c.ok) {
            rs.push({
                x: c.v, //檢測之值即使用之值
            })
        }
        else {
            rs.push({
                err: c.msg,
            })
        }
    })

    return rs
}


function toArrayXY(ps, opt = {}) {

    //若無數據回傳空陣列
    if (size(ps) <= 0) {
        return []
    }

    //keyX
    let keyX = get(opt, 'keyX')
    if (!isestr(keyX)) {
        keyX = 'x'
    }

    //keyY
    let keyY = get(opt, 'keyY')
    if (!isestr(keyY)) {
        keyY = 'y'
    }

    //rs
    let rs = []
    each(ps, (v) => {
        let x = null
        let y = null
        if (isarr(v) && size(v) >= 2) {
            x = get(v, 0)
            y = get(v, 1)
        }
        else {
            x = ownField(v, keyX)
            y = ownField(v, keyY)
        }
        if (isenum(x) && isenum(y)) { //資料點x或y非有效數字者濾除(資料集, 不需對齊)
            x = Number(x)
            y = Number(y)
            rs.push({
                x,
                y,
            })
        }
    })

    return rs
}


//keepEnds, 同一x之連續各點只留組首與組末: 左極限取組首、右極限取組末, 中間之點於各mode皆不影響結果
function keepEnds(ps) {
    return filter(ps, (p, i) => {
        return i === 0 || i === size(ps) - 1 || ps[i - 1].x !== p.x || ps[i + 1].x !== p.x
    })
}


function checkTrend(ps, allowDup) { //allowDup為是否允許相鄰兩點x相同(opt.dupX為'jump')

    //check
    let bOrder = true
    let bReverseOrder = true
    for (let i = 1; i < size(ps); i++) {
        let p0 = ps[i - 1]
        let p1 = ps[i]
        if (bOrder && p0.x > p1.x) { //有遞減出現
            bOrder = false
        }
        if (bReverseOrder && p0.x < p1.x) { //有遞增出現
            bReverseOrder = false
        }
        if (!allowDup && p0.x === p1.x) {
            return {
                err: `invalid ps[${i}]: must have a distinct x` //i為濾除無效點後(psEff)之索引, 不帶x值
            }
        }
    }

    if (bOrder) {
        return orderList
    }
    if (bReverseOrder) {
        return reverseOrderList
    }
    return 'no'
}


function checkLimit(ps, x, name) { //name為px之名稱(單一px為'px', 陣列px為'px[i]'), 僅用於超出範圍之msg(不帶值)

    //xmin, xmax, 外部已確保x為遞增
    let xmin = null
    let xmax = null
    xmin = ps[0].x
    xmax = ps[size(ps) - 1].x

    //lt, less than lower limit
    if (x < xmin) {
        return {
            err: outOfXRange,
            msg: `invalid ${name}: must be within the x range of ps`,
            data: {
                ps,
                x,
                xmin,
                xmax,
            },
        }
    }

    //gt, greater than upper limit
    if (x > xmax) {
        return {
            err: outOfXRange,
            msg: `invalid ${name}: must be within the x range of ps`,
            data: {
                ps,
                x,
                xmin,
                xmax,
            },
        }
    }

    return inXRange
}


function interp1Linear(ps, x, name) {
    //尋找x對應y值, 採各點之間線性內插

    //checkLimit
    let cl = checkLimit(ps, x, name)
    if (cl !== inXRange) {
        return cl
    }

    //r
    let r = null
    for (let i = 1; i < size(ps); i++) {
        let p0 = ps[i - 1]
        let p1 = ps[i]
        if (p0.x <= x && x <= p1.x) {
            if (p0.x === p1.x) {
                r = p0.y //起點即為跳躍點, 取組首(其餘跳躍點已由其左側之區段取得組首, 不會走到長度為0之區段)
            }
            else if (x === p1.x && i + 1 < size(ps) && ps[i + 1].x === p1.x) {
                r = p1.y //跳躍點上恰取組首, 不經有捨入誤差之算式; 非跳躍點者維持既有算式
            }
            else {
                r = ((x - p0.x) * p1.y + (p1.x - x) * p0.y) / (p1.x - p0.x)
            }
            break
        }
    }

    //check, 有檢核x是否超過上下限, 此處應該不會用到
    if (r === null) {
        return {
            err: outOfXRange
        }
    }

    return r
}


function interp1Stairs(ps, x, opt, name) {
    //每個點為bar中點, 尋找x所在之bar值(y)

    //xMin, 擴充最小x值範圍, 非有效數字視為未給, 有效數字(含數字字串)以cdbl轉型後使用
    let xMin = get(opt, 'xMin')
    if (isenum(xMin)) {
        xMin = cdbl(xMin)
        //外部已確保x為遞增
        if (xMin > ps[0].x) {
            return {
                err: 'invalid opt.xMin: must be <= the smallest x of ps'
            }
        }
        else if (xMin === ps[0].x) {
            //不用擴充
        }
        else {
            let p = {
                x: xMin,
                y: ps[0].y, //使用第一筆數據y
            }
            ps = [p, ...ps] //遞增數據得添加xMin於最前
        }
    }

    //xMax, 擴充最大x值範圍, 非有效數字視為未給, 有效數字(含數字字串)以cdbl轉型後使用
    let xMax = get(opt, 'xMax')
    if (isenum(xMax)) {
        xMax = cdbl(xMax)
        //外部已確保x為遞增
        if (xMax < ps[size(ps) - 1].x) {
            return {
                err: 'invalid opt.xMax: must be >= the largest x of ps'
            }
        }
        else if (xMax === ps[size(ps) - 1].x) {
            //不用擴充
        }
        else {
            let p = {
                x: xMax,
                y: ps[size(ps) - 1].y, //使用最後一筆數據y

            }
            ps = [...ps, p] //遞增數據得添加xMax於最後
        }
    }

    //checkLimit
    let cl = checkLimit(ps, x, name)
    if (cl !== inXRange) {
        return cl
    }

    //r
    let r = null
    for (let i = 0; i < size(ps); i++) {
        let p0 = get(ps, i - 1, null)
        let p1 = get(ps, i, null)
        let p2 = get(ps, i + 1, null)
        let x0 = p1.x
        if (p0) {
            x0 = (p0.x + p1.x) / 2 //若有前者, 則取前者與自己x的平均值作為起點
        }
        let x1 = p1.x
        if (p2) {
            x1 = (p2.x + p1.x) / 2 //若有後者, 則取後者與自己x的平均值作為終點
        }
        if (x0 <= x && x <= x1) {
            r = p1.y
            break
        }
    }

    //check, 有檢核x是否超過上下限, 此處應該不會用到
    if (r === null) {
        return {
            err: outOfXRange
        }
    }

    return r
}


function interp1Blocks(ps, x, name) {
    //第1點為起點, 其餘各點為各bar終點, 尋找x所在之bar值(y)

    //checkLimit
    let cl = checkLimit(ps, x, name)
    if (cl !== inXRange) {
        return cl
    }

    //r
    let r = null
    for (let i = 1; i < size(ps); i++) {
        let p0 = ps[i - 1]
        let p1 = ps[i]
        let x0 = p0.x
        let x1 = p1.x
        if (x0 <= x && x <= x1) {
            r = p1.y
            break
        }
    }

    //check, 有檢核x是否超過上下限, 此處應該不會用到
    if (r === null) {
        return {
            err: outOfXRange
        }
    }

    return r
}


/**
 * 一維數據內插
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/interp1.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} ps 輸入一維數據(各點之x與y須為有效數字，非有效數字之點濾除，不計入內插；x須單調，預設不可重複，要把重複之x視為跳躍點者見opt.dupX)，格式可支援兩種，第一種各點為陣列[[x1,y1],[x2,y2],...]，例如[[0.1,5],[0.2,12],...]，第二種各點為物件，屬性至少要有x與y，格式為[{x:x1,y:y1},{x:x2,y:y2},...]，例如[{x:0.1,y:5},{x:0.2,y:12},...]，key值x與y可由opt更換
 * @param {Number|String|Array} px 輸入要內插點的數值或陣列，數值須為有效數字(有限數字或十進位數字字串，去頭尾空白後取值；Infinity、'Infinity'、'0x10'、包裝物件、null、非數字字串皆非有效數字)。px為陣列時各元素可為三種形式：數值、陣列[x](取其首元素為x，其餘元素不使用)、物件{[keyX]: x}(取其keyX欄位為x，keyX同ps之opt.keyX，預設'x')；空陣列[]與其他非數值之元素一律依物件之形式取其keyX欄位，取不到者為無效元素(欄位之讀法見opt.keyX)；px為單一值時只收數值(陣列[x]與物件須包於陣列內，如[[x]]、[{ x }]，此時回傳陣列)。檢查順序：ps非陣列先回{ err: 'invalid ps: must be an array' }，其次px，其次ps之有效點、相異x與單調；ps無效時(非陣列、無有效點、僅1個有效點、有重複x而opt.dupX不為'jump'、x非單調)不論px為單一值或陣列皆回傳單一之{ err, … }物件(非陣列，不逐點對齊)。有效點中相鄰兩點x相同時回傳{ err: 'invalid ps[索引]: must have a distinct x' }(索引為濾除無效點後者，不帶x值；opt.dupX為'jump'時不回傳此錯誤)。px為單一數值且非有效數字時回傳{ err: 'invalid px: must be a valid number or an array' }；px為陣列時，無效元素於原位輸出{ err: 'invalid px[索引]: must be a valid number' }(不帶值)，與超出範圍之原位{ err }一致，故回傳陣列長度恆等於px長度。px超出ps之x範圍時回傳{ err: 'out of x-range', msg, data }，msg為'invalid px: must be within the x range of ps'(單一px)或'invalid px[索引]: must be within the x range of ps'(陣列px，索引為px之實際索引)，msg不帶值，範圍與數值見data
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.mode=''] 輸入內插方法，可選'linear'、'stairs'、'blocks'，預設'linear'
 * @param {String} [opt.keyX='x'] 輸入若數據為物件陣列，取物件x值時的key字串，預設為'x'。ps與px之物件元素只讀自有屬性(繼承之屬性與原型上之getter不讀；'a.b'之路徑各段皆須為自有屬性)，字串沒有欄位；元素本身為陣列、函數或字串包裝物件者其length不作資料欄位(只看元素本身，'a.length'之巢狀路徑仍讀a之自有length)
 * @param {String} [opt.keyY='y'] 輸入若數據為物件陣列，取物件y值時的key字串，預設為'y'，讀法同opt.keyX
 * @param {Number|String} [opt.xMin=undefined] 輸入若mode='stairs'，更改x範圍下限值，須為有效數字(有限數字或十進位數字字串，去頭尾空白後取值，判定通過後以cdbl轉為數字再使用；NaN、Infinity、'0x10'、包裝物件、null、非數字字串皆非有效數字，視為未給)，預設為undefined。須小於等於ps之最小x，否則回傳{ err: 'invalid opt.xMin: must be <= the smallest x of ps' }(不帶值)
 * @param {Number|String} [opt.xMax=undefined] 輸入若mode='stairs'，更改x範圍上限值，規則同opt.xMin。須大於等於ps之最大x，否則回傳{ err: 'invalid opt.xMax: must be >= the largest x of ps' }(不帶值)
 * @param {String} [opt.dupX=null] 輸入ps有重複x時之處置，只收'jump'。未給(undefined、null)時回傳上述之{ err: 'invalid ps[索引]: must have a distinct x' }；給了'jump'以外之值(大小寫須相同)或讀取拋錯者視為未給。為'jump'時同一x之連續各點視為跳躍點，規則如下：
 *   (1) ps之x須不減或不增(相鄰可相同)，否則回傳{ err: 'invalid ps: must be monotonic in x' }；不增者先反轉，故由大到小給與由小到大給結果相同；全部之x皆相同者依給定順序。以下之組首、組末皆以排為由小到大後之順序計
 *   (2) 同一x有3點以上者只用組首與組末，中間之點不影響結果(範圍外之data.ps亦不含)
 *   (3) mode='linear'：跳躍點左側內插至組首，右側自組末起內插，恰在跳躍點上取組首之y
 *   (4) mode='stairs'：跳躍點左側之bar為組首之y，右側之bar為組末之y，恰在跳躍點上取組首之y；xMin所擴充之範圍用組首(起點即為跳躍點時)，xMax所擴充之範圍用組末(終點即為跳躍點時)
 *   (5) mode='blocks'：跳躍點左側之bar為組首之y，右側之bar為下一個x之y(同各點為bar終點之定義，不為組末)，恰在跳躍點上取組首之y；惟起點即為跳躍點時沒有左側之bar，恰在起點上取組末之y
 *   (6) 「相同」為轉成數字後之值相等(1與'1'、0與-0皆相同)，極接近而不相等者不是跳躍點；要以容許差判定者須自行先取位
 *   (7) 只於ps有重複x時才讀取本鍵(opt須為一般物件，只讀自有屬性)，沒有重複x時給與不給結果相同
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.dupX給了而無效時輸出警告布林值，須恰為true才生效(每個行程警告一次，警告為固定詞彙，不含輸入值；與opt.dupX同樣只於ps有重複x時讀取)，預設false
 * @param {Function} [opt.funLog=null] 輸入接收警告之函數，以(msg, { fn, reason, key })呼叫，只於opt.debug為true時讀取，未給則以console.warn輸出，預設null
 * @returns {Number|Object|Array} 回傳內插結果數值，或是無法內插時之錯誤訊息物件；px為陣列且ps有效時回傳與px等長之陣列(各元素為數值或{ err, … }物件)
 * @example
 *
 * let r
 * let x
 *
 * let ps = [
 *     { x: 1, y: 0.2 },
 *     { x: 3, y: 1.2 },
 *     { x: 4, y: 2 },
 * ]
 *
 * let psInv = [
 *     { x: 4, y: 2 },
 *     { x: 3, y: 1.2 },
 *     { x: 1, y: 0.2 },
 * ]
 *
 * let psErr = [
 *     { x: 'a', y: 0.2 },
 *     { x: 'mnop', y: 1.2 },
 *     { x: 'xyz', y: 2 },
 * ]
 *
 * let psEmpty = [
 * ]
 *
 * let psEffOne = [
 *     { x: 1, y: 0.2 },
 *     { x: 'mnop', y: 1.2 },
 *     { x: 'xyz', y: 2 },
 * ]
 *
 * let psP = [
 *     { a: 1, b: 0.2 },
 *     { a: 3, b: 1.2 },
 *     { a: 4, b: 2 },
 * ]
 *
 * let px = [0, 1, 2, 2.6, 3, 3.5, 4, 5]
 *
 * let opt = {
 *     mode: 'stairs',
 * }
 *
 * let optX = {
 *     mode: 'stairs',
 *     xMin: 0,
 *     xMax: 4.5,
 * }
 *
 * let optP = {
 *     keyX: 'a',
 *     keyY: 'b',
 * }
 *
 * x = 0
 * r = interp1(psErr, x)
 * console.log(`linear(error data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(error data): x=0 r={"err":"invalid ps: must contain at least 1 point with a valid x and y","ps":[{"x":"a","y":0.2},{"x":"mnop","y":1.2},{"x":"xyz","y":2}],"psEff":[]}
 *
 * x = 0
 * r = interp1(psEmpty, x)
 * console.log(`linear(empty data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(empty data): x=0 r={"err":"invalid ps: must contain at least 1 point with a valid x and y","ps":[],"psEff":[]}
 *
 * x = 0
 * r = interp1(psEffOne, x)
 * console.log(`linear(one point): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(one point): x=0 r={"err":"invalid ps: must have at least 2 points","ps":[{"x":1,"y":0.2},{"x":"mnop","y":1.2},{"x":"xyz","y":2}],"psEff":[{"x":1,"y":0.2}]}
 *
 * x = 0
 * r = interp1(ps, x)
 * console.log(`linear: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear: x=0 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":0,"xmin":1,"xmax":4}}
 *
 * x = 1
 * r = interp1(ps, x)
 * console.log(`linear: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear: x=1 r=0.2
 *
 * x = 2
 * r = interp1(ps, x)
 * console.log(`linear: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear: x=2 r=0.7
 *
 * x = 2.6
 * r = interp1(ps, x)
 * console.log(`linear: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear: x=2.6 r=1
 *
 * x = 3
 * r = interp1(ps, x)
 * console.log(`linear: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear: x=3 r=1.2
 *
 * x = 3.5
 * r = interp1(ps, x)
 * console.log(`linear: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear: x=3.5 r=1.6
 *
 * x = 4
 * r = interp1(ps, x)
 * console.log(`linear: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear: x=4 r=2
 *
 * x = 5
 * r = interp1(ps, x)
 * console.log(`linear: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear: x=5 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":5,"xmin":1,"xmax":4}}
 *
 * x = 0
 * r = interp1(psInv, x)
 * console.log(`linear(inverse data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(inverse data): x=0 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":0,"xmin":1,"xmax":4}}
 *
 * x = 1
 * r = interp1(psInv, x)
 * console.log(`linear(inverse data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(inverse data): x=1 r=0.2
 *
 * x = 2
 * r = interp1(psInv, x)
 * console.log(`linear(inverse data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(inverse data): x=2 r=0.7
 *
 * x = 2.6
 * r = interp1(psInv, x)
 * console.log(`linear(inverse data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(inverse data): x=2.6 r=1
 *
 * x = 3
 * r = interp1(psInv, x)
 * console.log(`linear(inverse data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(inverse data): x=3 r=1.2
 *
 * x = 3.5
 * r = interp1(psInv, x)
 * console.log(`linear(inverse data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(inverse data): x=3.5 r=1.6
 *
 * x = 4
 * r = interp1(psInv, x)
 * console.log(`linear(inverse data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(inverse data): x=4 r=2
 *
 * x = 5
 * r = interp1(psInv, x)
 * console.log(`linear(inverse data): x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear(inverse data): x=5 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":5,"xmin":1,"xmax":4}}
 *
 * x = -1
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=-1 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":-1,"xmin":1,"xmax":4}}
 *
 * x = 0.51
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=0.51 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":0.51,"xmin":1,"xmax":4}}
 *
 * x = 1
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=1 r=0.2
 *
 * x = 1.9
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=1.9 r=0.2
 *
 * x = 2
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=2 r=0.2
 *
 * x = 2.1
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=2.1 r=1.2
 *
 * x = 2.5
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=2.5 r=1.2
 *
 * x = 3
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=3 r=1.2
 *
 * x = 3.49
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=3.49 r=1.2
 *
 * x = 3.5
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=3.5 r=1.2
 *
 * x = 3.51
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=3.51 r=2
 *
 * x = 4
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=4 r=2
 *
 * x = 4.5
 * r = interp1(ps, x, opt)
 * console.log(`stairs: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs: x=4.5 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":4.5,"xmin":1,"xmax":4}}
 *
 * x = -1
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=-1 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":0,"y":0.2},{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2},{"x":4.5,"y":2}],"x":-1,"xmin":0,"xmax":4.5}}
 *
 * x = 0
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=0 r=0.2
 *
 * x = 0.49
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=0.49 r=0.2
 *
 * x = 0.5
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=0.5 r=0.2
 *
 * x = 0.51
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=0.51 r=0.2
 *
 * x = 1
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=1 r=0.2
 *
 * x = 1.9
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=1.9 r=0.2
 *
 * x = 2
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=2 r=0.2
 *
 * x = 2.1
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=2.1 r=1.2
 *
 * x = 2.5
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=2.5 r=1.2
 *
 * x = 3
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=3 r=1.2
 *
 * x = 3.49
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=3.49 r=1.2
 *
 * x = 3.5
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=3.5 r=1.2
 *
 * x = 3.51
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=3.51 r=2
 *
 * x = 4
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=4 r=2
 *
 * x = 4.49
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=4.49 r=2
 *
 * x = 4.5
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=4.5 r=2
 *
 * x = 4.51
 * r = interp1(ps, x, optX)
 * console.log(`stairs with x-limit: x=${x}`, 'r=' + JSON.stringify(r))
 * // => stairs with x-limit: x=4.51 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":0,"y":0.2},{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2},{"x":4.5,"y":2}],"x":4.51,"xmin":0,"xmax":4.5}}
 *
 * x = 0
 * r = interp1(psP, x, optP)
 * console.log(`linear by keyX & keyY: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear by keyX & keyY: x=0 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":0,"xmin":1,"xmax":4}}
 *
 * x = 1
 * r = interp1(psP, x, optP)
 * console.log(`linear by keyX & keyY: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear by keyX & keyY: x=1 r=0.2
 *
 * x = 2
 * r = interp1(psP, x, optP)
 * console.log(`linear by keyX & keyY: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear by keyX & keyY: x=2 r=0.7
 *
 * x = 2.6
 * r = interp1(psP, x, optP)
 * console.log(`linear by keyX & keyY: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear by keyX & keyY: x=2.6 r=1
 *
 * x = 3
 * r = interp1(psP, x, optP)
 * console.log(`linear by keyX & keyY: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear by keyX & keyY: x=3 r=1.2
 *
 * x = 3.5
 * r = interp1(psP, x, optP)
 * console.log(`linear by keyX & keyY: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear by keyX & keyY: x=3.5 r=1.6
 *
 * x = 4
 * r = interp1(psP, x, optP)
 * console.log(`linear by keyX & keyY: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear by keyX & keyY: x=4 r=2
 *
 * x = 5
 * r = interp1(psP, x, optP)
 * console.log(`linear by keyX & keyY: x=${x}`, 'r=' + JSON.stringify(r))
 * // => linear by keyX & keyY: x=5 r={"err":"out of x-range","msg":"invalid px: must be within the x range of ps","data":{"ps":[{"x":1,"y":0.2},{"x":3,"y":1.2},{"x":4,"y":2}],"x":5,"xmin":1,"xmax":4}}
 *
 * r = interp1(ps, px)
 * console.log(`linear: px=${JSON.stringify(px)}`, 'r=' + JSON.stringify(r, null, 2))
 * // => linear: px=[0,1,2,2.6,3,3.5,4,5] r=[
 * //   {
 * //     "err": "out of x-range",
 * //     "msg": "invalid px[0]: must be within the x range of ps",
 * //     "data": {
 * //       "ps": [
 * //         {
 * //           "x": 1,
 * //           "y": 0.2
 * //         },
 * //         {
 * //           "x": 3,
 * //           "y": 1.2
 * //         },
 * //         {
 * //           "x": 4,
 * //           "y": 2
 * //         }
 * //       ],
 * //       "x": 0,
 * //       "xmin": 1,
 * //       "xmax": 4
 * //     }
 * //   },
 * //   0.2,
 * //   0.7,
 * //   1,
 * //   1.2,
 * //   1.6,
 * //   2,
 * //   {
 * //     "err": "out of x-range",
 * //     "msg": "invalid px[7]: must be within the x range of ps",
 * //     "data": {
 * //       "ps": [
 * //         {
 * //           "x": 1,
 * //           "y": 0.2
 * //         },
 * //         {
 * //           "x": 3,
 * //           "y": 1.2
 * //         },
 * //         {
 * //           "x": 4,
 * //           "y": 2
 * //         }
 * //       ],
 * //       "x": 5,
 * //       "xmin": 1,
 * //       "xmax": 4
 * //     }
 * //   }
 * // ]
 *
 * r = interp1(ps, [1, Infinity, 'abc', 3])
 * console.log(`linear: px=[1,Infinity,'abc',3]`, 'r=' + JSON.stringify(r))
 * // => linear: px=[1,Infinity,'abc',3] r=[0.2,{"err":"invalid px[1]: must be a valid number"},{"err":"invalid px[2]: must be a valid number"},1.2]
 *
 * r = interp1(ps, Infinity)
 * console.log(`linear: px=Infinity`, 'r=' + JSON.stringify(r))
 * // => linear: px=Infinity r={"err":"invalid px: must be a valid number or an array"}
 *
 * let psD = [
 *     { x: 1, y: 10 },
 *     { x: 2, y: 20 },
 *     { x: 2, y: 50 },
 *     { x: 4, y: 70 },
 * ]
 *
 * r = interp1(psD, [1.5, 2, 3])
 * console.log(`linear(duplicate x): px=[1.5,2,3]`, 'r=' + JSON.stringify(r))
 * // => linear(duplicate x): px=[1.5,2,3] r={"err":"invalid ps[2]: must have a distinct x"}
 *
 * r = interp1(psD, [1.5, 2, 3], { dupX: 'jump' })
 * console.log(`linear(duplicate x as a jump): px=[1.5,2,3]`, 'r=' + JSON.stringify(r))
 * // => linear(duplicate x as a jump): px=[1.5,2,3] r=[15,20,60]
 *
 * r = interp1(psD, [1.5, 2, 2.5, 3.5], { mode: 'stairs', dupX: 'jump' })
 * console.log(`stairs(duplicate x as a jump): px=[1.5,2,2.5,3.5]`, 'r=' + JSON.stringify(r))
 * // => stairs(duplicate x as a jump): px=[1.5,2,2.5,3.5] r=[10,20,50,70]
 *
 * r = interp1(psD, [1.5, 2, 2.5, 3.5], { mode: 'blocks', dupX: 'jump' })
 * console.log(`blocks(duplicate x as a jump): px=[1.5,2,2.5,3.5]`, 'r=' + JSON.stringify(r))
 * // => blocks(duplicate x as a jump): px=[1.5,2,2.5,3.5] r=[20,20,70,70]
 *
 */
function interp1(ps, px, opt = {}) {

    //check ps
    if (!isarr(ps)) {
        return {
            err: 'invalid ps: must be an array'
        }
    }

    //check px
    if (true) {
        let b1 = !isenum(px)
        let b2 = !isarr(px)
        if (b1 && b2) {
            return {
                err: 'invalid px: must be a valid number or an array'
            }
        }
    }

    //toArrayXY
    let psEff = toArrayXY(ps, opt)
    // console.log('psEff', psEff)

    //check
    if (get(psEff, 'err')) {
        return get(psEff, 'err')
    }

    //check
    if (size(psEff) === 0) {
        return {
            err: 'invalid ps: must contain at least 1 point with a valid x and y',
            ps,
            psEff,
        }
    }
    else if (size(psEff) === 1) {
        return {
            err: 'invalid ps: must have at least 2 points',
            ps,
            psEff,
        }
    }

    //checkIncrea
    let trend = checkTrend(psEff, false)

    //check, 有相鄰兩點x相同者checkTrend回傳{ err }, opt.dupX不為'jump'時直接回傳; opt.dupX只於此時讀取, 無重複x者不讀
    if (typeof trend !== 'string') {
        let dupX = getOptReader('wsemi interp1', opt).enum('dupX', null, ['jump'], `'jump'`)
        if (dupX === null) {
            return trend
        }
        psEff = keepEnds(psEff)
        trend = checkTrend(psEff, true)
    }

    //check
    if (trend === 'no') {
        return {
            err: 'invalid ps: must be monotonic in x'
        }
    }

    //反序
    if (trend === reverseOrderList) {
        trend = orderList
        psEff = reverse(psEff)
    }

    //isOne
    let isOne = !isarr(px)
    // console.log('isOne', isOne)

    //to array
    if (isOne) {
        px = [px]
    }

    //toArrayX
    let pxEff = toArrayX(px, opt)
    // console.log('pxEff', pxEff)

    //mode
    let mode = get(opt, 'mode')
    if (mode !== 'linear' && mode !== 'stairs' && mode !== 'blocks') {
        mode = 'linear'
    }

    //rs
    let rs = map(pxEff, (o, ko) => {

        //無效元素於原位輸出{err}(不帶值), 與超出範圍之原位{err}一致, 輸出長度恆等於px長度
        let msg = get(o, 'err')
        if (isestr(msg)) {
            return {
                err: msg,
            }
        }

        let xEff = get(o, 'x')
        // console.log(ko, o, xEff)
        let name = isOne ? 'px' : `px[${ko}]` //超出範圍訊息所指之px名稱(陣列px為其實際索引, 與px等長對齊)
        let v = null
        try {
            if (mode === 'linear') {
                v = interp1Linear(psEff, xEff, name)
            }
            else if (mode === 'blocks') {
                v = interp1Blocks(psEff, xEff, name)
            }
            else if (mode === 'stairs') {
                v = interp1Stairs(psEff, xEff, opt, name)
            }
        }
        catch (err) {
            v = {
                err: errToStr(err), //try內讀呼叫端之opt(getter、Proxy)可拋出任意值, 不可直接err.toString()
            }
        }
        return v
    })


    //r
    let r
    if (isOne) {
        r = rs[0]
    }
    else {
        r = rs
    }

    return r
}

export default interp1

