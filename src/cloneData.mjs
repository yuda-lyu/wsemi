import cloneDeepWith from 'lodash-es/cloneDeepWith.js'
import getTag from 'lodash-es/_getTag.js' //cloneDeepWith內部所用之標籤判定, 用以得知它將以何種類處理
import getOptReader from './_getOptReaderBase.mjs'
import plainKind from './_plainKind.mjs'
import { isArrayBuffer, typedArrayName } from './_slotKind.mjs'


//getterOf, 取C.prototype上key之內建存取器(載入時取得, 其後物件自己之同名屬性不影響讀取), 執行環境無該內建者(未隔離之網頁無SharedArrayBuffer)為null
let getterOf = (proto, key) => {
    try {
        return Object.getOwnPropertyDescriptor(proto(), key).get
    }
    catch (err) {
        return null
    }
}
let abLen = /*#__PURE__*/getterOf(() => ArrayBuffer.prototype, 'byteLength')
let sabLen = /*#__PURE__*/getterOf(() => globalThis.SharedArrayBuffer.prototype, 'byteLength')

//ta、dv, 型別陣列與DataView之緩衝區、起點與長度(位元組)之內建存取器
let taProto = () => Object.getPrototypeOf(Uint8Array.prototype)
let ta = /*#__PURE__*/['buffer', 'byteOffset', 'byteLength'].map((k) => getterOf(taProto, k))
let dv = /*#__PURE__*/['buffer', 'byteOffset', 'byteLength'].map((k) => getterOf(() => DataView.prototype, k))


//isShared, 是否為SharedArrayBuffer(以內部槽判定)
function isShared(v) {
    try {
        sabLen.call(v)
        return true
    }
    catch (err) {
        return false
    }
}


//isBuf, 是否為ArrayBuffer或SharedArrayBuffer: 先看有無byteLength(含繼承), 沒有者不進入以拋錯分辨之內部槽判定(逐一物件皆拋錯者, 大量小物件之複製會慢約十倍); 讀取拋錯者為否, 交由cloneDeepWith處理
function isBuf(v) {
    try {
        return 'byteLength' in v && (isArrayBuffer(v) || isShared(v))
    }
    catch (err) {
        return false
    }
}


//likeProto, 使r之原型同v(他領域之值、子類別、Buffer)後回傳r
function likeProto(r, v) {
    let proto = Object.getPrototypeOf(v)
    if (Object.getPrototypeOf(r) !== proto) {
        Object.setPrototypeOf(r, proto)
    }
    return r
}


//cutBuf, 取出緩衝區b自from起n個位元組為新之同類緩衝區(固定長度): 以內建建構子配置後寫入, 不呼叫b自己之方法(slice可被改寫, 且子類別之Symbol.species會改變所得之類別)
//  未隔離之網頁沒有全域之SharedArrayBuffer(WebAssembly仍可給出該類緩衝區), 其建構子取自b之原型; n為0者不寫入: 已分離之ArrayBuffer不能建立其上之型別陣列
function cutBuf(b, from, n) {
    let isAb = isArrayBuffer(b)
    let C = isAb ? ArrayBuffer : (globalThis.SharedArrayBuffer || Object.getPrototypeOf(b).constructor)
    let r = new C(n)
    if (n > 0) {
        new Uint8Array(r).set(new Uint8Array(b, from, n))
    }
    return likeProto(r, b)
}


//copyView, 複製型別陣列(含Buffer)或DataView: 只複製其所指之區段, 種類依內部槽而原型同原物件(Buffer仍為Buffer, 不需取用全域之Buffer)
function copyView(v) {
    let name = typedArrayName(v) //DataView為''
    let at
    try {
        at = (name === '' ? dv : ta).map((g) => g.call(v))
    }
    catch (err) {
        return v //緩衝區已分離或縮小至不足之DataView, 讀取即拋錯而無從複製(型別陣列者為0)
    }
    let C = name === '' ? DataView : globalThis[name]
    return likeProto(new C(cutBuf(...at)), v)
}


