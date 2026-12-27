import fs from 'fs'
import assert from 'assert'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import createExcelWorkbook from '../src/createExcelWorkbook.mjs'
import getExcelWorksheetFromData from '../src/getExcelWorksheetFromData.mjs'
import getExcelWorkbookFromData from '../src/getExcelWorkbookFromData.mjs'
import addExcelWorksheetFromData from '../src/addExcelWorksheetFromData.mjs'
import getExcelU8ArrFromData from '../src/getExcelU8ArrFromData.mjs'
import getExcelU8ArrFromWorkbook from '../src/getExcelU8ArrFromWorkbook.mjs'
import downloadExcelFileFromData from '../src/downloadExcelFileFromData.mjs'
import getDataFromExcelFileU8Arr from '../src/getDataFromExcelFileU8Arr.mjs'
import { getFormats } from './tools/readXlsxParts.mjs'


//spec: Excel寫出函數之opt.columnFormats, 指定各欄之Excel數值格式(如'@'為文字), 套用於整欄(含尚無資料之儲存格);
//  5支函數(getExcelWorksheetFromData、getExcelWorkbookFromData、addExcelWorksheetFromData、getExcelU8ArrFromData、downloadExcelFileFromData)行為相同, 格式之判讀只在getExcelWorksheetFromData一處
//  寫出之格式以tools/readXlsxParts.mjs直接解zip讀OOXML原文檢查, 不經xlsx套件
describe(`excelColumnFormats`, function() {

    let fdt = './_test_excelColumnFormats'

    before(function() {
        fsCreateFolder(fdt)
    })

    after(function() {
        fsDeleteFolder(fdt)
    })

    //各欄、各列之值皆相異, 欄位錯置時看得出來
    let mat = [
        ['編號', '數值', '日期', '說明'],
        ['1-3', 5, new Date(Date.UTC(2026, 0, 2)), 'a'],
        ['0780809014', 6.5, null, 'b'],
    ]

    describe(`getExcelWorksheetFromData`, function() {

        //spec: 有指定格式者附加columns, 為各欄之{ numFmt }, 依欄序對應
        it(`should add columns by index when formats are given`, function() {
            let r = getExcelWorksheetFromData(mat, { columnFormats: ['@', '0.00', 'yyyy-mm-dd', '@'] })
            assert.strict.deepStrictEqual(r, { rows: mat, columns: [{ numFmt: '@' }, { numFmt: '0.00' }, { numFmt: 'yyyy-mm-dd' }, { numFmt: '@' }] })
        })

        //spec: 其餘值為不指定; 尾端未指定者不列
        it(`should keep the position of columns without a format and drop the trailing ones`, function() {
            for (let v of [undefined, null, '']) {
                let r = getExcelWorksheetFromData(mat, { columnFormats: [v, '@', v, v] })
                assert.strict.deepStrictEqual(r.columns, [{}, { numFmt: '@' }], String(v))
            }
        })

        //spec: 未指定任何格式者維持只有rows(既有輸出不變)
        for (let [label, opt] of [
            ['opt is not given', undefined],
            ['opt is {}', {}],
            ['opt is null', null],
            ['columnFormats is []', { columnFormats: [] }],
            ['all columnFormats are not strings', { columnFormats: ['', null, undefined, 1, true, {}, ['@']] }],
            ['columnFormats is a string', { columnFormats: '@' }],
            ['columnFormats is an object', { columnFormats: { 0: '@', length: 1 } }],
            ['columnFormats is true', { columnFormats: true }],
        ]) {
            it(`should only return rows when ${label}`, function() {
                assert.strict.deepStrictEqual(getExcelWorksheetFromData(mat, opt), { rows: mat })
            })
        }

        //spec: 物件陣列(ltdt)以鍵為表頭, 格式依鍵出現之欄序對應
        it(`should map formats to the columns made from the keys of ltdt`, function() {
            let r = getExcelWorksheetFromData([{ x: '1-3', y: 5 }, { x: '01', z: 'c' }], { columnFormats: ['', '', '@'] })
            assert.strict.deepStrictEqual(r, { rows: [['x', 'y', 'z'], ['1-3', 5, ''], ['01', '', 'c']], columns: [{}, {}, { numFmt: '@' }] })
        })

        //spec: 超過Excel欄數上限16384之元素略過
        it(`should ignore formats beyond the 16384 columns of Excel`, function() {
            let vs = new Array(16385).fill('')
            vs[16384] = '@'
            assert.strict.deepStrictEqual(getExcelWorksheetFromData(mat, { columnFormats: vs }), { rows: mat })
            vs[16383] = '@'
            let r = getExcelWorksheetFromData(mat, { columnFormats: vs })
            assert.strict.deepStrictEqual([r.columns.length, r.columns[16382], r.columns[16383]], [16384, {}, { numFmt: '@' }])
        })

        //spec: 於呼叫當下複製, 不改寫呼叫端之陣列
        it(`should copy columnFormats and not change it`, function() {
            let vs = Object.freeze(['@', '', '0.00'])
            let r = getExcelWorksheetFromData(mat, { columnFormats: vs })
            assert.strict.deepStrictEqual(vs, ['@', '', '0.00'])
            let ws = ['@']
            r = getExcelWorksheetFromData(mat, { columnFormats: ws })
            ws[0] = '0.00'
            assert.strict.deepStrictEqual(r.columns, [{ numFmt: '@' }])
        })

        //spec: 不可讀者視為未給, 不拋錯
        it(`should treat an unreadable opt, columnFormats or item as not given`, function() {
            let rv = Proxy.revocable({}, {})
            rv.revoke()
            let ra = Proxy.revocable([], {})
            ra.revoke()
            let bad = ['@', '@']
            Object.defineProperty(bad, 1, {
                get: () => {
                    throw new Error('SECRET-9f3a')
                }
            })
            let thrower = Object.defineProperty({}, 'columnFormats', {
                enumerable: true,
                get: () => {
                    throw new Error('SECRET-9f3a')
                }
            })
            for (let opt of [rv.proxy, { columnFormats: ra.proxy }, { columnFormats: bad }, thrower]) {
                let r = getExcelWorksheetFromData(mat, opt)
                assert.ok(Object.keys(r).join() === 'rows' && r.rows === mat, 'should only return rows')
            }
        })

        //spec: 失敗通道不變, data無效時不受opt影響
        it(`should still return the error object when data is invalid`, function() {
            assert.strict.deepStrictEqual(getExcelWorksheetFromData('x', { columnFormats: ['@'] }), { error: 'invalid data: must be an array' })
        })

        //spec: opt.debug恰為true才警告, 固定詞彙、不含傳入之值, 出口為opt.funLog; 每行程每鍵一次, 故兩種警告各只驗一次
        it(`should warn with fixed words only when opt.debug is true`, function() {
            let calls = []
            let funLog = (...a) => calls.push(a)
            getExcelWorksheetFromData(mat, { columnFormats: 'SECRET-9f3a', funLog })
            getExcelWorksheetFromData(mat, { columnFormats: ['@', 90210], funLog, debug: 1 })
            assert.strict.deepStrictEqual(calls, [])
            getExcelWorksheetFromData(mat, { columnFormats: 'SECRET-9f3a', funLog, debug: true })
            let r = getExcelWorksheetFromData(mat, { columnFormats: ['@', 90210], funLog, debug: true })
            assert.strict.deepStrictEqual(calls.map((v) => v[0]), [
                '[wsemi getExcelWorksheetFromData] invalid opt.columnFormats: must be an array of non-empty strings, using default no format',
                '[wsemi getExcelWorksheetFromData] invalid opt.columnFormats[1]: must be a non-empty string, ignored',
            ])
            assert.strict.deepStrictEqual(r.columns, [{ numFmt: '@' }])
        })

        it(`should not warn about columns left without a format`, function() {
            let calls = []
            getExcelWorksheetFromData(mat, { columnFormats: [undefined, null, '', '@'], debug: true, funLog: (...a) => calls.push(a) })
            assert.strict.deepStrictEqual(calls, [])
        })

    })

    //5支函數寫出之檔案皆須套用: 以同一組資料與格式比較
    let ways = {
        getExcelWorkbookFromData: (data, opt) => getExcelU8ArrFromWorkbook(getExcelWorkbookFromData(data, 'data', opt)),
        addExcelWorksheetFromData: (data, opt) => getExcelU8ArrFromWorkbook(addExcelWorksheetFromData(createExcelWorkbook(), data, 'data', opt)),
        getExcelU8ArrFromData: (data, opt) => getExcelU8ArrFromData(data, 'data', opt),
        downloadExcelFileFromData: async (data, opt) => {
            let fp = `${fdt}/t.xlsx`
            assert.strict.deepStrictEqual(await downloadExcelFileFromData(fp, 'data', data, opt), undefined)
            return new Uint8Array(fs.readFileSync(fp))
        },
    }
    for (let [name, fun] of Object.entries(ways)) {
        describe(`file written by ${name}`, function() {

            //spec: 格式套用於整欄(<col style>), 使尚無資料之儲存格亦為該格式; 未指定之欄不寫
            it(`should set the format on the whole column, also for cells without data`, async function() {
                let u8a = await fun(mat, { columnFormats: ['@', '', '', '@'] })
                assert.strict.deepStrictEqual(getFormats(u8a).cols, { 0: '@', 3: '@' })
            })

            //spec: 已有之儲存格(含表頭)同欄之格式, 資料值之型別不變(字串仍為字串s, 數值仍為數值n)
            it(`should set the format on the header and data cells and keep the type of values`, async function() {
                let { cells } = getFormats(await fun(mat, { columnFormats: ['@', '@', '', ''] }))
                assert.strict.deepStrictEqual([cells.A1, cells.A2, cells.A3], [{ t: 's', fmt: '@' }, { t: 's', fmt: '@' }, { t: 's', fmt: '@' }])
                assert.strict.deepStrictEqual([cells.B1, cells.B2, cells.B3], [{ t: 's', fmt: '@' }, { t: 'n', fmt: '@' }, { t: 'n', fmt: '@' }])
                assert.strict.deepStrictEqual([cells.D1, cells.D2], [{ t: 's', fmt: '' }, { t: 's', fmt: '' }])
            })

            //spec: 未給者寫出之內容不變(沒有欄之格式)
            it(`should write no column format when opt.columnFormats is not given`, async function() {
                let r = getFormats(await fun(mat, {}))
                assert.strict.deepStrictEqual(r.cols, {})
                assert.strict.deepStrictEqual(r.cells.A2, { t: 's', fmt: '' })
            })

            //spec: 文字與數值讀回之內容不受格式影響; 格式之欄數多於資料者亦同
            it(`should read back the same strings and numbers with and without formats`, async function() {
                let data = [['編號', '數值', '說明'], ['1-3', 5, 'a'], ['0780809014', 6.5, '']]
                for (let fmt of ['array', 'ltdt']) {
                    let a = await getDataFromExcelFileU8Arr(await fun(data, {}), { fmt })
                    let b = await getDataFromExcelFileU8Arr(await fun(data, { columnFormats: ['@', '@', '@'] }), { fmt })
                    assert.strict.deepStrictEqual(b, a)
                }
                let c = await getDataFromExcelFileU8Arr(await fun(data, { columnFormats: ['@', '', '', '', '@'] }), { fmt: 'ltdt' })
                assert.strict.deepStrictEqual(c[0].data, [{ 編號: '1-3', 數值: '5', 說明: 'a' }, { 編號: '0780809014', 數值: '6.5', 說明: '' }])
            })

        })
    }

    //spec: 格式代碼原樣寫入, XML特殊字元須跳脫
    it(`should write a format code with XML special characters as it is`, async function() {
        let f = '0.0"<a&b>"'
        assert.strict.deepStrictEqual(getFormats(await getExcelU8ArrFromData([['x'], [1]], 'data', { columnFormats: [f] })).cols, { 0: f })
    })

    //spec: 各分頁之格式各自獨立
    it(`should keep the formats of each sheet separate`, async function() {
        let wb = createExcelWorkbook()
        addExcelWorksheetFromData(wb, mat, 's1', { columnFormats: ['@'] })
        addExcelWorksheetFromData(wb, mat, 's2', { columnFormats: ['', '0.00'] })
        addExcelWorksheetFromData(wb, mat, 's3')
        let u8a = await getExcelU8ArrFromWorkbook(wb)
        assert.strict.deepStrictEqual([0, 1, 2].map((i) => getFormats(u8a, i).cols), [{ 0: '@' }, { 1: '0.00' }, {}])
    })

})
