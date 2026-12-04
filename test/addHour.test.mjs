import assert from 'assert'
import addHour from '../src/addHour.mjs'
import addTimeCases from './tools/addTimeCases864.mjs'


//規格: JSDoc(時間字串加減小時, 每小時3600000毫秒, 偏移不變, 同格式; 年份0000~9999; 無效回'')
describe(`addHour`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(addHour('2019-01-01T23:30:00', 1), '2019-01-02T00:30:00')
        assert.strict.deepStrictEqual(addHour('2019-01-01T00:00:00Z', -1), '2018-12-31T23:00:00Z')
        assert.strict.deepStrictEqual(addHour('2019-01-01T08:00:00.123+08:00', '8'), '2019-01-01T16:00:00.123+08:00')
        assert.strict.deepStrictEqual(addHour('2019-01-01T00:00:00', 1.5), '')
    })

    addTimeCases(addHour, 3600000)

})