//brands, 內部標籤 -> 以內部槽確認該種類之函數(非該種類者拋錯或回false); cloneDeepWith依標籤選擇複製方式之內建種類(位元組值另行複製, 不在此列)
let brands = {
    '[object Array]': (v) => Array.isArray(v),
    '[object Map]': /*#__PURE__*/getterOf(() => Map.prototype, 'size'),
    '[object Set]': /*#__PURE__*/getterOf(() => Set.prototype, 'size'),
    '[object Date]': Date.prototype.getTime,
    '[object RegExp]': /*#__PURE__*/getterOf(() => RegExp.prototype, 'source'),
    '[object Boolean]': Boolean.prototype.valueOf,
    '[object Number]': Number.prototype.valueOf,
    '[object String]': String.prototype.valueOf,
    '[object Symbol]': Symbol.prototype.valueOf,
}


//isBrand, 物件v是否確為標籤tag之內建種類
function isBrand(v, tag) {
    try {
        return tag === '[object Array]' ? Array.isArray(v) : (brands[tag].call(v), true)
    }
    catch (err) {
        return false
    }
}


//reByteTag, 位元組值之標籤
let reByteTag = /^\[object (?:ArrayBuffer|DataView|[A-Za-z0-9]+Array)\]$/


//isForged, cloneDeepWith是否會把v誤認為另一種內建種類: 以存取器自訂標籤者, cloneDeepWith無從暫時移除其標籤, 依標籤處理而拋錯或得到空物件
function isForged(v) {
    if (!(Symbol.toStringTag in v)) {
        return false
    }
    let tag = getTag(v)
    if (Object.prototype.hasOwnProperty.call(brands, tag)) {
        return !isBrand(v, tag)
    }
    return reByteTag.test(tag) //真正之位元組值已先行複製
}


//isBuiltin, 是否為內建容器或包裝物件本身(非其子類別之實例, 含他執行環境者): 內部槽符合, 且原型鏈恰為該種類之原型與Object.prototype兩層
function isBuiltin(v) {
    let p = Object.getPrototypeOf(v)
    let pp = p === null ? null : Object.getPrototypeOf(p)
    if (pp === null || Object.getPrototypeOf(pp) !== null) {
        return false
    }
    //先核對標籤所示之種類: 不合之種類須試到拋錯才得知, 逐一試則每個值約多6微秒; 標籤可自訂, 故其結果仍以內部槽為準, 不符者再逐一核對
    let tag = Object.prototype.toString.call(v)
    return (Object.prototype.hasOwnProperty.call(brands, tag) && isBrand(v, tag)) || Object.keys(brands).some((k) => isBrand(v, k))
}


