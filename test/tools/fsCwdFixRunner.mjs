//fsCwdFixRunner.mjs: 「路徑於呼叫當時定案」(R-FS-CWD-01)之子行程案例執行器, 切換工作目錄只在子行程內為之
//  執行方式: node <本檔> <案例名稱, 以逗號分隔, 'all'為全部> <模式>, 工作目錄須為該次專用之空資料夾; 依序執行各案例, 各案例於其內建立自己之資料夾, 其下A、B兩資料夾放入同名而內容不同之項目
//  模式: stay為相對路徑而不切換, move為相對路徑且於A內呼叫後立即切換至B, abs為絕對路徑且切換
//  結果: { 案例名稱: { v, a, b } }, v為案例之回傳值(路徑內之A、B換為'<A>'、'<B>'), a、b為兩資料夾之改變({ 相對路徑: 內容或null(刪除) }), 以一行'@@R@@'開頭之JSON輸出
//  呼叫之前先占滿執行緒池: posix之非同步fs函數於執行緒池輪到時才解析相對路徑, 不占滿者可能於切換之前即已開檔
import crypto from 'crypto'
import fs from 'fs'
import http from 'http'
import path from 'path'
import process from 'process'
import ot from 'dayjs'
import downloadExcelFileFromData from '../../src/downloadExcelFileFromData.mjs'
import fsMergeFiles from '../../src/fsMergeFiles.mjs'
import fsDownloadFile from '../../src/fsDownloadFile.mjs'
import fsDownloadFileVerify from '../../src/fsDownloadFileVerify.mjs'
import fsCopyFile from '../../src/fsCopyFile.mjs'
import fsCopyFolder from '../../src/fsCopyFolder.mjs'
import fsSyncFolder from '../../src/fsSyncFolder.mjs'
import fsBuildWriteStreamText from '../../src/fsBuildWriteStreamText.mjs'
import fsBuildReadStreamText from '../../src/fsBuildReadStreamText.mjs'
import fsGetBinManifestEntry from '../../src/fsGetBinManifestEntry.mjs'
import fsGetFileHash from '../../src/fsGetFileHash.mjs'
import getFileXxHash from '../../src/getFileXxHash.mjs'
import fsGetFileBasicHash from '../../src/fsGetFileBasicHash.mjs'
import fsGetFileXxHash from '../../src/fsGetFileXxHash.mjs'
import fsGetFilesWithHashInFolder from '../../src/fsGetFilesWithHashInFolder.mjs'
import fsTreeFolderWithHash from '../../src/fsTreeFolderWithHash.mjs'
import fsGetFolderBasicHash from '../../src/fsGetFolderBasicHash.mjs'
import fsTask from '../../src/fsTask.mjs'
import fsTaskCp from '../../src/fsTaskCp.mjs'
import fsEvem from '../../src/fsEvem.mjs'
import fsWatchFile from '../../src/fsWatchFile.mjs'
import fsWatchFolder from '../../src/fsWatchFolder.mjs'
import fsSrlog from '../../src/fsSrlog.mjs'
import execCli from '../../src/execCli.mjs'
import execCliSession from '../../src/execCliSession.mjs'
import execProcess from '../../src/execProcess.mjs'
import fsReadTextCore from '../../src/fsReadTextCore.mjs'
import fsReadJsonCore from '../../src/fsReadJsonCore.mjs'


let base = process.cwd()
let A = '' //目前案例之兩資料夾
let B = ''
let mode = process.argv[3]


//put, 於dir內建立檔案
let put = (dir, rel, c) => {
    let fp = path.join(dir, rel)
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, c)
}

//both, 於A、B各建立同名而內容不同之檔案: 內容以資料夾名起首
let both = (...rels) => {
    for (let rel of rels) {
        put(A, rel, `A:${rel}`)
        put(B, rel, `B:${rel}`)
    }
}

