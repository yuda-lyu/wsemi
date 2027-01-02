import fs from 'fs'
import path from 'path'
import util from 'util'
import assert from 'assert'
import { fileURLToPath } from 'url'
import getDiagBriefErr from '../src/getDiagBriefErr.mjs'
import getDiag from '../src/getDiag.mjs'
import { CODES } from '../src/_diagCodes.mjs'
import strCompareForVersion from '../src/strCompareForVersion.mjs'
import pmTimeout from '../src/pmTimeout.mjs'
import diagSuite from './tools/diagSuite.mjs'
import { genWsemiCodeTriggers } from './tools/wsemiCodeKit.mjs'
import { scanCode, scanDir } from './tools/errCodeScan.mjs'


//getDiagBriefErr為錯誤之安全摘要, 規則見sgud/rule/rulebook_diag.md之R-DIAG-01


describe(`getDiagBriefErr`, function() {

    it(`should not accept codes by pattern, only listed members`, function() {
        //設計§3.3: 不用任何樣式, 整數只收集合明列者
        let f = (c, codes) => getDiagBriefErr(Object.assign(new Error('x'), { code: c }), { codes }).errCode
        assert.strict.deepStrictEqual([f('SQLITE_FOO', ['sqlite']), f('MDB_X', ['lmdb']), f(2627, ['mssql']), f(2627, []), f('DuplicateKey', ['mongoServer'])], [undefined, undefined, 2627, undefined, 'DuplicateKey'])
    })

    it(`should ignore unknown code set names and invalid opt`, function() {
        //設計§3.3: 宣告之集合名稱不存在者不收; opt任何值不拋錯
        let e = Object.assign(new Error('x'), { code: '23505' })
        assert.strict.deepStrictEqual([getDiagBriefErr(e, { codes: ['nope', 'toString'] }), getDiagBriefErr(e, null), getDiagBriefErr(e, 'x')], [{ errType: 'Error' }, { errType: 'Error' }, { errType: 'Error' }])
    })

    diagSuite('getDiagBriefErr')

})


//排程第610項①⑧(twsm1): opt.format恰為'text'時回行內字串'(errType errCode)'; fetch(undici)之系統錯誤碼在cause.code, 須nested: ['cause'](JSDoc範例)
describe(`getDiagBriefErr format text and fetch cause`, function() {

    let mk = (msg, code) => Object.assign(new Error(msg), { code })

    it(`should return '(errType errCode)' or '(errType)' when opt.format is 'text', with the same whitelist as the object form`, function() {
        let r = [
            getDiagBriefErr(mk('no such file /home/u/secret.txt', 'ENOENT'), { format: 'text' }),
            getDiagBriefErr(new RangeError('bad 123'), { format: 'text' }),
            getDiagBriefErr(mk('dup', '23505'), { format: 'text' }), //不在允許集合之代碼不列
            getDiagBriefErr(mk('dup', '23505'), { format: 'text', codes: ['sqlstate'] }),
            getDiagBriefErr(mk('m', 2), { format: 'text', codes: ['mongoServer'] }),
            getDiagBriefErr(Object.assign(new Error('x'), { name: 'Evil name here' }), { format: 'text' }), //非白名單之類別名一律Error
            getDiagBriefErr('plain string', { format: 'text' }),
            getDiagBriefErr(null, { format: 'text' }),
            getDiagBriefErr(Object.assign(new TypeError('fetch failed'), { cause: mk('c', 'ECONNREFUSED') }), { format: 'text', nested: ['cause'] }),
        ]
        assert.strict.deepStrictEqual(r, ['(Error ENOENT)', '(RangeError)', '(Error)', '(Error 23505)', '(Error 2)', '(Error)', '(string)', '(null)', '(TypeError ECONNREFUSED)'])
    })

    it(`should keep the object form for any format other than exactly 'text' (missing, other strings, non-strings, accessor not executed)`, function() {
        let e = mk('x', 'ENOENT')
        let n = 0
        let acc = {}
        Object.defineProperty(acc, 'format', {
            get: () => {
                n++; return 'text'
            },
            enumerable: true
        })
        let inherited = Object.create({ format: 'text' })
        for (let o of [undefined, null, {}, { format: 'TEXT' }, { format: 'text ' }, { format: true }, { format: ['text'] }, acc, inherited, new Proxy({ format: 'text' }, {}), 'text']) {
            assert.strict.deepStrictEqual(getDiagBriefErr(e, o), { errType: 'Error', errCode: 'ENOENT' }, String(o))
        }
        assert.strict.deepStrictEqual(n, 0)
    })

    it(`should read the system error code of a real fetch failure only from cause.code with nested ['cause'] (JSDoc example)`, async function() {
        let net = await import('net')
        //取一個剛關閉之本機埠(無服務監聽, 不連外)
        let port = await new Promise((resolve) => {
            let sv = net.createServer()
            sv.listen(0, '127.0.0.1', () => {
                let p = sv.address().port
                sv.close(() => resolve(p))
            })
        })
        let err = null
        try {
            await fetch(`http://127.0.0.1:${port}/`)
        }
        catch (e) {
            err = e
        }
        assert.strict.deepStrictEqual(err !== null, true)
        assert.strict.deepStrictEqual(getDiagBriefErr(err), { errType: 'TypeError' })
        assert.strict.deepStrictEqual(getDiagBriefErr(err, { nested: ['cause'] }), { errType: 'TypeError', errCode: 'ECONNREFUSED' })
        assert.strict.deepStrictEqual(getDiagBriefErr(err, { nested: ['cause'], format: 'text' }), '(TypeError ECONNREFUSED)')
    })

})


