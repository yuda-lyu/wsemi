import isobj from './isobj.mjs'
import isarr from './isarr.mjs'
import isstr from './isstr.mjs'
import isbol from './isbol.mjs'
import cstr from './cstr.mjs'
import replace from './replace.mjs'
import getOptReader from './_getOptReaderBase.mjs'


//replaceOnce, 由左而右只掃原文c一次, 取代後之內容不再比對; 同一位置有多個鍵時取最長者
//  不以先列者優先: 整數鍵恆排在其他鍵之前且由小而大, '1'與'12'並存時'12'會永遠比不到
//  以Aho-Corasick同時比對全部鍵, 耗時與原文長度加各鍵總長成正比(逐鍵各掃原文一次者, 鍵數與原文同增時成平方)
//  鍵與原文皆由後往前比對: 走到位置i時, 節點所記之最長鍵即由i開始之最長鍵
function replaceOnce(c, kvs) {

    //節點以序號表示, 0為根; 逐層建立, 使fail所指之節點(必較淺)皆已完成
    let next = new Map() //節點*65536+碼元 => 子節點
    let fail = [0] //節點 => 比對不下去時改由何節點續比
    let hit = [null] //節點 => 於該處比對成立之最長鍵[k, v], 無則null
    let step = (nd, cu) => {
        let r = next.get(nd * 65536 + cu)
        while (r === undefined && nd !== 0) {
            nd = fail[nd]
            r = next.get(nd * 65536 + cu)
        }
        return r === undefined ? 0 : r
    }
    let ts = kvs.map((kv) => ({ kv, nd: 0 }))
    for (let d = 1; ts.length > 0; d++) {
        for (let t of ts) {
            let k = t.kv[0]
            let cu = k.charCodeAt(k.length - d)
            let nd = next.get(t.nd * 65536 + cu)
            if (nd === undefined) {
                let f = t.nd === 0 ? 0 : step(fail[t.nd], cu)
                nd = fail.length
                next.set(t.nd * 65536 + cu, nd)
                fail.push(f)
                hit.push(hit[f])
            }
            if (k.length === d) {
                hit[nd] = t.kv
            }
            t.nd = nd
        }
        ts = ts.filter((t) => t.kv[0].length > d)
    }

    //ms, 有鍵開始之各位置與其最長鍵, 位置由大而小
    let ms = []
    let nd = 0
    for (let i = c.length - 1; i >= 0; i--) {
        nd = step(nd, c.charCodeAt(i))
        if (hit[nd] !== null) {
            ms.push([i, hit[nd]])
        }
    }

    //由左而右取代, 已被前一次取代涵蓋之位置略過
    let r = ''
    let s = 0
    while (ms.length > 0) {
        let [i, [k, v]] = ms.pop()
        if (i >= s) {
            r += c.slice(s, i) + v
            s = i + k.length
        }
    }
    return r + c.slice(s)
}


