//memFsKit.mjs: 可讀寫之記憶體fs(供注入fs之測試共用, 不帶.test., 不被runner抓取)
//  純JS: 不匯入任何Node內建模組, 不用Buffer與process, 可於封鎖內建模組且沒有Node全域變數之環境使用; 路徑以'/'分隔, path取自blobFsKit之blobPath
//  錯誤形狀與可觀察之行為同Node(ENOENT、EEXIST、EISDIR、ENOTDIR、ENOTEMPTY), 只實作fs*Core寫入類所需之方法; 沒有符號連結與硬連結
import { blobPath } from './blobFsKit.mjs'


//memPath, blobPath另加join
let memPath = {
    ...blobPath,
    join: (...ps) => blobPath.resolve('/', ps.join('/')),
}


//CHUNK, 讀取流每塊之位元組數(同Node之預設)
let CHUNK = 64 * 1024


/**
 * 建立可讀寫之記憶體fs
 *
 * @param {Object} [files={}] 輸入既有檔案物件，鍵為以'/'起首之絕對路徑，值為字串或Uint8Array；上層資料夾自動建立
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.ino=true] 輸入stat之結果是否帶ino布林值，預設true
 * @returns {Object} 回傳{ fs, dump, Readable, pipeline }，dump為回傳全部項目({ 路徑: 檔案內容字串，資料夾為null }，不含根)之函數，Readable與pipeline供fsDownloadFileCore注入
 */
