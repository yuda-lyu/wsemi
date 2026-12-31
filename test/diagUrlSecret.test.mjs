import assert from 'assert/strict'
import fs from 'fs'
import http from 'http'
import path from 'path'
import { inspect } from 'util'
import fsDownloadFileVerify from '../src/fsDownloadFileVerify.mjs'
import genDiagStreamMasker from '../src/genDiagStreamMasker.mjs'
import getDiagSecrets from '../src/getDiagSecrets.mjs'
import maskDiagCopy from '../src/maskDiagCopy.mjs'
import maskDiagErr from '../src/maskDiagErr.mjs'
import maskDiagText from '../src/maskDiagText.mjs'


//網址內之權杖(規格: sgud/rule/rulebook_diag_mask.md之R-DIAG-01規則35、36, sgud/rule/rulebook_dl.md之R-DL-VERIFY-01)
//  S1 maskDiagText等未給秘密清單時, 預簽網址之簽章(sig、Signature、X-Amz-Signature、X-Goog-Signature)只在網址查詢形(前一字元為?或&)時遮其值, 一般文字不變
//  S2 getDiagSecrets之opt.keepHttpHost: 恰為true時http(s)網址之主機(含埠)、路徑與整串不列, 帳密、查詢值照列, 另列自?或#起之整段; 其他協定、無法解析而含@者、反向筆誤者不變; 未給時結果不變
//  S3 fsDownloadFileVerify: err.url只含來源與路徑; 外來文字(傳入之函數所拋、回應之狀態文字)與cause各層、onRetry之error皆不帶帳密與查詢值(含轉址後之網址), 主機與路徑仍可辨認; 本函數自己之固定詞彙不受查詢值影響


let SEC = 'Zq81SecretVal'


