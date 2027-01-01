import fs from 'fs'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import writeXlsxSafe from '../src/_writeXlsxSafe.mjs'
import getExcelU8ArrFromData from '../src/getExcelU8ArrFromData.mjs'
import getExcelU8ArrFromWorkbook from '../src/getExcelU8ArrFromWorkbook.mjs'
import downloadExcelFileFromData from '../src/downloadExcelFileFromData.mjs'


//xlsx一個分頁至多1048576列(含表頭): 超過者寫得出而Excel讀不回, 故不寫檔而回{ error }
//  以稀疏陣列(只有length, 沒有元素)驗: 未超過者通過列數檢查後由寫檔器拒絕(第一列不是陣列), 得另一訊息, 兩者可區分而不實際寫出百萬列


let N = 1048576
let MSG = (name) => ({ error: `invalid ${name}: must have at most 1048576 rows per sheet including the header row` })
let PASSED = { error: 'passed the row check' }
let chk = (...sheets) => writeXlsxSafe({ sheets: sheets.map((s, i) => ({ name: `s${i}`, ...s })) }, 'L', PASSED.error)
let fdTmp = join(dirname(fileURLToPath(import.meta.url)), '_tmp', 'writeXlsxRows') //測試夾具, after刪除


describe(`xlsx rows per sheet`, function() {

    this.timeout(60000)

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it(`should accept 1048576 rows and refuse 1048577 rows of a sheet of row arrays`, async function() {
        assert.deepEqual(await chk({ rows: new Array(N) }), PASSED)
        assert.deepEqual(await chk({ rows: new Array(N + 1) }), MSG('data'))
    })

    it(`should count the header row of a sheet of object rows, only when a column has a header`, async function() {
        let H = [{ key: 'a' }, { key: 'b', header: 'b' }]
        let K = [{ key: 'a' }]
        assert.deepEqual(await chk({ data: new Array(N - 1), columns: H }), PASSED)
        assert.deepEqual(await chk({ data: new Array(N), columns: H }), MSG('data'))
        assert.deepEqual(await chk({ data: new Array(N), columns: K }), PASSED)
        assert.deepEqual(await chk({ data: new Array(N + 1), columns: K }), MSG('data'))
    })

    it(`should use data and columns rather than rows when a sheet has both, as the writer does`, async function() {
        assert.ok(await chk({ data: [{ a: 1 }], columns: [{ key: 'a', header: 'a' }], rows: new Array(N + 1).fill([]) }) instanceof Uint8Array)
        assert.ok(await chk({ data: new Array(N + 1), rows: [['a']] }) instanceof Uint8Array) //沒有columns者取rows
    })

    it(`should count the rows given by cells`, async function() {
        let cells = (...rs) => new Map(rs.map((r) => [`${r},0`, { value: 1 }]))
        assert.deepEqual(await chk({ rows: [['a']], cells: cells(0, N, 1) }), MSG('data'))
        assert.ok(await chk({ rows: [['a']], cells: cells(0, 5, 1) }) instanceof Uint8Array)
    })

    it(`should check every sheet`, async function() {
        assert.deepEqual(await chk({ rows: [['a']] }, { rows: new Array(N + 1) }), MSG('data'))
        assert.ok(await chk({ rows: [['a']] }, { rows: [['b']] }) instanceof Uint8Array)
    })

    it(`getExcelU8ArrFromWorkbook should name wb.sheets, getExcelU8ArrFromData and downloadExcelFileFromData should name data`, async function() {
        assert.deepEqual(await getExcelU8ArrFromWorkbook({ sheets: [{ name: 'a', rows: new Array(N + 1) }] }), MSG('wb.sheets'))
        assert.deepEqual(await getExcelU8ArrFromData(new Array(N + 1).fill(['a'])), MSG('data'))
        assert.deepEqual(await getExcelU8ArrFromData(new Array(N).fill({ a: 1 })), MSG('data')) //物件列另有表頭1列
        fs.mkdirSync(fdTmp, { recursive: true })
        let r = await downloadExcelFileFromData(join(fdTmp, 'a.xlsx'), 's', new Array(N + 1).fill(['a'])).then((v) => v, (e) => e)
        assert.deepEqual(r, MSG('data'))
        assert.deepEqual(fs.readdirSync(fdTmp), [])
    })

})
