import isestr from './isestr.mjs'
import isbol from './isbol.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import envLookup from './_envLookup.mjs'


//currentPlatform, 執行平台字串; 無process(瀏覽器)者為''
function currentPlatform() {
    try {
        let p = globalThis.process
        return p !== null && typeof p === 'object' && typeof p.platform === 'string' ? p.platform : ''
    }
    catch (err) {
        return ''
    }
}


/**
 * 自環境變數物件取值，依平台決定鍵名是否分大小寫，回傳相符之鍵名與值
 *
 * Windows(platform為'win32')之環境變數名不分大小寫，但{ ...process.env }展開後之一般物件鍵名分大小寫(如'Path'與'PATH')，直接以env.PATH取值會漏；其餘平台分大小寫，只取名稱完全相同之自有可列舉鍵
 * 'win32'時同名不同大小寫並存者取字典序(UTF-16碼元序)第一個相符之鍵，與插入順序無關，同Node之child_process傳給子行程者；相符之鍵之值為undefined者視為未設定(子行程不會收到)。只取自有可列舉鍵(child_process另會傳原型鏈上之可列舉鍵，本函數不取)。execCli系列之命令解析用同一查找規則
 * 不拋錯：env非物件、key非非空字串、讀取拋錯、查無相符者回傳null
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getEnvValue.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} env 輸入環境變數物件(如process.env或其展開複本)
 * @param {String} key 輸入變數名稱非空字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}(只讀一般物件之自有屬性)
 * @param {String} [opt.platform=process.platform] 輸入平台字串，'win32'不分大小寫、其他分大小寫，非非空字串視為未給，預設執行平台(無process者視為分大小寫)
 * @param {Boolean} [opt.keepUndefined=false] 輸入相符之鍵其值為undefined時是否回傳{ key, value: undefined }布林值，預設false代表視為未設定而回傳null(同前版)；給true者可分辨「鍵在而值為undefined」(子行程不會收到該變數、亦不再繼承本行程之同名變數；'win32'時同名之其他大小寫變體亦不傳)與「無此鍵」(回傳null)，供合併環境物件時決定是否改用本行程之值；非布林值視為未給，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.platform、opt.keepUndefined非預期時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {Object|null} 回傳{ key, value }(key為env內實際之鍵名)，查無回傳null
 * @example
 *
 * let env = { Path: 'C:\\bin', HOME: '/h' }
 * console.log(getEnvValue(env, 'PATH', { platform: 'win32' }))
 * // => { key: 'Path', value: 'C:\\bin' }
 *
 * console.log(getEnvValue(env, 'PATH', { platform: 'linux' }))
 * // => null
 *
 * console.log(getEnvValue(env, 'HOME', { platform: 'linux' }))
 * // => { key: 'HOME', value: '/h' }
 *
 * let env2 = { TOKEN: undefined }
 * console.log(getEnvValue(env2, 'TOKEN', { platform: 'linux' }))
 * // => null
 *
 * console.log(getEnvValue(env2, 'TOKEN', { platform: 'linux', keepUndefined: true }))
 * // => { key: 'TOKEN', value: undefined }
 *
 * console.log(getEnvValue(env2, 'NONE', { platform: 'linux', keepUndefined: true }))
 * // => null
 *
 */
function getEnvValue(env, key, opt) {

    //check
    if (env === null || typeof env !== 'object' || !isestr(key)) {
        return null
    }

    //platform
    let rd = getOptReader('wsemi getEnvValue', opt)
    let platform = rd('platform', currentPlatform(), (v) => typeof v === 'string' && v !== '', 'a non-empty string', 'the current platform')

    //keepUndefined, 相符之鍵其值為undefined時回{ key, value: undefined }(排程第917項b輪, 使用端需分辨「鍵在而值為undefined」與「無此鍵」), 預設false同前版
    let keepUndefined = rd('keepUndefined', false, isbol, 'a boolean', 'false')

    try {
        return envLookup(env, String(key), platform === 'win32', keepUndefined) //查找規則之單一擁有者(execCliCore之命令解析同用)
    }
    catch (err) {
        return null
    }
}


export default getEnvValue
