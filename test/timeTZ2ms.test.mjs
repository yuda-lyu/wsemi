import assert from 'assert'
import path from 'path'
import { pathToFileURL } from 'url'
import { spawnSync } from 'child_process'
import timeTZ2ms from '../src/timeTZ2ms.mjs'
import istimeTZ from '../src/istimeTZ.mjs'
import istimemsTZ from '../src/istimemsTZ.mjs'
import { hostileValues } from './tools/hostileValues.mjs'

/* eslint-disable no-new-wrappers */ //本檔刻意建立包裝物件以驗其處置(dspec §11 包裝物件)


//規格: 排程第920項b輪 timeTZ2ms(t) 之行為表(R-TIME-TZ2MS-01, sgud/rule/rulebook_helper.md); 每案標明對應之列
//  列1 istimeTZ(t)或istimemsTZ(t)為true → 牆鐘欄位減偏移之epoch毫秒數(與ISO 8601之Date.parse同值; 年份0000~0099不對映)
//  列2 其餘(不帶時區、只有日期、其他小數位數、無效偏移、無效日期、非字串、String包裝物件) → null, 永不拋錯
//  列3 結果不受執行環境之時區影響
//  列4 有效輸入之結果為有限數字(含0與負數), 無-0
//  列5 一次呼叫只解析一次(istimeTZ、istimemsTZ、timeTZ2ms共用_tz.parseTimeTZ)


//grid, 有效輸入之格: 年 × 月日 × 時刻 × 小數 × 偏移
function grid() {
    let years = ['0000', '0001', '0050', '0099', '0100', '1582', '1900', '1969', '1970', '2000', '2019', '2024', '2100', '9999']
    let mds = ['01-01', '02-28', '03-01', '06-15', '12-31']
    let hms = ['00:00:00', '08:00:00', '12:34:56', '23:59:59']
    let fracs = ['', '.000', '.123', '.999']
    let offs = ['Z', '+00:00', '-00:00', '+08:00', '-05:30', '+05:45', '+14:00', '-12:00', '+23:59', '-23:59']
    let r = []
    for (let y of years) {
        for (let md of mds) {
            for (let t of hms) {
                for (let f of fracs) {
                    for (let o of offs) {
                        r.push(`${y}-${md}T${t}${f}${o}`)
                    }
                }
            }
        }
    }
    //閏日
    for (let y of ['0000', '0004', '2000', '2024']) {
        r.push(`${y}-02-29T12:00:00Z`, `${y}-02-29T12:00:00.500+08:00`)
    }
    return r
}


