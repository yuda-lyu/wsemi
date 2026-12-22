import assert from 'assert'
import http from 'http'
import https from 'https'
import http2 from 'http2'
import util from 'util'
import maskDiagErr from '../src/maskDiagErr.mjs'
import maskDiagCopy from '../src/maskDiagCopy.mjs'
import getDiagSecrets from '../src/getDiagSecrets.mjs'
import getDiag from '../src/getDiag.mjs'


//R-DIAG-01之規則29(排程第1271項): 共用之連線資源(http.Agent、https.Agent、net.Socket、http2之Session、undici之連線池)在maskDiagErr之副本內為不透明之占位'[Object]',
//其下含同時進行中之他請求之網址、標頭與查詢值, 本次呼叫之秘密清單遮不到; 持有該類物件之錯誤一律回副本(該類物件本身亦同), 不含者行為不變


let SEC_A = 'AAAotherRequestValue0123' //甲(他請求)之查詢值: 不在任何秘密清單內
let SEC_B = 'BBBownQueryValue4567' //乙(本請求)之查詢值: 由本次呼叫之清單遮
let ssB = () => getDiagSecrets({ urls: [`http://h.invalid/b?sig=${SEC_B}`] }, { queryValues: 'all' })


//findText, 自root走訪全部可觀察之文字(自有鍵含Symbol與不可列舉、Map與Set之內容、二進位以latin1解讀), 回傳含needle之路徑
let findText = (root, needle) => {
    let seen = new Set()
    let out = []
    let q = [[root, 'v']]
    while (q.length > 0 && out.length < 5) {
        let [v, p] = q.shift()
        if (typeof v === 'string') {
            if (v.includes(needle)) {
                out.push(p)
            }
            continue
        }
        if (ArrayBuffer.isView(v)) {
            if (Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('latin1').includes(needle)) {
                out.push(`${p} <binary>`)
            }
            continue
        }
        if (v === null || (typeof v !== 'object' && typeof v !== 'function') || seen.has(v)) {
            continue
        }
        seen.add(v)
        if (util.types.isMap(v)) {
            for (let [k, x] of v) {
                q.push([k, `${p}<key>`], [x, `${p}<value>`])
            }
        }
        if (util.types.isSet(v)) {
            for (let x of v) {
                q.push([x, `${p}<set>`])
            }
        }
        for (let k of Reflect.ownKeys(v)) {
            q.push([typeof k === 'symbol' ? k.description : k, `${p}.${String(k)}<key>`])
            let d = Object.getOwnPropertyDescriptor(v, k)
            if (d && Object.prototype.hasOwnProperty.call(d, 'value')) {
                q.push([d.value, `${p}.${String(k)}`])
            }
        }
    }
    return out
}


//assertHidden, 副本不含甲之值(走訪與inspect兩種觀察)
let assertHidden = (r, title) => {
    assert.strict.deepStrictEqual(findText(r, SEC_A), [], title)
    assert.strict.deepStrictEqual(util.inspect(r, { depth: Infinity, showHidden: true, breakLength: Infinity }).includes(SEC_A), false, title)
}