//tree, 資料夾內全部項目之內容(資料夾為'<dir>')
let tree = (dir, rel = '', out = {}) => {
    for (let e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        let r = rel === '' ? e.name : `${rel}/${e.name}`
        if (e.isSymbolicLink()) {
            out[r] = '<link>'
        }
        else if (e.isDirectory()) {
            out[r] = '<dir>'
            tree(dir, r, out)
        }
        else {
            out[r] = fs.readFileSync(path.join(dir, r), 'latin1')
        }
    }
    return out
}

//diff, 改變之項目, 刪除者為null
let diff = (t0, t1) => {
    let r = {}
    for (let k of [...new Set([...Object.keys(t0), ...Object.keys(t1)])].sort()) {
        if (t0[k] !== t1[k]) {
            r[k] = k in t1 ? t1[k] : null
        }
    }
    return r
}

//show, 回傳值轉為可比對之資料: Error為{ err, code }, 路徑內之A、B換為代號(先A後B, 含'/'與反斜線之寫法)
let show = (v) => {
    let s = JSON.stringify(v === undefined ? null : v, (k, x) => {
        if (x instanceof Error) {
            return { err: x.message, code: x.code }
        }
        if (typeof x === 'string') {
            for (let [d, n] of [[A, '<A>'], [B, '<B>']]) {
                x = x.replaceAll(d, n).replaceAll(d.replaceAll('\\', '/'), n)
            }
            return x.replaceAll('\\', '/')
        }
        return x
    })
    return JSON.parse(s)
}

//p, 案例所給之路徑
let p = (rel) => mode === 'abs' ? path.join(A, rel) : rel

//move, 切換工作目錄
let move = () => {
    if (mode !== 'stay') {
        process.chdir(B)
    }
}

//t0, 佈置完成時兩資料夾之內容, 其後之差異以此為起點
let t0 = null

//begin, 佈置完成而將呼叫被測函數: 記錄兩資料夾之內容並占滿執行緒池(每個工作約數十毫秒)
let begin = () => {
    t0 = [tree(A), tree(B)]
    let n = Number(process.env.UV_THREADPOOL_SIZE) || 4
    for (let i = 0; i < n; i++) {
        crypto.pbkdf2('k', 's', 60000, 64, 'sha512', () => {})
    }
}

//call, 呼叫f, 於f返回之後立即切換工作目錄(其間沒有任何等待), 再等其結果; 失敗者以{ rej }回報
let call = async (f) => {
    begin()
    let pm = f()
    move()
    try {
        return await pm
    }
    catch (err) {
        return { rej: err }
    }
}

//once, 等一次事件
let once = (ev, name) => new Promise((resolve) => {
    ev.on(name, resolve)
})

//sleep
let sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

//withCap, 等pm至多ms毫秒, 逾時回'timeout'
let withCap = (pm, ms) => Promise.race([pm, sleep(ms).then(() => 'timeout')])

//hashOf, 內容之雜湊
let hashOf = (type, c) => crypto.createHash(type).update(c).digest('hex')


//node之子行程以參數執行之程式
let nodeArgs = (code) => ['-e', code]


