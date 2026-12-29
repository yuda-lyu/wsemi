import get from 'lodash-es/get.js'
import diagIfAsked from './_diagIfAsked.mjs'
import isbol from './isbol.mjs'
import isu8arr from './isu8arr.mjs'
import getBufferSize from './getBufferSize.mjs'
import bufReadDbl from './bufReadDbl.mjs'
import u8arr2str from './u8arr2str.mjs'
import stru8arr2obj from './stru8arr2obj.mjs'
import pickOpt from './_pickOpt.mjs'
import readMaxNodes, { MSG_MAX_NODES } from './_readMaxNodes.mjs'
import isJsonNodesOver from './_isJsonNodesOver.mjs'


//MSG_OVER_NODES, 元素數超過opt.maxNodes之訊息(不帶輸入值)
let MSG_OVER_NODES = 'invalid u8a: must not have more than opt.maxNodes elements'


//KINDS, 分塊資訊以'種類:長度'表示之種類(obj2u8arr於Uint8Array、Uint16Array、ArrayBuffer之外者), 值為每元素之位元組數
let KINDS = {
    Int8Array: 1,
    Uint8ClampedArray: 1,
    Int16Array: 2,
    Int32Array: 4,
    Uint32Array: 4,
    Float16Array: 2,
    Float32Array: 4,
    Float64Array: 8,
    BigInt64Array: 8,
    BigUint64Array: 8,
    DataView: 1,
    Buffer: 1,
}


//reKind, 分塊資訊之'種類:長度', 長度之位數有上限故必為安全整數
let reKind = /^([A-Za-z][A-Za-z0-9]{0,31}):(0|[1-9][0-9]{0,14})$/


//splitPks, 取出分塊資訊inds內之種類: 首項(主區塊)與非'種類:長度'格式者原樣留給checkPks判定; inds為本函數自行解析所得, 故就地改為長度而不另建同長之陣列(項數取自封包, 不可信); 回傳各項之種類
function splitPks(inds) {
    let kinds = []
    if (!Array.isArray(inds)) {
        return kinds
    }
    for (let k = 1; k < inds.length; k++) {
        let m = typeof inds[k] === 'string' ? reKind.exec(inds[k]) : null
        if (m !== null) {
            kinds[k] = m[1]
            inds[k] = Number(m[2])
        }
    }
    return kinds
}


//checkKinds, 檢查各分塊之種類, 回傳[代碼, 不符原因], 符合則為null: 種類不識得(較新版本所產生)或執行環境沒有該種類者為E_KIND, 長度不是元素大小之倍數者為封包損毀
function checkKinds(lens, kinds) {
    for (let k = 1; k < lens.length; k++) {
        let kind = kinds[k]
        if (kind === undefined) {
            continue
        }
        if (!Object.prototype.hasOwnProperty.call(KINDS, kind) || (kind !== 'Buffer' && typeof globalThis[kind] !== 'function')) {
            return ['E_KIND', 'must not have binary chunks of a kind not supported here']
        }
        if (lens[k] % KINDS[kind] !== 0) {
            return ['E_PACKET', 'must have binary chunks whose length fits their kind']
        }
    }
    return null
}


//restoreKind, 由分塊之位元組還原為原種類; 視圖要求byteOffset對齊且長度相符, 分塊未獨占其緩衝區者(輸入為Buffer時, 其slice共用記憶體)複製一份
function restoreKind(kind, b) {
    let u = (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength) ? b : new Uint8Array(b)
    if (kind === 'Buffer') {
        let B = globalThis.Buffer
        return typeof B === 'function' && typeof B.from === 'function' ? B.from(u.buffer) : u
    }
    return new globalThis[kind](u.buffer)
}


//checkLenHead, 檢查封包標頭記載之分塊資訊區長度, 回傳不符原因字串, 符合則回傳空字串
//取自封包標頭(網路/檔案來源, 不可信), 須為非負整數且不逾封包資料區之位元組數: 小數與負數經slice被靜默截斷或自尾端算而得同一分割(非正規編碼), NaN與Infinity亦然
function checkLenHead(lenHead, size) {
    if (!Number.isInteger(lenHead) || lenHead < 0 || lenHead > size) {
        return 'must have a head length that is a non-negative integer not exceeding the packet'
    }
    return ''
}


