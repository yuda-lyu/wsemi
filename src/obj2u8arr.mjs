import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import diagIfAsked from './_diagIfAsked.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import isbol from './isbol.mjs'
import isarr1 from './isarr1.mjs'
import isab from './isab.mjs'
import iseobj from './iseobj.mjs'
import getBufferSize from './getBufferSize.mjs'
import { toStru8arr } from './obj2stru8arr.mjs'
import str2u8arr from './str2u8arr.mjs'
import bufWriteDbl from './bufWriteDbl.mjs'
import pickOpt from './_pickOpt.mjs'


//toU8arrView, 取得逐位元組之Uint8Array視圖
//注意不可用new Uint8Array(typedArray), 那是「逐元素」轉換, 每個元素會被截斷為uint8; 對Uint8Array兩者恰好相同, 對Uint16Array則會遺失高位元組(如Uint16Array([300])得[44]而非[44,1])
function toU8arrView(b) {
    if (isab(b)) {
        return new Uint8Array(b) //ArrayBuffer本身即位元組來源, 此處為位元組視圖非逐元素轉換
    }
    if (ArrayBuffer.isView(b)) {
        return new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
    }
    return new Uint8Array(0)
}


// function concatU8arr(a, b) { //處理大檔時Nodejs記憶體會不足
//     return Uint8Array.from([...a, ...b])
// }
//mergeU8arrs, 合併各分塊為單一Uint8Array
//不可逐次兩兩concat, 那會每次重新配置並複製已累積之全部, 總計為O(n^2)且峰值記憶體為結果之2倍(舊新陣列並存); 改為先算總長一次配置後依偏移量寫入, 為O(n)且峰值記憶體為1倍
function mergeU8arrs(bs) {

    //n, 總長度
    let n = 0
    each(bs, (b) => {
        n += getBufferSize(b)
    })

    //r
    let r = new Uint8Array(n)
    let i = 0
    each(bs, (b) => {
        let v = toU8arrView(b)
        r.set(v, i)
        i += v.length
    })

    return r
}


/**
 * 物件或陣列資料轉Uint8Array
 *
 * 物件內之全部型別陣列、DataView、ArrayBuffer與Node之Buffer皆以逐位元組方式打包並記錄原種類，u8arr2obj可以原種類原數值還原(Buffer於沒有Buffer之環境還原為Uint8Array)；位元組順序為執行環境之順序，不另轉換。SharedArrayBuffer與位元組值上另外加掛之屬性不保留
 *
 * 與1.9.129及更早版本之u8arr2obj互通：只含Uint8Array、Uint16Array、ArrayBuffer(或不含二進位)者，封包之位元組相同，兩方可互相收送；含其餘種類者只有晚於1.9.129之版本可解，1.9.129收到時整個封包解析失敗(returnWithStateAndMsg為true時state為'error')，不會得到錯誤之資料，故須先更新接收端
 *
 * Buffer於序列化時先由其toJSON展開為數字陣列再取回原位元組，耗時與記憶體隨長度增加，大量位元組請改給其Uint8Array(如new Uint8Array(buf.buffer, buf.byteOffset, buf.length))
 *
 * 因底層以JSON.stringify序列化，下列型別會靜默失真且不會拋錯，須由呼叫端自行避免：NaN與Infinity轉為null；值為undefined、函數或Symbol者該鍵會消失；Map、Set、RegExp轉為{}；Date轉為ISO字串；稀疏陣列之空洞補為null；超出Number精度之大整數會失精。另BigInt與循環參照會使序列化失敗，回傳空Uint8Array
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/obj2u8arr.test.mjs Github}
 * @memberOf wsemi
 * @param {Object|Array} data 輸入物件或陣列資料，物件內可含型別陣列、DataView、ArrayBuffer與Buffer，見上
 * @param {Object} [opt={}] 輸入設定物件，讀取拋錯(已撤銷之Proxy、存取器拋錯)者視為未給，預設{}
 * @param {Boolean} [opt.returnWithStateAndMsg=false] 輸入是否回傳含狀態與訊息物件布林值，若為true則回傳{ state, msg }物件，state為'success'或'error'，msg於success時為回傳結果、於error時為錯誤訊息字串(序列化失敗為'obj2stru8arr: invalid o: must be serializable to JSON'，合併二進位時讀取失敗為'invalid data: must be readable binary'，皆不含呼叫端所拋出之文字)，預設false
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時是否輸出遮罩後之細節布林值(經getDiag之出口)，須為true才生效，預設false(靜默)
 * @param {Function} [opt.funLog=null] 輸入失敗時之診斷輸出函數，格式為(label, safe, detail)=>{}，給予時診斷交給它，同getDiag，預設null
 * @returns {Uint8Array|Object} 回傳Uint8Array，輸入非有效物件或陣列、或序列化失敗(如含BigInt、循環參照)時回傳空Uint8Array；若opt.returnWithStateAndMsg為true則回傳{ state, msg }物件
 * 失敗之辨識：預設模式於本函數所偵測之失敗(輸入無效或轉換失敗)時不拋錯而回傳空Uint8Array(長度0)；須可靠辨識失敗時請設opt.returnWithStateAndMsg為true，以回傳之state === 'error'判定(只涵蓋本函數所偵測之失敗，msg為錯誤訊息)
 * @example
 *
 * let data = {
 *     a: [123, 45.67, 'test中文'],
 *     b: {
 *         c: new Uint8Array([66, 97, 115]),
 *     },
 * }
 * let u8a = obj2u8arr(data)
 * console.log(u8a)
 * // => Uint8Array [
 * //     64,  24,   0,   0,   0,  0,  0,   0,  91,  54,  54,  44,
 * //     51,  93, 123,  34,  97, 34, 58,  91,  49,  50,  51,  44,
 * //     52,  53,  46,  54,  55, 44, 34, 116, 101, 115, 116, 228,
 * //    184, 173, 230, 150, 135, 34, 93,  44,  34,  98,  34,  58,
 * //    123,  34,  99,  34,  58, 34, 91,  66, 108,  97, 122, 101,
 * //     70, 111, 114,  85, 105, 110, 116, 56,  65, 114, 114,  97,
 * //    121,  93,  58,  58,  48, 34, 125, 125,  66,  97, 115
 * // ]
 *
 * console.log(obj2u8arr({ id: 1n }, { returnWithStateAndMsg: true }))
 * // => {
 * //     state: 'error',
 * //     msg: 'obj2stru8arr: invalid o: must be serializable to JSON'
 * // }
 *
 */
