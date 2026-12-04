import assert from 'assert'
import addMinute from '../src/addMinute.mjs'
import addTimeCases from './tools/addTimeCases864.mjs'


//規格: JSDoc(時間字串加減分鐘, 每分鐘60000毫秒, 偏移不變, 同格式; 年份0000~9999; 無效回'')
describe(`addMinute`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(addMinute('2019-01-01T23:59:00', 1), '2019-01-02T00:00:00')
        assert.strict.deepStrictEqual(addMinute('2020-02-28T23:30:00+05:45', 30), '2020-02-29T00:00:00+05:45')
        assert.strict.deepStrictEqual(addMinute('2019-01-01T00:00:00', -1), '2018-12-31T23:59:00')
        assert.strict.deepStrictEqual(addMinute('9999-12-31T23:59:00', 1), '')
    })

    addTimeCases(addMinute, 60000)

})