function mkMemFs(files = {}, opt = {}) {
    let withIno = opt.ino !== false
    let nIno = 0
    let nodes = new Map() //完整路徑 → { ino, u8a }, 資料夾之u8a為null
    let norm = (fp) => memPath.resolve(fp)
    let add = (fp, u8a) => {
        nIno++
        nodes.set(fp, { ino: nIno, u8a })
    }
    add('/', null)
    let nFd = 100
    let fds = new Map() //以'a+'開啟之代號 → 完整路徑

    let mkErr = (code, act, fp) => Object.assign(new Error(`${code}: ${act} '${fp}'`), { code, syscall: act, path: fp })
    let need = (fp, act) => {
        let n = nodes.get(norm(fp))
        if (n === undefined) {
            throw mkErr('ENOENT', act, fp)
        }
        return n
    }
    let needParent = (fp, act) => {
        let n = need(memPath.dirname(norm(fp)), act)
        if (n.u8a !== null) {
            throw mkErr('ENOTDIR', act, fp)
        }
    }
    let kids = (fp) => {
        let pre = norm(fp) === '/' ? '/' : `${norm(fp)}/`
        return [...nodes.keys()].filter((k) => k !== '/' && k.startsWith(pre))
    }
    let toU8a = (c) => (typeof c === 'string' ? new TextEncoder().encode(c) : Uint8Array.from(c))

    //stat, bigint為true者dev、ino、nlink、size為BigInt
    let stat = (fp, o) => {
        let n = need(fp, 'stat')
        let num = o && o.bigint === true ? BigInt : (v) => v
        let r = {
            dev: num(1),
            nlink: num(1),
            size: num(n.u8a === null ? 0 : n.u8a.length),
            isFile: () => n.u8a !== null,
            isDirectory: () => n.u8a === null,
            isSymbolicLink: () => false,
        }
        if (withIno) {
            r.ino = num(n.ino)
        }
        return r
    }

    let mkdirSync = (fd, o) => {
        let p = norm(fd)
        if (o && o.recursive) {
            if (nodes.has(p)) {
                if (nodes.get(p).u8a !== null) {
                    throw mkErr('EEXIST', 'mkdir', fd)
                }
                return
            }
            mkdirSync(memPath.dirname(p), o)
        }
        else if (nodes.has(p)) {
            throw mkErr('EEXIST', 'mkdir', fd)
        }
        needParent(p, 'mkdir')
        add(p, null)
    }

    let writeFileSync = (fp, c, o) => {
        let p = norm(fp)
        needParent(p, 'open')
        if (nodes.has(p)) {
            if (o && o.flag === 'wx') {
                throw mkErr('EEXIST', 'open', fp)
            }
            if (nodes.get(p).u8a === null) {
                throw mkErr('EISDIR', 'open', fp)
            }
            nodes.get(p).u8a = toU8a(c)
            return
        }
        add(p, toU8a(c))
    }

    let readdirSync = (fd) => {
        if (need(fd, 'scandir').u8a !== null) {
            throw mkErr('ENOTDIR', 'scandir', fd)
        }
        return kids(fd).filter((k) => memPath.dirname(k) === norm(fd)).map((k) => memPath.basename(k)).sort()
    }

    let unlinkSync = (fp) => {
        if (need(fp, 'unlink').u8a === null) {
            throw mkErr('EPERM', 'unlink', fp)
        }
        nodes.delete(norm(fp))
    }

    let renameSync = (from, to) => {
        let n = need(from, 'rename')
        let [a, b] = [norm(from), norm(to)]
        needParent(b, 'rename')
        let t = nodes.get(b)
        if (t !== undefined && a !== b) {
            if (t.u8a === null && (n.u8a !== null || kids(b).length > 0)) {
                throw mkErr(n.u8a !== null ? 'EISDIR' : 'ENOTEMPTY', 'rename', from)
            }
            nodes.delete(b)
        }
        for (let k of [a, ...kids(a)]) {
            let v = nodes.get(k)
            nodes.delete(k)
            nodes.set(b + k.slice(a.length), v)
        }
    }

    let rmSync = (fp, o = {}) => {
        let p = norm(fp)
        if (!nodes.has(p)) {
            if (o.force) {
                return
            }
            throw mkErr('ENOENT', 'rm', fp)
        }
        if (nodes.get(p).u8a === null && !o.recursive) {
            throw mkErr('EISDIR', 'rm', fp)
        }
        for (let k of [...kids(p), p]) {
            nodes.delete(k)
        }
    }

    let fs = {
        statSync: stat,
        lstatSync: stat,
        realpathSync: (fp) => {
            need(fp, 'realpath')
            return norm(fp)
        },
        readdirSync,
        mkdirSync,
        writeFileSync,
        unlinkSync,
        renameSync,
        rmSync,
        rmdirSync: (fd) => {
            if (readdirSync(fd).length > 0) {
                throw mkErr('ENOTEMPTY', 'rmdir', fd)
            }
            nodes.delete(norm(fd))
        },
        copyFileSync: (from, to) => {
            let n = need(from, 'copyfile')
            if (n.u8a === null) {
                throw mkErr('EISDIR', 'copyfile', from)
            }
            writeFileSync(to, n.u8a)
        },

        //openSync, closeSync, 供唯讀開啟(fsMergeFilesCore核對切片能否讀取): 不存在者拋錯, 其餘回一代號; 'a+'(fsAppendLineCore)不存在者建立空檔, 另回各次不同之代號
        openSync: (fp, flag) => {
            if (flag === 'a+') {
                if (!nodes.has(norm(fp))) {
                    writeFileSync(fp, '')
                }
                nFd++
                fds.set(nFd, norm(fp))
                return nFd
            }
            need(fp, 'open')
            return 3
        },
        closeSync: (fd) => {
            fds.delete(fd)
        },

        //fstatSync, readSync, writeSync, 只供以'a+'開啟之代號; writeSync一律寫在檔尾
        fstatSync: (fd) => stat(fds.get(fd)),
        readSync: (fd, buf, off, len, pos) => {
            let c = nodes.get(fds.get(fd)).u8a.slice(pos, pos + len)
            buf.set(c, off)
            return c.length
        },
        writeSync: (fd, buf, off, len) => {
            let n = nodes.get(fds.get(fd))
            n.u8a = Uint8Array.from([...n.u8a, ...buf.slice(off, off + len)])
            return len
        },

        //createReadStream, 只有fsMergeFilesCore所需者: 非同步迭代與destroy
        createReadStream: (fp) => ({
            destroy() {},
            async *[Symbol.asyncIterator]() {
                let { u8a } = need(fp, 'open')
                for (let i = 0; i < u8a.length; i += CHUNK) {
                    yield u8a.slice(i, i + CHUNK)
                }
            },
        }),

        //createWriteStream, 只有fsMergeFilesCore與fsDownloadFileCore所需者: on、write、end、destroy; write一律回傳false(每塊須等待回呼), 不發drain; end與destroy之後發出close(R-FS-STREAM-DONE-01)
        createWriteStream: (fp) => {
            let hs = {}
            let u8as = []
            let emit = (ev, ...args) => (hs[ev] || []).forEach((h) => h(...args))
            let closed = false
            let close = () => {
                if (!closed) {
                    closed = true
                    emit('close')
                }
            }
            writeFileSync(fp, '')
            Promise.resolve().then(() => emit('open'))
            let ws = {
                on(ev, h) {
                    hs[ev] = [...(hs[ev] || []), h]
                    return ws
                },
                write(chunk, cb) {
                    u8as.push(Uint8Array.from(chunk))
                    Promise.resolve().then(() => cb && cb())
                    return false
                },
                end() {
                    let r = new Uint8Array(u8as.reduce((n, v) => n + v.length, 0))
                    u8as.reduce((i, v) => {
                        r.set(v, i)
                        return i + v.length
                    }, 0)
                    writeFileSync(fp, r)
                    Promise.resolve().then(() => emit('finish')).then(close)
                },
                destroy() {
                    Promise.resolve().then(close)
                },
            }
            return ws
        },
    }

    for (let [fp, c] of Object.entries(files)) {
        mkdirSync(memPath.dirname(fp), { recursive: true })
        writeFileSync(fp, c)
    }

    return {
        fs,
        dump: () => Object.fromEntries([...nodes].filter(([k]) => k !== '/').sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, v.u8a === null ? null : new TextDecoder().decode(v.u8a)])),

        //Readable, pipeline, 不經Node之stream: 取網頁串流之讀取者逐塊寫入
        Readable: {
            fromWeb: (body) => ({
                destroy() {},
                async *[Symbol.asyncIterator]() {
                    let rd = body.getReader()
                    for (;;) {
                        let { done, value } = await rd.read()
                        if (done) {
                            return
                        }
                        yield value
                    }
                },
            }),
        },
        pipeline: async (rs, ws) => {
            for await (let chunk of rs) {
                await new Promise((resolve) => ws.write(chunk, resolve))
            }
            await new Promise((resolve) => {
                ws.on('finish', resolve)
                ws.end()
            })
        },
    }
}


export { memPath }
export default mkMemFs
