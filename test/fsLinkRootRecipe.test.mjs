import fs from 'fs'
import path from 'path'
import http from 'http'
import assert from 'assert/strict'
import fsTreeFolder from '../src/fsTreeFolder.mjs'
import fsGetFilesInFolder from '../src/fsGetFilesInFolder.mjs'
import fsGetFoldersInFolder from '../src/fsGetFoldersInFolder.mjs'
import fsRealPath from '../src/fsRealPath.mjs'
import fsRealPathCore from '../src/fsRealPathCore.mjs'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsDownloadFile from '../src/fsDownloadFile.mjs'
import { makeLink, makeMountLink } from './tools/linkSandbox.mjs'
import { mkRoot, rmRoot, put, mkErr } from './tools/fsSafeKit.mjs'
import { stateErr } from './tools/fsErrExpect.mjs'


//規格: 各函數JSDoc所寫之用法與限制(只有文件, 不加選項)——列舉類之fd、fsCopyFile之來源本身為連結者不跟進, 先以fsRealPath取真實路徑再傳入; fsDownloadFile沒有整體時限亦不收時限選項
//  JSDoc之字句與其所述之行為一併釘住: 只改其一即紅


let NAME = 'linkRootRecipe'
let M_FD = 'invalid fd: must be an existing folder'
let M_SRC = 'invalid fpSrc: must be an existing file'

//getDoc, 取src檔之第一個JSDoc區塊
let getDoc = (name) => {
    let c = fs.readFileSync(path.resolve('./src', `${name}.mjs`), 'utf8')
    let i = c.indexOf('/**')
    return c.slice(i, c.indexOf('*/', i))
}

//lineOf, JSDoc中以head起首之唯一一行
let lineOf = (name, head) => {
    let ls = getDoc(name).split(/\r?\n/).filter((l) => l.startsWith(` * ${head}`))
    assert.equal(ls.length, 1, `${name}: ${head}`)
    return ls[0]
}


describe(`根或來源本身為連結者之用法(先以fsRealPath取真實路徑)`, function() {

    let root = ''

    before(function() {
        root = mkRoot(NAME)
        put(root, { 'real/a.txt': 'A', 'real/sub/b.txt': 'B' })
        makeLink(path.join(root, 'real'), path.join(root, 'j'))
    })

    after(function() {
        rmRoot(NAME)
    })

    for (let [name, fn, want] of [
        ['fsTreeFolder', fsTreeFolder, ['a.txt', 'sub', 'sub/b.txt']],
        ['fsGetFilesInFolder', fsGetFilesInFolder, ['a.txt', 'sub/b.txt']],
        ['fsGetFoldersInFolder', fsGetFoldersInFolder, ['sub']],
    ]) {

        it(`${name}: 根為目錄連結(含掛載點型)即拋錯; ${name}(fsRealPath(fd))列出其內容, 各項path以真實路徑起算; 取不到真實路徑者拋錯`, function() {
            let links = [path.join(root, 'j')]
            if (process.platform === 'win32') {
                let m = path.join(root, `m_${name}`)
                assert.equal(makeMountLink(path.join(root, 'real'), m), true)
                links.push(m)
            }
            let real = fs.realpathSync.native(path.join(root, 'real'))
            for (let fd of links) {
                assert.throws(() => fn(fd), { message: M_FD })
                let ps = fn(fsRealPath(fd)).map((v) => v.path)
                assert.ok(ps.every((p) => path.resolve(p).startsWith(real + path.sep)), ps.join('|'))
                assert.deepEqual(ps.map((p) => path.relative(real, p).split(path.sep).join('/')).sort(), want)
            }
            assert.equal(fsRealPath(''), null)
            assert.throws(() => fn(fsRealPath('')), { message: 'invalid fd: must be a non-empty string' })
        })

        it(`${name}與${name}Core之JSDoc: fd一行寫明不跟進、其錯誤訊息與取真實路徑之寫法`, function() {
            let l1 = lineOf(name, '@param {String} fd ')
            assert.ok(l1.includes('不跟進') && l1.includes(M_FD) && l1.includes(`${name}(fsRealPath(fd))`), l1)
            let l2 = lineOf(`${name}Core`, '@param {String} fd ')
            assert.ok(l2.includes('不跟進') && l2.includes(M_FD) && l2.includes('fsRealPathCore'), l2)
        })

    }

    it(`fsCopyFile: 來源為檔案符號連結即回error(兩模式); 先取真實路徑再傳入者複製其所指之內容(記憶體fs: Windows建立檔案符號連結須權限)`, async function() {
        let files = { '/w/real.txt': 'R' }
        let link = '/w/link.txt'
        let st = (kind, ino) => ({ dev: 1n, ino, nlink: 1n, isFile: () => kind === 'file', isDirectory: () => kind === 'dir', isSymbolicLink: () => kind === 'link' })
        let stat = (follow) => (p) => {
            if (p === '/w') {
                return st('dir', 9n)
            }
            if (p === link) {
                return follow ? st('file', 1n) : st('link', 2n)
            }
            if (p in files) {
                return st('file', p === '/w/real.txt' ? 1n : 3n)
            }
            throw mkErr('ENOENT')
        }
        let mfs = {
            lstatSync: stat(false),
            statSync: stat(true),
            readlinkSync: () => '/w/real.txt',
            realpathSync: (p) => {
                stat(true)(p)
                return p === link ? '/w/real.txt' : p
            },
            mkdirSync: () => {},
            copyFileSync: (a, b) => {
                files[b] = files[a === link ? '/w/real.txt' : a]
            },
        }
        let dep = { fs: mfs, path: path.posix }
        assert.deepEqual(fsCopyFileCore(link, '/w/t.txt', dep), { error: stateErr(M_SRC, 'EINVAL') })
        assert.equal(files['/w/t.txt'], undefined)
        let real = fsRealPathCore(link, dep)
        assert.equal(real, '/w/real.txt')
        let r = fsCopyFileCore(real, '/w/t.txt', dep)
        assert.ok(r.success, JSON.stringify(r))
        assert.equal(files['/w/t.txt'], 'R')

        //對外函數: 取不到真實路徑者回無效路徑之error, 不拋錯
        let tar = path.join(root, 'none.txt')
        assert.deepEqual(fsCopyFile(fsRealPath(''), tar), { error: 'invalid fpSrc: must be a non-empty string' })
        assert.deepEqual(await fsCopyFile(fsRealPath(''), tar, { useSync: false }), { error: 'invalid fpSrc: must be a non-empty string' })
        assert.equal(fs.existsSync(tar), false)
    })

    it(`fsCopyFile與fsCopyFileCore之JSDoc: fpSrc一行寫明不跟進、其錯誤訊息與取真實路徑之寫法`, function() {
        let l1 = lineOf('fsCopyFile', '@param {String} fpSrc ')
        assert.ok(l1.includes('不跟進') && l1.includes(M_SRC) && l1.includes('fsCopyFile(fsRealPath(fpSrc), fpTar)'), l1)
        let l2 = lineOf('fsCopyFileCore', '@param {String} fpSrc ')
        assert.ok(l2.includes('不跟進') && l2.includes(M_SRC) && l2.includes('fsRealPathCore'), l2)
    })

})


