import path from 'path'
import assert from 'assert/strict'
import genTmpNameRule from '../src/genTmpNameRule.mjs'
import { tmpPathOf } from '../src/_fsSafe.mjs'
import { tmpNameOf, fitName } from '../src/_tmpName.mjs'


//規格: src/genTmpNameRule.mjs之JSDoc; 規則帳本R-FS-TMPRULE-01(sgud/rule/rulebook_fstmprule.md)
//  認得與不誤認之案取實際使用中之多種命名; 本套件寫檔所用之暫存名與預設規則為同一條, 由tmpPathOf之對拍驗
describe(`genTmpNameRule`, function() {

    //limited, Math.random之代用: 取用逾上限即拋錯, 使取亂碼之迴圈不結束時得到失敗而不是測試停住
    let orgRandom = Math.random
    let limited = (f) => {
        let n = 0
        return () => {
            if (++n > 1e6) {
                throw new Error('too many random numbers')
            }
            return f()
        }
    }
    beforeEach(function() {
        Math.random = limited(orgRandom)
    })
    afterEach(function() {
        Math.random = orgRandom
    })

    let test = () => {

        let ms = []

        let r = genTmpNameRule() //本套件寫檔函數所用之規則

        let p1 = r.parse('a.json.1234-mjw8k2ab-x9f2.tmp')
        // console.log('parse', p1)
        ms.push({ 'parse': p1 })

        let b1 = ['a.json.1234-mjw8k2ab-x9f2.tmp', 'report.2027-01-01.tmp', 'a.json'].map(r.is)
        // console.log('is', b1)
        ms.push({ 'is': b1 })

        let name = r.gen('a.json')
        // console.log('gen', name)
        ms.push({ 'gen then parse': r.parse(name).name })

        let job = genTmpNameRule('job_{pid}_{id:8}')
        let b2 = [job.gen(), 'job_report', 'job_12_x'].map(job.is)
        // console.log('own pattern', b2)
        ms.push({ 'own pattern': b2 })

        let e1 = null
        try {
            genTmpNameRule('{name}.tmp') //會認到使用者自己之檔案
        }
        catch (err) {
            e1 = err.message
        }
        // console.log('too wide', e1)
        ms.push({ 'too wide': e1 })

        // console.log('ms', ms)
        return ms
    }
    // parse { name: 'a.json', pid: 1234 }
    // is [ true, false, false ]
    // gen then parse a.json
    // own pattern [ true, false, false ]
    // too wide invalid pattern: must have {pid}, {time} or {id:N}
    let ms = [
        { 'parse': { name: 'a.json', pid: 1234 } },
        { 'is': [true, false, false] },
        { 'gen then parse': 'a.json' },
        { 'own pattern': [true, false, false] },
        { 'too wide': 'invalid pattern: must have {pid}, {time} or {id:N}' },
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, function() {
        assert.deepEqual(test(), ms)
    })

    //withRandom, 呼叫期間Math.random依序回傳所給之值(用盡後重複最後一個)
    let withRandom = (vs, f) => {
        let org = Math.random
        let i = 0
        Math.random = limited(() => vs[Math.min(i++, vs.length - 1)])
        try {
            return f()
        }
        finally {
            Math.random = org
        }
    }

    let thrown = (f) => {
        try {
            f()
        }
        catch (err) {
            return [err instanceof Error, err.message]
        }
        return null
    }

    describe(`names that are recognized and names that are not`, function() {

        let cases = [
            ['{name}.{pid}-{time}-{id:1-4}.tmp', [
                ['a.json.1234-mjw8k2ab-x9f2.tmp', 'a.json', 1234],
                ['a.json.1234-mjw8k2ab-x.tmp', 'a.json', 1234],
                ['測試 a.json.7-10mjw8k2a-X9f2.tmp', '測試 a.json', 7],
                ['a.1-mjw8k2ab-x.2-mjw8k2ab-y.tmp', 'a.1-mjw8k2ab-x', 2],
                ['a\nb.5-mjw8k2ab-x.tmp', 'a\nb', 5],
            ], ['report.2027-01-01.tmp', 'a.json', 'x.tmp', 'a.json.0-mjw8k2ab-x9f2.tmp', 'a.json.01-mjw8k2ab-x9f2.tmp', 'a.json.12345678901-mjw8k2ab-x9f2.tmp', 'a.json.1234-mjw8k2a-x9f2.tmp', 'a.json.1234-mjw8k2abcd-x9f2.tmp', 'a.json.1234-MJW8k2ab-x9f2.tmp', 'a.json.1234-mjw8k2ab-x9f2z.tmp', 'a.json.1234-mjw8k2ab-.tmp', 'a.json.1234-mjw8k2ab-x9f2.TMP', 'a.json.1234-mjw8k2ab-x9f2.tmp.bak', '.1234-mjw8k2ab-x9f2.tmp', 'd/a.1-mjw8k2ab-x.tmp']],
            ['job_{id:16}', [['job_A1b2C3d4E5f6G7h8', null, null]], ['job_report', 'job_', 'job_A1b2C3d4E5f6G7h', 'job_A1b2C3d4E5f6G7h89']],
            ['tmpl_{pid}.{id:8}.docx', [['tmpl_1234.aB3dE9kQ.docx', null, 1234]], ['tmpl_company.docx', 'tmpl_1234xaB3dE9kQ.docx', 'tmpl_1234.aB3dE9kQxdocx']],
            ['{name}.{pid}-{id:8}.tmp', [['canvas.node.1234-0a1b2c3d.tmp', 'canvas.node', 1234]], ['canvas.node.tmp']],
            [['{name}.{pid}.{id:8}.opts.json', '{name}.{pid}.{id:8}.out.json'], [['m.1234.aB3dE9kQ.opts.json', 'm', 1234], ['m.1234.aB3dE9kQ.out.json', 'm', 1234]], ['my.opts.json']],
            [['{pid}-{id:6}-{id:6}', '{pid}-{id:6}'], [['1234-0a1b2c-Ab3dE9', null, 1234], ['1234-Ab3dE9', null, 1234]], ['2027-01-02', '1234']],
            [['{name}.tmp-{pid}.json', '{name}.tmp-{pid}'], [['x.postfit.tmp-1234.json', 'x.postfit', 1234], ['fill_state.json.tmp-1234', 'fill_state.json', 1234]], ['fill_state.json', 'x.tmp-abc.json']],
            ['.tmp-{pid}-{id:8}', [['.tmp-1234-0a1b2c3d', null, 1234]], ['.tmp-note']],
            ['a+(b)[c]^$.{time}', [['a+(b)[c]^$.mjw8k2ab', null, null]], ['aa(b)c^$.mjw8k2ab', 'a+(b)[c]^$xmjw8k2ab']],
        ]
        for (let [pattern, yes, no] of cases) {

            it(`${JSON.stringify(pattern)}`, function() {
                let r = genTmpNameRule(pattern)
                for (let [s, name, pid] of yes) {
                    assert.deepEqual([s, r.is(s), r.parse(s)], [s, true, { name, pid }])
                }
                for (let s of no) {
                    assert.deepEqual([s, r.is(s), r.parse(s)], [s, false, null])
                }
            })

            it(`${JSON.stringify(pattern)}: every generated name is recognized, with the original name and the process id`, function() {
                let r = genTmpNameRule(pattern)
                let p = Array.isArray(pattern) ? pattern[0] : pattern
                let names = Array.from({ length: 500 }, () => r.gen('測試 a.json'))
                for (let s of names) {
                    assert.deepEqual(r.parse(s), { name: p.includes('{name}') ? '測試 a.json' : null, pid: p.includes('{pid}') ? process.pid : null }, s)
                }
                assert.ok(!/\{id/.test(p) || new Set(names).size > 490)
            })
        }

        it(`a process id above 2147483647 is unknown (null), the name is still recognized`, function() {
            let r = genTmpNameRule()
            assert.deepEqual(['2147483647', '2147483648', '9999999999'].map((v) => r.parse(`a.${v}-mjw8k2ab-x.tmp`)), [{ name: 'a', pid: 2147483647 }, { name: 'a', pid: null }, { name: 'a', pid: null }])
        })

        it(`the lowest process id, 1`, function() {
            assert.deepEqual([genTmpNameRule().parse('a.1-mjw8k2ab-x.tmp'), genTmpNameRule().parse('a.0-mjw8k2ab-x.tmp')], [{ name: 'a', pid: 1 }, null])
        })

        it(`a name with a separator of this system is not a file name and is not recognized`, function() {
            assert.deepEqual(['a/b.1-mjw8k2ab-x.tmp', 'a\\b.1-mjw8k2ab-x.tmp'].map(genTmpNameRule().is), [false, process.platform !== 'win32'])
        })

        it(`an array of patterns: a name that they read as different process ids has the id null, in any order`, function() {
            let ps = ['{name}.{pid}.tmp', '{name}.{pid}.{id:4}.tmp', '{name}.{id:4}.{id:4}.tmp']
            let parse = (ks, v) => genTmpNameRule(ks.map((k) => ps[k])).parse(v)
            assert.deepEqual([parse([0, 1], 'a.123.4567.tmp'), parse([1, 0], 'a.123.4567.tmp')], [{ name: 'a.123', pid: null }, { name: 'a', pid: null }])
            assert.deepEqual([parse([0, 1], 'a.123.tmp'), parse([0, 1], 'a.123.x4fz.tmp')], [{ name: 'a', pid: 123 }, { name: 'a', pid: 123 }])
            assert.deepEqual([parse([0, 0], 'a.123.tmp'), parse([1, 2], 'a.1234.abcd.tmp'), parse([2, 1], 'a.1234.abcd.tmp')], [{ name: 'a', pid: 123 }, { name: 'a', pid: null }, { name: 'a', pid: null }])
            assert.deepEqual(parse([0, 2, 0], 'a.1234.5678.tmp'), { name: 'a.1234', pid: null })
        })

        it(`only the text is looked at: a pattern without a fixed text of its own recognizes files of the user, as documented, one with such a text does not`, function() {
            //R-FS-TMPRULE-01規則5: 說明文字所舉之例須屬實
            let own = genTmpNameRule('{name}.myapp-{pid}-{id:8}.tmp')
            for (let [pattern, name] of [['{name}.{pid}', 'app.log.20261101'], ['{name}.{time}', 'README.markdown'], ['{name}.{id:1-4}', 'a.json']]) {
                assert.deepEqual([pattern, genTmpNameRule(pattern).is(name), own.is(name), genTmpNameRule().is(name)], [pattern, true, false, false])
            }
            assert.equal(own.is(own.gen('a.json')), true)
        })

        it(`a value that is not a string is not recognized, without an error`, function() {
            let r = genTmpNameRule()
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            for (let v of [undefined, null, 5, {}, [], ['a.1-mjw8k2ab-x.tmp'], new String('a.1-mjw8k2ab-x.tmp'), proxy]) { // eslint-disable-line no-new-wrappers
                assert.ok(r.is(v) === false && r.parse(v) === null)
            }
        })

    })

    describe(`pattern`, function() {

        let MSG = {
            val: 'invalid pattern: must be a non-empty string or a non-empty array of non-empty strings',
            tok: 'invalid pattern: tokens must be {name}, {pid}, {time}, {id:N} or {id:N-M}, N and M being 1 to 64 and N not greater than M',
            wide: 'invalid pattern: must have {pid}, {time} or {id:N}',
            twice: 'invalid pattern: must not repeat {name} or {pid}',
            adj: 'invalid pattern: {name}, {pid}, {time} and {id:N-M} must be separated by text having a character other than letters and digits',
            name: 'invalid pattern: must give a valid file name of at most 200 bytes excluding {name}',
        }

        it(`invalid patterns: a fixed message without the input`, function() {
            let cases = [
                ...[null, '', 5, true, {}, [], [''], ['{pid}', 5], [['{pid}']]].map((v) => [v, MSG.val]),
                ...['{foo}', '{name}.{foo}.{pid}', '{id}', '{id:0}', '{id:65}', '{id:4-2}', '{id:0-4}', '{id:1-65}', '{id:100}', '{id:-4}', '{id:4-}', '{ID:4}', '{pid }', '{pid', 'pid}-{id:4}', '{{pid}}', '{}'].map((v) => [v, MSG.tok]),
                ...['{name}.tmp', '{name}.part', 'a', '{name}'].map((v) => [v, MSG.wide]),
                ...['{pid}-{pid}', '{name}-{name}-{pid}'].map((v) => [v, MSG.twice]),
                ...['{name}{pid}', '{pid}{time}', '{name}a{pid}', '{pid}0{id:1-4}', '{time}{id:4}{pid}', '{id:1-2}x{id:1-2}'].map((v) => [v, MSG.adj]),
                ...['a/{pid}', 'a\\{pid}', 'a:{pid}', '{pid}.', '{pid} ', '{pid}*', `${'a'.repeat(191)}{pid}`, `${'中'.repeat(64)}{pid}`].map((v) => [v, MSG.name]),
                [['{pid}', '{name}.tmp'], MSG.wide],
            ]
            for (let [v, msg] of cases) {
                assert.deepEqual([JSON.stringify(v), thrown(() => genTmpNameRule(v))], [JSON.stringify(v), [true, msg]])
            }
        })

        it(`the same patterns are invalid on every platform`, function() {
            let d = Object.getOwnPropertyDescriptor(process, 'platform')
            for (let value of ['win32', 'linux', 'darwin']) {
                let rs = []
                try {
                    Object.defineProperty(process, 'platform', { ...d, value })
                    rs = ['con.{pid}', 'a:{pid}', '{pid}.'].map((v) => thrown(() => genTmpNameRule(v)))
                }
                finally {
                    Object.defineProperty(process, 'platform', d)
                }
                assert.deepEqual([value, rs], [value, new Array(3).fill([true, MSG.name])])
            }
        })

        it(`hasPid: whether one of the patterns has {pid}`, function() {
            assert.deepEqual([undefined, '{name}.{id:4}', ['{name}.{id:4}', '{time}'], ['{name}.{id:4}', '{pid}']].map((v) => genTmpNameRule(v).hasPid), [true, false, false, true])
        })

        it(`text before {name} that is a reserved name only without it is accepted`, function() {
            assert.deepEqual(genTmpNameRule('con{name}.{pid}').parse('cona.12'), { name: 'a', pid: 12 })
        })

        it(`patterns at the limits are accepted`, function() {
            for (let v of ['{id:1}', '{id:64}', '{id:1-64}', '{id:2-2}', '{pid}{id:4}', '{id:4}{pid}', '{time}{id:4}', '{name}.{id:4}', '{pid}_{time}', '{pid}0-{id:1-4}', `${'a'.repeat(190)}{pid}`, undefined]) {
                let r = genTmpNameRule(v)
                assert.equal(r.is(r.gen('a')), true, String(v))
            }
        })

        it(`changing the array afterwards does not change the rule`, function() {
            let ps = ['a-{pid}', 'b-{pid}']
            let r = genTmpNameRule(ps)
            ps.length = 0
            assert.deepEqual([r.is('a-1'), r.is('b-1'), r.gen()], [true, true, `a-${process.pid}`])
        })

    })

    describe(`gen`, function() {

        it(`a pattern with {name} needs a file name without a path, one without {name} does not look at it`, function() {
            let r = genTmpNameRule()
            for (let v of [undefined, null, '', 5, 'a/b', '/a', '.', '..', 'a\0']) {
                assert.deepEqual(thrown(() => r.gen(v)), [true, 'invalid name: must be a file name without a path'], String(v))
            }
            assert.equal(genTmpNameRule('a-{pid}').gen(null), `a-${process.pid}`)
        })

        it(`without a process object, as in a browser, or when it can not be read: the process id is 0, and such a name is not recognized`, function() {
            let d = Object.getOwnPropertyDescriptor(globalThis, 'process')
            let r = genTmpNameRule('{name}.{pid}.{id:2}')
            for (let v of [{ value: undefined, writable: true }, { value: {}, writable: true }, {
                get() {
                    throw new Error('x')
                },
            }]) {
                let s = ''
                try {
                    Object.defineProperty(globalThis, 'process', { configurable: true, ...v })
                    s = r.gen('a')
                }
                finally {
                    Object.defineProperty(globalThis, 'process', d)
                }
                assert.deepEqual([/^a\.0\.[0-9a-z]{2}$/.test(s), r.is(s)], [true, false], s)
            }
        })

        it(`{id:N} has exactly N characters also when the random number has a short fraction, {id:N-M} has N to M`, function() {
            //0.5之base36為'0.i', 0為'0'
            let gen = (p, vs) => withRandom(vs, () => genTmpNameRule(p).gen())
            assert.deepEqual([gen('{id:4}', [0.5]), gen('{id:4}', [0.5, 0, 0.5]), gen('{id:1-4}', [0.5]), gen('{id:1-4}', [0]), gen('{id:3-4}', [0.5]), gen('{id:1}', [0.123])], ['iiii', 'i0ii', 'i', '0', 'iii', '4'])
            let n = 0.123456789
            assert.deepEqual([gen('{id:1-4}', [n]), gen('{id:12}', [n]).length], [n.toString(36).slice(2, 6), 12])
        })

        it(`an original name that fits exactly is not changed, one byte more is shortened`, function() {
            let n = 'n'.repeat(251)
            assert.deepEqual([fitName(n, '', '.tmp') === `${n}.tmp`, fitName(`${n}n`, '', '.tmp') === `${n}.tmp`, fitName(`${n}nnnn`, '', '') === `${n}nnnn`], [true, true, true])
        })

        it(`a long original name is shortened so that the result has at most 255 bytes, without cutting a character, and is still recognized`, function() {
            let r = genTmpNameRule('x.{pid}.{name}.{id:8}.part')
            for (let name of ['a'.repeat(255), '中'.repeat(85), '😀'.repeat(63)]) {
                let s = r.gen(name)
                let q = r.parse(s)
                assert.ok(Buffer.byteLength(s) <= 255 && Buffer.byteLength(s) > 250)
                assert.ok(name.startsWith(q.name) && q.name.length > 0 && !/[\ud800-\udbff]$/.test(q.name))
            }
        })

    })

    describe(`the names this package writes with`, function() {

        it(`the temporary name of the writing functions is the default rule, with an unchanged format`, function() {
            let r = genTmpNameRule()
            let now = Date.now
            Date.now = () => 1798900000000
            try {
                for (let v of [0.123456789, 0.5, 0.999999, 1 / 36]) {
                    withRandom([v], () => {
                        let old = `.${process.pid}-${(1798900000000).toString(36)}-${v.toString(36).slice(2, 6)}.tmp` //原格式
                        assert.deepEqual([r.gen('a.json'), tmpPathOf('a.json'), tmpPathOf(path.join('d', 'a.json'))], [`a.json${old}`, `a.json${old}`, path.join('d', `a.json${old}`)])
                        for (let n of [200, 230, 240, 255, 300]) { //超過一段之上限者之截短亦同
                            assert.equal(tmpPathOf('a'.repeat(n)), tmpNameOf('a'.repeat(n), old))
                        }
                    })
                }
            }
            finally {
                Date.now = now
            }
        })

        it(`a second name of the same call is not the one given to avoid`, function() {
            let first = withRandom([0.5], () => tmpPathOf('a'))
            let now = Date.now
            let t = parseInt(/-([0-9a-z]+)-/.exec(first)[1], 36)
            Date.now = () => t
            try {
                let second = withRandom([0.5, 0.25], () => tmpPathOf('a', first))
                assert.deepEqual([second === first, genTmpNameRule().is(second)], [false, true])
            }
            finally {
                Date.now = now
            }
        })

    })

})