//checkPks, 檢查分塊資訊, 回傳不符原因字串, 全符合則回傳空字串
//分塊資訊取自封包標頭(網路/檔案來源, 不可信), 須在迭代與配置記憶體前驗證(R-OBJ-ITER-01規則6), 否則偽造{"length":N}會使迭代依N次並逐次配置Uint8Array
//  1. 須為真陣列(Array.isArray), 帶length鍵之物件或字串等不得依其length迭代
//  2. 各項須為非負有限整數(Number.isInteger擋小數、字串、null、Infinity等, 1e999經JSON.parse為Infinity)
//  3. 累計總量不得逾各分塊區(封包標頭之後)之位元組數, 邊累加邊比對, 超過即停止
//  4. 分塊數量須與主區塊可容納之二進位標記數相符(見下)
function checkPks(inds, size) {
    if (!Array.isArray(inds)) {
        return 'must have chunk info that is an array'
    }
    for (let k = 0; k < inds.length; k++) {
        let n = inds[k]
        if (!Number.isInteger(n) || n < 0) {
            return 'must have chunk info whose every item is a non-negative finite integer'
        }
    }
    let sum = 0
    for (let k = 0; k < inds.length; k++) {
        sum += inds[k]
        if (sum > size) {
            return 'must have chunk info whose total length does not exceed the packet'
        }
    }
    //  4. 分塊數量: 首個分塊為主區塊(results文字), 其後每個分塊在主區塊內必有一個二進位標記字串(JSON字串形式至少25位元組, 如"[BlazeForUint8Array]::0"),
    //     故分塊數(扣除主區塊)乘25不得逾主區塊長度; 否則大量零長度或1位元組分塊(標頭每項約2位元組)會各配置一個Uint8Array而放大配置量(約為封包位元組數之百倍堆積)
    if (inds.length > 1 && (inds.length - 1) * 25 > inds[0]) {
        return 'must not have too many chunks for the main block'
    }
    return ''
}


//sliceU8arr, 依各分塊長度切出各分塊, inds須已通過checkPks
function sliceU8arr(u8a, inds) {
    let i = 0
    let j = 0
    let r = []
    for (let k = 0; k < inds.length; k++) {
        j = i + inds[k]
        let t = u8a.slice(i, j)
        i = j
        r.push(t)
    }
    return r
}


