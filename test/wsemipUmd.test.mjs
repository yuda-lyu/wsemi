import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import * as srcs from '../toolfp/src/index.mjs'
import foldFileName from '../src/foldFileName.mjs'
import importClosure from './tools/importClosure.mjs'


//R-BUNDLE-LOWER-01: toolfp/dist/wsemip.umd.js供w-package-tools引用, 匯出清單即toolfp/src/index.mjs; 改清單或其函數後須重建產物(node toolfp/gDistRollup.mjs)
//  只載入入版控之產物, 不於測試內打包
describe(`wsemip UMD build for w-package-tools`, function() {

    let fp = path.resolve('./toolfp/dist/wsemip.umd.js')
    let code = fs.readFileSync(fp, 'utf8')
    let umd = createRequire(import.meta.url)(fp)
    let names = Object.keys(srcs).sort()

    //匯出數: 增刪匯出時一併改此數、rulebook_umd.md之表與產物
    it(`should list 76 functions in toolfp/src/index.mjs`, function() {
        assert.strictEqual(names.length, 76)
        assert.deepStrictEqual(names.filter((k) => typeof srcs[k] !== 'function'), [])
    })

    it(`should export exactly these names from the build`, function() {
        assert.deepStrictEqual(Object.keys(umd).filter((k) => k !== '__esModule').sort(), names)
        assert.deepStrictEqual(names.filter((k) => typeof umd[k] !== 'function'), [])
    })

    //外部相依: 只有Node內建之path、fs; util為lodash之可得性探測(於try內)
    it(`should need no other module than fs, path and the util probe of lodash`, function() {
        let rs = [...code.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]).sort()
        assert.deepStrictEqual(rs, ['fs', 'path', 'util'])
    })

    //匯入閉包: foldFileName不帶入其他檔(只用字串方法), 且確在清單內
    it(`should reach foldFileName from the entry without bringing other files with it`, function() {
        let all = importClosure([path.resolve('./toolfp/src/index.mjs')])
        assert.strictEqual(all.has('foldFileName.mjs'), true)
        assert.deepStrictEqual([...importClosure([path.resolve('./src/foldFileName.mjs')])], ['foldFileName.mjs'])
    })

    //foldFileName: 判定兩檔名於Windows、macOS是否為同一項, 與src同結果
    for (let s of ['', 'A.JSON', 'README.md', '檔案.TXT', '\u00DF', 'SS', '\u0130', '\u0131', '\u212A', '\u017F', '\u00C9', 'e\u0301', '\u03A3', '\u03C3', '\u03C2', '\u2126']) {
        it(`should fold the file name as the source does: ${JSON.stringify(s)} (${[...s].map((c) => c.codePointAt(0).toString(16)).join(' ')})`, function() {
            assert.strictEqual(umd.foldFileName(s), foldFileName(s))
        })
    }

    //w-package-tools之判同名: toLowerCase使詞尾之sigma成為另一字元, 兩輸出互相覆蓋而不報錯
    it(`should take two names as one where toLowerCase does not`, function() {
        let a = '\u0391\u03A3_x.js'
        let b = '\u03B1\u03C3_x.js'
        assert.strictEqual(umd.foldFileName(a), umd.foldFileName(b))
    })

})
