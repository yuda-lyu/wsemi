// import fs from 'fs'
import assert from 'assert'
import { spawnSync } from 'child_process'
import { parseCsv } from 'hucre/csv'
import buildXlsx from './tools/buildXlsx.mjs'
import replace from '../src/replace.mjs'
import b642u8arr from '../src/b642u8arr.mjs'
import getExcelU8ArrFromData from '../src/getExcelU8ArrFromData.mjs'
import createExcelWorkbook from '../src/createExcelWorkbook.mjs'
import addExcelWorksheetFromData from '../src/addExcelWorksheetFromData.mjs'
import getExcelU8ArrFromWorkbook from '../src/getExcelU8ArrFromWorkbook.mjs'
import getDataFromExcelFileU8Arr from '../src/getDataFromExcelFileU8Arr.mjs'


//本檔測試一律以await呼叫: 對同步實作與async實作皆可通過, 供Excel引擎抽換時作為行為合約
describe(`getDataFromExcelFileU8Arr`, function() {

    let c = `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`
    let u8a = b642u8arr(c)
    // let u8a = fs.readFileSync(`fn.xlsx`)

    let k
    let o = {}

    k = 0
    o[k] = {
        in: { fmt: 'ltdt' },
        out: {
            id: '2',
            proj_no: '93002815',
            hole_no: 'BH-1',
            top_depth: '23',
            bottom_depth: '25',
            core_shape1: 'false',
            core_shape2: 'false',
            core_shape3: 'false',
            core_shape4: 'true',
            core_shape5: 'true',
            core_shape6: 'true',
            core_shape7: 'true',
            core_shape8: 'false'
        }
    }
    it(`should return ${JSON.stringify(o[k].out)} when input ${JSON.stringify(o[k].in)}`, async function() {
        let k = 0
        let r = await getDataFromExcelFileU8Arr(u8a, o[k].in)
        r = r[0].data[1]
        assert.strict.deepStrictEqual(r, o[k].out)
    })

    k = 1
    o[k] = {
        in: { fmt: 'ltdt', valueToString: false },
        out: {
            id: 2,
            proj_no: 93002815,
            hole_no: 'BH-1',
            top_depth: 23,
            bottom_depth: 25,
            core_shape1: false,
            core_shape2: false,
            core_shape3: false,
            core_shape4: true,
            core_shape5: true,
            core_shape6: true,
            core_shape7: true,
            core_shape8: false
        }
    }
    it(`should return ${JSON.stringify(o[k].out)} when input ${JSON.stringify(o[k].in)}`, async function() {
        let k = 1
        let r = await getDataFromExcelFileU8Arr(u8a, o[k].in)
        r = r[0].data[1]
        assert.strict.deepStrictEqual(r, o[k].out)
    })

    k = 2
    o[k] = {
        in: { fmt: 'csv' },
        out: `"id","proj_no","hole_no","top_depth","bottom_depth","core_shape1","core_shape2","core_shape3","core_shape4","core_shape5","core_shape6","core_shape7","core_shape8"
"1","61602905740006","BH-6","0","1","false","false","false","false","false","false","false","false"
"2","93002815","BH-1","23","25","false","false","false","true","true","true","true","false"
`
    }
    it(`should return ${JSON.stringify(o[k].out)} when input ${JSON.stringify(o[k].in)}`, async function() {
        let k = 2
        let r = await getDataFromExcelFileU8Arr(u8a, o[k].in)
        r = replace(r[0].data, '\r\n', '\n')
        assert.strict.deepStrictEqual(r, o[k].out)
    })

    k = 3
    o[k] = {
        in: { fmt: 'csv', valueToString: false },
        out: `"id","proj_no","hole_no","top_depth","bottom_depth","core_shape1","core_shape2","core_shape3","core_shape4","core_shape5","core_shape6","core_shape7","core_shape8"\r\n1,61602905740006,"BH-6",0,1,false,false,false,false,false,false,false,false\r\n2,93002815,"BH-1",23,25,false,false,false,true,true,true,true,false\r\n`
    }
    it(`should return ${JSON.stringify(o[k].out)} when input ${JSON.stringify(o[k].in)}`, async function() {
        let k = 3
        let r = await getDataFromExcelFileU8Arr(u8a, o[k].in)
        r = r[0].data
        // r = replace(r[0].data, '\r\n', '\n') //vs code內文字換行符號為\n
        assert.strict.deepStrictEqual(r, o[k].out)
    })

    k = 4
    o[k] = {
        in: { fmt: 'array' },
        out: [
            '1', '61602905740006',
            'BH-6', '0',
            '1', 'false',
            'false', 'false',
            'false', 'false',
            'false', 'false',
            'false'
        ]
    }
    it(`should return ${JSON.stringify(o[k].out)} when input ${JSON.stringify(o[k].in)}`, async function() {
        let k = 4
        let r = await getDataFromExcelFileU8Arr(u8a, o[k].in)
        r = r[0].data[1]
        assert.strict.deepStrictEqual(r, o[k].out)
    })

    k = 5
    o[k] = {
        in: { fmt: 'array', valueToString: false },
        out: [
            1, 61602905740006,
            'BH-6', 0,
            1, false,
            false, false,
            false, false,
            false, false,
            false
        ]
    }
    it(`should return ${JSON.stringify(o[k].out)} when input ${JSON.stringify(o[k].in)}`, async function() {
        let k = 5
        let r = await getDataFromExcelFileU8Arr(u8a, o[k].in)
        r = r[0].data[1]
        assert.strict.deepStrictEqual(r, o[k].out)
    })

    it(`should omit keys for blank cells in fmt='ltdt' (not fill with '')`, async function() {
        //ltdt模式空cell為略鍵而非給空字串, 為既有sheet_to_json預設語意, 引擎抽換後亦須保持
        let ub = await getExcelU8ArrFromData([['h1', 'h2', 'h3'], ['a', null, 'c']])
        let r1 = await getDataFromExcelFileU8Arr(ub, { fmt: 'ltdt' })
        assert.strict.deepStrictEqual(r1[0].data, [{ h1: 'a', h3: 'c' }])
        let r2 = await getDataFromExcelFileU8Arr(ub, { fmt: 'ltdt', valueToString: false })
        assert.strict.deepStrictEqual(r2[0].data, [{ h1: 'a', h3: 'c' }])
    })

    it(`should keep '' value (not omit key) for empty-string cells in fmt='ltdt'`, async function() {
        //空字串cell是實體cell, 與空cell(略鍵)不同, 鍵須存在且值為''
        let ub = await getExcelU8ArrFromData([['h1', 'h2'], ['a', '']])
        let r = await getDataFromExcelFileU8Arr(ub, { fmt: 'ltdt' })
        assert.strict.deepStrictEqual(r[0].data, [{ h1: 'a', h2: '' }])
    })

    it(`should return error object when u8a is not a valid xlsx binary`, async function() {
        //SheetJS舊實作會將垃圾bytes靜默fallback成csv解析而回假成功, 改用hucre後正確回報錯誤
        //ws492j V19/V20: 訊息改'invalid u8a: must be a readable Excel file'(原'can not read data from u8a'), console只輸出固定詞彙而不輸出解析套件之錯誤物件(其訊息含輸入檔內容)
        let logs = []
        let orig = console.log
        console.log = (...args) => {
            logs.push(args)
        }
        let r = null
        try {
            r = await getDataFromExcelFileU8Arr(new Uint8Array([1, 2, 3]), { fmt: 'array' })
        }
        finally {
            console.log = orig
        }
        assert.strict.deepStrictEqual(r.error, 'invalid u8a: must be a readable Excel file')
        assert.strict.deepStrictEqual(logs, [['error: invalid u8a: must be a readable Excel file']])
    })

    //ws492h(第492項第7批, N-B; dspec〈輸入參數之檢測機制〉K3、V5、B1): opt.fmt與opt.valueToString為非安全相關之opt, 非預期之輸入視為未給而改用預設('ltdt'、true), 不再回{ error }(原'opt.fmt is not one of …'與'opt.valueToString is not a boolean')
    it(`should use the default fmt 'ltdt' (no error object) when opt.fmt is invalid`, async function() {
        let expected = await getDataFromExcelFileU8Arr(u8a, { fmt: 'ltdt' })
        assert.ok(Array.isArray(expected))
        for (let v of ['xxx', null, 5, true, {}, [], ['ltdt'], NaN, '', 'LTDT', new String('csv')]) { // eslint-disable-line no-new-wrappers
            let r = await getDataFromExcelFileU8Arr(u8a, { fmt: v })
            assert.strict.deepStrictEqual(r, expected)
        }
    })

    it(`should use the default valueToString true (no error object) when opt.valueToString is invalid`, async function() {
        let expected = await getDataFromExcelFileU8Arr(u8a, { fmt: 'array', valueToString: true })
        assert.ok(Array.isArray(expected))
        for (let v of ['x', null, 1, 0, 'y', {}, [], NaN, new Boolean(false)]) { // eslint-disable-line no-new-wrappers
            let r = await getDataFromExcelFileU8Arr(u8a, { fmt: 'array', valueToString: v })
            assert.strict.deepStrictEqual(r, expected)
        }
    })

    it(`should treat opt null or a non-object as {} (the defaults) without throwing`, async function() {
        let expected = await getDataFromExcelFileU8Arr(u8a, { fmt: 'ltdt', valueToString: true })
        for (let v of [null, undefined, 5, 'x', true, []]) {
            assert.strict.deepStrictEqual(await getDataFromExcelFileU8Arr(u8a, v), expected)
        }
    })

    it(`should still honor a valid opt.fmt and a valid boolean opt.valueToString`, async function() {
        let a = await getDataFromExcelFileU8Arr(u8a, { fmt: 'array' })
        let c = await getDataFromExcelFileU8Arr(u8a, { fmt: 'csv' })
        assert.ok(Array.isArray(a[0].data))
        assert.strict.strictEqual(typeof c[0].data, 'string')
    })

    //各型別儲存格, 以test/tools/buildXlsx.mjs依OOXML原文組出(仿Excel存檔: 內建格式只給numFmtId、數值原文含17位有效數字), 不經任何xlsx套件寫出
    //原則: 提取原值轉字串; 日期原值(Date)一律轉'YYYY-MM-DDTHH:mm:ss.SSS', 不加時區、統一至毫秒, 不依值省略至日或秒
    //[說明, 儲存格, valueToString為true之期望]
    let typeCases = [
        ['文字', { s: 'abc' }, 'abc'],
        ['含換行文字', { s: 'a\nb' }, 'a\nb'],
        ['前導零文字', { s: '00123' }, '00123'],
        ['空字串', { s: '' }, ''],
        ['inlineStr', { inline: 'inline' }, 'inline'],
        ['rich text', { rich: ['rich', 'Text'] }, 'richText'],
        ['文字格式(@)之數值', { n: 123, fmt: 49 }, '123'],
        ['整數', { n: 66000 }, '66000'],
        ['14位整數', { n: 61602905740006 }, '61602905740006'], //不用顯示文字, 否則為6.16029E+13
        ['浮點誤差', { n: '0.30000000000000004' }, '0.30000000000000004'],
        ['百分比格式', { n: 0.25, fmt: 9 }, '0.25'],
        ['千分位格式', { n: 1234567, fmt: 3 }, '1234567'],
        ['補零格式', { n: 123, fmt: '000000' }, '123'],
        ['TRUE', { b: true }, 'true'],
        ['FALSE', { b: false }, 'false'],
        ['日期 內建14', { n: 45293, fmt: 14 }, '2024-01-02T00:00:00.000'],
        ['日期 yyyy-mm-dd', { n: 45293, fmt: 'yyyy-mm-dd' }, '2024-01-02T00:00:00.000'],
        ['日期 民國', { n: 45293, fmt: '[$-404]e/m/d' }, '2024-01-02T00:00:00.000'],
        ['日期時間 內建22', { n: '45293.573263888891', fmt: 22 }, '2024-01-02T13:45:30.000'],
        ['日期時間含毫秒', { n: '45293.573266782409', fmt: 'yyyy-mm-dd hh:mm:ss.000' }, '2024-01-02T13:45:30.250'],
        ['日期格式藏時刻', { n: '45293.573263888891', fmt: 14 }, '2024-01-02T13:45:30.000'],
        ['時間 內建20', { n: '0.57291666666666663', fmt: 20 }, '1899-12-31T13:45:00.000'],
        ['時間含毫秒', { n: '0.57326678240740744', fmt: 'hh:mm:ss.000' }, '1899-12-31T13:45:30.250'],
        ['經過時間 內建46', { n: 1.5, fmt: 46 }, '1900-01-01T12:00:00.000'],
        ['序號0', { n: 0, fmt: 14 }, '1899-12-31T00:00:00.000'],
        ['序號60', { n: 60, fmt: 14 }, '1900-02-28T00:00:00.000'], //Excel虛構之1900-02-29
        ['序號61', { n: 61, fmt: 14 }, '1900-03-01T00:00:00.000'],
        ['錯誤', { e: '#N/A' }, '#N/A'],
        ['公式數值', { f: '1+2', n: 3 }, '3'],
        ['公式字串', { f: '"a"&"b"', str: 'ab' }, 'ab'],
        ['公式日期', { f: 'DATE(2024,1,2)', n: 45293, fmt: 14 }, '2024-01-02T00:00:00.000'],
        ['公式無快取值', { f: '1+1' }, ''],
        ['日期型儲存格(t=d)', { d: '2024-01-02T13:45:30', fmt: 'yyyy-mm-dd hh:mm:ss' }, '2024-01-02T13:45:30.000'],
        ['有格式之空格', { fmt: 14 }, ''],
        ['空格', null, ''],
    ]
    let u8aTypes = buildXlsx([[{ s: 'case' }, { s: 'value' }], ...typeCases.map(([k, cell]) => [{ s: k }, cell])])
    let blankCases = ['公式無快取值', '有格式之空格', '空格'] //無值之cell, ltdt為略鍵
    let isDateStr = (s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$/.test(s)

    it(`should extract raw values to strings and Dates to 'YYYY-MM-DDTHH:mm:ss.SSS' in fmt='array'`, async function() {
        //日期原值為Date, 原以cstr轉成''而遺失
        let r = await getDataFromExcelFileU8Arr(u8aTypes, { fmt: 'array' })
        let kp = Object.fromEntries(r[0].data.slice(1).map((row) => [row[0], row[1]]))
        assert.strict.deepStrictEqual(kp, Object.fromEntries(typeCases.map(([k, , e]) => [k, e])))
    })

    it(`should extract raw values to strings and Dates to 'YYYY-MM-DDTHH:mm:ss.SSS' in fmt='ltdt'`, async function() {
        let r = await getDataFromExcelFileU8Arr(u8aTypes, { fmt: 'ltdt' })
        let rr = typeCases.map(([k, , e]) => (blankCases.includes(k) ? { case: k } : { case: k, value: e }))
        assert.strict.deepStrictEqual(r[0].data, rr)
    })

    it(`should return raw values, Dates whose UTC components are the cells, when valueToString is false`, async function() {
        let r = await getDataFromExcelFileU8Arr(u8aTypes, { fmt: 'array', valueToString: false })
        let kp = Object.fromEntries(r[0].data.slice(1).map((row) => [row[0], row[1]]))
        for (let [k, , e] of typeCases) {
            if (isDateStr(e)) {
                assert.strict.deepStrictEqual([kp[k] instanceof Date, kp[k] instanceof Date ? kp[k].toISOString() : kp[k]], [true, `${e}Z`], k)
            }
        }
        assert.strict.deepStrictEqual([kp['整數'], kp['14位整數'], kp['TRUE'], kp['錯誤'], kp['文字'], kp['空格']], [66000, 61602905740006, true, '#N/A', 'abc', ''])
    })

    it(`should give Dates as quoted 'YYYY-MM-DDTHH:mm:ss.SSS' in fmt='csv' for both valueToString`, async function() {
        //valueToString為false時日期原經getCsvStrFromData之cstr成空
        let line = (csv, k) => csv.split('\r\n').find((l) => l.startsWith(`"${k}",`))
        let rt = await getDataFromExcelFileU8Arr(u8aTypes, { fmt: 'csv' })
        let rf = await getDataFromExcelFileU8Arr(u8aTypes, { fmt: 'csv', valueToString: false })
        for (let r of [rt, rf]) {
            assert.strict.deepStrictEqual(line(r[0].data, '日期時間含毫秒'), '"日期時間含毫秒","2024-01-02T13:45:30.250"')
            assert.strict.deepStrictEqual(line(r[0].data, '時間 內建20'), '"時間 內建20","1899-12-31T13:45:00.000"')
        }
        assert.strict.deepStrictEqual([line(rt[0].data, '整數'), line(rf[0].data, '整數')], ['"整數","66000"', '"整數",66000'])
    })

    it(`should read the 1904 date system to the same wall clock`, async function() {
        let u8a1904 = buildXlsx([[{ s: 'v' }], [{ n: 43831, fmt: 14 }], [{ n: '43831.573263888891', fmt: 22 }], [{ n: '0.57291666666666663', fmt: 20 }], [{ n: 0, fmt: 14 }]], { date1904: true })
        let r = await getDataFromExcelFileU8Arr(u8a1904, { fmt: 'array' })
        assert.strict.deepStrictEqual(r[0].data.slice(1).map((row) => row[0]), ['2024-01-02T00:00:00.000', '2024-01-02T13:45:30.000', '1904-01-01T13:45:00.000', '1904-01-01T00:00:00.000'])
    })

    it(`should convert headers by the same rule and skip headers converted to ''`, async function() {
        //日期表頭原以cstr轉成''而互相覆蓋; 日期格式之超大數值讀為無效日期, 轉換後為'', 同空表頭跳過
        let u8aHead = buildXlsx([
            [{ s: 'make' }, { n: 45292, fmt: 14 }, { n: 1e12, fmt: 14 }, { b: true }, { s: 'c' }],
            [{ s: 'BMW' }, { n: 10 }, { n: 20 }, { n: 30 }, { n: 40 }],
        ])
        let r = await getDataFromExcelFileU8Arr(u8aHead, { fmt: 'ltdt' })
        assert.strict.deepStrictEqual(r[0].data, [{ 'make': 'BMW', '2024-01-01T00:00:00.000': '10', 'true': '30', 'c': '40' }])
    })

    it(`should give the same results in Asia/Taipei, UTC and America/New_York (child processes)`, function() {
        //Excel儲存格之日期不帶時區, 輸出須與執行環境之時區無關; 子行程回報實際時差, 避免時區設定未生效而靜默跑在本機時區
        let urlBuild = new URL('./tools/buildXlsx.mjs', import.meta.url).href
        let urlRead = new URL('../src/getDataFromExcelFileU8Arr.mjs', import.meta.url).href
        let code = `
            import buildXlsx from '${urlBuild}'
            import getDataFromExcelFileU8Arr from '${urlRead}'
            let u8a = buildXlsx([[{ s: 'v' }], [{ n: 45293, fmt: 14 }], [{ n: '45293.573266782409', fmt: 22 }], [{ n: '0.57291666666666663', fmt: 20 }]])
            let r = await getDataFromExcelFileU8Arr(u8a, { fmt: 'array' })
            let rf = await getDataFromExcelFileU8Arr(u8a, { fmt: 'array', valueToString: false })
            console.log(JSON.stringify({ offset: new Date(2024, 0, 2).getTimezoneOffset(), s: r[0].data.slice(1).map((x) => x[0]), iso: rf[0].data.slice(1).map((x) => x[0].toISOString()) }))
        `
        let offsets = []
        for (let tz of ['Asia/Taipei', 'UTC', 'America/New_York']) {
            let p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: tz }, encoding: 'utf8' })
            assert.strict.deepStrictEqual(p.status, 0, p.stderr)
            let o = JSON.parse(p.stdout.trim())
            offsets.push(o.offset)
            assert.strict.deepStrictEqual([o.s, o.iso], [
                ['2024-01-02T00:00:00.000', '2024-01-02T13:45:30.250', '1899-12-31T13:45:00.000'],
                ['2024-01-02T00:00:00.000Z', '2024-01-02T13:45:30.250Z', '1899-12-31T13:45:00.000Z'],
            ], tz)
        }
        assert.strict.deepStrictEqual(offsets, [-480, 0, 300])
    })

    //第221項第六項(dspec §11第6項, 使用者2026-11-03): 空工作表(無任何列)為合法資料, fmt='csv'之data由{ error: 'no data' }改為空字串(內部以bom=false呼叫getCsvStrFromData)
    describe(`empty worksheet (ws286d)`, function() {
        let u8aEmpty = buildXlsx([])
        let u8aEmptyRow = buildXlsx([[]])

        it(`should give '' as data when the worksheet is empty and fmt is 'csv' (no BOM, no error object)`, async function() {
            let r = await getDataFromExcelFileU8Arr(u8aEmpty, { fmt: 'csv' })
            assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: '' }])
        })

        it(`should give '' as data when the worksheet is empty and fmt is 'csv' with valueToString false`, async function() {
            let r = await getDataFromExcelFileU8Arr(u8aEmpty, { fmt: 'csv', valueToString: false })
            assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: '' }])
        })

        it(`should give '' as data when the worksheet has only an empty row and fmt is 'csv'`, async function() {
            let r = await getDataFromExcelFileU8Arr(u8aEmptyRow, { fmt: 'csv' })
            assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: '' }])
        })

        it(`should give [] as data when the worksheet is empty and fmt is 'array' or 'ltdt' (unchanged)`, async function() {
            for (let fmt of ['array', 'ltdt']) {
                let r = await getDataFromExcelFileU8Arr(u8aEmpty, { fmt })
                assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: [] }], fmt)
            }
        })

        it(`should keep the csv of a non-empty worksheet unchanged`, async function() {
            let r = await getDataFromExcelFileU8Arr(buildXlsx([[{ s: 'a' }], [{ s: '1' }]]), { fmt: 'csv' })
            assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: '"a"\r\n"1"\r\n' }])
        })

        //排程第920項c輪: fmt='csv'經getCsvStrFromData, 含雙引號之儲存格依RFC 4180寫為兩個雙引號, 讀回與儲存格相同
        it(`should escape '"' in cells so that the csv of fmt='csv' reads back the cell values`, async function() {
            let u8a = buildXlsx([[{ s: '5" pipe' }, { s: 'r1' }], [{ s: 'a,b' }, { s: '"' }]])
            let r = await getDataFromExcelFileU8Arr(u8a, { fmt: 'csv' })
            assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: '"5"" pipe","r1"\r\n"a,b",""""\r\n' }])
            assert.strict.deepStrictEqual(parseCsv(r[0].data), [['5" pipe', 'r1'], ['a,b', '"']])
        })
    })

    //opt.keepEmptyHeader: fmt='ltdt'時是否保留表頭為空白(空cell或轉字串後為'')之欄位; 預設false維持整欄跳過(新增此選項前之行為), true時依序命名為__EMPTY、__EMPTY_1…(同SheetJS之sheet_to_json), 命名與真實表頭相同者序號續增, 真實表頭不被改名
    //測試用xlsx一律合成: 以test/tools/buildXlsx.mjs(合併儲存格用opt.merges, 如Excel存檔只有左上角儲存格有值)或wsemi之寫Excel函數產生, 不用任何專案之真實資料
    describe(`duplicate headers (fmt='ltdt')`, function() {

        //規則5(sgud R-EXCEL-READ-01): 重複之表頭由左至右命名為'memo'、'memo_1'…, 各欄之值皆保留; 首次出現者不改名; 命名與任一真實表頭(含其右側者)或先前之命名相同時序號續增
        //heads為表頭列, 資料列各欄之值為'v0'、'v1'…(逐欄相異, 對錯欄即不符)
        let run = async (heads, opt) => {
            let u = buildXlsx([heads.map((h) => (h === null ? null : typeof h === 'string' ? { s: h } : h)), heads.map((h, i) => ({ s: `v${i}` }))])
            let r = await getDataFromExcelFileU8Arr(u, opt)
            return Object.entries(r[0].data[0])
        }
        let CASES = [
            [['memo', 'memo'], ['memo', 'memo_1']],
            [['memo', 'id', 'memo', 'memo'], ['memo', 'id', 'memo_1', 'memo_2']],
            [['memo', 'memo', 'memo_1'], ['memo', 'memo_2', 'memo_1']],
            [['memo_1', 'memo', 'memo'], ['memo_1', 'memo', 'memo_2']],
            [['memo', 'memo', 'memo', 'memo_2', 'memo_1'], ['memo', 'memo_3', 'memo_4', 'memo_2', 'memo_1']],
            [['a', 'a', 'a_1', 'a_1'], ['a', 'a_2', 'a_1', 'a_1_1']],
            [['a', 'a', 'a_1_1', 'a_1', 'a_1'], ['a', 'a_2', 'a_1_1', 'a_1', 'a_1_2']],
            [['a', 'A', 'a '], ['a', 'A', 'a ']],
            [['constructor', 'constructor', 'toString'], ['constructor', 'constructor_1', 'toString']],
            [[{ n: 5 }, { s: '5' }, { n: 5 }], ['5', '5_1', '5_2']],
            [[{ b: true }, { s: 'true' }], ['true', 'true_1']],
        ]
        for (let [heads, names] of CASES) {
            it(`should name ${JSON.stringify(heads)} as ${JSON.stringify(names)} and keep every value`, async function() {
                let sort = (ps) => ps.slice().sort((a, b) => (a[0] < b[0] ? -1 : 1)) //整數樣之鍵其列舉次序由語言決定, 故排序後比
                let exp = names.map((k, i) => [k, `v${i}`])
                for (let opt of [undefined, { valueToString: false }, { keepEmptyHeader: true }]) {
                    assert.strict.deepStrictEqual(sort(await run(heads, opt)), sort(exp))
                }
            })
        }

        it(`should leave the header row as is when fmt is 'array' or 'csv'`, async function() {
            let u = buildXlsx([[{ s: 'a' }, { s: 'a' }], [{ s: '1' }, { s: '2' }]])
            assert.strict.deepStrictEqual((await getDataFromExcelFileU8Arr(u, { fmt: 'array' }))[0].data, [['a', 'a'], ['1', '2']])
            assert.strict.deepStrictEqual((await getDataFromExcelFileU8Arr(u, { fmt: 'csv' }))[0].data.split('\r\n')[0], '"a","a"')
        })

        it(`should name 3000 columns with the same header in order`, async function() {
            let n = 3000
            let ps = await run(new Array(n).fill('a'))
            assert.strict.deepStrictEqual(ps.length, n)
            assert.strict.deepStrictEqual([ps[0], ps[1], ps[n - 1]], [['a', 'v0'], ['a_1', 'v1'], [`a_${n - 1}`, `v${n - 1}`]])
        })

    })

    describe(`opt.keepEmptyHeader (blank header columns, fmt='ltdt')`, function() {

        //跨欄表頭之表: 表頭'span'合併3欄(B1:D1, 內容為數值、文字、數值), 被合併之後2欄其表頭cell為空白; 欄數(5)與資料列數(3)取不相等, 各欄(含各列)之值逐筆相異
        let rowsRange = [
            [{ s: 'id' }, { s: 'span' }, null, null, { s: 'val' }],
            [{ s: 'r1' }, { n: 10 }, { s: 'a1' }, { n: 1.5 }, { n: 7 }],
            [{ s: 'r2' }, { n: 20 }, { s: 'a2' }, { n: 2.5 }, { n: 9 }],
            [{ s: 'r3' }, { n: 30 }, { s: 'a3' }, { n: 3.5 }, { n: 12 }],
        ]
        let u8aMerged = buildXlsx(rowsRange, { merges: ['B1:D1'] })
        let u8aPlain = buildXlsx(rowsRange) //同樣之空白表頭cell, 但未宣告合併
        let expDrop = [
            { 'id': 'r1', 'span': '10', 'val': '7' },
            { 'id': 'r2', 'span': '20', 'val': '9' },
            { 'id': 'r3', 'span': '30', 'val': '12' },
        ]
        let expKeep = [
            { 'id': 'r1', 'span': '10', '__EMPTY': 'a1', '__EMPTY_1': '1.5', 'val': '7' },
            { 'id': 'r2', 'span': '20', '__EMPTY': 'a2', '__EMPTY_1': '2.5', 'val': '9' },
            { 'id': 'r3', 'span': '30', '__EMPTY': 'a3', '__EMPTY_1': '3.5', 'val': '12' },
        ]
        let expKeepRaw = [
            { 'id': 'r1', 'span': 10, '__EMPTY': 'a1', '__EMPTY_1': 1.5, 'val': 7 },
            { 'id': 'r2', 'span': 20, '__EMPTY': 'a2', '__EMPTY_1': 2.5, 'val': 9 },
            { 'id': 'r3', 'span': 30, '__EMPTY': 'a3', '__EMPTY_1': 3.5, 'val': 12 },
        ]
        let get = getDataFromExcelFileU8Arr

        it(`fixture check: the blank-header columns hold values in the data rows (fmt='array' keeps them)`, async function() {
            //夾具鑑別力: 表頭列之B、C、D欄為['span','','']且C、D欄之資料列有值, 否則下列各案不具意義
            for (let u of [u8aMerged, u8aPlain]) {
                let r = await get(u, { fmt: 'array' })
                assert.strict.deepStrictEqual(r[0].data[0], ['id', 'span', '', '', 'val'])
                assert.strict.deepStrictEqual(r[0].data[1], ['r1', '10', 'a1', '1.5', '7'])
            }
        })

        it(`should drop the blank-header columns (same as before this option existed) when keepEmptyHeader is not given or is false`, async function() {
            //規則5(sgud R-EXCEL-READ-01): 預設(未給或false)之行為不變, 空表頭之欄位整欄跳過
            for (let u of [u8aMerged, u8aPlain]) {
                for (let opt of [undefined, {}, { fmt: 'ltdt' }, { keepEmptyHeader: false }, { fmt: 'ltdt', keepEmptyHeader: false }]) {
                    let r = await get(u, opt)
                    assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: expDrop }])
                }
            }
        })

        it(`should keep the blank-header columns named '__EMPTY' and '__EMPTY_1' with their values when keepEmptyHeader is true`, async function() {
            //規則6: 合併儲存格之表頭(被合併之欄表頭cell為空白), 與同樣空白但未合併者, 皆依由左至右之順序命名並保留值
            for (let u of [u8aMerged, u8aPlain]) {
                for (let opt of [{ keepEmptyHeader: true }, { fmt: 'ltdt', keepEmptyHeader: true }, { fmt: 'ltdt', valueToString: true, keepEmptyHeader: true }]) {
                    let r = await get(u, opt)
                    assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: expKeep }])
                    //欄位順序與表頭列之欄位順序相同
                    assert.strict.deepStrictEqual(Object.keys(r[0].data[0]), ['id', 'span', '__EMPTY', '__EMPTY_1', 'val'])
                }
            }
        })

        it(`should keep the blank-header columns with raw values when keepEmptyHeader is true and valueToString is false`, async function() {
            let r = await get(u8aMerged, { fmt: 'ltdt', valueToString: false, keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: expKeepRaw }])
            let r0 = await get(u8aMerged, { fmt: 'ltdt', valueToString: false })
            assert.strict.deepStrictEqual(r0[0].data.map((dt) => Object.keys(dt)), [['id', 'span', 'val'], ['id', 'span', 'val'], ['id', 'span', 'val']])
        })

        it(`should not let a generated name collide with a real header, including a real header on its right, and should not rename real headers`, async function() {
            //規則6(碰撞): 真實表頭'__EMPTY'(A欄)、'__EMPTY_2'(E欄)已存在, 空白表頭(B、D、F欄)依序取未被占用之名稱, 真實表頭之值不被覆蓋或改名
            let u = buildXlsx([
                [{ s: '__EMPTY' }, null, { s: 'x' }, null, { s: '__EMPTY_2' }, null],
                [{ s: 'a1' }, { s: 'b1' }, { s: 'c1' }, { s: 'd1' }, { s: 'e1' }, { s: 'f1' }],
                [{ s: 'a2' }, { s: 'b2' }, { s: 'c2' }, { s: 'd2' }, { s: 'e2' }, { s: 'f2' }],
            ])
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r[0].data, [
                { '__EMPTY': 'a1', '__EMPTY_1': 'b1', 'x': 'c1', '__EMPTY_3': 'd1', '__EMPTY_2': 'e1', '__EMPTY_4': 'f1' },
                { '__EMPTY': 'a2', '__EMPTY_1': 'b2', 'x': 'c2', '__EMPTY_3': 'd2', '__EMPTY_2': 'e2', '__EMPTY_4': 'f2' },
            ])
            assert.strict.deepStrictEqual(Object.keys(r[0].data[0]), ['__EMPTY', '__EMPTY_1', 'x', '__EMPTY_3', '__EMPTY_2', '__EMPTY_4'])
        })

        it(`should keep a real header '__EMPTY' on the right of a blank header (the blank one takes '__EMPTY_1')`, async function() {
            //與SheetJS之差異: SheetJS由左至右命名, 左側空白表頭先占'__EMPTY'而使右側真實表頭被改名為'__EMPTY_1'; 此處真實表頭不改名
            let u = buildXlsx([
                [null, { s: '__EMPTY' }],
                [{ s: 'l1' }, { s: 'r1' }],
            ])
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r[0].data, [{ '__EMPTY_1': 'l1', '__EMPTY': 'r1' }])
            let r0 = await get(u, { fmt: 'ltdt' })
            assert.strict.deepStrictEqual(r0[0].data, [{ '__EMPTY': 'r1' }])
        })

        it(`should treat a header converted to '' (invalid date) as blank, and a whitespace-only header as a real header`, async function() {
            //空表頭之定義不變: 空cell(null)或轉字串後為''(如日期格式之超大數值為無效日期); 只有空白字元之表頭為真實表頭(原樣為鍵)
            let u = buildXlsx([
                [{ s: 'make' }, { n: 1e12, fmt: 14 }, { s: ' ' }, { n: 45292, fmt: 14 }],
                [{ s: 'BMW' }, { n: 20 }, { n: 30 }, { n: 10 }],
            ])
            let r0 = await get(u, { fmt: 'ltdt' })
            assert.strict.deepStrictEqual(r0[0].data, [{ 'make': 'BMW', ' ': '30', '2024-01-01T00:00:00.000': '10' }])
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r[0].data, [{ 'make': 'BMW', '__EMPTY': '20', ' ': '30', '2024-01-01T00:00:00.000': '10' }])
        })

        it(`should keep omitting keys of blank cells and keeping '' cells under the named blank-header columns, and skip blank rows`, async function() {
            //命名後之欄位其儲存格語意不變: 空cell為略鍵, 空字串cell保留鍵且值為'', 全空列跳過; 表頭空白且各列皆空cell之欄(E欄)不產生鍵
            let u = buildXlsx([
                [{ s: 'a' }, null, { s: 'c' }, null, null],
                [{ s: 'a1' }, null, { s: 'c1' }, { s: '' }, null],
                [null, null, null, null, null],
                [{ s: 'a2' }, { s: 'b2' }, { s: 'c2' }, null, null],
            ])
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r[0].data, [
                { 'a': 'a1', 'c': 'c1', '__EMPTY_1': '' },
                { 'a': 'a2', '__EMPTY': 'b2', 'c': 'c2' },
            ])
            let r0 = await get(u, { fmt: 'ltdt' })
            assert.strict.deepStrictEqual(r0[0].data, [{ 'a': 'a1', 'c': 'c1' }, { 'a': 'a2', 'c': 'c2' }])
        })

        it(`should name the blank-header columns of each worksheet independently`, async function() {
            //各分頁各自由'__EMPTY'起算
            let wb = createExcelWorkbook()
            addExcelWorksheetFromData(wb, [['a', null, 'b'], [1, 2, 3]], 's1')
            addExcelWorksheetFromData(wb, [[null, null, 'c'], [4, 5, 6]], 's2')
            let u = await getExcelU8ArrFromWorkbook(wb)
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r, [
                { sheetname: 's1', data: [{ 'a': '1', '__EMPTY': '2', 'b': '3' }] },
                { sheetname: 's2', data: [{ '__EMPTY': '4', '__EMPTY_1': '5', 'c': '6' }] },
            ])
            let r0 = await get(u, { fmt: 'ltdt' })
            assert.strict.deepStrictEqual(r0, [
                { sheetname: 's1', data: [{ 'a': '1', 'b': '3' }] },
                { sheetname: 's2', data: [{ 'c': '6' }] },
            ])
        })

        it(`should name all columns when the first row is blank, and still give {} rows when keepEmptyHeader is not true`, async function() {
            //首列全空時每欄皆為空表頭: 預設各列為{}(不變), true時各欄以'__EMPTY'系名稱保留
            let u = buildXlsx([[null, null], [{ s: 'p1' }, { s: 'q1' }]])
            let r0 = await get(u, { fmt: 'ltdt' })
            assert.strict.deepStrictEqual(r0[0].data, [{}])
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r[0].data, [{ '__EMPTY': 'p1', '__EMPTY_1': 'q1' }])
        })

        it(`should give the same result as false when no header is blank, including a real header named '__EMPTY'`, async function() {
            //無空表頭時true無作用: 不新增欄位、不改既有鍵名(真實表頭恰為'__EMPTY'者亦不改名)
            let u = buildXlsx([
                [{ s: 'k1' }, { s: '__EMPTY' }, { s: 'k3' }],
                [{ s: 'v11' }, { s: 'v12' }, { s: 'v13' }],
                [{ s: 'v21' }, { s: 'v22' }, { s: 'v23' }],
            ])
            let exp = [
                { 'k1': 'v11', '__EMPTY': 'v12', 'k3': 'v13' },
                { 'k1': 'v21', '__EMPTY': 'v22', 'k3': 'v23' },
            ]
            for (let valueToString of [true, false]) {
                let r0 = await get(u, { fmt: 'ltdt', valueToString })
                let r = await get(u, { fmt: 'ltdt', valueToString, keepEmptyHeader: true })
                assert.strict.deepStrictEqual(r0, [{ sheetname: 'data', data: exp }])
                assert.strict.deepStrictEqual(r, r0)
            }
        })

        it(`should return the same data as false for a sheet with no rows or with only a header row when keepEmptyHeader is true`, async function() {
            //無列或只有表頭列之分頁: 無資料列故兩者結果相同(data為[]), 不因命名而產生列
            for (let rows of [[], [[{ s: 'a' }, null, { s: 'b' }]], [[null, null]]]) {
                let u = buildXlsx(rows)
                let r0 = await get(u, { fmt: 'ltdt' })
                let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
                assert.strict.deepStrictEqual(r0, [{ sheetname: 'data', data: [] }], JSON.stringify(rows))
                assert.strict.deepStrictEqual(r, r0, JSON.stringify(rows))
            }
        })

        it(`should number many blank headers consecutively across two digits and skip a number held by a real header`, async function() {
            //表頭列為id加13欄, 其中第5欄(k=4)為真實表頭'__EMPTY_10', 其餘12欄為空白表頭:依序'__EMPTY'、'__EMPTY_1'…'__EMPTY_9'後跳過被占用之'__EMPTY_10'而取'__EMPTY_11'、'__EMPTY_12'
            let head = [{ s: 'id' }]
            let row = [{ s: 'i1' }]
            for (let k = 0; k < 13; k++) {
                head.push(k === 4 ? { s: '__EMPTY_10' } : null)
                row.push({ s: `c${k}` })
            }
            let u = buildXlsx([head, row])
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r[0].data, [{
                'id': 'i1',
                '__EMPTY': 'c0',
                '__EMPTY_1': 'c1',
                '__EMPTY_2': 'c2',
                '__EMPTY_3': 'c3',
                '__EMPTY_10': 'c4',
                '__EMPTY_4': 'c5',
                '__EMPTY_5': 'c6',
                '__EMPTY_6': 'c7',
                '__EMPTY_7': 'c8',
                '__EMPTY_8': 'c9',
                '__EMPTY_9': 'c10',
                '__EMPTY_11': 'c11',
                '__EMPTY_12': 'c12',
            }])
            assert.strict.deepStrictEqual(Object.keys(r[0].data[0]), ['id', '__EMPTY', '__EMPTY_1', '__EMPTY_2', '__EMPTY_3', '__EMPTY_10', '__EMPTY_4', '__EMPTY_5', '__EMPTY_6', '__EMPTY_7', '__EMPTY_8', '__EMPTY_9', '__EMPTY_11', '__EMPTY_12'])
        })

        it(`should name the columns beyond the header row when a data row is wider than the header row`, async function() {
            //資料列較表頭列寬時, 超出表頭列之欄位其表頭cell為空(同空表頭之定義): false時整欄跳過, true時依序命名並保留值
            let u = buildXlsx([
                [{ s: 'h1' }, { s: 'h2' }],
                [{ s: 'p1' }, { s: 'q1' }, { s: 'x1' }, { s: 'y1' }],
                [{ s: 'p2' }, { s: 'q2' }, { s: 'x2' }, { s: 'y2' }],
            ])
            let r0 = await get(u, { fmt: 'ltdt' })
            assert.strict.deepStrictEqual(r0[0].data, [{ 'h1': 'p1', 'h2': 'q1' }, { 'h1': 'p2', 'h2': 'q2' }])
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r[0].data, [
                { 'h1': 'p1', 'h2': 'q1', '__EMPTY': 'x1', '__EMPTY_1': 'y1' },
                { 'h1': 'p2', 'h2': 'q2', '__EMPTY': 'x2', '__EMPTY_1': 'y2' },
            ])
        })

        it(`should check name collisions only against the real headers of the same worksheet`, async function() {
            //碰撞只對同一分頁之真實表頭: 分頁s1有真實表頭'__EMPTY', 分頁s2之空白表頭仍取'__EMPTY'(不受s1影響)
            let wb = createExcelWorkbook()
            addExcelWorksheetFromData(wb, [['__EMPTY', null], ['p1', 'q1']], 's1')
            addExcelWorksheetFromData(wb, [[null, 'x'], ['p2', 'q2']], 's2')
            let u = await getExcelU8ArrFromWorkbook(wb)
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r, [
                { sheetname: 's1', data: [{ '__EMPTY': 'p1', '__EMPTY_1': 'q1' }] },
                { sheetname: 's2', data: [{ '__EMPTY': 'p2', 'x': 'q2' }] },
            ])
        })

        it(`should read opt without modifying it (a frozen opt works and stays unchanged)`, async function() {
            //dspec V9: 不改寫呼叫端之opt
            let opt = Object.freeze({ fmt: 'ltdt', valueToString: true, keepEmptyHeader: true })
            let r = await get(u8aMerged, opt)
            assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: expKeep }])
            assert.strict.deepStrictEqual(opt, { fmt: 'ltdt', valueToString: true, keepEmptyHeader: true })
            let optBad = { keepEmptyHeader: 'true' }
            let r0 = await get(u8aMerged, optBad)
            assert.strict.deepStrictEqual(r0, [{ sheetname: 'data', data: expDrop }])
            assert.strict.deepStrictEqual(optBad, { keepEmptyHeader: 'true' })
        })

        it(`should name duplicate headers and blank headers independently when keepEmptyHeader is true`, async function() {
            //規則5、6: 重複表頭恆依序命名, 空白表頭只於keepEmptyHeader為true時命名; 兩者之命名互不相撞
            let u = buildXlsx([[{ s: 'a' }, { s: 'a' }, null], [{ s: '1' }, { s: '2' }, { s: '3' }]])
            let r0 = await get(u, { fmt: 'ltdt' })
            assert.strict.deepStrictEqual(r0[0].data, [{ 'a': '1', 'a_1': '2' }])
            let r = await get(u, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r[0].data, [{ 'a': '1', 'a_1': '2', '__EMPTY': '3' }])
            //真實表頭'__EMPTY'重複: 第2個命名為'__EMPTY_1', 空白表頭續取'__EMPTY_2'
            let u2 = buildXlsx([[{ s: '__EMPTY' }, { s: '__EMPTY' }, null], [{ s: '1' }, { s: '2' }, { s: '3' }]])
            let r2 = await get(u2, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r2[0].data, [{ '__EMPTY': '1', '__EMPTY_1': '2', '__EMPTY_2': '3' }])
            //說明所寫之次序: 先命名重複表頭, 再命名空白表頭; 各欄之值以欄位次序核對
            let u3 = buildXlsx([[null, { s: '__EMPTY' }, null, { s: '__EMPTY' }], [{ s: '1' }, { s: '2' }, { s: '3' }, { s: '4' }]])
            let r3 = await get(u3, { fmt: 'ltdt', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r3[0].data, [{ '__EMPTY_2': '1', '__EMPTY': '2', '__EMPTY_3': '3', '__EMPTY_1': '4' }])
        })

        it(`should not affect fmt='array' and fmt='csv'`, async function() {
            //規則6: array與csv本就保留全部欄位(空表頭為''), 本參數不影響其結果
            for (let u of [u8aMerged, u8aPlain]) {
                for (let fmt of ['array', 'csv']) {
                    for (let valueToString of [true, false]) {
                        let base = await get(u, { fmt, valueToString })
                        for (let keepEmptyHeader of [true, false]) {
                            let r = await get(u, { fmt, valueToString, keepEmptyHeader })
                            assert.strict.deepStrictEqual(r, base, `${fmt} ${valueToString} ${keepEmptyHeader}`)
                        }
                    }
                }
            }
            let ra = await get(u8aMerged, { fmt: 'array', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(ra[0].data[0], ['id', 'span', '', '', 'val'])
            let rc = await get(u8aMerged, { fmt: 'csv', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(rc[0].data.split('\r\n')[0], '"id","span","","","val"')
        })

        it(`should use the default false (no error object) when opt.keepEmptyHeader is not a boolean`, async function() {
            //規則6(dspec K3、V5、K5、B1): 非布林視為未給而改用預設false, 不報錯; 'true'、1、'y'、包裝物件皆非布林
            let vs = ['true', 'false', 'y', 'n', '', 1, 0, -1, null, undefined, {}, [], [true], NaN, Infinity, () => true, new Boolean(true)] // eslint-disable-line no-new-wrappers
            for (let i = 0; i < vs.length; i++) {
                let r = await get(u8aMerged, { fmt: 'ltdt', keepEmptyHeader: vs[i] })
                assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: expDrop }], `case ${i}`)
            }
        })

        it(`should treat opt null or a non-object as {} (keepEmptyHeader false) without throwing`, async function() {
            for (let v of [null, undefined, 5, 'x', true, []]) {
                let r = await get(u8aMerged, v)
                assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: expDrop }])
            }
        })

        it(`should honor keepEmptyHeader together with the other opts and keep the error object for an unreadable u8a`, async function() {
            //與fmt、valueToString之無效值並用: 各鍵獨立判定
            let r = await get(u8aMerged, { fmt: 'xxx', valueToString: 'y', keepEmptyHeader: true })
            assert.strict.deepStrictEqual(r, [{ sheetname: 'data', data: expKeep }])
            let logs = []
            let orig = console.log
            console.log = (...args) => {
                logs.push(args)
            }
            let re = null
            try {
                re = await get(new Uint8Array([1, 2, 3]), { fmt: 'ltdt', keepEmptyHeader: true })
            }
            finally {
                console.log = orig
            }
            assert.strict.deepStrictEqual(re, { error: 'invalid u8a: must be a readable Excel file' })
            assert.strict.deepStrictEqual(logs, [['error: invalid u8a: must be a readable Excel file']])
        })

    })

})