describe(`fsDownloadFile未給opt.totalMs者沒有時限`, function() {

    let server = null
    let root = ''
    let held = []

    before(async function() {
        root = mkRoot(`${NAME}Dl`)
        server = http.createServer((req, res) => {
            held.push(res) //扣住回應, 由測試放行
            server.emit('held')
        })
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    })

    after(async function() {
        server.closeAllConnections()
        await new Promise((resolve) => server.close(resolve))
        rmRoot(`${NAME}Dl`)
    })

    it(`stallMs不是本函數之選項: 回應扣住逾該毫秒數後才放行者仍下載成功`, async function() {
        let fp = path.join(root, 'o.bin')
        let got = new Promise((resolve) => server.once('held', resolve))
        let state = 'pending'
        let pm = fsDownloadFile(`http://127.0.0.1:${server.address().port}/x`, fp, { stallMs: 30 })
        pm.then(() => {
            state = 'resolved'
        }, () => {
            state = 'rejected'
        })
        await got
        await new Promise((resolve) => setTimeout(resolve, 300)) //否定斷言之觀察窗: 時限若有作用, 30毫秒後即已失敗
        assert.equal(state, 'pending')
        held[0].writeHead(200, { 'content-length': '3' })
        held[0].end('abc')
        assert.equal(await pm, fp)
        assert.equal(fs.readFileSync(fp, 'utf8'), 'abc')
    })

    it(`JSDoc寫明未給opt.totalMs者沒有整體時限與另一函數, 且該函數確有所稱之兩個選項與必要之sha256`, function() {
        let l1 = lineOf('fsDownloadFile', '未給opt.totalMs者沒有整體時限')
        assert.ok(getDoc('fsDownloadFile').includes('[opt.totalMs=null]'))
        assert.ok(l1.includes('fsDownloadFileVerify(') && l1.includes('opt.stallMs') && l1.includes('opt.totalMs') && l1.includes('sha256'), l1)
        let l2 = lineOf('fsDownloadFileCore', '未給opt.totalMs者沒有整體時限')
        assert.ok(l2.includes('fsDownloadFileVerifyCore(') && l2.includes('opt.stallMs') && l2.includes('opt.totalMs') && l2.includes('sha256'), l2)
        for (let k of ['[opt.stallMs=', '[opt.totalMs=', '{ sha256']) {
            assert.ok(getDoc('fsDownloadFileVerify').includes(k), k)
        }
    })

})