/**
 * 取代字串，由c內出現之key會被物件o的key所對應value進行取代（key與value皆為普通文字，不作正規表示式，value內之$&等亦不特殊解讀），預設依o之自有可列舉字串鍵順序逐一取代，故先代入之value若含其後之key會再被取代；代入之value來自使用者或外部資料者(如範本之佔位符)給opt.useOnce為true，每個位置只取代一次
 *
 * c與o皆為必須參數：c非字串throw Error('invalid c: must be a string')，o非一般物件(含陣列、null)throw Error('invalid o: must be a plain object')，訊息不帶輸入值，先檢c再檢o；c為''回傳''，但o仍須為一般物件
 * o為空物件則回傳c，空字串之key略過
 * value之轉換：字串原樣；數字、BigInt、Symbol依cstr轉字串；布林轉為'true'或'false'；物件與陣列轉為JSON字串；null、undefined及其他型別(函式、Date、Map、NaN等)轉為空字串
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/replaceObj.test.mjs Github}
 * @memberOf wsemi
 * @param {String} c 輸入要被取代的字串，必須參數，非字串throw Error，''回傳''
 * @param {Object} o 輸入用來取代的key,value物件，必須參數，非一般物件throw Error，空物件回傳c
 * @param {Object} [opt={}] 輸入設定物件，只讀一般物件之自有屬性，非一般物件視為未給，預設{}
 * @param {Boolean} [opt.useOnce=false] 輸入是否每個位置只取代一次布林值，須恰為true才生效：由左而右只掃描原文一次，代入之value不再被其他key取代，未列於o之佔位符原樣保留；同一位置有多個key符合時取最長者，與key於o內之順序無關，被取代之範圍內不再另找其他key。value之轉換與檢測同預設，代入HTML者仍須自行逸出value。給了而非布林或讀取拋錯者視為未給，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於useOnce為非預期之輸入而改用預設時輸出警告布林值，須恰為true才生效(警告為固定詞彙，不含輸入值，每個行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String} 回傳取代後字串
 * @example
 *
 * console.log(replaceObj('1.25abc中文', { '5a': '0', '中': '英' }))
 * // => '1.20bc英文'
 *
 * console.log(replaceObj('a-b', { a: 1 }))
 * // => '1-b'
 *
 * console.log(replaceObj('a-b', { a: true }))
 * // => 'true-b'
 *
 * console.log(replaceObj('a-b', { a: { k: 1 } }))
 * // => '{"k":1}-b'
 *
 * console.log(replaceObj('a-b', { a: null }))
 * // => '-b'
 *
 * console.log(replaceObj('abc', {}))
 * // => 'abc'
 *
 * console.log(replaceObj('a-b', { a: '$&$&' }))
 * // => '$&$&-b'
 *
 * //預設之逐一取代: 名稱恰為{code}者會被其後之鍵再取代; opt.useOnce為true者原樣顯示
 * console.log(replaceObj('{name}: {code}', { '{name}': '{code}', '{code}': 'x1' }))
 * // => 'x1: x1'
 * console.log(replaceObj('{name}: {code}', { '{name}': '{code}', '{code}': 'x1' }, { useOnce: true }))
 * // => '{code}: x1'
 *
 * //opt.useOnce為true者同一位置取最長之鍵
 * console.log(replaceObj('abc', { a: '1', ab: '2' }, { useOnce: true }))
 * // => '2c'
 *
 * try {
 *     replaceObj('a-b', null)
 * }
 * catch (err) {
 *     console.log(err.message)
 * }
 * // => invalid o: must be a plain object
 *
 */
function replaceObj(c, o, opt) {

    //check, c與o為必須參數, 非預期throw(訊息不帶值)
    if (!isstr(c)) {
        throw new Error('invalid c: must be a string')
    }
    if (!isobj(o)) {
        throw new Error('invalid o: must be a plain object')
    }

    //useOnce, 每個位置只取代一次
    let useOnce = opt !== undefined && getOptReader('wsemi replaceObj', opt).bol('useOnce', false)

    if (c === '') {
        return ''
    }

    //自動轉換, 物件以自有可列舉字串鍵迭代, length與其他鍵同為一般鍵(R-OBJ-ITER-01: lodash each對具非負整數length之物件改走索引, length極大時為CPU無限迴圈)
    //每個值只讀取一次, 轉換後之值即取代時使用之值; 空字串之key略過
    //取代值為普通文字: replace本身即字面取代(不解讀$&、$'、$`、$$, R-REPLACE-LITERAL-01), 此處不需逸出$(逸出會使$變成$$)
    let kvs = []
    for (let k of Object.keys(o)) {
        if (k === '') {
            continue
        }
        let v = o[k]
        if (isobj(v) || isarr(v)) {
            v = JSON.stringify(v)
        }
        else if (isbol(v)) {
            v = String(v) //cstr不收布林(回'')
        }
        else {
            v = cstr(v)
        }
        if (!isstr(v)) { //toJSON回undefined等
            v = ''
        }
        kvs.push([k, v])
    }

    if (useOnce) {
        return replaceOnce(c, kvs)
    }

    //replace
    for (let [k, v] of kvs) {
        c = replace(c, k, v)
    }

    return c
}


export default replaceObj
