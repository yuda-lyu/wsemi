import cvJsStr from './cvJsStr.mjs'


/**
 * 名稱轉為JS原始碼內物件字面值之屬性名
 *
 * 用於產生JS原始碼檔時，把外來名稱(如資料庫之欄名)寫成物件之鍵。一律寫成字串字面值(跳脫規則同cvJsStr)，不因名稱恰為識別字而省略引號；
 * 名稱為'__proto__'時寫成計算鍵['__proto__']：物件字面值內{ '__proto__': v }是設定原型，不會成為自有屬性
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/cvJsKey.test.mjs Github}
 * @memberOf wsemi
 * @param {String} v 輸入屬性名，須為原始字串(可空)，否則拋錯'invalid v: must be a string'
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.quote='\''] 輸入所用之引號，可用單引號或雙引號，未給或非預期之輸入用預設單引號
 * @returns {String} 回傳屬性名之原始碼，其後接冒號與值即為物件字面值之一項
 * @example
 *
 * console.log(`{ ${cvJsKey('user id')}: 1 }`)
 * // => { 'user id': 1 }
 *
 * console.log(`{ ${cvJsKey('it\'s', { quote: '"' })}: 1 }`)
 * // => { "it's": 1 }
 *
 * console.log(`{ ${cvJsKey('__proto__')}: 1 }`)
 * // => { ['__proto__']: 1 }
 *
 */
function cvJsKey(v, opt = {}) {
    let s = cvJsStr(v, opt)
    return v === '__proto__' ? `[${s}]` : s
}


export default cvJsKey
