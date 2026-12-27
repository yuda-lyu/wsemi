import fs from 'fs'
import path from 'path'
import http from 'http'
import zlib from 'zlib'
import assert from 'assert'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsDownloadFile from '../src/fsDownloadFile.mjs'
import { runFsFail, ev, ev0, itOptUnreadable } from './tools/fsFailRun.mjs'
import { errShape, stateShape } from './tools/fsErrExpect.mjs'


describe(`fsDownloadFile with a local server`, function() {

    //本機HTTP服務, 不依賴外網; port固定8000以上, test目錄內其他測試未使用port
    let port = 8801
    let fdt = './_test_fsDownloadFileLocal'
    let server = null
    let body = Buffer.from(Array.from({ length: 300000 }, (v, i) => i % 251))
    let gz = zlib.gzipSync(body)
    let url = (p) => {
        return `http://127.0.0.1:${port}${p}`
    }
    //leftovers, [fpOut是否存在, 同資料夾是否有fpOut之暫存檔]: 暫存檔名每次唯一('<fpOut>.<pid>-<時間>-<亂數>.tmp', c774起; 原為固定之'<fpOut>.download'), 以「檔名加'.'起首」之項目判定, 亦涵蓋原固定名
    let leftovers = (fp) => {
        let d = path.dirname(fp)
        let n = path.basename(fp)
        let temps = fs.existsSync(d) ? fs.readdirSync(d).filter((v) => v.startsWith(`${n}.`)) : []
        return [fs.existsSync(fp), temps.length > 0]
    }
    let delay = (ms) => {
        return new Promise((resolve) => {
            setTimeout(resolve, ms)
        })
    }

    before(async function() {
        fsCreateFolder(fdt)
        server = http.createServer((req, res) => {
            if (req.url === '/ok.bin') {
                res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(body.length) })
                res.end(body)
            }
            else if (req.url === '/nolen.bin') {
                res.writeHead(200, { 'content-type': 'application/octet-stream' }) //chunked, 無content-length
                res.end(body)
            }
            else if (req.url === '/gz.bin') {
                res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-encoding': 'gzip', 'content-length': String(gz.length) })
                res.end(gz)
            }
            else if (req.url === '/abort.bin') {
                res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '1000000' })
                res.write(body.subarray(0, 200000))
                setTimeout(() => {
                    res.socket.destroy() //送出部分內容後斷線
                }, 100)
            }
            else if (req.url === '/204' || req.url === '/205') {
                res.writeHead(Number(req.url.slice(1))) //2xx而沒有內容
                res.end()
            }
            else {
                res.writeHead(404, { 'content-type': 'text/plain' })
                res.end('not found')
            }
        })
        await new Promise((resolve) => {
            server.listen(port, '127.0.0.1', resolve)
        })
    })

    after(async function() {
        await new Promise((resolve) => {
            server.close(resolve)
        })
        fsDeleteFolder(fdt)
    })

    it(`should download a response with content-length, byte for byte, leaving no temp file`, async function() {
        let fp = `${fdt}/ok.bin`
        let r = await fsDownloadFile(url('/ok.bin'), fp)
        assert.strict.deepStrictEqual(r, fp)
        assert.strict.deepStrictEqual(fs.readFileSync(fp).equals(body), true)
        assert.strict.deepStrictEqual(leftovers(fp), [true, false])
    })

    it(`should download a chunked response without content-length`, async function() {
        let fp = `${fdt}/nolen.bin`
        await fsDownloadFile(url('/nolen.bin'), fp)
        assert.strict.deepStrictEqual(fs.readFileSync(fp).equals(body), true)
        assert.strict.deepStrictEqual(leftovers(fp), [true, false])
    })

    it(`should download a gzip response whose content-length is the compressed size`, async function() {
        //fetch自動解壓, content-length為壓縮後大小, 不得據此判為截斷
        let fp = `${fdt}/gz.bin`
        await fsDownloadFile(url('/gz.bin'), fp)
        assert.strict.deepStrictEqual(fs.readFileSync(fp).equals(body), true)
        assert.strict.deepStrictEqual(leftovers(fp), [true, false])
    })

    it(`should reject and leave no file when the connection drops mid-stream, without an uncaught exception`, async function() {
        let uncaught = []
        let h = (e) => {
            uncaught.push(String(e))
        }
        process.on('uncaughtException', h)
        let fp = `${fdt}/abort.bin`
        let err = null
        try {
            await fsDownloadFile(url('/abort.bin'), fp)
        }
        catch (e) {
            err = e
        }
        await delay(50)
        process.removeListener('uncaughtException', h)
        //第492項第3批(V20、W-23): 下載失敗之訊息不帶網址與檔案路徑, 為'failed to download: <原因>', 原因為undici之'TypeError: terminated'附其原因之錯誤碼
        //R-FS-STATEERR-01: 拒絕值為帶code之Error, 錯誤碼只在其原因者code為E_NETWORK
        assert.strict.deepStrictEqual(errShape(err), stateShape('failed to download: TypeError: terminated (code UND_ERR_SOCKET)', 'E_NETWORK'))
        assert.strict.deepStrictEqual(err.message.includes(url('/abort.bin')) || err.message.includes(fp) || err.message.includes(String(port)), false, err.message)
        assert.strict.deepStrictEqual(leftovers(fp), [false, false])
        assert.strict.deepStrictEqual(uncaught, [])
    })

    it(`should reject with the status when the response is not ok`, async function() {
        let fp = `${fdt}/missing.bin`
        let err = null
        try {
            await fsDownloadFile(url('/missing.bin'), fp)
        }
        catch (e) {
            err = e
        }
        //第492項第3批(V20): 訊息不帶網址與檔案路徑; R-FS-STATEERR-01: 非2xx回應之code為E_HTTP
        assert.strict.deepStrictEqual(errShape(err), stateShape('failed to download: status[404] Not Found', 'E_HTTP'))
        assert.strict.deepStrictEqual(leftovers(fp), [false, false])
    })

    it(`should reject with E_HTTP when the response has a 2xx status but no content, and keep the existing file`, async function() {
        //R-FS-STATEERR-01: 204、205沒有內容可寫: 視同狀態碼不合, 不以空檔取代既有之fpOut, 不留暫存檔
        for (let [status, text] of [[204, 'No Content'], [205, 'Reset Content']]) {
            for (let old of ['old', null]) {
                let fp = `${fdt}/empty-${status}-${old}.bin`
                if (old !== null) {
                    fs.writeFileSync(fp, old)
                }
                let err = await fsDownloadFile(url(`/${status}`), fp).then(() => 'resolved', (e) => e)
                assert.strict.deepStrictEqual(errShape(err), stateShape(`failed to download: status[${status}] ${text}`, 'E_HTTP'))
                assert.strict.deepStrictEqual(leftovers(fp), [old !== null, false])
                assert.strict.deepStrictEqual(old === null || fs.readFileSync(fp, 'utf8') === old, true)
            }
        }
    })

    it(`should reject with the cause when the connection is refused`, async function() {
        let fp = `${fdt}/refused.bin`
        let err = null
        try {
            await fsDownloadFile('http://127.0.0.1:1/refused.bin', fp) //port 1為undici之禁用埠(bad port), 其原因無錯誤碼
        }
        catch (e) {
            err = e
        }
        //第492項第3批(V20): 訊息不帶網址、檔案路徑、主機與埠; R-FS-STATEERR-01: 連線失敗之code為E_NETWORK
        assert.strict.deepStrictEqual(errShape(err), stateShape('failed to download: TypeError: fetch failed', 'E_NETWORK'))
        assert.strict.deepStrictEqual(leftovers(fp), [false, false])
    })

    it(`should reject with the cause code but without the host and port when the connection is refused by a closed port`, async function() {
        //取一個已關閉之埠(先listen再close), 連線被拒之原因帶錯誤碼ECONNREFUSED(原因之訊息帶主機與埠, 不取)
        let srv = http.createServer()
        await new Promise((resolve) => {
            srv.listen(0, '127.0.0.1', resolve)
        })
        let pt = srv.address().port
        await new Promise((resolve) => {
            srv.close(resolve)
        })
        let fp = `${fdt}/refused2.bin`
        let err = null
        try {
            await fsDownloadFile(`http://127.0.0.1:${pt}/refused2.bin`, fp)
        }
        catch (e) {
            err = e
        }
        //第492項第3批(V20): 網路錯誤為'TypeError: fetch failed (code ECONNREFUSED)'(只附原因之code, 無主機與埠)
        //R-FS-STATEERR-01: code為E_NETWORK, 原因之錯誤碼只在訊息內
        assert.strict.deepStrictEqual(errShape(err), stateShape('failed to download: TypeError: fetch failed (code ECONNREFUSED)', 'E_NETWORK'))
        assert.strict.deepStrictEqual(err.message.includes(String(pt)) || err.message.includes('127.0.0.1') || err.message.includes(fp), false, err.message)
        assert.strict.deepStrictEqual(leftovers(fp), [false, false])
    })

    it(`should reject when the received size differs from content-length`, async function() {
        //以假fetch回傳content-length大於實際內容之Response, 驗大小核對分支; 真實HTTP/1.1下undici會先以terminated報錯, 此分支為後備
        let fetchOrig = globalThis.fetch
        globalThis.fetch = async () => {
            return new Response(body.subarray(0, 300), { status: 200, headers: { 'content-length': '1000' } })
        }
        let fp = `${fdt}/mismatch.bin`
        let err = null
        try {
            await fsDownloadFile('http://fake.invalid/mismatch.bin', fp)
        }
        catch (e) {
            err = e
        }
        finally {
            globalThis.fetch = fetchOrig
        }
        //R-FS-STATEERR-01: 收到之大小與content-length不符之code為E_SIZE_MISMATCH
        assert.strict.deepStrictEqual(errShape(err), stateShape('failed to download: size mismatch, content-length[1000] received[300]', 'E_SIZE_MISMATCH'))
        assert.strict.deepStrictEqual(leftovers(fp), [false, false])
    })

    it(`should replace an existing file at fpOut`, async function() {
        let fp = `${fdt}/replace.bin`
        fs.writeFileSync(fp, 'old')
        await fsDownloadFile(url('/ok.bin'), fp)
        assert.strict.deepStrictEqual(fs.readFileSync(fp).equals(body), true)
        assert.strict.deepStrictEqual(leftovers(fp), [true, false])
    })

    it(`should create missing parent folders`, async function() {
        let fp = `${fdt}/sub/deep/ok.bin`
        let r = await fsDownloadFile(url('/ok.bin'), fp)
        assert.strict.deepStrictEqual(r, fp)
        assert.strict.deepStrictEqual(fs.readFileSync(fp).equals(body), true)
    })

    //2026-10-16 依R-FS-REJECT-01 規則1改寫: 原斷言以Error物件reject, 改為以說明字串reject(輸入檢查改為說明字串)
    it(`should reject with a description string when urlIn is not a non-empty string`, async function() {
        let err = null
        try {
            await fsDownloadFile('', `${fdt}/x.bin`)
        }
        catch (e) {
            err = e
        }
        //R-FS-REJECT-01 規則1: fsDownloadFileCore之輸入檢查改為說明字串; 訊息依V19不帶值(第492項第2批N-A, S4)
        assert.strict.deepStrictEqual(err, 'invalid urlIn: must be a non-empty string')
    })

})


