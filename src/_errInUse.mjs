import isestr from './isestr.mjs'
import isfun from './isfun.mjs'
import isThenable from './isThenable.mjs'
import pm2resolve from './pm2resolve.mjs'
import getOptReader from './_getOptReaderBase.mjs'


//本檔為內部使用, 不由index匯出: cacheSt之setWithFree於key已被占用時之拒絕值(opt.errInUse; R-PM-INUSE-01)
//  獨立成檔: cacheSt之入口opt以lodash get讀取(含繼承鍵), 同一檔內不混用只讀自有鍵之讀取器


//DEF_DESC, 警告內之預設值描述
let DEF_DESC = 'the message of the key in use'


//callErrInUse, 呼叫errInUse(函數)取拒絕值, 沒有可用之值者回傳msg(預設之拒絕值)
//  本函數不拋錯: 拋錯會使外傳者成為該函數之錯誤, 呼叫端即無從分辨是否為占用
function callErrInUse(fun, key, msg, rd) {
    let v = null
    try {
        v = fun(key)
    }
    catch (err) {
        v = null
    }
    if (isThenable(v)) {
        pm2resolve(() => v)() //不等待其結果, 只使其後之失敗不成為未處理之rejection
        v = null
    }
    if (v === undefined || v === null || v === '') {
        rd.warn('errInUse', 'a function returning the value to reject with', DEF_DESC)
        return msg
    }
    return v
}


//readErrInUse, 於呼叫當下讀取opt.errInUse(非空字串或函數), 回傳(key, msg)=>拒絕值; 未給或非預期者為msg
function readErrInUse(opt) {
    let rd = getOptReader('wsemi cacheSt.setWithFree', opt)
    let errInUse = rd('errInUse', null, (v) => isestr(v) || isfun(v), 'a non-empty string or a function', DEF_DESC)
    return (key, msg) => {
        if (isfun(errInUse)) {
            return callErrInUse(errInUse, key, msg, rd)
        }
        return errInUse === null ? msg : errInUse
    }
}


export default readErrInUse
