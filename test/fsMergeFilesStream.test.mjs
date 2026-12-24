import fs from 'fs'
import path from 'path'
import assert from 'assert'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'


//fsMergeFilesCore之背壓: 以write之回傳值與其回呼判斷, 不依賴寫入流之drain事件與once(注入之寫入流所需成員見其JSDoc之opt.fs)
//  寫入流以替身實作: 只有on、write、end、destroy四個成員, 內容於end時寫入實體檔; end與destroy之後發出close(R-FS-STREAM-DONE-01)
describe(`fsMergeFilesCore with an injected write stream`, function() {

    this.timeout(20000)

    let fdt = path.resolve('./test/_tmp/fsMergeFilesStream')
    let fp = (...n) => path.join(fdt, ...n)
    let unhandled = []
    let onUnhandled = (err) => unhandled.push(err)

    before(function() {
        process.on('unhandledRejection', onUnhandled)
    })

    beforeEach(function() {
        unhandled = []
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
    })

    after(function() {
        process.off('unhandledRejection', onUnhandled)
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    //settle, 於5秒內須完成, 否則視為懸置
    let settle = (pm) => {
        let t
        return Promise.race([
            pm.then((v) => ({ state: 'resolve', v }), (e) => ({ state: 'reject', e })),
            new Promise((resolve) => {
                t = setTimeout(() => resolve({ state: 'hang' }), 5000)
            }),
        ]).finally(() => clearTimeout(t))
    }

    let tick = () => new Promise((resolve) => setImmediate(resolve))

    //putParts, 建立2個切片(第1片大於讀取流一次讀取之64KB, 必有多塊), 回傳切片路徑與合併後應有之內容
    let putParts = () => {
        let cs = ['1'.repeat(150000), '2'.repeat(1000)]
        cs.forEach((c, i) => fs.writeFileSync(fp(`p${i}`), c))
        return { fps: [fp('p0'), fp('p1')], c: cs.join('') }
    }

    //mkWs, 寫入流之替身; ret為write之回傳值, onWrite於write內(回傳前)執行, failAt為第幾次write發出error(由1起算), 其回呼不觸發
    let mkWs = (fpOut, { ret, onWrite = () => {}, failAt = 0 } = {}) => {
        let hs = {}
        let bufs = []
        let st = { nWrite: 0, pending: 0, maxPending: 0, destroyed: 0 }
        let emit = (ev, ...args) => (hs[ev] || []).forEach((h) => h(...args))
        let closed = false
        let close = () => setImmediate(() => {
            if (!closed) {
                closed = true
                emit('close')
            }
        })
        let ws = {
            on(ev, h) {
                hs[ev] = [...(hs[ev] || []), h]
                return ws
            },
            write(chunk, cb) {
                st.nWrite++
                if (failAt === st.nWrite) {
                    setImmediate(() => emit('error', new Error('disk is gone')))
                    return ret
                }
                bufs.push(Buffer.from(chunk))
                st.pending++
                st.maxPending = Math.max(st.maxPending, st.pending)
                setImmediate(() => setImmediate(() => {
                    st.pending--
                    cb()
                }))
                onWrite(emit)
                return ret
            },
            end() {
                setImmediate(() => {
                    fs.writeFileSync(fpOut, Buffer.concat(bufs))
                    emit('finish')
                    close()
                })
            },
            destroy() {
                st.destroyed++
                close()
            },
        }
        return { ws, st }
    }

    let forms = [
        ['without once, write gives false and drain is never emitted', { ret: false }],
        ['drain is emitted synchronously inside write', { ret: false, onWrite: (emit) => emit('drain') }],
        ['write gives undefined', { ret: undefined }],
        ['write gives a Promise', { ret: Promise.resolve(true) }],
        ['write gives 1', { ret: 1 }],
    ]
    for (let [lab, o] of forms) {
        it(`${lab}: merges, one chunk at a time, and removes the parts`, async function() {
            let { fps, c } = putParts()
            let { ws, st } = mkWs(fp('out'), o)
            if (o.onWrite) {
                ws.once = ws.on //有once者, 於write回傳後才掛之監聽收不到已發出之drain
            }
            let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: { ...fs, createWriteStream: () => ws } }))
            assert.strict.deepStrictEqual(r, { state: 'resolve', v: { filename: 'out', path: fp('out') } })
            assert.strict.ok(fs.readFileSync(fp('out'), 'utf8') === c)
            assert.strict.deepStrictEqual(fs.readdirSync(fdt), ['out'])
            assert.strict.ok(st.nWrite >= 4)
            assert.strict.strictEqual(st.maxPending, 1) //背壓: 前一塊寫完才讀寫下一塊
        })
    }

    it(`write gives true (no backpressure): the next chunk is written without waiting for the callback`, async function() {
        let { fps, c } = putParts()
        let cbs = []
        let { ws, st } = mkWs(fp('out'), { ret: true })
        let write = ws.write
        //第1片之前2塊: 回呼扣住, 至第3塊已寫入才放行; 若逐塊等待回呼, 第2塊不會到達而懸置
        ws.write = (chunk, cb) => {
            let r = write(chunk, (err) => {
                cbs.push(() => cb(err))
                if (st.nWrite >= 3) {
                    cbs.splice(0).forEach((f) => f())
                }
            })
            return r
        }
        let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: { ...fs, createWriteStream: () => ws } }))
        assert.strict.strictEqual(r.state, 'resolve')
        assert.strict.ok(fs.readFileSync(fp('out'), 'utf8') === c)
    })

    //寫入途中出錯而該塊之回呼不觸發: 等待中之背壓須因error而結束
    for (let failAt of [2, 4]) {
        it(`the write stream emits error at write ${failAt} and never calls the callback back: rejects with the message, keeps the part being merged`, async function() {
            let { fps } = putParts()
            let { ws, st } = mkWs(fp('out'), { ret: false, failAt })
            let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: { ...fs, createWriteStream: () => ws } }))
            await tick()
            assert.strict.deepStrictEqual(r, { state: 'reject', e: 'disk is gone' })
            assert.strict.deepStrictEqual(fs.readdirSync(fdt), failAt === 2 ? ['p0', 'p1'] : ['p1'])
            assert.strict.ok(st.destroyed >= 1)
            assert.strict.deepStrictEqual(unhandled, [])
        })
    }

    //任一塊失敗皆不得當成功: 不論write之回傳值(有無背壓)、以何種方式回報(回呼帶錯誤、write拋錯、只發出error)、為中間塊或本片之末塊
    //  第1片為3塊(64KB、64KB、其餘), 第2片為1塊, 故第1、3、4次write依序為中間塊、第1片之末塊、第2片之末塊
    let ways = [
        ['gives an error to the callback', (emit, cb, e) => setImmediate(() => cb(e))],
        ['throws', (emit, cb, e) => {
            throw e
        }],
        ['emits error and never calls the callback', (emit, cb, e) => setImmediate(() => emit('error', e))],
    ]
    for (let [lab, fail] of ways) {
        for (let ret of [true, false, undefined]) {
            for (let at of [1, 3, 4]) {
                it(`write ${at} ${lab} while write gives ${ret}: rejects with the message, keeps the part being merged`, async function() {
                    let { fps } = putParts()
                    let { ws, st } = mkWs(fp('out'), { ret })
                    let emits = []
                    let on = ws.on
                    ws.on = (ev, h) => {
                        if (ev === 'error') {
                            emits.push(h)
                        }
                        return on(ev, h)
                    }
                    let write = ws.write
                    let n = 0
                    ws.write = (chunk, cb) => {
                        n++
                        if (n === at) {
                            fail((ev, e) => emits.forEach((h) => h(e)), cb, new Error('disk is gone'))
                            return ret
                        }
                        return write(chunk, cb)
                    }
                    let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: { ...fs, createWriteStream: () => ws } }))
                    await tick()
                    assert.strict.deepStrictEqual(r, { state: 'reject', e: 'disk is gone' })
                    assert.strict.deepStrictEqual(fs.readdirSync(fdt), at === 4 ? ['p1'] : ['p0', 'p1'])
                    assert.strict.ok(st.destroyed >= 1)
                    assert.strict.deepStrictEqual(unhandled, [])
                })
            }
        }
    }

    //第1片之末塊(第3次write)寫入後扣住其回呼: 切片須留至回呼成功, 期間亦不得開始下一片
    for (let bErr of [false, true]) {
        it(`the last write of a part is answered late with ${bErr ? 'an error' : 'success'}: the part is not removed and the next one is not started before that`, async function() {
            let { fps, c } = putParts()
            let { ws, st } = mkWs(fp('out'), { ret: true })
            let seen = null
            let write = ws.write
            ws.write = (chunk, cb) => {
                if (st.nWrite !== 2) {
                    return write(chunk, cb)
                }
                return write(chunk, () => setTimeout(() => {
                    seen = [fs.readdirSync(fdt), st.nWrite]
                    cb(bErr ? new Error('disk is gone') : undefined)
                }, 150))
            }
            let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: { ...fs, createWriteStream: () => ws } }))
            await tick()
            assert.strict.deepStrictEqual(seen, [['p0', 'p1'], 3])
            assert.strict.deepStrictEqual(r, bErr ? { state: 'reject', e: 'disk is gone' } : { state: 'resolve', v: { filename: 'out', path: fp('out') } })
            assert.strict.deepStrictEqual(fs.readdirSync(fdt), bErr ? ['p0', 'p1'] : ['out'])
            assert.strict.ok(bErr || fs.readFileSync(fp('out'), 'utf8') === c)
            assert.strict.deepStrictEqual(unhandled, [])
        })
    }

    it(`an earlier write fails after the last one was handed over, and the last one is never answered: rejects with the message, does not hang`, async function() {
        let { fps } = putParts()
        let { ws, st } = mkWs(fp('out'), { ret: true })
        let cb2 = null
        ws.write = (chunk, cb) => {
            st.nWrite++
            if (st.nWrite === 1) {
                setImmediate(() => cb())
            }
            else if (st.nWrite === 2) {
                cb2 = cb
            }
            else {
                setTimeout(() => cb2(new Error('disk is gone')), 50) //此時本片已讀畢, 只剩等待末塊; 末塊之回呼不觸發, 亦不發出error
            }
            return true
        }
        let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: { ...fs, createWriteStream: () => ws } }))
        await tick()
        assert.strict.deepStrictEqual(r, { state: 'reject', e: 'disk is gone' })
        assert.strict.deepStrictEqual([fs.readdirSync(fdt), st.nWrite], [['p0', 'p1'], 3])
        assert.strict.deepStrictEqual(unhandled, [])
    })

    it(`the callback of the first write gives an error: no more chunks are written after that`, async function() {
        fs.writeFileSync(fp('p0'), '1'.repeat(64 * 1024 * 40)) //40塊
        let { ws } = mkWs(fp('out'), { ret: true })
        let write = ws.write
        let n = 0
        ws.write = (chunk, cb) => {
            n++
            return n === 1 ? (setImmediate(() => cb(new Error('disk is gone'))), true) : write(chunk, cb)
        }
        let r = await settle(fsMergeFilesCore([fp('p0')], fp('out'), { fs: { ...fs, createWriteStream: () => ws } }))
        await tick()
        assert.strict.deepStrictEqual(r, { state: 'reject', e: 'disk is gone' })
        assert.strict.ok(n < 20, String(n)) //已讀入者可能多寫數塊, 不得寫完全部
        assert.strict.deepStrictEqual(fs.readdirSync(fdt), ['p0'])
        assert.strict.deepStrictEqual(unhandled, [])
    })

    //較早之塊於本片末塊成功之後才失敗(回呼不依序), 且寫入流不發出error: 須等到全部回呼, 不得先刪切片
    for (let [lab, ns, nBad, nLast] of [['the first part', [0, 1], 2, 3], ['the last part', [1, 0], 3, 4]]) {
        it(`an earlier write of ${lab} fails after the last one succeeded: rejects with the message, keeps the part being merged`, async function() {
            let { fps } = putParts()
            let { ws, st } = mkWs(fp('out'), { ret: true })
            let write = ws.write
            let n = 0
            let cbBad = null
            let seen = null
            ws.write = (chunk, cb) => {
                n++
                if (n === nBad) {
                    cbBad = cb
                    return true
                }
                if (n === nLast) {
                    return write(chunk, () => {
                        cb()
                        setTimeout(() => {
                            seen = [ns.map((i) => fs.existsSync(fps[i])), n]
                            cbBad(new Error('disk is gone'))
                        }, 100)
                    })
                }
                return write(chunk, cb)
            }
            let r = await settle(fsMergeFilesCore(ns.map((i) => fps[i]), fp('out'), { fs: { ...fs, createWriteStream: () => ws } }))
            await new Promise((resolve) => setTimeout(resolve, 150))
            let exists = [ns[0] === 0, true] //第1片合併中者兩片皆在; 第2片合併中者第1片已併入而刪除
            assert.strict.deepStrictEqual(seen, [exists, nLast])
            assert.strict.deepStrictEqual(r, { state: 'reject', e: 'disk is gone' })
            assert.strict.deepStrictEqual(ns.map((i) => fs.existsSync(fps[i])), exists)
            assert.strict.ok(st.destroyed >= 1)
            assert.strict.deepStrictEqual(unhandled, [])
        })
    }

    //mkNodeWs, Node之寫入流而縮小緩衝(每塊皆須等待), funWrite改寫其_write
    let mkNodeWs = (funWrite) => {
        let st = { ws: null, n: 0, nDrain: 0 }
        let createWriteStream = (p) => {
            let ws = fs.createWriteStream(p, { highWaterMark: 1024 })
            let _write = ws._write.bind(ws)
            ws._write = (chunk, enc, cb) => {
                st.n++
                funWrite(st.n, () => _write(chunk, enc, cb), cb)
            }
            st.ws = ws
            return ws
        }
        return { fsx: { ...fs, createWriteStream }, st }
    }

    it(`a Node.js write stream that fails while waiting for the backpressure: rejects with the message, keeps the parts, leaves no drain listener`, async function() {
        let { fps } = putParts()
        let { fsx, st } = mkNodeWs((n, go, cb) => (n === 2 ? setImmediate(() => cb(new Error('disk is gone'))) : go()))
        let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: fsx }))
        await tick()
        assert.strict.deepStrictEqual(r, { state: 'reject', e: 'disk is gone' })
        assert.strict.deepStrictEqual(fps.map((f) => fs.existsSync(f)), [true, true])
        assert.strict.strictEqual(st.ws.listenerCount('drain'), 0)
        assert.strict.deepStrictEqual(unhandled, [])
    })

    it(`a Node.js write stream destroyed with an error between two writes: rejects with that message, not with the one of writing to a destroyed stream`, async function() {
        let { fps } = putParts()
        let n = 0
        let codes = []
        let createWriteStream = (p) => {
            let ws = fs.createWriteStream(p)
            let write = ws.write.bind(ws)
            ws.write = (chunk, cb) => {
                n++
                if (n === 2) {
                    ws.destroy(new Error('stopped by the user'))
                }
                return write(chunk, (err) => {
                    codes.push(err ? err.code : '')
                    cb(err)
                })
            }
            return ws
        }
        let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: { ...fs, createWriteStream } }))
        await new Promise((resolve) => setTimeout(resolve, 100))
        assert.strict.ok(codes.includes('ERR_STREAM_DESTROYED'), String(codes)) //前提: 該次write之回呼得此錯誤
        assert.strict.deepStrictEqual(r, { state: 'reject', e: 'stopped by the user' })
        assert.strict.deepStrictEqual(fps.map((f) => fs.existsSync(f)), [true, true])
        assert.strict.deepStrictEqual(unhandled, [])
    })

    it(`a slow Node.js write stream: merges and removes the parts`, async function() {
        let { fps, c } = putParts()
        let { fsx, st } = mkNodeWs((n, go) => setTimeout(go, 5))
        let r = await settle(fsMergeFilesCore(fps, fp('out'), { fs: fsx }))
        assert.strict.strictEqual(r.state, 'resolve')
        assert.strict.ok(fs.readFileSync(fp('out'), 'utf8') === c)
        assert.strict.deepStrictEqual(fs.readdirSync(fdt), ['out'])
        assert.strict.strictEqual(st.ws.listenerCount('drain'), 0)
    })

})
