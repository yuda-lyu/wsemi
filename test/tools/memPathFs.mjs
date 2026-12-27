//記憶體fs: 以注入之path實作(path.posix或path.win32)解析路徑, 供fsSync系之落點與連結測試與fs寫入類之上層資料夾測試; 只在記憶體內操作, 不碰實體檔案系統
//  可依指定平台之路徑語意驗證寫入與刪除之落點(與執行測試之平台無關); 記錄每一次寫入與刪除之絕對路徑(ops, 經連結者記解析後之實際位置)
//  支援符號連結: lstat不跟進最後一段, stat、realpathSync與讀寫跟進, 中間各段之連結一律跟進; 刪除最後一段為連結者只移除連結本身
//  支援硬連結: 多個路徑指向同一檔案節點, 覆寫(createWriteStream、writeFileSync、copyFileSync)改該節點而影響全部名稱, unlinkSync只移除該名稱; stat回傳nlink、ino、dev({ bigint: true }時為BigInt), 資料夾亦有各自之ino
//  init.rootMkdirError為true時模擬Node於Windows對磁碟根呼叫mkdirSync之錯誤(存在者EPERM, 不存在者ENOENT)
import { Readable, Writable } from 'stream'


/**
 * 建立記憶體fs
 *
 * @param {Object} p 輸入path實作(path.posix或path.win32)
 * @param {Object} [init={}] 輸入初始內容
 * @param {Object} [init.files={}] 輸入初始檔案, 鍵為絕對路徑, 值為內容字串
 * @param {Array} [init.dirs=[]] 輸入初始資料夾絕對路徑
 * @param {Object} [init.links={}] 輸入初始符號連結, 鍵為連結絕對路徑, 值為指向之路徑(相對者以連結所在資料夾解析)
 * @param {Object} [init.listExtra={}] 輸入列舉時額外回傳之名稱, 鍵為資料夾絕對路徑, 值為名稱陣列; 只於該資料夾第一次列舉時回傳(模擬自訂fs回傳不合平台檔名規則之名稱, 如解析回自身時不致無窮遞迴)
 * @param {Object} [init.hardLinks={}] 輸入初始硬連結, 鍵為新名稱絕對路徑, 值為既有檔案絕對路徑(init.files所給者)
 * @param {Boolean} [init.rootMkdirError=false] 輸入是否對磁碟根(path之root)之mkdirSync拋錯
 * @param {Object} [init.mounts={}] 輸入初始掛載點型目錄連結(Windows之junction指向磁碟區GUID路徑者), 鍵為連結絕對路徑, 值為指向之資料夾絕對路徑; lstat回報為其指向之資料夾, realpathSync解出指向, unlinkSync回EPERM, rmdirSync、rmSync只移除連結本身
 * @returns {Object} 回傳{ fs, ops, snapshot, outsideOf, has, read, isLink, setLink }
 */
