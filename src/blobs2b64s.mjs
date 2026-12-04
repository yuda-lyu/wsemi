import map from 'lodash-es/map.js'
import isarr from './isarr.mjs'
import blob2b64 from './blob2b64.mjs'
import { readLength } from './_arrayLength.mjs'


/**
 * 前端Blob或input檔案物件陣列，逐一轉為各檔案之Base64資料
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/blobs2b64s.test.mjs Github}
 * @memberOf wsemi
 * @param {Blob|File} bbs 輸入Blob或File陣列；陣列Proxy之length非合法陣列長度或小於其自有可列舉索引鍵所示者視同非陣列(Proxy另以ownKeys隱藏索引鍵者無從偵測)
 * @returns {Promise} 回傳Promise，resolve回傳各Blob或File的Base64資料，reject回傳錯誤訊息
 * @example
 * need test in browser
 *
 * let b64 = 'YWJj5ris6Kmm'
 * let u8a = b642u8arr(b64)
 * let bb = new Blob([u8a])
 * let bbs = [bb]
 * blobs2b64s(bbs)
 *     .then(function(b64){
 *         console.log(b64)
 *         // => ["data:application/octet-stream;base64,YWJj5ris6Kmm"]
 *     })
 *
 */
function blobs2b64s(bbs) {

    //check, 非陣列時lodash之map會得[], 再Promise.all([])即靜默resolve [], 使無效輸入被當成功
    if (!isarr(bbs)) {
        return Promise.reject('invalid bbs: must be an array')
    }

    //check, 陣列Proxy謊報length者以同一固定訊息reject(R-ARRAY-LENGTH-01; 原NaN即靜默resolve []或拋引擎RangeError, 少報即靜默漏轉)
    if (Array.isArray(bbs)) {
        let n = readLength(bbs)
        if (n === null) {
            return Promise.reject('invalid bbs: must be an array')
        }
        let list = []
        for (let i = 0; i < n; i++) {
            list.push(blob2b64(bbs[i])) //逐一取值後即啟動轉換(順序同原lodash之map)
        }
        return Promise.all(list)
    }

    //check, 空陣列為合法輸入且對應空結果, 行為與下方Promise.all([])相同, 此處明示以與上方之非陣列拒絕區隔
    if (bbs.length === 0) {
        return Promise.resolve([])
    }

    //pms
    let pms = map(bbs, function(bb) {
        return blob2b64(bb)
    })

    return Promise.all(pms)
}


export default blobs2b64s