describe('網址內之權杖', function() {

    describe('S1 預簽網址之簽章', function() {

        //[輸入, 應然], 應然由規格手寫
        let cases = [
            ['https://acc.blob.example/c/f.bin?sv=2024-01-01&se=2030-01-01T00%3A00%3A00Z&sr=b&sp=r&sig=ab%2Bc%2Fd%3D', 'https://acc.blob.example/c/f.bin?sv=2024-01-01&se=2030-01-01T00%3A00%3A00Z&sr=b&sp=r&sig=***'],
            ['https://b.s3.example/k?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKID%2F20300101&X-Amz-Date=20300101T000000Z&X-Amz-Expires=60&X-Amz-SignedHeaders=host&X-Amz-Signature=0a1b2c', 'https://b.s3.example/k?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKID%2F20300101&X-Amz-Date=20300101T000000Z&X-Amz-Expires=60&X-Amz-SignedHeaders=host&X-Amz-Signature=***'],
            ['https://b.s3.example/k?AWSAccessKeyId=AKID&Signature=aB%2F1%3D&Expires=1900000000', 'https://b.s3.example/k?AWSAccessKeyId=AKID&Signature=***&Expires=1900000000'],
            ['https://d1.cf.example/k?Policy=eyJ_&Signature=a-b~c__&Key-Pair-Id=K2', 'https://d1.cf.example/k?Policy=eyJ_&Signature=***&Key-Pair-Id=K2'],
            ['https://st.gcs.example/b/o?X-Goog-Credential=x%40y&X-Goog-Signature=00ff11', 'https://st.gcs.example/b/o?X-Goog-Credential=x%40y&X-Goog-Signature=***'],
            ['?sig=a', '?sig=***'],
            ['GET /k?SIG=abc HTTP/1.1', 'GET /k?SIG=*** HTTP/1.1'],
            ['?sig=a&sig=b&x=c', '?sig=***&sig=***&x=c'],
            ['see "https://h.example/k?sig=abc", then', 'see "https://h.example/k?sig=***", then'],
            ['{"u":"https://h.example/k?sig=abc","n":1}', '{"u":"https://h.example/k?sig=***","n":1}'],
            ['{\\"u\\":\\"https://h.example/k?sig=abc\\"}', '{\\"u\\":\\"https://h.example/k?sig=***\\"}'],
            ['<https://h.example/k?sig=abc>', '<https://h.example/k?sig=***>'],
            ['https://h.example/k?sig=abc#p2', 'https://h.example/k?sig=***#p2'],
            ['\u001b[36mhttps://h.example/k?sig=abc\u001b[39m ok', '\u001b[36mhttps://h.example/k?sig=***\u001b[39m ok'],
            //值尾之標點屬包住網址之文字, 不屬值; 值中間者照遮
            ['failed (url: /a?sig=abc)', 'failed (url: /a?sig=***)'],
            ['failed (url: /a?sig=***)', 'failed (url: /a?sig=***)'],
            ['at /a?sig=abc, then /b?Signature=abc.', 'at /a?sig=***, then /b?Signature=***.'],
            ['/a?sig=abc: no! (/a?sig=abc).', '/a?sig=***: no! (/a?sig=***).'],
            ['/a?sig=v1,ab.c:d)e! x', '/a?sig=***! x'],
        ]
        for (let [s, r] of cases) {
            it(`遮其值: ${JSON.stringify(s).slice(0, 90)}`, function() {
                assert.equal(maskDiagText(s), r)
            })
        }

        it('一般文字、名稱相近之參數、沒有值者不變', function() {
            let ss = [
                'signature: abc', 'sig=abc', 'the sig=abc of f', 'signature=abc', 'X-Amz-Signature: 0a1b', 'x-amz-signature=0a1b',
                'https://h.example/sig=abc', 'https://h.example/k?mysig=abc&signature2=abc&sign=abc&sigs=abc', 'https://h.example/k?sig=&x=1', 'https://h.example/k?sig=', '(/k?sig=)', '?sig=\\"', '&#x26;sig',
                'function f(sig, signature) { return sig === signature }', 'X-Amz-SignedHeaders=host',
            ]
            assert.deepEqual(ss.map((s) => maskDiagText(s)), ss)
        })

        it('opt.credPatterns為false者不以樣式遮', function() {
            assert.equal(maskDiagText('k?sig=abc', [], { credPatterns: false }), 'k?sig=abc')
        })

        it('共用同一套規則之函數: 副本、錯誤、串流(切在任一處皆同)', function() {
            assert.equal(maskDiagCopy({ u: 'https://h.example/k?sig=abc' }).u, 'https://h.example/k?sig=***')
            assert.equal(maskDiagErr(new Error('GET https://h.example/k?sig=abc')).message, 'GET https://h.example/k?sig=***')
            for (let [s, r] of [
                ['a https://h.example/k?x=1&X-Amz-Signature=0a1b2c3d&y=2 b\nnext\n', 'a https://h.example/k?x=1&X-Amz-Signature=***&y=2 b\nnext\n'],
                ['(url: /k?sig=0a.1b), b\nnext\n', '(url: /k?sig=***), b\nnext\n'],
            ]) {
                for (let i = 0; i <= s.length; i++) {
                    let m = genDiagStreamMasker([])
                    assert.equal(m.push(s.slice(0, i)) + m.push(s.slice(i)) + m.flush(), r, `cut at ${i}`)
                }
            }
        })

        it('串流之長列: 切點不落在簽章之內', function() {
            for (let n of [15980, 15990, 15999, 16000, 16010]) {
                let m = genDiagStreamMasker([])
                let head = 'x'.repeat(n)
                let r = m.push(`${head}?sig=${'0a'.repeat(200)}&y=2 ${'z '.repeat(9000)}\n`) + m.flush()
                assert.ok(!r.includes('0a0a'), `n=${n}`)
                assert.ok(r.includes('?sig=***&y=2'), `n=${n}`)
            }
        })
    })

    describe('S2 getDiagSecrets之opt.keepHttpHost', function() {

        let K = { queryValues: 'all', keepHttpHost: true }
        let H = 'https://u1:pw5678@h.example:8443/a/b.bin?k=Zx81qLm&page=2024#frag1'

        it('遮罩後主機與路徑仍可辨認, 帳密與查詢值不留', function() {
            let ss = getDiagSecrets({ urls: H }, K)
            assert.equal(maskDiagText(`GET ${H} refused by h.example:8443; see https://h.example:8443/a/b.bin`, ss, { credPatterns: false }), 'GET https://***@h.example:8443/a/b.bin*** refused by h.example:8443; see https://h.example:8443/a/b.bin')
            for (let k of ['detail', 'reject']) {
                assert.deepEqual(['u1:pw5678', 'pw5678', 'dTE6cHc1Njc4', 'Zx81qLm', '2024', '?k=Zx81qLm&page=2024#frag1'].map((x) => ss[k].includes(x)), [true, true, true, true, true, true], k)
                assert.deepEqual(ss[k].filter((x) => /h\.example|8443|b\.bin/.test(x)), [], k)
            }
        })

        it('queryValues未給: 名稱屬憑證之值照列, 其餘查詢值只隨整段列入', function() {
            let ss = getDiagSecrets({ urls: 'http://h.example/a?token=abcd12&code=Zx81qLm' }, { keepHttpHost: true })
            assert.deepEqual(['abcd12', 'Zx81qLm', '?token=abcd12&code=Zx81qLm', 'h.example', 'http://h.example/a?token=abcd12&code=Zx81qLm'].map((x) => ss.reject.includes(x)), [true, false, true, false, false])
        })

        it('路徑或查詢內之@不是帳密段', function() {
            let ss = getDiagSecrets({ urls: ['https://reg.example/@scope/pkg@1.2.3/f.js', 'https://reg.example/f?mail=a@b.example'] }, { keepHttpHost: true })
            assert.deepEqual([ss.detail.filter((x) => /reg|scope|pkg/.test(x)), ss.reject.filter((x) => /reg|scope|pkg/.test(x))], [[], []])
        })

        it('只有帳號、帳密含跳脫字元與tab者, 照列其各形', function() {
            assert.ok(getDiagSecrets({ urls: 'https://user01@h.example/' }, K).detail.includes('user01'))
            let ss = getDiagSecrets({ urls: 'https://us%20er:p%40ss1@h.example/' }, K)
            assert.deepEqual(['p%40ss1', 'p@ss1', 'us%20er:p%40ss1'].map((x) => ss.reject.includes(x)), [true, true, true])
            let st = getDiagSecrets({ urls: 'https://us\ter:pw\t5678@h.example/' }, K)
            assert.deepEqual(['pw\t5678', 'pw5678', 'user:pw5678'].map((x) => st.reject.includes(x)), [true, true, true])
        })

        it('解析後之字面(網址物件之href)與所給者不同者, 帳密、查詢、片段皆兩者並列', function() {
            let has = (u, x, k = 'reject') => getDiagSecrets({ urls: u }, { keepHttpHost: true })[k].includes(x)
            assert.ok(has('https://\u5bc6:\u78bc@h.example/', '%E5%AF%86:%E7%A2%BC'))
            assert.ok(has('https://user$\u5bc6@h.example/', 'user$%E5%AF%86', 'detail'))
            assert.ok(has('https://:\u78bc$1@h.example/', '%E7%A2%BC$1'))
            assert.ok(has('https://h.example/a?\u5bc6', '?%E5%AF%86'))
            assert.ok(has('https://h.example/a#\u5bc6', '#%E5%AF%86'))
            assert.deepEqual([has('https://h.example/a?abc', '?abc'), has('https://h.example/a?ab', '?ab'), has('https://h.example/a?ab', '?ab', 'detail')], [true, false, true]) //整段之長度下限
        })

        it('無法解析之http網址: 沒有@者照列查詢值而主機不列, 含@者照原規則', function() {
            let ss = getDiagSecrets({ urls: 'http://[h.example?token=abcd12' }, K)
            assert.deepEqual([ss.reject.includes('abcd12'), ss.reject.includes('?token=abcd12'), ss.reject.filter((x) => x.includes('h.example'))], [true, true, []])
            let u = 'http://[h.example@u1:pw5678/a'
            assert.deepEqual(getDiagSecrets({ urls: u }, { keepHttpHost: true }), getDiagSecrets({ urls: u }))
        })

        it('反向筆誤(主機:埠@帳號:密碼)、非http(s)之連線字串、相對網址: 與未給時相同', function() {
            for (let u of ['http://db.example:80@user1:1234/a', 'postgres://dbuser:pw1234@db.example:5432/app?sslpassword=zz11', 'mongodb://h1.example,h2.example/db', 'ftp://bob:pw1234@h.example/a?x=1', '/a/b?token=abcd12', 'h.example:80/a', 'data:text/plain,abc@d']) {
                for (let q of ['named', 'all']) {
                    assert.deepEqual(getDiagSecrets({ urls: u }, { queryValues: q, keepHttpHost: true }), getDiagSecrets({ urls: u }, { queryValues: q }), u)
                }
            }
        })

        it('conns內之http(s)網址同此', function() {
            assert.deepEqual(getDiagSecrets({ conns: [H, 'C:\\data\\db'] }, K).reject, getDiagSecrets({ urls: H }, K).reject)
        })

        it('須恰為true: 其他值、存取器、類別實例與未給相同; 未給者主機照列', function() {
            let r0 = getDiagSecrets({ urls: H })
            assert.ok(r0.reject.includes(H))
            assert.ok(getDiagSecrets({ urls: 'http://h.example/a' }).reject.includes('h.example'))
            let n = 0
            let acc = {
                get keepHttpHost() {
                    n++
                    return true
                },
            }
            for (let o of [{ keepHttpHost: false }, { keepHttpHost: 1 }, { keepHttpHost: 'true' }, { keepHttpHost: null }, acc, Object.create({ keepHttpHost: true }), new Proxy({ keepHttpHost: true }, {}), null, []]) {
                assert.deepEqual(getDiagSecrets({ urls: H }, o), r0)
            }
            assert.equal(n, 0)
        })
    })

    describe('S2 連線字串各段之列入與長度下限(未給keepHttpHost者之規則)', function() {

        //[網址, 片段, detail是否含, reject是否含]
        let ts = [
            ['a', 'a', true, true], //整串不設下限
            ['://user01:pw1234@h.example/a', 'user01:pw1234', true, true], //協定為空
            ['user01:pw1234@h.example', 'user01:pw1234', true, true], //沒有協定
            ['postgres:///data1,data2', 'data2', false, false], //權限段為空者路徑不是主機
            ['postgres://@h.example/app', 'h.example', false, false], //帳密段為空
            ['postgres://@h.example/app', '@h.example', false, false],
            ['postgres://user1:pa/ss1@bad!host:12/app', 'bad!host:12', true, true], //密碼含未編碼之/, 主機不合樣式
            ['postgres://user1:pw5678@bad!host:12/app', 'bad!host:12', true, true],
            ['postgres://db.example:80@user1:123', '123', true, false], //反向筆誤: 其後之密碼
            ['postgres://db.example:80@user1:1234', '1234', true, true],
            ['postgres://db.example:80@:pw1234', 'pw1234', true, true],
            ['postgres:///app@frag1', 'frag1', true, true], //畸形網址之片段
            ['postgres:///app@ab', 'ab', false, false],
            ['postgres://us er:pw1234@h.example/us%20er@x', 'us%20er', true, false], //片段等於帳號者不列入reject
        ]
        for (let [u, x, d, r] of ts) {
            it(`${u}: ${x}`, function() {
                let ss = getDiagSecrets({ urls: u })
                assert.deepEqual([ss.detail.includes(x), ss.reject.includes(x)], [d, r])
            })
        }
    })

    describe('S3 fsDownloadFileVerify之錯誤', function() {

        let fd = path.resolve('test/_tmp/diagUrlSecret')
        let srv = null
        let H = ''
        let shut = 0
        let exp = { sha256: '0'.repeat(64), size: 1 }
        let R2 = 'Rk77RedirVal'

        let listen = (sv) => new Promise((resolve) => sv.listen(0, '127.0.0.1', () => resolve(sv.address().port)))

        before(async function() {
            fs.rmSync(fd, { recursive: true, force: true })
            fs.mkdirSync(fd, { recursive: true })
            srv = http.createServer((q, s) => {
                if (q.url.startsWith('/redir')) {
                    s.writeHead(302, { location: `/gone.bin?X-Amz-Signature=${R2}&k=${R2}` })
                    s.end()
                    return
                }
                s.writeHead(404, `Not Found ${q.url}`) //狀態文字帶回網址
                s.end('x')
            })
            H = `http://127.0.0.1:${await listen(srv)}`
            let t = http.createServer()
            shut = await listen(t)
            await new Promise((resolve) => t.close(resolve))
        })

        after(async function() {
            srv.closeAllConnections()
            await new Promise((resolve) => srv.close(resolve))
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        })

        //run, 失敗之錯誤, 與onRetry、onTrace所收到者之完整文字
        let run = async (u, opt = {}, ex = exp) => {
            let seen = []
            let err = null
            try {
                await fsDownloadFileVerify(u, path.join(fd, 'x.bin'), ex, {
                    maxAttempts: 2,
                    retryDelayMs: 1,
                    onRetry: (v) => seen.push(inspect(v, { depth: 12, showHidden: true })),
                    onTrace: (v) => seen.push(JSON.stringify(v)),
                    ...opt,
                })
            }
            catch (e) {
                err = e
            }
            assert.ok(err instanceof Error)
            let all = [inspect(err, { depth: 12, showHidden: true }), ...seen].join('\n')
            return { err, all, retried: seen.some((x) => x.includes('delayMs')) }
        }
        let line1 = (err) => err.message.split('\n')[0]

        it('使用全域fetch: 狀態文字帶回網址、連線被拒', async function() {
            for (let q of [`token=${SEC}`, `sig=${SEC}`, `code=${SEC}#k=${SEC}`]) {
                let r = await run(`${H}/d/a.bin?${q}`)
                assert.deepEqual([r.err.code, r.err.status, r.err.url, r.all.includes(SEC)], ['E_HTTP', 404, `${H}/d/a.bin`, false])
                assert.equal(line1(r.err), 'failed to download (code E_HTTP, step request, attempt 1): HTTP 404 Not Found /d/a.bin***')
            }
            let r = await run(`http://127.0.0.1:${shut}/d/a.bin?sig=${SEC}`)
            assert.deepEqual([r.err.code, r.err.url, r.retried, r.all.includes(SEC)], ['E_NETWORK', `http://127.0.0.1:${shut}/d/a.bin`, true, false])
            assert.deepEqual([line1(r.err), r.err.cause.cause.message], ['failed to download (code E_NETWORK, step request, attempt 2): fetch failed (code ECONNREFUSED)', 'TypeError: fetch failed (code ECONNREFUSED)'])
        })

        it('轉址後之網址, 其查詢值亦不帶出', async function() {
            let r = await run(`${H}/redir?code=${SEC}`)
            assert.deepEqual([r.err.code, r.err.url, r.all.includes(SEC), r.all.includes(R2)], ['E_HTTP', `${H}/redir`, false, false])
            assert.equal(line1(r.err), 'failed to download (code E_HTTP, step request, attempt 1): HTTP 404 Not Found /gone.bin***')

            //收到回應之後才失敗: 本體之錯誤帶回轉址後之網址(不是可由樣式辨認之參數名)
            let u2 = `https://cdn.example/g.bin?k=${R2}`
            let r2 = await run('https://h.example/a.bin', {
                fetch: async () => {
                    let res = new Response(new ReadableStream({
                        pull() {
                            throw new Error(`lost ${u2}`)
                        }
                    }))
                    Object.defineProperty(res, 'url', { value: u2 })
                    return res
                },
            })
            assert.deepEqual([r2.err.code, r2.err.message.includes('lost https://cdn.example/g.bin***'), r2.all.includes(R2)], ['E_NETWORK', true, false])
        })

        it('傳入之fetch: 網址帶帳密、無法解析、所拋之文字帶回網址', async function() {
            let pass = (u, i) => fetch(u, i)
            let r1 = await run(`${H.replace('//', `//u1:${SEC}@`)}/a.bin`, { fetch: pass })
            assert.deepEqual([r1.err.url, r1.retried, r1.all.includes(SEC)], [`${H}/a.bin`, true, false])
            assert.ok(r1.err.cause.cause.message.endsWith(`: ${H.replace('//', '//***@')}/a.bin`), r1.err.cause.cause.message)

            let r2 = await run(`http://[127.0.0.1?token=${SEC}`, { fetch: pass })
            assert.deepEqual([r2.err.code, r2.err.url, r2.all.includes(SEC)], ['E_NETWORK', '(invalid-url)', false])

            let r3 = await run(`https://h.example:8443/p/a.bin?code=${SEC}`, {
                fetch: async (u) => {
                    throw new Error(`request to ${u} failed, reason: h.example:8443 is down`)
                },
            })
            assert.deepEqual([r3.err.url, r3.retried, r3.all.includes(SEC)], ['https://h.example:8443/p/a.bin', true, false])
            assert.equal(line1(r3.err), 'failed to download (code E_NETWORK, step request, attempt 2): request to https://h.example:8443/p/a.bin*** failed, reason: h.example:8443 is down')
            assert.equal(r3.err.cause.cause.message, 'Error: request to https://h.example:8443/p/a.bin*** failed, reason: h.example:8443 is down')
        })

        it('期望值函數與傳入模組所拋之值: 帶出網址者遮蔽, 不帶者為原物件', async function() {
            let u = `${H}/a.bin?code=${SEC}`
            let e1 = Object.assign(new Error(`manifest of ${u} is bad`), { href: u })
            let r1 = await run(u, {}, () => {
                throw e1
            })
            assert.deepEqual([r1.err.code, r1.err.cause.cause.href, r1.all.includes(SEC)], ['E_EXPECTED', `${H}/a.bin***`, false])
            assert.ok(r1.err.message.includes(`the expected function failed: manifest of ${H}/a.bin*** is bad`))
            let e2 = new Error('manifest is bad')
            let r2 = await run(u, {}, () => {
                throw e2
            })
            assert.ok(r2.err.cause.cause === e2)

            //讀取拋錯之期望值與opt(E_ARG)
            let boom = {
                get sha256() {
                    throw e1
                },
            }
            let r3 = await run(u, {}, boom)
            assert.deepEqual([r3.err.code, r3.err.cause.message, r3.all.includes(SEC)], ['E_ARG', `manifest of ${H}/a.bin*** is bad`, false])
            let r4 = await run(u, {
                crypto: {
                    get createHash() {
                        throw e1
                    },
                }
            })
            assert.deepEqual([r4.err.code, r4.err.cause.message, r4.all.includes(SEC)], ['E_ARG', `manifest of ${H}/a.bin*** is bad`, false])

            //檔案模組所拋之值(無錯誤碼者其文字為外來者)
            let r5 = await run(u, {
                fs: {
                    ...fs,
                    realpathSync: () => {
                        throw new Error(`no folder for ${u}`)
                    }
                }
            })
            assert.deepEqual([r5.err.code, r5.err.cause.cause.message, r5.all.includes(SEC)], ['E_FS', `Error: no folder for ${H}/a.bin***`, false])
            assert.ok(line1(r5.err).endsWith(`: can not prepare the output folder: no folder for ${H}/a.bin***`), line1(r5.err))
            assert.deepEqual([r5.err.step, r5.err.attempts, r5.err.cause.step, r5.err.cause.attempts], ['prepare', 0, 'prepare', 0])

            //期望值函數回傳之物件讀取拋錯
            let r6 = await run(u, {}, () => boom)
            assert.deepEqual([r6.err.code, r6.all.includes(SEC)], ['E_EXPECTED', false])
            assert.ok(line1(r6.err).endsWith(`: the expected function returned an invalid value: can not be read (manifest of ${H}/a.bin*** is bad)`), line1(r6.err))
        })

        it('失敗之原因仍寫在訊息內: 所拋為字串、開暫存檔與建立寫入串流失敗、回應之本體不合', async function() {
            let u = `https://h.example/a.bin?code=${SEC}`
            let shown = 'https://h.example/a.bin***'
            let f = async () => new Response('y')
            let boom = (t) => () => {
                throw new Error(`${t} for ${u}`)
            }
            let ts = [
                [{
                    fetch: async () => {
                        throw `no route for ${u}` // eslint-disable-line no-throw-literal
                    },
                }, 'E_NETWORK', 'request', `no route for ${shown}`],
                [{ fetch: f, fs: { ...fs, openSync: boom('no room') } }, 'E_FS', 'download', `can not create the temporary file: no room for ${shown}`],
                [{
                    fetch: f,
                    fs: {
                        ...fs,
                        createWriteStream: boom('no stream'),
                        closeSync: (fdn) => {
                            fs.closeSync(fdn)
                            boom('no close')()
                        },
                    },
                }, 'E_FS', 'download', `can not write the temporary file: no stream for ${shown}; closing its descriptor also failed: no close for ${shown}`],
                [{ fetch: async () => ({ ok: true, status: 200, headers: new Headers(), body: {} }) }, 'E_ARG', 'download', 'opt.fetch must return a Response whose body is a WHATWG ReadableStream: operation failed (code ERR_INVALID_ARG_TYPE)'],
            ]
            for (let [opt, code, step, msg] of ts) {
                let r = await run(u, { ...opt, maxAttempts: 1 })
                assert.deepEqual([r.err.code, r.err.step, r.all.includes(SEC)], [code, step, false], msg)
                assert.equal(line1(r.err), `failed to download (code ${code}, step ${step}, attempt 1): ${msg}`)
            }
        })

        it('回應沒有url或其值不是字串者, 狀態文字照常寫入訊息', async function() {
            for (let url of [undefined, null, '', 404, {}]) {
                let r = await run(`https://h.example/a.bin?code=${SEC}`, { fetch: async () => ({ ok: false, status: 404, statusText: 'Not Here', url, headers: new Headers(), body: null }) })
                assert.equal(line1(r.err), 'failed to download (code E_HTTP, step request, attempt 1): HTTP 404 Not Here')
            }
        })

        it('刪不掉之暫存檔與更名失敗: 傳入模組所拋之文字亦遮蔽', async function() {
            let u = `https://h.example/a.bin?code=${SEC}`
            let f = async () => new Response('y')
            let sha = 'a1fce4363854ff888cff4b8e7875d600c2682390412a8cf79b37d0b11148b0fa' //'y'之SHA-256
            let left = []
            let bad = {
                ...fs,
                renameSync: () => {
                    throw new Error(`can not rename for ${u}`)
                },
                unlinkSync: (fp) => {
                    left.push(fp)
                    throw new Error(`can not remove for ${u}`)
                },
            }
            let r = await run(u, { fetch: f, fs: bad }, { sha256: sha, size: 1 })
            for (let fp of new Set(left)) {
                fs.unlinkSync(fp)
            }
            assert.deepEqual([r.err.code, r.err.leftovers.length, r.err.leftovers[0].error.message, r.err.cleanupError.message, r.all.includes(SEC)], ['E_RENAME', 1, 'Error: can not remove for https://h.example/a.bin***', 'Error: can not remove for https://h.example/a.bin***', false])
            assert.ok(r.err.message.includes('renamed to the output path: can not rename for https://h.example/a.bin***'))
        })

        it('查詢值為一般單字者, 本函數自己之固定詞彙與錯誤碼不受影響', async function() {
            let qs = '?a=output&b=file&c=failed&d=code&e=operation&f=download&g=ENOSPC&h=hint&i=fetch&j=temporary'
            let e0 = Object.assign(new Error('x'), { code: 'ENOSPC' })
            let opt = {
                fetch: async () => new Response('y'),
                fs: {
                    ...fs,
                    openSync: () => {
                        throw e0
                    }
                },
            }
            let r0 = await run('https://h.example/a.bin', opt)
            let r1 = await run(`https://h.example/a.bin${qs}`, opt)
            assert.deepEqual([r1.err.message, r1.err.url, r1.err.cause.cause.message, r1.err.cause.cause.code], [r0.err.message, r0.err.url, 'operation failed (code ENOSPC)', 'ENOSPC'])
        })

        it('err.url: 不可辨認為http(s)者只留協定', async function() {
            let boom = async () => {
                throw new Error('down')
            }
            let us = [[`ftp://bob:${SEC}@h.example/a?x=1`, 'ftp:'], [`x://k/${SEC}`, 'x:'], [`not a url ${SEC}`, '(invalid-url)'], [` HTTP://H.example:80/a/../b.bin?x=${SEC} `, 'http://h.example/b.bin']]
            for (let [u, r] of us) {
                let v = await run(u, { fetch: boom, maxAttempts: 1 })
                assert.deepEqual([v.err.url, v.all.includes(SEC)], [r, false], u)
            }
        })
    })
})
