import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import getDiagSecrets from '../src/getDiagSecrets.mjs'
import maskDiagErr from '../src/maskDiagErr.mjs'
import maskDiagText from '../src/maskDiagText.mjs'
import diagSuite from './tools/diagSuite.mjs'


let dirThis = path.dirname(fileURLToPath(import.meta.url))


//b64, 文字(UTF-8)之base64
let b64 = (s) => Buffer.from(s, 'utf8').toString('base64')


//getDiagSecrets由套件宣告之秘密來源導出detail與reject兩份清單, 規則見sgud/rule/rulebook_diag.md之R-DIAG-01


describe(`getDiagSecrets`, function() {

    it(`should never throw and return frozen empty lists for invalid sources`, function() {
        //設計§6.2: 任何輸入皆不拋錯(不合者略過), 回傳凍結之清單
        let vs = [undefined, null, 1, 'x', [], {}, { urls: 1 }, { urls: [null, {}, 1] }, new Proxy({}, {
            get() {
                throw new Error('x')
            }
        })]
        for (let v of vs) {
            let r = getDiagSecrets(v)
            assert.strict.deepStrictEqual(Object.isFrozen(r) && Object.isFrozen(r.detail) && Object.isFrozen(r.reject), true)
        }
        assert.strict.deepStrictEqual(getDiagSecrets(null), { detail: [], reject: [] })
    })

    it(`should not run getters of the source object`, function() {
        //R-DIAG-01: 不執行使用端程式(來源物件只讀自有資料屬性)
        let n = 0
        let src = Object.defineProperty({}, 'password', {
            enumerable: true,
            get() {
                n++
                return 'zzz9'
            }
        })
        getDiagSecrets(src)
        assert.strict.deepStrictEqual(n, 0)
    })

    it(`should keep other sources when one source cannot be read (terra #20)`, function() {
        //dspec D4: 單一無法讀取之來源不影響其他來源
        let { proxy, revoke } = Proxy.revocable([], {})
        revoke()
        let r = getDiagSecrets({ urls: proxy, password: 'secret9' })
        assert.strict.deepStrictEqual([r.detail.includes('secret9'), r.reject.includes('secret9')], [true, true])
    })

    it(`should not put a lone username or user:(empty) pair into the reject list (capi #9)`, function() {
        //設計§6.2: reject不含單獨帳號
        let r = getDiagSecrets({ username: 'dbuser' })
        assert.strict.deepStrictEqual([r.detail.includes('dbuser'), r.reject.length], [true, 0])
    })

    it(`should list every value without a silent cap (terra #21)`, function() {
        //設計§6.2: values全部列入; 來源為套件宣告, 少列即漏遮
        let vs = Array.from({ length: 1001 }, (v, i) => `token${String(i).padStart(5, '0')}`)
        let r = getDiagSecrets({ values: vs })
        assert.strict.deepStrictEqual(r.reject.includes('token01000'), true)
    })

    it(`should decode valid percent escapes next to invalid ones leniently (terra #23)`, function() {
        //設計§6.2第1條寬鬆解碼: 合法之%XX解碼, 不合法者原樣
        let r = getDiagSecrets({ urls: ['mongodb://u:abc%21%FFdef@host/db'] })
        assert.strict.deepStrictEqual(r.reject.includes('abc!%FFdef'), true)
    })

    it(`should sort lists longest first without duplicates`, function() {
        //設計§3.5第6條: 去重、長者在前
        let r = getDiagSecrets({ urls: ['postgres://u1:pw1234@h/db'], password: 'pw1234' })
        for (let a of [r.detail, r.reject]) {
            assert.strict.deepStrictEqual(new Set(a).size, a.length)
            assert.strict.deepStrictEqual(a.every((s, i) => i === 0 || a[i - 1].length >= s.length), true)
        }
    })

    it(`should be recognized as unusable by another loaded copy of the masking functions when a source cannot be read (diag-run04 terra #20)`, async function() {
        //dspec D4: 失敗標記為陣列內之字串(非各模組副本各自之Symbol), 另一份載入之模組取用時仍fail-closed; 夾具建於test/_tmp/diagTwoCopies/並於案例結束刪除
        let dir = path.join(dirThis, '_tmp', 'diagTwoCopies')
        fs.rmSync(dir, { recursive: true, force: true })
        fs.mkdirSync(dir, { recursive: true })
        try {
            //複製maskDiagText之全部相對匯入閉包(各檔於夾具資料夾自成另一份模組實例); 不手列清單: src增加匯入時(如_plainKind、iseint)手列者會使本案載入失敗(ws1215d全套首跑紅於此)
            let todo = ['maskDiagText']
            let copied = new Set()
            while (todo.length > 0) {
                let f = todo.pop()
                if (copied.has(f)) {
                    continue
                }
                copied.add(f)
                fs.copyFileSync(path.join(dirThis, '..', 'src', `${f}.mjs`), path.join(dir, `${f}.mjs`))
                let text = fs.readFileSync(path.join(dirThis, '..', 'src', `${f}.mjs`), 'utf8')
                for (let m of text.matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([^'"]+)\.mjs['"]/g)) {
                    todo.push(m[1])
                }
            }
            let maskB = (await import(pathToFileURL(path.join(dir, 'maskDiagText.mjs')).href)).default
            let src = { values: ['zzTok4455'] }
            Object.defineProperty(src, 'password', { get: () => 'qqPw88', enumerable: true })
            let s = getDiagSecrets(src)
            assert.strict.deepStrictEqual([maskB('x qqPw88', s), maskB('x qqPw88', s.reject), maskB('x zzTok4455', getDiagSecrets({ values: ['zzTok4455'] }))], ['***', '***', 'x ***'])
        }
        finally {
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })

    describe(`userinfo as written with tab, CR or LF (R-DIAG-01規則28)`, function() {
        //URL解析器讀取前剔除網址中之tab、CR、LF, 請求與錯誤值內之config.url等仍可為原字面; 帳密段含此類字元時, 原字面與剔除後(實際送出者)兩種寫法之密碼、帳號:密碼與其base64皆入清單
        let cases = [
            ['backslashes', 'http:\\\\usr:PWD-Ss12\t34Tt-TAIL@h.example/a.bin', 'PWD-Ss12\t34Tt-TAIL'],
            ['backslashes, LF', 'http:\\\\usr:PWD-Ss12\n34Tt-TAIL@h.example', 'PWD-Ss12\n34Tt-TAIL'],
            ['no slashes', 'http:usr:PWD-Ss12\r34Tt-TAIL@h.example', 'PWD-Ss12\r34Tt-TAIL'],
            ['tab inside the slashes', 'http:\t\\\\usr:PWD-Ss12\t34Tt-TAIL@h.example/a', 'PWD-Ss12\t34Tt-TAIL'],
            ['tab inside the scheme', 'ht\ttp:\\\\usr:PWD-Ss12\t34Tt-TAIL@h.example', 'PWD-Ss12\t34Tt-TAIL'],
            ['leading blanks', ' \u0001 http:\\\\usr:PWD-Ss12\t34Tt-TAIL@h.example', 'PWD-Ss12\t34Tt-TAIL'],
            ['special scheme ending at a backslash', 'http:\\\\usr:PWD-Ss12\t34Tt-TAIL@h.example\\p@q', 'PWD-Ss12\t34Tt-TAIL'],
            ['backslash inside a non-special password', 'postgres:\\\\usr:PWD\\Ss12\t34Tt-TAIL@h.example', 'PWD\\Ss12\t34Tt-TAIL'],
            ['backslash inside a non-special password, @ again later', 'postgres:\\\\usr:PWD\\Ss12\t34Tt-TAIL@h.example/p?e=a@b.example', 'PWD\\Ss12\t34Tt-TAIL'],
            ['unencoded slash inside the password', 'http:\\\\usr:PWD/Ss12\t34Tt-TAIL@h.example', 'PWD/Ss12\t34Tt-TAIL'],
        ]
        for (let [title, u, pw] of cases) {
            it(`should list the password as written and as sent (${title})`, function() {
                let r = getDiagSecrets({ urls: [u] })
                let sent = pw.replace(/[\t\n\r]/g, '')
                assert.strict.deepStrictEqual([r.reject.includes(pw), r.reject.includes(sent)], [true, true])
                assert.strict.deepStrictEqual([r.detail.includes(pw), r.detail.includes(sent)], [true, true])
                //帳密成對與Basic標頭(以剔除後之帳密組成, 即實際送出者)
                assert.strict.deepStrictEqual([r.reject.includes(`usr:${pw}`), r.reject.includes(`usr:${sent}`), r.reject.includes(b64(`usr:${sent}`))], [true, true, true])
                //錯誤值只帶原字面之密碼亦遮(如config.url被另行截取之欄位)
                let e = Object.assign(new Error('failed'), { config: { url: u, note: `pw=[${pw}]` } })
                let m = maskDiagErr(e, r)
                assert.strict.deepStrictEqual([m.config.url.includes(pw), m.config.note], [false, 'pw=[***]'])
            })
        }

        it(`should not add a lone username to the reject list when the userinfo has no password (token-like, Q3)`, function() {
            //帳號(含原字面)只列detail, 同未含tab者
            let r = getDiagSecrets({ urls: ['http:\\\\TKN-Vv78\t90Ww@h.example'] })
            assert.strict.deepStrictEqual([r.detail.includes('TKN-Vv78\t90Ww'), r.reject.includes('TKN-Vv78\t90Ww')], [true, false])
        })

        it(`should not take userinfo from a tab outside the userinfo`, function() {
            //tab只在帳密段之外者不衍生(衍生只在帳密段含tab、CR、LF時): 其清單扣除整串網址各形後, 與無tab之同一網址相同
            let us = ['http:\\\\usr:PWD-Ss12-TAIL@h.example/a\tb', 'http:\\\\usr:PWD-Ss12-TAIL@h.example/ab']
            let [r, r0] = us.map((u) => getDiagSecrets({ urls: [u] }))
            let whole = (x) => x.includes('h.example') //整串網址各形(原樣、解析後、去tab)皆含主機名稱, 帳密各形不含
            for (let k of ['detail', 'reject']) {
                assert.ok(r[k].some(whole) && r[k].some((x) => !whole(x)), k) //前提: 兩類皆有
                assert.strict.deepStrictEqual(r[k].filter((x) => !whole(x)).sort(), r0[k].filter((x) => !whole(x)).sort(), k)
            }
        })

    })

    describe(`a URL with missing slashes or backslashes: Basic form (R-DIAG-01規則28)`, function() {

        //省略斜線、以反斜線代斜線之網址, 請求程式庫仍可解析而送出Basic標頭: 清單含帳號:密碼與其base64(同一般網址)
        let cases = [
            ['http:/usr:Pw123-Kk@h.example/a', true], //單獨帳號另由「帳號:密碼@主機」之寫法取得(視為帳號http、密碼/usr…, 不變)
            ['http:usr:Pw123-Kk@h.example/a', false],
            ['http:\\\\usr:Pw123-Kk@h.example/a', false],
            ['http:\\usr:Pw123-Kk@h.example/a', false],
        ]
        for (let [u, userInReject] of cases) {
            it(`should list the password, user:password and its base64 for ${JSON.stringify(u)}`, function() {
                let r = getDiagSecrets({ urls: [u] })
                for (let s of ['Pw123-Kk', 'usr:Pw123-Kk', b64('usr:Pw123-Kk')]) {
                    assert.strict.deepStrictEqual([s, r.detail.includes(s), r.reject.includes(s)], [s, true, true])
                }
                assert.strict.deepStrictEqual([r.detail.includes('usr'), r.reject.includes('usr')], [true, userInReject]) //本形所得之單獨帳號不列入reject
            })
        }

        it(`should list the base64 of the decoded user:password for a percent-encoded userinfo`, function() {
            let r = getDiagSecrets({ urls: ['http:/u%40x:P%23w1@h.example/a'] })
            for (let s of ['u@x:P#w1', b64('u@x:P#w1')]) {
                assert.strict.deepStrictEqual([s, r.detail.includes(s), r.reject.includes(s)], [s, true, true])
            }
        })

        it(`should not list a user without password in reject, nor 'user:'`, function() {
            let r = getDiagSecrets({ urls: ['http:\\\\only-usr-Zz@h.example/a'] })
            assert.strict.deepStrictEqual([r.detail.includes('only-usr-Zz'), r.reject.includes('only-usr-Zz')], [true, false])
            assert.strict.deepStrictEqual([...r.detail, ...r.reject].filter((s) => s === 'only-usr-Zz:' || s === b64('only-usr-Zz:')), [])
        })

        it(`should contain every userinfo form of the ordinary URL`, function() {
            for (let [u, u0] of [['http:/usr:Pw123-Kk@h.example/a', 'http://usr:Pw123-Kk@h.example/a'], ['https:\\u%40x:P%23w1@h.example/a', 'https://u%40x:P%23w1@h.example/a']]) {
                let [r, r0] = [u, u0].map((x) => getDiagSecrets({ urls: [x] }))
                for (let k of ['detail', 'reject']) {
                    let forms = r0[k].filter((s) => !s.includes('h.example')) //整串網址以外者即帳密各形
                    assert.ok(forms.length >= 3, k) //前提
                    assert.strict.deepStrictEqual(forms.filter((s) => !r[k].includes(s)), [], `${u} ${k}`)
                }
            }
        })

    })

    describe(`values: surrounding spaces and the auth scheme name (R-DIAG-01規則28)`, function() {

        //plain, 還原清單各項之百分比編碼、+與換行跳脫形(清單對每一秘密皆另列此等變體)
        let plain = (s) => decodeURIComponent(s.replace(/\+/g, ' ')).replace(/\\n/g, '\n')

        //added, 較原值另列之秘密(detail、reject), 變體併為一項
        let added = (v) => {
            let r = getDiagSecrets({ values: [v] })
            return [r.detail, r.reject].map((x) => [...new Set(x.map(plain))].filter((s) => s !== v).sort())
        }
        let cases = [
            ['  tk_abcdef \n', ['tk_abcdef'], ['tk_abcdef']],
            ['Bearer sk-abcdef', ['sk-abcdef'], ['sk-abcdef']],
            ['bearer   sk-abcdef', ['sk-abcdef'], ['sk-abcdef']], //名稱不分大小寫, 其後空白不限一個
            ['Basic dXNyOnB3', ['dXNyOnB3'], ['dXNyOnB3']],
            ['Token tk-1234', ['tk-1234'], ['tk-1234']],
            ['Digest dg-1234', ['dg-1234'], ['dg-1234']],
            ['Negotiate ng-1234', ['ng-1234'], ['ng-1234']],
            [' Bearer sk-abcdef ', ['Bearer sk-abcdef', 'sk-abcdef'], ['Bearer sk-abcdef', 'sk-abcdef']],
            ['Bearer ab', [], []], //去前綴後不足3字元
            ['Bearer abc', ['abc'], []], //reject至少4字元
            [' xyz ', ['xyz'], []],
            ['Bearer ', [], []], //恰為方案名稱者不列, 否則文字內每個Bearer皆被遮
            ['Bearer token', [], []],
            ['token basic', [], []],
            ['Bearer', [], []],
            ['sk-abcdef', [], []], //無空白與方案名稱者不變
            ['Bearersk-abcdef', [], []], //方案名稱後無空白者不視為前綴
            ['', [], []],
        ]
        for (let [v, d, rj] of cases) {
            it(`should add ${JSON.stringify(d)} to detail and ${JSON.stringify(rj)} to reject for ${JSON.stringify(v)}`, function() {
                assert.strict.deepStrictEqual(added(v), [d, rj])
                if (v !== '') { //原值照列
                    let r = getDiagSecrets({ values: [v] })
                    assert.strict.deepStrictEqual(r.detail.includes(v), true)
                }
            })
        }

        it(`should keep skipping non-string items, and keep the fail-closed list when an item cannot be read`, function() {
            let vs = [null, undefined, true, { a: 1 }, 'Bearer sk-abcdef']
            assert.strict.deepStrictEqual([...new Set(getDiagSecrets({ values: vs }).detail.map(plain))].sort(), ['Bearer sk-abcdef', 'sk-abcdef'])
            Object.defineProperty(vs, 1, {
                enumerable: true,
                get: () => {
                    throw new Error('getter')
                },
            })
            assert.strict.deepStrictEqual(maskDiagText('any text', getDiagSecrets({ values: vs }).detail), '***') //清單不完整時整段遮(不變)
        })

        it(`should mask the bare token, and not the words of the scheme names, with the lists`, function() {
            let r = getDiagSecrets({ values: ['Bearer sk-abcdef', 'Bearer token'] })
            assert.strict.deepStrictEqual(maskDiagText('x sk-abcdef y; the token expired', r.detail), 'x *** y; the token expired')
        })

    })

    describe(`URLs with two slashes keep their lists (R-DIAG-01規則28)`, function() {

        //一般網址之清單不因少斜線網址改走同一路徑而變: 期望值依規則逐項列出; 各秘密之百分比編碼形併為一項
        let P = 'Pw123-Kk'
        let cases = [
            [`http://usr:${P}@h.example/a`, ['usr', P, `usr:${P}`, b64(`usr:${P}`)], [P, `usr:${P}`, b64(`usr:${P}`)]],
            [`postgres://usr:${P}@h.example/db`, ['usr', P, `usr:${P}`, b64(`usr:${P}`)], [P, `usr:${P}`, b64(`usr:${P}`)]],
            ['ftp://usr@h.example/', ['usr'], []],
            [`http://:${P}@h.example/`, [P, `:${P}`, b64(`:${P}`)], [P, `:${P}`, b64(`:${P}`)]],
            [`mongodb://usr:${P}@h.example,h2.example/db`, ['usr', P, `usr:${P}`, b64(`usr:${P}`)], [P, `usr:${P}`, b64(`usr:${P}`)]],
        ]
        for (let [u, d, rj] of cases) {
            it(`should keep the exact lists of ${u}`, function() {
                let r = getDiagSecrets({ urls: [u] })
                let forms = (x) => [...new Set(x.map((s) => decodeURIComponent(s)))].filter((s) => s !== u).sort()
                assert.strict.deepStrictEqual([forms(r.detail), forms(r.reject)], [[...d].sort(), [...rj].sort()])
            })
        }

    })

    describe(`opt.queryValues (R-DIAG-01規則28)`, function() {
        let U = 'https://h.example/dl/a.bin?sig=Zx81qLm%2Fab+cd&page=2&flag=TRUE&t=abc&empty=&Qw9eRt7y;Uu5iOp3a&name=user-Jq2&user=uu-Kd8s'

        it(`should keep the default lists when queryValues is not 'all' (預設'named'維持現行; 其他值取預設)`, function() {
            //任何輸入皆不拋錯(不合者略過): 非'all'之值與讀不到之opt同未給
            let base = getDiagSecrets({ urls: [U] })
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            class Opt {
                constructor() {
                    this.queryValues = 'all'
                }
            }
            let n = 0
            let acc = Object.defineProperty({}, 'queryValues', {
                get() {
                    n++
                    return 'all'
                },
                enumerable: true,
            })
            let opts = [undefined, null, {}, { queryValues: 'named' }, { queryValues: 'ALL' }, { queryValues: true }, { queryValues: ['all'] }, { queryValues: 'all ' }, 'all', ['all'], proxy, acc, new Opt(), Object.create({ queryValues: 'all' })]
            for (let opt of opts) {
                assert.strict.deepStrictEqual(getDiagSecrets({ urls: [U] }, opt), base)
            }
            assert.strict.deepStrictEqual(n, 0)
            //預設: 名稱不含pass、secret、token、credential、user、api-key之參數值不列
            assert.strict.deepStrictEqual([base.reject.includes('Zx81qLm%2Fab+cd'), base.detail.includes('Zx81qLm%2Fab+cd')], [false, false])
        })

        it(`should treat every query value as a secret in both lists with 'all' (原樣、+視為空白、寬鬆解碼、以;分段)`, function() {
            let r = getDiagSecrets({ urls: [U] }, { queryValues: 'all' })
            let both = (s) => [r.detail.includes(s), r.reject.includes(s)]
            for (let s of ['Zx81qLm%2Fab+cd', 'Zx81qLm%2Fab cd', 'Zx81qLm/ab+cd', 'Zx81qLm/ab cd', 'uu-Kd8s', 'user-Jq2', 'Qw9eRt7y;Uu5iOp3a', 'Qw9eRt7y', 'Uu5iOp3a']) {
                assert.strict.deepStrictEqual(both(s), [true, true], s)
            }
            //reject清單至少4字元; detail至少3字元; 值為true、false、null者不列
            assert.strict.deepStrictEqual(both('abc'), [true, false])
            assert.strict.deepStrictEqual(both('2'), [false, false])
            assert.strict.deepStrictEqual(both('TRUE'), [false, false])
            for (let s of ['false', 'null', 'sig', 'page']) {
                assert.strict.deepStrictEqual(r.reject.includes(s), false, s)
            }
        })

        it(`should skip true, false and null values in any letter case`, function() {
            let r = getDiagSecrets({ urls: ['https://h.example/a?x=true&y=False&z=NULL&w=TrUe1'] }, { queryValues: 'all' })
            assert.strict.deepStrictEqual([r.reject.includes('true'), r.reject.includes('False'), r.reject.includes('NULL'), r.reject.includes('TrUe1')], [false, false, false, true])
        })

        it(`should list the forms the URL parser serializes (as sent), without changing the default lists`, function() {
            //WHATWG解析後之寫法(空白、雙引號、單引號、非ASCII百分比編碼)為請求實際送出者(如request.path)
            let u = 'https://h.example/a?k=Ab"cd/ef+g&n=密碼Zz9&q=it\'s-Ww3\t4Ee'
            let r = getDiagSecrets({ urls: [u] }, { queryValues: 'all' })
            let p = new URL(u)
            assert.strict.deepStrictEqual(p.search, '?k=Ab%22cd/ef+g&n=%E5%AF%86%E7%A2%BCZz9&q=it%27s-Ww34Ee')
            for (let s of ['Ab%22cd/ef+g', 'Ab%22cd/ef g', '%E5%AF%86%E7%A2%BCZz9', 'it%27s-Ww34Ee', 'it\'s-Ww34Ee', 'it\'s-Ww3\t4Ee']) {
                assert.strict.deepStrictEqual(r.reject.includes(s), true, s)
            }
            let e = Object.assign(new Error(`GET ${p.pathname}${p.search} failed`), { path: p.pathname + p.search })
            let m = maskDiagErr(e, r)
            assert.strict.deepStrictEqual([m.path, m.message], ['/a?k=***&n=***&q=***', 'GET /a?k=***&n=***&q=*** failed'])
            assert.strict.deepStrictEqual(getDiagSecrets({ urls: [u] }).reject.includes('%E5%AF%86%E7%A2%BCZz9'), false)
        })

        it(`should cover relative urls, conns connection strings and urls the parser rejects`, function() {
            //相對網址、conns之連線字串同urls; 解析器拒收之網址以原字面; 無查詢字串者不增項
            let r = getDiagSecrets({ urls: ['dl/a?sig=Rel-Aa1122', 'http://[bad/a?sig=Bad-Bb3344', 'http://h.example/plain'], conns: ['mongodb://h/db?opt=Con-Cc5566'] }, { queryValues: 'all' })
            for (let s of ['Rel-Aa1122', 'Bad-Bb3344', 'Con-Cc5566']) {
                assert.strict.deepStrictEqual(r.reject.includes(s), true, s)
            }
            assert.strict.deepStrictEqual(getDiagSecrets({ urls: ['http://h.example/plain'] }, { queryValues: 'all' }), getDiagSecrets({ urls: ['http://h.example/plain'] }))
        })

        it(`should not affect paths, values, username and password, and only reads urls`, function() {
            //查詢值只自urls(與conns之連線字串)取, 其餘來源不變
            let src = { paths: ['C:\\data\\x?sig=Pth-Dd7788'], values: ['v?sig=Val-Ee9900'], password: 'p?sig=Pwd-Ff1212' }
            assert.strict.deepStrictEqual(getDiagSecrets(src, { queryValues: 'all' }), getDiagSecrets(src))
        })

    })

    describe(`minimum lengths and boundaries of userinfo and query values (R-DIAG-01規則4、28)`, function() {
        //detail: 密碼不設長度下限、單獨帳號至少3字元; reject: 帳:密各形與其base64、密碼與查詢值至少4字元
        let get = (u, opt) => getDiagSecrets({ urls: [u] }, opt)
        let all = (u) => get(u, { queryValues: 'all' })
        let both = (r, s) => [r.detail.includes(s), r.reject.includes(s)]

        //以下各案另取URL解析器拒收之寫法(埠超出範圍): 解析器之帳密欄位不可得, 只靠字面之帳密段
        let hosts = ['h.example', 'h.example:99999']

        it(`should list the password of a userinfo without a username (redis之:密)`, function() {
            for (let h of hosts) {
                let r = get(`redis://:pw12@${h}/0`)
                assert.strict.deepStrictEqual(both(r, 'pw12'), [true, true], h)
                assert.strict.deepStrictEqual(both(r, b64(':pw12')), [true, true], h)
            }
        })

        it(`should list a one-character password with its pair and base64 forms, but not reject the bare character`, function() {
            for (let h of hosts) {
                let r = get(`http://user1:p@${h}/`)
                assert.strict.deepStrictEqual(both(r, 'p'), [true, false], h)
                assert.strict.deepStrictEqual(both(r, 'user1:p'), [true, true], h)
                assert.strict.deepStrictEqual(both(r, b64('user1:p')), [true, true], h)
            }
        })

        it(`should reject a password from four characters on`, function() {
            for (let h of hosts) {
                assert.strict.deepStrictEqual(both(get(`http://user1:pw1@${h}/`), 'pw1'), [true, false], h)
                assert.strict.deepStrictEqual(both(get(`http://user1:pw12@${h}/`), 'pw12'), [true, true], h)
            }
        })

        it(`should list a lone username from three characters on, in detail only`, function() {
            for (let h of hosts) {
                assert.strict.deepStrictEqual(both(get(`http://abc:Pw1234@${h}/`), 'abc'), [true, false], h)
                assert.strict.deepStrictEqual(both(get(`http://ab:Pw1234@${h}/`), 'ab'), [false, false], h)
            }
        })

        it(`should derive the Basic auth base64 from the percent-decoded username and password`, function() {
            let r = get('http://user1:p%40ss@h.example/')
            assert.strict.deepStrictEqual(both(r, b64('user1:p@ss')), [true, true])
        })

        it(`should derive nothing from an empty userinfo`, function() {
            //帳號與密碼皆空: 無單獨帳號可列
            let r = get('http://:@h.example/')
            assert.strict.deepStrictEqual(both(r, '%3A'), [false, false])
        })

        it(`should derive no userinfo from a url without '@' even when it holds a tab`, function() {
            let r = get('http://h.example:8080/a\tb')
            assert.strict.deepStrictEqual(r.reject.includes('8080/a'), false)
        })

        it(`should not take a username with a dot as a sign of a reversed host:port@user:password`, function() {
            //反向筆誤之判定須帳密段本身形如主機:埠; 主機名稱不因此列為秘密
            assert.strict.deepStrictEqual(get('http://john.doe@h.example/').detail.includes('h.example'), false)
            assert.strict.deepStrictEqual(get('http://john.doe:S3cr3tPw@h.example/').detail.includes('h.example'), false)
        })

        it(`should list query values from three characters in detail and four in reject with 'all'`, function() {
            let r = all('https://h.example/a?a=xy&b=xyz&c=wxyz')
            assert.strict.deepStrictEqual(both(r, 'xy'), [false, false])
            assert.strict.deepStrictEqual(both(r, 'xyz'), [true, false])
            assert.strict.deepStrictEqual(both(r, 'wxyz'), [true, true])
        })

        it(`should take an item without '=' as a whole value with 'all'`, function() {
            assert.strict.deepStrictEqual(both(all('https://h.example/a?Abcd1234'), 'Abcd1234'), [true, true])
        })

        it(`should not take the fragment into a query value of a url the parser rejects with 'all'`, function() {
            //埠超出範圍, URL解析失敗, 只以原字面取值
            let r = all('http://h.example:99999/p?sig=Abcd1234#Frag9999')
            assert.strict.deepStrictEqual(both(r, 'Abcd1234'), [true, true])
        })

        it(`should list the form the URL parser serializes for a relative url with 'all'`, function() {
            assert.strict.deepStrictEqual(both(all('/dl/a?sig=é/Tail9'), '%C3%A9/Tail9'), [true, true])
        })

        it(`should add nothing for a url without a query string with 'all'`, function() {
            let u = 'https://h.example/dl;k=Abcd1234&Efgh5678'
            assert.strict.deepStrictEqual(all(u), get(u))
        })

        it(`should not read a live Proxy opt (不執行使用端程式)`, function() {
            let n = 0
            let opt = new Proxy({ queryValues: 'all' }, {
                getPrototypeOf(t) {
                    n++
                    return Reflect.getPrototypeOf(t)
                },
            })
            let r = get('https://h.example/a?sig=Zx81qLm9', opt)
            assert.strict.deepStrictEqual([n, r.reject.includes('Zx81qLm9')], [0, false])
        })

    })

    describe(`form encoding of URLSearchParams`, function() {
        //規則3: 變體含WHATWG表單編碼(new URLSearchParams([['', 值]]).toString().slice(1)): ~、!、(、)、單引號皆編碼, *不編碼, 空白為+

        let forms = {
            'abc.def~123(x)': 'abc.def%7E123%28x%29',
            'it\'s-a token': 'it%27s-a+token',
            'a!b c': 'a%21b+c',
            'k*9 ~z': 'k*9+%7Ez',
        }

        it(`a secret encoded by URLSearchParams is masked in a text, a url and an error value (values, password, query of a url)`, function() {
            for (let s of Object.keys(forms)) {
                let enc = new URLSearchParams([['q', s]]).toString().slice(2)
                assert.strict.deepStrictEqual(enc, forms[s]) //編碼形寫定, 不取自被測函數
                for (let src of [{ values: [s] }, { password: s }, { urls: [`https://h.example/a?token=${encodeURIComponent(s)}`] }]) {
                    let r = getDiagSecrets(src)
                    let lab = JSON.stringify([s, Object.keys(src)])
                    assert.strict.deepStrictEqual([r.detail.includes(enc), r.reject.includes(enc)], [true, true], lab)
                    for (let list of [r.detail, r.reject]) {
                        assert.strict.deepStrictEqual(maskDiagText(`GET /v?q=${enc}&n=1 failed`, list), 'GET /v?q=***&n=1 failed', lab)
                    }
                    let e = maskDiagErr(Object.assign(new Error('failed'), { config: { data: `q=${enc}` } }), r)
                    assert.strict.deepStrictEqual(e.config.data, 'q=***', lab)
                }
            }
        })

        it(`a secret without such characters gets no further item`, function() {
            for (let s of ['abcd1234', 'eyJhbGci.abc-_1', 'a b+c/d=', 'pw@x:y#z', '密碼Zz9']) {
                let r = getDiagSecrets({ values: [s] })
                let enc = new URLSearchParams([['', s]]).toString().slice(1)
                assert.strict.deepStrictEqual(enc, encodeURIComponent(s).replace(/%20/g, '+'), s)
                assert.strict.deepStrictEqual(r.detail.filter((x) => x === enc).length, 1, s)
            }
        })

    })

    diagSuite('getDiagSecrets')

})
