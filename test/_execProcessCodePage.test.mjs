import cp from 'child_process'
import fs from 'fs'
import path from 'path'
import { EventEmitter } from 'events'
import assert from 'assert/strict'


//規則帳本R-EXEC-CODEPAGE-01: execProcess之字碼頁
//  單位元組OEM字碼頁以內建對照表解碼; chcp輸出以句點結尾者取得到編號; codeCmd為'ansi'者取系統ANSI字碼頁
//  WSEMI_CODEPAGE_SRC可指定被測src資料夾(修前紅用); 各案以查詢字串載入全新之模組實例, 使字碼頁快取自未查過之狀態起算
let src = process.env.WSEMI_CODEPAGE_SRC ? path.resolve(process.env.WSEMI_CODEPAGE_SRC) : path.resolve('./src')
let url = (n) => `file:///${path.join(src, `${n}.mjs`).replace(/\\/g, '/')}`
let seq = 0
let freshCodec = async () => (await import(`${url('_execProcessCodec')}?case=${++seq}`)).default

let OEMS = [437, 720, 737, 775, 850, 852, 855, 857, 858, 862]

//known, 各字碼頁具代表性之字元(位元組 -> 字元), 取自各字碼頁之公開對照, 與程式內之表各自獨立
let known = {
    437: { 0x81: 'ü', 0x82: 'é', 0xa5: 'Ñ', 0xb3: '│', 0xc4: '─', 0xdb: '█', 0xe1: 'ß', 0xe3: 'π', 0xf8: '°', 0xfb: '√', 0xff: '\u00a0' },
    720: { 0x82: 'é', 0x99: 'آ', 0x9f: 'ا', 0xa0: 'ب', 0xe0: 'ض', 0xf0: '≡' },
    737: { 0x80: 'Α', 0x97: 'Ω', 0x98: 'α', 0xe0: 'ω', 0xb3: '│' },
    775: { 0x80: 'Ć', 0x8a: 'Ŗ', 0xb5: 'Ą', 0xd0: 'ą', 0xc4: '─' },
    850: { 0x81: 'ü', 0x82: 'é', 0x9b: 'ø', 0x9d: 'Ø', 0xa9: '®', 0xb5: 'Á', 0xc6: 'ã', 0xd5: 'ı', 0xe1: 'ß', 0xf5: '§' },
    852: { 0x82: 'é', 0x88: 'ł', 0x9d: 'Ł', 0xa5: 'ą', 0x98: 'ś', 0xe7: 'š', 0xfd: 'ř', 0xe1: 'ß' },
    855: { 0x80: 'ђ', 0xa0: 'а', 0xa1: 'А', 0xef: '№' },
    857: { 0x8d: 'ı', 0x98: 'İ', 0x9e: 'Ş', 0x9f: 'ş', 0xa6: 'Ğ', 0xa7: 'ğ', 0x81: 'ü', 0xd5: '\ufffd', 0xe7: '\ufffd', 0xf2: '\ufffd' },
    858: { 0xd5: '€', 0x9b: 'ø', 0xe1: 'ß' },
    862: { 0x80: 'א', 0x9a: 'ת', 0xa5: 'Ñ', 0xe1: 'ß' },
}
let all256 = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
let whole = (codec, label, buf) => {
    let d = codec.createDecoder(label)
    return d.write(buf) + d.end()
}

//withPlatform, 期間內process.platform換為v
let withPlatform = async (v, f) => {
    let o = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { ...o, value: v })
    try {
        return await f()
    }
    finally {
        Object.defineProperty(process, 'platform', o)
    }
}

//withStub, 期間內以假函數取代cp.execFile(chcp.com與reg.exe, 依程式名分別回覆), 記錄呼叫; cp.exec一律不得被呼叫(兩者皆不經shell); 不起任何子程序
let withStub = async ({ chcp = null, reg = null }, f) => {
    let o = { exec: cp.exec, execFile: cp.execFile }
    let calls = []
    let isChcp = (prog) => /chcp/i.test(prog)
    cp.exec = (prog) => {
        calls.push({ fn: 'exec', prog, rest: [] })
        throw new Error('exec must not be used')
    }
    cp.execFile = (prog, ...rest) => {
        let cb = rest.pop()
        calls.push({ fn: 'execFile', prog, rest })
        let out = isChcp(prog) ? chcp : reg
        let v = typeof out === 'function' ? out(calls.filter((c) => isChcp(c.prog) === isChcp(prog)).length) : out
        queueMicrotask(() => v instanceof Error ? cb(v, '') : cb(null, v))
        return new EventEmitter()
    }
    try {
        return await withPlatform('win32', () => f(calls))
    }
    finally {
        Object.assign(cp, o)
    }
}
let regOut = (n) => `\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage\r\n    ACP    REG_SZ    ${n}\r\n\r\n`


