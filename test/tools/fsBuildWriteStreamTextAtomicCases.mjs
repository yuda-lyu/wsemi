//fsBuildWriteStreamText之opt.atomic之案例(R-FS-WRITE-ATOMIC-STREAM-01), 供test/fsBuildWriteStreamTextAtomic.test.mjs執行: 以參數收被測函數, 每案為[案名, 函數({ dir, skip })], dir()建立並回傳該案專用之空資料夾
import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'


//out, Promise之結果: 'ok'或[訊息, 代碼]
let out = (pm) => pm.then(() => 'ok', (e) => [e.message, e.code])


//withFs, 執行f期間以patch取代內建fs之同名方法, 結束即還原
let withFs = async (patch, f) => {
    let ori = {}
    for (let k of Object.keys(patch)) {
        ori[k] = fs[k]
        fs[k] = patch[k]
    }
    try {
        return await f()
    }
    finally {
        Object.assign(fs, ori)
    }
}


let mkErr = (code) => Object.assign(new Error(`${code}: secret`), { code })


let ABORTED = ['aborted by destroy', 'ABORT_ERR']


//closeLate, 取代fs.createWriteStream: 檔名為name之串流於wait落定後才關閉檔案, 且關閉回報EIO(err為false者照常關閉); 其餘照常
let closeLate = (name, wait, err = true) => {
    let ori = fs.createWriteStream
    return {
        createWriteStream: (p, o) => !path.basename(p).startsWith(name)
            ? ori(p, o)
            : ori(p, {
                ...o,
                fs: {
                    open: fs.open,
                    write: fs.write,
                    close: (fd, cb) => {
                        wait.then(() => fs.close(fd, () => cb(err ? mkErr('EIO') : null)))
                    },
                },
            }),
    }
}