describe(`fsDownloadFile`, function() {

    //svg, 本機伺服器回應之內容(不依賴外網)
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 231 231"><path d="M33.83,33.83a115.5,115.5,0,1,1,0,163.34,115.49,115.49,0,0,1,0-163.34Z" style="fill:#bcf700;"/><path d="m115.5 51.75a63.75 63.75 0 0 0-10.5 126.63v14.09a115.5 115.5 0 0 0-53.729 19.027 115.5 115.5 0 0 0 128.46 0 115.5 115.5 0 0 0-53.729-19.029v-14.084a63.75 63.75 0 0 0 53.25-62.881 63.75 63.75 0 0 0-63.65-63.75 63.75 63.75 0 0 0-0.09961 0z" style="fill:#b96438;"/><path d="m141.75 195a114.79 114.79 0 0 1 38 16.5 115.53 115.53 0 0 1-128.46 0 114.79 114.79 0 0 1 38-16.5l15.71 15.75h21z" style="fill:#304267;"/><path d="m115.45 211.34-10.55 10.54a2.51 2.51 0 0 1-3.5599 0 2 2 0 0 1-0.26999-0.30994l-18.48-25.4 5.8901-5.8899a2.52 2.52 0 0 1 3.5199-0.0791l23.49 21.14z" style="fill:#aab0b1;"/><path d="m115.45 211.34 10.55 10.54a2.51 2.51 0 0 0 3.5599 0 2 2 0 0 0 0.26999-0.30994l18.48-25.4-5.8901-5.8899a2.52 2.52 0 0 0-3.4699-0.089l-23.49 21.14z" style="fill:#aab0b1;"/><path d="m158.41 199.58-10.11-3.2401v29.93q5.1601-1.5299 10.11-3.51zm-75.82 26.66v-29.9l-10.1 3.2401v23.14c3.2901 1.3199 6.67 2.4999 10.1 3.5199z" style="fill:#aab0b1;"/><path d="m157.79 67.5a61.31 61.31 0 0 1-42.79 17.43h-55.7c18.16-37.74 68.27-46.85 98.49-17.43z" style="fill:#531148;"/><path d="m122.93 7.0078c-10.503-0.15729-21.09 1.6448-29.545 5.4316-17.141 7.8999-32.169 23.297-43.973 38.779-5.1703 6.8631-8.7779 13.46-8.1855 18.395 0.93114 12.312 10.372 26.483 11.068 36.9 15.663-72.081 105.99-70.452 124.91-7.0525l4e-3 0.0156c5.616-10.926 8.0682-20.188 8.352-27.653 0.43654-15.607-7.8088-21.149-21.735-28.249 1.7934-3.7704 1.7273-7.5023 2.0625-10.154-0.79964-7.8568-3.6796-13.51-10.43-17.758-5.9434-3.7404-13.06-6.0867-18.463-7.2266-4.5319-0.87895-9.2901-1.3562-14.064-1.4277z" style="fill:#531148;"/><path d="m42.426 75.338c0.52158 18.689 10.557 74.338-18.115 101.25 12.38 10.603 28.352 19.061 46.025 24.594 11.032-4.6874 22.88-7.4147 34.817-8.5046l0.0633-14.477c-22.49-4.3813-40.766-18.898-48.862-39.967-8.096-21.07-4.7931-44.72 9.2478-62.393zm124.67 2.7207c7.8997 10.886 11.743 24.64 11.787 37.441-0.36632 30.178-22.389 57.576-53.12 62.708l0.0238 14.471c12.282 1.1216 24.518 3.9888 35.825 8.9128 15.488-5.1448 30.007-13.325 42.396-25.043-13.136-22.051-23.282-63.045-18.694-101.55z" style="fill:#531148;"/><path d="m143.61 46.383c-11.639 0.12482-20.998 1.8906-20.998 1.8906l-9 3.5059c0.63003-0.0191 1.2603-0.0289 1.8906-0.0293h0.0996c35.169 0.055 60.959 27.235 63.283 63.383 7.4e-4 31.157-22.742 57.213-53.106 63.079l-0.0216 14.498c11.567 1.0563 23.154 3.6067 33.887 8.0463 35.952-15.315 55.082-52.303 36.709-68.279-5.018-7.9035-10.44-15.409-9.5544-23.03 5.0545-50.452 0.39626-63.561-43.189-63.064zm-69.966 21.09c-15.286 3.244-17.096 3.73-31.734 6.6953 3.0304 13.081 3.0583 22.274 1.2085 30.012-3.8004 11.361-8.9712 19.787-12.286 28.764-6.8823 22.459-2.9157 31.982 12.093 46.165 8.6595 8.0693 19.861 16.209 30.939 20.647 2.669-1.0316 5.3729-1.9628 8.106-2.792 7.4979-2.275 15.388-3.6535 23.206-4.3673l0.0433-14.393c-23.933-4.5937-44.283-21.98-50.77-45.817-6.3319-23.265 0.51104-48.752 19.195-64.914z" style="fill:none;"/><path d="m172.7 90.75h-6.54c-0.14-0.1-0.26-0.22-0.4-0.3-4.48-2.76-22.75-2.11-33.71 1.2-1 0.3-1.91 0.61-2.75 0.94-1.8937 0.79244-3.8739 1.3597-5.9 1.69-5.5051 0.79002-10.403 0.79002-15.908 0-2.0261-0.33034-4.0063-0.89756-5.9-1.69-0.84-0.33-1.76-0.64-2.75-0.94-11-3.31-29.23-4-33.71-1.2-0.13832 0.08869-0.2688 0.18906-0.39 0.3h-6.55c-1.1046 0-2 0.89543-2 2v4.66c-0.0013 0.98185 0.49088 1.8986 1.31 2.44l1.9 1.27c0.59238 0.38889 0.93475 1.0622 0.9 1.77-0.14175 5.4854 0.88072 10.939 3 16 3.58 8.38 16 10.9 24.93 10.9 2.6976 0.0771 5.3921-0.2361 8-0.93 4.35-1.43 8.24-7.36 10.45-12.42 1.7607-3.8506 2.7493-8.009 2.91-12.24 7.3e-4 -0.7138 0.38183-1.3731 1-1.73 3.2281-1.951 6.5798-1.951 9.8079 0 0.61817 0.3569 0.99927 1.0162 1 1.73 0.16067 4.231 1.1493 8.3894 2.91 12.24 2.21 5.06 6.1 11 10.45 12.42 2.6079 0.6939 5.3024 1.0071 8 0.93 8.92 0 21.35-2.52 24.93-10.9 2.1193-5.0614 3.1418-10.515 3-16-0.0348-0.70778 0.30762-1.3811 0.9-1.77l1.9-1.27c0.81913-0.54136 1.3113-1.4582 1.31-2.44v-4.6c0.0336-1.1048-0.83521-2.0274-1.94-2.06z" style="fill:#000;stroke-linecap:round;stroke-linejoin:round;stroke-width:2.5;stroke:none;"/><polygon points="121.61 160.74 109.39 160.74 115.5 171.31" style="fill:#666;"/><path d="m132.64 144.06a34.42 34.42 0 0 1-34.24 0" style="fill:none;stroke-linecap:round;stroke-linejoin:round;stroke-width:5.9998px;stroke:#000;"/></svg>`

    //serve, 於本機起伺服器(埠由系統指派)執行run(網址), 結束即關閉
    let serve = async (run) => {
        let server = http.createServer((req, res) => {
            res.writeHead(req.url === '/100.svg' ? 200 : 404, { 'content-type': 'image/svg+xml' })
            res.end(req.url === '/100.svg' ? svg : '')
        })
        await new Promise((resolve) => {
            server.listen(0, '127.0.0.1', resolve)
        })
        try {
            return await run(`http://127.0.0.1:${server.address().port}/100.svg`)
        }
        finally {
            server.closeAllConnections()
            await new Promise((resolve) => {
                server.close(resolve)
            })
        }
    }

    let test = async (urlIn) => {
        let ms = []

        let fdt = './_test_fsDownloadFile'
        fsCreateFolder(fdt) //創建任務資料夾

        let fpOut = `${fdt}/100.svg`
        await fsDownloadFile(urlIn, fpOut)
            .then((res) => {
                // console.log('res', res)
                ms.push({ fp: res })
            })
            .catch((err) => {
                console.log('err', err)
            })

        let c = fs.readFileSync(fpOut, 'utf8')
        // console.log('c', c)
        ms.push({ content: c })

        fsDeleteFolder(fdt) //最終階段清除任務資料夾

        // console.log('ms', ms)
        return ms
    }
    // await serve(test)
    //     .catch((err) => {
    //         console.log(err)
    //     })
    let ms = [
        { fp: './_test_fsDownloadFile/100.svg' },
        {
            content: svg
        }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await serve(test)
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsDownloadFile 失敗回報(R-FS-REJECT-01)`, function() {

    //每案於獨立子行程執行(test/tools/fsFailRunner.mjs之DL*), 夾具建於test/_tmp/fsFail-<案名>/並於案例結束刪除; 假fetch以暫時替換globalThis.fetch為之, 不連外網
    //結果值經執行器之dv描述: { s: 'resolve'|'reject'|'syncThrow'|'pending', k: 值之類別('string'、'Error'等), v, code(以Error拒絕者) }, 故可分辨以字串或以Error物件reject
    //ev(r)、ev0: 子行程之未處理rejection與未捕捉例外及其期望(皆空)
    this.timeout(60000)

    //fail, 下載失敗之期望結果: 拒絕值為Error, 訊息為'failed to download: <原因>'(第492項第3批V20: 不帶網址與檔案路徑), 帶code(R-FS-STATEERR-01; 沒有錯誤碼者為null)
    let fail = (reason, code) => ({ s: 'reject', k: 'Error', v: `Error: failed to download: ${reason}`, code })
    //noLeak, 訊息不得含網址與檔案路徑
    let noLeak = (v, url, fp) => !String(v).includes(url) && !String(v).includes(fp)

    it(`DL01 should reject the description string (not an Error) when urlIn is an empty string`, function() {
        let { r } = runFsFail('DL01')
        //R-FS-REJECT-01 規則1: fsDownloadFileCore之輸入檢查改為說明字串
        //R-PM-SETTLE-01 規則2: 不得產生unhandledRejection或uncaughtException(以下各案同)
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'reject', k: 'string', v: 'invalid urlIn: must be a non-empty string' }, ...ev0 })
    })

    it(`DL02 should reject the description string (not an Error) when fpOut is an empty string`, function() {
        let { r } = runFsFail('DL02')
        //R-FS-REJECT-01 規則1: fsDownloadFileCore之輸入檢查改為說明字串
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'reject', k: 'string', v: 'invalid fpOut: must be a non-empty string' }, ...ev0 })
    })

    it(`DL03 should reject the description string (not an Error) when opt.pipeline is not given to fsDownloadFileCore`, function() {
        let { r } = runFsFail('DL03')
        //R-FS-REJECT-01 規則1: fsDownloadFileCore之輸入檢查改為說明字串
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: { s: 'reject', k: 'string', v: 'invalid opt.pipeline: must be a function' }, ...ev0 })
    })

    it(`DL04 (守門) should reject 'failed to download: status[404] Not Found' (without the url and the path) when the response is 404`, function() {
        let { r } = runFsFail('DL04')
        //R-FS-STATEERR-01: 非2xx回應之code為E_HTTP(第492項第3批V20: 訊息不再帶url[…]與file[…])
        assert.strict.deepStrictEqual({ res: r.out.res, ...ev(r) }, { res: fail('status[404] Not Found', 'E_HTTP'), ...ev0 })
    })

    it(`DL05 (守門) should reject 'failed to download: TypeError: fetch failed' (without the url, the host, the port and the path) when the connection is refused`, function() {
        let { r } = runFsFail('DL05')
        let res = r.out.res
        //R-FS-STATEERR-01: 連線失敗之code為E_NETWORK; 本案之埠為undici之禁用埠(1), 其原因(bad port)無錯誤碼, 故無code字樣(真正連線被拒之'(code ECONNREFUSED)'見fsDownloadFile with a local server)
        assert.strict.deepStrictEqual({ res, noLeak: noLeak(res.v, 'http://127.0.0.1:1/x', r.out.p), ...ev(r) }, { res: fail('TypeError: fetch failed', 'E_NETWORK'), noLeak: true, ...ev0 })
    })

    it(`DL06 (守門) should reject an Error with the code of creating the output folder (ENOTDIR), without the url and the path, when the parent of fpOut is a file`, function() {
        let { r } = runFsFail('DL06')
        let res = r.out.res
        //R-FS-STATEERR-01: 拒絕值為帶code之Error; R-FS-ERRMSG-01: 原因為Node原生錯誤之固定詞彙加錯誤碼
        //R-FS-MKDIR-CHK-01(ws1043b, 破壞性變更第124項): 輸出資料夾(fpOut之上層, 此為檔案)建立失敗即以ENOTDIR拒絕(規則2: 系統之EEXIST改ENOTDIR); 原: 建立失敗被吞, 寫檔時才以ENOENT(依平台亦可為ENOTDIR)拒絕
        assert.strict.deepStrictEqual({ res, noLeak: noLeak(res.v, 'http://fake.invalid/x', r.out.p), ...ev(r) }, { res: fail('operation failed (code ENOTDIR)', 'ENOTDIR'), noLeak: true, ...ev0 })
    })

    it(`DL07 (守門) should reject the description string 'invalid opt.Readable: …' (before fetch) and leave no file when opt.Readable is not given to fsDownloadFileCore`, function() {
        let { r } = runFsFail('DL07')
        let res = r.out.res
        //第492項第2批(R-FS-DEPS-01): 缺注入相依於fetch與寫檔之前以說明字串reject(原: fetch後才於Readable.fromWeb以'failed to download …'失敗), 不留任何檔案
        assert.strict.deepStrictEqual({ s: res.s, k: res.k, v: res.v, leftover: r.out.leftover, ...ev(r) }, { s: 'reject', k: 'string', v: 'invalid opt.Readable: must be an object providing fromWeb', leftover: [false, false], ...ev0 })
    })

    it(`DL08 should not stop at the output folder check and download as usual when the injected fs.lstatSync throws while checking the output folder (排程第917項第3項)`, function() {
        let { r } = runFsFail('DL08')
        //R-FS-REJECT-01 規則2: 前置檢查不得同步拋出、不得以非字串reject
        //R-FS-ENTRY-01 規則2(排程第917項第3項, 破壞性變更第114項①): 判定函數(fsIsFolderCore)之lstatSync拋錯回false而不拋出, 輸出夾視為不是資料夾而以mkdirSync(recursive)建立(已存在不為錯誤), 其後照常fetch與寫入(原以'failed to download: Error: lstat boom' reject)
        //fetch恰一次(替身), 寫入內容為回應本體, 夾具內只留輸出檔(無暫存檔殘留)
        assert.strict.deepStrictEqual({ parent: r.out.parent, ...ev(r) }, { parent: { res: { s: 'resolve', k: 'string', v: r.out.p }, urls: ['http://fake.invalid/x'], content: 'abc', names: ['x.bin'] }, ...ev0 })
    })

    it(`DL08 should reject before fetch and create nothing when the injected fs.lstatSync throws while reading the state of the output itself (R-FS-STATE-01)`, function() {
        let { r } = runFsFail('DL08')
        //R-FS-STATE-01: 讀不到下載目標之狀態者不當成不存在, 於建立資料夾與送出請求之前失敗(fetch 0次, 夾具內無任何檔); R-FS-STATEERR-01: 注入之fs所拋而沒有錯誤碼者code不設
        assert.strict.deepStrictEqual({ target: r.out.target, ...ev(r) }, { target: { res: fail('Error: lstat boom', null), urls: [], content: null, names: [] }, ...ev0 })
    })

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy), 只Core收opt(外審 opus F02; 斷言與規則句見itOptUnreadable: R-FS-REJECT-01 規則2); 讀取opt非下載失敗亦非輸出夾之檢查, 依規則1之通則為String(err)
    itOptUnreadable('fsDownloadFileCore', 'reject')

})