describe('_execProcessCodePage', function() {
    this.timeout(60000)

    describe('內建對照表', function() {

        it('每個字碼頁皆256個位元組各得一個字元, 0x00~0x7F同ASCII, 代表性字元正確', async function() {
            let codec = await freshCodec()
            for (let n of OEMS) {
                let label = codec.codePageToLabel(n)
                assert.equal(label, `ibm${n}`)
                let s = whole(codec, label, all256)
                assert.equal(s.length, 256, `${n}`)
                assert.equal(s.slice(0, 128), all256.subarray(0, 128).toString('latin1'), `${n}`)
                for (let b in known[n]) {
                    assert.equal(s[b], known[n][b], `${n}:${Number(b).toString(16)}`)
                }
            }
        })

        it('與作業系統之對照檔逐碼相同(僅Windows; 系統以私用區字元表示之未定義位元組為U+FFFD)', async function() {
            let dir = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
            if (process.platform !== 'win32' || !OEMS.every((n) => fs.existsSync(path.join(dir, `C_${n}.NLS`)))) {
                this.skip()
            }
            let codec = await freshCodec()
            for (let n of OEMS) {
                let b = fs.readFileSync(path.join(dir, `C_${n}.NLS`))
                assert.deepEqual([b.readUInt16LE(0), b.readUInt16LE(2), b.readUInt16LE(4)], [13, n, 1]) //檔頭: 長度、字碼頁編號、每字元位元組數
                let want = ''
                for (let i = 0; i < 256; i++) {
                    let v = b.readUInt16LE((14 + i) * 2)
                    want += String.fromCharCode(v >= 0xe000 && v <= 0xf8ff ? 0xfffd : v)
                }
                assert.ok(whole(codec, `ibm${n}`, all256) === want, `code page ${n} differs from the system table`)
            }
        })

        it('各種寫法皆對應同一標籤, 未收之編號不支援', async function() {
            let codec = await freshCodec()
            for (let n of OEMS) {
                for (let s of [`cp${n}`, `CP${n}`, `${n}`, ` ibm${n} `, `windows-${n}`]) {
                    assert.deepEqual(codec.normalizeCodeCmd(s), { mode: 'fixed', label: `ibm${n}` }, s)
                }
            }
            for (let s of ['cp860', '864', 'ibm869', 'cp000', 'ibm', 'constructor', '__proto__', 'hasOwnProperty']) {
                assert.equal(codec.normalizeCodeCmd(s), null, s)
            }
            assert.deepEqual(codec.normalizeCodeCmd('cp866'), { mode: 'fixed', label: 'ibm866' })
        })

        it('串流解碼與整段解碼相同(每一種切點), auto改判後亦同', async function() {
            let codec = await freshCodec()
            let buf = Buffer.from([0x41, 0x81, 0xb3, 0xc4, 0xe1, 0x42, 0xd5, 0xff, 0x0a])
            for (let n of OEMS) {
                let want = whole(codec, `ibm${n}`, buf)
                for (let i = 0; i <= buf.length; i++) {
                    let d = codec.createDecoder(`ibm${n}`)
                    assert.equal(d.write(buf.subarray(0, i)) + d.write(buf.subarray(i)) + d.end(), want, `${n}@${i}`)
                    assert.deepEqual([d.switched, d.label], [false, `ibm${n}`])
                }
                let r = codec.decodeAuto(buf, `ibm${n}`)
                assert.deepEqual(r, { text: want, switched: true })
            }
        })

    })

    describe('主控台字碼頁(chcp)', function() {

        it('輸出以句點結尾或編號後有其他文字者皆取得到編號', async function() {
            let cases = [
                ['Active code page: 437\r\n', 'ibm437'],
                ['Aktive Codepage: 850.\r\n', 'ibm850'],
                ['Tabela de c\xf3digos p\xe1gina ativa: 850\r\n', 'ibm850'],
                ['Akt\xedvna znakov\xe1 str\xe1nka: 852. \r\n\r\n', 'ibm852'],
                ['\xaa\xba\xa5X\xadX: 950', 'big5'],
                ['65001', 'utf-8'],
                ['1258.', 'windows-1258'],
            ]
            for (let [out, label] of cases) {
                await withStub({ chcp: out }, async (calls) => {
                    let codec = await freshCodec()
                    assert.equal(await codec.getSystemCodePage(), label, out)
                    assert.equal(await codec.getSystemCodePage(), label)
                    assert.equal(calls.length, 1) //查一次並快取
                })
            }
        })

        it('以<SystemRoot>\\System32\\chcp.com之絕對路徑查一次(不經shell與PATH), 不開視窗且有逾時上限; SystemRoot為相對路徑者用C:\\Windows', async function() {
            let has = Object.prototype.hasOwnProperty.call(process.env, 'SystemRoot')
            let o = process.env.SystemRoot
            try {
                for (let [root, exe] of [['D:\\Win', 'D:\\Win\\System32\\chcp.com'], ['.', 'C:\\Windows\\System32\\chcp.com'], ['Windows', 'C:\\Windows\\System32\\chcp.com']]) {
                    process.env.SystemRoot = root
                    await withStub({ chcp: 'Active code page: 437\r\n' }, async (calls) => {
                        let codec = await freshCodec()
                        assert.equal(await codec.getSystemCodePage(), 'ibm437')
                        assert.deepStrictEqual(calls, [{ fn: 'execFile', prog: exe, rest: [[], { windowsHide: true, encoding: 'latin1', timeout: 10000 }] }])
                    })
                }
            }
            finally {
                if (has) {
                    process.env.SystemRoot = o
                }
                else {
                    delete process.env.SystemRoot
                }
            }
        })

        it('本機實查: 非同步版與同步版得相同之標籤(僅Windows)', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let a = await (await freshCodec()).getSystemCodePage()
            let b = (await freshCodec()).getSystemCodePageSync()
            assert.equal(a, b)
            assert.ok(typeof a === 'string' && a !== '')
        })

        it('取不到編號或不支援之編號為utf-8且不快取', async function() {
            for (let bad of ['no digits', '', 'page 99999.', new Error('x')]) {
                await withStub({ chcp: (i) => i === 1 ? bad : 'Aktive Codepage: 850.' }, async (calls) => {
                    let codec = await freshCodec()
                    assert.deepEqual([await codec.getSystemCodePage(), await codec.getSystemCodePage()], ['utf-8', 'ibm850'])
                    assert.equal(calls.length, 2)
                })
            }
        })

        it('同步版(taskkill之錯誤輸出)同樣取得到句點結尾之編號, 查一次並快取; 不開視窗, 逾時預設10秒而可指定', async function() {
            let o = cp.spawnSync
            let has = Object.prototype.hasOwnProperty.call(process.env, 'SystemRoot')
            let root = process.env.SystemRoot
            let exe = 'D:\\Win\\System32\\chcp.com'
            process.env.SystemRoot = 'D:\\Win'
            try {
                for (let [args, timeout] of [[[], 10000], [[1500], 1500]]) {
                    let calls = []
                    cp.spawnSync = (...a) => {
                        calls.push(a)
                        return { status: 0, stdout: 'Aktive Codepage: 850.\r\n' }
                    }
                    await withPlatform('win32', async () => {
                        let codec = await freshCodec()
                        assert.equal(codec.getSystemCodePageSync(...args), 'ibm850')
                        assert.equal(codec.getSystemCodePageSync(...args), 'ibm850')
                    })
                    assert.deepStrictEqual(calls, [[exe, [], { windowsHide: true, encoding: 'latin1', timeout }]])
                }
            }
            finally {
                cp.spawnSync = o
                if (has) {
                    process.env.SystemRoot = root
                }
                else {
                    delete process.env.SystemRoot
                }
            }
        })

    })

    describe('ANSI字碼頁', function() {

        it('以<SystemRoot>\\System32\\reg.exe之絕對路徑查ACP一次並快取', async function() {
            for (let [n, label] of [[1252, 'windows-1252'], [1250, 'windows-1250'], [950, 'big5'], [936, 'gbk'], [65001, 'utf-8'], [874, 'windows-874']]) {
                await withStub({ reg: regOut(n) }, async (calls) => {
                    let codec = await freshCodec()
                    assert.deepEqual([await codec.getAnsiCodePage(), await codec.getAnsiCodePage()], [label, label])
                    assert.equal(calls.length, 1)
                    assert.equal(calls[0].fn, 'execFile')
                    assert.match(calls[0].prog, /^[A-Za-z]:\\.+\\System32\\reg\.exe$/)
                    assert.deepEqual(calls[0].rest[0], ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'])
                    assert.deepEqual(calls[0].rest[1], { windowsHide: true, encoding: 'latin1', timeout: 10000 }) //查詢有逾時上限, 查詢卡住時不得使指令之結果無法回報
                })
            }
        })

        it('查不到者為utf-8且不快取(同system)', async function() {
            for (let bad of [new Error('x'), '', regOut('abc'), regOut(99999), '    OEMCP    REG_SZ    437\r\n', '    MACP    REG_SZ    437\r\n']) {
                await withStub({ reg: (i) => i === 1 ? bad : regOut(1252) }, async (calls) => {
                    let codec = await freshCodec()
                    assert.deepEqual([await codec.getAnsiCodePage(), await codec.getAnsiCodePage()], ['utf-8', 'windows-1252'])
                    assert.equal(calls.length, 2)
                })
            }
            await withPlatform('win32', async () => {
                let o = cp.execFile
                cp.execFile = () => {
                    throw new Error('EPERM')
                }
                try {
                    assert.equal(await (await freshCodec()).getAnsiCodePage(), 'utf-8')
                }
                finally {
                    cp.execFile = o
                }
            })
        })

        it('非Windows平台一律utf-8, 不起子程序', async function() {
            await withStub({ reg: regOut(1252), chcp: '437' }, (calls) => withPlatform('linux', async () => {
                let codec = await freshCodec()
                assert.deepEqual([await codec.getAnsiCodePage(), await codec.getSystemCodePage(), calls.length], ['utf-8', 'utf-8', 0])
            }))
        })

        it('本機實查與登錄檔之ACP相符(僅Windows)', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let out = cp.execFileSync(path.join(process.env.SystemRoot, 'System32', 'reg.exe'), ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'], { encoding: 'latin1', windowsHide: true })
            let codec = await freshCodec()
            assert.equal(await codec.getAnsiCodePage(), codec.codePageToLabel(/ACP\s+REG_SZ\s+(\d+)/.exec(out)[1]))
        })

    })

    describe('execProcess端對端', function() {

        //以子行程執行: 先以替身固定chcp與reg.exe之輸出(真的起node子程序), 使437/1252之情形於任何主機皆可驗
        let run = (codeCmd, mode) => {
            let code = `
                import cp from 'child_process'
                let o = { execFile: cp.execFile }
                let outs = [[/chcp\\.com$/, 'Aktive Codepage: 850.\\r\\n'], [/reg\\.exe$/, ${JSON.stringify(regOut(1252))}]]
                cp.execFile = (p, ...a) => {
                    let hit = outs.find((v) => v[0].test(p))
                    return hit ? void queueMicrotask(() => a.at(-1)(null, hit[1])) : o.execFile(p, ...a)
                }
                Object.defineProperty(process, 'platform', { value: 'win32' })
                let execProcess = (await import(${JSON.stringify(url('execProcess'))})).default
                let evs = []
                let r = await execProcess(process.execPath, ['-e', 'process.stdout.write(Buffer.from([0x41, 0x81, 0xe1, 0xd5]))'], { codeCmd: ${JSON.stringify(codeCmd)}, mode: ${JSON.stringify(mode)}, onTrace: (e) => e.type === 'switch' && evs.push(e.label) })
                process.stdout.write(JSON.stringify({ r, evs }))
            `
            let res = cp.spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 30000 })
            assert.equal(res.status, 0, res.stderr)
            return JSON.parse(res.stdout)
        }

        it('主控台字碼頁850、ANSI字碼頁1252之系統: system與auto得850之字元, ansi得1252之字元, 指定cp437者得437之字元', function() {
            for (let mode of ['spawn', 'execFile']) {
                assert.deepEqual(run('system', mode), { r: 'Aüßı', evs: [] })
                assert.deepEqual(run('auto', mode), { r: 'Aüßı', evs: ['ibm850'] })
                assert.deepEqual(run('ansi', mode), { r: 'A\u0081áÕ', evs: [] })
                assert.deepEqual(run('cp437', mode), { r: 'Aüß╒', evs: [] })
            }
        })

    })

})
