import assert from 'assert'
import path from 'path'
import fs from 'fs'
import http from 'http'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import { tmpPathOf } from '../src/_fsSafe.mjs'
import { tmpNameOf, headBytes } from '../src/_tmpName.mjs'
import crypto from 'crypto'
import fsDownloadFile from '../src/fsDownloadFile.mjs'
import fsDownloadFileVerify from '../src/fsDownloadFileVerify.mjs'
import fsCopyFileSafe from '../src/fsCopyFileSafe.mjs'
import fsCopyFolderSafe from '../src/fsCopyFolderSafe.mjs'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteBufferAtomic from '../src/fsWriteBufferAtomic.mjs'
import { removeSandbox } from './tools/linkSandbox.mjs'


//規則: R-FS-SAFE-01之暫存名(sgud/rule/rulebook_fssafe_name.md; 排程第917項第4項, dp916回饋#9)
//  1. 暫存名與目標同資料夾, 以「.<pid>-<時間戳base36>-<亂數>.tmp」結尾(此尾段完整保留, 唯一性同前版)
//  2. 最末段之UTF-8位元組數不超過255; 目標名加尾段不超過者為「目標名+尾段」(同前版), 超過者自頭依碼位截短目標名之部分(不拆代理對)
//  3. 最末段之分隔字元: Windows為'/'與反斜線, 其他平台只有'/'
//  4. 經暫存名寫入之函數(fsCopyFileSafe、fsCopyFolderSafe、fsWriteTextAtomic、fsWriteBufferAtomic)於目標名長至一段之上限時仍可寫出, 不留暫存檔
let reTail = new RegExp(`\\.${process.pid}-[0-9a-z]+-[0-9a-z]*\\.tmp$`)
let u8 = (s) => Buffer.byteLength(s, 'utf8')
let lastSeg = (p) => p.split(process.platform === 'win32' ? /[\\/]/ : /\//).pop()


describe(`暫存名之長度上限(R-FS-SAFE-01, 排程第917項第4項)`, function() {

    let dir = path.resolve('./test/_tmp/fsSafeTmpName')

    it(`規則2: 暫存名之推導於有限時間內完成(於子行程推導各形式之路徑; 同步之無窮迴圈以逾時現形而不使本測試行程懸置)`, function() {
        this.timeout(60000)
        let url = pathToFileURL(path.resolve('./src/_fsSafe.mjs')).href
        let fps = ['a', 'a'.repeat(300), 'd/a', '/d/' + 'a'.repeat(300), 'C:\\d\\' + 'a'.repeat(300), 'C:' + 'a'.repeat(300)]
        let code = `import { tmpPathOf } from ${JSON.stringify(url)}; for (let fp of ${JSON.stringify(fps)}) { tmpPathOf(fp) } console.log('OK')`
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 15000, windowsHide: true })
        assert.strict.strictEqual(r.error, undefined, String(r.error))
        assert.strict.strictEqual(String(r.stdout).trim(), 'OK', String(r.stderr))
    })

    it(`規則2: 截短函數headBytes之上限不足1者回空字串, 小數取整數部分, 依碼位自頭保留(規則14之單一實作)`, function() {
        for (let n of [-1, 0, 0.5]) {
            assert.strict.strictEqual(headBytes('ab中', n), '', String(n))
        }
        assert.strict.strictEqual(headBytes('ab中', 1), 'a')
        assert.strict.strictEqual(headBytes('ab中', 1.9), 'a')
        assert.strict.strictEqual(headBytes('ab中', 4), 'ab')
        assert.strict.strictEqual(headBytes('ab中', 5), 'ab中')
    })

    it(`規則2: 不含分隔字元之目標名(純檔名、'C:'起首之磁碟相對)整段即最末段, 超過者截短至恰為上限`, function() {
        for (let n = 200; n <= 300; n++) {
            for (let fp of ['a'.repeat(n), 'C:' + 'a'.repeat(n)]) {
                let t = tmpPathOf(fp)
                let tail = reTail.exec(t)[0]
                assert.ok(u8(t) <= 255, `n=${n} len=${u8(t)}`)
                if (u8(fp) + u8(tail) > 255) {
                    assert.strict.strictEqual(u8(t), 255, `n=${n}`)
                    assert.ok(fp.startsWith(t.slice(0, t.length - tail.length)), t)
                }
                else {
                    assert.strict.strictEqual(t, fp + tail)
                }
            }
        }
    })

    it(`規則1: 尾段為「.<pid>-<Date.now()之base36>-<base36亂數1~4碼>.tmp」`, function() {
        let fp = path.join(dir, 'f.txt')
        let seen = ''
        for (let i = 0; i < 300; i++) {
            let t0 = Date.now()
            let t = tmpPathOf(fp)
            let t1 = Date.now()
            let m = /\.(\d+)-([0-9a-z]+)-([0-9a-z]{1,4})\.tmp$/.exec(t)
            assert.ok(m, t)
            assert.strict.strictEqual(Number(m[1]), process.pid)
            let tm = parseInt(m[2], 36)
            assert.ok(tm >= t0 && tm <= t1 && tm.toString(36) === m[2], `${t} [${t0}, ${t1}]`)
            seen += m[3]
        }
        //亂數為base36: 約1200碼中有英文字母且有'z'(base36之末字; 正確實作不出現'z'之機率約1e-15)
        assert.ok(/[a-y]/.test(seen) && seen.includes('z'), seen.slice(0, 80))
    })

    it(`規則1: 亂數段同前版, 為Math.random()之base36小數部分之前4碼(以固定之Math.random驗; 截短者亦同)`, function() {
        let orig = Math.random
        let fps = [path.join(dir, 'f.txt'), path.join(dir, 'L'.repeat(300))]
        try {
            //(0.123456789).toString(36)為'0.4fzzzxjylrx', (0.987654321).toString(36)為'0.zk00000ytu'
            for (let [v, want] of [[0.123456789, '4fzz'], [0.987654321, 'zk00']]) {
                Math.random = () => v
                for (let fp of fps) {
                    let m = /-([0-9a-z]+)\.tmp$/.exec(tmpPathOf(fp))
                    assert.strict.strictEqual(m && m[1], want, `${v} ${fp.length}`)
                }
            }
        }
        finally {
            Math.random = orig
        }
    })

    it(`規則1、2: 各長度(ASCII 1~300字元)之最末段皆不超過255位元組, 尾段完整、同資料夾; 未超過者為目標名+尾段(同前版)`, function() {
        for (let n = 1; n <= 300; n++) {
            let fp = path.join(dir, 'a'.repeat(n))
            let t = tmpPathOf(fp)
            let seg = lastSeg(t)
            assert.ok(u8(seg) <= 255, `n=${n} len=${u8(seg)}`)
            assert.ok(reTail.test(t), t)
            assert.strict.strictEqual(path.dirname(t), dir)
            let tail = reTail.exec(t)[0]
            if (n + u8(tail) <= 255) {
                assert.strict.strictEqual(t, fp + tail, `n=${n}`)
            }
            else {
                assert.strict.strictEqual(u8(seg), 255, `n=${n}: 截短後恰為上限`)
                assert.strict.strictEqual(seg, 'a'.repeat(255 - u8(tail)) + tail)
            }
        }
    })

    it(`規則2: 多位元組字元(3位元組之中文、4位元組之代理對)依碼位截短, 不拆字元、結果為合法之UTF-16(無孤立代理)`, function() {
        //含UTF-8位元組數之界線字元: U+007F(1)、U+0080(2)、U+07FF(2)、U+0800(3)、U+FFFF(3)、U+10000(4)
        for (let unit of ['測', '😀', 'é', 'a測😀', '\u{7f}', '\u{80}', '\u{7ff}', '\u{800}', '\u{ffff}', '\u{10000}']) {
            for (let k = 1; k <= 120; k++) {
                let name = unit.repeat(k)
                let fp = path.join(dir, name)
                let t = tmpPathOf(fp)
                let seg = lastSeg(t)
                assert.ok(u8(seg) <= 255, `${unit}x${k}: ${u8(seg)}`)
                assert.ok(seg.isWellFormed(), `${unit}x${k}`)
                let head = seg.replace(reTail, '')
                assert.ok(name.startsWith(head), `${unit}x${k}: 截短者為目標名之開頭`)
                //截短者: 再多保留一個碼位即超過上限(保留最多)
                if (head !== name) {
                    let next = [...name.slice(head.length)][0]
                    assert.ok(u8(head + next) + u8(reTail.exec(t)[0]) > 255, `${unit}x${k}`)
                }
            }
        }
    })

    it(`規則2: avoid(同一次呼叫內已用之暫存名)不會再被回傳; 截短時尾段之亂數部分仍在`, function() {
        let fp = path.join(dir, 'b'.repeat(250))
        let a = tmpPathOf(fp)
        for (let i = 0; i < 50; i++) {
            assert.notStrictEqual(tmpPathOf(fp, a), a)
        }
        assert.ok(/-[0-9a-z]+-[0-9a-z]*\.tmp$/.test(a))
    })

    it(`規則2: 截短後之暫存名不與目標名相同(目標名不超過上限而恰以本次之尾段結尾者, 比對不分大小寫; 外審ws917b-sol#1), 仍不超過上限、以尾段結尾、為目標名開頭加尾段`, function() {
        //修前: 目標名255位元組且尾段恰為suffix時, 截短結果即目標名本身(暫存檔就是正式檔)
        for (let tail of ['.123-abc-defg.tmp', `.${process.pid}.800000000000.part`]) {
            for (let t of [tail, tail.toUpperCase()]) {
                let room = 255 - u8(t)
                //各組皆使目標名恰為255位元組: ASCII、3位元組字元(餘數以ASCII補齊)、4位元組代理對(同)
                for (let head of ['a'.repeat(room), 'a'.repeat(room % 3) + '測'.repeat(Math.floor(room / 3)), 'a'.repeat(room % 4) + '😀'.repeat(Math.floor(room / 4))]) {
                    let name = head + t
                    assert.strict.strictEqual(u8(name), 255)
                    let fp = path.join(dir, name)
                    let r = tmpNameOf(fp, tail)
                    let seg = lastSeg(r)
                    assert.notStrictEqual(seg.toLowerCase(), name.toLowerCase(), `${t} ${head.length}: 暫存名不得為目標名`)
                    assert.ok(seg.endsWith(tail), seg)
                    assert.ok(u8(seg) <= 255, `${u8(seg)}`)
                    assert.ok(seg.isWellFormed())
                    assert.strict.strictEqual(path.dirname(r), dir)
                    assert.ok(name.startsWith(seg.slice(0, seg.length - tail.length)), '截短者為目標名之開頭')
                }
            }
        }
    })

    it(`規則2: 暫存名之推導可指定平台(第3引數win32), 未給者依process.platform; 無全域process時以非Windows處理而不拋錯(外審ws917b-sol#3)`, function() {
        let fp = '/x/y\\' + 'c'.repeat(260)
        assert.ok(tmpNameOf(fp, '.s', false).startsWith('/x/y\\c'), '非Windows: 反斜線為名稱之一部分')
        assert.ok(tmpNameOf(fp, '.s', true).startsWith('/x/y\\ccc'), 'Windows: 反斜線為分隔字元')
        assert.strict.strictEqual(u8(tmpNameOf(fp, '.s', false).slice(3)), 255)
        assert.strict.strictEqual(u8(tmpNameOf(fp, '.s', true).slice(5)), 255)
        let url = pathToFileURL(path.resolve('./src/_tmpName.mjs')).href
        let code = `import { tmpNameOf } from ${JSON.stringify(url)}; let P = globalThis.process; let d = Object.getOwnPropertyDescriptor(globalThis, 'process'); let r = ''; try { Object.defineProperty(globalThis, 'process', { value: undefined, configurable: true, writable: true }); r = tmpNameOf(${JSON.stringify(fp)}, '.s') } catch (err) { r = 'ERR:' + err.message } finally { Object.defineProperty(globalThis, 'process', d) } P.stdout.write(r)`
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 15000, windowsHide: true })
        assert.strict.strictEqual(r.error, undefined, String(r.error))
        assert.strict.strictEqual(String(r.stdout), tmpNameOf(fp, '.s', false), String(r.stderr))
    })

    it(`規則3: 非Windows時反斜線為檔名字元(以'/'為唯一分隔字元); Windows時反斜線亦為分隔字元`, function() {
        let desc = Object.getOwnPropertyDescriptor(process, 'platform')
        let fp = '/x/y\\' + 'c'.repeat(260)
        try {
            Object.defineProperty(process, 'platform', { ...desc, value: 'linux' })
            let t = tmpPathOf(fp)
            assert.ok(t.startsWith('/x/'), t)
            let seg = t.slice(3)
            assert.ok(seg.startsWith('y\\c'), '反斜線為名稱之一部分')
            assert.strict.strictEqual(u8(seg), 255, '截短後恰為上限(以/切分, 反斜線計入最末段)')
            Object.defineProperty(process, 'platform', { ...desc, value: 'win32' })
            let t2 = tmpPathOf(fp)
            assert.ok(t2.startsWith('/x/y\\ccc'), t2)
            assert.ok(u8(t2.slice('/x/y\\'.length)) <= 255)
        }
        finally {
            Object.defineProperty(process, 'platform', desc)
        }
        assert.strict.strictEqual(process.platform, desc.value)
    })

})


