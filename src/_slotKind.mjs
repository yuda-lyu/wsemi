/**
 * 以內部槽判定ArrayBuffer、型別陣列之種類與Blob、File、AbortSignal(內部共用不對外)，不讀Symbol.toStringTag、不觸發Proxy之陷阱(AbortSignal於Node以自有屬性判定，經Proxy之陷阱，見isAbortSignalSlot)
 *
 * Symbol.toStringTag可被偽造(一般物件冒充ArrayBuffer、Uint8Array)或被覆寫(真實例改標籤)，故不以Object.prototype.toString判型；
 * 模組載入時取得內建之存取器(ArrayBuffer.prototype.byteLength、%TypedArray%.prototype[Symbol.toStringTag])，其後被覆寫不影響結果；
 * 存取器對非該類之內部槽之物件(含Proxy、已撤銷之Proxy、原始值)拋TypeError，一律視為否，故對任何輸入皆不拋錯；跨realm(vm、iframe)之真實例亦可判定
 */

//取存取器(載入時), 取不到(極舊之引擎, 缺ES2015之內建存取器)者為null, 其後退為內部標籤判定(舊行為, 可被偽造標籤通過); 現行之Node、瀏覽器皆有
let getGetter = (obj, key) => {
    try {
        let d = Object.getOwnPropertyDescriptor(obj, key)
        return d && typeof d.get === 'function' ? d.get : null
    }
    catch (err) {
        return null
    }
}

//abLen, ArrayBuffer.prototype.byteLength之存取器(非共用之ArrayBuffer才有內部槽, SharedArrayBuffer拋TypeError)
//以下載入時取得者以PURE註記標示(只讀內建之屬性描述、新建空白實例, 無可觀察副作用), 未用到時打包可剔除(排程第1369項⓪之五)
let abLen = /*#__PURE__*/getGetter(ArrayBuffer.prototype, 'byteLength')

//taName, %TypedArray%.prototype[Symbol.toStringTag]之存取器: 型別陣列回傳其內部槽之名稱(如'Uint8Array'), 非型別陣列回傳undefined
let taName = /*#__PURE__*/getGetter(/*#__PURE__*/Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag)

//toStr, Object.prototype.toString(載入時取得), 僅供缺存取器時之退路
let toStr = /*#__PURE__*/Function.prototype.call.bind(Object.prototype.toString)

//readGlobal, 讀全域之值一次(全域為拋錯之存取器者回undefined)
let readGlobal = (name) => {
    try {
        return globalThis[name]
    }
    catch (err) {
        return undefined
    }
}

//brandGetter, 全域建構子C之prototype上key之存取器, 並自檢其為品牌檢查: 對一般物件須拋錯, 對C新建之實例之回傳值須通過isOk; 不合(如polyfill之存取器對任何物件皆回值)或取不到者為null(不採用)
let brandGetter = (C, key, mk, isOk) => {
    try {
        if (typeof C !== 'function') {
            return null
        }
        let g = getGetter(C.prototype, key)
        if (g === null) {
            return null
        }
        let branded = false
        try {
            g.call({})
        }
        catch (err) {
            branded = true
        }
        if (!branded) {
            return null
        }
        return isOk(g.call(mk(C))) ? g : null
    }
    catch (err) {
        return null
    }
}

//slotGetter, 以全域name之建構子取得並快取品牌存取器: 載入時取一次; 載入時無該內建者(模組載入後才提供之環境)於呼叫時再取, 取得後快取, 其後全域被換成他實作(polyfill)不影響結果;
//同一個建構子已自檢不合者不再重試(避免每次呼叫皆新建實例)
let slotGetter = (name, key, mk, isOk) => {
    let g = null
    let triedC
    let get = () => {
        if (g !== null) {
            return g
        }
        let C = readGlobal(name)
        if (C === triedC) {
            return null
        }
        triedC = C
        g = brandGetter(C, key, mk, isOk)
        return g
    }
    get()
    return get
}

//getBlobSize, Blob.prototype.size之存取器: 真Blob(含File與其子類)回傳數字, 其他拋TypeError(瀏覽器依內部槽; Node依內部屬性, 見isBlobSlot之已知限制)
//getFileName, File.prototype.name之存取器: 真File回傳字串, 其他拋TypeError(同上)
let getBlobSize = /*#__PURE__*/slotGetter('Blob', 'size', (C) => new C([]), (x) => typeof x === 'number')
let getFileName = /*#__PURE__*/slotGetter('File', 'name', (C) => new C([], 'f'), (x) => typeof x === 'string')


