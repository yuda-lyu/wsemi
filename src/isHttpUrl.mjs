import getOptReader from './getOptReader.mjs'


//reSpace, 任何位置之空白(\s)與控制字元(U+0000~U+001F、U+007F): new URL會去頭尾空白與控制字元並移除Tab、換行, 此處不代為去除
// eslint-disable-next-line no-control-regex
let reSpace = /[\s\u0000-\u001F\u007F]/


//reHead, 字面須以http://或https://起首(協定名大小寫不分)且其後之主機非空: new URL把'http:a.com'、'http:///a.com'、'http:\\a.com'皆解為主機a.com
let reHead = /^https?:\/\/[^/\\]/i


/**
 * 判斷是否為http或https之絕對網址
 *
 * true之條件(全部成立)：
 * ①v為原始字串
 * ②字面以'http://'或'https://'起首(協定名大小寫不分)，其後之主機非空
 * ③任何位置不含空白(\s，含全形空格等Unicode空白)與控制字元(U+0000~U+001F、U+007F)，不代為去空白
 * ④new URL(v)可解析(以執行環境之URL實作為準：埠號超出65535、IPv6字面主機格式錯誤等為false)
 * ⑤opt.noAuth為true時網址不得帶帳號或密碼
 *
 * 只做判斷：不轉換、不正規化；查詢字串與片段、IPv6字面主機(如'http://[::1]/')、國際化網域(如'http://中文.tw')照收
 * 注意：同new URL，反斜線於http(s)網址視同'/'(如'http://a.com\@b.com'之主機為a.com)，要依主機決定放行與否者請取new URL(v)之hostname比對，勿以字串比對
 * 本函數不判斷主機是否存在、是否為內部位址，亦不連線
 * 執行環境差異：④以所在環境之URL實作與版本為準。Node 24與Chromium 159以約5700個通過②③之字串(含非ASCII與特殊字元)對拍，本函數之判定全部一致，但其中少數解出之hostname寫法兩者不同，以hostname做名單比對者須以實際執行環境為準
 * 永不拋錯：opt非一般物件或其鍵讀取拋錯者視為未給
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isHttpUrl.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入任意資料
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.noAuth=false] 輸入是否拒收帶帳號或密碼之網址布林值，恰為true才生效，預設false
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * console.log(isHttpUrl('https://a.com/x#y'))
 * // => true
 *
 * console.log(isHttpUrl('http://a.com?q=1'))
 * // => true
 *
 * console.log(isHttpUrl('http:a.com'))
 * // => false
 *
 * console.log(isHttpUrl(' http://a.com'))
 * // => false
 *
 * console.log(isHttpUrl('ftp://a.com'))
 * // => false
 *
 * console.log(isHttpUrl('http://u:p@a.com'))
 * // => true
 *
 * console.log(isHttpUrl('http://u:p@a.com', { noAuth: true }))
 * // => false
 *
 */
function isHttpUrl(v, opt = {}) {

    //rd
    let rd = getOptReader('wsemi isHttpUrl', opt, { keys: ['noAuth'] })
    let noAuth = rd('noAuth', false, (x) => typeof x === 'boolean', 'a boolean', 'false')

    //check
    if (typeof v !== 'string' || reSpace.test(v) || !reHead.test(v)) {
        return false
    }

    //u
    let u = null
    try {
        u = new URL(v)
    }
    catch (err) {
        return false
    }

    //noAuth
    if (noAuth && (u.username !== '' || u.password !== '')) {
        return false
    }

    return true
}


export default isHttpUrl