//排程第621項②(twsm2): NODE集合納入undici(Node內建fetch)之連線與回應層代碼; 以真實fetch失敗(本機服務, 不連外網)之cause.code驗證(ERR_SSL_PROTOCOL_ERROR原亦列入, 第663項經主控裁定移除: 為Chromium之網路錯誤名, Node不產生)
describe(`getDiagBriefErr undici codes of real fetch failures`, function() {
    this.timeout(30000)

    let net = null
    let http = null
    before(async function() {
        net = await import('net')
        http = await import('http')
    })
    let listen = (sv) => {
        return new Promise((resolve) => {
            sv.listen(0, '127.0.0.1', () => resolve(sv.address().port))
        })
    }
    let close = (sv, socks) => {
        return new Promise((resolve) => {
            socks.forEach((s) => s.destroy())
            if (sv.closeAllConnections) {
                sv.closeAllConnections()
            }
            sv.close(() => resolve())
        })
    }
    let brief = (e) => getDiagBriefErr(e, { nested: ['cause'] })
    //rawServer, 原始TCP服務: 收到請求後交onReq寫出回應
    let rawServer = async (onReq) => {
        let socks = []
        let sv = net.createServer((s) => {
            socks.push(s)
            s.once('data', () => onReq(s))
        })
        let port = await listen(sv)
        return { sv, socks, url: `http://127.0.0.1:${port}/` }
    }

    it(`should list UND_ERR_SOCKET of a body cut off in the middle (TypeError terminated)`, async function() {
        let socks = []
        let sv = http.createServer((req, res) => {
            socks.push(req.socket)
            res.writeHead(200, { 'content-length': '1000' })
            res.write('x'.repeat(10))
        })
        let port = await listen(sv)
        let err = null
        try {
            let res = await fetch(`http://127.0.0.1:${port}/`) //已收到標頭
            socks.forEach((s) => s.destroy()) //本體中途斷線
            await res.arrayBuffer()
        }
        catch (e) {
            err = e
        }
        await close(sv, socks)
        assert.strict.deepStrictEqual([err && err.message, err && err.cause && err.cause.code], ['terminated', 'UND_ERR_SOCKET'])
        assert.strict.deepStrictEqual(brief(err), { errType: 'TypeError', errCode: 'UND_ERR_SOCKET' })
        assert.strict.deepStrictEqual(getDiagBriefErr(err, { nested: ['cause'], format: 'text' }), '(TypeError UND_ERR_SOCKET)')
    })

    it(`should list UND_ERR_HEADERS_OVERFLOW and UND_ERR_RES_CONTENT_LENGTH_MISMATCH of real responses`, async function() {
        let a = await rawServer((s) => {
            s.write(`HTTP/1.1 200 OK\r\nX-Big: ${'a'.repeat(70000)}\r\nContent-Length: 2\r\n\r\nok`)
        })
        let e1 = null
        try {
            await fetch(a.url)
        }
        catch (e) {
            e1 = e
        }
        await close(a.sv, a.socks)
        let b = await rawServer((s) => {
            s.write('HTTP/1.1 200 OK\r\nContent-Length: 20\r\nConnection: close\r\n\r\nok')
            s.end()
        })
        let e2 = null
        try {
            let res = await fetch(b.url)
            await res.arrayBuffer()
        }
        catch (e) {
            e2 = e
        }
        await close(b.sv, b.socks)
        assert.strict.deepStrictEqual([brief(e1), brief(e2)], [{ errType: 'TypeError', errCode: 'UND_ERR_HEADERS_OVERFLOW' }, { errType: 'TypeError', errCode: 'UND_ERR_RES_CONTENT_LENGTH_MISMATCH' }])
    })

    it(`should list UND_ERR_HEADERS_TIMEOUT and UND_ERR_BODY_TIMEOUT of a slow local server (fetch with an undici Agent of short timeouts; skipped without the undici package)`, async function() {
        let Agent = null
        try {
            Agent = (await import('undici')).Agent
        }
        catch (e) {
            this.skip() //undici套件為間接相依(非本套件之相依), 不存在時略過
        }
        //標頭逾時: 接受連線而不回應
        let a = await rawServer(() => {})
        let e1 = null
        try {
            await fetch(a.url, { dispatcher: new Agent({ headersTimeout: 200 }) })
        }
        catch (e) {
            e1 = e
        }
        await close(a.sv, a.socks)
        //本體逾時: 送標頭與1位元組後不再送
        let b = await rawServer((s) => {
            s.write('HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\nx')
        })
        let e2 = null
        try {
            let res = await fetch(b.url, { dispatcher: new Agent({ bodyTimeout: 200 }) })
            await res.arrayBuffer()
        }
        catch (e) {
            e2 = e
        }
        await close(b.sv, b.socks)
        assert.strict.deepStrictEqual([brief(e1), brief(e2)], [{ errType: 'TypeError', errCode: 'UND_ERR_HEADERS_TIMEOUT' }, { errType: 'TypeError', errCode: 'UND_ERR_BODY_TIMEOUT' }])
    })

    it(`should list the undici codes not reproducible locally, and the HPE_* of its parser, and not list undici codes of argument or usage errors nor ERR_SSL_PROTOCOL_ERROR (a Chromium network error name that Node does not produce; 第663項)`, function() {
        let f = (c) => brief(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: c }) })).errCode
        assert.strict.deepStrictEqual(['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_CLOSED', 'UND_ERR_DESTROYED', 'UND_ERR_PRX_TLS'].map(f), ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_CLOSED', 'UND_ERR_DESTROYED', 'UND_ERR_PRX_TLS'])
        assert.strict.deepStrictEqual(f('HPE_INVALID_CONSTANT'), 'HPE_INVALID_CONSTANT') //HTTP剖析器之代碼另為一集合, 見getDiagBriefErrNative.test.mjs
        assert.strict.deepStrictEqual(['UND_ERR_INVALID_ARG', 'UND_ERR_NOT_SUPPORTED', 'UND_ERR_INFO', 'UND_ERR_HTTP_PARSER', 'UND_ERR_', 'ERR_SSL_PROTOCOL_ERROR'].map(f), [undefined, undefined, undefined, undefined, undefined, undefined])
        assert.ok(!CODES.NODE.includes('ERR_SSL_PROTOCOL_ERROR'), 'ERR_SSL_PROTOCOL_ERROR must not be listed')
    })

    //第663項(主控裁定): NODE集合限以Node或undici實證之代碼; 以執行中之Node之內建原始碼(errors、undici、crypto與tls之常數)逐一核對, 唯OpenSSL之原因碼(ERR_SSL_*)只在握手時動態產生, 以真實連線核對
    it(`(第663項) every code of CODES.NODE should be evidenced by the running Node: its built-in sources, a real TLS handshake for the OpenSSL reason codes, or a real load failure for the native-layer code`, async function() {
        let src = ''
        try {
            src = Object.values(process.binding('natives')).map((v) => String(v)).join('\n') // eslint-disable-line n/no-deprecated-api
        }
        catch (err) {
            src = ''
        }
        assert.ok(src.length > 100000, 'the built-in sources of the running Node should be readable (process.binding natives)')
        let dynamic = ['ERR_SSL_WRONG_VERSION_NUMBER'] //OpenSSL之原因碼, 於握手時動態產生為ERR_SSL_+原因
        let native = ['ERR_DLOPEN_FAILED', 'ERR_DLOPEN_DISABLED'] //C++層(原生模組載入)產生, 不在內建之JS原始碼(ws1215c第8項c); 證據為真實載入失敗之觸發, 見getDiagBriefErrNodeLoad.test.mjs(以process.dlopen與require各觸發並比對err.code)
        let composed = (c) => /^UND_ERR_SOCKS5_REPLY_[1-8]$/.test(c) && src.includes('UND_ERR_SOCKS5_REPLY_') //原始碼以前綴加代理之回覆碼組成, 以前綴為證
        let missing = CODES.NODE.filter((c) => !dynamic.includes(c) && !native.includes(c) && !src.includes(c) && !composed(c))
        assert.strict.deepStrictEqual(missing, [], `codes without evidence in the running Node: ${missing.join(' ')}`)

        //ERR_SSL_WRONG_VERSION_NUMBER: 以內建fetch之https連到純http之本機服務(不連外網), cause.code為該碼(node:https之request則為EPROTO)
        let sv = http.createServer((q, s) => s.end('x'))
        let port = await listen(sv)
        let got = null
        try {
            await fetch(`https://127.0.0.1:${port}/`)
        }
        catch (e) {
            got = e && e.cause && e.cause.code
        }
        await new Promise((resolve) => sv.close(() => resolve()))
        assert.strict.deepStrictEqual(got, 'ERR_SSL_WRONG_VERSION_NUMBER')
        assert.ok(CODES.NODE.includes(got), 'the code obtained from the real handshake must be listed')
    })

    //排程第621項②複核(2026-11-27): 代碼集合以「執行中之Node所內建之undici」之實際代碼核對, 不憑記憶列
    it(`(第621項) every listed UND_ERR_* code should exist in the undici bundled with the running Node, every UND_ERR_* code of that undici should be either listed or known as not listed, and only the listed ones should pass`, function() {
        let src = ''
        try {
            //內建之undici原始碼只能經process.binding('natives')讀出(無公開API); 唯讀、只取代碼字串; 日後Node移除此途徑時本案轉紅, 須改核對來源
            src = String(process.binding('natives')['internal/deps/undici/undici'] || '') // eslint-disable-line n/no-deprecated-api
        }
        catch (err) {
            src = ''
        }
        assert.ok(src.length > 0, 'the bundled undici source of the running Node should be readable (process.binding natives)')
        //樣式須含數字(否則UND_ERR_SOCKS5被截成不存在之UND_ERR_SOCKS而誤過); 以底線結尾者為組字用之前綴, 非代碼
        let found = src.match(/UND_ERR_[A-Z0-9_]+/g) || []
        let real = new Set(found.filter((c) => !c.endsWith('_')))
        let REPLY = 'UND_ERR_SOCKS5_REPLY_'
        let isReply = (c) => /^UND_ERR_SOCKS5_REPLY_[1-8]$/.test(c)
        if (found.includes(REPLY)) { //回覆碼1至8(RFC 1928)以前綴加數字組成, 原始碼含前綴即為有
            for (let i = 1; i <= 8; i++) {
                real.add(`${REPLY}${i}`)
            }
        }
        let listed = CODES.NODE.filter((c) => c.startsWith('UND_ERR_'))
        assert.ok(listed.length >= 10, 'listed UND_ERR_* codes should be found')
        //NEWER, 只見於較新undici之代碼 → 核實所用之版本(npm之7.24.8尚無; 執行中之Node內建版低於此版時允許不在, 以免舊版Node誤紅)
        let SOCKS5 = ['UND_ERR_SOCKS5', 'UND_ERR_SOCKS5_VERSION', 'UND_ERR_SOCKS5_AUTH_REJECTED', 'UND_ERR_SOCKS5_AUTH_METHOD', 'UND_ERR_SOCKS5_AUTH_VERSION', 'UND_ERR_SOCKS5_AUTH_FAILED', 'UND_ERR_SOCKS5_REPLY_VERSION', 'UND_ERR_SOCKS5_ADDR_TYPE', 'UND_ERR_SOCKS5_REPLY_1', 'UND_ERR_SOCKS5_REPLY_2', 'UND_ERR_SOCKS5_REPLY_3', 'UND_ERR_SOCKS5_REPLY_4', 'UND_ERR_SOCKS5_REPLY_5', 'UND_ERR_SOCKS5_REPLY_6', 'UND_ERR_SOCKS5_REPLY_7', 'UND_ERR_SOCKS5_REPLY_8']
        let NEWER = { UND_ERR_PRX_CONN: '7.30.5' }
        for (let c of SOCKS5) {
            NEWER[c] = '7.30.1'
        }
        assert.strict.deepStrictEqual(SOCKS5.filter((c) => !listed.includes(c)), [], 'the SOCKS5 family (connecting through a SOCKS5 proxy) should be listed')
        assert.strict.deepStrictEqual(listed.filter((c) => c.startsWith(REPLY) && c !== 'UND_ERR_SOCKS5_REPLY_VERSION' && !isReply(c)), [])
        let ver = String(process.versions.undici || '0.0.0')
        for (let c of listed) {
            let older = NEWER[c] !== undefined && strCompareForVersion(ver, NEWER[c]) < 0
            assert.ok(real.has(c) || older, `${c} should exist in the bundled undici ${ver}`)
        }
        //UNLISTED, 刻意不列者(攔截器、參數用法、WebSocket、剖析器或用戶端自設上限, 見_diagCodes.mjs之註解); 內建原始碼出現兩份名單皆無之代碼時轉紅, 由維護者決定歸屬
        let UNLISTED = ['UND_ERR_REDIRECT_MAX', 'UND_ERR_WS_MESSAGE_SIZE_EXCEEDED', 'UND_ERR_ABORTED', 'UND_ERR_ABORT', 'UND_ERR_HTTP_PARSER', 'UND_ERR_INVALID_ARG', 'UND_ERR_INVALID_RETURN_VALUE', 'UND_ERR_NOT_SUPPORTED', 'UND_ERR_INFO', 'UND_ERR_REQ_RETRY', 'UND_ERR_RESPONSE', 'UND_ERR_BPL_MISSING_UPSTREAM', 'UND_ERR_MAX_ORIGINS_REACHED', 'UND_ERR_RES_EXCEEDED_MAX_SIZE', 'UND_ERR_REQ_CONTENT_LENGTH_MISMATCH']
        assert.strict.deepStrictEqual([...real].filter((c) => !listed.includes(c) && !UNLISTED.includes(c)), [], 'every code of the bundled undici should be in exactly one of the two lists')
        assert.strict.deepStrictEqual(UNLISTED.filter((c) => listed.includes(c)), [])
        let f = (c) => brief(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: c }) })).errCode
        for (let c of [...SOCKS5, 'UND_ERR_PRX_CONN', 'UND_ERR_PRX_TLS']) {
            assert.strict.deepStrictEqual(f(c), c)
        }
        for (let c of ['UND_ERR_SOCKS', 'UND_ERR_SOCKS5_REPLY_', 'UND_ERR_SOCKS5_REPLY_0', 'UND_ERR_SOCKS5_REPLY_9', ...UNLISTED]) { //UND_ERR_SOCKS為undici未曾有之代碼
            assert.strict.deepStrictEqual([c, f(c)], [c, undefined])
        }
    })

})


