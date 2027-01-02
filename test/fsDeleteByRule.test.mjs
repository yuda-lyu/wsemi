import fs from 'fs'
import os from 'os'
import path from 'path'
import vm from 'vm'
import assert from 'assert/strict'
import { spawn, execFileSync } from 'child_process'
import fsDeleteByRule from '../src/fsDeleteByRule.mjs'
import genTmpNameRule from '../src/genTmpNameRule.mjs'
import { makeMountLink } from './tools/linkSandbox.mjs'


//規格: src/fsDeleteByRule.mjs之JSDoc; 規則帳本R-FS-DELBYRULE-01(sgud/rule/rulebook_fstmprule.md)
//  真實之刪除只於本檔自建之夾具內進行; 磁碟根、分享根、'.'、'..'、工作目錄與家目錄及其上層一律以只記錄之替身呼叫
//  已結束之行程以極大而不存在之編號(2147483647)代表, 執行中者以本行程代表
describe(`fsDeleteByRule`, function() {
    this.timeout(60000)

    let DEAD = 2147483647
    let HOUR = 3600 * 1000

    let root = path.resolve('./test/_tmp/fsDeleteByRule')
    let fd = ''
    let n = 0
    let P = (...s) => path.join(fd, ...s)
    let ls = (p = fd) => fs.readdirSync(p).sort()

    //put, 建立檔案(名稱以'/'結尾者為資料夾)並設定其修改時間為ageMs之前
    let put = (name, ageMs = 0, text = 'x') => {
        let fp = P(name)
        if (name.endsWith('/')) {
            fs.mkdirSync(fp, { recursive: true })
        }
        else {
            fs.mkdirSync(path.dirname(fp), { recursive: true })
            fs.writeFileSync(fp, text)
        }
        let t = new Date(Date.now() - ageMs)
        fs.utimesSync(fp, t, t)
        return fp
    }

    //brief, 結果物件轉可比對之純值
    let brief = (r) => r.error ? { error: r.error instanceof Error ? [r.error.message, r.error.code] : r.error } : { removed: [...r.success.removed].sort(), failed: r.success.failed.map((v) => [v.name, v.error.code, v.error.message]) }

    //withFs, 呼叫期間以替身取代fs之方法(同步, 結束即還原)
    let withFs = (over, f) => {
        let org = {}
        for (let k of Object.keys(over)) {
            org[k] = fs[k]
            fs[k] = over[k](org[k])
        }
        try {
            return f()
        }
        finally {
            Object.assign(fs, org)
        }
    }

    //WRITES, 全部寫入與刪除類方法; recOnly為只記錄而不動作之替身
    let WRITES = ['rmSync', 'rmdirSync', 'unlinkSync', 'renameSync', 'mkdirSync', 'writeFileSync', 'appendFileSync', 'copyFileSync', 'cpSync', 'symlinkSync', 'linkSync', 'truncateSync', 'chmodSync', 'utimesSync', 'openSync', 'mkdtempSync']
    let recOnly = (calls) => Object.fromEntries(WRITES.map((k) => [k, () => (...a) => {
        calls.push([k, a[0]])
    }]))

    before(function() {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(root, { recursive: true })
    })
    beforeEach(function() {
        fd = path.join(root, `k${++n}`)
        fs.mkdirSync(fd)
    })
    after(function() {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    let test = () => {

        let ms = []

        let fdt = './_test_fsDeleteByRule'
        fs.mkdirSync(fdt)
        let old = new Date(Date.now() - 40 * 24 * 3600 * 1000)
        for (let name of ['a.json', `a.json.${DEAD}-mjw8k2ab-x9f2.tmp`, `b.json.${process.pid}-mjw8k2ab-x9f2.tmp`, 'old.log', 'new.log']) {
            fs.writeFileSync(`${fdt}/${name}`, 'x')
        }
        fs.utimesSync(`${fdt}/old.log`, old, old)

        //建立者已結束之暫存檔
        let r1 = fsDeleteByRule(fdt, { match: genTmpNameRule(), usePid: true })
        // console.log('temporary files', r1)
        ms.push({ 'temporary files': r1 })

        //超過30天之記錄檔
        let r2 = fsDeleteByRule(fdt, { match: /\.log$/, msAge: 30 * 24 * 3600 * 1000, kind: 'file' })
        // console.log('old logs', r2)
        ms.push({ 'old logs': r2 })

        //沒有條件, 鍵名打錯
        let r3 = fsDeleteByRule(fdt, {})
        // console.log('no rule', r3)
        ms.push({ 'no rule': r3 })
        let r4 = fsDeleteByRule(fdt, { msAge: 1, usepid: true })
        // console.log('wrong key', r4)
        ms.push({ 'wrong key': typeof r4.error })

        let names = fs.readdirSync(fdt).filter((v) => !v.startsWith('b.json'))
        // console.log('left', names)
        ms.push({ 'left': names })

        fs.rmSync(fdt, { recursive: true }) //刪除臨時任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // temporary files { success: { removed: [ 'a.json.2147483647-mjw8k2ab-x9f2.tmp' ], failed: [] } }
    // old logs { success: { removed: [ 'old.log' ], failed: [] } }
    // no rule { error: 'invalid opt: must have at least one of match, msAge and usePid' }
    // wrong key string
    // left [ 'a.json', 'new.log' ]
    let ms = [
        { 'temporary files': { success: { removed: ['a.json.2147483647-mjw8k2ab-x9f2.tmp'], failed: [] } } },
        { 'old logs': { success: { removed: ['old.log'], failed: [] } } },
        { 'no rule': { error: 'invalid opt: must have at least one of match, msAge and usePid' } },
        { 'wrong key': 'string' },
        { 'left': ['a.json', 'new.log'] },
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, function() {
        assert.deepEqual(test(), ms)
    })

    describe(`conditions that are missing or invalid: an error, and nothing is deleted`, function() {

        let NO_RULE = 'invalid opt: must have at least one of match, msAge and usePid'
        let MATCH = 'invalid opt.match: must be a RegExp, a function or a rule object from genTmpNameRule'
        let AGE = 'invalid opt.msAge: must be a number greater than 0'
        let PID = 'invalid opt.usePid: must be a boolean'
        let PID_MATCH = 'invalid opt.usePid: needs opt.match to be a rule object from genTmpNameRule with {pid} or a RegExp with a named group pid'
        let ALIVE = 'invalid opt.isAlive: must be a function'
        let KIND = 'invalid opt.kind: must be one of any, file, folder, link'
        let yes = () => true
        let rule = { is: yes, parse: () => ({ name: 'a', pid: DEAD }) }
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        let boom = (key) => Object.defineProperty({ match: /./ }, key, {
            enumerable: true,
            get() {
                throw new Error('secret')
            },
        })

        //flaky, 鍵msAge之有無於第1次查詢與其後回答不同之Proxy
        let flaky = (first, later) => {
            let n = 0
            return new Proxy({ match: /./ }, {
                getOwnPropertyDescriptor: (o, key) => key === 'msAge' ? (n++ === 0 ? first : later)() : Reflect.getOwnPropertyDescriptor(o, key),
            })
        }
        let none = () => undefined
        let bad = () => {
            throw new Error('secret')
        }

        let cases = [
            ['no opt', undefined, NO_RULE],
            ['null', null, NO_RULE],
            ['empty', {}, NO_RULE],
            ['only kind', { kind: 'file' }, NO_RULE],
            ['only useSync', { useSync: true }, NO_RULE],
            ['only usePid false', { usePid: false }, NO_RULE],
            ['inherited keys', Object.create({ match: /./ }), null],
            ...[undefined, null, '', 'a', '*', 5, true, [], {}, { is: yes }, { parse: yes }, { is: 1, parse: yes }, { [Symbol.toStringTag]: 'RegExp', source: '.', flags: '' }, proxy, RegExp.prototype, Object.create(RegExp.prototype), new Proxy(/./, {})].map((v, i) => [`match #${i}`, { match: v, msAge: 1 }, MATCH]),
            ...[undefined, null, '', 'a', 0, -1, NaN, Infinity, '0', true, [], {}].map((v, i) => [`msAge #${i}`, { msAge: v, match: /./ }, AGE]),
            ...[undefined, null, 0, 1, 'true', {}].map((v, i) => [`usePid #${i}`, { usePid: v, match: /./ }, PID]),
            ...[undefined, null, true, 'a', {}].map((v, i) => [`isAlive #${i}`, { isAlive: v, usePid: true }, ALIVE]),
            ...[undefined, null, '', 'File', 'dir', 5, ['file']].map((v, i) => [`kind #${i}`, { kind: v, match: /./ }, KIND]),
            ['isAlive without usePid', { isAlive: () => false, match: /./ }, 'invalid opt.isAlive: needs opt.usePid to be true'],
            ['isAlive with usePid false', { isAlive: () => false, usePid: false, match: /./ }, 'invalid opt.isAlive: needs opt.usePid to be true'],
            ['usePid with a function', { match: yes, usePid: true }, PID_MATCH],
            ['usePid with a RegExp without the group pid', { match: /(?<id>\d+)/, usePid: true }, PID_MATCH],
            ['usePid with a RegExp that only mentions the group in text', { match: /\(\?<pid>/, usePid: true }, PID_MATCH],
            ['two invalid keys', { match: 5, msAge: 0 }, MATCH],
            ['getter match', boom('match'), MATCH],
            ['getter msAge', boom('msAge'), AGE],
            ['getter usePid', boom('usePid'), PID],
            ['getter kind', boom('kind'), KIND],
            ['a Proxy that fails to tell whether msAge is there, at the first question', flaky(bad, none), AGE],
            ['a Proxy that fails to tell whether msAge is there, at a later question', flaky(none, bad), AGE],
            ...['matches', 'msage', 'usepid', 'isalive', 'type', 'dryRun'].map((k) => [`unknown key ${k}`, { match: /./, [k]: true }, null]),
            ...['x', 5, true, [], [{ match: /./ }], /./, yes, rule, new Map([['match', /./]]), new Date(), proxy].map((v, i) => [`opt that is not a plain object #${i}`, v, null]),
        ]
        for (let [lab, opt, msg] of cases) {
            it(`${lab}`, async function() {
                put('a')
                put(`a.${DEAD}-mjw8k2ab-x.tmp`, HOUR)
                let calls = []
                let r = withFs(recOnly(calls), () => fsDeleteByRule(fd, opt))
                assert.deepEqual([Object.keys(r), typeof r.error, /secret/.test(r.error)], [['error'], 'string', false])
                assert.ok((msg === null && /^invalid opt/.test(r.error)) || r.error === msg, r.error)
                assert.deepEqual([calls, ls().length], [[], 2])
            })
        }

        it(`the same with opt.useSync false, as the resolved value`, async function() {
            put('a')
            assert.deepEqual(await fsDeleteByRule(fd, { msAge: 0, useSync: false }), { error: AGE })
            assert.deepEqual(ls(), ['a'])
        })

    })

    describe(`opt.match`, function() {

        it(`a RegExp is compared with the name from its start each time, flags g and y included, and the given object is not changed`, function() {
            for (let re of [/^a\d$/, /^a\d$/g, /^a\d$/y, /^A\d$/i]) {
                for (let v of ['a1', 'a2', 'a3', 'b1']) {
                    put(v)
                }
                re.lastIndex = 2
                assert.deepEqual([String(re), brief(fsDeleteByRule(fd, { match: re })), ls(), re.lastIndex], [String(re), { removed: ['a1', 'a2', 'a3'], failed: [] }, ['b1'], 2])
            }
        })

        it(`a RegExp of another realm is a RegExp`, function() {
            put('a')
            put('b')
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: vm.runInNewContext('/^a$/') })), { removed: ['a'], failed: [] })
            assert.deepEqual(ls(), ['b'])
        })

        it(`a rule object: names that it recognizes`, function() {
            put(`a.${process.pid}-mjw8k2ab-x.tmp`)
            put('a.tmp')
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: genTmpNameRule() })), { removed: [`a.${process.pid}-mjw8k2ab-x.tmp`], failed: [] })
            assert.deepEqual(ls(), ['a.tmp'])
        })

        it(`a rule object of the caller: its functions are called as its methods`, function() {
            let rule = {
                ext: '.tmp',
                is(name) {
                    return name.endsWith(this.ext)
                },
                parse(name) {
                    return { pid: Number(name.slice(0, -this.ext.length)) }
                },
            }
            for (let v of [`${DEAD}.tmp`, `${process.pid}.tmp`, '5.log']) {
                put(v)
            }
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: rule, usePid: true })), { removed: [`${DEAD}.tmp`], failed: [] })
            assert.equal(ls().length, 2)
        })

        it(`a function gets { name, fp, kind, size, mtimeMs }, and only the value true deletes`, function() {
            put('a.txt', HOUR, 'abc')
            put('d/', 0)
            put('d/in.txt', 0, 'y')
            let got = []
            let vals = [1, 'true', {}, undefined, null, false, Promise.resolve(true), Promise.reject(new Error('x'))]
            for (let v of vals) {
                fsDeleteByRule(fd, {
                    match: (o) => {
                        got.push(o)
                        return v
                    },
                })
            }
            assert.deepEqual([ls(), got.length], [['a.txt', 'd'], 16])
            let s = fs.statSync(P('a.txt'), { bigint: true }) //以浮點數取得者可能進位至下一毫秒
            assert.deepEqual(got.find((o) => o.name === 'a.txt'), { name: 'a.txt', fp: P('a.txt'), kind: 'file', size: 3, mtimeMs: Number(s.mtimeMs) })
            assert.deepEqual(got.find((o) => o.name === 'd').kind, 'folder')
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: ({ name }) => name === 'd' })), { removed: ['d'], failed: [] })
        })

        it(`a function that throws: that entry is not deleted and is in failed, the others go on; the error is always an Error`, function() {
            let OTHER = 'opt.match threw a value that is not an Error'
            class Like {
                name = 'Error'
                message = 'like an error'
            }
            for (let [e, msg] of [[new Error('no'), 'no'], ['str', OTHER], [null, OTHER], [undefined, OTHER], [new Like(), OTHER]]) {
                for (let v of ['a', 'b', 'c']) {
                    put(v)
                }
                let r = fsDeleteByRule(fd, {
                    match: ({ name }) => {
                        if (name === 'b') {
                            throw e
                        }
                        return true
                    },
                })
                assert.deepEqual([r.success.removed, r.success.failed.map((v) => [v.name, v.error instanceof Error, v.error.message]), ls()], [['a', 'c'], [['b', true, msg]], ['b']])
            }
        })

        it(`mtimeMs of a folder is in whole milliseconds, also when it is the time of an entry in it`, function() {
            put('d/in')
            fs.utimesSync(P('d/in'), 1700000000.1237, 1700000000.1237)
            put('d/', 24 * 365 * 20 * HOUR)
            let t = fs.statSync(P('d/in')).mtimeMs
            assert.ok(!Number.isInteger(t), `${t}`)
            let got = []
            fsDeleteByRule(fd, { match: (o) => got.push(o.mtimeMs) })
            assert.deepEqual(got, [Math.floor(t)])
        })

        it(`a rejected Promise that opt.match or opt.isAlive returns does not become an unhandled rejection`, async function() {
            put('j-12')
            let got = []
            let on = (v) => got.push(v)
            process.on('unhandledRejection', on)
            try {
                let fun = () => Promise.reject(new Error('x'))
                assert.deepEqual(brief(fsDeleteByRule(fd, { match: fun })), { removed: [], failed: [] })
                assert.deepEqual(brief(fsDeleteByRule(fd, { match: genTmpNameRule('j-{pid}'), usePid: true, isAlive: fun })), { removed: [], failed: [] })
                await new Promise((resolve) => setImmediate(resolve))
                await new Promise((resolve) => setImmediate(resolve))
            }
            finally {
                process.off('unhandledRejection', on)
            }
            assert.equal(got.length, 0)
        })

    })

    describe(`opt.msAge`, function() {

        it(`only entries whose last change is longer ago; a time in the future is not`, function() {
            put('old', 2 * HOUR)
            put('new', 0.5 * HOUR)
            put('future', -48 * HOUR)
            assert.deepEqual([brief(fsDeleteByRule(fd, { msAge: HOUR })), ls()], [{ removed: ['old'], failed: [] }, ['future', 'new']])
            assert.deepEqual(brief(fsDeleteByRule(fd, { msAge: String(0.25 * HOUR) })).removed, ['new'])
        })

        it(`exactly the given time is not longer ago`, function() {
            let t = 1798900000000
            fs.writeFileSync(P('a'), 'x')
            fs.utimesSync(P('a'), new Date(t), new Date(t))
            let now = Date.now
            try {
                Date.now = () => t + 5000
                assert.deepEqual(brief(fsDeleteByRule(fd, { msAge: 5000 })).removed, [])
                Date.now = () => t + 5001
                assert.deepEqual(brief(fsDeleteByRule(fd, { msAge: 5000 })).removed, ['a'])
            }
            finally {
                Date.now = now
            }
        })

        it(`a folder has the newest time of itself and of the entries directly in it`, function() {
            for (let [d, ageIn, ageSelf] of [['oldold', 3, 3], ['newin', 0, 3], ['newself', 3, 0]]) {
                put(`${d}/f`, ageIn * HOUR)
                put(`${d}/g`, 3 * HOUR)
                put(`${d}/`, ageSelf * HOUR)
            }
            put('empty/', 3 * HOUR)
            put('deep/a/b', 0)
            put('deep/a/', 3 * HOUR)
            put('deep/', 3 * HOUR)
            assert.deepEqual(brief(fsDeleteByRule(fd, { msAge: HOUR })), { removed: ['deep', 'empty', 'oldold'], failed: [] }) //更深層之新內容看不到, 見JSDoc
            assert.deepEqual(ls(), ['newin', 'newself'])
            assert.deepEqual(brief(fsDeleteByRule(fd, { msAge: HOUR, kind: 'folder' })), { removed: [], failed: [] })
        })

        it(`a folder that somebody else deletes before its entries are listed is neither in removed nor in failed`, function() {
            put('d/a', HOUR)
            put('e', HOUR)
            let r = withFs({
                readdirSync: (org) => (p, ...a) => {
                    if (String(p) === P('d')) {
                        fs.rmSync(p, { recursive: true })
                    }
                    return org(p, ...a)
                },
            }, () => fsDeleteByRule(fd, { msAge: 1 }))
            assert.deepEqual([brief(r), ls()], [{ removed: ['e'], failed: [] }, []])
        })

    })

    describe(`opt.usePid`, function() {

        it(`only names of a process that has ended, by the names this package writes with when opt.match is not given`, function() {
            put(`a.${DEAD}-mjw8k2ab-x.tmp`)
            put(`a.${process.pid}-mjw8k2ab-x.tmp`)
            put('a.0-mjw8k2ab-x.tmp')
            put('a.9999999999-mjw8k2ab-x.tmp') //不是有效之行程編號, 無從判斷
            put('a.txt')
            assert.deepEqual(brief(fsDeleteByRule(fd, { usePid: true })), { removed: [`a.${DEAD}-mjw8k2ab-x.tmp`], failed: [] })
            assert.equal(ls().length, 4)
        })

        it(`a RegExp with the named group pid: a group that is not there, or is not a process id, is not deleted`, function() {
            for (let v of [`j-${DEAD}`, `j-${process.pid}`, 'j-', 'j-0', 'j-007', 'j-12x', 'j-99999999999']) {
                put(v)
            }
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: /^j-(?<pid>\w+)?$/, usePid: true })), { removed: [`j-${DEAD}`], failed: [] })
            assert.equal(ls().length, 6)
        })

        it(`a process id in a name is 1 to 2147483647 in plain decimal digits without leading zeros`, function() {
            let bads = ['0', '00', '007', '0x10', '1e3', '2147483648']
            for (let v of ['1', String(DEAD), ...bads]) {
                put(`j-${v}`)
            }
            let got = []
            let isAlive = (pid) => {
                got.push(pid)
                return false
            }
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: /^j-(?<pid>\w+)$/, usePid: true, isAlive })), { removed: ['j-1', `j-${DEAD}`], failed: [] })
            assert.deepEqual([got.sort((a, b) => a - b), ls()], [[1, DEAD], bads.map((v) => `j-${v}`).sort()])
        })

        it(`a RegExp whose syntax needs its flag v`, function() {
            put(`a-${DEAD}`)
            put(`x-${DEAD}`)
            let match = new RegExp('^[\\p{L}--[a-c]]-(?<pid>\\d+)$', 'v')
            assert.deepEqual(brief(fsDeleteByRule(fd, { match, usePid: true })), { removed: [`x-${DEAD}`], failed: [] })
        })

        it(`opt.isAlive gets the process id as a number, and only the value false means ended`, function() {
            put('j-12')
            let got = []
            let rule = { match: genTmpNameRule('j-{pid}'), usePid: true }
            for (let v of [true, 0, null, undefined, '', 'false', NaN, Promise.resolve(false), Promise.reject(new Error('x')), new Error('x')]) {
                let r = fsDeleteByRule(fd, {
                    ...rule,
                    isAlive: (...a) => {
                        got.push(a)
                        if (v instanceof Error) {
                            throw v
                        }
                        return v
                    },
                })
                assert.deepEqual(brief(r), { removed: [], failed: [] })
            }
            assert.deepEqual(got, new Array(10).fill([12]))
            assert.deepEqual(brief(fsDeleteByRule(fd, { ...rule, isAlive: () => false })), { removed: ['j-12'], failed: [] })
        })

        it(`a rule object without {pid}: an error and nothing is deleted; an array needs {pid} in one of its patterns`, function() {
            put('a.1234.tmp')
            let err = 'invalid opt.usePid: needs opt.match to be a rule object from genTmpNameRule with {pid} or a RegExp with a named group pid'
            for (let pattern of ['{name}.{id:4}.tmp', ['{name}.{id:4}.tmp', '{name}.{time}.tmp']]) {
                assert.deepEqual(fsDeleteByRule(fd, { match: genTmpNameRule(pattern), usePid: true, isAlive: () => false }), { error: err })
            }
            assert.deepEqual(ls(), ['a.1234.tmp'])
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: genTmpNameRule(['{name}.{id:5}.tmp', '{name}.{pid}.tmp']), usePid: true, isAlive: () => false })), { removed: ['a.1234.tmp'], failed: [] })
        })

        it(`a name that two patterns of an array read as different process ids: not deleted`, function() {
            put(`a.${process.pid}.1001.tmp`)
            let ps = ['{name}.{pid}.tmp', '{name}.{pid}.{id:4}.tmp']
            for (let pattern of [ps, [...ps].reverse()]) {
                assert.deepEqual(brief(fsDeleteByRule(fd, { match: genTmpNameRule(pattern), usePid: true, isAlive: (pid) => pid === process.pid })), { removed: [], failed: [] })
            }
            assert.deepEqual(ls(), [`a.${process.pid}.1001.tmp`])
        })

        it(`a rule object of the caller whose parse() gives no usable process id: not deleted`, function() {
            for (let pid of [null, undefined, 0, -1, 1.5, '', '0', 'x', 2147483648, {}]) {
                put('a')
                let r = fsDeleteByRule(fd, { match: { is: () => true, parse: () => ({ pid }) }, usePid: true, isAlive: () => false })
                assert.deepEqual([String(pid), brief(r)], [String(pid), { removed: [], failed: [] }])
            }
            let r = fsDeleteByRule(fd, { match: { is: () => true, parse: () => null }, usePid: true, isAlive: () => false })
            assert.deepEqual([r.success.removed, r.success.failed.length, ls()], [[], 1, ['a']])
        })

    })

    it(`all given conditions must hold at the same time`, function() {
        let mk = () => {
            for (let pid of [DEAD, process.pid]) {
                for (let age of [0, 2]) {
                    for (let x of ['a', 'b']) {
                        put(`${x}${age}.${pid}-mjw8k2ab-x.tmp`, age * HOUR)
                    }
                }
            }
        }
        mk()
        let match = genTmpNameRule()
        let onlyA = { is: (v) => v.startsWith('a') && match.is(v), parse: match.parse }
        assert.deepEqual(brief(fsDeleteByRule(fd, { match: onlyA, msAge: HOUR, usePid: true, kind: 'file' })), { removed: [`a2.${DEAD}-mjw8k2ab-x.tmp`], failed: [] })
        assert.deepEqual(brief(fsDeleteByRule(fd, { msAge: HOUR, usePid: true })).removed, [`b2.${DEAD}-mjw8k2ab-x.tmp`])
        assert.deepEqual(brief(fsDeleteByRule(fd, { match: onlyA, msAge: HOUR })).removed, [`a2.${process.pid}-mjw8k2ab-x.tmp`])
        assert.deepEqual(brief(fsDeleteByRule(fd, { match: onlyA, usePid: true })).removed, [`a0.${DEAD}-mjw8k2ab-x.tmp`])
        assert.equal(ls().length, 4)
    })

    describe(`kinds of entries`, function() {

        let mk = () => {
            put('file')
            put('folder/in/deep.txt')
            put('../keep/in.txt')
            fs.symlinkSync(path.join(root, 'keep'), P('link'), 'junction')
            fs.symlinkSync(path.join(root, 'nothing'), P('broken'), 'junction')
        }

        for (let [kind, want] of [['any', ['broken', 'file', 'folder', 'link']], ['file', ['file']], ['folder', ['folder']], ['link', ['broken', 'link']]]) {
            it(`opt.kind '${kind}': ${want.join(', ')}; a link is removed without touching what it points to`, function() {
                mk()
                assert.deepEqual(brief(fsDeleteByRule(fd, { match: /./, kind })), { removed: want, failed: [] })
                assert.deepEqual(ls(), ['broken', 'file', 'folder', 'link'].filter((v) => !want.includes(v)))
                assert.equal(fs.readFileSync(path.join(root, 'keep', 'in.txt'), 'utf8'), 'x')
            })
        }

        it(`a link inside a folder that is deleted: what it points to is kept`, function() {
            put('../keep/in.txt')
            put('d/a.txt')
            fs.symlinkSync(path.join(root, 'keep'), P('d', 'link'), 'junction')
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: /^d$/ })), { removed: ['d'], failed: [] })
            assert.equal(fs.readFileSync(path.join(root, 'keep', 'in.txt'), 'utf8'), 'x')
        })

        it(`only the first level is looked at`, function() {
            put('sub/a.tmp')
            assert.deepEqual(brief(fsDeleteByRule(fd, { match: /\.tmp$/ })), { removed: [], failed: [] })
        })

        if (process.platform !== 'win32') {
            it(`a FIFO is never deleted`, function() {
                execFileSync('mkfifo', [P('p')])
                assert.deepEqual([brief(fsDeleteByRule(fd, { match: /./ })), ls()], [{ removed: [], failed: [] }, ['p']])
            })
        }

        if (process.platform === 'win32') {
            it(`a link that the system reports as a folder (its target is written with the id of the volume): kind 'link', only the link is removed`, function() {
                put('../keep/in.txt')
                let keep = path.join(root, 'keep')
                assert.ok(makeMountLink(keep, P('mount')))
                assert.deepEqual(brief(fsDeleteByRule(fd, { match: /./, kind: 'folder' })), { removed: [], failed: [] })
                fs.symlinkSync(keep, P('plain'), 'junction')
                let calls = []
                let rec = (k) => (org) => (fp, ...a) => {
                    calls.push([k, path.basename(String(fp))])
                    return org(fp, ...a)
                }
                let r = withFs({ unlinkSync: rec('unlinkSync'), rmdirSync: rec('rmdirSync'), rmSync: rec('rmSync') }, () => fsDeleteByRule(fd, { match: /./, kind: 'link' }))
                assert.deepEqual(brief(r), { removed: ['mount', 'plain'], failed: [] })
                assert.deepEqual(calls.sort(), [['rmdirSync', 'mount'], ['unlinkSync', 'plain']])
                assert.deepEqual([ls(), fs.readFileSync(path.join(keep, 'in.txt'), 'utf8')], [[], 'x'])
            })

            it(`Windows names that an ordinary path can not reach ('nul', a trailing dot or space): that entry itself is deleted, not the one with the shorter name`, function() {
                let names = ['a', 'a.', 'a ', 'nul', 'con.txt']
                let L = (v) => `\\\\?\\${P(v)}`
                for (let v of names) {
                    fs.writeFileSync(L(v), v)
                }
                assert.deepEqual(ls(), [...names].sort())
                let got = {}
                let match = ({ name, fp }) => {
                    got[name] = fp
                    return name !== 'a'
                }
                assert.deepEqual(brief(fsDeleteByRule(fd, { match })), { removed: ['a ', 'a.', 'con.txt', 'nul'], failed: [] })
                assert.deepEqual([ls(), fs.readFileSync(P('a'), 'utf8')], [['a'], 'a'])
                assert.deepEqual(got, { 'a': P('a'), 'a.': L('a.'), 'a ': L('a '), 'nul': L('nul'), 'con.txt': L('con.txt') })
            })
        }

    })

    describe(`an entry that is replaced or changed after being checked is not deleted`, function() {

        //swap, 於判定時(isAlive為判定之最後一步)以真實之檔案操作換掉項目
        let run = (name, f) => {
            let done = 0
            let r = fsDeleteByRule(fd, {
                match: genTmpNameRule('j-{pid}'),
                usePid: true,
                isAlive: () => {
                    f(P(name))
                    done++
                    return false
                },
            })
            assert.equal(done, 1)
            return brief(r)
        }
        let CHANGED = { removed: [], failed: [['j-5', 'E_REPLACED', 'not removed: the entry was replaced or changed after being checked']] }

        it(`a file replaced by another one with the same size and time`, function() {
            put('j-5', HOUR)
            let s = fs.statSync(P('j-5'))
            assert.deepEqual(run('j-5', (fp) => {
                fs.renameSync(fp, `${fp}.moved`)
                fs.writeFileSync(fp, 'y')
                fs.utimesSync(fp, s.atime, s.mtime)
            }), CHANGED)
            assert.equal(fs.readFileSync(P('j-5'), 'utf8'), 'y')
        })

        it(`a file that is written to, with another size or only another time`, function() {
            for (let f of [(fp) => fs.appendFileSync(fp, 'more'), (fp) => fs.utimesSync(fp, new Date(), new Date())]) {
                put('j-5', HOUR)
                assert.deepEqual(run('j-5', f), CHANGED)
                assert.deepEqual(ls(), ['j-5'])
            }
        })

        it(`a file whose size changes while its time stays`, function() {
            put('j-5', HOUR)
            assert.deepEqual(run('j-5', (fp) => {
                let s = fs.statSync(fp)
                fs.appendFileSync(fp, 'more')
                fs.utimesSync(fp, s.atime, s.mtime)
            }), CHANGED)
        })

        it(`a file replaced by a folder, and a folder replaced by a link`, function() {
            put('j-5', HOUR)
            assert.deepEqual(run('j-5', (fp) => {
                fs.unlinkSync(fp)
                fs.mkdirSync(fp)
            }), CHANGED)
            put('../keep/in.txt')
            assert.deepEqual(run('j-5', (fp) => {
                fs.rmdirSync(fp)
                fs.symlinkSync(path.join(root, 'keep'), fp, 'junction')
            }), CHANGED)
            assert.equal(fs.readFileSync(path.join(root, 'keep', 'in.txt'), 'utf8'), 'x')
        })

        it(`a folder in which a new entry appears`, function() {
            put('j-5/a', HOUR)
            put('j-5/', HOUR)
            assert.deepEqual(run('j-5', (fp) => fs.writeFileSync(path.join(fp, 'b'), 'x')), CHANGED)
            assert.deepEqual(ls(P('j-5')), ['a', 'b'])
        })

        it(`a folder that becomes the working directory: nothing in it is deleted`, function() {
            put('j-5/a', HOUR)
            put('j-5/', HOUR)
            let bak = process.cwd()
            let calls = []
            try {
                let r = withFs({
                    rmSync: (org) => (p, ...a) => {
                        calls.push(p)
                        return org(p, ...a)
                    },
                }, () => run('j-5', (fp) => process.chdir(fp)))
                assert.deepEqual(r, CHANGED)
            }
            finally {
                process.chdir(bak)
            }
            assert.deepEqual([ls(P('j-5')), calls], [['a'], []]) //Windows上之刪除本即失敗, 故另以未曾嘗試為準
        })

        it(`an entry that somebody else deleted is neither in removed nor in failed`, function() {
            put('j-5', HOUR)
            assert.deepEqual(run('j-5', (fp) => fs.unlinkSync(fp)), { removed: [], failed: [] })
        })

        it(`an entry without an identity (file systems that give no inode) is not deleted`, function() {
            put('a')
            let zero = (org) => (p, o) => {
                let s = org(p, o)
                return s && o && o.bigint && String(p) === P('a') ? Object.assign(Object.create(Object.getPrototypeOf(s)), s, { ino: 0n, dev: 0n }) : s
            }
            let r = withFs({ lstatSync: zero }, () => fsDeleteByRule(fd, { match: /./ }))
            assert.deepEqual([brief(r), ls()], [{ removed: [], failed: [['a', 'E_NO_ID', 'not removed: the entry identity is unavailable']] }, ['a']])
        })

    })

    describe(`entries that can not be deleted`, function() {

        let busy = (times, code = 'EBUSY') => {
            let cnt = {}
            return {
                cnt,
                over: {
                    unlinkSync: (org) => (p) => {
                        let k = path.basename(String(p))
                        cnt[k] = (cnt[k] || 0) + 1
                        if (k.startsWith('b') && cnt[k] <= times) {
                            throw Object.assign(new Error(`C:\\secret\\${k}`), { code })
                        }
                        return org(p)
                    },
                },
            }
        }

        it(`busy for a while: tried again at most 3 times`, function() {
            put('a')
            put('b')
            let b = busy(3)
            assert.deepEqual([brief(withFs(b.over, () => fsDeleteByRule(fd, { match: /./ }))), b.cnt], [{ removed: ['a', 'b'], failed: [] }, { a: 1, b: 4 }])
        })

        it(`busy all the time: in failed with the system code and without the path, the others go on, and the waiting of all entries is about 1 second at most`, function() {
            for (let i = 0; i < 30; i++) {
                put(`b${i}`)
            }
            put('c')
            let b = busy(Infinity)
            let t = performance.now()
            let r = brief(withFs(b.over, () => fsDeleteByRule(fd, { match: /./ })))
            let ms = performance.now() - t
            assert.deepEqual([r.removed, r.failed.length], [['c'], 30])
            assert.deepEqual(r.failed[0], ['b0', 'EBUSY', 'operation failed (code EBUSY)'])
            let tries = Object.values(b.cnt)
            assert.ok(tries.filter((v) => v === 4).length >= 3 && tries.filter((v) => v === 1).length >= 20, tries.join())
            assert.ok(ms > 800 && ms < 20000, `${ms}`)
        })

        it(`when the waiting of all entries has come to exactly 1 second, the remaining entries are tried once`, function() {
            let times = { a1: 9, a2: 9, a3: 9, b1: 1, b2: 1, c: 1 } //各項目前幾次得EBUSY: a類各等待50、100、150毫秒, b類各50毫秒
            Object.keys(times).forEach((v) => put(v))
            let cnt = {}
            let r = withFs({
                readdirSync: (org) => (...a) => org(...a).sort(),
                unlinkSync: (org) => (p) => {
                    let k = path.basename(String(p))
                    cnt[k] = (cnt[k] || 0) + 1
                    if (cnt[k] <= times[k]) {
                        throw Object.assign(new Error('x'), { code: 'EBUSY' })
                    }
                    return org(p)
                },
            }, () => fsDeleteByRule(fd, { match: /./ }))
            assert.deepEqual(cnt, { a1: 4, a2: 4, a3: 4, b1: 2, b2: 2, c: 1 })
            assert.deepEqual([brief(r).removed, ls()], [['b1', 'b2'], ['a1', 'a2', 'a3', 'c']])
        })

        it(`another error is not tried again`, function() {
            put('b')
            let b = busy(Infinity, 'EIO')
            assert.deepEqual([brief(withFs(b.over, () => fsDeleteByRule(fd, { match: /./ }))), b.cnt], [{ removed: [], failed: [['b', 'EIO', 'operation failed (code EIO)']] }, { b: 1 }])
        })

        it(`a deletion that the system reports as done while the entry is still there: E_NOT_REMOVED`, function() {
            put('a')
            let r = withFs({ unlinkSync: () => () => {} }, () => fsDeleteByRule(fd, { match: /./ }))
            assert.deepEqual([r.success.removed, r.success.failed.map((v) => v.error.code)], [[], ['E_NOT_REMOVED']])
        })

        //busyOnce, 資料夾job(內有a、m、z)前n次刪除只刪掉a(資料夾自身之時間因此改變)即得EBUSY, 每次失敗時呼叫act
        let busyOnce = (n, act) => {
            for (let v of ['a', 'm', 'z']) {
                put(`job/${v}`, HOUR)
            }
            put('job/', HOUR)
            return {
                rmSync: (org) => (p, ...a) => {
                    if (path.basename(String(p)) === 'job' && n > 0) {
                        n--
                        org(path.join(p, 'a'), { force: true })
                        act()
                        throw Object.assign(new Error('x'), { code: 'EBUSY' })
                    }
                    return org(p, ...a)
                },
            }
        }

        it(`a folder with an item that is busy for a while: the rest of it is already deleted, the next attempts go on and the folder is removed`, function() {
            assert.deepEqual([brief(withFs(busyOnce(2, () => {}), () => fsDeleteByRule(fd, { match: /^job$/ }))), ls()], [{ removed: ['job'], failed: [] }, []])
        })

        it(`a folder with an item that is busy all the time: in failed with the code of the system`, function() {
            assert.deepEqual(brief(withFs(busyOnce(99, () => {}), () => fsDeleteByRule(fd, { match: /^job$/ }))), { removed: [], failed: [['job', 'EBUSY', 'operation failed (code EBUSY)']] })
            assert.ok(fs.existsSync(P('job/m')))
        })

        it(`between two attempts the folder is replaced by another one, or becomes the working directory: not deleted`, function() {
            let REPLACED = { removed: [], failed: [['job', 'E_REPLACED', 'not removed: the entry was replaced or changed after being checked']] }
            let r = withFs(busyOnce(1, () => {
                fs.renameSync(P('job'), P('moved'))
                fs.mkdirSync(P('job'))
                fs.writeFileSync(P('job/new'), 'x')
            }), () => fsDeleteByRule(fd, { match: /^job$/ }))
            assert.deepEqual([brief(r), fs.readdirSync(P('job'))], [REPLACED, ['new']])
            fs.rmSync(P('job'), { recursive: true })
            let bak = process.cwd()
            try {
                r = withFs(busyOnce(1, () => process.chdir(P('job'))), () => fsDeleteByRule(fd, { match: /^job$/ }))
                assert.deepEqual([brief(r), fs.existsSync(P('job/m'))], [REPLACED, true])
            }
            finally {
                process.chdir(bak)
            }
        })

        it(`a file that is written to between two attempts: not deleted`, function() {
            put('m', HOUR)
            let n = 0
            let r = withFs({
                unlinkSync: () => (p) => {
                    n++
                    fs.appendFileSync(p, 'more')
                    throw Object.assign(new Error('x'), { code: 'EBUSY' })
                },
            }, () => fsDeleteByRule(fd, { match: /^m$/ }))
            assert.deepEqual([brief(r).failed.map((v) => v[1]), n, ls()], [['E_REPLACED'], 1, ['m']])
        })

        it(`a name that can not be given back to the system (not valid UTF-8): in failed with E_NO_ID, not silently left out`, function() {
            let NO_ID = 'not removed: the entry identity is unavailable'
            put('a.log')
            let r = withFs({ readdirSync: (org) => (p, ...a) => String(p) === fd ? [...org(p, ...a), 'gone.log', '\u{FFFD}\u{FFFD}.log', '\u{FFFD}.txt'] : org(p, ...a) }, () => fsDeleteByRule(fd, { match: /\.log$/ }))
            assert.deepEqual(brief(r), { removed: ['a.log'], failed: [['\u{FFFD}\u{FFFD}.log', 'E_NO_ID', NO_ID]] })
            if (process.platform === 'linux') {
                fs.writeFileSync(Buffer.concat([Buffer.from(P('x')), Buffer.from([0xA4, 0xA4]), Buffer.from('.log')]), 'x')
                assert.deepEqual([fsDeleteByRule(fd, { match: /\.log$/ }).success.failed.map((v) => v.error.code), ls().length], [['E_NO_ID'], 1])
            }
        })

        it(`a folder that can not be listed does not matter when opt.kind leaves folders out`, function() {
            put('d/a', HOUR)
            put('e', HOUR)
            let deny = (org) => (p, ...a) => {
                if (String(p) === P('d')) {
                    throw Object.assign(new Error('x'), { code: 'EACCES' })
                }
                return org(p, ...a)
            }
            assert.deepEqual(brief(withFs({ readdirSync: deny }, () => fsDeleteByRule(fd, { msAge: 1, kind: 'file' }))), { removed: ['e'], failed: [] })
            assert.deepEqual(brief(withFs({ readdirSync: deny }, () => fsDeleteByRule(fd, { msAge: 1 }))).failed.map((v) => v[1]), ['EACCES'])
        })

        it(`a folder that could not be listed when it was checked is not deleted, also when it can be listed afterwards`, function() {
            put('d/a', HOUR)
            put('d/', HOUR)
            let n = 0
            let r = withFs({
                readdirSync: (org) => (p, ...a) => {
                    if (String(p) === P('d') && n++ === 0) {
                        throw Object.assign(new Error('x'), { code: 'EMFILE' })
                    }
                    return org(p, ...a)
                },
            }, () => fsDeleteByRule(fd, { msAge: 1 }))
            assert.deepEqual([brief(r).removed, brief(r).failed.map((v) => v[1]), ls(P('d'))], [[], ['EMFILE'], ['a']])
        })

        it(`a folder that can not be listed, and a state that can not be read: in failed, not deleted`, function() {
            put('d/a', HOUR)
            put('d/', HOUR)
            put('e', HOUR)
            let deny = (org) => (p, ...a) => {
                if (String(p) === P('d') || String(p) === P('e')) {
                    throw Object.assign(new Error('x'), { code: 'EACCES' })
                }
                return org(p, ...a)
            }
            let r = withFs({ readdirSync: deny }, () => fsDeleteByRule(fd, { msAge: 1, kind: 'folder' }))
            assert.deepEqual(brief(r), { removed: [], failed: [['d', 'EACCES', 'operation failed (code EACCES)']] })
            let r2 = withFs({ lstatSync: deny }, () => fsDeleteByRule(fd, { msAge: 1 }))
            assert.deepEqual(r2.success.failed.map((v) => v.name).sort(), ['d', 'e'])
            assert.deepEqual(ls(), ['d', 'e'])
        })

        if (process.platform === 'win32') {
            it(`a file that another process holds open without sharing (Windows): in failed, then deleted after it is closed`, async function() {
                put('h')
                let cp = spawn(process.execPath, ['-e', `require('fs').openSync(${JSON.stringify(P('h'))}, require('fs').constants.O_RDONLY | 0x10000000); console.log('ok'); setInterval(() => {}, 1000)`], { windowsHide: true })
                let exited = new Promise((resolve) => cp.once('exit', resolve))
                try {
                    await new Promise((resolve) => cp.stdout.once('data', resolve))
                    assert.deepEqual(brief(fsDeleteByRule(fd, { match: /./ })).failed.map((v) => v[1]), ['EBUSY'])
                }
                finally {
                    cp.kill('SIGKILL')
                    await exited
                }
                assert.deepEqual(brief(fsDeleteByRule(fd, { match: /./ })).removed, ['h'])
            })
        }

    })

    describe(`folders that are refused: an error, and no deleting method is called (recorded only)`, function() {

        let NOT = 'invalid fd: must be a folder or not exist'
        let CWD = 'invalid fd: must not be the working directory or contain it'
        let HOME = 'invalid fd: must not be the home folder or contain it'
        let cwd = process.cwd()
        let home = os.homedir()
        let rootOf = path.parse(cwd).root
        let homeIsAboveCwd = !path.relative(home, cwd).startsWith('..') && !path.isAbsolute(path.relative(home, cwd))

        let cases = [
            [rootOf, NOT],
            ['/', NOT],
            ['.', NOT],
            ['..', NOT],
            [`${cwd}${path.sep}.`, NOT],
            [`${root}${path.sep}..`, NOT],
            ['./', NOT],
            [cwd, CWD],
            [`${cwd}${path.sep}`, CWD],
            [path.dirname(cwd), CWD],
            [home, homeIsAboveCwd ? CWD : HOME],
            [path.dirname(home), null],
        ]
        if (process.platform === 'win32') {
            cases.push(
                ['\\\\srv\\share', NOT],
                ['\\\\srv\\share\\', NOT],
                [`\\\\?\\${rootOf}`, NOT],
                [rootOf.slice(0, 2), NOT],
                [`\\\\?\\${cwd}`, CWD],
                [cwd.toUpperCase(), CWD],
                [home.toUpperCase(), homeIsAboveCwd ? CWD : HOME],
                [`\\\\?\\${home}`, homeIsAboveCwd ? CWD : HOME],
            )
        }
        for (let [v, msg] of cases) {
            it(`${JSON.stringify(v.replaceAll(cwd, '<cwd>').replaceAll(home, '<home>'))}`, function() {
                let calls = []
                let r = withFs(recOnly(calls), () => fsDeleteByRule(v, { match: () => true }))
                assert.deepEqual([Object.keys(r), calls], [['error'], []])
                assert.ok((msg === null ? [NOT, CWD, HOME] : [msg]).includes(r.error), String(r.error))
            })
        }

        it(`the recording stand-in is in effect: an ordinary folder gives calls, and nothing is deleted`, function() {
            put('a')
            let calls = []
            withFs(recOnly(calls), () => fsDeleteByRule(fd, { match: () => true }))
            assert.deepEqual([calls.length > 0, calls[0], ls()], [true, ['unlinkSync', P('a')], ['a']])
        })

        it(`a link to a folder, also with separators at its end`, function() {
            put('../keep/in.txt')
            fs.symlinkSync(path.join(root, 'keep'), P('l'), 'junction')
            for (let end of ['', '/', '//', path.sep]) {
                let calls = []
                let r = withFs(recOnly(calls), () => fsDeleteByRule(P('l') + end, { match: () => true }))
                assert.deepEqual([end, brief(r), calls], [end, { error: [NOT, 'ENOTDIR'] }, []])
            }
            assert.equal(fs.readFileSync(path.join(root, 'keep', 'in.txt'), 'utf8'), 'x')
        })

        it(`the home folder can not be found: only that check is left out`, function() {
            put('a')
            let org = os.homedir
            os.homedir = () => {
                throw new Error('ENOENT: uv_os_homedir')
            }
            try {
                assert.deepEqual(brief(fsDeleteByRule(fd, { match: /./ })), { removed: ['a'], failed: [] })
            }
            finally {
                os.homedir = org
            }
        })

    })

    describe(`fd`, function() {

        it(`is not a valid string: an error with a fixed message`, function() {
            for (let v of ['', null, undefined, 5, {}, ['a']]) {
                assert.deepEqual(fsDeleteByRule(v, { match: /./ }), { error: 'invalid fd: must be a non-empty string' })
            }
            assert.deepEqual(fsDeleteByRule(`${fd}\0`, { match: /./ }), { error: 'invalid fd: must not contain a NUL character' })
        })

        if (process.platform !== 'win32') {
            it(`'..' after a link is the parent of the folder that the link points to, as the system reads it`, function() {
                put('real/in/x')
                put('real/t/a')
                put('t/a')
                fs.symlinkSync(P('real/in'), P('l'))
                assert.deepEqual(brief(fsDeleteByRule(`${P('l')}/../t`, { match: /^a$/ })), { removed: ['a'], failed: [] })
                assert.deepEqual([ls(P('real/t')), ls(P('t'))], [[], ['a']])
            })
        }

        it(`does not exist: no entries, with absent true`, function() {
            assert.deepEqual(fsDeleteByRule(P('no'), { msAge: 1 }), { success: { removed: [], failed: [] }, absent: true })
            assert.deepEqual(Object.keys(fsDeleteByRule(fd, { msAge: 1 })), ['success'])
        })

        it(`is a file, or can not be listed: an error with a code`, function() {
            put('f')
            assert.deepEqual(brief(fsDeleteByRule(P('f'), { msAge: 1 })), { error: ['invalid fd: must be a folder or not exist', 'ENOTDIR'] })
            let r = withFs({
                readdirSync: () => () => {
                    throw Object.assign(new Error('C:\\secret'), { code: 'EACCES' })
                },
            }, () => fsDeleteByRule(fd, { msAge: 1 }))
            assert.deepEqual([brief(r), r.cause.message], [{ error: ['operation failed (code EACCES)', 'EACCES'] }, 'C:\\secret'])
            assert.deepEqual(ls(), ['f'])
        })

        it(`a relative path is the one of the time of the call, also when the working directory changes during a wait`, async function() {
            put('b')
            put('../other/b')
            let rel = path.relative(cwd(), fd)
            let k = 0
            let org = fs.unlinkSync
            fs.unlinkSync = (p) => {
                if (k++ === 0) {
                    throw Object.assign(new Error('x'), { code: 'EBUSY' })
                }
                return org(p)
            }
            let pm = fsDeleteByRule(rel, { match: /^b$/, useSync: false })
            let bak = cwd()
            process.chdir(path.join(root, 'other'))
            try {
                assert.deepEqual(brief(await pm), { removed: ['b'], failed: [] })
            }
            finally {
                process.chdir(bak)
                fs.unlinkSync = org
            }
            assert.deepEqual([k, ls(), fs.existsSync(path.join(root, 'other', 'b'))], [2, [], true])
        })
        let cwd = () => process.cwd()

    })

    describe(`result`, function() {

        it(`opt.useSync: true or not a boolean returns the result, false returns a Promise that does not block while waiting`, async function() {
            for (let useSync of [true, undefined, null, 1, 'false']) {
                put('a')
                assert.deepEqual(brief(fsDeleteByRule(fd, { match: /./, useSync })), { removed: ['a'], failed: [] })
            }
            put('b')
            let org = fs.unlinkSync
            let ticks = 0
            let ti = setInterval(() => ticks++, 1)
            fs.unlinkSync = () => {
                throw Object.assign(new Error('x'), { code: 'EBUSY' })
            }
            try {
                let pm = fsDeleteByRule(fd, { match: /./, useSync: false })
                assert.equal(pm instanceof Promise, true)
                assert.deepEqual(brief(await pm).failed.map((v) => v[1]), ['EBUSY'])
            }
            finally {
                fs.unlinkSync = org
                clearInterval(ti)
            }
            assert.ok(ticks > 2, `${ticks}`)
        })

        it(`the original error of an entry goes to opt.funLog with the step`, function() {
            put('b')
            let logs = []
            withFs({
                unlinkSync: () => () => {
                    throw Object.assign(new Error('C:\\secret'), { code: 'EIO' })
                },
            }, () => fsDeleteByRule(fd, { match: /./, funLog: (...a) => logs.push(a) }))
            assert.deepEqual([logs.length, logs[0][0], logs[0][1].errCode, logs[0][2].step], [1, '[wsemi fsDeleteByRule] can not delete items', 'EIO', 'delete'])
        })

        it(`opt.funLog is called after all entries have been handled`, function() {
            for (let v of ['a', 'b', 'c', 'd']) {
                put(v)
            }
            let seen = []
            withFs({
                unlinkSync: (org) => (p) => {
                    if (path.basename(String(p)) === 'a' || path.basename(String(p)) === 'd') {
                        throw Object.assign(new Error('x'), { code: 'EIO' })
                    }
                    return org(p)
                },
            }, () => fsDeleteByRule(fd, { match: /./, funLog: () => seen.push(ls()) }))
            assert.deepEqual(seen, [['a', 'd'], ['a', 'd']])
        })

    })

})