function makeMemFs(p, init = {}) {
    let files = new Map() //路徑 -> 檔案節點{ data, ino }
    let inoNext = 1
    let newNode = (c) => ({ data: Buffer.from(c), ino: inoNext++ })
    let nlinkOf = (node) => [...files.values()].filter((v) => v === node).length
    let dirs = new Set()
    let dirInos = new Map() //資料夾路徑 -> ino
    let links = new Map()
    let mounts = new Set() //掛載點型目錄連結(Windows之junction指向磁碟區GUID路徑者): lstat回報為其指向之資料夾(非連結), realpathSync解出指向, unlinkSync回EPERM, rmdirSync與rmSync只移除連結本身
    let fds = new Map() //以'a+'開啟之代號 -> 路徑
    let fdNext = 100
    let ops = []
    let listExtra = new Map(Object.entries(init.listExtra || {}).map(([fd, ns]) => [p.resolve(fd), ns]))
    let key = (fp) => p.resolve(fp)
    let addDir = (fd) => {
        let k = key(fd)
        while (!dirs.has(k)) {
            dirs.add(k)
            dirInos.set(k, inoNext++)
            let up = p.dirname(k)
            if (up === k) {
                break
            }
            k = up
        }
    }
    let addFile = (fp, c) => {
        let k = key(fp)
        addDir(p.dirname(k))
        files.set(k, newNode(c))
    }
    let addLink = (fp, to) => {
        let k = key(fp)
        addDir(p.dirname(k))
        links.set(k, to)
    }
    for (let fd of init.dirs || []) {
        addDir(fd)
    }
    for (let [fp, c] of Object.entries(init.files || {})) {
        addFile(fp, c)
    }
    for (let [fp, to] of Object.entries(init.links || {})) {
        addLink(fp, to)
    }
    for (let [fp, to] of Object.entries(init.mounts || {})) {
        addLink(fp, to)
        mounts.add(key(fp))
    }
    for (let [fp, from] of Object.entries(init.hardLinks || {})) {
        let k = key(fp)
        addDir(p.dirname(k))
        files.set(k, files.get(key(from)))
    }

    let err = (code) => Object.assign(new Error(code), { code })

    //chkGrow, 建資料夾與寫檔之上限(同實體檔案系統之路徑長度限制): 舊版或改壞之版本遞迴寫入自身時以錯誤結束, 不無止境耗用記憶體
    let nGrow = 0
    let chkGrow = (k) => {
        nGrow++
        if (k.length > 300 || nGrow > 1000) {
            throw err('ENAMETOOLONG')
        }
    }

    //real, 解析路徑中之連結後之實際位置; followLast為false時最後一段為連結者不跟進; 超過40層回ELOOP
    let real = (fp, followLast = true, depth = 0) => {
        let k = key(fp)
        let root = p.parse(k).root
        let segs = k.slice(root.length).split(p.sep).filter(Boolean)
        let cur = root
        for (let i = 0; i < segs.length; i++) {
            let cand = p.join(cur, segs[i])
            if (links.has(cand) && (followLast || i < segs.length - 1)) {
                if (depth > 40) {
                    throw err('ELOOP')
                }
                cand = real(p.resolve(cur, links.get(cand)), true, depth + 1)
            }
            cur = cand
        }
        return cur
    }

    //missing, 不存在時之錯誤碼: posix語意下上層為檔案者回ENOTDIR, 其餘(含Windows語意)回ENOENT
    let missing = (k) => {
        let up = p.dirname(k)
        while (p.dirname(up) !== up) {
            if (files.has(up)) {
                return err(p.sep === '/' ? 'ENOTDIR' : 'ENOENT')
            }
            up = p.dirname(up)
        }
        return err('ENOENT')
    }

    let statOf = (k, followed, opt) => {
        let isLink = !followed && links.has(k)
        let isDir = !isLink && dirs.has(k)
        if (!isLink && !isDir && !files.has(k)) {
            throw missing(k)
        }
        let node = (isDir || isLink) ? null : files.get(k)
        let num = (opt && opt.bigint) ? (v) => BigInt(v) : (v) => v
        return {
            isDirectory: () => isDir,
            isFile: () => !isDir && !isLink,
            isSymbolicLink: () => isLink,
            size: node === null ? 0 : node.data.length,
            nlink: num(node === null ? 1 : nlinkOf(node)),
            ino: num(isDir ? dirInos.get(k) : (node === null ? 0 : node.ino)),
            dev: num(1),
            mtime: new Date(0),
            mtimeMs: 0,
        }
    }

    //writeNode, 覆寫既有名稱時改其節點(硬連結之各名稱一併改變), 新名稱建新節點
    let writeNode = (k, buf) => {
        let node = files.get(k)
        if (node === undefined) {
            files.set(k, newNode(buf))
        }
        else {
            node.data = Buffer.from(buf)
        }
    }

    //under, k是否為fd之下層(不含fd本身)
    let under = (k, fd) => k !== fd && k.startsWith(fd.endsWith(p.sep) ? fd : fd + p.sep)

    //removeTree, 移除k及其下全部項目(不跟進其下之連結)
    let removeTree = (k) => {
        for (let f of [...files.keys()]) {
            if (f === k || under(f, k)) {
                files.delete(f)
            }
        }
        for (let d of [...dirs]) {
            if (d === k || under(d, k)) {
                dirs.delete(d)
            }
        }
        for (let l of [...links.keys()]) {
            if (l === k || under(l, k)) {
                links.delete(l)
            }
        }
    }

    //lstat, posix語意下路徑以分隔字元結尾者跟進最後一段之連結(同POSIX路徑解析)
    let lstat = (fp, opt) => {
        let follow = p.sep === '/' && fp.length > 1 && fp.endsWith('/')
        if (!follow && mounts.has(real(fp, false))) { //掛載點型: 回報其指向之狀態(同libuv對其重新以跟進方式取狀態)
            follow = true
        }
        return statOf(real(fp, follow), follow, opt)
    }

    //realpath, 解析全部連結後之路徑, 不存在者拋錯(同Node之realpathSync)
    let realpath = (fp) => {
        let k = real(fp, true)
        statOf(k, true)
        return k
    }

    let fs = {
        statSync: (fp, opt) => statOf(real(fp, true), true, opt),
        lstatSync: lstat,
        realpathSync: realpath,
        readdirSync: (fd, opt) => {
            let r = real(fd)
            if (!dirs.has(r)) {
                throw err('ENOTDIR')
            }
            let ns = [...files.keys(), ...dirs, ...links.keys()].filter((k) => k !== r && p.dirname(k) === r).map((k) => p.basename(k)).sort() //實體檔案系統(libuv)之列舉依名稱排序
            if (listExtra.has(r)) {
                ns = ns.concat(listExtra.get(r))
                listExtra.delete(r)
            }
            if (opt && opt.withFileTypes === true) {
                //Dirent: 連結(含掛載點型, 同libuv對全部重解析點)為isSymbolicLink, 其餘依資料夾或檔案
                return ns.map((n) => {
                    let k = p.join(r, n)
                    let isLink = links.has(k)
                    return {
                        name: n,
                        isSymbolicLink: () => isLink,
                        isDirectory: () => !isLink && dirs.has(k),
                        isFile: () => !isLink && files.has(k),
                    }
                })
            }
            return ns
        },
        mkdirSync: (fd) => {
            let k = real(fd)
            if (init.rootMkdirError && p.parse(k).root === k) {
                throw err(dirs.has(k) ? 'EPERM' : 'ENOENT')
            }
            if (files.has(k)) {
                throw err('EEXIST')
            }
            if (!dirs.has(k)) {
                chkGrow(k)
                ops.push(`mkdir ${k}`)
                addDir(k)
            }
        },
        openSync: (fp, flag) => { //供唯讀開啟(核對能否讀取): 不存在者拋錯, 其餘回一代號, 不記入ops; 'a+'(fsAppendLineCore)不存在者建立空檔, 另回各次不同之代號
            let k = real(fp)
            if (flag === 'a+') {
                if (!dirs.has(p.dirname(k))) {
                    throw err('ENOENT')
                }
                if (!files.has(k) && !dirs.has(k)) {
                    chkGrow(k)
                    writeNode(k, '')
                }
                fdNext++
                fds.set(fdNext, k)
                return fdNext
            }
            if (!files.has(k) && !dirs.has(k)) {
                throw missing(k)
            }
            return 3
        },
        closeSync: (fd) => {
            fds.delete(fd)
        },
        fstatSync: (fd) => statOf(fds.get(fd), true), //fstatSync、readSync、writeSync只供以'a+'開啟之代號; writeSync一律寫在檔尾, 改節點而影響全部名稱
        readSync: (fd, buf, off, len, pos) => files.get(fds.get(fd)).data.copy(buf, off, pos, pos + len),
        writeSync: (fd, buf, off, len) => {
            let k = fds.get(fd)
            ops.push(`write ${k}`)
            writeNode(k, Buffer.concat([files.get(k).data, Buffer.from(buf).subarray(off, off + len)]))
            return len
        },
        createReadStream: (fp) => {
            let node = files.get(real(fp))
            if (node === undefined) {
                let s = new Readable({ read() {} })
                process.nextTick(() => s.destroy(err('ENOENT')))
                return s
            }
            return Readable.from([Buffer.from(node.data)]) //資料與結束分兩次送出(fsGetFileBasicHashCore於第2次readable取得null後結算)
        },
        createWriteStream: (fp, o = {}) => {
            let k = real(fp)
            if (o.flags === 'wx' && (files.has(k) || dirs.has(k))) { //排他建立而已存在
                let e = new Writable({
                    write(c, enc, cb) {
                        cb()
                    },
                })
                process.nextTick(() => e.destroy(err('EEXIST')))
                return e
            }
            if (dirs.has(k)) { //寫入目標為資料夾
                let e = new Writable({
                    write(c, enc, cb) {
                        cb()
                    },
                })
                process.nextTick(() => e.destroy(err('EISDIR')))
                return e
            }
            chkGrow(k)
            ops.push(`write ${k}`)
            let chunks = []
            let s = new Writable({
                write(c, enc, cb) {
                    chunks.push(Buffer.from(c))
                    cb()
                },
                final(cb) {
                    writeNode(k, Buffer.concat(chunks))
                    cb()
                },
            })
            if (!dirs.has(p.dirname(k))) {
                process.nextTick(() => s.destroy(err('ENOENT')))
            }
            return s
        },
        writeFileSync: (fp, data) => {
            let k = real(fp)
            if (dirs.has(k)) {
                throw err('EISDIR')
            }
            if (!dirs.has(p.dirname(k))) {
                throw err('ENOENT')
            }
            chkGrow(k)
            ops.push(`write ${k}`)
            writeNode(k, data)
        },
        copyFileSync: (from, to) => {
            let node = files.get(real(from))
            if (node === undefined) {
                throw err('ENOENT')
            }
            let k = real(to)
            if (!dirs.has(p.dirname(k))) {
                throw err('ENOENT')
            }
            chkGrow(k)
            ops.push(`write ${k}`)
            writeNode(k, node.data)
        },
        renameSync: (from, to) => {
            let a = real(from, false)
            let b = real(to, false)
            if (!dirs.has(p.dirname(b))) {
                throw err('ENOENT')
            }
            if (files.has(a) && dirs.has(b)) { //檔案不得蓋過資料夾(同posix之EISDIR; 不用EPERM, 原子寫入會把它當占用而同步重試)
                throw err('EISDIR')
            }
            if (files.has(a)) {
                ops.push(`rename ${a} -> ${b}`)
                let node = files.get(a)
                files.delete(a)
                files.set(b, node)
                return
            }
            if (!dirs.has(a)) {
                throw err('ENOENT')
            }
            ops.push(`rename ${a} -> ${b}`)
            for (let d of [...dirs]) {
                if (d === a || under(d, a)) {
                    dirs.delete(d)
                    dirs.add(b + d.slice(a.length))
                    dirInos.set(b + d.slice(a.length), dirInos.get(d))
                }
            }
            for (let [f, node] of [...files]) {
                if (under(f, a)) {
                    files.delete(f)
                    files.set(b + f.slice(a.length), node)
                }
            }
        },
        linkInto: (from, to) => { //測試用: 把to做成from之硬連結(模擬他行程於操作期間所建)
            files.set(real(to), files.get(real(from)))
        },
        unlinkSync: (fp) => {
            let k = real(fp, false)
            if (mounts.has(k)) { //同libuv: 非符號連結之重解析點不以unlink移除
                throw err('EPERM')
            }
            ops.push(`unlink ${k}`)
            if (!files.delete(k) && !links.delete(k)) {
                throw err('ENOENT')
            }
        },
        rmdirSync: (fp) => {
            let k = real(fp, false)
            if (links.has(k)) { //連結(含掛載點型)只移除連結本身
                ops.push(`rmdir ${k}`)
                links.delete(k)
                mounts.delete(k)
                return
            }
            if (!dirs.has(k)) {
                throw err(files.has(k) ? 'ENOTDIR' : 'ENOENT')
            }
            if ([...files.keys(), ...dirs, ...links.keys()].some((v) => under(v, k))) {
                throw err('ENOTEMPTY')
            }
            ops.push(`rmdir ${k}`)
            dirs.delete(k)
        },
        rmSync: (fp) => {
            let k = real(fp, false)
            ops.push(`rm ${k}`)
            if (links.delete(k)) {
                mounts.delete(k)
                return
            }
            removeTree(k)
        },
        readlinkSync: (fp) => {
            let k = real(fp, false)
            if (!links.has(k)) {
                throw err('EINVAL')
            }
            return links.get(k)
        },
        symlinkSync: (to, fp) => {
            let k = real(fp, false)
            if (links.has(k) || files.has(k) || dirs.has(k)) {
                throw err('EEXIST')
            }
            if (!dirs.has(p.dirname(k))) {
                throw err('ENOENT')
            }
            ops.push(`symlink ${k}`)
            links.set(k, to)
        },
    }

    //snapshot, 全部內容(資料夾'd <路徑>'、檔案'f <路徑>=<內容>'、連結'l <路徑>=<指向>'), 排序後比對
    let snapshot = () => {
        let rs = [...dirs].map((d) => `d ${d}`)
        for (let [f, node] of files) {
            rs.push(`f ${f}=${node.data.toString()}`)
        }
        for (let [l, to] of links) {
            rs.push(`l ${l}=${to}`)
        }
        return rs.sort()
    }

    //outsideOf, 指定資料夾(含其本身)以外之內容
    let outsideOf = (fd) => {
        let r = key(fd)
        return snapshot().filter((s) => {
            let k = s.slice(2).split('=')[0]
            return k !== r && !under(k, r)
        })
    }

    return {
        fs,
        ops,
        snapshot,
        outsideOf,
        has: (fp) => files.has(key(fp)) || dirs.has(key(fp)) || links.has(key(fp)),
        read: (fp) => (files.has(key(fp)) ? files.get(key(fp)).data.toString() : null),
        isLink: (fp) => links.has(key(fp)),
        setLink: (fp, to) => { //將fp(含其下)換成指向to之連結, 模擬列舉後被置換
            removeTree(key(fp))
            addLink(fp, to)
        },
        setMount: (fp, to) => { //將fp(含其下)換成指向to之掛載點型目錄連結
            removeTree(key(fp))
            addLink(fp, to)
            mounts.add(key(fp))
        },
    }
}


//tmpOps, 操作紀錄(或名稱清單)中之暫存名「目標.行程pid-時間戳-隨機碼.tmp」一律改為「目標.TMP」, 供逐項比對
let tmpOps = (vs) => vs.map((v) => v.replace(/\.\d+-[0-9a-z]+-[0-9a-z]+\.tmp/g, '.TMP'))


export { tmpOps }
export default makeMemFs