//getAborted, AbortSignal.prototype.aborted之存取器: 真AbortSignal回傳布林, 其他拋錯(瀏覽器依內部槽; Node依內部屬性, 見isAbortSignalSlot)
let getAborted = /*#__PURE__*/slotGetter('AbortSignal', 'aborted', () => new (readGlobal('AbortController'))().signal, (x) => typeof x === 'boolean')

//isArrayBuffer, 是否為ArrayBuffer(不含SharedArrayBuffer); 原始值與函數先以typeof排除(存取器對其必拋錯, 拋錯再接住每次約數微秒)
function isArrayBuffer(v) {
    if (typeof v !== 'object' || v === null) {
        return false
    }
    try {
        if (abLen === null) {
            return toStr(v) === '[object ArrayBuffer]'
        }
        abLen.call(v)
        return true
    }
    catch (err) {
        return false
    }
}


//typedArrayName, 型別陣列之名稱('Uint8Array'、'Uint16Array'等, Node之Buffer為'Uint8Array'), 非型別陣列回傳''
function typedArrayName(v) {
    try {
        if (taName === null) {
            return toStr(v).slice(8, -1)
        }
        let n = taName.call(v)
        return typeof n === 'string' ? n : ''
    }
    catch (err) {
        return ''
    }
}


//isPlainProto, 原型為本realm之Object.prototype或null者(真Blob、File之原型必為其類別之prototype, 不會是此二者); 判定拋錯(Proxy之陷阱)視為是
//  Node之Blob、File以自有Symbol屬性判定品牌, 把真實例之自有屬性複製到一般物件(Object.assign)即可通過存取器, 以此擋下(ws836外審sol #3)
let pObject = Object.prototype
function isPlainProto(v) {
    try {
        let p = Object.getPrototypeOf(v)
        return p === pObject || p === null
    }
    catch (err) {
        return true
    }
}


//isBlobSlot, 是否為Blob(含File與其子類): 以內建之Blob.prototype.size存取器判定, 不讀Symbol.toStringTag; 執行環境無Blob者一律為false
function isBlobSlot(v) {
    if (typeof v !== 'object' || v === null) {
        return false
    }
    let g = getBlobSize()
    if (g === null) {
        return false
    }
    try {
        return typeof g.call(v) === 'number' && !isPlainProto(v)
    }
    catch (err) {
        return false
    }
}


//isFileSlot, 是否為File(含其子類): 以內建之File.prototype.name存取器判定, 不讀Symbol.toStringTag;
//執行環境無File者(Node 18之全域無File): 退為「isBlobSlot為真且內部標籤為[object File]」(Node 18.13起buffer模組之File), 標籤只在確認為真Blob後才讀(真Blob而自設File標籤者會通過, 為退路之已知限制)
function isFileSlot(v) {
    if (typeof v !== 'object' || v === null) {
        return false
    }
    let g = getFileName()
    if (g !== null) {
        try {
            return typeof g.call(v) === 'string' && !isPlainProto(v)
        }
        catch (err) {
            return false
        }
    }
    if (!isBlobSlot(v)) {
        return false
    }
    try {
        return toStr(v) === '[object File]'
    }
    catch (err) {
        return false
    }
}


//isAbortSignalSlot, 是否為AbortSignal: 以內建之AbortSignal.prototype.aborted存取器判定, 不讀Symbol.toStringTag; 執行環境無AbortSignal者一律為false
//  Node之AbortSignal以實例之自有Symbol屬性判定品牌(非內部槽): 另排除原型為Object.prototype或null者(自有屬性複製到一般物件)與原型本身即通過存取器者(Object.create(真signal), 其監聽收不到中止通知)
function isAbortSignalSlot(v) {
    if (typeof v !== 'object' || v === null) {
        return false
    }
    let g = getAborted()
    if (g === null) {
        return false
    }
    try {
        if (typeof g.call(v) !== 'boolean' || isPlainProto(v)) {
            return false
        }
    }
    catch (err) {
        return false
    }
    try {
        g.call(Object.getPrototypeOf(v))
        return false //原型本身即為signal
    }
    catch (err) {
        return true
    }
}


export { isArrayBuffer, typedArrayName, isBlobSlot, isFileSlot, isAbortSignalSlot }
