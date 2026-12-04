import assert from 'assert'
import vm from 'vm'
import date2str from '../src/date2str.mjs'
import datems2str from '../src/datems2str.mjs'
import date2strTZ from '../src/date2strTZ.mjs'
import datems2strTZ from '../src/datems2strTZ.mjs'
import date2dayTZ from '../src/date2dayTZ.mjs'


//規則R-TIME-CALC-01(時刻輸入, 排程第868項): date2str、datems2str、date2strTZ、datems2strTZ、date2dayTZ只收有限之原始數字(epoch毫秒)與有效之Date;
//  數字字串、時間字串與其他型別一律無效而回''. 本表為_instant之型別全集


let fns = [
    ['date2str', (v) => date2str(v)],
    ['datems2str', (v) => datems2str(v)],
    ['date2strTZ', (v) => date2strTZ(v, 'Asia/Taipei')],
    ['datems2strTZ', (v) => datems2strTZ(v, 'Asia/Taipei')],
    ['date2dayTZ', (v) => date2dayTZ(v, 'Asia/Taipei')],
]


//標籤以索引表示(不以String(v), 避免Symbol與已撤銷之Proxy拋錯)
function rejected() {
    let r = Proxy.revocable(new Date(0), {})
    r.revoke()
    return [
        //數字字串(修前當毫秒)
        '0', '2026', '20260101', '1546300800000', ' 12 ', '-1', '+5', '.5', '5.', '1e3', '1E+3', '\t7\n',
        //時間字串(既有規格未收)
        '2026-01-01', '2026-01-01T00:00:00', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00.000+08:00', '2026/01/01',
        //非數字字串
        '', ' ', 'abc', '0x10', '1e400',
        //其他型別
        // eslint-disable-next-line no-new-wrappers
        new Number(0), new String('0'),
        NaN, Infinity, -Infinity, 8.64e15 + 1, -8.64e15 - 1,
        new Date(NaN), 1n, true, false, null, undefined, {}, [], [0], () => 0, Symbol('x'),
        { [Symbol.toStringTag]: 'Date', getTime: () => 0 }, new Proxy(new Date(0), {}), r.proxy,
    ]
}


describe(`時刻輸入之型別全集(第868項)`, function() {

    for (let [name, run] of fns) {
        it(`${name}: 數字字串、時間字串與非Date非有限數字一律回''且不拋錯`, function() {
            rejected().forEach((v, i) => {
                let out
                assert.doesNotThrow(() => {
                    out = run(v)
                }, `#${i}`)
                assert.ok(out === '', `#${i} -> ${typeof out === 'string' ? out : 'non-string'}`)
            })
        })

        it(`${name}: 有限數字(含-0、小數截去)與有效Date(含他realm)照舊`, function() {
            let base = run(1546300800000)
            assert.ok(base !== '')
            assert.strictEqual(run(new Date(1546300800000)), base)
            assert.strictEqual(run(vm.runInNewContext('new Date(1546300800000)')), base)
            assert.strictEqual(run(1546300800000.9), base)
            assert.strictEqual(run(-0), run(0))
            assert.strictEqual(run(-0.9), run(0)) //小數向0截去
            assert.ok(run(0) !== '')
        })
    }

})
