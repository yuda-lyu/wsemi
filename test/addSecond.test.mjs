import assert from 'assert'
import addSecond from '../src/addSecond.mjs'
import addTimeCases from './tools/addTimeCases864.mjs'


//規格: JSDoc(時間字串加減秒, 每秒1000毫秒, 偏移不變, 同格式; 年份0000~9999; 無效回'')
describe(`addSecond`, function() {

    it(`should give the examples of the JSDoc`, function() {
        assert.strict.deepStrictEqual(addSecond('2019-01-01T23:59:59', 1), '2019-01-02T00:00:00')
        assert.strict.deepStrictEqual(addSecond('2019-12-31T23:59:59.999Z', '1'), '2020-01-01T00:00:00.999Z')
        assert.strict.deepStrictEqual(addSecond('0000-01-01T00:00:00', -1), '')
        assert.strict.deepStrictEqual(addSecond('2019-01-01T12:34:56+99:99', 1), '')
    })

    addTimeCases(addSecond, 1000)

})
