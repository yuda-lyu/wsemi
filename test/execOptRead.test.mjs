import assert from 'assert'
import getOptReader from '../src/getOptReader.mjs'
import execOptRead, { execOptDbg, execOptChk } from '../src/_execOptRead.mjs'
import execCli from '../src/execCli.mjs'


//execOptRead.test.mjs: src/_execOptRead.mjs(外部程序函數共用之opt讀取薄包裝, R-EXEC-OWNOPT-01)之單元測試
//  規格: 內部模組只包一層getOptReader之rd.status與rd.read(讀取之單一實作仍在getOptReader), 於不可讀時一律拋出固定訊息
//        'invalid opt: must be a readable object'(dspec V19、V20: 不含getter所拋之文字), 由各函數既有之try以其原有失敗形狀回報
//    execOptRead(rd, key): 該鍵之getter拋錯(取描述子或讀值失敗)時拋出; 未給、非一般物件之opt回undefined; 各鍵各自判定
//    execOptDbg(rd): debug不可讀、或debug為true而funLog不可讀時拋出; debug不為true時funLog不讀、不拋
//    execOptChk(rd): opt本身不可讀(已撤銷之Proxy、getPrototypeOf陷阱拋錯)時拋出, 其餘(未給、陣列、類別實例)不拋
//  各函數對這三個函數之接線與回報形狀由test/execOwnOpt.test.mjs與各函數之測試鎖定; 本檔鎖定模組本身之訊息與條件(mutcheck存活者之補案)


let MSG = 'invalid opt: must be a readable object'

//badGetter, 於o上設一個可列舉之自有存取器, 讀取時拋出含SECRET之錯誤(用以驗訊息不含getter所拋之文字)
let badGetter = (o, k) => {
    Object.defineProperty(o, k, {
        enumerable: true,
        configurable: true,
        get() {
            throw new Error('SECRET-getter')
        },
    })
    return o
}

//expectFixedMsg, 斷言fun拋出Error且訊息恰為固定訊息(不含getter所拋之文字)
let expectFixedMsg = (fun) => {
    let err = null
    try {
        fun()
    }
    catch (e) {
        err = e
    }
    assert.strict.deepStrictEqual(err instanceof Error, true)
    assert.strict.deepStrictEqual(err.message, MSG)
    assert.strict.deepStrictEqual(err.message.includes('SECRET'), false)
}

//revoked, 已撤銷之Proxy
let revoked = () => {
    let p = Proxy.revocable({}, {})
    p.revoke()
    return p.proxy
}


