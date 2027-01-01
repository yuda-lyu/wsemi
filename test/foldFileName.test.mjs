/* eslint-disable no-new-wrappers */ //本檔刻意以包裝物件(new String)作為無效輸入
import assert from 'assert/strict'
import foldFileName from '../src/foldFileName.mjs'


//規格(foldFileName之JSDoc): 逐碼位轉小寫, 轉後長度(UTF-16碼元)改變者保留原字元; 純文字函數, 不做Unicode正規化; 非字串回''


//hasCase, 有大小寫之碼位(含單獨之代理碼元不計)
let chars = []
for (let i = 0; i <= 0x10ffff; i++) {
    if (i >= 0xd800 && i <= 0xdfff) {
        continue
    }
    let c = String.fromCodePoint(i)
    if (c.toLowerCase() !== c || c.toUpperCase() !== c) {
        chars.push(c)
    }
}


describe(`foldFileName`, function() {

    it(`大小寫不同之檔名得到同一個鍵, 不同之檔名得到不同之鍵`, function() {
        assert.equal(foldFileName('Report.TXT'), 'report.txt')
        assert.equal(foldFileName('REPORT.txt'), 'report.txt')
        assert.equal(foldFileName('報告 A-1_(2).Pdf'), '報告 a-1_(2).pdf')
        assert.notEqual(foldFileName('report1.txt'), foldFileName('report2.txt'))
        assert.equal(foldFileName(''), '')
    })

    it(`逐碼位: 結果不受前後字元影響, 等於各碼位之鍵相接('Σ'不依位置轉為字尾之'ς')`, function() {
        assert.equal(foldFileName('ΣΑΣ'), 'σασ')
        assert.equal(foldFileName('ΣΑΣ'), foldFileName('σασ'))
        assert.notEqual(foldFileName('σας'), foldFileName('σασ')) //'ς'與'σ'於NTFS為兩檔
        for (let c of chars) {
            assert.equal(foldFileName(`Σ${c}Σ`), `σ${foldFileName(c)}σ`)
        }
    })

    it(`長度(UTF-16碼元)恆不變, 轉後長度改變者保留原字元`, function() {
        assert.equal(foldFileName('İ.TXT'), 'İ.txt')
        assert.notEqual(foldFileName('İ'), foldFileName('i'))
        let kept = chars.filter((c) => c.toLowerCase().length !== c.length)
        assert.ok(kept.includes('İ'))
        for (let c of chars) {
            let r = foldFileName(c)
            assert.equal(r.length, c.length)
            assert.equal(r, kept.includes(c) ? c : c.toLowerCase())
        }
    })

    it(`再轉一次結果相同`, function() {
        for (let c of chars) {
            let r = foldFileName(c)
            assert.equal(foldFileName(r), r)
        }
    })

    it(`JSDoc所列整串轉換之問題: 轉小寫依'Σ'之位置而異; 轉大寫使磁碟上之兩檔得到相同之鍵`, function() {
        assert.notEqual('ΑΣ'.toLowerCase(), 'ασ') //同一檔而不同鍵
        assert.equal(foldFileName('ΑΣ'), foldFileName('ασ'))
        for (let [a, b] of [['ß', 'SS'], ['\u00b5', '\u03bc'], ['ı', 'i'], ['ſ', 's']]) {
            assert.equal(a.toUpperCase(), b.toUpperCase())
            assert.notEqual(foldFileName(a), foldFileName(b))
        }
    })

    it(`NTFS視為同一檔者, 鍵相同: 'ᾳ'與'ᾼ'(逐字元轉大寫而不採用長度改變者則不同)`, function() {
        assert.equal(foldFileName('ᾳ'), foldFileName('ᾼ'))
        assert.deepEqual(['ᾳ'.toUpperCase().length, 'ᾼ'.toUpperCase().length, 'ᾳ'.toUpperCase() === 'ᾼ'.toUpperCase()], [2, 2, true])
        assert.equal(foldFileName('Ä.txt'), foldFileName('ä.txt'))
        assert.equal(foldFileName('Ж'), foldFileName('ж'))
    })

    it(`限制①: 鍵不同者(NTFS亦為兩檔)`, function() {
        for (let [a, b] of [['ı', 'i'], ['ı', 'I'], ['İ', 'i'], ['ſ', 's'], ['ς', 'σ'], ['\u00b5', '\u03bc']]) {
            assert.notEqual(foldFileName(a), foldFileName(b), `${a} ${b}`)
        }
    })

    it(`限制②: 鍵相同者(NTFS為兩檔)`, function() {
        for (let [a, b] of [['ß', '\u1e9e'], ['k', '\u212a'], ['å', '\u212b'], ['ω', '\u2126'], ['θ', '\u03f4'], ['\u01c4', '\u01c5'], ['\ud801\udc00', '\ud801\udc28']]) {
            assert.equal(foldFileName(a), foldFileName(b), `${a} ${b}`)
        }
    })

    it(`代理字元對以碼位處理, 單獨之代理碼元原樣保留`, function() {
        assert.equal(foldFileName('A\ud801\udc00B'), 'a\ud801\udc28b')
        assert.equal(foldFileName('A\ud801B'), 'a\ud801b')
        assert.equal(foldFileName('\udc00A'), '\udc00a')
        assert.equal(foldFileName('A😀'), 'a😀')
    })

    it(`不做Unicode正規化`, function() {
        assert.equal(foldFileName('\u00c9'), '\u00e9')
        assert.equal(foldFileName('E\u0301'), 'e\u0301')
        assert.notEqual(foldFileName('\u00e9'), foldFileName('e\u0301'))
    })

    it(`不檢查是否為合法檔名: 不合法之字元與空白照留`, function() {
        assert.equal(foldFileName(' A/B\\C:D*?"<>|\u0000 '), ' a/b\\c:d*?"<>|\u0000 ')
    })

    it(`非字串回空字串, 不拋錯`, function() {
        let bad = {
            toString() {
                throw new Error('x')
            },
        }
        for (let v of [undefined, null, 0, 123, NaN, true, {}, [], ['A'], () => 'A', new String('A'), new Date(), Symbol('A'), 10n, bad]) {
            assert.equal(foldFileName(v), '')
        }
        assert.equal(foldFileName(), '')
    })

})