//R-DIAG-01規則7: 本套件函數所產生之錯誤代碼(_diagCodes.mjs之WSEMI)恆在允許集合, 逐一明列, 各以真實呼叫實證
describe(`getDiagBriefErr codes of wsemi itself (WSEMI)`, function() {

    let mk = (msg, code) => Object.assign(new Error(msg), { code })

    //grab, 取得pm之拒絕原因
    let grab = async (pm) => {
        try {
            await pm
        }
        catch (err) {
            return err
        }
        throw new Error('must reject')
    }

    it(`should list the code of a real pmTimeout timeout in every format, without its message (label)`, async function() {
        let e = await grab(pmTimeout(new Promise(() => {}), 1, { label: 'job-of-alice' }))
        assert.strict.deepStrictEqual([e.code, e.message], ['TIMEOUT', 'job-of-alice timeout[1ms]']) //前提: 真實之逾時錯誤, 訊息含呼叫端之label
        assert.strict.deepStrictEqual(getDiagBriefErr(e), { errType: 'Error', errCode: 'TIMEOUT' })
        assert.strict.deepStrictEqual(getDiagBriefErr(e, { codes: ['sqlite'] }), { errType: 'Error', errCode: 'TIMEOUT' }) //恆含, 與opt.codes之宣告無關
        assert.strict.deepStrictEqual(getDiagBriefErr(e, { format: 'text' }), '(Error TIMEOUT)')
        let r = getDiagBriefErr(e, { format: 'error' })
        assert.strict.deepStrictEqual([r.message, r.code, String(r.stack).includes('alice')], ['operation failed (code TIMEOUT)', 'TIMEOUT', false])
        let w = Object.assign(new Error('outer'), { cause: e })
        assert.strict.deepStrictEqual([getDiagBriefErr(w), getDiagBriefErr(w, { nested: ['cause'] })], [{ errType: 'Error' }, { errType: 'Error', errCode: 'TIMEOUT' }]) //巢狀者須宣告opt.nested, 同其他代碼
    })

    it(`should take the TIMEOUT of the outer error and not the code of its cause, with and without opt.nested, in every format`, function() {
        //規則7: 本身之code在允許集合內者即採用, 不再看opt.nested; 故外層為TIMEOUT者, 內層原因之代碼不列
        let inner = mk('connect ECONNREFUSED 10.1.2.3:27017', 'ECONNREFUSED')
        let e = Object.assign(mk('query timeout', 'TIMEOUT'), { cause: inner })
        for (let opt of [{}, { nested: ['cause'] }, { codes: ['mongo'], nested: ['cause'] }]) {
            assert.strict.deepStrictEqual(getDiagBriefErr(e, opt), { errType: 'Error', errCode: 'TIMEOUT' }, JSON.stringify(opt))
            assert.strict.deepStrictEqual(getDiagBriefErr(e, { ...opt, format: 'text' }), '(Error TIMEOUT)', JSON.stringify(opt))
            let r = getDiagBriefErr(e, { ...opt, format: 'error' })
            assert.strict.deepStrictEqual([r.message, r.code], ['operation failed (code TIMEOUT)', 'TIMEOUT'], JSON.stringify(opt))
        }
        //對照: 外層無代碼或代碼不在允許集合者, 宣告nested時仍列內層之代碼
        for (let code of [undefined, 'E_MY_TIMEOUT', 'timeout']) {
            let w = Object.assign(new Error('query timeout'), { cause: inner }, code === undefined ? {} : { code })
            assert.strict.deepStrictEqual([getDiagBriefErr(w), getDiagBriefErr(w, { nested: ['cause'] })], [{ errType: 'Error' }, { errType: 'Error', errCode: 'ECONNREFUSED' }], String(code))
        }
    })

    it(`should list TIMEOUT for an error whose code was set by the application itself (codes are not judged by origin)`, function() {
        //規則7: 代碼不分來源, 使用端自設code為'TIMEOUT'之錯誤, 其摘要亦列errCode(訊息仍不列)
        class DbTimeoutError extends Error {}
        let e = Object.assign(new DbTimeoutError('select of alice exceeded 30s'), { code: 'TIMEOUT', name: 'DbTimeoutError' })
        assert.strict.deepStrictEqual(getDiagBriefErr(e).errCode, 'TIMEOUT')
        assert.strict.deepStrictEqual(getDiagBriefErr(e, { types: ['DbTimeoutError'] }), { errType: 'DbTimeoutError', errCode: 'TIMEOUT' })
        assert.strict.deepStrictEqual(getDiagBriefErr(mk('select of alice exceeded 30s', 'TIMEOUT'), { format: 'text' }), '(Error TIMEOUT)')
        //getDiag之brief同一實作: 日誌摘要亦多出errCode
        assert.strict.deepStrictEqual(getDiag({}, { nested: ['cause'] }).brief(Object.assign(mk('x', 'TIMEOUT'), { cause: mk('y', 'ECONNREFUSED') })), { errType: 'Error', errCode: 'TIMEOUT' })
    })

    describe(`fixed codes of this package (CODES.WSEMI)`, function() {
        this.timeout(60000)

        let fdt = path.resolve('./test/_tmp/getDiagBriefErrCodes')
        before(function() {
            fs.rmSync(fdt, { recursive: true, force: true })
            fs.mkdirSync(fdt, { recursive: true })
        })
        after(function() {
            fs.rmSync(fdt, { recursive: true, force: true })
        })

        it(`should have a real trigger for every listed code, and list no code of the other sets twice`, async function() {
            //規則7: 每個代碼之真實觸發(錯誤由本套件之函數產生); 新增代碼而未附觸發者轉紅
            let triggers = genWsemiCodeTriggers(fdt)
            assert.strict.deepStrictEqual([...CODES.WSEMI].sort(), Object.keys(triggers).sort())
            assert.strict.deepStrictEqual(CODES.WSEMI.length, 31) //TIMEOUT與30個E_*
            for (let c of CODES.WSEMI) {
                let e = await triggers[c]()
                assert.strict.deepStrictEqual([c, e instanceof Error, e && e.code], [c, true, c])
                //規則7: 摘要帶此代碼, 不帶原訊息
                let t = c === 'E_PARSE' ? 'SyntaxError' : 'Error' //內容解析失敗者之類別同JSON.parse
                assert.strict.deepStrictEqual(getDiagBriefErr(e), { errType: t, errCode: c })
                assert.strict.deepStrictEqual(getDiagBriefErr(e, { format: 'text' }), `(${t} ${c})`)
                //getDiag之brief同一判定
                assert.strict.deepStrictEqual(getDiag().brief(e), { errType: t, errCode: c })
                assert.strict.deepStrictEqual(Object.keys(CODES).filter((k) => CODES[k].includes(c)), ['WSEMI'], c)
            }
        })
    })

    it(`should list exactly the 'E_...' codes written in src (E_UNKNOWN is only a word of a message)`, function() {
        //規則7: 逐一明列, 與src內之固定代碼字面相等(扣除只用於訊息文字之E_UNKNOWN): src新增代碼而未列、或列了而src已無者皆轉紅
        let r = scanDir(fileURLToPath(new URL('../src', import.meta.url)))
        assert.strict.deepStrictEqual(r.files > 600, true, `files: ${r.files}`)
        assert.strict.deepStrictEqual(r.dynamic, [])
        assert.strict.deepStrictEqual(r.sites.has('E_UNKNOWN'), true)
        assert.strict.deepStrictEqual([...r.sites.keys()].filter((c) => c !== 'E_UNKNOWN').sort(), CODES.WSEMI.filter((c) => c.startsWith('E_')).sort())
        assert.strict.deepStrictEqual(CODES.WSEMI.includes('E_UNKNOWN'), false)
    })

    it(`scanner self-test: fixed codes in every quoting form are found, comments and other texts are not, composed codes are reported`, function() {
        let f = (s) => {
            let r = scanCode(s)
            return [r.codes.map((v) => v.code), r.dynamic.length]
        }
        assert.strict.deepStrictEqual(f(`throw genErr('E_AA', 'm')`), [['E_AA'], 0])
        assert.strict.deepStrictEqual(f('let o = { code: "E_BB", [`E_CC`]: 1, x: ok ? \'E_D1\' : null }'), [['E_BB', 'E_CC', 'E_D1'], 0])
        assert.strict.deepStrictEqual(f(`//'E_AA'\n/* 'E_BB' */\nlet s = 'see E_CC' + "[E_DD]" + \`x \${s} E_EE\`; let t = 'e_ff'; let u = 'E_a'`), [[], 0])
        assert.strict.deepStrictEqual(f(`let c = \`E_\${k}\``), [[], 1])
        assert.strict.deepStrictEqual(f(`let c = 'E_' + k`), [[], 1])
        assert.strict.deepStrictEqual(f(`let c = 'E_AA' + k`), [[], 1])
    })

    it(`should list every system error name of Node.js (util.getSystemErrorMap)`, function() {
        //規則7: SYS為libuv之全部代碼(靜態清單); Node升版而新增代碼者轉紅
        let names = [...util.getSystemErrorMap().values()].map((v) => v[0])
        assert.strict.deepStrictEqual(names.length > 70, true, `names: ${names.length}`)
        assert.strict.deepStrictEqual(names.filter((c) => !CODES.SYS.includes(c)), [])
        assert.strict.deepStrictEqual(new Set(CODES.SYS).size, CODES.SYS.length)
        for (let c of names) {
            assert.strict.deepStrictEqual(getDiagBriefErr(mk('x', c)), { errType: 'Error', errCode: c })
        }
    })

    it(`should keep refusing codes that merely look like it (exact members only, no pattern)`, function() {
        //規則7: 使用端自訂之E_*(如E_MY_NAME)與只在訊息出現之E_UNKNOWN不收; 大小寫、空白、多字者不收
        for (let c of ['timeout', 'Timeout', 'TIMEOUT ', ' TIMEOUT', 'TIMEOUT1', 'ETIMEOUT', 'ERR_TIMEOUT', 'TIMEDOUT', 'EFOO', 'WSEMI', 'E_MY_NAME', 'E_ARG x', 'e_arg', 'E_ARG ', 'E_ARG_', 'E_ARGS', 'E_', 'E_UNKNOWN', 'unknown', 'eof']) {
            assert.strict.deepStrictEqual([c, getDiagBriefErr(mk('x', c))], [c, { errType: 'Error' }])
        }
        assert.strict.deepStrictEqual(getDiagBriefErr(mk('x', ['TIMEOUT'])), { errType: 'Error' }) //非字串(陣列)不轉字串比對
        assert.strict.deepStrictEqual(getDiagBriefErr({ code: 'TIMEOUT' }), { errType: 'object', errCode: 'TIMEOUT' }) //非Error物件之code同一判定
    })

})
