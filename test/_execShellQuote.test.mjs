import assert from 'assert/strict'
import quoteShellArg, { hasLineBreak } from '../src/_execShellQuote.mjs'


//規格句: src/_execShellQuote.mjs檔頭與R-EXEC-QUOTE-01
describe(`_execShellQuote`, function() {

    it(`should quote for cmd.exe only the elements which are empty or contain a character cmd.exe treats specially`, function() {
        //規格: 含空白或 & | < > ^ ( ) % , ; = 者以雙引號包住, 空字串為""
        for (let ch of [' ', '\t', '\u3000', '&', '|', '<', '>', '^', '(', ')', '%', ',', ';', '=']) {
            assert.equal(quoteShellArg(`a${ch}b`, 'win32'), `"a${ch}b"`, JSON.stringify(ch))
        }
        assert.equal(quoteShellArg('', 'win32'), '""')
        for (let s of ['abc', '/FI', '-e', 'a\\b', 'C:\\x\\', '中文', `a'b`, '!a!', '[a]', '{a}', '~', '@a', '$a', '*.txt', '`a`', '#a']) {
            assert.equal(quoteShellArg(s, 'win32'), s)
        }
    })

    it(`should double the trailing backslashes only when the element is quoted on Windows`, function() {
        //規格: 引號前之反斜線會使該引號成為參數之內容, 故尾端連續之反斜線加倍; 中間者不變
        assert.equal(quoteShellArg('C:\\a b\\', 'win32'), '"C:\\a b\\\\"')
        assert.equal(quoteShellArg('a &\\\\', 'win32'), '"a &\\\\\\\\"')
        assert.equal(quoteShellArg('C:\\a b\\c', 'win32'), '"C:\\a b\\c"')
    })

    it(`should single-quote for sh every element with a character outside the safe set`, function() {
        //規格: 其他平台只含安全字元者原樣, 其餘以單引號包住(空字串亦同), 內容之單引號寫成'\''
        for (let s of ['abc', 'A9_@%+=:,./-', '--k=v', '/usr/bin']) {
            assert.equal(quoteShellArg(s, 'linux'), s)
        }
        for (let s of ['', 'a b', '$HOME', '`id`', 'a\\', '*', '?', '~', '#a', '!a', '(a)', '{a}', '[a]', 'a;b', 'a&b', 'a|b', 'a<b', 'a>b', 'a\nb', '中文']) {
            assert.equal(quoteShellArg(s, 'linux'), `'${s}'`, JSON.stringify(s))
        }
        assert.equal(quoteShellArg(`a'b'`, 'darwin'), `'a'\\''b'\\'''`)
    })

    it(`should return an element containing a double quote as is on both platforms`, function() {
        //規格: 已含雙引號者視為呼叫端自行處理而原樣回傳
        for (let s of ['"a b"', 'a"b&c', '"a\\"']) {
            assert.equal(quoteShellArg(s, 'win32'), s)
            assert.equal(quoteShellArg(s, 'linux'), s)
        }
    })

    it(`should use the platform of the process by default`, function() {
        //'a&b'兩平台之引號不同, 足以分辨
        assert.equal(quoteShellArg('a&b'), quoteShellArg('a&b', process.platform))
        assert.equal(hasLineBreak('a\nb'), process.platform === 'win32')
    })

    it(`should report a line break only on Windows`, function() {
        //規格: cmd.exe無法表示換行(CR、LF), 其他平台可置於引號內
        assert.deepEqual(['a\nb', 'a\r', '\r\n', 'ab', ''].map((s) => hasLineBreak(s, 'win32')), [true, true, true, false, false])
        assert.deepEqual(['a\nb', 'a\r'].map((s) => hasLineBreak(s, 'linux')), [false, false])
    })

})
