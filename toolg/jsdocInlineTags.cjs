//jsdoc 外掛: 取代 jsdoc/tag/inline 之 replaceInlineTags, 輸出不變, 只把比對到之字串複製成獨立字串
//原實作保留各標籤之比對結果, V8 之子字串會連帶留住比對當時之整頁內容; 全部函數集中於一頁時, 每個 {@link} 各留一份整頁
let inline = require('jsdoc/tag/inline')

let detach = (s) => {
    return typeof s === 'string' ? Buffer.from(s, 'utf16le').toString('utf16le') : s
}

let org = inline.replaceInlineTags

inline.replaceInlineTags = (string, replacers) => {
    let rs = {}
    Object.keys(replacers).forEach((k) => {
        rs[k] = (str, info) => {
            info.completeTag = detach(info.completeTag)
            info.text = detach(info.text)
            return replacers[k](str, info)
        }
    })
    return org(string, rs)
}
