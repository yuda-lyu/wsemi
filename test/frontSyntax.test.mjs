import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'


//規格(R-FRONT-SYNTAX-01, 使用端回報): src不使用使瀏覽器下限升高之語法; README載明之最低版本依此
//  lookbehind(Safari、iOS 16.4以前): 正則字面者載入即語法錯誤, 整個套件不能用; Object.hasOwn(Safari 15.4、Chrome 93以前): 前端函數所經之路徑不用
//WSEMI_FRONT_SRC可指定src資料夾(供改前版驗證)
let fdSrc = process.env.WSEMI_FRONT_SRC || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
let load = async (n) => (await import(pathToFileURL(path.join(fdSrc, `${n}.mjs`)).href)).default
let maskDiagText = await load('maskDiagText')
let pickOpt = await load('_pickOpt')

let B = '\\'
let ESC = String.fromCharCode(27)


describe('syntax that raises the oldest usable browser (R-FRONT-SYNTAX-01)', function() {

    //sites, 含該樣式之檔(含註解與字串: 以字串建立之正則同樣不可)
    let sites = (re) => fs.readdirSync(fdSrc).filter((f) => f.endsWith('.mjs') && re.test(fs.readFileSync(path.join(fdSrc, f), 'utf8')))

    it('should find no lookbehind in src, in a literal or in a string', function() {
        let re = /\(\?<[=!]/
        for (let s of ['/(?<!a)b/', `'(?<=a)b'`]) {
            assert.ok(re.test(s)) //掃描樣式本身有效
        }
        assert.ok(fs.readdirSync(fdSrc).length > 600)
        assert.deepEqual(sites(re), [])
    })

    it('should use none of the newer regular expression features: flags v and d, modifiers', function() {
        assert.deepEqual(sites(/\(\?[ims]*-?[ims]+:/), [])
        assert.deepEqual(sites(/new RegExp\([^\n]*,\s*'[a-z]*[vd][a-z]*'\)/), [])
    })

    it('should use Object.hasOwn only in functions of Node.js', function() {
        assert.deepEqual(sites(/^(?! *(?:\*|\/\/)).*Object\.hasOwn\(/m), ['fsTask.mjs']) //註解列(haskey之說明與範例)不計
    })

    it('should still read only own keys in _pickOpt when Object.hasOwn is missing', function() {
        let keep = Object.getOwnPropertyDescriptor(Object, 'hasOwn')
        delete Object.hasOwn
        let r
        try {
            r = pickOpt(Object.assign(Object.create({ b: 2 }), { a: 1 }), ['a', 'b'], [], true)
        }
        finally {
            Object.defineProperty(Object, 'hasOwn', keep)
        }
        assert.deepEqual(r, { a: 1 })
    })

})


describe('masking next to runs of backslashes (R-FRONT-SYNTAX-01, R-DIAG-01)', function() {

    //規格(R-DIAG-01): JSON之鍵有引號而其值為null、布林、數字者只取該值並以同鍵之引號包住; 引號前之反斜線一併帶上
    it('should mask the literal value with the quotes of the key, whatever comes before them', function() {
        for (let n of [0, 1, 2, 3, 7]) {
            let q = `${B.repeat(n)}"`
            for (let head of ['', 'x', ' ', '{', `a${ESC}[0m`]) {
                assert.equal(maskDiagText(`${head}${q}password${q}: 12345,`), `${head}${q}password${q}: ${q}***${q},`, `${n} ${JSON.stringify(head)}`)
            }
        }
    })

    //規格(R-DIAG-01): 夾在鍵名、鍵與值之間之終端機色碼(含已成文字者, 前可有任意個反斜線)不使憑證漏遮, 值以外之色碼照留
    it('should see the key through a color code written as text with any number of backslashes', function() {
        for (let n of [1, 2, 3, 8]) {
            for (let c of ['u001b', 'x1b', '033', 'e', 'E', 'X1B']) {
                let sgr = `${B.repeat(n)}${c}[31m`
                assert.equal(maskDiagText(`pass${sgr}word=hunter2 z`), `pass${sgr}word=*** z`, sgr)
                assert.equal(maskDiagText(`password=${sgr}hunter2 z`), `password=${sgr}*** z`, sgr)
                assert.equal(maskDiagText(`${sgr}${sgr}password=hunter2 z`), `${sgr}${sgr}password=*** z`, sgr)
            }
        }
        //反斜線之後不是色碼者不當成色碼
        assert.equal(maskDiagText(`password=ab${B}${B}x1c[31m z`), 'password=*** z')
    })

    //每一個反斜線起各掃一次者於此長度需數秒
    it('should take a time that does not grow with the square of the run', function() {
        this.timeout(60000)
        for (let s of [`password${B.repeat(150000)}x`, `password${B.repeat(150000)}"x`, B.repeat(150000), `${B.repeat(150000)}x1b[31`]) {
            let t = performance.now()
            maskDiagText(s, [], { maxInput: 200000 })
            let ms = performance.now() - t
            assert.ok(ms < 2000, `${ms} ms`)
        }
    })

})