describe(`timeTZ2ms`, function() {

    it(`列1: JSDoc範例之值`, function() {
        assert.strict.deepStrictEqual(timeTZ2ms('2019-01-01T08:00:00+08:00'), 1546300800000)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-01-01T00:00:00.123Z'), 1546300800123)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-01-01T00:00:00-05:30'), 1546320600000)
        assert.strict.deepStrictEqual(timeTZ2ms('1970-01-01T00:00:00Z'), 0)
        //紀元前後1毫秒(0附近之值不被當成0)
        assert.strict.deepStrictEqual(timeTZ2ms('1970-01-01T00:00:00.001Z'), 1)
        assert.strict.deepStrictEqual(timeTZ2ms('1970-01-01T08:00:00.001+08:00'), 1)
        assert.strict.deepStrictEqual(timeTZ2ms('1969-12-31T23:59:59.999Z'), -1)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-01-01T08:00:00'), null)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-01-01'), null)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-01-01T08:00:00+24:00'), null)
    })

    it(`列1、列4: 有效之格全部與Date.parse(ISO 8601)同值, 且為有限數字、無-0`, function() {
        let ss = grid()
        assert.strict.ok(ss.length > 10000, String(ss.length))
        for (let s of ss) {
            //前提: 格皆為有效輸入(否則對拍無意義)
            assert.strict.ok(istimeTZ(s) || istimemsTZ(s), s)
            let r = timeTZ2ms(s)
            let want = Date.parse(s)
            if (r !== want || !Number.isFinite(r) || Object.is(r, -0)) {
                assert.strict.fail(`${s}: got ${r}, want ${want}`)
            }
        }
    })

    it(`列1: 同一時刻之各種偏移寫法結果相同; 偏移之正負方向`, function() {
        let a = timeTZ2ms('2019-06-01T00:00:00Z')
        assert.strict.deepStrictEqual(timeTZ2ms('2019-06-01T08:00:00+08:00'), a)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-05-31T18:30:00-05:30'), a)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-06-01T00:00:00-00:00'), a)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-06-01T00:00:00.000+00:00'), a)
        //+08:00之牆鐘早於UTC 8小時
        assert.strict.deepStrictEqual(timeTZ2ms('2019-06-01T00:00:00+08:00'), a - 8 * 3600000)
        assert.strict.deepStrictEqual(timeTZ2ms('2019-06-01T00:00:00-23:59'), a + (23 * 60 + 59) * 60000)
    })

    it(`列1: 年份0000~0099不對映為1900~1999; 0000年之前一刻為負數`, function() {
        assert.strict.deepStrictEqual(timeTZ2ms('0050-06-01T00:00:00Z'), -60576249600000)
        assert.strict.deepStrictEqual(new Date(timeTZ2ms('0050-06-01T00:00:00Z')).getUTCFullYear(), 50)
        assert.strict.deepStrictEqual(timeTZ2ms('0000-01-01T00:00:00Z'), -62167219200000)
        assert.strict.deepStrictEqual(timeTZ2ms('0000-01-01T00:00:00+00:01'), -62167219200000 - 60000)
        assert.strict.deepStrictEqual(timeTZ2ms('9999-12-31T23:59:59.999-23:59'), Date.parse('9999-12-31T23:59:59.999-23:59'))
    })

    it(`列2: 無效之字串為null`, function() {
        let bads = [
            '', ' ', '2019-01-01', '2019-01-01T08:00:00', '2019-01-01T08:00:00.123', '2019-01-01T08:00', '2019-01-01T08:00Z',
            '2019-01-01T08:00:00+24:00', '2019-01-01T08:00:00+08:60', '2019-01-01T08:00:00+0800', '2019-01-01T08:00:00+08', '2019-01-01T08:00:00z',
            '2019-01-01T08:00:00|08:00', '2019-01-01T08:00:00.12Z', '2019-01-01T08:00:00.1234Z', '2019-01-01T08:00:00.Z',
            '2019-02-29T00:00:00Z', '1900-02-29T00:00:00Z', '2019-13-01T00:00:00Z', '2019-00-01T00:00:00Z', '2019-04-31T00:00:00Z', '2019-01-00T00:00:00Z',
            '2019-01-01T24:00:00Z', '2019-01-01T23:60:00Z', '2019-01-01T23:59:60Z',
            ' 2019-01-01T08:00:00Z', '2019-01-01T08:00:00Z ', '2019-01-01 08:00:00Z', '19-01-01T08:00:00Z', '+002019-01-01T08:00:00Z', '10000-01-01T00:00:00Z',
            '2019-01-01T08:00:00:789+08:00', 'abc', '1546300800000',
        ]
        for (let s of bads) {
            assert.strict.deepStrictEqual([s, timeTZ2ms(s)], [s, null])
        }
    })

    it(`列2: 非字串、String包裝物件、惡意值為null且不拋錯`, function() {
        for (let v of [undefined, null, 0, 1546300800000, NaN, true, {}, [], ['2019-01-01T08:00:00Z'], new Date(0), new String('2019-01-01T08:00:00Z'), () => '2019-01-01T08:00:00Z', 1n, Symbol('x')]) {
            assert.strict.deepStrictEqual(timeTZ2ms(v), null)
        }
        for (let h of hostileValues()) {
            let r
            assert.strict.doesNotThrow(() => {
                r = timeTZ2ms(h.value)
            }, h.name)
            assert.strict.deepStrictEqual([h.name, r], [h.name, null])
        }
    })

    it(`列1、列2: 與istimeTZ、istimemsTZ之判定一致(有效即數字、無效即null)`, function() {
        //含有效與無效之混合輸入
        let ss = ['2019-01-01T08:00:00Z', '2019-01-01T08:00:00.123+08:00', '2019-01-01T08:00:00', '2019-02-29T00:00:00Z', '2019-01-01T08:00:00+24:00', '2024-02-29T00:00:00.000-00:00']
        for (let s of ss) {
            let valid = istimeTZ(s) || istimemsTZ(s)
            assert.strict.deepStrictEqual([s, timeTZ2ms(s) !== null], [s, valid])
        }
    })

    it(`列1、列2: 三個函數之有效定義一致(時刻 × 小數位數 × 偏移寫法之全部組合): 有值若且唯若istimeTZ、istimemsTZ恰有一者為true`, function() {
        let walls = ['2019-01-01T08:00:00', '2024-02-29T23:59:59', '2019-02-29T00:00:00', '2019-01-01T24:00:00', '2019-01-01T23:59:60', '2019-01-01 08:00:00', '2019-01-01', '19-01-01T08:00:00']
        let fracs = ['', '.', '.1', '.12', '.123', '.1234', '.123456789', ':123']
        let offs = ['', 'Z', 'z', 'ZZ', '+08:00', '-00:00', '+23:59', '+24:00', '+08:60', '+0800', '+08', '+8:00', '|08:00', ' +08:00', '+08:00 ', '+08:00Z']
        let goodWalls = ['2019-01-01T08:00:00', '2024-02-29T23:59:59']
        let goodOffs = ['Z', '+08:00', '-00:00', '+23:59']
        let n = 0
        for (let w of walls) {
            for (let f of fracs) {
                for (let o of offs) {
                    let s = w + f + o
                    let good = goodWalls.includes(w) && goodOffs.includes(o)
                    let want = [good && f === '', good && f === '.123', good && (f === '' || f === '.123') ? Date.parse(s) : null]
                    assert.strict.deepStrictEqual([istimeTZ(s), istimemsTZ(s), timeTZ2ms(s)], want, JSON.stringify(s))
                    n += want[2] === null ? 0 : 1
                }
            }
        }
        assert.strict.deepStrictEqual(n, 16)
    })

    it(`列5: 一次呼叫只解析一次(以建立牆鐘時刻之次數計; 沒有有效偏移者不解析)`, function() {
        let org = Date.prototype.setUTCFullYear
        let n = 0
        let count = (f, s) => {
            n = 0
            f(s)
            return n
        }
        Date.prototype.setUTCFullYear = function(...args) { // eslint-disable-line no-extend-native
            n++
            return org.apply(this, args)
        }
        let got = {}
        try {
            for (let s of ['2019-01-01T08:00:00+08:00', '2019-01-01T08:00:00.123Z', '2019-02-29T08:00:00Z', '2019-01-01T08:00:00', '2019-01-01T08:00:00+24:00', 'abc']) {
                got[s] = [timeTZ2ms, istimeTZ, istimemsTZ].map((f) => count(f, s))
            }
        }
        finally {
            Date.prototype.setUTCFullYear = org // eslint-disable-line no-extend-native
        }
        assert.strict.deepStrictEqual(got, {
            '2019-01-01T08:00:00+08:00': [1, 1, 1],
            '2019-01-01T08:00:00.123Z': [1, 1, 1],
            '2019-02-29T08:00:00Z': [1, 1, 1],
            '2019-01-01T08:00:00': [0, 0, 0],
            '2019-01-01T08:00:00+24:00': [0, 0, 0],
            'abc': [0, 0, 0],
        })
    })

    it(`列3: 執行環境之時區不影響結果(子行程分別以TZ=UTC、Asia/Taipei、America/New_York、Australia/Lord_Howe計算)`, function() {
        let url = pathToFileURL(path.resolve('./src/timeTZ2ms.mjs')).href
        let ss = ['2019-03-10T02:30:00-05:00', '2019-11-03T01:30:00-04:00', '2019-06-01T00:00:00+08:00', '0050-06-01T00:00:00Z', '2019-01-01T00:00:00.123Z']
        let code = `import f from ${JSON.stringify(url)}; console.log(JSON.stringify(${JSON.stringify(ss)}.map((s) => f(s))))`
        let want = JSON.stringify(ss.map((s) => Date.parse(s)))
        for (let tz of ['UTC', 'Asia/Taipei', 'America/New_York', 'Australia/Lord_Howe']) {
            let cp = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, TZ: tz }, windowsHide: true, timeout: 30000 })
            assert.strict.deepStrictEqual([tz, String(cp.stdout).trim()], [tz, want], cp.stderr)
        }
    })

})