//startServer, 路徑以/a開頭者扣住不回應(進行中之甲), 其餘回404
let startServer = async () => {
    let held = []
    let waiters = []
    let server = http.createServer((req, res) => {
        if (req.url.startsWith('/a')) {
            held.push(res)
            waiters.shift()?.()
            return
        }
        res.writeHead(404, { 'content-type': 'text/plain' })
        res.end('nope')
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    return {
        server,
        port: server.address().port,
        held,
        nextA: () => new Promise((resolve) => waiters.push(resolve)),
        close: async () => {
            for (let r of held.splice(0)) {
                r.end('ok')
            }
            server.closeAllConnections()
            await new Promise((resolve) => server.close(resolve))
        },
    }
}


//pending, 發出不等回應之甲請求
let pending = (port, agent, p = `/a?sig=${SEC_A}`) => {
    let req = http.request({ host: '127.0.0.1', port, path: p, agent })
    req.on('error', () => {})
    req.end()
    return req
}


//respond, 發出乙請求並等到回應讀完
let respond = (port, agent, p = `/b?sig=${SEC_B}`) => new Promise((resolve, reject) => {
    let req = http.request({ host: '127.0.0.1', port, path: p, agent })
    req.on('error', reject)
    req.on('response', (res) => {
        res.on('data', () => {})
        res.on('end', () => resolve({ req, res }))
    })
    req.end()
})


//errOf, 仿HTTP用戶端之錯誤值(request、response、config)
let errOf = (more) => Object.assign(new Error(`Request failed with status code 404 (sig=${SEC_B})`), more)


describe('maskDiagErr: 共用之連線資源視為不透明(R-DIAG-01規則29)', function() {
    let srv = null
    let agents = []

    let mkAgent = (opt) => {
        let a = new http.Agent(opt)
        agents.push(a)
        return a
    }

    before(async function() {
        srv = await startServer()
    })

    after(async function() {
        for (let a of agents) {
            a.destroy()
        }
        await srv.close()
    })

    it('should not expose the url or headers of a pending request on the same agent (error.request.agent)', async function() {
        let agent = mkAgent({ keepAlive: true })
        let arrived = srv.nextA()
        let a = pending(srv.port, agent)
        await arrived
        let { req } = await respond(srv.port, agent)
        let e = errOf({ request: req })
        assert.ok(findText(e, SEC_A).length > 0, 'precondition: the pending request is reachable from the error')
        let r = maskDiagErr(e, ssB())
        assertHidden(r, 'agent pool')
        assert.strict.deepStrictEqual(r.request.agent, '[Object]')
        a.destroy()
    })

    it('should not expose a request that reuses the keep-alive socket (request, response and socket of the failed request)', async function() {
        let agent = mkAgent({ keepAlive: true, maxSockets: 1 })
        let { req, res } = await respond(srv.port, agent)
        let arrived = srv.nextA()
        let a = pending(srv.port, agent)
        await arrived
        assert.strict.strictEqual(a.socket, req.socket, 'precondition: the socket is reused by the other request')
        for (let [title, more] of [['request', { request: req }], ['response', { response: res }], ['socket', { sock: req.socket }]]) {
            let e = errOf(more)
            assert.ok(findText(e, SEC_A).length > 0, `precondition: ${title}`)
            let r = maskDiagErr(e, ssB())
            assertHidden(r, title)
        }
        a.destroy()
    })

    it('should not expose the requests queued on the agent', async function() {
        let agent = mkAgent({ keepAlive: true, maxSockets: 1 })
        let arrived = srv.nextA()
        let first = pending(srv.port, agent, '/a?hold=1')
        await arrived
        let queued = pending(srv.port, agent)
        let b = pending(srv.port, agent, `/b?sig=${SEC_B}`)
        assert.ok(Object.values(agent.requests).flat().includes(queued), 'precondition: the other request is queued')
        let e = errOf({ request: b })
        assert.ok(findText(e, SEC_A).length > 0, 'precondition: the queued request is reachable from the error')
        let r = maskDiagErr(e, ssB())
        assertHidden(r, 'queued')
        b.destroy()
        queued.destroy()
        first.destroy()
    })

    it('should hide the agents held by config, redirect wrappers and arrays, and keep the request\'s own data', async function() {
        let agent = mkAgent({ keepAlive: true })
        let arrived = srv.nextA()
        let a = pending(srv.port, agent)
        await arrived
        let { req, res } = await respond(srv.port, agent)
        let e = errOf({
            config: { url: `http://o.invalid/b?sig=${SEC_B}`, httpAgent: agent, list: [agent, agent.sockets] },
            request: { _options: { agents: { http: agent } }, _currentRequest: req },
            response: res,
            map: new Map([['agent', agent], [agent, 'key']]),
            set: new Set([agent]),
        })
        assert.ok(findText(e, SEC_A).length > 0, 'precondition')
        let r = maskDiagErr(e, ssB())
        assertHidden(r, 'all holders')
        assert.strict.deepStrictEqual([r.config.httpAgent, r.config.list[0], r.request._options.agents.http], ['[Object]', '[Object]', '[Object]'])
        //乙本身之資料仍可觀察(遮罩後)
        assert.strict.deepStrictEqual(r.config.url, 'http://o.invalid/b?sig=***')
        assert.strict.deepStrictEqual(r.request._currentRequest._header.split('\r\n')[0], 'GET /b?sig=*** HTTP/1.1')
        assert.strict.deepStrictEqual(r.response.statusCode, 404)
        assert.strict.deepStrictEqual(findText(r, SEC_B), [])
        a.destroy()
    })

    it('should treat https.Agent as a connection pool', function() {
        //無憑證不起TLS伺服器: 以https.Agent之佇列放入他請求之資料
        let agent = new https.Agent({ keepAlive: true })
        agent.requests['h.invalid:443:'] = [{ path: `/a?sig=${SEC_A}` }]
        let r = maskDiagErr(errOf({ request: { agent } }), ssB())
        assert.strict.deepStrictEqual(r.request.agent, '[Object]')
        assertHidden(r, 'https')
        agent.destroy()
    })

    it('should return the placeholder for a connection resource given as the value itself', async function() {
        let agent = mkAgent({ keepAlive: true })
        let { req } = await respond(srv.port, agent)
        assert.strict.deepStrictEqual(maskDiagErr(agent, []), '[Object]')
        assert.strict.deepStrictEqual(maskDiagErr(req.socket, []), '[Object]')
    })

    it('should not expose another stream of a shared http2 session', async function() {
        let held = []
        let arrivedA = null
        let gotA = new Promise((resolve) => {
            arrivedA = resolve
        })
        let h2 = http2.createServer()
        h2.on('stream', (stream, headers) => {
            stream.on('error', () => {})
            if (String(headers[':path']).startsWith('/a')) {
                held.push(stream)
                arrivedA()
                return
            }
            stream.respond({ ':status': 404 })
            stream.end('no')
        })
        await new Promise((resolve) => h2.listen(0, '127.0.0.1', resolve))
        let session = http2.connect(`http://127.0.0.1:${h2.address().port}`)
        session.on('error', () => {})
        try {
            let a = session.request({ ':path': `/a?sig=${SEC_A}` })
            a.on('error', () => {})
            a.end()
            await gotA
            let b = session.request({ ':path': `/b?sig=${SEC_B}` })
            b.on('error', () => {})
            b.end()
            await new Promise((resolve) => b.on('response', resolve))
            let e = errOf({ request: b, conn: session })
            assert.ok(findText(e, SEC_A).length > 0, 'precondition: the other stream is reachable from the error')
            let r = maskDiagErr(e, ssB())
            assertHidden(r, 'http2')
            assert.strict.deepStrictEqual(r.conn, '[Object]')
        }
        finally {
            for (let s of held) {
                s.destroy()
            }
            session.destroy()
            await new Promise((resolve) => h2.close(resolve))
        }
    })

    it('should not expose the requests held by the dispatcher of the built-in fetch (undici pools)', async function() {
        let arrived = srv.nextA()
        let p = fetch(`http://127.0.0.1:${srv.port}/a?sig=${SEC_A}`).then((res) => res.text())
        await arrived
        //內建fetch之分派器所在鍵隨版本而異: Node 24.22.1只有.1, Node 24.24.0之.1與.2皆可取得進行中之請求, Node 26.15.1之實體在.2而.1為其包裝(Dispatcher1Wrapper, 實體在私有欄位而取不到); 取得到者一律須為佔位字串
        let reached = 0
        for (let k of ['undici.globalDispatcher.1', 'undici.globalDispatcher.2']) {
            let dispatcher = globalThis[Symbol.for(k)]
            if (dispatcher === undefined) {
                continue
            }
            let e = errOf({ config: { fetchOptions: { dispatcher } } })
            let r = maskDiagErr(e, ssB())
            assertHidden(r, k)
            if (findText(e, SEC_A).length > 0) {
                reached++
                assert.strict.deepStrictEqual(r.config.fetchOptions.dispatcher, '[Object]', k)
            }
        }
        assert.ok(reached > 0, 'precondition: the pending request is reachable through a global dispatcher')
        srv.held.splice(0).forEach((res) => res.end('ok'))
        assert.strict.deepStrictEqual(await p, 'ok')
    })

    it('should make a copy of an error that holds a connection resource even without any secret', async function() {
        //持有連線資源者無法交出原物件(其下之他請求資料無從檢查)
        let agent = mkAgent({ keepAlive: true })
        let e = Object.assign(new Error('plain'), { agent })
        let r = maskDiagErr(e, [])
        assert.strict.notStrictEqual(r, e)
        assert.strict.deepStrictEqual([r.message, r.agent, r instanceof Error], ['plain', '[Object]', true])
        assert.strict.strictEqual(e.agent, agent, 'the original is not modified')
    })

    it('should keep identity for errors without connection resources, including look-alikes', async function() {
        //不改變maskDiagErr對非連線池物件之行為: 缺freeSockets之形似物件、名為Agent之使用端類別、Node之連線失敗錯誤、純資料物件皆回原物件
        class Agent {
            constructor() {
                this.sockets = {}
                this.requests = {}
            }
        }
        class Socket {
            constructor() {
                this.connecting = false
                this.data = 'x'
            }
        }
        let arr = { sockets: [], freeSockets: [], requests: [] }
        let e = Object.assign(new Error('plain'), {
            a: new Agent(),
            s: new Socket(),
            l: { sockets: {}, requests: {} },
            f: { freeSockets: {}, requests: {} },
            g: { sockets: {}, freeSockets: {} },
            h: { sockets: {}, freeSockets: {}, requests: {} }, //一般物件(原型非null)之同名三鍵
            arr,
            n: { connecting: false, _pendingData: null, _writableState: {} },
        })
        assert.strict.strictEqual(maskDiagErr(e, ['zzNotThere1']), e)
        let refused = await new Promise((resolve) => {
            let req = http.request({ host: '127.0.0.1', port: 1, path: '/x', agent: false })
            req.on('error', resolve)
            req.end()
        })
        assert.strict.deepStrictEqual(refused.code, 'ECONNREFUSED')
        assert.strict.strictEqual(maskDiagErr(refused, ['zzNotThere1']), refused)
    })

    it('should not run the traps of a Proxy found in a pool-shaped property', async function() {
        //判定連線資源不執行使用端程式(R-DIAG-01): 具三鍵之物件其某鍵值為Proxy者, 不讀該Proxy之原型
        let n = 0
        let trap = new Proxy({}, {
            getPrototypeOf() {
                n++
                return null
            },
        })
        let bare = () => Object.create(null)
        let h = { sockets: trap, freeSockets: bare(), requests: bare(), note: `sig=${SEC_B}` }
        let r = maskDiagErr(Object.assign(new Error('x'), { h }), ssB())
        assert.strict.deepStrictEqual([n, r.h.note], [0, 'sig=***'])
    })

    //規則29於診斷細節之拷貝(maskDiagCopy)亦適用(排程第1272項裁示)
    it('should not expose the url or headers of a pending request in the detail copy either', async function() {
        let agent = mkAgent({ keepAlive: true, maxSockets: 1 })
        let { req, res } = await respond(srv.port, agent)
        let arrived = srv.nextA()
        let a = pending(srv.port, agent)
        await arrived
        let detail = { request: req, response: res, sock: req.socket, config: { httpAgent: agent }, list: [agent], map: new Map([['a', agent]]), set: new Set([agent]) }
        assert.ok(findText(detail, SEC_A).length > 0, 'precondition')
        let r = maskDiagCopy(detail, ssB())
        assertHidden(r, 'detail copy')
        assert.strict.deepStrictEqual([r.sock, r.config.httpAgent, r.list[0], r.map.get('a'), [...r.set][0]], ['[Object]', '[Object]', '[Object]', '[Object]', '[Object]'])
        //非連線資源之部分照舊可觀察
        assert.strict.deepStrictEqual(r.response.statusCode, 404)
        assert.strict.deepStrictEqual(maskDiagCopy(agent, []), '[Object]')
        assert.strict.deepStrictEqual(maskDiagCopy(req.socket, []), '[Object]')
        a.destroy()
    })

    it('should put the placeholder into the detail printed by opt.logDetail', async function() {
        let agent = mkAgent({ keepAlive: true })
        agent.requests['h.invalid:80:'] = [{ path: `/a?sig=${SEC_A}` }]
        let logs = []
        let orig = console.error
        console.error = (...args) => {
            logs.push(args)
        }
        try {
            let diag = getDiag({ logDetail: true })
            diag('label', { n: 1 }, () => errOf({ agent }), 'error')
        }
        finally {
            console.error = orig
        }
        let text = util.inspect(logs, { depth: Infinity, showHidden: true })
        assert.ok(text.includes('[Object]'), text)
        assert.strict.deepStrictEqual(text.includes(SEC_A), false, text)
    })

    it('should leave the detail copy of values without a connection resource as before', async function() {
        //與改動前逐位相同: 期望值為改動前以同一輸入取得之副本形狀
        class Agent {
            constructor() {
                this.sockets = {}
                this.requests = {}
            }
        }
        let v = { a: new Agent(), h: { sockets: {}, freeSockets: {}, requests: {} }, arr: { sockets: [], freeSockets: [], requests: [] }, n: { connecting: false, _pendingData: null, _writableState: {} }, s: 'x' }
        let r = maskDiagCopy(v, [])
        assert.strict.deepStrictEqual(util.inspect(r, { depth: Infinity, breakLength: Infinity }), '{ a: { sockets: {}, requests: {} }, h: { sockets: {}, freeSockets: {}, requests: {} }, arr: { sockets: [], freeSockets: [], requests: [] }, n: { connecting: false, _pendingData: null, _writableState: {} }, s: \'x\' }')
    })

})