describe(`長檔名之實際寫出(規則4, 實體檔案系統)`, function() {

    let root = path.resolve('./test/_tmp/fsSafeTmpName')
    let R = (...a) => path.join(root, ...a)
    //最末段之上限: NTFS為255個UTF-16碼元、ext4等為255位元組; 取ASCII 250字元(目標名本身可建立, 加尾段後超過255)
    let longName = 'L'.repeat(246) + '.txt'
    let noTmp = (d) => fs.readdirSync(d).filter((n) => n.endsWith('.tmp'))

    beforeEach(function() {
        removeSandbox(root)
        fs.mkdirSync(R('src', 'sub'), { recursive: true })
        fs.writeFileSync(R('src', 'a.txt'), 'AAA')
        fs.writeFileSync(R('src', 'sub', 'b.txt'), 'BBB')
        fs.mkdirSync(R('out'))
    })

    after(function() {
        removeSandbox(root)
    })

    it(`fsCopyFileSafe: 目標名250字元可寫出(新建與覆寫), 不留暫存檔`, function() {
        let r = fsCopyFileSafe(R('src', 'a.txt'), R('out', longName))
        assert.strict.deepStrictEqual(r, { success: 'done: ' + R('out', longName) })
        fs.writeFileSync(R('src', 'a.txt'), 'NEW')
        let r2 = fsCopyFileSafe(R('src', 'a.txt'), R('out', longName), { overwrite: true })
        assert.ok(r2.success, JSON.stringify(r2))
        assert.strict.strictEqual(fs.readFileSync(R('out', longName), 'utf8'), 'NEW')
        assert.strict.deepStrictEqual(noTmp(R('out')), [])
    })

    it(`fsWriteTextAtomic、fsWriteBufferAtomic: 目標名250字元可寫出, 不留暫存檔`, function() {
        assert.ok(fsWriteTextAtomic(R('out', longName), 'T1').success)
        assert.strict.strictEqual(fs.readFileSync(R('out', longName), 'utf8'), 'T1')
        let ln2 = 'M'.repeat(246) + '.bin'
        assert.ok(fsWriteBufferAtomic(R('out', ln2), Buffer.from([1, 2, 3])).success)
        assert.strict.deepStrictEqual([...fs.readFileSync(R('out', ln2))], [1, 2, 3])
        assert.strict.deepStrictEqual(noTmp(R('out')), [])
    })

    it(`fsDownloadFile: 目標名250字元可下載就位(暫存名經同一截短規則), 不留暫存檔`, async function() {
        let srv = http.createServer((req, res) => {
            res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 3 })
            res.end('DLX')
        })
        await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
        try {
            let fp = R('out', 'D'.repeat(246) + '.bin')
            await fsDownloadFile(`http://127.0.0.1:${srv.address().port}/x.bin`, fp)
            assert.strict.strictEqual(fs.readFileSync(fp, 'utf8'), 'DLX')
            assert.strict.deepStrictEqual(noTmp(R('out')), [])
        }
        finally {
            await new Promise((resolve) => srv.close(resolve))
        }
    })

    it(`fsDownloadFileVerify: 目標名250字元可下載就位(.part暫存名經同一截短規則, 排程第917項b輪), 暫存名最末段不超過255位元組且以.<pid>.<亂數>.part結尾, 不留暫存檔`, async function() {
        //規格: fsDownloadFileVerify之JSDoc「暫存檔`<fpOut之絕對路徑>.<pid>.<亂數>.part`(最末段超過255個UTF-8位元組者只保留fpOut之檔名部分之開頭(截去其後)至合計不超過255, 仍以`.<pid>.<亂數>.part`結尾)」; 修前暫存名之最末段為250+約20字元而建立失敗(ENAMETOOLONG或ENOENT)
        let body = Buffer.from('VERIFY-LONG-NAME')
        let sha256 = crypto.createHash('sha256').update(body).digest('hex')
        let srv = http.createServer((req, res) => {
            res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': body.length })
            res.end(body)
        })
        await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
        try {
            let fp = R('out', 'V'.repeat(246) + '.bin')
            let r = await fsDownloadFileVerify(`http://127.0.0.1:${srv.address().port}/v.bin`, fp, { sha256, size: body.length }, { maxAttempts: 1 })
            assert.strict.strictEqual(r.sha256, sha256)
            assert.strict.strictEqual(fs.readFileSync(fp, 'utf8'), 'VERIFY-LONG-NAME')
            assert.strict.deepStrictEqual(fs.readdirSync(R('out')).filter((n) => n.endsWith('.part')), [])
        }
        finally {
            await new Promise((resolve) => srv.close(resolve))
        }
    })

    it(`fsDownloadFileVerify: 暫存名(.part)之最末段不超過255位元組、上層資料夾不變、以.<pid>.<12位16進位>.part結尾(以注入之fs記下openSync之路徑)`, async function() {
        let body = Buffer.from('P')
        let sha256 = crypto.createHash('sha256').update(body).digest('hex')
        let opened = []
        let fsRec = {
            ...fs,
            openSync: (p, ...a) => {
                if (String(p).endsWith('.part')) {
                    opened.push(String(p))
                }
                return fs.openSync(p, ...a)
            },
        }
        for (let name of ['W'.repeat(246) + '.bin', '檔'.repeat(83) + '.bin', 'short.bin']) {
            let fp = R('out', name)
            await fsDownloadFileVerify('http://127.0.0.1:9/x.bin', fp, { sha256, size: 1 }, {
                fs: fsRec,
                maxAttempts: 1,
                fetch: async () => new Response(body, { status: 200, headers: { 'content-length': '1' } }),
            })
            assert.strict.strictEqual(fs.readFileSync(fp, 'utf8'), 'P')
        }
        assert.strict.strictEqual(opened.length, 3)
        let reTailPart = new RegExp(`\\.${process.pid}\\.[0-9a-f]{12}\\.part$`)
        for (let p of opened) {
            assert.ok(reTailPart.test(p), 'tail')
            assert.strict.strictEqual(path.dirname(p), R('out'))
            assert.ok(u8(lastSeg(p)) <= 255, 'last segment within 255 bytes')
        }
        //長名者截短至恰為上限附近(ASCII者恰255; 3位元組字元者不拆字而至多255), 短名者為「目標名+尾段」(同前版)
        assert.strict.strictEqual(u8(lastSeg(opened[0])), 255)
        assert.ok(u8(lastSeg(opened[1])) >= 253 && u8(lastSeg(opened[1])) <= 255, 'cjk')
        assert.ok(lastSeg(opened[2]).startsWith('short.bin.'), 'short keeps full name')
    })

    it(`fsDownloadFileVerify: 目標名(255位元組)恰以本次之.<pid>.<亂數>.part結尾時, 暫存檔不是正式檔; 校驗不符時正式檔不出現(外審ws917b-sol#1, 以固定之Math.random)`, async function() {
        //修前: 截短結果即目標名, 以排他方式於正式路徑開檔並寫入未校驗之內容(校驗不符後才刪除)
        let tail = `.${process.pid}.800000000000.part`
        let name = 'Q'.repeat(255 - tail.length) + tail
        let fp = R('out', name)
        let opened = []
        let fsRec = {
            ...fs,
            openSync: (p, ...a) => {
                opened.push(String(p))
                return fs.openSync(p, ...a)
            },
        }
        let orig = Math.random
        let err = null
        try {
            //(0.5).toString(16)為'0.8', 暫存名之亂數段為'800000000000'
            Math.random = () => 0.5
            await fsDownloadFileVerify('http://127.0.0.1:9/x.bin', fp, { sha256: '0'.repeat(64), size: 3 }, {
                fs: fsRec,
                maxAttempts: 1,
                fetch: async () => new Response(Buffer.from('BAD'), { status: 200, headers: { 'content-length': '3' } }),
            })
        }
        catch (e) {
            err = e
        }
        finally {
            Math.random = orig
        }
        assert.strict.strictEqual(err && err.code, 'E_HASH_MISMATCH', String(err && err.message))
        let parts = opened.filter((p) => p.endsWith('.part'))
        assert.strict.strictEqual(parts.length, 1, JSON.stringify(opened.map(lastSeg)))
        assert.ok(parts[0].endsWith(tail), 'tail')
        assert.notStrictEqual(lastSeg(parts[0]).toLowerCase(), name.toLowerCase(), '暫存檔不得為正式檔')
        assert.ok(u8(lastSeg(parts[0])) <= 255)
        assert.strict.strictEqual(fs.existsSync(fp), false)
        assert.strict.deepStrictEqual(fs.readdirSync(R('out')), [])
    })

    it(`fsDownloadFileVerifyCore: 無全域process時(非Node環境), 以pid=0與非Windows之路徑規則寫暫存檔並校驗, 不因取平台而失敗(外審ws917b-sol#3; 子行程)`, function() {
        this.timeout(60000)
        let url = pathToFileURL(path.resolve('./src/fsDownloadFileVerifyCore.mjs')).href
        //以'/'分隔之相對路徑(非Windows之路徑規則下亦為正確之路徑)
        let fpOut = 'test/_tmp/fsSafeTmpName/out/np.bin'
        let code = `import fs from 'fs'
import crypto from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import core from ${JSON.stringify(url)}
let P = globalThis.process
let d = Object.getOwnPropertyDescriptor(globalThis, 'process')
let opened = []
let fsRec = { ...fs, openSync: (p, ...a) => { opened.push(String(p)); return fs.openSync(p, ...a) } }
let out = {}
try {
    Object.defineProperty(globalThis, 'process', { value: undefined, configurable: true, writable: true })
    await core('http://127.0.0.1:9/x.bin', ${JSON.stringify(fpOut)}, { sha256: '0'.repeat(64), size: 3 }, { fs: fsRec, crypto, Readable, pipeline, maxAttempts: 1, fetch: async () => new Response(new Uint8Array([66, 65, 68]), { status: 200, headers: { 'content-length': '3' } }) })
    out.r = 'resolved'
}
catch (err) {
    out.code = err && err.code
    out.msg = String(err && err.message)
}
finally {
    Object.defineProperty(globalThis, 'process', d)
}
out.parts = opened.filter((p) => p.endsWith('.part'))
P.stdout.write(JSON.stringify(out))`
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 30000, windowsHide: true, cwd: process.cwd() })
        assert.strict.strictEqual(r.error, undefined, String(r.error))
        let out = JSON.parse(String(r.stdout) || '{}')
        assert.strict.strictEqual(out.code, 'E_HASH_MISMATCH', `${r.stdout} ${r.stderr}`)
        assert.strict.strictEqual(out.parts.length, 1, r.stdout)
        assert.ok(/np\.bin\.0\.[0-9a-f]{12}\.part$/.test(out.parts[0]), out.parts[0])
        assert.strict.deepStrictEqual(fs.readdirSync(R('out')), [])
    })

    it(`fsCopyFolderSafe: 目標資料夾名250字元可寫出(新建與覆寫), 不留暫存資料夾`, function() {
        let fd = R('out', 'D'.repeat(250))
        let r = fsCopyFolderSafe(R('src'), fd)
        assert.ok(r.success, JSON.stringify(r))
        let r2 = fsCopyFolderSafe(R('src'), fd, { overwrite: true })
        assert.ok(r2.success, JSON.stringify(r2))
        assert.strict.strictEqual(fs.readFileSync(path.join(fd, 'sub', 'b.txt'), 'utf8'), 'BBB')
        assert.strict.deepStrictEqual(noTmp(R('out')), [])
    })

})