/**
 * Uint8Array轉物件或陣列資料
 *
 * 失敗之種類由結果物件之code分辨(opt.returnWithStateAndMsg為true時；不可列舉之屬性，故JSON.stringify與深度比較不含此鍵)：
 * - 'E_ARG': u8a不是Uint8Array，或opt.maxNodes給了而無效
 * - 'E_MAX_NODES': 元素數超過opt.maxNodes，同一封包重試必得同一結果
 * - 'E_KIND': 封包內有本版本不識得或執行環境沒有之二進位種類(由較新版本之obj2u8arr產生，或如執行環境沒有Float16Array)，須更新本端
 * - 'E_PACKET': 封包損毀或不是obj2u8arr所產生
 * - 'E_READ': 讀取u8a拋錯(如緩衝區已分離)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/u8arr2obj.test.mjs Github}
 * @memberOf wsemi
 * @param {Uint8Array} u8a 輸入Uint8Array
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.returnWithStateAndMsg=false] 輸入是否回傳含狀態與訊息物件布林值，若為true則回傳{ state, msg }物件，state為'success'或'error'，msg於success時為回傳結果、於error時為錯誤訊息字串(另帶不可列舉之code，見上)，預設false
 * @param {Integer} [opt.maxNodes=null] 輸入封包內元素數之上限正整數(數字字串亦可)，預設null為不限制。元素數為主區塊(去除二進位段之JSON文字)中字串以外之「{」「[」「,」之個數，字串內容與二進位段不計，分塊資訊亦先以此上限檢查(多容許主區塊自己之1個長度，主區塊未超過者不因此失敗)；超過者於解析之前即失敗，訊息為'invalid u8a: must not have more than opt.maxNodes elements'。收取遠端封包者請給予：只限制位元組數時，內容為大量極小元素之封包解析後之記憶體可為封包之數十倍。給了而無效(0、負數、小數、NaN、Infinity、非數字字串、布林、物件等)或讀取拋錯時亦失敗，訊息為'invalid opt.maxNodes: must be a positive integer'，不會當成不限制；無從得知有無此鍵之opt(已撤銷之Proxy、getOwnPropertyDescriptor陷阱拋錯等)視為未給
 * @param {Boolean} [opt.logDetail=false] 輸入讀取呼叫端之值或轉換失敗時是否輸出遮罩後之細節布林值(經getDiag之出口)，須為true才生效，狀態模式之msg為固定詞彙(不含呼叫端所拋出之文字)，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入讀取呼叫端之值或轉換失敗時之診斷輸出函數，格式為(label, safe, detail)=>{}，給予時診斷交給它(label為'[wsemi u8arr2obj] can not read'，同getDiag)，預設null
 * @returns {Object|Array} 回傳物件或陣列資料，其內二進位數據依所記之原種類還原，全部型別陣列、DataView、ArrayBuffer與Buffer皆原種類原數值返回(Buffer於沒有Buffer之環境為Uint8Array)；輸入非Uint8Array、封包損毀、opt.maxNodes無效或元素數超過之時回傳空物件，封包標頭記載之分塊資訊區長度非非負整數或逾封包資料區長度(含封包短於8位元組)、分塊資訊非真陣列、含非負有限整數與'種類:長度'以外之項、總量逾封包長度、或分塊數量逾主區塊可容納之二進位標記數(每個分塊在主區塊內至少有一個25位元組之標記)亦視為損毀(msg為'invalid u8a: must <原因>')；同一二進位索引被引用多次亦視為損毀；若opt.returnWithStateAndMsg為true則回傳{ state, msg }物件
 * 失敗之辨識：預設模式於本函數所偵測之失敗(輸入無效或轉換失敗)時不拋錯而回傳空物件{}，而空物件{}亦為合法輸入之結果(如u8arr2obj(obj2u8arr({ a: undefined }))，值為undefined之欄位於序列化時省略)，故不可由回傳值判斷成敗；須辨識失敗時請設opt.returnWithStateAndMsg為true，以回傳之state === 'error'判定(只涵蓋本函數所偵測之失敗，msg為錯誤訊息)
 * @example
 *
 * let u8a = new Uint8Array([
 *     64, 24, 0, 0, 0, 0, 0, 0, 91, 54, 54, 44,
 *     51, 93, 123, 34, 97, 34, 58, 91, 49, 50, 51, 44,
 *     52, 53, 46, 54, 55, 44, 34, 116, 101, 115, 116, 228,
 *     184, 173, 230, 150, 135, 34, 93, 44, 34, 98, 34, 58,
 *     123, 34, 99, 34, 58, 34, 91, 66, 108, 97, 122, 101,
 *     70, 111, 114, 85, 105, 110, 116, 56, 65, 114, 114, 97,
 *     121, 93, 58, 58, 48, 34, 125, 125, 66, 97, 115
 * ])
 * let data = u8arr2obj(u8a)
 * console.log(data)
 * // => { a: [ 123, 45.67, 'test中文' ], b: { c: Uint8Array [ 66, 97, 115 ] } }
 *
 * console.log(u8arr2obj(new Uint8Array([1, 2, 3]), { returnWithStateAndMsg: true }))
 * // => {
 * //     state: 'error',
 * //     msg: 'invalid u8a: must have a head length that is a non-negative integer not exceeding the packet'
 * // }
 *
 * console.log(u8arr2obj(u8a, { returnWithStateAndMsg: true, maxNodes: 5 }))
 * // => { state: 'error', msg: 'invalid u8a: must not have more than opt.maxNodes elements' }
 * console.log(u8arr2obj(u8a, { returnWithStateAndMsg: true, maxNodes: 5 }).code)
 * // => 'E_MAX_NODES'
 *
 */
