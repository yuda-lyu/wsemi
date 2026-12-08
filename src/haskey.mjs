import isobj from './isobj.mjs'
import isestr from './isestr.mjs'
import isnum from './isnum.mjs'


/**
 * 判斷物件是否有key屬性
 *
 * 以in運算子判斷，含原型鏈上之成員：一般物件之'toString'、'constructor'、'hasOwnProperty'、'__proto__'等亦為true(類別實例之方法亦同)。要判斷自有屬性者請改用Object.hasOwn(obj, key)或Object.prototype.hasOwnProperty.call(obj, key)(本套件無另立之公開函數)
 * obj須通過isobj(一般陣列、字串、null等回傳false)，key須為非空字串或數字，判定拋錯(Proxy之has陷阱拋錯)回傳false
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/haskey.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} obj 輸入物件
 * @param {String|Number} key 輸入要查找的key字串或數字
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(haskey({ a: 123, b: 'xyz', c: '45op', d: null }, 'a'))
 * // => true
 *
 * console.log(haskey({}, 'toString'))
 * // => true (原型鏈上之成員)
 *
 * console.log(Object.hasOwn({}, 'toString'))
 * // => false (只看自有屬性者改用此式)
 *
 */
function haskey(obj, key) {

    //check
    if (!isobj(obj)) {
        return false
    }
    if (!isestr(key) && !isnum(key)) {
        return false
    }

    //key in obj會觸發Proxy之has陷阱, 陷阱拋錯者無法判定, 回傳false(判斷函數不拋錯, R-JUDGE-NOTHROW-01)
    try {
        return (key in obj)
    }
    catch (err) {
        return false
    }
}


export default haskey
