import get from 'lodash-es/get.js'
import diagIfAsked from './_diagIfAsked.mjs'
import realErrorToStr from './_realErrorToStr.mjs'
import isbol from './isbol.mjs'
import isobj from './isobj.mjs'
import isobj0 from './isobj0.mjs'
import isestr from './isestr.mjs'
import isarr from './isarr.mjs'
import isarr0 from './isarr0.mjs'
import isu8arr from './isu8arr.mjs'
import isu16arr from './isu16arr.mjs'
import isab from './isab.mjs'
import pickOpt from './_pickOpt.mjs'
import { typedArrayName } from './_slotKind.mjs'
//import treeObj from './treeObj.mjs'


//rawBuffer, JSON.stringify先呼叫Buffer之toJSON, 交給replacer之value已為{ type: 'Buffer', data }: 由其所在之物件取回原Buffer(只看描述子, 不重讀存取器), 不是此情形者為null
function rawBuffer(holder, key, value) {
    if (typeof value !== 'object' || value === null) {
        return null
    }
    let d = Object.getOwnPropertyDescriptor(holder, key)
    let raw = d === undefined ? undefined : d.value
    if (raw === value || !isu8arr(raw)) {
        return null
    }
    return value.type === 'Buffer' && Array.isArray(value.data) ? raw : null
}


/**
 * 物件資料轉字串與Uint8Array，物件內可含Uint8Array數據，適用於大檔。
 *
 * 通過JSON序列化物件內非Uint8Array數據成為字串，另分拆Uint8Array數據出來回傳，兩者間通過指標關聯，主要為避免序列化大型Uint8Array數據造成效能或記憶體不足問題
 *
 * 因以JSON.stringify序列化，下列型別會靜默失真且不會拋錯，須由呼叫端自行避免：NaN與Infinity轉為null；值為undefined、函數或Symbol者該鍵會消失(若為唯一鍵則results為'{}')；Map、Set、RegExp轉為{}；Date轉為ISO字串；稀疏陣列之空洞補為null；超出Number精度之大整數會失精。另Error物件(含子類別、DOMException、跨realm之Error)由本函數以toString轉為字串(toString為Object預設或不可呼叫者以Error.prototype.toString之語意得'名稱: 訊息'，其餘欄位不保留)；未繼承Error之物件(含恰帶字串name與message之資料類別或自訂錯誤類別)照一般物件序列化，保留其可列舉之自有欄位
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/obj2stru8arr.test.mjs Github}
 * @memberOf wsemi
 * @param {Object|Array} o 輸入物件或陣列資料
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.returnWithStateAndMsg=false] 輸入是否回傳含狀態與訊息物件布林值，若為true則回傳{ state, msg }物件，state為'success'或'error'，msg於success時為回傳結果、於error時為錯誤訊息字串(序列化失敗為固定訊息'invalid o: must be serializable to JSON'，不含原生錯誤之文字)，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入序列化失敗時是否輸出遮罩後之細節布林值(經getDiag之出口)，須為true才生效，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入序列化失敗時之診斷輸出函數，格式為(label, safe, detail)=>{}，給予時診斷交給它(label為'[wsemi obj2stru8arr] can not serialize')，同getDiag，預設null
 * @returns {Object} 回傳物件，results欄位儲存物件內非序列化文字，binarys欄位儲存各Uint8Array數據；二進位數據於results內以'[BlazeForUint8Array]::<i>'一類標記代表，應用字串若恰與標記格式完整相同則會被前置'[BlazeForPreventEscape]'跳脫，供解碼端還原時區分；輸入非物件非陣列、空物件空陣列或序列化失敗(如含BigInt、循環參照)時回傳{ results: '', binarys: [] }；若opt.returnWithStateAndMsg為true則回傳{ state, msg }物件
 * 失敗之辨識：預設模式於本函數所偵測之失敗(輸入無效或轉換失敗)時不拋錯而回傳{ results: '', binarys: [] }；須可靠辨識失敗時請設opt.returnWithStateAndMsg為true，以回傳之state === 'error'判定(只涵蓋本函數所偵測之失敗，msg為錯誤訊息)
 * @example
 *
 * let data = {
 *     a: 123,
 *     b: 45.67,
 *     c: 'l1-測試中文',
 *     d: {
 *         da: 123,
 *         db: 45.67,
 *         dc: 'l2-測試中文',
 *         dd: ['a', 'xyz', 321, 76.54],
 *         de: new Uint8Array([66, 97, 115]),
 *     },
 * }
 * let r = obj2stru8arr(data)
 * console.log(r)
 * // => {
 * //     results: '{"a":123,"b":45.67,"c":"l1-測試中文","d":{"da":123,"db":45.67,"dc":"l2-測試中文","dd":["a","xyz",321,76.54],"de":"[BlazeForUint8Array]::0"}}',
 * //     binarys: [ Uint8Array [ 66, 97, 115 ] ]
 * // }
 *
 * console.log(obj2stru8arr({ id: 1n }, { returnWithStateAndMsg: true }))
 * // => {
 * //     state: 'error',
 * //     msg: 'invalid o: must be serializable to JSON'
 * // }
 *
 */
function obj2stru8arr(o, opt = {}) {
    return toStru8arr(o, opt, false)
}


