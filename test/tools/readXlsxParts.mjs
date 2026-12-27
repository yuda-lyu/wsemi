import zlib from 'zlib'


//測試用xlsx讀取器: 直接解zip取出OOXML原文, 不經任何xlsx套件, 供寫出測試檢查欄與儲存格之格式(避免以同一套件自寫自讀)


//readZip, 由中央目錄取出各檔之文字, 回傳{ 路徑: 文字 }
function readZip(u8a) {
    let b = Buffer.from(u8a.buffer, u8a.byteOffset, u8a.byteLength)
    let e = b.lastIndexOf(Buffer.from([0x50, 0x4B, 0x05, 0x06])) //end of central directory
    let n = b.readUInt16LE(e + 10)
    let p = b.readUInt32LE(e + 16)
    let r = {}
    for (let i = 0; i < n; i++) {
        let method = b.readUInt16LE(p + 10)
        let size = b.readUInt32LE(p + 20)
        let nName = b.readUInt16LE(p + 28)
        let offset = b.readUInt32LE(p + 42)
        let name = b.toString('utf8', p + 46, p + 46 + nName)
        let start = offset + 30 + b.readUInt16LE(offset + 26) + b.readUInt16LE(offset + 28)
        let raw = b.subarray(start, start + size)
        r[name] = (method === 0 ? raw : zlib.inflateRawSync(raw)).toString('utf8')
        p += 46 + nName + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
    }
    return r
}


//attrsOf, 取標籤之屬性物件
function attrsOf(s) {
    let r = {}
    for (let m of s.matchAll(/([\w:]+)="([^"]*)"/g)) {
        r[m[1]] = m[2].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, `'`).replace(/&amp;/g, '&')
    }
    return r
}


//getFormats, 取第ind個分頁(由0起)之格式: cols為{ 欄序(由0起): 格式代碼 }只列有指定樣式之欄, cells為{ 'A1': { t, fmt } }
//  格式代碼由styles.xml之cellXfs經numFmtId查得, 內建之49為'@', 0為''(通用格式)
function getFormats(u8a, ind = 0) {
    let fs = readZip(u8a)
    let st = fs['xl/styles.xml']
    let kpFmt = { 0: '', 49: '@' }
    for (let m of st.matchAll(/<numFmt [^>]*>/g)) {
        let a = attrsOf(m[0])
        kpFmt[a.numFmtId] = a.formatCode
    }
    let xfs = Array.from(st.match(/<cellXfs[\s\S]*?<\/cellXfs>/)[0].matchAll(/<xf [^>]*>/g), (m) => kpFmt[attrsOf(m[0]).numFmtId])
    let sh = fs[`xl/worksheets/sheet${ind + 1}.xml`]
    let cols = {}
    for (let m of sh.matchAll(/<col [^>]*>/g)) {
        let a = attrsOf(m[0])
        for (let i = Number(a.min); i <= Number(a.max); i++) {
            if (a.style !== undefined) {
                cols[i - 1] = xfs[Number(a.style)]
            }
        }
    }
    let cells = {}
    for (let m of sh.matchAll(/<c [^>]*>/g)) {
        let a = attrsOf(m[0])
        cells[a.r] = { t: a.t || 'n', fmt: xfs[Number(a.s || 0)] }
    }
    return { cols, cells }
}


export { readZip, getFormats }
