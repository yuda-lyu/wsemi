import { readLength } from './_arrayLength.mjs'
import { kindDecl, kindJudge, nameOf, isKnownNonProxy } from './_chkKind.mjs'


//快路徑所用之內建函數, 載入時取得(其後被覆寫不影響); 取不到__lookupGetter__者不啟用快路徑
let hasOwn = Function.prototype.call.bind(Object.prototype.hasOwnProperty)
let lookupGetter = typeof Object.prototype.__lookupGetter__ === 'function' ? Function.prototype.call.bind(Object.prototype.__lookupGetter__) : null


/**
 * 資料陣列檢測：依元素種類逐一判定陣列之元素並取轉換值，回傳{ ok, vs, keepIdx, msg }，對任何輸入皆不拋錯
 *
 * 【範疇】
 * dspec〈輸入參數之檢測機制〉§7之資料陣列檢測(§3.6 A1、A3；§7.2〈資料陣列〉)，元素之判定同chkValue(種類、opt之意義見chkValue)(排程第920項)。
 * 容器須Array.isArray為真(含陣列Proxy)，否則無效(`invalid <name>: must be an array`；opt.nonEmpty為true時為`must be a non-empty array`)；length不可信(Proxy謊報、讀取拋錯)者無效(`must be a readable array`)。
 * 已知限制：length之核對以Object.keys列自有可列舉之索引，以不可列舉之索引配合謊報較短length之陣列Proxy，該索引不檢測(同R-ARRAY-LENGTH-01)；陣列Proxy之getOwnPropertyDescriptor陷阱於後方索引拋錯者先報容器(`must be a readable array`)。
 * name與訊息合計超過字串上限而無法組訊息者，msg為'chkValues: can not build the message'。
 * 元素以自有屬性描述讀取(不呼叫存取器)：存取器元素無效(`invalid <name>[i]: must be a readable value`)，空洞(稀疏陣列)視為undefined再依種類判定。
 * 遇第一個無效元素即停止，訊息帶索引(如`invalid data[3]: must be a valid number`)，不做部分處理；訊息不含輸入值(V20)。
 * 空陣列預設有效(vs為[])；opt.nonEmpty為true時無效(`must be a non-empty array`)。
 *
 * 【回傳】
 * 有效時vs為與輸入逐位對應之新陣列(各元素為轉換值，N1之標記字串原樣保留於原位置)，keepIdx為標記字串之索引陣列(遞增)，msg為''；
 * 無效時ok為false、vs為undefined、keepIdx為[]、msg為訊息字串。宣告錯誤(kind、opt不合)之msg以'chkValues: '為前綴。
 *
 * 【效能】
 * 宣告只解析一次(未給opt之宣告另快取)，逐元素判定不另配置物件，輸出陣列依已核對之length預配置。
 * 可確知非Proxy之真陣列(需util.types.isProxy，故僅Node)，元素為自有且非存取器之原始數值時直接取值，免列索引鍵與建屬性描述；
 * 遇第一個空洞、存取器或非原始數值起改走原路徑。兩路徑之回傳相同。
 * 成本以每元素為主(呼叫固定成本約25奈秒)：快路徑仍須逐元素判自有屬性與存取器，另判種類、寫入輸出，Node約29奈秒/元素，其中不呼叫getter之存取器判定(__lookupGetter__)約15奈秒。
 * 瀏覽器無法由頁面程式偵測Proxy(Array.isArray與各內建皆穿透Proxy)，不能安全地走快路徑：原路徑之Object.keys(讀length時以_arrayLength檢核自有索引鍵)與逐元素Object.getOwnPropertyDescriptor為語意所需
 * (Proxy之陷阱呼叫與結果依之)，瀏覽器之成本主要在此兩項，明顯高於Node。
 * 量測(本機，kind為'N2'，隨機原始數值之真陣列，5次中位數；Node v24.22.1／headless shell Chromium 159)：
 * 1024點 0.029ms／0.052ms，65536點 1.9ms／4.6ms，1048576點 31ms／81ms。逐值自行判定(如迴圈呼叫isenum)較快，但不含空洞、存取器與不可信length之判定。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/chkValues.test.mjs Github}
 * @memberOf wsemi
 * @param {Array} vs 輸入資料陣列
 * @param {String} kind 輸入元素種類代碼字串，同chkValue
 * @param {String} name 輸入參數名稱字串(用於訊息，如'data')，非空字串以外以'?'代替
 * @param {Object} [opt] 輸入元素種類宣告物件，鍵同chkValue，預設未給
 * @param {Boolean} [opt.nonEmpty=false] 輸入空陣列是否無效布林值，預設false
 * @returns {Object} 回傳結果物件{ ok, vs, keepIdx, msg }
 * @example
 *
 * console.log(chkValues([1, '2', ' 3 '], 'N2', 'data'))
 * // => { ok: true, vs: [1, 2, 3], keepIdx: [], msg: '' }
 *
 * console.log(chkValues([1, 2, 3, 'NP'], 'N2', 'data'))
 * // => { ok: false, vs: undefined, keepIdx: [], msg: 'invalid data[3]: must be a valid number' }
 *
 * console.log(chkValues([1, '-', '2.5', 'NP'], 'N1', 'data'))
 * // => { ok: true, vs: [1, '-', 2.5, 'NP'], keepIdx: [1, 3], msg: '' }
 *
 * console.log(chkValues([1, null], 'N1', 'data'))
 * // => { ok: false, vs: undefined, keepIdx: [], msg: 'invalid data[1]: must be a number, numeric string or marker string' }
 *
 * console.log(chkValues({ 0: 1, length: 1 }, 'N2', 'data'))
 * // => { ok: false, vs: undefined, keepIdx: [], msg: 'invalid data: must be an array' }
 *
 * console.log(chkValues([], 'N2', 'data', { nonEmpty: true }))
 * // => { ok: false, vs: undefined, keepIdx: [], msg: 'invalid data: must be a non-empty array' }
 *
 */
