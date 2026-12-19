//本檔為內部使用, 不由index匯出: 字串之UTF-8位元組數, 供strleft(opt.byUtf8Bytes)與_tmpName(暫存名之長度上限)、fsChkFileTargetCore共用(經_tmpName再匯出)
//只依賴字串運算, 不帶入其他模組


//utf8Len, 字串之UTF-8位元組數(依碼位; 孤立代理碼元以替代字元計3位元組), 不依賴Buffer
function utf8Len(s) {
    let n = 0
    for (let ch of s) {
        let c = ch.codePointAt(0)
        n += c < 0x80 ? 1 : (c < 0x800 ? 2 : (c < 0x10000 ? 3 : 4))
    }
    return n
}


export default utf8Len