describe(`execOptRead(_execOptRead.mjs, R-EXEC-OWNOPT-01)`, function() {

    describe(`execOptRead`, function() {

        it(`should return the own value of a key and undefined for a key that is not given`, function() {
            let f = () => 1
            let rd = getOptReader('test execOptRead', { n: 12, f })
            assert.strict.deepStrictEqual(execOptRead(rd, 'n'), 12)
            assert.strict.deepStrictEqual(execOptRead(rd, 'f'), f)
            assert.strict.deepStrictEqual(execOptRead(rd, 'absent'), undefined)
        })

        it(`should throw the fixed message (without the text thrown by the getter) when the getter of the key throws`, function() {
            let rd = getOptReader('test execOptRead', badGetter({}, 'k'))
            expectFixedMsg(() => execOptRead(rd, 'k'))
        })

        it(`should judge each key by itself: an unreadable key does not make the other keys unreadable`, function() {
            let rd = getOptReader('test execOptRead', badGetter({ ok: 5 }, 'bad'))
            assert.strict.deepStrictEqual(execOptRead(rd, 'ok'), 5)
            expectFixedMsg(() => execOptRead(rd, 'bad'))
            assert.strict.deepStrictEqual(execOptRead(rd, 'ok'), 5)
        })

        it(`should return undefined (not throw) when opt is not given or not a plain object`, function() {
            class A {
                constructor() {
                    this.k = 1
                }
            }
            for (let opt of [undefined, null, 'str', 12, [1, 2], new A(), revoked()]) {
                let rd = getOptReader('test execOptRead', opt)
                assert.strict.deepStrictEqual(execOptRead(rd, 'k'), undefined)
            }
        })

    })

    describe(`execOptDbg`, function() {

        it(`should return { debug: false, funLog: null } when opt is not given or has neither`, function() {
            for (let opt of [undefined, {}, { other: 1 }]) {
                let rd = getOptReader('test execOptDbg', opt)
                assert.strict.deepStrictEqual(execOptDbg(rd), { debug: false, funLog: null })
            }
        })

        it(`should return debug and the funLog function when debug is true; funLog that is not a function is null`, function() {
            let funLog = () => {}
            assert.strict.deepStrictEqual(execOptDbg(getOptReader('test execOptDbg', { debug: true, funLog })), { debug: true, funLog })
            assert.strict.deepStrictEqual(execOptDbg(getOptReader('test execOptDbg', { debug: true, funLog: 'x' })), { debug: true, funLog: null })
        })

        it(`should throw the fixed message (without the text thrown by the getter) when the getter of opt.debug throws`, function() {
            let rd = getOptReader('test execOptDbg', badGetter({}, 'debug'))
            expectFixedMsg(() => execOptDbg(rd))
        })

        it(`should throw the fixed message when debug is true and the getter of opt.funLog throws`, function() {
            let o = badGetter({ debug: true }, 'funLog')
            let rd = getOptReader('test execOptDbg', o)
            expectFixedMsg(() => execOptDbg(rd))
        })

        it(`should not read funLog, and not throw, when debug is not true (funLog is read only when debug is true)`, function() {
            let reads = 0
            let o = { debug: false }
            Object.defineProperty(o, 'funLog', {
                enumerable: true,
                configurable: true,
                get() {
                    reads++
                    throw new Error('SECRET-getter')
                },
            })
            let rd = getOptReader('test execOptDbg', o)
            assert.strict.deepStrictEqual(execOptDbg(rd), { debug: false, funLog: null })
            assert.strict.deepStrictEqual(reads, 0)
        })

    })

    describe(`execCli對不可讀之opt.debug、opt.funLog之回報(修前同: 固定訊息之失敗結果, 未啟動子進程; 現行多failReason: 'params')`, function() {

        it(`should report params with the fixed message when the getter of opt.debug throws, and start nothing`, async function() {
            let r = await execCli(process.execPath, ['-e', 'process.stdout.write("RAN")'], badGetter({}, 'debug'))
            assert.strict.deepStrictEqual([r.ok, r.error, r.failReason], [false, MSG, 'params'])
            assert.strict.deepStrictEqual(r.stdout === undefined || !String(r.stdout).includes('RAN'), true)
        })

        it(`should report params with the fixed message when debug is true and the getter of opt.funLog throws`, async function() {
            let r = await execCli(process.execPath, ['-e', 'process.stdout.write("RAN")'], badGetter({ debug: true }, 'funLog'))
            assert.strict.deepStrictEqual([r.ok, r.error, r.failReason], [false, MSG, 'params'])
        })

        it(`should run normally when debug is not true and the getter of opt.funLog throws (funLog is not read)`, async function() {
            let r = await execCli(process.execPath, ['-e', 'process.stdout.write("RAN")'], badGetter({ debug: false }, 'funLog'))
            assert.strict.deepStrictEqual([r.ok, r.stdout], [true, 'RAN'])
        })

    })

    describe(`execOptChk`, function() {

        it(`should throw the fixed message when opt itself is unreadable (revoked Proxy, getPrototypeOf trap that throws)`, function() {
            expectFixedMsg(() => execOptChk(getOptReader('test execOptChk', revoked())))
            let px = new Proxy({}, {
                getPrototypeOf() {
                    throw new Error('SECRET-trap')
                },
            })
            expectFixedMsg(() => execOptChk(getOptReader('test execOptChk', px)))
        })

        it(`should not throw when opt is not given, is not a plain object, or is a plain object (even one with an unreadable key)`, function() {
            class A {
                constructor() {
                    this.k = 1
                }
            }
            for (let opt of [undefined, null, 'str', 12, [1, 2], new A(), {}, { k: 1 }, badGetter({}, 'k')]) {
                execOptChk(getOptReader('test execOptChk', opt))
            }
        })

    })

})