function casesOf({ fsBuildWriteStreamText }) {
    let cases = []
    let add = (name, fn) => cases.push([name, fn])
    let read = (fp) => fs.readFileSync(fp, 'utf8')
    let isTmp = (v) => /^t\.txt\.\d+-[0-9a-z]+-[0-9a-z]+\.tmp$/.test(v)

    //mk, 夾具: 含原檔t.txt(內容OLD)之資料夾
    let mk = (dir) => {
        let d = dir()
        let fp = path.join(d, 't.txt')
        fs.writeFileSync(fp, 'OLD')
        return { d, fp }
    }

    //begin, 建立並寫入一段, 等其寫出
    let begin = async (fp, opt = { atomic: true }) => {
        let w = fsBuildWriteStreamText(opt)
        let pm = w.create(fp)
        w.write('x'.repeat(100000)) //超過待寫上限, 故drain於全部寫出後才落定
        await w.drain()
        return { w, pm, r: out(pm) }
    }

    add(`should write to the target directly and offer only create, write, drain and end when opt.atomic is not given, undefined, null or false`, async ({ dir }) => {
        for (let args of [[], [{}], [{ atomic: undefined }], [{ atomic: null }], [{ atomic: false }]]) {
            let { d, fp } = mk(dir)
            let w = fsBuildWriteStreamText(...args)
            assert.deepStrictEqual(Object.keys(w), ['create', 'write', 'drain', 'end'])
            let pm = w.create(fp)
            w.write('x'.repeat(100000))
            await w.drain()
            assert.deepStrictEqual([fs.readdirSync(d), fs.statSync(fp).size], [['t.txt'], 100001])
            w.end()
            assert.strictEqual(await out(pm), 'ok')
        }
    })

    add(`opt.atomic true: should write to a temporary file in the same folder and replace the target only when the Promise of create resolves`, async ({ dir }) => {
        for (let isNew of [false, true]) {
            let { d, fp } = mk(dir)
            if (isNew) {
                fs.unlinkSync(fp)
            }
            let { w, pm } = await begin(fp)
            let names = fs.readdirSync(d)
            assert.deepStrictEqual([names.length, names.filter(isTmp).length, isNew ? fs.existsSync(fp) : read(fp)], isNew ? [1, 1, false] : [2, 1, 'OLD'])
            w.write('中文')
            w.end()
            assert.strictEqual(await pm, undefined)
            assert.deepStrictEqual([fs.readdirSync(d), read(fp)], [['t.txt'], 'x'.repeat(100000) + '\n中文\n'])
        }
    })

    add(`opt.atomic true: the Promise of end should resolve after the target is in place, and after the one of create`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let w = fsBuildWriteStreamText({ atomic: true })
        let order = []
        w.create(fp).then(() => order.push('create'))
        w.write('NEW')
        await w.end()
        order.push('end')
        assert.deepStrictEqual([order, read(fp), fs.readdirSync(d)], [['create', 'end'], 'NEW\n', ['t.txt']])
        await w.end() //重複呼叫不懸置
        await w.destroy() //已就位者不動作
        assert.deepStrictEqual([read(fp), fs.readdirSync(d)], ['NEW\n', ['t.txt']])
    })

    add(`should reject from create, without opening anything, when opt.atomic is given but invalid`, async ({ dir }) => {
        class A {
            constructor() {
                this.atomic = true
            }
        }
        let thrower = Object.defineProperty({}, 'atomic', {
            enumerable: true,
            get: () => {
                throw new Error('secret')
            },
        })
        let M = 'invalid opt.atomic: must be a boolean'
        for (let [opt, msg] of [...['true', '', 1, 0, NaN, {}, [], Object(true)].map((atomic) => [{ atomic }, M]), [thrower, M], [new A(), 'invalid opt: must be a readable object']]) {
            let { d, fp } = mk(dir)
            let w = fsBuildWriteStreamText(opt)
            let pm = w.create(fp)
            w.write('NEW')
            await w.drain()
            await w.end()
            await w.destroy()
            assert.deepStrictEqual([await out(pm), fs.readdirSync(d), read(fp)], [[msg, 'EINVAL'], ['t.txt'], 'OLD'])
        }
    })

    add(`should read opt.atomic once, when the function is called`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let n = 0
        let opt = Object.defineProperty({}, 'atomic', {
            enumerable: true,
            get: () => {
                n++
                return n === 1
            },
        })
        let { w, r } = await begin(fp, opt)
        assert.deepStrictEqual([n, read(fp)], [1, 'OLD'])
        w.end()
        assert.deepStrictEqual([await r, n, fs.readdirSync(d)], ['ok', 1, ['t.txt']])
    })

    add(`opt.atomic true: destroy should give up at any moment before the end: the target unchanged, no temporary file, create rejected with ABORT_ERR`, async ({ dir }) => {
        for (let isNew of [false, true]) {
            for (let when of ['sync', 'opened', 'pending', 'ended']) {
                let { d, fp } = mk(dir)
                if (isNew) {
                    fs.unlinkSync(fp)
                }
                let w = null
                let r = null
                if (when === 'sync') {
                    w = fsBuildWriteStreamText({ atomic: true })
                    r = out(w.create(fp))
                    w.write('NEW')
                }
                else {
                    ({ w, r } = await begin(fp))
                }
                let dr = null
                if (when === 'pending') {
                    w.write('y'.repeat(300000))
                    dr = w.drain()
                }
                if (when === 'ended') {
                    w.end()
                }
                await w.destroy()
                //S1: 落定當下暫存檔已清除, 原檔不變
                assert.deepStrictEqual([when, fs.readdirSync(d), isNew ? null : read(fp)], [when, isNew ? [] : ['t.txt'], isNew ? null : 'OLD'])
                assert.deepStrictEqual(await r, ['aborted by destroy', 'ABORT_ERR'])
                await dr
                assert.strictEqual(w.write('z'), true) //其後之呼叫不動作, 不拋錯, 不懸置
                await w.drain()
                await w.end()
                await w.destroy()
                assert.deepStrictEqual(fs.readdirSync(d), isNew ? [] : ['t.txt'])
            }
        }
        let pmNone = fsBuildWriteStreamText({ atomic: true }).destroy() //未create者直接落定
        assert.ok(pmNone instanceof Promise, 'destroy before create')
        await pmNone
    })

    add(`opt.atomic true: a failed write should leave the target unchanged and no temporary file, and the error should carry its code`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let ori = fs.createWriteStream
        let n = 0
        await withFs({
            createWriteStream: (p, o) => ori(p, {
                ...o,
                fs: {
                    open: fs.open,
                    close: fs.close,
                    write: (fd, buf, a, b, c, cb) => {
                        n++
                        return n === 1 ? fs.write(fd, buf, a, b, c, cb) : cb(mkErr('ENOSPC'))
                    },
                },
            }),
        }, async () => {
            let { w, r } = await begin(fp)
            w.write('more')
            let e = w.end()
            assert.deepStrictEqual(await r, ['operation failed (code ENOSPC)', 'ENOSPC'])
            await e
        })
        assert.deepStrictEqual([n, read(fp), fs.readdirSync(d)], [2, 'OLD', ['t.txt']])
    })

    add(`opt.atomic true: writing after end should reject and leave the target unchanged`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let { w, r } = await begin(fp)
        w.end()
        assert.strictEqual(w.write('late'), true)
        assert.deepStrictEqual([(await r)[1], read(fp), fs.readdirSync(d)], ['ERR_STREAM_WRITE_AFTER_END', 'OLD', ['t.txt']])
    })

    add(`opt.atomic true: should refuse a folder, a link or a target whose state can not be read before creating a temporary file`, async ({ dir }) => {
        let M = 'invalid fp: must be a file or not exist'
        let { d, fp } = mk(dir)
        let fd = path.join(d, 'f')
        fs.mkdirSync(fd)
        let lk = path.join(d, 'lk')
        fs.symlinkSync(fd, lk, 'junction')
        let opens = 0
        let ori = fs.createWriteStream
        await withFs({
            createWriteStream: (...a) => {
                opens++
                return ori(...a)
            },
        }, async () => {
            for (let [p, want] of [[fd, [M, 'EISDIR']], [lk, [M, 'EINVAL']]]) {
                let w = fsBuildWriteStreamText({ atomic: true })
                let pm = w.create(p)
                w.write('NEW')
                await w.end()
                assert.deepStrictEqual(await out(pm), want)
            }
            let lstat = fs.lstatSync
            await withFs({
                lstatSync: (p, ...a) => {
                    if (p === fp) {
                        throw mkErr('EIO')
                    }
                    return lstat(p, ...a)
                },
            }, async () => {
                assert.deepStrictEqual(await out(fsBuildWriteStreamText({ atomic: true }).create(fp)), ['operation failed (code EIO)', 'EIO'])
            })
        })
        assert.deepStrictEqual([opens, fs.readdirSync(d).sort(), fs.readdirSync(fd), read(fp)], [0, ['f', 'lk', 't.txt'], [], 'OLD'])
    })

    add(`opt.atomic true: should refuse a link to a file, which the default mode writes through`, async ({ dir, skip }) => {
        let { d, fp } = mk(dir)
        let lk = path.join(d, 'lk')
        try {
            fs.symlinkSync(fp, lk, 'file')
        }
        catch (err) {
            return skip() //Windows未開啟開發人員模式者不能建立檔案之符號連結
        }
        let w = fsBuildWriteStreamText({ atomic: true })
        let pm = w.create(lk)
        await w.end()
        assert.deepStrictEqual([await out(pm), read(fp), fs.readdirSync(d).sort()], [['invalid fp: must be a file or not exist', 'EINVAL'], 'OLD', ['lk', 't.txt']])
        let w2 = fsBuildWriteStreamText()
        let pm2 = w2.create(lk)
        w2.write('NEW')
        w2.end()
        assert.deepStrictEqual([await out(pm2), read(fp)], ['ok', 'NEW\n'])
    })

    add(`opt.atomic true: a target that stays in use should reject after 4 attempts, without having reported completion, and one released in time should succeed`, async ({ dir }) => {
        let rename = fs.renameSync
        for (let code of ['EBUSY', 'EPERM', 'EACCES']) {
            let { d, fp } = mk(dir)
            let n = 0
            await withFs({
                renameSync: () => {
                    n++
                    throw mkErr(code)
                },
            }, async () => {
                let { w, r } = await begin(fp)
                await w.end()
                assert.deepStrictEqual(await r, [`operation failed (code ${code})`, code])
            })
            assert.deepStrictEqual([n, read(fp), fs.readdirSync(d)], [4, 'OLD', ['t.txt']])
        }
        let { d, fp } = mk(dir)
        let held = true
        let m = 0
        await withFs({
            renameSync: (...a) => {
                m++
                if (held) {
                    setTimeout(() => { //等待期間事件迴圈可前進, 才得以解除
                        held = false
                    }, 0)
                    throw mkErr('EBUSY')
                }
                return rename(...a)
            },
        }, async () => {
            let w = fsBuildWriteStreamText({ atomic: true })
            let pm = w.create(fp)
            w.write('NEW')
            w.end()
            assert.strictEqual(await out(pm), 'ok')
        })
        assert.deepStrictEqual([m, read(fp), fs.readdirSync(d)], [2, 'NEW\n', ['t.txt']])
    })

    add(`opt.atomic true: a read-only target should keep the result of a rename on this platform (refused on Windows), with no temporary file left`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        fs.chmodSync(fp, 0o444)
        let w = fsBuildWriteStreamText({ atomic: true })
        let pm = w.create(fp)
        w.write('NEW')
        w.end()
        let r = await out(pm)
        let got = [r, read(fp), fs.readdirSync(d)]
        fs.chmodSync(fp, 0o666)
        assert.deepStrictEqual(got, process.platform === 'win32' ? [['operation failed (code EPERM)', 'EPERM'], 'OLD', ['t.txt']] : ['ok', 'NEW\n', ['t.txt']])
    })

    add(`opt.atomic true: a target that became a folder after create should be refused with the same message and left as it is`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let { w, r } = await begin(fp)
        fs.unlinkSync(fp)
        fs.mkdirSync(fp)
        fs.writeFileSync(path.join(fp, 'a.txt'), 'A')
        await w.end()
        assert.deepStrictEqual([await r, fs.readdirSync(d), fs.readdirSync(fp)], [['invalid fp: must be a file or not exist', 'EISDIR'], ['t.txt'], ['a.txt']])
    })

    add(`opt.atomic true: when deleting the temporary file has to be tried again, create should reject only after it is gone`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let { w, pm } = await begin(fp)
        let ori = fs.unlinkSync
        let n = 0
        let got = null
        await withFs({
            unlinkSync: (p) => {
                n++
                if (n === 1) {
                    throw mkErr('EBUSY')
                }
                return ori(p)
            },
        }, async () => {
            let r = pm.catch((e) => {
                got = [e.message, e.code, fs.readdirSync(d)] //落定當下之內容
            })
            await w.destroy()
            await r
        })
        assert.deepStrictEqual([n, got, read(fp)], [2, [...ABORTED, ['t.txt']], 'OLD'])
    })

    add(`opt.atomic true: a temporary file that was replaced by another one should be neither put in place nor deleted`, async ({ dir }) => {
        let { fp } = mk(dir)
        let ori = fs.createWriteStream
        let tmp = ''
        await withFs({
            createWriteStream: (p, o) => {
                let s = ori(p, o)
                tmp = p
                s.on('close', () => { //先於被測函數之監聽: 關閉後就位前被換掉
                    fs.renameSync(p, p + '.moved')
                    fs.writeFileSync(p, 'FOREIGN')
                })
                return s
            },
        }, async () => {
            let w = fsBuildWriteStreamText({ atomic: true })
            let pm = w.create(fp)
            w.write('NEW')
            await w.end()
            assert.deepStrictEqual(await out(pm), ['not committed: the temporary file was replaced by another entry', 'E_REPLACED'])
        })
        assert.deepStrictEqual([read(fp), read(tmp)], ['OLD', 'FOREIGN'])
    })

    add(`opt.atomic true: an entry that already has the temporary name should be neither written nor deleted`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let ori = fs.createWriteStream
        let tmp = ''
        await withFs({
            createWriteStream: (p, o) => {
                tmp = p
                fs.writeFileSync(p, 'FOREIGN')
                return ori(p, o)
            },
        }, async () => {
            for (let give of ['end', 'destroy']) {
                let w = fsBuildWriteStreamText({ atomic: true })
                let pm = w.create(fp)
                w.write('NEW')
                await w[give]()
                //S3: 開檔失敗前已呼叫destroy()者以放棄回報
                assert.deepStrictEqual([give, await out(pm), read(tmp)], [give, give === 'end' ? ['operation failed (code EEXIST)', 'EEXIST'] : ABORTED, 'FOREIGN'])
            }
        })
        assert.deepStrictEqual([read(fp), fs.readdirSync(d).length], ['OLD', 3])
    })

    add(`opt.atomic true: should not create the parent folder, and should give the same errors for invalid paths as the default mode`, async ({ dir }) => {
        let { d } = mk(dir)
        let w = fsBuildWriteStreamText({ atomic: true })
        let pm = w.create(path.join(d, 'no', 't.txt'))
        await w.end()
        assert.deepStrictEqual([await out(pm), fs.readdirSync(d)], [['operation failed (code ENOENT)', 'ENOENT'], ['t.txt']])
        let n = 0
        for (let p of ['', null, 1, 'a\0b', '/', 'C:', '.', '..', d + '/', 'a\ud800']) {
            let r1 = await out(fsBuildWriteStreamText().create(p))
            let r2 = await out(fsBuildWriteStreamText({ atomic: true }).create(p))
            assert.deepStrictEqual([r2, r2[1]], [r1, 'EINVAL'])
            n++
        }
        assert.strictEqual(n, 10)
        //S2: 管道不能以改名取代
        assert.deepStrictEqual(await out(fsBuildWriteStreamText({ atomic: true }).create('\\\\.\\pipe\\wsemi-none')), ['invalid fp: must be a file path', 'EINVAL'])
    })

    add(`opt.atomic true: should put the file in place under the working directory at the time of create (R-FS-CWD-01)`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let d2 = dir()
        let cwd = process.cwd()
        process.chdir(d)
        let r = null
        try {
            let w = fsBuildWriteStreamText({ atomic: true })
            let pm = w.create('t.txt')
            process.chdir(d2)
            w.write('NEW')
            w.end()
            r = await out(pm)
        }
        finally {
            process.chdir(cwd)
        }
        assert.deepStrictEqual([r, read(fp), fs.readdirSync(d), fs.readdirSync(d2)], ['ok', 'NEW\n', ['t.txt'], []])
    })

    add(`opt.atomic true: create may be called again on the same object, and two writers of one target should both complete with one whole content`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let w = fsBuildWriteStreamText({ atomic: true })
        for (let c of ['A', 'B']) {
            let pm = w.create(fp)
            w.write(c)
            w.end()
            assert.deepStrictEqual([await out(pm), read(fp)], ['ok', c + '\n'])
        }
        let rs = await Promise.all(['C', 'D'].map((c) => {
            let u = fsBuildWriteStreamText({ atomic: true })
            let pm = u.create(fp)
            u.write(c.repeat(1000))
            u.end()
            return out(pm)
        }))
        let t = read(fp)
        assert.deepStrictEqual([rs, t === 'C'.repeat(1000) + '\n' || t === 'D'.repeat(1000) + '\n', fs.readdirSync(d)], [['ok', 'ok'], true, ['t.txt']])
    })

    add(`opt.atomic true: should keep the permission bits of the replaced file, regardless of umask (R-FS-ATOMIC-05; not on Windows)`, async ({ dir, skip }) => {
        if (process.platform === 'win32') {
            return skip()
        }
        for (let mode of [0o600, 0o666, 0o755]) {
            let { fp } = mk(dir)
            fs.chmodSync(fp, mode)
            let ori = fs.createWriteStream
            let made = []
            let r = await withFs({
                createWriteStream: (p, o) => {
                    made.push(o.mode)
                    return ori(p, o)
                },
            }, () => {
                let w = fsBuildWriteStreamText({ atomic: true })
                let pm = w.create(fp)
                w.write('NEW')
                w.end()
                return out(pm)
            })
            assert.deepStrictEqual([r, fs.statSync(fp).mode & 0o777], ['ok', mode])
            assert.deepStrictEqual(made, [mode]) //建立時即帶此權限, 不先以預設之較寬權限建立再收窄
        }
    })

    add(`opt.atomic true: create called again before an unawaited destroy or a failed open has settled should lose nothing, and each Promise should tell its own result`, async ({ dir }) => {
        for (let how of ['destroy', 'open']) {
            let { d, fp } = mk(dir)
            let fp2 = path.join(d, 'b.txt')
            let w = fsBuildWriteStreamText({ atomic: true })
            let r1 = out(w.create(how === 'destroy' ? fp : path.join(d, 'none', 'a.txt')))
            let pmd = how === 'destroy' ? w.destroy() : null
            let r2 = out(w.create(fp2))
            w.write('b1')
            let e1 = await r1 //前一次之失敗此時已確定
            w.write('b2')
            w.end()
            assert.deepStrictEqual([how, e1[1], await r2, read(fp2), read(fp)], [how, how === 'destroy' ? 'ABORT_ERR' : 'ENOENT', 'ok', 'b1\nb2\n', 'OLD'])
            await pmd
            assert.deepStrictEqual(fs.readdirSync(d), ['b.txt', 't.txt'])
        }
    })

    add(`opt.atomic true: an earlier file that can not be put in place should not affect the next one written by the same object`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let fp2 = path.join(d, 'b.txt')
        let { w, r } = await begin(fp)
        let rename = fs.renameSync
        await withFs({
            renameSync: (a, b) => {
                if (path.basename(b) === 't.txt') {
                    throw mkErr('EIO')
                }
                return rename(a, b)
            },
        }, async () => {
            w.end()
            let r2 = out(w.create(fp2))
            w.write('b1')
            let e1 = await r
            w.write('b2')
            w.end()
            assert.deepStrictEqual([e1[1], await r2], ['EIO', 'ok'])
        })
        assert.deepStrictEqual([read(fp), read(fp2), fs.readdirSync(d)], ['OLD', 'b1\nb2\n', ['b.txt', 't.txt']])
    })

    add(`opt.atomic true: destroy called while the finished file is being closed should still give up`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let { w, r } = await begin(fp)
        let close = fs.close
        let pmd = null
        await withFs({
            close: (fd, cb) => {
                pmd = w.destroy() //內容已寫完, 檔案尚未關閉, 未開始就位
                return close(fd, cb)
            },
        }, async () => {
            w.end()
            assert.deepStrictEqual(await r, ['aborted by destroy', 'ABORT_ERR'])
        })
        assert.ok(pmd !== null) //前提: 於關閉中呼叫
        await pmd
        assert.deepStrictEqual([read(fp), fs.readdirSync(d)], ['OLD', ['t.txt']])
    })

    add(`create called again before the earlier one has settled: a later failure of the earlier file should lose nothing of the next one, in both modes`, async ({ dir }) => {
        for (let atomic of [false, true]) {
            //S4: 前一次開檔失敗而未等其落定
            {
                let { d, fp } = mk(dir)
                let w = fsBuildWriteStreamText({ atomic })
                let r1 = out(w.create(path.join(d, 'none', 'a.txt')))
                let r2 = out(w.create(fp))
                w.write('b1')
                let e1 = await r1 //前一次之失敗此時已確定
                assert.strictEqual(w.write('b2'), true)
                w.end()
                assert.deepStrictEqual([atomic, e1, await r2, read(fp)], [atomic, ['operation failed (code ENOENT)', 'ENOENT'], 'ok', 'b1\nb2\n'])
            }
            //S5: 連續三次, 第二次失敗而第三次成功
            {
                let { d } = mk(dir)
                let fps = ['a.txt', path.join('none', 'b.txt'), 'c.txt'].map((v) => path.join(d, v))
                let w = fsBuildWriteStreamText({ atomic })
                let rs = []
                for (let k of [0, 1, 2]) {
                    rs.push(out(w.create(fps[k])))
                    w.write(`${k}a`)
                    if (k < 2) {
                        w.end()
                    }
                }
                let e2 = await rs[1]
                w.write('2b')
                w.end()
                assert.deepStrictEqual([atomic, await rs[0], e2[1], await rs[2], read(fps[0]), read(fps[2])], [atomic, 'ok', 'ENOENT', 'ok', '0a\n', '2a\n2b\n'])
                assert.deepStrictEqual(fs.readdirSync(d), ['a.txt', 'c.txt', 't.txt'])
            }
        }
    })

    add(`create called again after end but before the earlier file is closed: the earlier Promise should settle only when its own file is closed, and tell a failed close, in both modes`, async ({ dir }) => {
        for (let atomic of [false, true]) {
            for (let err of [false, true]) {
                for (let next of ['valid', 'invalid']) {
                    let { d, fp } = mk(dir)
                    let fp2 = path.join(d, 'b.txt')
                    let open = null
                    let wait = new Promise((resolve) => {
                        open = resolve
                    })
                    let bSettled = false
                    await withFs(closeLate('t.txt', wait, err), async () => {
                        let w = fsBuildWriteStreamText({ atomic })
                        let r1 = out(w.create(fp)).then((v) => {
                            bSettled = true
                            return v
                        })
                        w.write('NEW')
                        let e1 = w.end()
                        let r2 = out(w.create(next === 'valid' ? fp2 : ''))
                        w.write('b')
                        await w.end()
                        assert.deepStrictEqual(await r2, next === 'valid' ? 'ok' : ['invalid fp: must be a non-empty string', 'EINVAL'])
                        for (let k = 0; k < 20; k++) { //S6: 後一次已完成, 前一次之檔案尚未關閉者不得落定或就位
                            await new Promise((resolve) => setImmediate(resolve))
                        }
                        let tag = [atomic, err, next]
                        assert.deepStrictEqual([...tag, bSettled, atomic ? read(fp) : null], [...tag, false, atomic ? 'OLD' : null])
                        open()
                        assert.deepStrictEqual([...tag, await r1], [...tag, err ? ['operation failed (code EIO)', 'EIO'] : 'ok'])
                        await e1
                        assert.deepStrictEqual([...tag, read(fp), next === 'valid' ? read(fp2) : null], [...tag, atomic && err ? 'OLD' : 'NEW\n', next === 'valid' ? 'b\n' : null])
                        assert.deepStrictEqual(fs.readdirSync(d), next === 'valid' ? ['b.txt', 't.txt'] : ['t.txt'])
                    })
                }
            }
        }
    })

    add(`opt.atomic true: destroy called before the target is in place should always reject with ABORT_ERR, whatever fails before or after it`, async ({ dir }) => {
        //S7: 呼叫後才開檔失敗
        let { d, fp } = mk(dir)
        let w = null
        for (let p of [path.join(d, 'none', 'a.txt'), fp]) {
            let ori = fs.createWriteStream
            await withFs({
                createWriteStream: (a, o) => ori(p === fp ? path.join(d, 'none', 'x') : a, o),
            }, async () => {
                w = fsBuildWriteStreamText({ atomic: true })
                let r = out(w.create(p))
                w.write('NEW')
                await w.destroy()
                assert.deepStrictEqual([await r, w.write('x'), read(fp), fs.readdirSync(d)], [ABORTED, true, 'OLD', ['t.txt']])
            })
        }
        //S8: 寫入已失敗而檔案正在關閉時呼叫(串流於關閉後才派發error)
        let ori = fs.createWriteStream
        let pmd = null
        let codes = []
        await withFs({
            createWriteStream: (p, o) => {
                let s = ori(p, {
                    ...o,
                    fs: {
                        open: fs.open,
                        write: (fd, buf, a, b, c, cb) => cb(mkErr('ENOSPC')),
                        close: (fd, cb) => {
                            pmd = w.destroy()
                            fs.close(fd, cb)
                        },
                    },
                })
                s.on('error', (e) => codes.push(e.code))
                return s
            },
        }, async () => {
            w = fsBuildWriteStreamText({ atomic: true })
            let r = out(w.create(fp))
            w.write('NEW')
            assert.deepStrictEqual([await r, codes, read(fp), fs.readdirSync(d)], [ABORTED, ['ENOSPC'], 'OLD', ['t.txt']])
            await pmd
        })
    })

    add(`opt.atomic true: destroy called many times should add no more listeners than once, and all its Promises should resolve`, async ({ dir }) => {
        let { d, fp } = mk(dir)
        let ori = fs.createWriteStream
        let st = null
        await withFs({
            createWriteStream: (...a) => {
                st = ori(...a)
                return st
            },
        }, async () => {
            let cnt = () => st.eventNames().map((k) => `${String(k)} ${st.listenerCount(k)}`).sort()
            let w = fsBuildWriteStreamText({ atomic: true })
            let r = out(w.create(fp))
            let pms = [w.destroy()]
            let c1 = cnt()
            for (let k = 0; k < 12; k++) {
                pms.push(w.destroy())
            }
            assert.deepStrictEqual(cnt(), c1)
            await Promise.all(pms)
            assert.deepStrictEqual([await r, read(fp), fs.readdirSync(d)], [ABORTED, 'OLD', ['t.txt']])
        })
    })

    return cases
}


export default casesOf