/**
 * 深複製資料，供交出內部所存之值或保留輸入之快照
 *
 * 循環與共用之參照、Map、Set、Date、類別實例之原型、Symbol鍵等皆同lodash之cloneDeep，另有兩點不同:
 * 1. 位元組值(Buffer、全部型別陣列、DataView、ArrayBuffer、SharedArrayBuffer)整塊複製而不與原物件共用記憶體。lodash於有Buffer之環境(如打包後之CommonJS)以buffer.slice()複製，得到的是同一塊記憶體，修改複本即改到原資料
 * 2. 無法複製者(函數、Error、URL、Blob、Promise、WeakMap、緩衝區已分離之DataView等)不論在最外層或內層皆交回原物件。lodash只於內層交回原物件，於最外層則函數得到只帶其自有可列舉屬性之一般物件，其餘(Error等)得到空物件
 *
 * 下列不複製，故複本並非與原資料毫無關聯:
 * - 上列第2點之各種值: 複本內者即原物件，修改其屬性會影響原資料
 * - Map之鍵: 同cloneDeep，為原物件(值則複製)
 * - 位元組值上另外加掛之屬性(含子類別之實例欄位): 不複製而遺失。要得知有無須列舉全部索引鍵，1 MB約需50毫秒以上，而複製本身不到1毫秒
 * - 以存取器自訂Symbol.toStringTag之物件(如類別內之get [Symbol.toStringTag])，不論在最外層或內層: 標籤為'Object'或'Arguments'者照常複製，其餘交回原物件
 *
 * 下列會複製，但複本不可用:
 * - 握有原生資源之類別實例(如原生模組所建之資料庫、串流、圖片物件，與以#私有欄位存放狀態之類別實例): 複本只有同原型與相同之自有屬性，沒有內部槽、私有欄位與原生資源，呼叫其方法即拋錯。資料內可能含此類實例者給opt.keepInstance為true，一律交回原物件
 *
 * 緩衝區已分離之型別陣列與ArrayBuffer，其長度為0，複本為長度0之同類值而不拋錯。他執行環境(vm、iframe)之值，複本保留其原型(仍屬該執行環境)；無原型之物件(Object.create(null))，複本為一般物件。
 *
 * 指向緩衝區一部分之型別陣列只複製該部分，複本之byteOffset為0；同一個位元組值出現多次者共用同一份複本，但指向同一緩衝區之不同檢視各自複製而不再共用；可改變長度之緩衝區(resizable、growable)，其複本為固定長度。
 * 執行環境不提供SharedArrayBuffer者(未隔離之網頁)，WebAssembly共用記憶體之緩衝區本身無從認出而交回原物件，指向其上之型別陣列照常複製。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/cloneData.test.mjs Github}
 * @memberOf wsemi
 * @param {*} data 輸入任意資料
 * @param {Object} [opt={}] 輸入設定物件，非一般物件者(如直接交給陣列之map時所收到之索引)視為未給，預設{}
 * @param {Boolean} [opt.keepInstance=false] 輸入是否不複製類別實例而交回原物件布林值，恰為true才生效：為true時只複製一般物件、陣列、Map、Set、Date、RegExp、原始值之包裝物件與位元組值，其餘物件(類別實例，含Map等之子類別)不論在最外層或內層皆交回原物件，其內容不再走訪，預設false
 * @returns {*} 回傳複製後之資料，原始值與無法複製者為輸入值本身
 * @example
 *
 * let o = { a: [1, { b: 2 }], u: new Uint8Array([1, 2, 3]) }
 * let r = cloneData(o)
 * r.a[1].b = 9
 * r.u[0] = 9
 * console.log(o.a[1].b, o.u[0])
 * // => 2 1
 * console.log(r)
 * // => { a: [ 1, { b: 9 } ], u: Uint8Array(3) [ 9, 2, 3 ] }
 *
 * let err = new Error('failed')
 * console.log(cloneData(err) === err, cloneData({ err }).err === err)
 * // => true true
 *
 * class Db {
 *     #open = true
 *     isOpen() {
 *         return this.#open
 *     }
 * }
 * let conn = { name: 'a', db: new Db() }
 * let c = cloneData(conn, { keepInstance: true })
 * console.log(c === conn, c.db === conn.db, c.db.isOpen())
 * // => false true true
 *
 * let k = { id: 1 }
 * console.log([...cloneData(new Map([[k, { n: 1 }]])).keys()][0] === k)
 * // => true
 *
 */
function cloneData(data, opt) {

    //keepInstance, 有給物件才讀取(本函數常於大量資料逐一呼叫)
    let keepInstance = false
    if (typeof opt === 'object' && opt !== null) {
        let rd = getOptReader('wsemi cloneData', opt, { keys: ['keepInstance'] })
        keepInstance = rd('keepInstance', false, (x) => typeof x === 'boolean', 'a boolean', 'false')
    }

    let seen = new Map() //已複製之位元組值, 使同一物件出現多次者對應同一份複本
    let customize = (x) => {
        if (typeof x !== 'object' || x === null) {
            return undefined //交由cloneDeepWith處理
        }
        let isView = ArrayBuffer.isView(x)
        if (!isView && !isBuf(x)) {
            if (isForged(x) || (keepInstance && plainKind(x) === 'other' && !isBuiltin(x))) {
                return x
            }
            return undefined
        }
        let r = seen.get(x)
        if (r === undefined) {
            r = isView ? copyView(x) : cutBuf(x, 0, (isArrayBuffer(x) ? abLen : sabLen).call(x))
            seen.set(x, r)
        }
        return r
    }
    return cloneDeepWith({ v: data }, customize).v //包一層: 於物件內之無法複製者, lodash交回原物件
}


export { isBuf }
export default cloneData
