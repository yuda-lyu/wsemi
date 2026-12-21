import isPlainObj from './isPlainObj.mjs'


//本檔為內部使用, 不由index匯出: 未經getOptReader讀opt之函數(delay、fsGetFileHash系)讀取opt.useSync之單一擁有者(規格〈同步與非同步模式之統一〉S2、〈輸入參數之檢測機制〉V4)


//hasOwn
let hasOwn = Object.prototype.hasOwnProperty


//readUseSync, 只讀一般物件之自有屬性, 須恰為true才同步; 非一般物件(陣列、類別實例等)、讀取拋錯、已撤銷之Proxy、非布林、繼承鍵、未給皆取預設false(非同步), 不拋錯
function readUseSync(opt) {
    try {
        return isPlainObj(opt) && hasOwn.call(opt, 'useSync') && opt.useSync === true
    }
    catch (err) {
        return false
    }
}


export default readUseSync
