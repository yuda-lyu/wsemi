//本檔為內部使用, 不由index匯出: 字串依使用者所見之一個字(grapheme)切分


//segNow, 目前之Intl.Segmenter與以其建立之實例: 每次讀取全域之建構子, 換了才重建(建立一次約數十微秒); 無此功能者(較舊之瀏覽器)為null
let ctorNow = null
let segNow = null
function getSegmenter() {
    try {
        let S = globalThis.Intl.Segmenter
        if (typeof S !== 'function') {
            return null
        }
        if (S !== ctorNow) {
            segNow = new S('und', { granularity: 'grapheme' })
            ctorNow = S
        }
        return segNow
    }
    catch (err) {
        return null
    }
}


//eachGrapheme, 由前往後逐一交出字串s之各個grapheme(組合字元、表情序列、代理字元對各為一個), fun回傳false即停止(不切完整個字串); 沒有Intl.Segmenter者逐碼位交出
function eachGrapheme(s, fun) {
    let seg = getSegmenter()
    if (seg === null) {
        for (let c of s) {
            if (fun(c) === false) {
                return
            }
        }
        return
    }
    for (let v of seg.segment(s)) {
        if (fun(v.segment) === false) {
            return
        }
    }
}


export default eachGrapheme
