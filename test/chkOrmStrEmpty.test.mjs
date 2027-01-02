/* eslint-disable no-new-wrappers */ //本檔刻意以包裝物件(new String)作為無效輸入
import assert from 'assert/strict'
import chkOrmStr from '../src/chkOrmStr.mjs'


//chkOrmStr(s, opt)之opt.empty: 嚴格等於false之自有資料屬性者, 空字串回傳'string is empty'; 其餘皆同預設(R-ORMSTR-01規則18)
describe(`chkOrmStr opt.empty`, function() {

    let E = { empty: false }

    it(`should return 'string is empty' only for the empty string when opt.empty is false`, function() {
        assert.equal(chkOrmStr('', E), 'string is empty')
        assert.equal(chkOrmStr('', { empty: false, nul: false }), 'string is empty')
        for (let s of ['a', ' ', '\t', '\u3000', '\u200b', '0', '中文']) {
            assert.equal(chkOrmStr(s, E), null, JSON.stringify(s))
        }
    })

    it(`should accept the empty string when opt.empty is not given, true or any other value`, function() {
        let acc = Object.defineProperty({}, 'empty', {
            enumerable: true,
            get: () => {
                throw new Error('must not be called')
            },
        })
        for (let opt of [undefined, null, {}, { nul: false }, { empty: true }, { empty: undefined }, { empty: null }, { empty: 0 }, { empty: '' }, { empty: 'false' }, Object.create({ empty: false }), acc]) {
            assert.equal(chkOrmStr('', opt), null)
        }
    })

    it(`should keep the other reasons and their order`, function() {
        for (let s of [undefined, null, 0, false, [], {}, new String('')]) {
            assert.equal(chkOrmStr(s, E), 'not a string')
        }
        assert.equal(chkOrmStr('\u0000', E), 'string contains NUL')
        assert.equal(chkOrmStr('\ud800', E), 'string contains lone surrogate')
        assert.equal(chkOrmStr('\ud800\u0000', E), 'string contains NUL')
        assert.equal(chkOrmStr('\u0000', { empty: false, nul: false }), null)
    })

    it(`should give the same result as the check written by the callers`, function() {
        let own = (s) => (s === '' ? 'string is empty' : chkOrmStr(s))
        for (let s of ['', 'a', ' ', '\u0000', 'a\udc00', '\u{1f600}', 1, null, undefined, new String('')]) {
            assert.equal(chkOrmStr(s, E), own(s))
        }
    })

})