function obj2u8arr(data, opt = {}) {
    let bs = []
    let r = new Uint8Array()

    //opt, 取快照: 讀取拋錯(已撤銷之Proxy、getter拋錯、陷阱拋錯)之opt或其鍵視為未給, 不拋錯(C1/K3: 無法轉型回預設值, 不拋錯)
    let optSnap = pickOpt(opt, ['returnWithStateAndMsg'], [])

    //returnWithStateAndMsg
    let returnWithStateAndMsg = get(optSnap, 'returnWithStateAndMsg', null)
    if (!isbol(returnWithStateAndMsg)) {
        returnWithStateAndMsg = false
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
            return new Uint8Array()
        }
    }

    //check, 陣列以isarr1判「是陣列且長度大於0」, 不可用isearr, 因isearr於長度為1時會額外檢查該元素是否有效, 使['']、[null]這類單元素陣列被整個拒絕, 而['','a']卻可通過, 造成同型輸入因長度而結果不同
    if (!isarr1(data) && !iseobj(data)) {
        return retError('invalid data: must be a non-empty object or a non-empty array')
    }

    //addBin, kind為''者(主區塊、Uint8Array、Uint16Array、ArrayBuffer)分塊資訊記其長度, 其餘種類記'種類:長度': 不識得該種類之解碼端以「非整數」拒收整個封包, 不會當成Uint8Array還原
    let pkLens = []
    let pkBins = []
    function addBin(b, kind) {
        let u = kind === '' ? b : toU8arrView(b)
        let n = getBufferSize(u)
        pkLens.push(kind === '' ? n : `${kind}:${n}`)
        pkBins.push(u)
    }

    try {

        //obj2stru8arr, 內部一律取狀態, 逐一判識後才把ret交給下一步; 序列化失敗時不得續產出封包(否則會編出一個結構合法但內容為空之封包, 解碼端無從辨識), 錯誤訊息前置來源函數名以利分辨是哪一步出錯
        let rsb = toStru8arr(data, { returnWithStateAndMsg: true, ...pickDiagOpt(opt) }, true) //診斷之opt.logDetail與opt.funLog一併交給obj2stru8arr;序列化數據, 分別為無Uint8Array序列化字串(results), 以及各Uint8Array數據(binarys)
        if (rsb.state === 'error') {
            return retError(`obj2stru8arr: ${rsb.msg}`)
        }
        let sb = rsb.msg
        //console.log('sb', sb)

        //sb.results
        let bMain = str2u8arr(sb.results) //無Uint8Array序列化字串轉二進位數據(Uint8Array)
        addBin(bMain, '') //加入無Uint8Array序列化字串二進位數據(Uint8Array)

        //sb.binarys
        each(sb.binarys, (b, k) => {
            addBin(b, sb.kinds[k] || '') //加入各分塊二進位數據(Uint8Array)
        })

        //bPks
        let vPks = pkLens //各分塊長度資訊
        let bPks = str2u8arr(JSON.stringify(vPks)) //各分塊長度資訊序列化成字串, 再轉二進位數據(Uint8Array)

        //push head
        let ibHead = 8 //預設用開頭8 bytes來儲存分塊資訊之長度
        let bHead = new Uint8Array(ibHead) //宣告
        bufWriteDbl(getBufferSize(bPks), bHead) //寫入分塊資訊之長度
        bs.push(bHead) //推入開頭儲存分塊資訊之長度

        //push
        bs.push(bPks) //推入各分塊資訊長度陣列

        //push
        each(pkBins, (b) => {
            bs.push(b) //推入各分塊資訊
        })

        //flatten
        r = mergeU8arrs(bs) //合併各二進位數據

    }
    catch (err) {
        //合併時讀呼叫端之二進位(帶存取器之型別陣列等)可拋出任意值(含其文字); 訊息為固定詞彙(V19、V20), 細節經opt之診斷出口(預設靜默)
        diagIfAsked(opt, '[wsemi obj2u8arr] can not pack', err)
        return retError('invalid data: must be readable binary')
    }

    if (returnWithStateAndMsg) {
        return {
            state: 'success',
            msg: r,
        }
    }
    else {
        return r
    }
}


export default obj2u8arr
