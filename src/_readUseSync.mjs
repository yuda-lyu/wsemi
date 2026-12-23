import isPlainObj from './isPlainObj.mjs'


//本檔為內部使用, 不由index匯出: 未經getOptReader讀opt之函數讀取opt.useSync之單一擁有者(規格〈同步與非同步模式之統一〉S2、〈輸入參數之檢測機制〉V4)
//  opt尚未判定者(delay、fsGetFileHash系、對外之fsCopyFile與fsCopyFolder)用readUseSync; 已以fsDepsOpt一次讀得該鍵之值者(fsReadTextCore、fsReadJsonCore、fsCopyFileCore、fsCopyFolderCore)用useSyncOf, 不再判定opt第二次


//hasOwn
let hasOwn = Object.prototype.hasOwnProperty


//useSyncOf, 已讀得之值轉模式: 恰為原始布林者採用, 其餘(未給、包裝物件、字串、數字等)取該函數之預設def
function useSyncOf(v, def) {
    return typeof v === 'boolean' ? v : def
}


//readUseSync, 只讀一般物件之自有屬性, 須恰為原始布林才採用; 非一般物件(陣列、類別實例等)、讀取拋錯、已撤銷之Proxy、非布林、繼承鍵、未給皆取該函數之預設def(預設false為非同步), 不拋錯
function readUseSync(opt, def = false) {
    let v
    try {
        if (isPlainObj(opt) && hasOwn.call(opt, 'useSync')) {
            v = opt.useSync
        }
    }
    catch (err) {} //讀取拋錯視為未給
    return useSyncOf(v, def)
}


//omitUseSync, 回傳不含opt.useSync之opt淺複本(供呼叫端展開合併前使用): useSync之存取器可拋錯(S2: 視為未給, 不得因它而整個失敗), 且模式已由readUseSync讀取過一次, 不重複讀取; 其餘可列舉之自有鍵(含Symbol鍵)以存取器轉讀原opt(到展開時才讀, 存取器之this與Proxy之陷阱同直接展開原opt, 讀取拋錯之處置維持呼叫端既有行為); 非一般物件或無useSync自有鍵者原樣回傳, 不拋錯
function omitUseSync(opt) {
    try {
        if (isPlainObj(opt) && hasOwn.call(opt, 'useSync')) {
            let o = {}
            for (let k of Reflect.ownKeys(opt)) {
                if (k !== 'useSync') {
                    let d = Object.getOwnPropertyDescriptor(opt, k)
                    if (d && d.enumerable) {
                        Object.defineProperty(o, k, { get: () => opt[k], enumerable: true, configurable: true })
                    }
                }
            }
            return o
        }
    }
    catch (err) {}
    return opt
}


export { useSyncOf, omitUseSync }
export default readUseSync
