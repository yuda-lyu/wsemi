import assert from 'assert'
import { parseCsv } from 'hucre/csv'
import getCsvStrFromData from '../src/getCsvStrFromData.mjs'
import { NON_ARR } from './tools/diffInputKit.mjs'


describe(`getCsvStrFromData`, function() {
    let data = [
        ['a', '123', 456],
        [null, 'abc123', '', 111.222333],
        [5, '\r\n', true, 'false'],
    ]
    let cdata = JSON.stringify(data)
    let ccsv = getCsvStrFromData(data)

    it(`should return ${ccsv} when input ${cdata}`, function() {
        let r = getCsvStrFromData(data)
        assert.strict.deepStrictEqual(r, ccsv)
    })

    //第221項第六項(dspec §11第6項, 使用者2026-11-03): 空陣列為合法資料(內容為空), 不是失敗(原回{ error: 'no data' })
    describe(`empty array is valid data (ws286d)`, function() {
        let BOM = String.fromCodePoint(0xfeff) //U+FEFF, 以碼位表示避免檔內出現不可見字元

        it(`should return a string with only the BOM when input [] (bom is on by default)`, function() {
            let r = getCsvStrFromData([])
            assert.strict.deepStrictEqual(r, BOM)
            assert.strict.deepStrictEqual(r.length, 1)
        })

        it(`should return a string with only the BOM when input [], true`, function() {
            assert.strict.deepStrictEqual(getCsvStrFromData([], true), BOM)
        })

        it(`should return '' when input [], false`, function() {
            let r = getCsvStrFromData([], false)
            assert.strict.deepStrictEqual(r, '')
        })

        it(`should return a string (not an error object) when input []`, function() {
            for (let v of [getCsvStrFromData([]), getCsvStrFromData([], false)]) {
                assert.strict.deepStrictEqual(typeof v, 'string')
            }
        })

        it(`should follow the same bom rule as a non-empty array`, function() {
            assert.strict.deepStrictEqual(getCsvStrFromData([[1]]).startsWith(BOM), true)
            assert.strict.deepStrictEqual(getCsvStrFromData([[1]], false).startsWith(BOM), false)
            assert.strict.deepStrictEqual(getCsvStrFromData([[1]], false), '1\r\n')
        })

        //非陣列維持為失敗(不變)
        for (let [lb, v] of NON_ARR) {
            it(`should return { error: 'invalid data: must be an array of non-empty rows' } when input ${lb} (channel unchanged; message ws492j V19, formerly 'no data')`, function() {
                assert.strict.deepStrictEqual(getCsvStrFromData(v), { error: 'invalid data: must be an array of non-empty rows' })
                assert.strict.deepStrictEqual(getCsvStrFromData(v, false), { error: 'invalid data: must be an array of non-empty rows' })
            })
        }

        //不在本輪: 非空而無效之陣列維持為失敗
        it(`should keep non-empty invalid arrays as { error: 'invalid data: must be an array of non-empty rows' } (channel unchanged; message ws492j V19, formerly 'no data')`, function() {
            for (let v of [[{}], [null], [''], [[]]]) {
                assert.strict.deepStrictEqual(getCsvStrFromData(v), { error: 'invalid data: must be an array of non-empty rows' })
            }
        })
    })

    //RFC 4180 §2第7點(排程第920項c輪, 第998項高5): 以雙引號包住之字串格, 內含之雙引號寫為兩個雙引號; 讀回端用hucre之parseCsv(wsemi之相依)
    //  格內之換行(\r\n、\r、\n)維持既有行為: 移除(JSDoc之例'\r\n'為""), 故往返之期望為移除換行後之字串
    describe(`escape double quotes in quoted string cells (RFC 4180)`, function() {
        let noEol = (s) => s.replace(/\r\n|\r|\n/g, '')
        //expectBack, 期望之讀回值: 字串格移除換行, 布林為'true'或'false', 數字為其字串, null為''
        let expectBack = (rows) => rows.map((row) => row.map((v) => (typeof v === 'string' ? noEol(v) : v === null ? '' : String(v))))

        it(`should write each '"' inside a string cell as '""'`, function() {
            assert.strict.deepStrictEqual(getCsvStrFromData([['5" pipe', 'r1']], false), '"5"" pipe","r1"\r\n')
            assert.strict.deepStrictEqual(getCsvStrFromData([['"', '""', 'a"b"c']], false), '"""","""""","a""b""c"\r\n')
        })

        it(`should keep strings without '"' as before (comma, empty string, spaces)`, function() {
            assert.strict.deepStrictEqual(getCsvStrFromData([['a,b', '', ' x ']], false), '"a,b",""," x "\r\n')
        })

        it(`should keep numbers, booleans, null unquoted`, function() {
            assert.strict.deepStrictEqual(getCsvStrFromData([[1.5, true, false, null, 'q"']], false), '1.5,true,false,,"q"""\r\n')
        })

        it(`should read back the same rows and columns when cells contain '"', ',', line breaks or are empty`, function() {
            let rows = [
                ['5" pipe', 'r1'],
                ['a,b', 'c"d,e'],
                ['"', '""'],
                ['', '"'],
                ['line1\nline2', 'x\r\ny'],
                ['z\r', '"\r\n"'],
                ['"starts', 'ends"'],
                ['中"文', '😀"'],
            ]
            for (let bom of [false, true]) {
                let csv = getCsvStrFromData(rows, bom)
                assert.strict.deepStrictEqual(parseCsv(csv), expectBack(rows))
            }
        })

        it(`should read back what was written for 500 random rows (seeded)`, function() {
            let seed = 920
            let rnd = () => {
                seed = (seed * 1103515245 + 12345) % 2147483648
                return Math.floor(seed / 65536) % 32768
            }
            let atoms = ['"', '"', ',', 'a', ' ', '中', '\t', ';', '\n', '\r', '\r\n', '']
            let cell = () => {
                let s = ''
                let n = rnd() % 6
                for (let i = 0; i < n; i++) {
                    s += atoms[rnd() % atoms.length]
                }
                return s
            }
            let rows = []
            for (let i = 0; i < 500; i++) {
                rows.push([cell(), cell(), cell()])
            }
            assert.strict.ok(rows.some((r) => r.some((v) => v.includes('"') && v.includes(','))), 'corpus: cells with both quote and comma')
            assert.strict.deepStrictEqual(parseCsv(getCsvStrFromData(rows, false)), expectBack(rows))
        })
    })

    //非字串格(排程第1013項): 轉出之文字含','、'"'、CR、LF者與字串格同處理(移除換行、'"'加倍、加引號); 不含者維持不加引號
    //  實際能轉出此類文字之非字串格: 包裝物件String、Symbol與其包裝物件(一般物件、自帶toString之物件等經cstr為''); 讀回端用hucre之parseCsv
    describe(`quote non-string cells whose converted text needs quoting (ws1208)`, function() {
        let SW = (s) => new String(s) // eslint-disable-line no-new-wrappers

        it(`should quote a String wrapper cell like a string cell (comma, quote, line breaks)`, function() {
            assert.strict.deepStrictEqual(getCsvStrFromData([[SW('x,"y\r\nz'), 'r']], false), '"x,""yz","r"\r\n')
            assert.strict.deepStrictEqual(getCsvStrFromData([[SW('a,b'), SW('"'), SW('c\rd'), SW('e\nf')]], false), '"a,b","""","cd","ef"\r\n')
        })

        it(`should quote a Symbol cell and a Symbol wrapper cell whose text needs quoting`, function() {
            assert.strict.deepStrictEqual(getCsvStrFromData([[Symbol('s,"t'), Object(Symbol('u,v'))]], false), '"Symbol(s,""t)","Symbol(u,v)"\r\n')
            assert.strict.deepStrictEqual(getCsvStrFromData([[Symbol('a\nb')]], false), '"Symbol(ab)"\r\n')
        })

        it(`should keep non-string cells without those characters unquoted (unchanged)`, function() {
            let o = { toString: () => 'a,b' } //一般物件經cstr為''
            assert.strict.deepStrictEqual(getCsvStrFromData([[SW('abc'), SW(' x '), Symbol('plain'), 1.5, -0, 10n, true, null, undefined, o, {}, []]], false), 'abc, x ,Symbol(plain),1.5,0,10,true,,,,,\r\n')
            //布林包裝物件不是布林格, cstr不收布林而為空字串(原行為)
            assert.strict.deepStrictEqual(getCsvStrFromData([[new Boolean(true), new Boolean(false), new Number(2)]], false), ',,2\r\n') // eslint-disable-line no-new-wrappers
        })

        it(`should read back the converted texts with the same rows and columns`, function() {
            let rows = [
                [SW('5" pipe'), 'r1', 1],
                [Symbol('a,b'), SW('c"d,e'), Object(Symbol('f"g'))],
                [SW('line1\nline2'), SW('x\r\ny'), SW('"\r\n"')],
                [SW(''), SW(' '), 'end'],
            ]
            let noEol = (s) => s.replace(/\r\n|\r|\n/g, '')
            let text = (v) => String(v.valueOf()) //Symbol包裝物件不可直接String(), 先取原始值
            let expected = rows.map((row) => row.map((v) => noEol(text(v))))
            for (let bom of [false, true]) {
                assert.strict.deepStrictEqual(parseCsv(getCsvStrFromData(rows, bom)), expected)
            }
        })
    })

})
