import { kindDecl, kindJudge, nameOf } from './_chkKind.mjs'


/**
 * 單值檢測：依種類判定一個參數值是否有效並取轉換值，回傳{ ok, v, keep, msg }，對任何輸入皆不拋錯
 *
 * 【範疇】
 * dspec〈輸入參數之檢測機制〉§7之單值檢測，種類之判定為規格§3之唯一實作(排程第920項)。
 * 不拋錯、不呼叫被檢測值之方法或存取器(只以typeof、原始值比較、原型與內建之內部槽存取器判定)；包裝物件(new Number(1)、new String('a')、new Boolean(true))一律無效；判定中拋錯(如Proxy之陷阱)視為無效。
 * 失敗訊息依V19為`invalid <name>: must be <種類描述>`，只含名稱與宣告之內容(界值、列舉值)，不含輸入值(V20)。
 * 現有isnum、cdbl、cbol、isbol之語意不因本函數改變；計算類函數之入口檢測請用本函數或isenum、iseint，不要用isnum、cdbl、cint、parseFloat、Number(v)直接轉。
 *
 * 【種類(kind)】
 * - 'N1' 廣義數字：有效數字(同isenum)轉為number；其他原始字串為標記字串(含''、'-'、'NP'、'Infinity'、'0x10')，原樣保留(keep為true，v為原字串，不去空白)；
 *   opt.markers宣告標記對應者，先去頭尾空白、區分大小寫比對，對中則v為對應之數字、keep為false；
 *   null、undefined、布林、NaN、±Infinity、BigInt、物件、陣列、包裝物件無效(`must be a number, numeric string or marker string`)；數值而不合opt.int或範圍者無效(描述同N2)。
 * - 'N2' 有效數字：同isenum(opt.int為true時同iseint，即安全整數)，v為去頭尾空白後Number(…)之值(-0原樣回傳)；標記字串無效。可以opt.min、max、gt、lt、use限定範圍。
 * - 'N3' 嚴格數字：只收有限之原始number(opt.int為true時須為安全整數)，數字字串無效；範圍同N2。
 * - 'B1' 布林：只收true、false。
 * - 'B2' 廣義布林：true、false，或去頭尾空白後為'true'、'false'之字串(須全小寫)，v轉為布林。
 * - 'B3' y/n旗標：只收'y'、'n'(全小寫)，v為原字串(不轉布林)。
 * - 'S1' 非空字串：長度大於0之原始字串(純空白亦有效)。
 * - 'S2' 字串：原始字串(可空)。
 * - 'S3' 列舉字串：opt.list所列字串之一(完全相同，不去空白、區分大小寫)；描述(`one of 'a', 'b'`)超過1000字元者為`one of the values in opt.list`。
 * - 'T1' 日期字串：'YYYY-MM-DD'且為真實存在之日期(年0000~9999)。
 * - 'T2' 時間字串：'YYYY-MM-DDTHH:mm:ss'，依opt.ms決定.SSS為不可有('none')、可有可無('opt'，預設)、必須('req')，依opt.tz決定時區(Z或±hh:mm)同上。
 * - 'F1' 函數：typeof為'function'。
 * - 'O1' 一般物件：同isPlainObj(原型為Object.prototype或null)，且非陣列、非包裝物件(原型被改為Object.prototype或null之陣列與包裝物件亦無效)。
 * - 'U1' 二進位：opt.type所宣告之型別('Uint8Array'、'ArrayBuffer'、'Blob'之一或其陣列；以內部槽判定，Node之Buffer屬Uint8Array)。
 *   已知限制：Node之Blob無內部槽，品牌檢查由執行環境讀取值之內部Symbol鍵。可偵測之Proxy(Node之util.types.isProxy)先判無效，不觸發其陷阱；
 *   以Blob.prototype為原型並複製該等內部Symbol屬性冒充之物件仍判為有效，且其該等屬性之getter會被執行；取不到util.types者(Node 20.16以前)Proxy不可偵測，'Blob'之判定對Proxy會觸發其get陷阱(結果無效、不拋錯)。瀏覽器依內部槽，無此情形。
 * 不收之種類：S4(識別字、路徑、網址依用途另有單一擁有者)、X(一律有效)、T3(用N2；時刻入口用N3)、A1~A3(資料陣列用chkValues)。
 *
 * 【數字類之範圍(N1之數值、N2、N3)】
 * - opt.int(布林)：須為整數(安全整數)。
 * - opt.min、opt.max(含端點)、opt.gt、opt.lt(不含端點)：有效數字(opt.int時須為有效整數，且不可給gt、lt)；opt.use：用途範圍，非整數同isenum之use('positive'、'nonnegative'、'timer'、'ratio'、'percent')，整數同iseint之use('safe'、'count'、'index'、'timer'、'port'等)；各項取交集。
 * - 種類描述：未限為'a valid number'(N3為'a finite number')或'an integer'；gt 0為'a positive number'；min 0為'a non-negative number'；整數min 1為'a positive integer'、min 0為'a non-negative integer'；兩端皆含者為'a number from A to B'或'an integer from A to B'；其餘如'a number > 0 and <= 1'。
 *
 * 【宣告錯誤】
 * kind不是上列代碼、opt不是一般物件、所用之鍵為存取器或值不合(如min非有效數字、範圍為空〔含gt為Number.MAX_VALUE、lt為-Number.MAX_VALUE等無有限數可滿足者〕、S3未給list、U1未給type、opt.markers之鍵有頭尾空白)時，不拋錯，回傳ok為false且msg以'chkValue: '為前綴(如'chkValue: invalid opt.min: must be a valid number')，不改用預設(宣告錯即無從判定)。
 * opt只讀所用種類之鍵之自有資料屬性，其他鍵忽略。name為非空原始字串者原樣用於訊息，其餘以'?'代替；name與訊息合計超過字串上限而無法組訊息者，msg為'chkValue: can not build the message'。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/chkValue.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入被檢測值
 * @param {String} kind 輸入種類代碼字串，可用'N1'、'N2'、'N3'、'B1'、'B2'、'B3'、'S1'、'S2'、'S3'、'T1'、'T2'、'F1'、'O1'、'U1'
 * @param {String} name 輸入參數名稱字串(用於訊息，如'dt'、'opt.width')，非空字串以外以'?'代替
 * @param {Object} [opt] 輸入種類宣告物件，預設未給
 * @param {Boolean} [opt.int=false] 輸入數字類是否須為整數(安全整數)布林值，預設false
 * @param {Number|String} [opt.min] 輸入數字類之下界(含)，預設未給
 * @param {Number|String} [opt.max] 輸入數字類之上界(含)，預設未給
 * @param {Number|String} [opt.gt] 輸入數字類之下界(不含，opt.int時不可給)，預設未給
 * @param {Number|String} [opt.lt] 輸入數字類之上界(不含，opt.int時不可給)，預設未給
 * @param {String} [opt.use] 輸入數字類之用途範圍字串，非整數同isenum、整數同iseint之use，預設未給
 * @param {Object} [opt.markers] 輸入N1之標記對應物件(標記字串→有效數字)，預設未給
 * @param {Array} [opt.list] 輸入S3之列舉字串陣列(非空)，S3必給
 * @param {String} [opt.ms='opt'] 輸入T2之毫秒部分，可用'none'、'opt'、'req'，預設'opt'
 * @param {String} [opt.tz='opt'] 輸入T2之時區部分，可用'none'、'opt'、'req'，預設'opt'
 * @param {String|Array} [opt.type] 輸入U1之型別字串或其陣列，可用'Uint8Array'、'ArrayBuffer'、'Blob'，U1必給
 * @returns {Object} 回傳結果物件{ ok, v, keep, msg }，有效時ok為true、v為轉換值、keep為是否為保留之標記字串、msg為''；無效時ok為false、v為undefined、keep為false、msg為訊息字串
 * @example
 *
 * console.log(chkValue(' 12 ', 'N2', 'dt'))
 * // => { ok: true, v: 12, keep: false, msg: '' }
 *
 * console.log(chkValue('0x10', 'N2', 'dt'))
 * // => { ok: false, v: undefined, keep: false, msg: 'invalid dt: must be a valid number' }
 *
 * console.log(chkValue(0, 'N2', 'dt', { gt: 0 }))
 * // => { ok: false, v: undefined, keep: false, msg: 'invalid dt: must be a positive number' }
 *
 * console.log(chkValue('8080', 'N2', 'port', { int: true, use: 'port' }))
 * // => { ok: true, v: 8080, keep: false, msg: '' }
 *
 * console.log(chkValue('NP', 'N1', 'LL'))
 * // => { ok: true, v: 'NP', keep: true, msg: '' }
 *
 * console.log(chkValue(' - ', 'N1', 'LL', { markers: { '-': 40 } }))
 * // => { ok: true, v: 40, keep: false, msg: '' }
 *
 * console.log(chkValue(null, 'N1', 'LL'))
 * // => { ok: false, v: undefined, keep: false, msg: 'invalid LL: must be a number, numeric string or marker string' }
 *
 * console.log(chkValue(' true ', 'B2', 'opt.debug'))
 * // => { ok: true, v: true, keep: false, msg: '' }
 *
 * console.log(chkValue('Y', 'B3', 'isActive'))
 * // => { ok: false, v: undefined, keep: false, msg: "invalid isActive: must be 'y' or 'n'" }
 *
 * console.log(chkValue('cubic', 'S3', 'mode', { list: ['linear', 'stairs'] }))
 * // => { ok: false, v: undefined, keep: false, msg: "invalid mode: must be one of 'linear', 'stairs'" }
 *
 * console.log(chkValue(new Number(1), 'N2', 'x'))
 * // => { ok: false, v: undefined, keep: false, msg: 'invalid x: must be a valid number' }
 *
 * console.log(chkValue(1, 'N2', 'x', { min: 'a' }))
 * // => { ok: false, v: undefined, keep: false, msg: 'chkValue: invalid opt.min: must be a valid number' }
 *
 */
function chkValue(v, kind, name, opt) {
    try {
        return judge(v, kind, name, opt)
    }
    catch (err) {
        //組訊息失敗(name與訊息合計超過字串上限之RangeError; 外審sol #05), 不拋錯
        return { ok: false, v: undefined, keep: false, msg: 'chkValue: can not build the message' }
    }
}


//judge, 宣告解析、判定與組訊息
function judge(v, kind, name, opt) {
    let d = kindDecl(kind, opt)
    if (d.err) {
        return { ok: false, v: undefined, keep: false, msg: `chkValue: ${d.err}` }
    }
    let st = { v: undefined, keep: false, desc: '' }
    if (kindJudge(v, kind, d, st)) {
        return { ok: true, v: st.v, keep: st.keep, msg: '' }
    }
    return { ok: false, v: undefined, keep: false, msg: `invalid ${nameOf(name)}: must be ${st.desc}` }
}


export default chkValue
