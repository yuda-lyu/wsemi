import net from 'net'
import http from 'http'
import zlib from 'zlib'
import assert from 'assert/strict'
import getDiagBriefErr from '../src/getDiagBriefErr.mjs'
import getErrorMessage from '../src/getErrorMessage.mjs'
import { CODES } from '../src/_diagCodes.mjs'


//錯誤代碼集合HTTP(HPE_*)、ZLIB(Z_*)與ws(WS_ERR_*)(R-DIAG-01規則7、22): 逐一明列, 出處以執行中之Node核對, 並以真實之解析與解壓失敗實證


let HTTP = [
    'HPE_INTERNAL', 'HPE_STRICT', 'HPE_CR_EXPECTED', 'HPE_LF_EXPECTED', 'HPE_UNEXPECTED_CONTENT_LENGTH', 'HPE_UNEXPECTED_SPACE', 'HPE_CLOSED_CONNECTION', 'HPE_INVALID_METHOD',
    'HPE_INVALID_URL', 'HPE_INVALID_CONSTANT', 'HPE_INVALID_VERSION', 'HPE_INVALID_HEADER_TOKEN', 'HPE_INVALID_CONTENT_LENGTH', 'HPE_INVALID_CHUNK_SIZE', 'HPE_INVALID_STATUS',
    'HPE_INVALID_EOF_STATE', 'HPE_INVALID_TRANSFER_ENCODING', 'HPE_PAUSED_H2_UPGRADE', 'HPE_USER', 'HPE_CB_MESSAGE_BEGIN', 'HPE_CB_HEADERS_COMPLETE', 'HPE_CB_MESSAGE_COMPLETE',
    'HPE_CB_CHUNK_HEADER', 'HPE_CB_CHUNK_COMPLETE', 'HPE_CB_URL_COMPLETE', 'HPE_CB_STATUS_COMPLETE', 'HPE_CB_METHOD_COMPLETE', 'HPE_CB_VERSION_COMPLETE',
    'HPE_CB_HEADER_FIELD_COMPLETE', 'HPE_CB_HEADER_VALUE_COMPLETE', 'HPE_CB_CHUNK_EXTENSION_NAME_COMPLETE', 'HPE_CB_CHUNK_EXTENSION_VALUE_COMPLETE', 'HPE_CB_RESET',
    'HPE_CB_PROTOCOL_COMPLETE', 'HPE_HEADER_OVERFLOW', 'HPE_CHUNK_EXTENSIONS_OVERFLOW',
]
let ZLIB = ['Z_NEED_DICT', 'Z_ERRNO', 'Z_STREAM_ERROR', 'Z_DATA_ERROR', 'Z_MEM_ERROR', 'Z_BUF_ERROR', 'Z_VERSION_ERROR']
let WS = [
    'WS_ERR_EXPECTED_FIN', 'WS_ERR_EXPECTED_MASK', 'WS_ERR_INVALID_CLOSE_CODE', 'WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH', 'WS_ERR_INVALID_OPCODE', 'WS_ERR_INVALID_UTF8',
    'WS_ERR_TOO_MANY_BUFFERED_PARTS', 'WS_ERR_UNEXPECTED_MASK', 'WS_ERR_UNEXPECTED_RSV_1', 'WS_ERR_UNEXPECTED_RSV_2_3', 'WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH',
    'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH',
]


//mk, 帶代碼之錯誤; listen, 起本機服務並回傳埠
let mk = (code) => Object.assign(new Error('Parse Error at 10.1.2.3'), { code })
let listen = (sv) => new Promise((resolve) => sv.listen(0, '127.0.0.1', () => resolve(sv.address().port)))