function u8arr2obj(u8a, opt = {}) {
    let data = {}

    //opt, 取快照: 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯(C1/K3: 無法轉型回預設值, 不拋錯)
    let optSnap = pickOpt(opt, ['returnWithStateAndMsg'], [])

    //returnWithStateAndMsg
    let returnWithStateAndMsg = get(optSnap, 'returnWithStateAndMsg', null)
    if (!isbol(returnWithStateAndMsg)) {
        returnWithStateAndMsg = false
    }

    //retError, code為失敗種類之固定代碼, 不可列舉(既有之深度比較與序列化不變)
    let retError = (code, msg) => {
        if (returnWithStateAndMsg) {
            return Object.defineProperty({
                state: 'error',
                msg,
            }, 'code', { value: code, enumerable: false, writable: true, configurable: true })
        }
        else {
            return {}
        }
    }

    //check
    if (!isu8arr(u8a)) {
        return retError('E_ARG', 'invalid u8a: must be a Uint8Array')
    }

    //maxNodes, null為不限制
    let maxNodes = readMaxNodes(opt)
    if (maxNodes === 0) {
        return retError('E_ARG', MSG_MAX_NODES)
    }

    try {

        //bHead, bOthers
        let ibHead = 8 //預設用開頭8 bytes來儲存分塊資訊區之長度
        let bHead = u8a.slice(0, ibHead) //分塊資訊區長度之二進位數據(Uint8Array)
        let bOthers = u8a.slice(ibHead, getBufferSize(u8a)) //其他之二進位數據(Uint8Array)

        //lenHead
        let lenHead = bufReadDbl(bHead) //讀取分塊資訊區長度
        let errHead = checkLenHead(lenHead, getBufferSize(bOthers)) //來自封包(不可信), 須先驗證才可用於切分
        if (errHead !== '') {
            return retError('E_PACKET', `invalid u8a: ${errHead}`)
        }
        let bvPks = bOthers.slice(0, lenHead) //分塊資訊區之二進位數據(Uint8Array)
        let bbPks = bOthers.slice(lenHead, getBufferSize(bOthers)) //各分塊區之二進位數據(Uint8Array)

        //check, 元素數上限, 先於解析分塊資訊; 分塊資訊除各二進位段之長度外另有主區塊之長度, 故多容許1個: k個二進位段於主區塊至少計k, 主區塊未超過者不因分塊資訊而失敗
        if (maxNodes !== null && isJsonNodesOver(bvPks, maxNodes + 1)) {
            return retError('E_MAX_NODES', MSG_OVER_NODES)
        }

        //vPks, 內部各轉換函數一律以returnWithStateAndMsg取狀態, 逐一判識後才把結果交給下一步, 錯誤訊息前置來源函數名以利分辨是哪一步出錯
        let rcvPks = u8arr2str(bvPks, { returnWithStateAndMsg: true }) //取得分塊資訊區二進位數據(Uint8Array)內文字
        if (rcvPks.state === 'error') {
            return retError('E_PACKET', `u8arr2str: ${rcvPks.msg}`)
        }
        let cvPks = rcvPks.msg
        let vPks = null
        try {
            vPks = JSON.parse(cvPks) //算得分塊資訊, 應為陣列, 各元素代表各分塊長度, 但來自封包不可信, 須經checkPks驗證
        }
        catch (err) {
            return retError('E_PACKET', 'invalid u8a: must have chunk info that is a valid JSON text') //SyntaxError之訊息帶封包標頭文字(V20), 改為固定訊息
        }

        //check vPks, 須先驗證才可迭代, 不依其內容配置記憶體
        let kinds = splitPks(vPks)
        let errPks = checkPks(vPks, getBufferSize(bbPks))
        if (errPks !== '') {
            return retError('E_PACKET', `invalid u8a: ${errPks}`)
        }
        let errKinds = checkKinds(vPks, kinds)
        if (errKinds !== null) {
            return retError(errKinds[0], `invalid u8a: ${errKinds[1]}`)
        }

        //bPks
        let bPks = sliceU8arr(bbPks, vPks) //依照各分塊長度切出分各分塊之二進位數據(Uint8Array)

        //results, to sb.results
        let bMain = bPks.shift() //bPks[0], 第1區塊為無Uint8Array序列化字串之二進位數據(Uint8Array)

        //check, 元素數上限, 先於解碼與解析主區塊; 分塊資訊為空陣列者無主區塊, 由u8arr2str回報
        if (maxNodes !== null && bMain !== undefined && isJsonNodesOver(bMain, maxNodes)) {
            return retError('E_MAX_NODES', MSG_OVER_NODES)
        }

        let rresults = u8arr2str(bMain, { returnWithStateAndMsg: true }) //取得無Uint8Array序列化字串
        if (rresults.state === 'error') {
            return retError('E_PACKET', `u8arr2str: ${rresults.msg}`)
        }
        let results = rresults.msg

        //binarys , to sb.binarys
        //others, 其他塊皆為Uint8Array之二進位數據(Uint8Array); 分塊資訊記有種類者於此還原, 其於results內之標記為Uint8Array者, stru8arr2obj原樣取用
        let binarys = bPks.map((b, k) => (kinds[k + 1] === undefined ? b : restoreKind(kinds[k + 1], b)))

        //data
        let r = stru8arr2obj({ results, binarys }, { returnWithStateAndMsg: true }) //反序列化數據, 由無Uint8Array序列化字串與Uint8Array之二進位數據算得原本資料
        if (r.state === 'error') {
            return retError('E_PACKET', `stru8arr2obj: ${r.msg}`)
        }
        data = r.msg

    }
    catch (err) {
        //try內會讀呼叫端之Uint8Array(偽造標籤之物件、覆寫slice者等)可拋出任意值(含其文字); 訊息為固定詞彙(V19、V20), 細節經opt之診斷出口(預設靜默)
        diagIfAsked(opt, '[wsemi u8arr2obj] can not read', err)
        return retError('E_READ', 'invalid u8a: must be readable binary')
    }

    if (returnWithStateAndMsg) {
        return {
            state: 'success',
            msg: data,
        }
    }
    else {
        return data
    }
}


export default u8arr2obj