//toStru8arr, obj2stru8arr與obj2u8arr共用之單一實作: allKinds為true者(obj2u8arr)其餘型別陣列、DataView與Buffer亦分離為二進位, 於results內同以Uint8Array之標記代表, 其種類記於結果之kinds(與binarys逐項對應, ''為標記本身所代表之種類)
function toStru8arr(o, opt, allKinds) {

    //opt, 取快照: 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯(C1/K3: 無法轉型回預設值, 不拋錯)
    let optSnap = pickOpt(opt, ['returnWithStateAndMsg'], [])

    //returnWithStateAndMsg
    let returnWithStateAndMsg = get(optSnap, 'returnWithStateAndMsg', null)
    if (!isbol(returnWithStateAndMsg)) {
        returnWithStateAndMsg = false
    }

    //retEmpty, 失敗時之空回傳值
    let retEmpty = () => {
        return {
            results: '',
            binarys: []
        }
    }

    //retError
    let retError = (msg) => {
        if (returnWithStateAndMsg) {
            return {
                state: 'error',
                msg,
            }
        }
        else {
            return retEmpty()
        }
    }

    //check, 物件與陣列皆支援(obj2u8arr之輸入契約為物件或陣列, 解碼端stru8arr2obj亦原就能還原陣列)
    if (!isobj(o) && !isarr(o)) {
        return retError('invalid o: must be an object or an array')
    }
    if (isobj0(o) || isarr0(o)) {
        return retError('invalid o: must not be an empty object or an empty array')
    }

    //reNeedEsc, 應用字串若與標記格式完整相同(或已是跳脫過之外觀), 須前置跳脫記號, 否則解碼端會誤判為二進位參照; 允許重複跳脫故以*涵蓋多層
    let tagEsc = '[BlazeForPreventEscape]'
    let reNeedEsc = /^(?:\[BlazeForPreventEscape\])*\[BlazeFor(?:Uint8Array|Uint16Array|ArrayBuffer)\]::\d+$/

    let r = ''
    let bs = []
    let kinds = []
    try {

        //分離u8a或u16a或ab出來
        let i = -1
        r = JSON.stringify(o, function(key, value) {
            if (allKinds) {
                let b = ArrayBuffer.isView(value) ? value : rawBuffer(this, key, value)
                let kind = b === null ? '' : (b !== value ? 'Buffer' : (typedArrayName(b) || 'DataView'))
                if (kind !== '' && kind !== 'Uint8Array' && kind !== 'Uint16Array') {
                    i += 1
                    bs.push(b)
                    kinds[i] = kind
                    return `[BlazeForUint8Array]::${i}`
                }
            }
            //console.log(key, value)
            if (isu8arr(value)) {
                i += 1
                let id = `[BlazeForUint8Array]::${i}`
                bs.push(value)
                return id
            }
            else if (isu16arr(value)) {
                i += 1
                let id = `[BlazeForUint16Array]::${i}`
                bs.push(value)
                return id
            }
            else if (isab(value)) {
                i += 1
                let id = `[BlazeForArrayBuffer]::${i}`
                bs.push(value)
                return id
            }
            //真Error(含子類別、DOMException、跨realm之Error、Error之Proxy)轉字串, 其餘(含恰帶字串name與message之一般資料類別)照一般物件序列化
            //  toString為Object預設者或無可呼叫之toString者(如以null為原型)以Error.prototype.toString之語意('名稱: 訊息'), 見_realErrorToStr
            value = realErrorToStr(value)

            //跳脫, 以首字元'['(charCode 91)快篩, 避免對每個字串都跑regex
            if (isestr(value) && value.charCodeAt(0) === 91 && reNeedEsc.test(value)) {
                return tagEsc + value
            }

            return value
        })

        // //treeObj, 分離u8a或u16a出來
        // let i = -1
        // let t = treeObj(o, function(key, value) {
        //     //console.log(key, value)
        //     if (isu8arr(value)) {
        //         i += 1
        //         let id = `[BlazeForUint8Array]::${i}`
        //         bs.push(value)
        //         return id
        //     }
        //     else if (isu16arr(value)) {
        //         i += 1
        //         let id = `[BlazeForUint16Array]::${i}`
        //         bs.push(value)
        //         return id
        //     }
        //     return value
        // })

        // //stringify
        // r = JSON.stringify(t)

    }
    catch (err) {
        //JSON.stringify拋錯(如含BigInt、循環參照)時, bs可能已被推入部份數據, 故一律回乾淨之空值
        //try內會執行呼叫端之toJSON、getter與Proxy陷阱, 可拋出任意值(含null、無原型物件); 原生訊息帶輸入內容(循環參照之構造器名與屬性名、toJSON所拋之文字), 故回固定訊息(V19、V20), 細節經opt之診斷出口(預設靜默)
        diagIfAsked(opt, '[wsemi obj2stru8arr] can not serialize', err)
        return retError('invalid o: must be serializable to JSON')
    }

    if (returnWithStateAndMsg) {
        return {
            state: 'success',
            msg: {
                results: r,
                binarys: bs,
                ...(allKinds ? { kinds } : {}),
            },
        }
    }
    else {
        return {
            results: r,
            binarys: bs
        }
    }
}


export { toStru8arr }
export default obj2stru8arr