function chkValues(vs, kind, name, opt) {
    try {
        return judge(vs, kind, name, opt)
    }
    catch (err) {
        //組訊息失敗(name與訊息合計超過字串上限之RangeError; 外審sol #05), 不拋錯
        return { ok: false, vs: undefined, keepIdx: [], msg: 'chkValues: can not build the message' }
    }
}


//judge, 宣告解析、容器與逐元素判定
function judge(vs, kind, name, opt) {
    let d = kindDecl(kind, opt, ['nonEmpty'])
    if (d.err) {
        return { ok: false, vs: undefined, keepIdx: [], msg: `chkValues: ${d.err}` }
    }
    let nonEmpty = d.extra.nonEmpty
    if (nonEmpty === undefined || nonEmpty === null) {
        nonEmpty = false
    }
    else if (nonEmpty !== true && nonEmpty !== false) {
        return { ok: false, vs: undefined, keepIdx: [], msg: 'chkValues: invalid opt.nonEmpty: must be a boolean' }
    }

    let nm = nameOf(name)
    let fail = (msg) => {
        return { ok: false, vs: undefined, keepIdx: [], msg }
    }

    //容器
    let isArr
    try {
        isArr = Array.isArray(vs)
    }
    catch (err) {
        return fail(`invalid ${nm}: must be a readable array`) //已撤銷之Proxy
    }
    if (!isArr) {
        return fail(`invalid ${nm}: must be ${nonEmpty ? 'a non-empty array' : 'an array'}`) //nonEmpty時同空陣列(呼叫端宣告須為非空陣列)
    }
    //快路徑(排程第1369項①): 確知非Proxy之真陣列, length即資料屬性而恆可信(免readLength之Object.keys), 自有資料屬性之原始數值元素直接取值(免建立屬性描述物件); 遇第一個非此類元素(空洞、存取器、非原始數值)起改走原路徑
    let fast = lookupGetter !== null && isKnownNonProxy(vs)
    let n = fast ? vs.length : readLength(vs)
    if (n === null) {
        return fail(`invalid ${nm}: must be a readable array`)
    }
    if (n === 0 && nonEmpty) {
        return fail(`invalid ${nm}: must be a non-empty array`)
    }

    //元素; 輸出陣列依已核對之length預配置(免逐次擴增), 任一元素無效即回失敗而不交出, 成功者n個位置皆已寫入
    let out = new Array(n)
    let keepIdx = []
    let st = { v: undefined, keep: false, desc: '' }
    for (let i = 0; i < n; i++) {
        let e
        if (fast) {
            //先確認為自有且非存取器, 才讀vs[i](不呼叫getter); 只有setter或存取器未給get者讀出undefined而非數值, 改走原路徑
            fast = hasOwn(vs, i) && lookupGetter(vs, i) === undefined && typeof (e = vs[i]) === 'number'
        }
        if (!fast) {
            try {
                let pd = Object.getOwnPropertyDescriptor(vs, i)
                if (pd === undefined) {
                    e = undefined //空洞
                }
                else if (!('value' in pd)) {
                    return fail(`invalid ${nm}[${i}]: must be a readable value`) //存取器
                }
                else {
                    e = pd.value
                }
            }
            catch (err) {
                return fail(`invalid ${nm}[${i}]: must be a readable value`)
            }
        }
        if (!kindJudge(e, kind, d, st)) {
            return fail(`invalid ${nm}[${i}]: must be ${st.desc}`)
        }
        out[i] = st.v
        if (st.keep) {
            keepIdx.push(i)
        }
    }

    return { ok: true, vs: out, keepIdx, msg: '' }
}


export default chkValues
