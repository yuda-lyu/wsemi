import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import fsAppendLine from '../src/fsAppendLine.mjs'
import fsAppendLineCore from '../src/fsAppendLineCore.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsWriteText from '../src/fsWriteText.mjs'


//規格: src/fsAppendLine.mjs之JSDoc; 規則帳本R-FS-APPEND-LINE-01(sgud/rule/rulebook_fs.md); 檔尾、text、失敗之各形態見fsAppendLineCore.test.mjs
describe(`fsAppendLine`, function() {

    let test = () => {

        let ms = []

        let fdt = './_test_fsAppendLine'
        let fp = `${fdt}/log/a.jsonl`

        let r1 = fsAppendLine(fp, '{"id":1}') //檔案與上層資料夾不存在, 自動建立
        // console.log('one line', r1)
        ms.push({ 'one line': r1 })

        let r2 = fsAppendLine(fp, ['{"id":2}', '{"id":3}']) //每個元素為一列
        // console.log('two lines', r2)
        ms.push({ 'two lines': r2 })

        fs.appendFileSync(fp, '{"id":4,"na', 'utf8') //模擬前次寫入中斷, 檔尾為不完整之列且沒有換行
        let r3 = fsAppendLine(fp, '{"id":5}') //先補換行再附寫
        // console.log('after a broken line', r3)
        ms.push({ 'after a broken line': r3 })

        let r4 = fsAppendLine(fp, ['{"id":6}', '{"id":7}\n']) //任一元素含換行, 整批不寫入
        // console.log('with a line break', r4)
        ms.push({ 'with a line break': r4 })

        let c = fs.readFileSync(fp, 'utf8')
        // console.log('lines', c.split('\n'))
        ms.push({ 'lines': c.split('\n') })

        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // one line { success: './_test_fsAppendLine/log/a.jsonl' }
    // two lines { success: './_test_fsAppendLine/log/a.jsonl' }
    // after a broken line { success: './_test_fsAppendLine/log/a.jsonl' }
    // with a line break { error: 'invalid text[1]: must not contain a CR or LF character' }
    // lines [ '{"id":1}', '{"id":2}', '{"id":3}', '{"id":4,"na', '{"id":5}', '' ]
    let ms = [
        { 'one line': { success: './_test_fsAppendLine/log/a.jsonl' } },
        { 'two lines': { success: './_test_fsAppendLine/log/a.jsonl' } },
        { 'after a broken line': { success: './_test_fsAppendLine/log/a.jsonl' } },
        { 'with a line break': { error: 'invalid text[1]: must not contain a CR or LF character' } },
        { 'lines': ['{"id":1}', '{"id":2}', '{"id":3}', '{"id":4,"na', '{"id":5}', ''] },
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, function() {
        assert.deepEqual(test(), ms)
    })

    let fdt = path.resolve('./test/_tmp/fsAppendLine')
    let fp = (...n) => path.join(fdt, ...n)

    beforeEach(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    //plain, 結果物件轉可比對之純值(Error取訊息與錯誤碼)
    let plain = (r) => (r.error instanceof Error ? { error: [r.error.message, r.error.code] } : r)

    let cases = [
        ['a missing parent folder', (fd) => [path.join(fd, 'p', 'a.txt'), 'x']],
        ['an array', (fd) => [path.join(fd, 'a.txt'), ['x', 'y']]],
        ['a folder', (fd) => [fd, 'x']],
        ['an invalid path', () => ['a\0b', 'x']],
        ['a path that is not a file path', (fd) => [`${fd}/`, 'x']],
        ['a local named pipe', () => ['\\\\.\\pipe\\x', 'x']],
        ['an invalid text', (fd) => [path.join(fd, 'a.txt'), ['x', 5]]],
        ['a parent that is a file', (fd) => [path.join(fd, 'f', 'a.txt'), 'x']],
    ]
    for (let [lab, mk] of cases) {
        it(`${lab}: the same result and files as fsAppendLineCore with the Node modules`, function() {
            let out = ['a', 'b'].map((n) => {
                let fd = fp(n)
                fs.mkdirSync(fd)
                fs.writeFileSync(path.join(fd, 'f'), 'a')
                let r = plain(n === 'a' ? fsAppendLine(...mk(fd)) : fsAppendLineCore(...mk(fd), { fs, path }))
                let files = fs.readdirSync(fd, { recursive: true }).sort().map((v) => [v, fs.statSync(path.join(fd, v)).isFile() ? fs.readFileSync(path.join(fd, v), 'utf8') : null])
                return JSON.stringify([r, files]).replaceAll(JSON.stringify(fd).slice(1, -1), '<fd>')
            })
            assert.equal(out[0], out[1])
        })
    }

    it(`fs and path of opt are not used, an opt that can not be read is the same as none`, function() {
        let calls = []
        let spy = new Proxy({}, {
            get(t, k) {
                calls.push(k)
                return undefined
            },
        })
        let revoked = Proxy.revocable({}, {})
        revoked.revoke()
        for (let opt of [{ fs: spy, path: spy }, null, 5, 'x', revoked.proxy]) {
            assert.deepEqual(fsAppendLine(fp('a.txt'), 'x', opt), { success: fp('a.txt') })
        }
        assert.deepEqual([calls, fs.readFileSync(fp('a.txt'), 'utf8')], [[], 'x\n'.repeat(5)])
    })

    it(`a file is appended to where fsWriteText writes a new one: text that fsWriteText wrote without a final line break is completed first`, function() {
        fsWriteText(fp('a.txt'), 'a')
        assert.deepEqual(fsAppendLine(fp('a.txt'), 'b'), { success: fp('a.txt') })
        assert.equal(fs.readFileSync(fp('a.txt'), 'utf8'), 'a\nb\n')
    })

    it(`funLog gets the original error once, the result has only the fixed message; a path that is a folder gives its code and no diagnostic`, function() {
        let label = '[wsemi fsAppendLine] can not append line'
        fs.writeFileSync(fp('f'), 'a')
        //目標為資料夾者為狀態不合(R-FS-STATEERR-01, 不出診斷); 上層為檔案者為系統錯誤(結果為ENOTDIR, 診斷仍為系統之原錯誤碼, R-FS-MKDIR-CHK-01規則2)
        for (let [p, code, diags] of [[fdt, 'EISDIR', []], [fp('f', 'a.txt'), 'ENOTDIR', [[label, { errType: 'Error', errCode: 'EEXIST' }]]]]) {
            let logs = []
            let r = fsAppendLine(p, 'x', { funLog: (...a) => logs.push(a) })
            assert.deepEqual(plain(r), { error: [`operation failed (code ${code})`, code] })
            assert.deepEqual(logs.map((a) => a.slice(0, 2)), diags)
        }
    })

    it(`logDetail true: the original error is written to console.log once with the label, anything else writes nothing`, function() {
        let label = '[wsemi fsAppendLine] can not append line'
        fs.writeFileSync(fp('f'), 'a')
        let run = (...opt) => {
            let outs = []
            let log = console.log
            console.log = (...a) => outs.push(a)
            try {
                return [plain(fsAppendLine(fp('f', 'a.txt'), 'x', ...opt)), outs] //上層為檔案: Node原生錯誤EEXIST, 結果為ENOTDIR(R-FS-MKDIR-CHK-01規則2)
            }
            finally {
                console.log = log
            }
        }
        let r = { error: ['operation failed (code ENOTDIR)', 'ENOTDIR'] }
        let [r1, outs1] = run({ logDetail: true })
        assert.deepEqual([r1, outs1.map((a) => [a.length, a[0], a[1].code])], [r, [[2, label, 'EEXIST']]]) //第2引數為遮罩後之原錯誤
        for (let opt of [[], [{}], [{ logDetail: false }], [{ logDetail: 'true' }], [{ logDetail: 1 }]]) {
            assert.deepEqual(run(...opt), [r, []])
        }
    })

})
