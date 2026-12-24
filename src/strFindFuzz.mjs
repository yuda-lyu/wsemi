import Fuse from 'fuse.js'
import get from 'lodash-es/get.js'
import join from 'lodash-es/join.js'
import map from 'lodash-es/map.js'
import mean from 'lodash-es/mean.js'
import every from 'lodash-es/every.js'
import isestr from './isestr.mjs'
import isnum from './isnum.mjs'
import isarr from './isarr.mjs'
import cstr from './cstr.mjs'
import binstr from './binstr.mjs'
import sep from './sep.mjs'


/**
 * 針對字串陣列模糊比對，以空白分切strkey做為關鍵字，查詢字串陣列arr內各字串是否含有相似關鍵字，或與關鍵字之相似度
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/strFindFuzz.test.mjs Github}
 * @memberOf wsemi
 * @param {Array|String|Number} arr 輸入資料，若輸入陣列則自動join成字串；非字串、非數字且非陣列(含空陣列)視為無資料而回傳false(bscore為true時回傳0)；單一空元素之陣列([null]、['']、[undefined]、[[]]、[{}]、[NaN])視為一個元素，依join串成文字(null、''、undefined、[]為空字串，{}為'[object Object]'，NaN為'NaN')而不被當成空陣列，故關鍵字為''時回傳true(bscore為true時回傳100)
 * @param {String|Number} strkey 查找arr內是否含有關鍵字，多關鍵字係以空白區分；有限數字視同其字串寫法(3與'3'結果相同)；空字串為不限關鍵字而回傳true(bscore為true時回傳100)，純空白同空字串；其餘型別(NaN、Infinity、布林、null、undefined、物件、陣列、函數、包裝物件、BigInt、Symbol等)視為無有效關鍵字而回傳false(bscore為true時回傳0)，不拋錯、不呼叫其toString
 * @param {Boolean} [bscore=false] 是否回傳分數，須恰為true才回傳百分比數值(恆為有限數字)，其餘(含'true'、1、{}等)視為未給而回傳布林值，預設false
 * @returns {Boolean|Number} 輸出資料，回傳值為分數或是否
 * @example
 *
 * console.log(strFindFuzz('Wodooman(樵夫)', 'Wodooman(樵夫)', true))
 * // => 100
 *
 * //第2參數會被空白切分成多關鍵字
 * console.log(strFindFuzz('Wodooman(樵夫)', 'The Woodman(樵夫) set to work at once, and so...', true))
 * // => 31.831649831649834
 *
 * console.log(strFindFuzz('The Woodman(樵夫) set to work at once, and so...', 'Wodooman(樵夫)', true))
 * // => 40.845872267054474
 *
 * console.log(strFindFuzz(['abc', 'def123', '中文測試'], 'ef', true))
 * // => 100
 *
 * console.log(strFindFuzz(['abc', 'def123', '中文測試'], 'efgg', true))
 * // => 46
 *
 * console.log(strFindFuzz(['abc', 'def123', '中文測試'], 'ef'))
 * // => true
 *
 */
function strFindFuzz(arr, strkey, bscore = false) {

    //bscore, 須恰為true才回傳分數, 其餘視為未給
    bscore = bscore === true

    //自動將陣列轉字串
    let c = ''
    if (isestr(arr) || isnum(arr)) {
        c = cstr(arr)
    }
    else if (isarr(arr) && arr.length > 0) { //空陣列為無資料; 單一空元素([null]、['']、[{}])為一個元素, 不得被當成空陣列, 依join串成文字(W-19, 比照第三批)
        c = join(arr, '')
    }
    else {
        if (bscore) {
            return 0
        }
        else {
            return false
        }
    }

    //strkey, 有限數字(型別為number)與其字串寫法視為同一關鍵字(K4/K7: 檢測之值即使用之值, 數值3與'3'結果相同)
    if (typeof strkey === 'number' && Number.isFinite(strkey)) {
        strkey = cstr(strkey)
    }

    //check, 非原始字串者視為無有效關鍵字, 不轉字串(轉換會呼叫toString而可能拋錯, 且物件轉出之'[object Object]'非使用者之關鍵字)
    if (typeof strkey !== 'string') {
        if (bscore) {
            return 0
        }
        else {
            return false
        }
    }

    //check, 空字串與純空白為不限關鍵字(純空白切分後無任何關鍵字, 續算則平均分數為NaN)
    if (strkey.trim() === '') {
        if (bscore) {
            return 100
        }
        else {
            return true
        }
    }

    //若有存在完整符合
    if (binstr(c, strkey)) {
        if (bscore) {
            return 100
        }
        else {
            return true
        }
    }

    //keys
    let keys = sep(strkey, ' ')

    //findKey
    let findKey = (src, tar) => {

        //options
        let options = {
            includeScore: true
        }

        //build
        let fuse = new Fuse([src], options)
        // console.log('fuse', fuse)

        //search
        let r = fuse.search(tar)
        r = get(r, 0)
        // console.log('r', r)

        //score
        let score = get(r, 'score', 1) //完全一致為0
        score = 1 - score
        score *= 100

        return score
    }


    //全部關鍵字查詢所得分數
    let bs = map(keys, function(key) {
        // console.log(c, key)
        let score = findKey(c, key)
        // console.log('score=', score, `key='${key}'`, `c='${c}'`)
        return score
    })

    //bscore
    if (bscore) {
        //回傳平均分數, 為查找多關鍵字之整體符合分數

        return mean(bs)
    }
    else {
        //回傳是否

        //預設門檻
        let n = 80

        //是否全部大於預設門檻
        return every(bs, function(s) {
            return s >= n
        })
    }
}


export default strFindFuzz