describe('getDiagBriefErr codes of the HTTP parser, zlib and ws', function() {

    it('HPE_* and Z_* are always kept, WS_ERR_* only when declared, in every format', function() {
        for (let c of [...HTTP, ...ZLIB]) {
            assert.deepEqual(getDiagBriefErr(mk(c)), { errType: 'Error', errCode: c })
            assert.deepEqual(getDiagBriefErr(mk(c), { codes: ['ws'] }), { errType: 'Error', errCode: c })
            assert.equal(getDiagBriefErr(mk(c), { format: 'text' }), `(Error ${c})`)
            let r = getDiagBriefErr(mk(c), { format: 'error' })
            assert.deepEqual([r.message, r.code], [`operation failed (code ${c})`, c])
        }
        for (let c of WS) {
            assert.deepEqual(getDiagBriefErr(mk(c)), { errType: 'Error' })
            assert.deepEqual(getDiagBriefErr(mk(c), { codes: ['lmdb'] }), { errType: 'Error' })
            assert.deepEqual(getDiagBriefErr(mk(c), { codes: ['ws'] }), { errType: 'Error', errCode: c })
            assert.equal(getDiagBriefErr(mk(c), { codes: ['ws'], format: 'text' }), `(Error ${c})`)
        }
    })

    it('the codes of this package are always kept too', function() {
        for (let c of ['E_NOT_REMOVED', 'E_PARSE', 'TIMEOUT']) {
            assert.deepEqual(getDiagBriefErr(mk(c)), { errType: 'Error', errCode: c })
        }
    })

    it('a code inside cause needs opt.nested', function() {
        let e = Object.assign(new TypeError('terminated'), { cause: mk('Z_DATA_ERROR') })
        assert.deepEqual(getDiagBriefErr(e), { errType: 'TypeError' })
        assert.deepEqual(getDiagBriefErr(e, { nested: ['cause'] }), { errType: 'TypeError', errCode: 'Z_DATA_ERROR' })
    })

    it('the lists are exactly these, without repeats, and no code is in two sets', function() {
        assert.deepEqual([...CODES.HTTP].sort(), [...HTTP].sort())
        assert.deepEqual([...CODES.ZLIB].sort(), [...ZLIB].sort())
        assert.deepEqual([...CODES.ws].sort(), [...WS].sort())
        for (let c of [...HTTP, ...ZLIB, ...WS]) {
            assert.equal(Object.keys(CODES).filter((k) => CODES[k].includes(c)).length, 1, c)
        }
    })

    it('nothing is matched by pattern: success states, settings, unknown and partial names are not kept', function() {
        for (let c of ['HPE_OK', 'HPE_PAUSED', 'HPE_PAUSED_UPGRADE', 'HPE_', 'HPE_X', 'hpe_invalid_url', 'HPE_INVALID_URL ', 'HPE_INVALID', 'Z_OK', 'Z_STREAM_END', 'Z_BEST_SPEED', 'Z_NO_COMPRESSION', 'Z_DEFAULT_CHUNK', 'Z_', 'Z_DATA', 'WS_ERR_', 'WS_ERR_X', 'ERR__ERROR_FORMAT_PADDING_2', 'ZSTD_error_prefix_unknown', -3, -5]) {
            assert.deepEqual(getDiagBriefErr(mk(c), { codes: ['ws'] }), { errType: 'Error' }, String(c))
        }
    })

    it('every HPE_* of the running Node is listed or known as left out, and every listed one exists there', function() {
        //內建undici原始碼之llhttp錯誤名全集; 只能經process.binding取得(無公開API), 日後Node移除此途徑時本案轉紅, 須改核對來源
        let src = String(process.binding('natives')['internal/deps/undici/undici'] || '') // eslint-disable-line n/no-deprecated-api
        let m = /\.ERROR = \{([^}]*)\}/.exec(src)
        assert.ok(m !== null, 'the llhttp error names of the running Node should be readable')
        let names = (m[1].match(/[A-Z][A-Z0-9_]*(?=\s*:)/g) || []).map((n) => `HPE_${n}`)
        assert.ok(names.length > 30, `names: ${names.length}`)
        let left = ['HPE_OK', 'HPE_PAUSED', 'HPE_PAUSED_UPGRADE']
        let nodeOwn = ['HPE_HEADER_OVERFLOW', 'HPE_CHUNK_EXTENSIONS_OVERFLOW'] //node:http自加者, 見下一案之真實觸發
        let newer = ['HPE_CB_PROTOCOL_COMPLETE'] //較舊之Node尚無
        assert.deepEqual(names.filter((c) => !HTTP.includes(c) && !left.includes(c)), [])
        assert.deepEqual(HTTP.filter((c) => !names.includes(c) && !nodeOwn.includes(c) && !newer.includes(c)), [])
    })

    it('real parse errors of node:http, on the server and on the client, give listed codes', async function() {
        let wait = null
        let sv = http.createServer((q, s) => {
            q.on('error', () => {})
            q.resume()
            s.end('x')
        })
        sv.on('clientError', (err, s) => {
            s.destroy()
            wait(err)
        })
        let port = await listen(sv)
        let H = 'Host: a\r\n'
        let chunked = `POST / HTTP/1.1\r\n${H}Transfer-Encoding: chunked\r\n\r\n`
        try {
            for (let [text, code] of [
                ['ABC\r\n\r\n', 'HPE_INVALID_METHOD'],
                [`GET / HTTP/9.9\r\n${H}\r\n`, 'HPE_INVALID_VERSION'],
                [`GET / HTTP/1.1\r\nA b: c\r\n${H}\r\n`, 'HPE_INVALID_HEADER_TOKEN'],
                [`POST / HTTP/1.1\r\n${H}Content-Length: x\r\n\r\n`, 'HPE_INVALID_CONTENT_LENGTH'],
                [`POST / HTTP/1.1\r\n${H}Content-Length: 1\r\nContent-Length: 2\r\n\r\n`, 'HPE_UNEXPECTED_CONTENT_LENGTH'],
                [`${chunked}zz\r\n`, 'HPE_INVALID_CHUNK_SIZE'],
                [`GET / HTTP/1.1\r\n${H}A: ${'a'.repeat(20000)}\r\n\r\n`, 'HPE_HEADER_OVERFLOW'],
                [`${chunked}1;${'a'.repeat(20000)}\r\nx\r\n`, 'HPE_CHUNK_EXTENSIONS_OVERFLOW'],
                ['PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n', 'HPE_PAUSED_H2_UPGRADE'],
            ]) {
                let pm = new Promise((resolve) => {
                    wait = resolve
                })
                let c = net.connect(port, '127.0.0.1', () => c.write(text))
                c.on('error', () => {})
                c.resume()
                let err = await pm
                c.destroy()
                assert.deepEqual(getDiagBriefErr(err), { errType: 'Error', errCode: code }, JSON.stringify(text.slice(0, 40)))
            }
        }
        finally {
            sv.closeAllConnections()
            await new Promise((resolve) => sv.close(resolve))
        }

        //用戶端收到不是HTTP之回應
        let raw = net.createServer((s) => {
            s.on('error', () => {})
            s.resume() //不讀取請求者收不到對方之關閉, 伺服器即關不掉
            s.end('not http\r\n\r\n')
        })
        let p2 = await listen(raw)
        try {
            let err = await new Promise((resolve) => {
                http.get({ host: '127.0.0.1', port: p2, agent: false }, () => resolve(null)).on('error', resolve)
            })
            assert.deepEqual(getDiagBriefErr(err), { errType: 'Error', errCode: 'HPE_INVALID_CONSTANT' })
        }
        finally {
            await new Promise((resolve) => raw.close(resolve))
        }
    })

    it('Z_*: the negative codes of node:zlib and Z_NEED_DICT; real failures give listed codes', async function() {
        let neg = Object.keys(zlib.codes).filter((k) => /^Z_/.test(k) && zlib.codes[k] < 0)
        assert.deepEqual([...neg, 'Z_NEED_DICT'].sort(), [...ZLIB].sort())
        let grab = (fn) => {
            try {
                fn()
            }
            catch (err) {
                return getDiagBriefErr(err)
            }
            throw new Error('must throw')
        }
        let packed = zlib.deflateSync(Buffer.alloc(1000, 'ab'))
        assert.deepEqual(grab(() => zlib.gunzipSync(Buffer.from('nope nope'))), { errType: 'Error', errCode: 'Z_DATA_ERROR' })
        assert.deepEqual(grab(() => zlib.inflateSync(packed.subarray(0, 8))), { errType: 'Error', errCode: 'Z_BUF_ERROR' })
        assert.deepEqual(grab(() => zlib.inflateSync(zlib.deflateSync(Buffer.from('hello'), { dictionary: Buffer.from('hello') }))), { errType: 'Error', errCode: 'Z_NEED_DICT' })

        //fetch收到標示為gzip而內容不是者: 代碼在cause
        let sv = http.createServer((q, s) => {
            s.writeHead(200, { 'content-encoding': 'gzip' })
            s.end('nope nope nope')
        })
        let port = await listen(sv)
        let err = null
        try {
            let res = await fetch(`http://127.0.0.1:${port}/`)
            await res.text()
        }
        catch (e) {
            err = e
        }
        finally {
            sv.closeAllConnections()
            await new Promise((resolve) => sv.close(resolve))
        }
        assert.equal(getDiagBriefErr(err, { nested: ['cause'] }).errCode, 'Z_DATA_ERROR')
    })

    it('getErrorMessage with useCodeMsg still gives the message of such an error, not the code', function() {
        for (let c of ['HPE_INVALID_URL', 'Z_DATA_ERROR', 'WS_ERR_INVALID_OPCODE']) {
            assert.equal(getErrorMessage(Object.assign(new Error('some text'), { code: c }), { useCodeMsg: true }), 'some text')
        }
        assert.equal(getErrorMessage(Object.assign(new Error('some text'), { code: 'ENOENT' }), { useCodeMsg: true }), 'operation failed (code ENOENT)') //對照: 系統錯誤碼者換為固定說明
    })

})