let cases = {

    fsMergeFiles: async () => {
        both('p1.txt', 'p2.txt', 'o/out.txt')
        return call(() => fsMergeFiles([p('p1.txt'), p('p2.txt')], p('o/out.txt')))
    },

    fsMergeFilesNewFolder: async () => {
        both('p1.txt', 'p2.txt')
        return call(() => fsMergeFiles([p('p1.txt'), p('p2.txt')], p('n/out.txt')))
    },

    fsDownloadFile: async () => {
        both('d/x.txt')
        let svr = http.createServer((req, res) => res.end('downloaded'))
        await new Promise((resolve) => svr.listen(0, '127.0.0.1', resolve))
        let r = await call(() => fsDownloadFile(`http://127.0.0.1:${svr.address().port}/x.txt`, p('d/x.txt')))
        svr.closeAllConnections()
        svr.close()
        return r
    },

    fsDownloadFileVerify: async () => {
        both('d/x.txt')
        let svr = http.createServer((req, res) => res.end('downloaded'))
        await new Promise((resolve) => svr.listen(0, '127.0.0.1', resolve))
        let r = await call(() => fsDownloadFileVerify(`http://127.0.0.1:${svr.address().port}/x.txt`, p('d/x.txt'), { sha256: hashOf('sha256', 'downloaded') }))
        svr.closeAllConnections()
        svr.close()
        return { size: r.size, rej: r.rej }
    },

    fsCopyFile: async () => {
        both('s.txt', 'd/t.txt')
        return call(() => fsCopyFile(p('s.txt'), p('d/t.txt'), { useSync: false }))
    },

    fsCopyFolder: async () => {
        both('s/a.txt', 's/k/b.txt', 't/a.txt')
        let fps = []
        let r = await call(() => fsCopyFolder(p('s'), p('t'), {
            useSync: false,
            funSkip: (rel, fp) => {
                fps.push(fp)
                return false
            },
        }))
        return { ...r, fps: [...new Set(fps)].sort() }
    },

    fsSyncFolder: async () => {
        both('s/a.txt', 's/k/b.txt', 't/a.txt', 't/old/c.txt', 't/d.txt')
        put(B, 's/z.txt', 'B:s/z.txt')
        return call(() => fsSyncFolder(p('s'), p('t')))
    },

    fsSyncFolderNew: async () => {
        both('s/a.txt', 's/k/b.txt')
        return call(() => fsSyncFolder(p('s'), p('t')))
    },

    fsBuildWriteStreamText: async () => {
        both('w.txt')
        let w = fsBuildWriteStreamText()
        return call(() => {
            let pm = w.create(p('w.txt'))
            w.write('line')
            w.end()
            return pm
        })
    },

    fsBuildReadStreamText: async () => {
        both('r.txt')
        return call(() => {
            let ls = []
            let ev = fsBuildReadStreamText(p('r.txt'))
            ev.on('line', (l) => ls.push(l))
            return Promise.race([once(ev, 'close').then(() => ls), once(ev, 'error')])
        })
    },

    fsGetBinManifestEntry: async () => {
        both('x.bin')
        let r = await call(() => fsGetBinManifestEntry(p('x.bin')))
        return r.sha256 === hashOf('sha256', 'A:x.bin') ? { name: r.name, size: r.size } : r
    },

    fsGetFileHash: async () => {
        both('h.txt')
        let r = await call(() => fsGetFileHash(p('h.txt'), { type: 'md5' }))
        return r === hashOf('md5', 'A:h.txt') ? 'hash of A' : r
    },

    fsGetFileHashXx: async () => {
        both('h.txt')
        let e = await getFileXxHash(new Blob(['A:h.txt']))
        let r = await call(() => fsGetFileHash(p('h.txt'), { type: 'xxhash64' }))
        return r === e ? 'hash of A' : r
    },

    fsGetFileBasicHash: async () => {
        both('h.txt')
        let r = await call(() => fsGetFileBasicHash(p('h.txt'), { type: 'md5' }))
        return r === hashOf('md5', 'A:h.txt') ? 'hash of A' : r
    },

    fsGetFileXxHash: async () => {
        both('h.txt')
        let e = await getFileXxHash(new Blob(['A:h.txt']))
        let r = await call(() => fsGetFileXxHash(p('h.txt')))
        return r === e ? 'hash of A' : r
    },

    //資料夾之雜湊類: 列舉後即刪除一檔, 使其於結果回傳前核對被列舉之資料夾(B沒有同名資料夾)
    ...Object.fromEntries([
        ['fsGetFilesWithHashInFolder', (fd) => fsGetFilesWithHashInFolder(fd).then((vs) => vs.map((v) => [v.path, v.hash === hashOf('md5', 'A:w/a.txt')]))],
        ['fsTreeFolderWithHash', (fd) => fsTreeFolderWithHash(fd).then((vs) => vs.map((v) => [v.path, v.hash === hashOf('md5', 'A:w/a.txt')]))],
        ['fsGetFolderBasicHash', (fd) => fsGetFolderBasicHash(fd).then((v) => v === hashOf('md5', 'A:w/a.txt'))],
    ].map(([k, f]) => [k, async () => {
        put(A, 'w/a.txt', 'A:w/a.txt')
        put(A, 'w/b.txt', 'A:w/b.txt')
        return call(() => {
            let pm = f(p('w'))
            fs.unlinkSync(path.join(A, 'w/b.txt'))
            return pm
        })
    }])),

    fsReadTextCore: async () => {
        both('r.txt')
        return call(() => fsReadTextCore(p('r.txt'), { fs, path, useSync: false }))
    },

    fsReadJsonCore: async () => {
        put(A, 'r.json', '"A"')
        put(B, 'r.json', '"B"')
        return call(() => fsReadJsonCore(p('r.json'), { fs, path, useSync: false }))
    },

    fsTask: async () => {
        both('w/a.txt')
        put(B, 'w/b.txt', 'B:w/b.txt')
        begin()
        let ev = fsTask(p('w'), { fdStorage: p('st'), timeInterval: 60 })
        let ms = []
        ev.on('change', (msg) => {
            ms.push([msg.type, msg.fp])
            msg.pm.resolve()
        })
        move()
        let end = Date.now() + 20000
        while (!fs.existsSync(path.join(A, 'st/fpHash.json')) && !fs.existsSync(path.join(B, 'st/fpHash.json')) && Date.now() < end) {
            await sleep(20)
        }
        await sleep(150) //再經一輪, 其後不得另有事件
        ev.clear()
        return ms
    },

    fsTaskCp: async () => {
        for (let d of ['cs', 'ct']) {
            fs.mkdirSync(path.join(A, d))
            fs.mkdirSync(path.join(B, d))
        }
        begin()
        let otk = fsTaskCp(p('cs'), p('ct'))
        let src = otk.buildSrc()
        let tar = otk.buildTar()
        let got = new Promise((resolve) => {
            tar.on('change', (msg) => {
                msg.pm.resolve()
                resolve(msg.kpCmp.add)
            })
        })
        move()
        src.set('k.txt', 'h1')
        let r = await withCap(got, 20000)
        let end = Date.now() + 5000
        while (!fs.existsSync(path.join(A, 'ct/fpHash.json')) && Date.now() < end) {
            await sleep(20)
        }
        tar.clear()
        return r
    },

    fsEvem: async () => {
        fs.mkdirSync(path.join(A, 'ev'))
        fs.mkdirSync(path.join(B, 'ev'))
        begin()
        let ev = fsEvem({ fd: p('ev') })
        let got = new Promise((resolve) => ev.on('hi', resolve))
        move()
        await sleep(300)
        ev.emit('hi', { n: 1 })
        let fpsA = fs.readdirSync(path.join(A, 'ev'))
        let fpsB = fs.readdirSync(path.join(B, 'ev'))
        let r = await withCap(got, 20000)
        ev.clear()
        return { r, fpsA, fpsB }
    },

    fsWatchFile: async () => {
        both('w.txt')
        begin()
        let ev = fsWatchFile(p('w.txt'))
        let got = once(ev, 'change')
        move()
        let r = await withCap(got, 20000)
        ev.clear()
        return r === 'timeout' ? r : [r.type, r.fp]
    },

    fsWatchFolder: async () => {
        both('w/a.txt')
        begin()
        let ev = fsWatchFolder(p('w'))
        let got = new Promise((resolve) => {
            ev.on('change', (m) => {
                if (m.type === 'add') {
                    resolve(m)
                }
            })
        })
        move()
        let r = await withCap(got, 20000)
        ev.clear()
        return r === 'timeout' ? r : [r.type, r.fp]
    },

    downloadExcelFileFromData: async () => {
        let r = await call(() => downloadExcelFileFromData(p('o.xlsx'), 'data', [['a', 'b'], [1, 2]]))
        let has = (d) => fs.existsSync(path.join(d, 'o.xlsx'))
        let v = { r: r === undefined ? 'undefined' : r, inA: has(A), inB: has(B) }
        for (let d of [A, B]) { //內容含產製時間, 只判有無
            fs.rmSync(path.join(d, 'o.xlsx'), { force: true })
        }
        return v
    },
    fsSrlog: async () => {
        fs.mkdirSync(path.join(B, 'lg'))
        begin()
        let log = fsSrlog({ fdLog: p('lg'), useTime: false, useLoc: false })
        move()
        log('hello')
        await sleep(20)
        let fn = `lg/${ot().format('YYYY-MM-DD')}.log`
        return [A, B].map((d) => fs.existsSync(path.join(d, fn)) ? fs.readFileSync(path.join(d, fn), 'utf8') : null)
    },

    execCli: async () => {
        fs.mkdirSync(path.join(A, 'c'))
        fs.mkdirSync(path.join(B, 'c'))
        let out = ''
        let r = await call(() => execCli(process.execPath, nodeArgs('console.log(process.cwd());process.exit(1)'), {
            cwd: p('c'),
            maxRetries: 1,
            retryDelayMs: 10,
            onStdout: (s) => {
                out += s
            },
        }))
        return { cwds: out.trim().split(/\r?\n/), code: r.errorCode }
    },

    execCliNoProg: async () => {
        fs.mkdirSync(path.join(A, 'c'))
        let r = await call(() => execCli('no-such-prog-wsemi', [], { cwd: p('c') }))
        return { code: r.errorCode, atCwd: /cwd/.test(JSON.stringify(r)) }
    },

    execCliSessionNoProg: async () => {
        fs.mkdirSync(path.join(A, 'c'))
        let r = await call(() => new Promise((resolve) => {
            execCliSession('no-such-prog-wsemi', [], { cwd: p('c'), onExit: resolve })
        }))
        return { atCwd: /cwd/.test(r.error), hasError: r.error !== '' }
    },

    execProcess: async () => {
        fs.mkdirSync(path.join(A, 'c'))
        fs.mkdirSync(path.join(B, 'c'))
        return call(() => execProcess(process.execPath, nodeArgs('process.stdout.write(process.cwd())'), { cwd: p('c') }))
    },

    execProcessNoProg: async () => {
        fs.mkdirSync(path.join(A, 'c'))
        let r = await call(() => execProcess('no-such-prog-wsemi', [], { cwd: p('c') }))
        return { atCwd: /cwd/.test(show(r).rej.err || show(r).rej) }
    },

    //連結後接'..': posix依作業系統之次序為連結所指處之上層, 不得以字面消去; Windows先依字面消去而與連結無關
    linkUpHash: async () => {
        both('h.txt', 'x/h.txt', 'x/y/z.txt')
        fs.symlinkSync(path.join(A, 'x/y'), path.join(A, 'l'), 'junction')
        fs.symlinkSync(path.join(B, 'x/y'), path.join(B, 'l'), 'junction')
        let r = await call(() => fsGetFileHash(mode === 'abs' ? `${A}/l/../h.txt` : 'l/../h.txt', { type: 'md5' }))
        return { [hashOf('md5', 'A:h.txt')]: 'hash of A', [hashOf('md5', 'A:x/h.txt')]: 'hash of A/x' }[r] || r
    },

    linkUpWrite: async () => {
        both('w.txt', 'x/w.txt', 'x/y/z.txt')
        fs.symlinkSync(path.join(A, 'x/y'), path.join(A, 'l'), 'junction')
        fs.symlinkSync(path.join(B, 'x/y'), path.join(B, 'l'), 'junction')
        let r = await call(() => fsCopyFile(p('x/y/z.txt'), mode === 'abs' ? `${A}/l/../w.txt` : 'l/../w.txt', { useSync: false }))
        return r
    },

}


let main = async () => {
    let names = process.argv[2] === 'all' ? Object.keys(cases) : process.argv[2].split(',')
    let rs = {}
    for (let name of names) {
        A = path.join(base, name, 'A')
        B = path.join(base, name, 'B')
        fs.mkdirSync(A, { recursive: true })
        fs.mkdirSync(B, { recursive: true })
        process.chdir(A)
        let v = null
        try {
            v = await cases[name]()
        }
        catch (err) {
            v = { thrown: err }
        }
        process.chdir(base)
        rs[name] = { v: show(v), a: diff(t0[0], tree(A)), b: diff(t0[1], tree(B)) }
    }
    console.log('\n@@R@@' + JSON.stringify(rs))
    process.exit(0)
}


await main()
