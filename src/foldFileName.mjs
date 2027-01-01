
/**
 * 將檔名轉為不分大小寫之比對鍵，供判斷兩個檔名於Windows是否為同一檔
 *
 * 逐字元(碼位)轉小寫，轉後長度改變之字元(如'İ')保留原字元。兩個檔名之鍵相同者應視為同一檔：分別寫出時，後寫者可能覆蓋先寫者
 *
 * 不可改用整串之toLowerCase或toUpperCase：前者對'Σ'依其位置轉為'σ'或'ς'，同一檔得到不同之鍵；後者使'ß'與'SS'、'µ'與'μ'、'ı'與'i'、'ſ'與's'得到相同之鍵，而磁碟上為兩檔。逐字元轉大寫而不採用長度改變者亦不可：'ᾳ'之大寫為兩個字元，即與'ᾼ'得到不同之鍵，而磁碟上為同一檔
 *
 * 只處理文字，不讀取磁碟，不檢查是否為合法之檔名；不做Unicode正規化，字形相同而編碼不同者(如'é'之單一碼位與'e'加組合符號)為不同之鍵。鍵只供比對，不宜作為檔名
 *
 * 限制：Windows之NTFS磁碟區各自帶有大小寫對照表，與本函數不完全相同。以Windows 11之NTFS逐一建檔比對全部有大小寫之字元(3048個)，結果為：
 * ① 鍵不同而磁碟為同一檔者：沒有。'ı'、'İ'、'ſ'、'ς'、'µ'與'i'、's'、'σ'、'μ'，鍵不同，磁碟亦為兩檔
 * ② 鍵相同而磁碟為兩檔者：522對，使用端會把可並存之兩檔視為同一檔，不會因此覆寫。包括'ß'與'ẞ'、'k'與'K'(U+212A，克耳文符號)、'å'與'Å'(U+212B，埃符號)、'ω'與'Ω'(U+2126，歐姆符號)、'θ'與'ϴ'、'Ǆ'與'ǅ'一類之連字、格魯吉亞文與切羅基文之大小寫、較晚編入Unicode之拉丁與西里爾擴充字母，以及基本平面以外之全部字母(如'𐐀'與'𐐨')
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/foldFileName.test.mjs Github}
 * @memberOf wsemi
 * @param {String} name 輸入檔名字串
 * @returns {String} 回傳比對鍵字串，非字串者回傳空字串
 * @example
 *
 * console.log(foldFileName('Report.TXT'))
 * // => 'report.txt'
 *
 * console.log(foldFileName('Report.TXT') === foldFileName('REPORT.txt'))
 * // => true
 *
 * console.log(foldFileName('ΣΑΣ') === foldFileName('σασ'))
 * // => true
 *
 * console.log(foldFileName('İ.txt') === foldFileName('i.txt'))
 * // => false
 *
 * console.log(foldFileName(123))
 * // => ''
 *
 */
function foldFileName(name) {
    if (typeof name !== 'string') {
        return ''
    }
    let r = ''
    for (let c of name) {
        let u = c.toLowerCase()
        r += u.length === c.length ? u : c
    }
    return r
}


export default foldFileName
