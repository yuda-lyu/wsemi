import assert from 'assert'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { makeLink, removeSandbox } from './tools/linkSandbox.mjs'
import { holdLocked } from './tools/fsSafeKit.mjs'
import { revoked } from './tools/caseKit.mjs'
import fsCopyFolderCore from '../src/fsCopyFolderCore.mjs'
import fsCopyFileCore from '../src/fsCopyFileCore.mjs'
import fsCreateFolderCore from '../src/fsCreateFolderCore.mjs'
import fsCreateFileCore from '../src/fsCreateFileCore.mjs'
import fsDeleteFileCore from '../src/fsDeleteFileCore.mjs'
import fsDeleteFolderCore from '../src/fsDeleteFolderCore.mjs'
import fsCleanFolderCore from '../src/fsCleanFolderCore.mjs'
import fsRenameFileCore from '../src/fsRenameFileCore.mjs'
import fsRenameFolderCore from '../src/fsRenameFolderCore.mjs'
import fsReadTextCore from '../src/fsReadTextCore.mjs'
import fsWriteTextCore from '../src/fsWriteTextCore.mjs'
import fsAppendLineCore from '../src/fsAppendLineCore.mjs'
import fsWriteJson from '../src/fsWriteJson.mjs'
import fsWriteJsonCore from '../src/fsWriteJsonCore.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsCreateFile from '../src/fsCreateFile.mjs'
import fsDeleteFile from '../src/fsDeleteFile.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsCleanFolder from '../src/fsCleanFolder.mjs'
import fsRenameFile from '../src/fsRenameFile.mjs'
import fsRenameFolder from '../src/fsRenameFolder.mjs'
import fsReadText from '../src/fsReadText.mjs'
import fsReadJson from '../src/fsReadJson.mjs'
import fsReadJsonCore from '../src/fsReadJsonCore.mjs'
import fsWriteText from '../src/fsWriteText.mjs'
import fsAppendLine from '../src/fsAppendLine.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsCopyFolderSafe from '../src/fsCopyFolderSafe.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import fsCopyFileSafe from '../src/fsCopyFileSafe.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import fsDeleteFileSafe from '../src/fsDeleteFileSafe.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import fsDeleteFolderSafe from '../src/fsDeleteFolderSafe.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFileSafe from '../src/fsRenameFileSafe.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsRenameFolderSafe from '../src/fsRenameFolderSafe.mjs'
import fsWriteTextAtomicCore from '../src/fsWriteTextAtomicCore.mjs'
import fsWriteTextAtomic from '../src/fsWriteTextAtomic.mjs'
import fsWriteBufferAtomicCore from '../src/fsWriteBufferAtomicCore.mjs'
import fsWriteBufferAtomic from '../src/fsWriteBufferAtomic.mjs'
import getOptReader from '../src/getOptReader.mjs'
import fsMergeFilesCore from '../src/fsMergeFilesCore.mjs'
import fsDepsOpt from '../src/_fsDepsOpt.mjs'
import * as acorn from 'acorn'
import { errShape, stateShape, stateErr } from './tools/fsErrExpect.mjs'


//規則: R-FS-DIAG-01、R-FS-MKDIR-CHK-01(sgud/rule/rulebook_fsdiag.md)
//  結果物件型fs函數(批1: Core 12檔、包裝 12檔、fsReadJson之讀檔)於淨化Node原生錯誤之同一處, 經getDiag之出口(opt.funLog、opt.logDetail)交出原錯誤; 預設靜默, 回傳值逐字不變
//  夾具一律在test/_tmp/fsDiagOut/<案名>之下, 各案自建、after清除(linkSandbox.removeSandbox: 先移除連結本身再遞迴刪除)
//  Core以「實體fs加一個拋出帶code之Error之方法」注入失敗(Node原生錯誤之形狀: code、syscall、path、dest、訊息帶路徑); 包裝以實體檔案系統造出真實之原生錯誤(上層為檔案、目標為資料夾、檔案不存在、子行程以不共用方式持檔)
let fdBase = path.resolve('./test/_tmp/fsDiagOut')


//mk, 建立空夾具資料夾(既存者先清除), 回傳絕對路徑
let mk = (name) => {
    let root = path.join(fdBase, name)
    removeSandbox(root)
    fs.mkdirSync(root, { recursive: true })
    return root
}


//put, 依{ 相對路徑: 內容 }建立檔案(內容為null者建資料夾)
let put = (root, files) => {
    for (let [rel, c] of Object.entries(files)) {
        let fp = path.join(root, rel)
        if (c === null) {
            fs.mkdirSync(fp, { recursive: true })
        }
        else {
            fs.mkdirSync(path.dirname(fp), { recursive: true })
            fs.writeFileSync(fp, c, 'utf8')
        }
    }
}


//thrownLog, nativeErr所建之錯誤依序記錄(T12以「替身實際拋出者」為獨立之預期: code與syscall, 不取被測實作之輸出為基準)
let thrownLog = []


//nativeErr, Node原生錯誤之形狀(訊息帶路徑, 另有code、errno、syscall、path、dest)
let nativeErr = (code, syscall, p, dest) => {
    let e = new Error(`${code}: operation failed, ${syscall} '${p}'${dest ? ` -> '${dest}'` : ''}`)
    thrownLog.push(e)
    e.code = code
    e.errno = -4048
    e.syscall = syscall
    e.path = p
    if (dest) {
        e.dest = dest
    }
    return e
}


//throwIf, 包裝實體fs之方法: 第一個參數(路徑)符合cond者拋出mk(路徑, 其餘參數), 其餘照常
let throwIf = (method, cond, mkE) => (...args) => {
    if (cond(args[0])) {
        throw mkE(...args)
    }
    return fs[method](...args)
}


//injFs, 實體fs加上替換之方法
let injFs = (over) => ({ ...fs, ...over })


//mkLog, 記錄funLog之呼叫
let mkLog = () => {
    let calls = []
    let funLog = (...args) => {
        calls.push(args)
    }
    return { calls, funLog }
}


//tick, 讓出事件迴圈一輪(setImmediate)
let tick = () => new Promise((resolve) => setImmediate(resolve))


//spyConsole, 期間接管console.log/error/warn/info並記錄; 結束一律還原
let spyConsole = async (fn) => {
    let out = []
    let keep = { log: console.log, error: console.error, warn: console.warn, info: console.info }
    for (let k of Object.keys(keep)) {
        console[k] = (...a) => {
            out.push([k, a])
        }
    }
    try {
        let r = await fn()
        return { r, out }
    }
    finally {
        Object.assign(console, keep)
    }
}


//withUnhandled, 期間自行收集unhandledRejection(mocha不判失敗), 結束前讓出兩輪, 回傳去重之筆數
let withUnhandled = async (fn) => {
    let got = []
    let h = (e) => {
        got.push(e)
    }
    process.on('unhandledRejection', h)
    try {
        let r = await fn()
        await tick()
        await tick()
        return { r, n: new Set(got).size }
    }
    finally {
        process.off('unhandledRejection', h)
    }
}


//shape, 結果物件之可比對摘要(鍵集合、error之型別、訊息、code、自有鍵; success原樣)
let shape = (r) => {
    let e = r.error
    let isE = e instanceof Error
    return {
        keys: Object.keys(r).sort(),
        isErr: isE,
        msg: isE ? e.message : e,
        code: isE ? e.code : undefined,
        ekeys: isE ? Object.keys(e) : null,
        success: r.success,
    }
}


//texts, 細節內可能帶出路徑之文字(JSON、錯誤之message與stack; detail為{ rel, err }者取err)
let texts = (detail) => {
    let e = detail instanceof Error ? detail : (detail && detail.err)
    let out = []
    try {
        out.push(JSON.stringify(detail))
    }
    catch (err) {
        out.push('<unjsonable>')
    }
    if (e instanceof Error) {
        out.push(String(e.message), String(e.stack))
    }
    return out.join('\n')
}


//noAbs, 細節不含夾具之絕對路徑(兩種分隔字元寫法)
let noAbs = (detail) => {
    let s = texts(detail)
    return !s.includes(fdBase) && !s.includes(fdBase.replace(/\\/g, '/'))
}


//lb, 固定之label(R-FS-DIAG-01規則3)
let lb = (name, act) => `[wsemi ${name}] can not ${act}`


//rows, 批1全部站點之表(T12): run(diagOpt)每次自建夾具並呼叫, 回傳結果(或其Promise); label為預期之label; rel為走訪樹函數之預期rel(undefined者detail為原錯誤本身)
//  同一表亦供T1(預設靜默、回傳逐字不變)使用
let rows = [

    //======== Core 12檔(注入之fs拋出原生錯誤) ========
    {
        id: 'C-fsCopyFolderCore',
        label: lb('fsCopyFolder', 'copy folder'),
        rel: 'a.txt',
        run: (o) => {
            let root = mk('C-cpfd')
            put(root, { 'src/a.txt': 'a' })
            let fsx = injFs({ copyFileSync: throwIf('copyFileSync', () => true, (s, t) => nativeErr('EPERM', 'copyfile', s, t)) })
            return fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsCopyFolderCore(async)',
        label: lb('fsCopyFolder', 'copy folder'),
        rel: 'a.txt',
        run: (o) => {
            let root = mk('C-cpfd-a')
            put(root, { 'src/a.txt': 'a' })
            let fsx = injFs({ createReadStream: throwIf('createReadStream', () => true, (s) => nativeErr('EACCES', 'open', s)) })
            return fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, useSync: false, ...o })
        },
    },
    {
        id: 'C-fsCopyFileCore',
        rel: '',
        label: lb('fsCopyFile', 'copy file'),
        run: (o) => {
            let root = mk('C-cpf')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({ copyFileSync: throwIf('copyFileSync', () => true, (s, t) => nativeErr('EPERM', 'copyfile', s, t)) })
            return fsCopyFileCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsCopyFileCore(async)',
        rel: '',
        label: lb('fsCopyFile', 'copy file'),
        run: (o) => {
            let root = mk('C-cpf-a')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({ createReadStream: throwIf('createReadStream', () => true, (s) => nativeErr('EACCES', 'open', s)) })
            return fsCopyFileCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), { fs: fsx, path, useSync: false, ...o })
        },
    },
    {
        id: 'C-fsCreateFolderCore',
        label: lb('fsCreateFolder', 'create folder'),
        run: (o) => {
            let root = mk('C-mkd')
            let fsx = injFs({ mkdirSync: throwIf('mkdirSync', () => true, (p) => nativeErr('EPERM', 'mkdir', p)) })
            return fsCreateFolderCore(path.join(root, 'n'), { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsCreateFileCore',
        label: lb('fsCreateFile', 'create file'),
        run: (o) => {
            let root = mk('C-mkf')
            let fsx = injFs({ writeFileSync: throwIf('writeFileSync', () => true, (p) => nativeErr('EPERM', 'open', p)) })
            return fsCreateFileCore(path.join(root, 'n.txt'), 'x', { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsDeleteFileCore',
        label: lb('fsDeleteFile', 'delete file'),
        run: (o) => {
            let root = mk('C-delf')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({ unlinkSync: throwIf('unlinkSync', () => true, (p) => nativeErr('EBUSY', 'unlink', p)) })
            return fsDeleteFileCore(path.join(root, 'a.txt'), { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsDeleteFolderCore',
        label: lb('fsDeleteFolder', 'delete folder'),
        run: (o) => {
            let root = mk('C-deld')
            put(root, { 'd/a.txt': 'a' })
            let fsx = injFs({ rmSync: throwIf('rmSync', () => true, (p) => nativeErr('EPERM', 'rm', p)) })
            return fsDeleteFolderCore(path.join(root, 'd'), { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsCleanFolderCore',
        label: lb('fsCleanFolder', 'clean folder'),
        run: (o) => {
            let root = mk('C-cln')
            put(root, { 'd/a.txt': 'a' })
            let fsx = injFs({ readdirSync: throwIf('readdirSync', () => true, (p) => nativeErr('EACCES', 'scandir', p)) })
            return fsCleanFolderCore(path.join(root, 'd'), { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsRenameFileCore',
        label: lb('fsRenameFile', 'rename file'),
        run: (o) => {
            let root = mk('C-renf')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({ renameSync: throwIf('renameSync', () => true, (s, t) => nativeErr('EPERM', 'rename', s, t)) })
            return fsRenameFileCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsRenameFolderCore',
        label: lb('fsRenameFolder', 'rename folder'),
        run: (o) => {
            let root = mk('C-rend')
            put(root, { 'd/a.txt': 'a' })
            let fsx = injFs({ renameSync: throwIf('renameSync', () => true, (s, t) => nativeErr('EPERM', 'rename', s, t)) })
            return fsRenameFolderCore(path.join(root, 'd'), path.join(root, 'e'), { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsReadTextCore',
        label: lb('fsReadText', 'read file'),
        run: (o) => {
            let root = mk('C-rdt')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({ readFileSync: throwIf('readFileSync', () => true, (p) => nativeErr('EACCES', 'open', p)) })
            return fsReadTextCore(path.join(root, 'a.txt'), { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsReadTextCore(async)',
        label: lb('fsReadText', 'read file'),
        run: (o) => {
            let root = mk('C-rdta')
            put(root, { 'a.txt': 'a' })
            let fsx = { ...fs, promises: { readFile: async (p) => Promise.reject(nativeErr('EACCES', 'open', p)) } }
            return fsReadTextCore(path.join(root, 'a.txt'), { fs: fsx, useSync: false, ...o })
        },
    },
    {
        id: 'C-fsReadJsonCore(read)',
        label: lb('fsReadJson', 'read file'),
        run: (o) => {
            let root = mk('C-rdj')
            put(root, { 'a.json': '{}' })
            let fsx = injFs({ readFileSync: throwIf('readFileSync', () => true, (p) => nativeErr('EACCES', 'open', p)) })
            return fsReadJsonCore(path.join(root, 'a.json'), { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsReadJsonCore(async, read)',
        label: lb('fsReadJson', 'read file'),
        run: (o) => {
            let root = mk('C-rdja')
            put(root, { 'a.json': '{}' })
            let fsx = { ...fs, promises: { readFile: async (p) => Promise.reject(nativeErr('EACCES', 'open', p)) } }
            return fsReadJsonCore(path.join(root, 'a.json'), { fs: fsx, useSync: false, ...o })
        },
    },
    {
        id: 'C-fsReadJsonCore(async, parse)',
        label: lb('fsReadJson', 'parse json'),
        parse: true,
        run: (o) => {
            let root = mk('C-rdja-p')
            put(root, { 'bad.json': '{bad' })
            return fsReadJsonCore(path.join(root, 'bad.json'), { fs, useSync: false, ...o })
        },
    },
    {
        id: 'C-fsWriteTextCore',
        label: lb('fsWriteText', 'write file'),
        run: (o) => {
            let root = mk('C-wrt')
            let fsx = injFs({ writeFileSync: throwIf('writeFileSync', () => true, (p) => nativeErr('EPERM', 'open', p)) })
            return fsWriteTextCore(path.join(root, 'a.txt'), 'x', { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsAppendLineCore',
        label: lb('fsAppendLine', 'append line'),
        run: (o) => {
            let root = mk('C-apl')
            let fsx = injFs({ openSync: throwIf('openSync', () => true, (p) => nativeErr('EPERM', 'open', p)) })
            return fsAppendLineCore(path.join(root, 'a.txt'), 'x', { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsWriteJsonCore',
        label: lb('fsWriteJson', 'write json'),
        run: (o) => {
            let root = mk('C-wrjc')
            let fsx = injFs({ writeFileSync: throwIf('writeFileSync', () => true, (p) => nativeErr('EPERM', 'open', p)) })
            return fsWriteJsonCore(path.join(root, 'a.json'), { a: 1 }, { fs: fsx, ...o })
        },
    },
    {
        id: 'C-fsWriteJson(write)',
        label: lb('fsWriteJson', 'write json'),
        run: (o) => {
            let root = mk('C-wrj')
            put(root, { 'isdir.json': null }) //目標為資料夾: 寫檔得EISDIR(真實)
            return fsWriteJson(path.join(root, 'isdir.json'), { a: 1 }, o)
        },
    },
    {
        id: 'C-fsWriteJson(serialize)',
        label: lb('fsWriteJson', 'write json'),
        run: (o) => {
            let root = mk('C-wrj-s')
            let fp = path.join(root, 'a.json')
            return fsWriteJson(fp, {
                toJSON: () => {
                    throw nativeErr('EIO', 'read', fp)
                }
            }, o)
        },
    },

    //======== 包裝 12檔(實體fs造出原生錯誤) ========
    {
        id: 'W-fsCopyFolder',
        label: lb('fsCopyFolder', 'copy folder'),
        rel: 'a.txt', //目標之上層為檔案: 檔案a.txt之目標資料夾建立失敗(ENOTDIR)
        run: (o) => {
            let root = mk('W-cpfd')
            put(root, { 'src/a.txt': 'a', 'fileP.txt': 'p' })
            return fsCopyFolder(path.join(root, 'src'), path.join(root, 'fileP.txt', 'sub'), o)
        },
    },
    {
        id: 'W-fsCopyFolder(opt throws)',
        label: lb('fsCopyFolder', 'copy folder'),
        rel: '', //包裝展開opt之錯誤rel為''
        run: (o) => {
            let root = mk('W-cpfd-o')
            let opt = { ...o }
            Object.defineProperty(opt, 'fs', {
                enumerable: true,
                get() {
                    throw nativeErr('EACCES', 'open', path.join(root, 'x'))
                }
            })
            return fsCopyFolder(path.join(root, 'src'), path.join(root, 'tar'), opt)
        },
    },
    {
        id: 'W-fsCopyFile',
        rel: '',
        origCode: 'EEXIST', //上層為檔案: 系統之碼為EEXIST, 結果改ENOTDIR(R-FS-MKDIR-CHK-01規則2)
        label: lb('fsCopyFile', 'copy file'),
        run: (o) => {
            let root = mk('W-cpf')
            put(root, { 'a.txt': 'a', 'fileP.txt': 'p' })
            return fsCopyFile(path.join(root, 'a.txt'), path.join(root, 'fileP.txt', 'b.txt'), o)
        },
    },
    {
        id: 'W-fsCopyFile(opt throws)',
        rel: '',
        label: lb('fsCopyFile', 'copy file'),
        run: (o) => {
            let root = mk('W-cpf-o')
            let opt = { ...o }
            Object.defineProperty(opt, 'fs', {
                enumerable: true,
                get() {
                    throw nativeErr('EACCES', 'open', path.join(root, 'x'))
                }
            })
            return fsCopyFile(path.join(root, 'a.txt'), path.join(root, 'b.txt'), opt)
        },
    },
    {
        id: 'W-fsCreateFolder',
        label: lb('fsCreateFolder', 'create folder'),
        run: (o) => {
            let root = mk('W-mkd')
            put(root, { 'fileP.txt': 'p' })
            return fsCreateFolder(path.join(root, 'fileP.txt', 'sub'), o)
        },
    },
    {
        id: 'W-fsCreateFile',
        origCode: 'EEXIST', //上層為檔案: 系統之碼為EEXIST, 結果改ENOTDIR(R-FS-MKDIR-CHK-01規則2)
        label: lb('fsCreateFile', 'create file'),
        run: (o) => {
            let root = mk('W-mkf')
            put(root, { 'fileP.txt': 'p' })
            return fsCreateFile(path.join(root, 'fileP.txt', 'n.txt'), 'x', o)
        },
    },
    {
        id: 'W-fsCreateFile(opt throws)',
        label: lb('fsCreateFile', 'create file'),
        run: (o) => {
            let root = mk('W-mkf-o')
            let opt = { ...o }
            Object.defineProperty(opt, 'fs', {
                enumerable: true,
                get() {
                    throw nativeErr('EACCES', 'open', path.join(root, 'x'))
                }
            })
            return fsCreateFile(path.join(root, 'n.txt'), 'x', opt)
        },
    },
    {
        id: 'W-fsDeleteFile',
        winOnly: true, //holdLocked之不共用持檔(UV_FS_O_EXLOCK)只在Windows造成占用(外審B F12)
        label: lb('fsDeleteFile', 'delete file'),
        run: async (o) => {
            let root = mk('W-delf')
            put(root, { 'a.txt': 'a', 'sig': null })
            let h = await holdLocked(path.join(root, 'a.txt'), path.join(root, 'sig'))
            try {
                return fsDeleteFile(path.join(root, 'a.txt'), o)
            }
            finally {
                h.release()
                await h.exited
            }
        },
    },
    {
        id: 'W-fsDeleteFolder',
        winOnly: true,
        label: lb('fsDeleteFolder', 'delete folder'),
        run: async (o) => {
            let root = mk('W-deld')
            put(root, { 'd/a.txt': 'a', 'sig': null })
            let h = await holdLocked(path.join(root, 'd', 'a.txt'), path.join(root, 'sig'))
            try {
                return fsDeleteFolder(path.join(root, 'd'), o)
            }
            finally {
                h.release()
                await h.exited
            }
        },
    },
    {
        id: 'W-fsCleanFolder',
        winOnly: true,
        label: lb('fsCleanFolder', 'clean folder'),
        run: async (o) => {
            let root = mk('W-cln')
            put(root, { 'd/a.txt': 'a', 'sig': null })
            let h = await holdLocked(path.join(root, 'd', 'a.txt'), path.join(root, 'sig'))
            try {
                return fsCleanFolder(path.join(root, 'd'), o)
            }
            finally {
                h.release()
                await h.exited
            }
        },
    },
    {
        id: 'W-fsRenameFile',
        origCode: 'EEXIST', //上層為檔案: 系統之碼為EEXIST, 結果改ENOTDIR(R-FS-MKDIR-CHK-01規則2)
        label: lb('fsRenameFile', 'rename file'),
        run: (o) => {
            let root = mk('W-renf')
            put(root, { 'a.txt': 'a', 'fileP.txt': 'p' })
            return fsRenameFile(path.join(root, 'a.txt'), path.join(root, 'fileP.txt', 'b.txt'), o)
        },
    },
    {
        id: 'W-fsRenameFolder',
        origCode: 'EEXIST', //上層為檔案: 系統之碼為EEXIST, 結果改ENOTDIR(R-FS-MKDIR-CHK-01規則2)
        label: lb('fsRenameFolder', 'rename folder'),
        run: (o) => {
            let root = mk('W-rend')
            put(root, { 'd/a.txt': 'a', 'fileP.txt': 'p' })
            return fsRenameFolder(path.join(root, 'd'), path.join(root, 'fileP.txt', 'e'), o)
        },
    },
    {
        id: 'W-fsReadText',
        label: lb('fsReadText', 'read file'),
        run: (o) => {
            let root = mk('W-rdt')
            return fsReadText(path.join(root, 'nope.txt'), o)
        },
    },
    {
        id: 'W-fsReadJson(read)',
        label: lb('fsReadJson', 'read file'),
        run: (o) => {
            let root = mk('W-rdj')
            return fsReadJson(path.join(root, 'nope.json'), o)
        },
    },
    {
        id: 'W-fsReadJson(parse)',
        label: lb('fsReadJson', 'parse json'),
        parse: true, //既有之解析失敗(SyntaxError, 無code): 不經fsErrCode之判準, 回傳固定之SyntaxError
        run: (o) => {
            let root = mk('W-rdj-p')
            put(root, { 'bad.json': '{bad' })
            return fsReadJson(path.join(root, 'bad.json'), o)
        },
    },
    {
        id: 'W-fsWriteText',
        label: lb('fsWriteText', 'write file'),
        run: (o) => {
            let root = mk('W-wrt')
            put(root, { 'isdir.txt': null })
            return fsWriteText(path.join(root, 'isdir.txt'), 'x', o)
        },
    },
    {
        id: 'W-fsAppendLine',
        origCode: 'EEXIST', //上層為檔案: 系統之碼為EEXIST, 結果改ENOTDIR(R-FS-MKDIR-CHK-01規則2)
        label: lb('fsAppendLine', 'append line'),
        run: (o) => {
            let root = mk('W-apl')
            put(root, { 'f.txt': 'a' })
            return fsAppendLine(path.join(root, 'f.txt', 'x.txt'), 'x', o) //上層為檔案: 建立上層資料夾之原生錯誤
        },
    },
]


//withLocked, 子行程以不共用方式持fp(實體之占用: 開檔、改名、刪除得EBUSY或EPERM)期間執行fn, 結束一律放開並等子行程結束
let withLocked = async (root, fp, fn) => {
    put(root, { 'sig': null })
    let h = await holdLocked(fp, path.join(root, 'sig'))
    try {
        return fn()
    }
    finally {
        h.release()
        await h.exited
    }
}


//rows2, 批2(ws1043c)全部16函數之表(T12批2): step為預期之detail.step(R-FS-DIAG-01規則5), rel為copy步之預期rel(undefined者detail無rel)
//  Core 8以注入之fs拋出原生錯誤(nativeErr, 替身實際拋出者之code與syscall為獨立之預期); 包裝8以實體檔案系統造出(上層為檔案、子行程以不共用方式持檔; 占用類以retries 0不重試)
let rows2 = [

    //======== Core 8檔(注入之fs拋出原生錯誤) ========
    {
        id: 'C-fsCopyFolderSafeCore',
        label: lb('fsCopyFolderSafe', 'copy folder'),
        step: 'copy',
        rel: 'sub/b.txt',
        run: (o) => {
            let root = mk('C2-cpfd')
            put(root, { 'src/a.txt': 'a', 'src/sub/b.txt': 'b' })
            let fsx = injFs({ copyFileSync: throwIf('copyFileSync', (s) => path.basename(s) === 'b.txt', (s, t) => nativeErr('EPERM', 'copyfile', s, t)) })
            return fsCopyFolderSafeCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsCopyFileSafeCore',
        label: lb('fsCopyFileSafe', 'copy file'),
        step: 'copy',
        run: (o) => {
            let root = mk('C2-cpf')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({ copyFileSync: throwIf('copyFileSync', () => true, (s, t) => nativeErr('EPERM', 'copyfile', s, t)) })
            return fsCopyFileSafeCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsDeleteFileSafeCore',
        label: lb('fsDeleteFileSafe', 'delete file'),
        step: 'delete',
        run: (o) => {
            let root = mk('C2-delf')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({ unlinkSync: throwIf('unlinkSync', () => true, (p) => nativeErr('EBUSY', 'unlink', p)) })
            return fsDeleteFileSafeCore(path.join(root, 'a.txt'), { fs: fsx, retries: 0, ...o })
        },
    },
    {
        id: 'C-fsDeleteFolderSafeCore',
        label: lb('fsDeleteFolderSafe', 'delete folder'),
        step: 'delete',
        run: (o) => {
            let root = mk('C2-deld')
            put(root, { 'd/a.txt': 'a' })
            let fsx = injFs({ rmSync: throwIf('rmSync', () => true, (p) => nativeErr('EBUSY', 'rmdir', p)) })
            return fsDeleteFolderSafeCore(path.join(root, 'd'), { fs: fsx, path, retries: 0, ...o })
        },
    },
    {
        id: 'C-fsRenameFileSafeCore',
        label: lb('fsRenameFileSafe', 'rename file'),
        step: 'commit',
        run: (o) => {
            let root = mk('C2-renf')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({ renameSync: throwIf('renameSync', () => true, (s, t) => nativeErr('EXDEV', 'rename', s, t)) })
            return fsRenameFileSafeCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsRenameFolderSafeCore',
        label: lb('fsRenameFolderSafe', 'rename folder'),
        step: 'commit',
        run: (o) => {
            let root = mk('C2-rend')
            put(root, { 'd/a.txt': 'a' })
            let fsx = injFs({ renameSync: throwIf('renameSync', () => true, (s, t) => nativeErr('EXDEV', 'rename', s, t)) })
            return fsRenameFolderSafeCore(path.join(root, 'd'), path.join(root, 'e'), { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsWriteTextAtomicCore',
        label: lb('fsWriteTextAtomic', 'write file'),
        step: 'write',
        run: (o) => {
            let root = mk('C2-wta')
            let fsx = injFs({ writeFileSync: throwIf('writeFileSync', () => true, (p) => nativeErr('EPERM', 'open', p)) })
            return fsWriteTextAtomicCore(path.join(root, 'a.txt'), 'x', { fs: fsx, path, ...o })
        },
    },
    {
        id: 'C-fsWriteBufferAtomicCore',
        label: lb('fsWriteBufferAtomic', 'write file'),
        step: 'write',
        run: (o) => {
            let root = mk('C2-wba')
            let fsx = injFs({ writeFileSync: throwIf('writeFileSync', () => true, (p) => nativeErr('EACCES', 'open', p)) })
            return fsWriteBufferAtomicCore(path.join(root, 'a.bin'), new Uint8Array([1, 2]), { fs: fsx, path, ...o })
        },
    },

    //======== 包裝 8檔(實體檔案系統) ========
    {
        id: 'W-fsCopyFolderSafe',
        winOnly: true, //withLocked之不共用持檔只在Windows造成占用(外審B F12)
        codes: ['EBUSY', 'EPERM'], //占用之碼(外審B F10: 實體fs者之獨立預期)
        label: lb('fsCopyFolderSafe', 'copy folder'),
        step: 'copy',
        rel: 'a.txt',
        run: (o) => {
            let root = mk('W2-cpfd')
            put(root, { 'src/a.txt': 'a' })
            return withLocked(root, path.join(root, 'src', 'a.txt'), () => fsCopyFolderSafe(path.join(root, 'src'), path.join(root, 'tar'), { retries: 0, ...o }))
        },
    },
    {
        id: 'W-fsCopyFileSafe',
        codes: ['ENOTDIR'], //上層為檔案而建立上層資料夾: 系統之碼為EEXIST, 結果改ENOTDIR(R-FS-MKDIR-CHK-01規則2)
        origCode: 'EEXIST',
        label: lb('fsCopyFileSafe', 'copy file'),
        step: 'prepare',
        run: (o) => {
            let root = mk('W2-cpf')
            put(root, { 'a.txt': 'a', 'fileP.txt': 'p' })
            return fsCopyFileSafe(path.join(root, 'a.txt'), path.join(root, 'fileP.txt', 'b.txt'), o)
        },
    },
    {
        id: 'W-fsDeleteFileSafe',
        winOnly: true,
        codes: ['EBUSY', 'EPERM'],
        label: lb('fsDeleteFileSafe', 'delete file'),
        step: 'delete',
        run: (o) => {
            let root = mk('W2-delf')
            put(root, { 'a.txt': 'a' })
            return withLocked(root, path.join(root, 'a.txt'), () => fsDeleteFileSafe(path.join(root, 'a.txt'), { retries: 0, ...o }))
        },
    },
    {
        id: 'W-fsDeleteFolderSafe',
        winOnly: true,
        codes: ['EBUSY', 'EPERM'],
        label: lb('fsDeleteFolderSafe', 'delete folder'),
        step: 'delete',
        run: (o) => {
            let root = mk('W2-deld')
            put(root, { 'd/a.txt': 'a' })
            return withLocked(root, path.join(root, 'd', 'a.txt'), () => fsDeleteFolderSafe(path.join(root, 'd'), { retries: 0, ...o }))
        },
    },
    {
        id: 'W-fsRenameFileSafe',
        winOnly: true,
        codes: ['EBUSY', 'EPERM'],
        label: lb('fsRenameFileSafe', 'rename file'),
        step: 'commit',
        run: (o) => {
            let root = mk('W2-renf')
            put(root, { 'a.txt': 'a' })
            return withLocked(root, path.join(root, 'a.txt'), () => fsRenameFileSafe(path.join(root, 'a.txt'), path.join(root, 'b.txt'), { retries: 0, ...o }))
        },
    },
    {
        id: 'W-fsRenameFolderSafe',
        codes: ['ENOTDIR'],
        origCode: 'EEXIST',
        label: lb('fsRenameFolderSafe', 'rename folder'),
        step: 'prepare',
        run: (o) => {
            let root = mk('W2-rend')
            put(root, { 'd/a.txt': 'a', 'fileP.txt': 'p' })
            return fsRenameFolderSafe(path.join(root, 'd'), path.join(root, 'fileP.txt', 'e'), o)
        },
    },
    {
        id: 'W-fsWriteTextAtomic',
        winOnly: true,
        codes: ['EBUSY', 'EPERM'],
        label: lb('fsWriteTextAtomic', 'write file'),
        step: 'commit',
        run: (o) => {
            let root = mk('W2-wta')
            put(root, { 'a.txt': 'old' })
            return withLocked(root, path.join(root, 'a.txt'), () => fsWriteTextAtomic(path.join(root, 'a.txt'), 'new', { retries: 0, ...o }))
        },
    },
    {
        id: 'W-fsWriteBufferAtomic',
        codes: ['ENOTDIR'],
        origCode: 'EEXIST',
        label: lb('fsWriteBufferAtomic', 'write file'),
        step: 'prepare',
        run: (o) => {
            let root = mk('W2-wba')
            put(root, { 'fileP.txt': 'p' })
            return fsWriteBufferAtomic(path.join(root, 'fileP.txt', 'a.bin'), new Uint8Array([1]), o)
        },
    },
]


//isWarn, isDiag, funLog之第2引數區分警告({ fn, reason, key })與診斷({ errType, errCode })(R-FS-DIAG-01規則1, 主控裁示2)
let isWarn = (a) => a[1] !== null && typeof a[1] === 'object' && 'reason' in a[1]
let isDiag = (a) => a[1] !== null && typeof a[1] === 'object' && 'errType' in a[1]


//countedGetter, 以存取器提供opt.funLog並計其被讀之次數(同一次讀取: getter只被呼叫一次)
let countedGetter = (o, f) => {
    let st = { n: 0 }
    Object.defineProperty(o, 'funLog', {
        enumerable: true,
        get() {
            st.n++
            return f
        },
    })
    return st
}


describe(`fs結果物件之診斷出口(R-FS-DIAG-01)`, function() {

    this.timeout(60000)

    after(function() {
        removeSandbox(fdBase)
    })

    //======== T12: 批1全部站點之表驅動 ========
    describe(`T12 批1全部站點: funLog恰1次、label逐字、safe為{ errType, errCode }、detail遮罩路徑、結果物件與未給出口時逐字相同`, function() {

        for (let row of rows) {
            it(`${row.id}`, async function() {
                if (row.winOnly && process.platform !== 'win32') {
                    this.skip() //不共用之持檔只在Windows造成占用(外審B F12)
                }
                //T1: 未給出口 → console皆未被呼叫(預設靜默)
                let { r: r0, out } = await spyConsole(() => row.run({}))
                assert.strict.deepStrictEqual(out, [], 'default must be silent')

                //funLog
                let lg = mkLog()
                thrownLog.length = 0
                let r1 = await row.run({ funLog: lg.funLog })
                let thrown = thrownLog.length > 0 ? thrownLog[0] : null //注入之替身實際拋出之原生錯誤(實體fs造出者為null)

                //R-FS-DIAG-01規則8: 回傳值逐字不變(訊息字面、code、鍵集合)
                assert.strict.deepStrictEqual(shape(r1), shape(r0))
                if (row.parse) {
                    assert.strict.deepStrictEqual([r1.error instanceof SyntaxError, r1.error.message], [true, 'invalid json: must be a valid JSON text'])
                }
                else {
                    //R-FS-ERRMSG-01: 原生錯誤淨化為固定詞彙加碼, 只保留code
                    assert.ok(r1.error instanceof Error, 'error must be an Error')
                    assert.ok(/^operation failed \(code [A-Z]+\)$/.test(r1.error.message), 'fixed message')
                    assert.strict.deepStrictEqual(Object.keys(r1.error), ['code'])
                    //獨立之預期(外審B第12條): 替身拋出者之code即回傳之code(不以同一實作之靜默結果為基準)
                    if (thrown !== null) {
                        assert.strict.deepStrictEqual(r1.error.code, thrown.code)
                        assert.strict.deepStrictEqual(r1.error.message, `operation failed (code ${thrown.code})`)
                    }
                    if (row.origCode) {
                        assert.strict.deepStrictEqual(r1.error.code, 'ENOTDIR')
                    }
                }
                let origCode = row.origCode || (row.parse ? undefined : r1.error.code) //診斷之錯誤碼: 改碼之列為系統之原碼, 其餘與回傳相同

                //R-FS-DIAG-01規則1、6: funLog恰1次, 以(label, safe, detail)呼叫
                assert.strict.deepStrictEqual(lg.calls.length, 1, 'funLog once')
                let [label, safe, detail] = lg.calls[0]
                assert.strict.deepStrictEqual(lg.calls[0].length, 3)

                //規則3: label逐字
                assert.strict.deepStrictEqual(label, row.label)

                //規則4: safe只有{ errType, errCode }, errCode為原錯誤之code(與回傳之code相同, 改碼之列除外)
                if (row.parse) {
                    assert.strict.deepStrictEqual(safe, { errType: 'SyntaxError' }) //diag.brief: 無code者不帶errCode
                }
                else {
                    assert.strict.deepStrictEqual(safe, { errType: 'Error', errCode: origCode })
                }

                //規則5: detail為原錯誤(遮罩副本), 走訪樹者為{ rel, err }; 不含夾具之絕對路徑
                if (row.rel !== undefined) {
                    assert.strict.deepStrictEqual(Object.keys(detail).sort(), ['err', 'rel'])
                    assert.strict.deepStrictEqual(detail.rel, row.rel)
                    assert.ok(detail.err instanceof Error, 'detail.err must be an Error')
                    assert.strict.deepStrictEqual(detail.err.code, origCode)
                }
                else {
                    assert.ok(detail instanceof Error, 'detail must be an Error')
                    if (!row.parse) {
                        assert.strict.deepStrictEqual(detail.code, origCode)
                    }
                }
                //規則5: detail之錯誤為原錯誤(保有syscall; 淨化後之Error只有code), 替身拋出者之syscall逐字相同(外審B第2、12條)
                if (!row.parse) {
                    let de = row.rel !== undefined ? detail.err : detail
                    assert.ok(typeof de.syscall === 'string' && de.syscall !== '', 'detail must be the original error with syscall')
                    if (thrown !== null) {
                        assert.strict.deepStrictEqual([de.code, de.syscall], [thrown.code, thrown.syscall])
                    }
                }
                assert.ok(noAbs(detail), 'detail must not contain the absolute path')
            })
        }

    })

    //======== T2: 細節之內容與遮罩 ========
    it(`T2 should hand (label, safe, { rel, err }) once to funLog with syscall kept and path, dest masked, for a nested copy failure of fsCopyFolderCore`, function() {
        let root = mk('T2')
        put(root, { 'src/a.txt': 'a', 'src/sub/b.txt': 'b' })
        let fsx = injFs({ copyFileSync: throwIf('copyFileSync', (s) => path.basename(s) === 'b.txt', (s, t) => nativeErr('EPERM', 'copyfile', s, t)) })
        let lg = mkLog()
        let r = fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, funLog: lg.funLog })
        //R-FS-ERRMSG-01: 回傳值不帶路徑
        assert.strict.deepStrictEqual([r.error.message, r.error.code, Object.keys(r.error)], ['operation failed (code EPERM)', 'EPERM', ['code']])
        assert.strict.deepStrictEqual(lg.calls.length, 1)
        let [label, safe, detail] = lg.calls[0]
        assert.strict.deepStrictEqual(label, '[wsemi fsCopyFolder] can not copy folder')
        assert.strict.deepStrictEqual(safe, { errType: 'Error', errCode: 'EPERM' })
        assert.strict.deepStrictEqual(detail.rel, 'sub/b.txt')
        assert.strict.deepStrictEqual([detail.err.syscall, detail.err.path, detail.err.dest], ['copyfile', '***', '***'])
        assert.ok(noAbs(detail), 'no absolute path in the detail')
        //規則5: 不得以兄弟欄位另交絕對路徑
        assert.strict.deepStrictEqual(Object.keys(detail).sort(), ['err', 'rel'])
    })

    //======== T3: logDetail ========
    it(`T3 should console.log (label, masked detail) exactly once with opt.logDetail true, for a Core and a wrapper`, async function() {
        for (let id of ['C-fsCopyFolderCore', 'W-fsReadText']) {
            let row = rows.find((v) => v.id === id)
            let { out } = await spyConsole(() => row.run({ logDetail: true }))
            assert.strict.deepStrictEqual(out.length, 1, id)
            assert.strict.deepStrictEqual(out[0][0], 'log', id)
            assert.strict.deepStrictEqual(out[0][1].length, 2, id)
            assert.strict.deepStrictEqual(out[0][1][0], row.label, id)
            assert.ok(noAbs(out[0][1][1]), `${id}: no absolute path`)
        }
    })

    //======== T4: 出口與opt之敵意 ========
    describe(`T4 the exit and opt being hostile must not change the result object nor leave an unhandled rejection`, function() {

        let rowCore = rows.find((v) => v.id === 'C-fsReadTextCore')
        let rowWrap = rows.find((v) => v.id === 'W-fsReadText')

        it(`funLog throws synchronously`, async function() {
            let r0 = await rowCore.run({})
            let { r, n } = await withUnhandled(() => rowCore.run({
                funLog: () => {
                    throw new Error('boom')
                }
            }))
            assert.strict.deepStrictEqual(shape(r), shape(r0))
            assert.strict.deepStrictEqual(n, 0)
        })

        it(`funLog returns a rejected Promise (sync and useSync:false)`, async function() {
            for (let id of ['C-fsReadTextCore', 'C-fsCopyFileCore(async)']) {
                let row = rows.find((v) => v.id === id)
                let r0 = await row.run({})
                let { r, n } = await withUnhandled(() => row.run({ funLog: () => Promise.reject(new Error('rej')) }))
                assert.strict.deepStrictEqual(shape(r), shape(r0), id)
                assert.strict.deepStrictEqual(n, 0, id)
            }
        })

        it(`a getter of opt.funLog / opt.logDetail that throws is treated as not given`, async function() {
            let r0 = await rowCore.run({})
            let root = mk('T4-gt')
            put(root, { 'a.txt': 'a' })
            let o = { fs: injFs({ readFileSync: throwIf('readFileSync', () => true, (p) => nativeErr('EACCES', 'open', p)) }) }
            Object.defineProperty(o, 'funLog', {
                enumerable: true,
                get() {
                    throw new Error('g')
                }
            })
            Object.defineProperty(o, 'logDetail', {
                enumerable: true,
                get() {
                    throw new Error('g')
                }
            })
            let { r, out } = await spyConsole(() => fsReadTextCore(path.join(root, 'a.txt'), o))
            assert.strict.deepStrictEqual(shape(r), shape(r0))
            assert.strict.deepStrictEqual(out, [])
        })

        it(`a revoked Proxy as opt of a wrapper is treated as not given (same result as no opt, silent)`, async function() {
            let r0 = await rowWrap.run({})
            let root = mk('T4-rv')
            let { r, out } = await spyConsole(() => fsReadText(path.join(root, 'nope.txt'), revoked()))
            assert.strict.deepStrictEqual(shape(r), shape(r0))
            assert.strict.deepStrictEqual(out, [])
        })

        it(`a non-plain opt of a Core is not read at all (R-FS-DEPS-01 rule 7): the deps error, funLog not called`, async function() {
            class Opt {}
            let lg = mkLog()
            let o = Object.assign(new Opt(), { fs, funLog: lg.funLog })
            let root = mk('T4-np')
            let r = fsReadTextCore(path.join(root, 'nope.txt'), o)
            assert.strict.deepStrictEqual(r, { error: 'invalid opt.fs: must be an object providing readFileSync' })
            assert.strict.deepStrictEqual(lg.calls.length, 0)
        })

        it(`non-true logDetail ('true', 1) and non-function funLog ('x', {}) are treated as not given (K3)`, async function() {
            for (let o of [{ logDetail: 'true' }, { logDetail: 1 }, { funLog: 'x' }, { funLog: {} }]) {
                let { out } = await spyConsole(() => rowWrap.run(o))
                assert.strict.deepStrictEqual(out, [], JSON.stringify(o))
            }
        })

    })

    //======== T5: 非同步之時點 ========
    it(`T5 should call funLog before the returned Promise resolves with useSync:false (a real asynchronous ENOENT of the write stream)`, async function() {
        for (let which of ['file', 'folder']) {
            let root = mk(`T5-${which}`)
            put(root, which === 'file' ? { 'a.txt': 'a' } : { 'src/a.txt': 'a' })
            let missing = path.join(root, 'nope', 'x.txt')
            let fsx = injFs({ createWriteStream: () => fs.createWriteStream(missing) })
            let seq = []
            let opt = {
                fs: fsx,
                path,
                useSync: false,
                funLog: () => {
                    seq.push('diag')
                }
            }
            let p = which === 'file' ? fsCopyFileCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), opt) : fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), opt)
            let r = await p.then((v) => {
                seq.push('resolved')
                return v
            })
            assert.strict.deepStrictEqual(r.error.message, 'operation failed (code ENOENT)', which)
            assert.strict.deepStrictEqual(seq, ['diag', 'resolved'], which)
        }
    })

    //======== T6: 深層失敗只出一次 ========
    it(`T6 should call funLog only once for a failure three folders deep (sync and async)`, async function() {
        for (let useSync of [true, false]) {
            let root = mk(`T6-${useSync}`)
            put(root, { 'src/l1/l2/l3/d.txt': 'd', 'src/l1/x.txt': 'x' })
            let over = useSync
                ? { copyFileSync: throwIf('copyFileSync', (s) => path.basename(s) === 'd.txt', (s, t) => nativeErr('EPERM', 'copyfile', s, t)) }
                : { createReadStream: throwIf('createReadStream', (s) => path.basename(s) === 'd.txt', (s) => nativeErr('EACCES', 'open', s)) }
            let lg = mkLog()
            let r = await fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: injFs(over), path, useSync, funLog: lg.funLog })
            assert.ok(r.error instanceof Error, `${useSync}: error`)
            assert.strict.deepStrictEqual(lg.calls.length, 1, `${useSync}: once`)
            assert.strict.deepStrictEqual(lg.calls[0][2].rel, 'l1/l2/l3/d.txt', `${useSync}: rel`)
        }
    })

    //======== T7: 非原生錯誤不出 ========
    describe(`T7 should not call funLog for the package's own fixed messages and non-native errors`, function() {

        let cases = [
            {
                name: 'overlap (fpTar inside fpSrc)',
                run: (o) => {
                    let root = mk('T7-ov')
                    put(root, { 'src/a.txt': 'a' })
                    return fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'src', 'in'), { fs, path, ...o })
                },
            },
            {
                name: 'a link in the source',
                run: (o) => {
                    let root = mk('T7-lk')
                    put(root, { 'src/a.txt': 'a', 'other/b.txt': 'b' })
                    makeLink(path.join(root, 'other'), path.join(root, 'src', 'lk'))
                    return fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs, path, ...o })
                },
            },
            {
                name: 'invalid path (empty string)',
                run: (o) => fsReadText('', o),
            },
            {
                name: 'missing deps (fs: {})',
                run: (o) => fsReadTextCore('x.txt', { fs: {}, ...o }),
            },
            {
                name: 'the injected fs throws a string',
                run: (o) => fsReadTextCore('x.txt', {
                    fs: injFs({
                        readFileSync: () => {
                            throw 'boom' //eslint-disable-line no-throw-literal
                        }
                    }),
                    ...o
                }),
            },
            {
                name: 'the injected fs throws a TypeError without code',
                run: (o) => fsReadTextCore('x.txt', {
                    fs: injFs({
                        readFileSync: () => {
                            throw new TypeError('t')
                        }
                    }),
                    ...o
                }),
            },
            {
                name: 'the injected fs throws an Error whose code starts with E_ (not a Node native code)',
                run: (o) => fsReadTextCore('x.txt', {
                    fs: injFs({
                        readFileSync: () => {
                            throw Object.assign(new Error('c'), { code: 'E_CUSTOM' })
                        }
                    }),
                    ...o
                }),
            },
            {
                name: 'the folder to create is an existing file (fixed message of fsCreateFolder)',
                run: (o) => {
                    let root = mk('T7-ff')
                    put(root, { 'f.txt': 'f' })
                    return fsCreateFolder(path.join(root, 'f.txt'), o)
                },
            },
        ]

        for (let c of cases) {
            it(c.name, async function() {
                let r0 = await c.run({})
                let lg = mkLog()
                let r = await c.run({ funLog: lg.funLog })
                assert.ok(r.error, 'an error')
                assert.strict.deepStrictEqual(shape(r), shape(r0))
                assert.strict.deepStrictEqual(lg.calls.length, 0)
            })
        }

    })

    //======== T8: 憑證遮罩之鑑別 ========
    it(`T8 should mask credentials in the native error message (URL userinfo, password=) and keep a message without them as is`, function() {
        let mkE = (msg) => Object.assign(new Error(msg), { code: 'EACCES', syscall: 'open' })
        let run = (e) => {
            let lg = mkLog()
            fsReadTextCore('x.txt', {
                fs: injFs({
                    readFileSync: () => {
                        throw e
                    }
                }),
                funLog: lg.funLog
            })
            return lg.calls[0][2]
        }
        let d1 = run(mkE(`EACCES: permission denied, open 'https://u:pw1234@h/x'`))
        let d2 = run(mkE(`EACCES: permission denied, open 'password=abc9876.txt'`))
        let d3 = run(mkE(`EACCES: permission denied, open 'plain-name.txt'`))
        assert.ok(!texts(d1).includes('pw1234') && d1.message.includes('***'), 'URL userinfo masked')
        assert.ok(!texts(d2).includes('abc9876') && d2.message.includes('***'), 'password= masked')
        assert.strict.deepStrictEqual(d3.message, `EACCES: permission denied, open 'plain-name.txt'`)
    })

    //======== T9: rel ========
    it(`T9 should give rel as 'a.txt' for a root item, 'sub/b.txt' for a nested item and '' for listing the root (sync and async)`, async function() {
        for (let useSync of [true, false]) {
            let mkOver = (pick) => useSync
                ? { copyFileSync: throwIf('copyFileSync', pick, (s, t) => nativeErr('EPERM', 'copyfile', s, t)) }
                : { createReadStream: throwIf('createReadStream', pick, (s) => nativeErr('EACCES', 'open', s)) }
            let got = []
            for (let [name, over] of [
                ['a.txt', mkOver((s) => path.basename(s) === 'a.txt')],
                ['b.txt', mkOver((s) => path.basename(s) === 'b.txt')],
                ['root', {
                    readdirSync: (p, ...a) => {
                        if (path.basename(p) === 'src') {
                            throw nativeErr('EACCES', 'scandir', p)
                        }
                        return fs.readdirSync(p, ...a)
                    }
                }],
            ]) {
                let root = mk(`T9-${useSync}-${name}`)
                put(root, { 'src/a.txt': 'a', 'src/sub/b.txt': 'b' })
                let lg = mkLog()
                await fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: injFs(over), path, useSync, funLog: lg.funLog })
                got.push(lg.calls.length === 1 ? lg.calls[0][2].rel : `<${lg.calls.length} calls>`)
            }
            assert.strict.deepStrictEqual(got, ['a.txt', 'sub/b.txt', ''], `useSync ${useSync}`)
        }
    })

    //======== T11: 目標子資料夾建立失敗之碼(R-FS-MKDIR-CHK-01) ========
    describe(`T11 a failure to create a target sub folder must be returned with its own code (R-FS-MKDIR-CHK-01)`, function() {

        let mkdirEperm = () => injFs({ mkdirSync: throwIf('mkdirSync', (p) => ['empty', 'sub'].includes(path.basename(p)), (p) => nativeErr('EPERM', 'mkdir', p)) })

        for (let [kind, files] of [['an empty sub folder', { 'src/a.txt': 'a', 'src/empty': null }], ['a sub folder with a file', { 'src/a.txt': 'a', 'src/sub/b.txt': 'b' }]]) {
            for (let mode of ['sync', 'async', 'safe']) {
                it(`${kind}, ${mode}: error.code EPERM (not success, not ENOENT)`, async function() {
                    let root = mk(`T11-${mode}-${files['src/empty'] === null ? 'e' : 's'}`)
                    put(root, files)
                    let src = path.join(root, 'src')
                    let tar = path.join(root, 'tar')
                    let r = null
                    if (mode === 'safe') {
                        r = fsCopyFolderSafeCore(src, tar, { fs: mkdirEperm(), path })
                    }
                    else {
                        r = await fsCopyFolderCore(src, tar, { fs: mkdirEperm(), path, useSync: mode === 'sync' })
                    }
                    assert.ok(r.error instanceof Error, 'an Error')
                    assert.strict.deepStrictEqual([r.error.message, r.error.code], ['operation failed (code EPERM)', 'EPERM'])
                })
            }
        }

    })

})


//======== 外審B、C之修正(ws1043b) ========
//  各案以「修前(外審時之審查副本)會紅、修後綠」為鑑別; 預期取自規則之字句與修前(HEAD)之說明字串, 不取被測實作之輸出
describe(`R-FS-DIAG-01 corrections after the external reviews (ws1043b)`, function() {

    this.timeout(60000)

    after(function() {
        removeSandbox(fdBase)
    })

    //B1(外審B第1條): 先組回傳值再出診斷, 原錯誤之code只讀一次(規則8: 回傳值逐字不變)
    it(`B1 a code getter answering 'ENOENT' once then undefined still gives the sanitized error with keys ['code'] and one diag`, function() {
        let root = mk('B1-g')
        put(root, { 'a.txt': 'a' })
        let n = 0
        let e = new Error(`ENOENT: no such file or directory, open '${path.join(root, 'a.txt')}'`)
        e.syscall = 'open'
        Object.defineProperty(e, 'code', {
            configurable: true,
            get() {
                n++
                return n === 1 ? 'ENOENT' : undefined
            }
        })
        let lg = mkLog()
        let r = fsReadTextCore(path.join(root, 'a.txt'), {
            fs: injFs({
                readFileSync: () => {
                    throw e
                }
            }),
            funLog: lg.funLog
        })
        assert.ok(r.error instanceof Error && r.error !== e, 'a new Error, not the original')
        assert.strict.deepStrictEqual([r.error.message, r.error.code, Object.keys(r.error)], ['operation failed (code ENOENT)', 'ENOENT', ['code']])
        assert.strict.deepStrictEqual(lg.calls.length, 1)
    })

    it(`B1 funLog changing the original error (closure) must not change the returned code`, function() {
        let root = mk('B1-m')
        put(root, { 'a.txt': 'a' })
        let e = nativeErr('EACCES', 'open', path.join(root, 'a.txt'))
        let r = fsReadTextCore(path.join(root, 'a.txt'), {
            fs: injFs({
                readFileSync: () => {
                    throw e
                }
            }),
            funLog: () => {
                e.code = 'EPERM'
            }
        })
        assert.strict.deepStrictEqual([r.error.message, r.error.code], ['operation failed (code EACCES)', 'EACCES'])
    })

    //B2(外審B第2條): 內層已淨化而再拋出者(prepareGuard建立目標), 診斷交原錯誤(保有syscall), 規則5、6
    it(`B2 creating fpTar inside fpSrc (excluded by funSkip) fails: detail.err is the original mkdir error (sync and async)`, async function() {
        for (let useSync of [true, false]) {
            let root = mk(`B2-${useSync}`)
            put(root, { 'src/a.txt': 'a' })
            let fsx = injFs({ mkdirSync: throwIf('mkdirSync', (p) => path.basename(p) === 'out', (p) => nativeErr('EPERM', 'mkdir', p)) })
            let lg = mkLog()
            let r = await fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'src', 'out'), { fs: fsx, path, useSync, funSkip: (rel) => rel === 'out', funLog: lg.funLog })
            assert.strict.deepStrictEqual([r.error.message, r.error.code], ['operation failed (code EPERM)', 'EPERM'], `useSync ${useSync}`)
            assert.strict.deepStrictEqual(lg.calls.length, 1, `useSync ${useSync}: once`)
            let d = lg.calls[0][2]
            assert.strict.deepStrictEqual([d.rel, d.err.syscall, d.err.code], ['', 'mkdir', 'EPERM'], `useSync ${useSync}: original error`)
        }
    })

    //B3(外審B第3條): 以mergeInject展開opt之包裝, Core與包裝之catch共用入口之快照(規則7)
    describe(`B3 wrappers spreading opt use the entry snapshot of funLog (a getter answering f1 first, f2 later)`, function() {

        let mkOpt = (extraThrow) => {
            let f1 = mkLog()
            let f2 = mkLog()
            let n = 0
            let o = {}
            Object.defineProperty(o, 'funLog', {
                enumerable: true,
                get() {
                    n++
                    return n === 1 ? f1.funLog : f2.funLog
                }
            })
            if (extraThrow) {
                Object.defineProperty(o, 'x', {
                    enumerable: true,
                    get() {
                        throw nativeErr('EACCES', 'open', 'x')
                    }
                })
            }
            return { o, f1, f2 }
        }

        for (let id of ['W-fsCopyFolder', 'W-fsCopyFile', 'W-fsCreateFile']) {
            it(`${id}: a failure inside the Core calls f1 once and never f2`, async function() {
                let row = rows.find((v) => v.id === id)
                let { o, f1, f2 } = mkOpt(false)
                let r = await row.run(o)
                assert.ok(r.error instanceof Error, 'an Error')
                assert.strict.deepStrictEqual([f1.calls.length, f2.calls.length], [1, 0])
            })
        }

        for (let [name, run] of [
            ['fsCopyFolder', (root, o) => fsCopyFolder(path.join(root, 'src'), path.join(root, 'tar'), o)],
            ['fsCopyFile', (root, o) => fsCopyFile(path.join(root, 'a.txt'), path.join(root, 'b.txt'), o)],
            ['fsCreateFile', (root, o) => fsCreateFile(path.join(root, 'n.txt'), 'x', o)],
        ]) {
            it(`${name}: spreading opt throws a native error, the catch of the wrapper calls f1 once and never f2`, async function() {
                let root = mk(`B3-${name}`)
                put(root, { 'a.txt': 'a', 'src/a.txt': 'a' })
                let { o, f1, f2 } = mkOpt(true)
                let r = await run(root, o)
                assert.strict.deepStrictEqual([r.error.message, r.error.code], ['operation failed (code EACCES)', 'EACCES'])
                assert.strict.deepStrictEqual([f1.calls.length, f2.calls.length], [1, 0])
            })
        }

    })

    //B4(外審B第5條): Core對opt只判定一次(R-FS-DEPS-01規則7); 判定一次所需之getPrototypeOf次數K以同一判定實測, 陷阱於第K+1次起拋錯
    describe(`B4 a Core judges opt once: a Proxy opt whose getPrototypeOf throws after one judgment still gives the injected fs`, function() {

        let hostile = (target) => {
            let k = 0
            let probe = new Proxy(target, {
                getPrototypeOf(t) {
                    k++
                    return Reflect.getPrototypeOf(t)
                }
            })
            fsDepsOpt(probe, ['fs'])
            assert.ok(k >= 1, 'one judgment must read the prototype (otherwise this case has no power)')
            let n = 0
            return new Proxy(target, {
                getPrototypeOf(t) {
                    n++
                    if (n > k) {
                        throw new Error('second judgment')
                    }
                    return Reflect.getPrototypeOf(t)
                }
            })
        }

        it(`fsReadTextCore reads the file`, function() {
            let root = mk('B4-r')
            put(root, { 'a.txt': 'abc' })
            let r = fsReadTextCore(path.join(root, 'a.txt'), hostile({ fs }))
            assert.strict.deepStrictEqual(r, { success: 'abc' })
        })

        it(`fsWriteTextCore writes the file`, function() {
            let root = mk('B4-w')
            let fp = path.join(root, 'a.txt')
            let r = fsWriteTextCore(fp, 'xyz', hostile({ fs }))
            assert.strict.deepStrictEqual(r.error, undefined)
            assert.strict.deepStrictEqual(fs.readFileSync(fp, 'utf8'), 'xyz')
        })

        //外審B(ws1043c) F07: fsCreateFolderCore只以getOptReader判定opt一次(不另以fsDepsOpt判定), 原生錯誤之診斷仍交funLog
        it(`fsCreateFolderCore uses the injected fs and sends the diag of a native failure to funLog`, function() {
            let root = mk('B4-cf')
            let lg = mkLog()
            let fsx = injFs({ mkdirSync: throwIf('mkdirSync', () => true, (p) => nativeErr('EPERM', 'mkdir', p)) })
            let r = fsCreateFolderCore(path.join(root, 'n'), hostile({ fs: fsx, funLog: lg.funLog }))
            assert.strict.deepStrictEqual([r.error.message, r.error.code], ['operation failed (code EPERM)', 'EPERM'])
            assert.strict.deepStrictEqual(lg.calls.map((c) => [c[0], c[1]]), [[lb('fsCreateFolder', 'create folder'), { errType: 'Error', errCode: 'EPERM' }]])
        })

    })

    //B5(外審B第9條): at.rel先於組路徑(注入之path拋出者屬該項目); 以無拋錯之試跑數出(來源, 'b.txt')之呼叫次數, 於最末一次(走訪)拋出
    it(`B5 an injected path that throws while resolving b.txt gives rel 'b.txt' (sync: resolve, async: join)`, async function() {
        for (let [useSync, method] of [[true, 'resolve'], [false, 'join']]) {
            let runOnce = async (throwAt) => {
                let root = mk(`B5-${useSync}`)
                put(root, { 'src/a.txt': 'a', 'src/b.txt': 'b' })
                let src = path.join(root, 'src')
                let n = 0
                let pathx = {
                    ...path,
                    [method]: (...a) => {
                        if (a.length === 2 && a[0] === src && a[1] === 'b.txt') {
                            n++
                            if (n === throwAt) {
                                throw nativeErr('EINVAL', method, a[1])
                            }
                        }
                        return path[method](...a)
                    }
                }
                let lg = mkLog()
                let r = await fsCopyFolderCore(src, path.join(root, 'tar'), { fs, path: pathx, useSync, funLog: lg.funLog })
                return { r, lg, n }
            }
            let dry = await runOnce(0)
            assert.ok(dry.r.success && dry.n >= 1, `useSync ${useSync}: the walk must resolve b.txt`)
            let { r, lg } = await runOnce(dry.n)
            assert.strict.deepStrictEqual(r.error.message, 'operation failed (code EINVAL)', `useSync ${useSync}`)
            assert.strict.deepStrictEqual(lg.calls.length, 1, `useSync ${useSync}: once`)
            assert.strict.deepStrictEqual(lg.calls[0][2].rel, 'b.txt', `useSync ${useSync}: rel`)
        }
    })

    //外審B(ws1043c) F04: 非字串之項目(注入之readdirSync)於組路徑時拋出者, 出錯處為其所在之資料夾(不指向前一項目)
    //  同步版之事前核對(chkCopyTree)亦列舉該資料夾(其出錯處為''): 以無替換之試跑數出列舉sub之次數, 只於最末一次(走訪)回非字串之項目
    it(`F04 a non-string entry whose path can not be formed gives rel of its own folder, not the previous entry (sync: resolve, async: join)`, async function() {
        for (let [useSync, method] of [[true, 'resolve'], [false, 'join']]) {
            let runOnce = async (badAt) => {
                let root = mk(`F04-${useSync}`)
                put(root, { 'src/sub/a.txt': 'a' })
                let sub = path.join(root, 'src', 'sub')
                let n = 0
                let fsx = injFs({
                    readdirSync: (p, o) => {
                        if (o === undefined && path.resolve(p) === sub) {
                            n++
                            if (n === badAt) {
                                return ['a.txt', 7] //前一項目為字串, 其後為非字串之項目
                            }
                        }
                        return fs.readdirSync(p, o)
                    },
                })
                let pathx = {
                    ...path,
                    [method]: (...a) => {
                        if (a.some((v) => typeof v !== 'string')) {
                            throw nativeErr('EINVAL', method, 'x')
                        }
                        return path[method](...a)
                    }
                }
                let lg = mkLog()
                let r = await fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path: pathx, useSync, funLog: lg.funLog })
                return { r, lg, n }
            }
            let dry = await runOnce(0)
            assert.ok(dry.r.success && dry.n >= 1, `useSync ${useSync}: the walk must list sub`)
            let { r, lg } = await runOnce(dry.n)
            assert.strict.deepStrictEqual(r.error.message, 'operation failed (code EINVAL)', `useSync ${useSync}`)
            assert.strict.deepStrictEqual(lg.calls.map((c) => c[2].rel), ['sub'], `useSync ${useSync}: rel is the folder of the entry`)
        }
    })

    //funSkip之讀取拋出原生錯誤: 屬根之事前核對(rel為''), 經單一淨化點(規則5、6)
    it(`a getter of opt.funSkip throwing a native error gives the sanitized error and rel '' (sync and async)`, async function() {
        for (let useSync of [true, false]) {
            let root = mk(`BS-${useSync}`)
            put(root, { 'src/a.txt': 'a' })
            let lg = mkLog()
            let o = { fs, path, useSync, funLog: lg.funLog }
            Object.defineProperty(o, 'funSkip', {
                enumerable: true,
                get() {
                    throw nativeErr('EACCES', 'open', path.join(root, 'k'))
                }
            })
            let r = await fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), o)
            assert.strict.deepStrictEqual([r.error.message, r.error.code], ['operation failed (code EACCES)', 'EACCES'], `useSync ${useSync}`)
            assert.strict.deepStrictEqual(lg.calls.length, 1, `useSync ${useSync}: once`)
            assert.strict.deepStrictEqual(lg.calls[0][2].rel, '', `useSync ${useSync}: rel`)
        }
    })

    //B6(外審B第10條): fsCleanFolderCore建立目標之失敗即fsCreateFolderCore之結果(狀態不合: 固定訊息、代碼ENOTDIR, 不改為mkdir之碼; R-FS-STATEERR-01)
    it(`B6 fsCleanFolderCore: fd judged missing then found to be a file gives 'invalid fd: must be a folder or not exist' and no diag`, function() {
        let root = mk('B6')
        put(root, { 'f.txt': 'f' })
        let fd = path.join(root, 'f.txt')
        let first = true
        let fsx = injFs({
            lstatSync: (p, ...a) => {
                if (p === fd && first) {
                    first = false
                    throw nativeErr('ENOENT', 'lstat', p)
                }
                return fs.lstatSync(p, ...a)
            }
        })
        let lg = mkLog()
        let r = fsCleanFolderCore(fd, { fs: fsx, path, funLog: lg.funLog })
        assert.strict.deepStrictEqual([Object.keys(r), errShape(r.error)], [['error'], stateShape('invalid fd: must be a folder or not exist', 'ENOTDIR')])
        assert.strict.deepStrictEqual(lg.calls.length, 0)
        assert.strict.deepStrictEqual(fs.readFileSync(fd, 'utf8'), 'f')
    })

    //C1(外審C第2條, 判為不屬實之依據): 對外函數一律由原opt取診斷兩鍵(包裝經pickDiagOpt, fsWriteJson經fsDiagCtx), 兩者一致; Core以正規化後之opt取(見T4)
    //  R-DIAG-01規則34(破壞性變更第225項): 只讀一般物件之自有鍵, 類別實例之opt與只在原型上之鍵視為未給(兩者一致); 對照為一般物件
    it(`C1 public functions read the diag keys of opt alike: fsWriteText (wrapper) and fsWriteJson call funLog once for a plain object, and never for a class instance or an inherited key`, function() {
        class Opt {}
        let root = mk('C1')
        put(root, { 'isdir.txt': null, 'isdir.json': null })
        let got = []
        for (let run of [(o) => fsWriteText(path.join(root, 'isdir.txt'), 'x', o), (o) => fsWriteJson(path.join(root, 'isdir.json'), { a: 1 }, o)]) {
            for (let mkOpt of [(o) => o, (o) => Object.assign(new Opt(), o), (o) => Object.create(o)]) {
                let lg = mkLog()
                let r = run(mkOpt({ funLog: lg.funLog }))
                got.push([r.error.code, lg.calls.length])
            }
        }
        assert.strict.deepStrictEqual(got, [['EISDIR', 1], ['EISDIR', 0], ['EISDIR', 0], ['EISDIR', 1], ['EISDIR', 0], ['EISDIR', 0]])
    })

    //C3(外審C第6條): 上層資料夾無法建立時, 固定訊息之判定仍優先(R-FS-MERGE-CHK-01: 切片之核對先於建立上層資料夾; 尚不存在之切片不論是否為輸出之另一寫法, 皆為「須為既存檔案」)
    it(`C3 fsMergeFilesCore: a missing part being the output (another spelling) whose parent can not be created still rejects the fixed message of the part`, async function() {
        let root = mk('C3-mg')
        put(root, { 'blk': 'f' }) //上層為檔案: 建立得EEXIST
        let fpOut = path.join(root, 'blk', 'out.bin')
        let fpPart = `${path.join(root, 'blk')}/./out.bin` //同一目錄項之另一寫法(尚不存在)
        let err = null
        try {
            await fsMergeFilesCore([fpPart], fpOut, { fs })
        }
        catch (e) {
            err = e
        }
        assert.strict.deepStrictEqual(errShape(err), stateShape('invalid fpsIn[0]: must be an existing file', 'ENOENT'))
        assert.strict.deepStrictEqual(fs.readFileSync(path.join(root, 'blk'), 'utf8'), 'f')
    })

    it(`C3 fsCopyFolderCore (sync): a source sub folder replaced by a file while its target fails to be created gives the source message, no diag`, function() {
        let root = mk('C3-cf')
        put(root, { 'src/a.txt': 'a', 'src/sub/b.txt': 'b' })
        let srcSub = path.join(root, 'src', 'sub')
        let tarSub = path.join(root, 'tar', 'sub')
        let raced = 0
        let fsx = injFs({
            mkdirSync: (p, ...a) => {
                if (p === tarSub) {
                //他行程之改動(真實檔案操作): 來源之子資料夾換成檔案, 目標子資料夾建立失敗
                    raced++
                    fs.rmSync(srcSub, { recursive: true, force: true })
                    fs.writeFileSync(srcSub, 'x', 'utf8')
                    throw nativeErr('EPERM', 'mkdir', p)
                }
                return fs.mkdirSync(p, ...a)
            }
        })
        let lg = mkLog()
        let r = fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, useSync: true, funLog: lg.funLog })
        assert.strict.deepStrictEqual(raced, 1, 'the race must happen')
        assert.strict.deepStrictEqual(r, { error: stateErr('invalid fpSrc: must be an existing folder', 'ENOTDIR') })
        assert.strict.deepStrictEqual(lg.calls.length, 0)
    })

    //補案(ws1043b mutcheck M056): 目標子資料夾建立成功之後來源子資料夾才被換成檔案(他行程改動): 同最外層之來源訊息, 不走入、不出診斷(同步走訪之判定)
    it(`C3b fsCopyFolderCore (sync): a source sub folder replaced by a file right after its target is created gives the source message, no diag`, function() {
        let root = mk('C3b-cf')
        put(root, { 'src/a.txt': 'a', 'src/sub/b.txt': 'b' })
        let srcSub = path.join(root, 'src', 'sub')
        let tarSub = path.join(root, 'tar', 'sub')
        let raced = 0
        let fsx = injFs({
            mkdirSync: (p, ...a) => {
                let made = fs.mkdirSync(p, ...a)
                if (p === tarSub) {
                    //他行程之改動(真實檔案操作): 目標子資料夾建立之後, 來源之子資料夾換成檔案
                    raced++
                    fs.rmSync(srcSub, { recursive: true, force: true })
                    fs.writeFileSync(srcSub, 'x', 'utf8')
                }
                return made
            }
        })
        let lg = mkLog()
        let r = fsCopyFolderCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, useSync: true, funLog: lg.funLog })
        assert.strict.deepStrictEqual(raced, 1, 'the race must happen')
        assert.strict.deepStrictEqual(r, { error: stateErr('invalid fpSrc: must be an existing folder', 'ENOTDIR') })
        assert.strict.deepStrictEqual(lg.calls.length, 0)
        assert.strict.deepStrictEqual(fs.existsSync(path.join(tarSub, 'b.txt')), false)
    })

    //補案(ws1043b mutcheck M042～M045、M087～M092): 注入之readdirSync回非字串之項目(String物件)、注入之path收之者, rel仍為自來源起以'/'串接之相對路徑(規則5; 同字串項), 子層亦同
    it(`a non-string entry from an injected readdirSync still gives rel 'sub/b.txt' (sync: copyFileSync, async: createReadStream)`, async function() {
        for (let useSync of [true, false]) {
            let root = mk(`NS-${useSync}`)
            put(root, { 'src/sub/b.txt': 'b' })
            let src = path.join(root, 'src')
            let fpB = path.join(src, 'sub', 'b.txt')
            let pathx = {
                ...path,
                resolve: (...a) => path.resolve(...a.map(String)),
                join: (...a) => path.join(...a.map(String)),
            }
            let boxed = 0
            let fsx = injFs({
                readdirSync: (p, ...a) => {
                    if (a.length > 0) {
                        return fs.readdirSync(p, ...a) //withFileTypes等: 原樣
                    }
                    boxed++
                    return fs.readdirSync(p).map((n) => Object(n)) //String物件: typeof為object
                },
                copyFileSync: throwIf('copyFileSync', (p) => p === fpB, (p, q) => nativeErr('EACCES', 'copyfile', p, q)),
                createReadStream: throwIf('createReadStream', (p) => p === fpB, (p) => nativeErr('EACCES', 'open', p)),
            })
            let lg = mkLog()
            let r = await fsCopyFolderCore(src, path.join(root, 'tar'), { fs: fsx, path: pathx, useSync, funLog: lg.funLog })
            assert.ok(boxed >= 2, `useSync ${useSync}: the walk must list the root and sub through the injected readdirSync`)
            assert.strict.deepStrictEqual(r.error.message, 'operation failed (code EACCES)', `useSync ${useSync}`)
            assert.strict.deepStrictEqual(lg.calls.length, 1, `useSync ${useSync}: once`)
            assert.strict.deepStrictEqual(lg.calls[0][2].rel, 'sub/b.txt', `useSync ${useSync}: rel`)
        }
    })

})


//======== 批2(ws1043c): Safe系6對與原子寫入2對(主控裁示1～7) ========
describe(`R-FS-DIAG-01 批2(ws1043c): Safe系與原子寫入之診斷出口`, function() {

    this.timeout(60000)

    after(function() {
        removeSandbox(fdBase)
    })

    //======== T12批2: 16函數之表驅動 ========
    describe(`T12 批2全部函數: funLog恰1次、label依對外函數名、safe為{ errType, errCode }、detail為{ step, (rel,) err }、結果物件與未給出口時逐字相同`, function() {

        for (let row of rows2) {
            it(`${row.id}`, async function() {
                if (row.winOnly && process.platform !== 'win32') {
                    this.skip() //不共用之持檔只在Windows造成占用(外審B F12)
                }
                //預設靜默(主控裁示2: 兩者皆未給時全靜默)
                let { r: r0, out } = await spyConsole(() => row.run({}))
                assert.strict.deepStrictEqual(out, [], 'default must be silent')

                //funLog
                let lg = mkLog()
                thrownLog.length = 0
                let r1 = await row.run({ funLog: lg.funLog })
                let thrown = thrownLog.length > 0 ? thrownLog[0] : null //注入之替身實際拋出之原生錯誤(實體fs造出者為null)

                //主控裁示5: 回傳值逐字不變(訊息字面、code、鍵集合; 無leftovers)
                assert.strict.deepStrictEqual(shape(r1), shape(r0))
                assert.strict.deepStrictEqual(Object.keys(r1), ['error'])
                assert.ok(r1.error instanceof Error, 'error must be an Error')
                assert.ok(/^operation failed \(code [A-Z]+\)$/.test(r1.error.message), 'fixed message')
                assert.strict.deepStrictEqual(Object.keys(r1.error), ['code'])
                //獨立之預期(外審B F10): 注入者為替身拋出之碼, 實體fs者為該夾具可能之碼(row.codes)
                if (thrown !== null) {
                    assert.strict.deepStrictEqual(r1.error.code, thrown.code)
                    assert.strict.deepStrictEqual(r1.error.message, `operation failed (code ${thrown.code})`)
                }
                else {
                    assert.ok(row.codes.includes(r1.error.code), `code must be one of ${row.codes.join(', ')}`)
                }

                let origCode = row.origCode || r1.error.code //診斷之錯誤碼: 改碼之列為系統之原碼, 其餘與回傳相同

                //主控裁示3、4: 每次失敗只出一次, 以(label, safe, detail)呼叫, label依對外函數名
                assert.strict.deepStrictEqual(lg.calls.length, 1, 'funLog once')
                let [label, safe, detail] = lg.calls[0]
                assert.strict.deepStrictEqual(lg.calls[0].length, 3)
                assert.strict.deepStrictEqual(label, row.label)
                assert.strict.deepStrictEqual(safe, { errType: 'Error', errCode: origCode })

                //規則5(批2): detail為{ step, err }, copy步之走訪為{ step, rel, err }; err為原錯誤(保有syscall), 不含夾具之絕對路徑
                assert.strict.deepStrictEqual(Object.keys(detail).sort(), row.rel !== undefined ? ['err', 'rel', 'step'] : ['err', 'step'])
                assert.strict.deepStrictEqual(detail.step, row.step)
                if (row.rel !== undefined) {
                    assert.strict.deepStrictEqual(detail.rel, row.rel)
                }
                assert.ok(detail.err instanceof Error, 'detail.err must be an Error')
                assert.strict.deepStrictEqual(detail.err.code, origCode)
                assert.ok(typeof detail.err.syscall === 'string' && detail.err.syscall !== '', 'detail.err must be the original error with syscall')
                if (thrown !== null) {
                    assert.strict.deepStrictEqual([detail.err.code, detail.err.syscall], [thrown.code, thrown.syscall])
                }
                //回傳之訊息由原錯誤之碼組成(R-FS-ERRMSG-01; 原錯誤為fs實際拋出者, 不經淨化), 改碼之列為改後之碼
                assert.strict.deepStrictEqual(r1.error.message, `operation failed (code ${row.origCode ? 'ENOTDIR' : detail.err.code})`)
                assert.ok(noAbs(detail), 'detail must not contain the absolute path')
            })
        }

    })

    //======== T10: Safe之label、step與leftovers, 警告與診斷共存 ========
    describe(`T10 Safe之step與leftovers各一則、警告與診斷同一funLog可分、同一次讀取`, function() {

        it(`commit fails and restore fails (fsRenameFolderSafeCore, overwrite): leftovers 1 (restore) and two diags, restore first then commit`, function() {
            let root = mk('T10-restore')
            put(root, { 'old/a.txt': 'a', 'new/b.txt': 'b' })
            let n = 0
            let fsx = injFs({
                renameSync: (s, t) => {
                    n++
                    if (n === 1) {
                        return fs.renameSync(s, t) //backup: 移開舊目標
                    }
                    throw n === 2 ? nativeErr('EXDEV', 'rename', s, t) : nativeErr('EIO', 'rename', s, t) //commit、restore
                },
            })
            let lg = mkLog()
            let r = fsRenameFolderSafeCore(path.join(root, 'old'), path.join(root, 'new'), { fs: fsx, path, overwrite: true, retries: 0, funLog: lg.funLog })
            //主控裁示5: 回傳值(主錯誤為commit之EXDEV, leftovers為restore之EIO)
            assert.strict.deepStrictEqual([r.error.message, r.error.code, r.leftovers.length, r.leftovers[0].error.code], ['operation failed (code EXDEV)', 'EXDEV', 1, 'EIO'])
            //主控裁示3: leftovers每一項各一則, 移回之leftover先於主錯誤
            let lbl = lb('fsRenameFolderSafe', 'rename folder')
            assert.strict.deepStrictEqual(lg.calls.map((a) => [a[0], a[1], Object.keys(a[2]).sort(), a[2].step, a[2].err.code, a[2].err.syscall]), [
                [lbl, { errType: 'Error', errCode: 'EIO' }, ['err', 'step'], 'restore', 'EIO', 'rename'],
                [lbl, { errType: 'Error', errCode: 'EXDEV' }, ['err', 'step'], 'commit', 'EXDEV', 'rename'],
            ])
            assert.ok(lg.calls.every((a) => noAbs(a[2])), 'detail must not contain the absolute path')
        })

        it(`replacing succeeds but removing the moved old target fails (fsCopyFolderSafeCore, overwrite): success with leftovers 1 and one cleanup diag`, function() {
            let root = mk('T10-cleanup')
            put(root, { 'src/a.txt': 'a', 'tar/old.txt': 'o' })
            let fsx = injFs({ rmSync: throwIf('rmSync', () => true, (p) => nativeErr('EIO', 'rmdir', p)) })
            let lg = mkLog()
            let r = fsCopyFolderSafeCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, overwrite: true, retries: 0, funLog: lg.funLog })
            assert.strict.deepStrictEqual([r.success, r.leftovers.length, r.leftovers[0].error.code], [`done: ${path.join(root, 'tar')}`, 1, 'EIO'])
            assert.strict.deepStrictEqual(lg.calls.map((a) => [a[0], a[1], Object.keys(a[2]).sort(), a[2].step, a[2].err.code]), [
                [lb('fsCopyFolderSafe', 'copy folder'), { errType: 'Error', errCode: 'EIO' }, ['err', 'step'], 'cleanup', 'EIO'],
            ])
            assert.ok(fs.readFileSync(path.join(root, 'tar', 'a.txt'), 'utf8') === 'a', 'the new target is in place')
        })

        it(`the stage of a copy can not be removed after a copy failure (fsCopyFolderSafeCore): the copy diag first, then the cleanup diag`, function() {
            let root = mk('T10-stage')
            put(root, { 'src/a.txt': 'a' })
            let fsx = injFs({
                copyFileSync: throwIf('copyFileSync', () => true, (s, t) => nativeErr('EPERM', 'copyfile', s, t)),
                rmSync: throwIf('rmSync', () => true, (p) => nativeErr('EIO', 'rmdir', p)),
            })
            let lg = mkLog()
            let r = fsCopyFolderSafeCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, retries: 0, funLog: lg.funLog })
            assert.strict.deepStrictEqual([r.error.code, r.leftovers.length, r.leftovers[0].error.code], ['EPERM', 1, 'EIO'])
            assert.strict.deepStrictEqual(lg.calls.map((a) => [a[2].step, a[2].rel, a[2].err.code]), [['copy', 'a.txt', 'EPERM'], ['cleanup', undefined, 'EIO']])
        })

        it(`debug true with an unexpected retries and a failure: the same funLog gets the warning and the diag, told apart by reason and errType (copy, delete, atomic write)`, function() {
            //prep(root)回傳{ base, call }: opt於base上加retries、debug與funLog之存取器後整份交給call(不經展開: 展開即讀取存取器)
            let cases = [
                ['fsCopyFileSafe', 'copy file', 'copy', (root) => {
                    put(root, { 'a.txt': 'a' })
                    let fsx = injFs({ copyFileSync: throwIf('copyFileSync', () => true, (s, t) => nativeErr('EIO', 'copyfile', s, t)) })
                    return { base: { fs: fsx, path }, call: (o) => fsCopyFileSafeCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), o) }
                }],
                ['fsDeleteFileSafe', 'delete file', 'delete', (root) => {
                    put(root, { 'a.txt': 'a' })
                    let fsx = injFs({ unlinkSync: throwIf('unlinkSync', () => true, (p) => nativeErr('EIO', 'unlink', p)) })
                    return { base: { fs: fsx }, call: (o) => fsDeleteFileSafeCore(path.join(root, 'a.txt'), o) }
                }],
                ['fsWriteTextAtomic', 'write file', 'write', (root) => {
                    let fsx = injFs({ writeFileSync: throwIf('writeFileSync', () => true, (p) => nativeErr('EIO', 'open', p)) })
                    return { base: { fs: fsx, path }, call: (o) => fsWriteTextAtomicCore(path.join(root, 'a.txt'), 'x', o) }
                }],
            ]
            for (let [fn, act, step, prep] of cases) {
                getOptReader.resetWarned()
                let calls = []
                let { base, call } = prep(mk(`T10-both-${fn}`))
                let o = { ...base, retries: 'SECRET-x', debug: true }
                let st = countedGetter(o, (...a) => calls.push(a))
                let r = call(o)
                assert.strict.deepStrictEqual(r.error.code, 'EIO')
                //主控裁示2: 同一次讀取(getter只被呼叫一次), 警告與診斷共用
                assert.strict.deepStrictEqual(st.n, 1, `${fn}: funLog read once`)
                //警告先(入口之讀取), 診斷後(失敗時); 依第2引數可分
                assert.strict.deepStrictEqual(calls.map((a) => [isWarn(a), isDiag(a)]), [[true, false], [false, true]], fn)
                assert.strict.deepStrictEqual(calls[0][0], `[wsemi ${fn}] invalid opt.retries: must be a non-negative integer, using default 3`)
                assert.strict.deepStrictEqual([calls[1][0], calls[1][1], calls[1][2].step], [lb(fn, act), { errType: 'Error', errCode: 'EIO' }, step])
                assert.ok(!JSON.stringify(calls.map((a) => [a[0], a[1]])).includes('SECRET'), 'no input value')
            }
            getOptReader.resetWarned()
        })

        it(`logDetail true without funLog: console.log (label, masked detail) exactly once for a Safe Core and an atomic wrapper`, async function() {
            let root = mk('T10-logDetail')
            put(root, { 'a.txt': 'a', 'fileP.txt': 'p' })
            let fsx = injFs({ renameSync: throwIf('renameSync', () => true, (s, t) => nativeErr('EXDEV', 'rename', s, t)) })
            let { r, out } = await spyConsole(() => [
                fsRenameFileSafeCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), { fs: fsx, path, logDetail: true }),
                fsWriteTextAtomic(path.join(root, 'fileP.txt', 'c.txt'), 'x', { logDetail: true }),
            ])
            //外審B F10: 獨立之預期(上層為檔案而建立上層資料夾: ENOTDIR, R-FS-MKDIR-CHK-01規則2)
            assert.strict.deepStrictEqual(r[0].error.message, 'operation failed (code EXDEV)')
            assert.strict.deepStrictEqual(r[1].error.code, 'ENOTDIR', 'code of creating a folder over a file')
            assert.strict.deepStrictEqual(r[1].error.message, `operation failed (code ${r[1].error.code})`)
            assert.strict.deepStrictEqual(out.map((v) => [v[0], v[1].length, v[1][0], v[1][1].step]), [
                ['log', 2, lb('fsRenameFileSafe', 'rename file'), 'commit'],
                ['log', 2, lb('fsWriteTextAtomic', 'write file'), 'prepare'],
            ])
            assert.ok(out.every((v) => noAbs(v[1][1])), 'detail must not contain the absolute path')
        })

        it(`a non-native failure (fixed message, injected non-Error value) gives no diag and the same result`, function() {
            let root = mk('T10-nonnative')
            put(root, { 'a.txt': 'a', 'd': null })
            let lg = mkLog()
            let fsx = injFs({
                unlinkSync: () => {
                    throw 'plain string' //eslint-disable-line no-throw-literal
                },
            })
            let rs = [
                fsCopyFileSafeCore(path.join(root, 'nope.txt'), path.join(root, 'b.txt'), { fs, path, funLog: lg.funLog }),
                fsDeleteFileSafeCore(path.join(root, 'a.txt'), { fs: fsx, retries: 0, funLog: lg.funLog }),
                fsWriteTextAtomicCore(path.join(root, 'd'), 'x', { fs, path, funLog: lg.funLog }),
            ]
            //外審B F10: 逐字之預期(資料夾目標為種類之固定訊息); 狀態不合為帶代碼之Error而不出診斷(R-FS-STATEERR-01)
            assert.strict.deepStrictEqual(rs.map((v) => v.error), [stateErr('invalid fpSrc: must be an existing file', 'ENOENT'), 'plain string', stateErr('invalid fp: must be a file or not exist', 'EISDIR')])
            assert.strict.deepStrictEqual(lg.calls, [])
        })

    })

    //======== B04: fsCreateFolder(Core)之單一讀取 ========
    it(`B04 fsCreateFolderCore and fsCreateFolder read opt.funLog once and send the warning and the diag to it`, function() {
        let root = mk('B04')
        put(root, { 'fileP.txt': 'p' })
        let fsx = injFs({ mkdirSync: throwIf('mkdirSync', () => true, (p) => nativeErr('EPERM', 'mkdir', p)) })
        //opt整份交給被測函數(不經展開: 展開即讀取存取器)
        for (let [name, base, run] of [
            ['Core', { fs: fsx }, (o) => fsCreateFolderCore(path.join(root, 'n'), o)],
            ['wrapper', {}, (o) => fsCreateFolder(path.join(root, 'fileP.txt', 'n'), o)],
        ]) {
            getOptReader.resetWarned()
            let calls = []
            let o = { ...base, followLink: 'SECRET-x', debug: true }
            let st = countedGetter(o, (...a) => calls.push(a))
            let r = run(o)
            assert.ok(r.error instanceof Error, name)
            assert.strict.deepStrictEqual(st.n, 1, `${name}: funLog read once`)
            assert.strict.deepStrictEqual(calls.map((a) => [isWarn(a), isDiag(a)]), [[true, false], [false, true]], name)
            assert.strict.deepStrictEqual([calls[0][1].key, calls[1][0], calls[1][1].errCode], ['followLink', lb('fsCreateFolder', 'create folder'), r.error.code], name)
        }
        getOptReader.resetWarned()
    })

    //======== 外審B(ws1043c)之補案 ========
    describe(`外審B(ws1043c)之補案: 出口不改變同次之結果、複製前重判相依、內層淨化點之原錯誤、backup步、暫存資料夾之建立、殘留之順序、讀取之順序`, function() {

        //F05(R-FS-DIAG-01規則8): 診斷於清除與結果物件定稿後才送出, 出口改動注入之fs不影響同次之結果
        it(`F05 funLog changing the injected fs on the copy diag does not change the result of the same call (fsCopyFolderSafeCore)`, function() {
            let run = (withLog) => {
                let root = mk('F05')
                put(root, { 'src/a.txt': 'a' })
                let fsx = injFs({ copyFileSync: throwIf('copyFileSync', () => true, (s, t) => nativeErr('EPERM', 'copyfile', s, t)) })
                let calls = []
                let funLog = (...a) => {
                    calls.push(a)
                    fsx.rmSync = (p) => {
                        throw nativeErr('EIO', 'rmdir', p) //出口之副作用: 其後若再清除即失敗
                    }
                }
                let r = fsCopyFolderSafeCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, retries: 0, funLog: withLog ? funLog : null })
                return { r, calls, left: fs.readdirSync(root) }
            }
            let a = run(false)
            let b = run(true)
            //主控裁示5: 回傳值與未給出口者逐字相同(無leftovers), 暫存資料夾已清除
            assert.strict.deepStrictEqual(shape(b.r), shape(a.r))
            assert.strict.deepStrictEqual([Object.keys(b.r), b.r.error.message], [['error'], 'operation failed (code EPERM)'])
            assert.strict.deepStrictEqual(b.left, ['src'])
            //診斷恰一則(copy)
            assert.strict.deepStrictEqual(b.calls.map((c) => [c[0], c[2].step, c[2].rel, c[2].err.code]), [[lb('fsCopyFolderSafe', 'copy folder'), 'copy', 'a.txt', 'EPERM']])
        })

        //F02(R-FS-DEPS-01): 複製前再核對同步複製之相依(同修前經fsCopyFolderCore之入口檢查)
        it(`F02 the injected fs losing copyFileSync after the stage is created gives the dependency message and leaves no target (fsCopyFolderSafeCore)`, function() {
            let root = mk('F02')
            put(root, { 'src': null })
            let fsx = injFs({})
            fsx.mkdirSync = (p, o) => {
                let r = fs.mkdirSync(p, o)
                if (o === undefined) {
                    fsx.copyFileSync = undefined //暫存資料夾(非遞迴之建立)建立後, 複製所需之方法消失
                }
                return r
            }
            let lg = mkLog()
            let r = fsCopyFolderSafeCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, funLog: lg.funLog })
            assert.ok(typeof r.error === 'string' && r.error.startsWith('invalid opt.fs: must be an object providing'), 'dependency message')
            assert.strict.deepStrictEqual(fs.readdirSync(root), ['src']) //不就位、暫存資料夾已清除
            assert.strict.deepStrictEqual(lg.calls, []) //固定訊息不出診斷
        })

        //F02(R-FS-DEPS-01): 同上, 注入之path於暫存資料夾建立後缺resolve(複製前之再核對含path之dirname、resolve; ws1043c修正差異之mutcheck M096補案)
        it(`F02 the injected path losing resolve after the stage is created gives the dependency message and leaves no target (fsCopyFolderSafeCore)`, function() {
            let root = mk('F02-path')
            put(root, { 'src': null })
            let pathx = Object.assign({}, path)
            let fsx = injFs({})
            fsx.mkdirSync = (p, o) => {
                let r = fs.mkdirSync(p, o)
                if (o === undefined) {
                    pathx.resolve = undefined //暫存資料夾(非遞迴之建立)建立後, 複製所需之方法消失
                }
                return r
            }
            let lg = mkLog()
            let r = fsCopyFolderSafeCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path: pathx, funLog: lg.funLog })
            assert.ok(typeof r.error === 'string' && r.error.startsWith('invalid opt.path: must be an object providing'), 'dependency message')
            assert.strict.deepStrictEqual(fs.readdirSync(root), ['src']) //不就位、暫存資料夾已清除
            assert.strict.deepStrictEqual(lg.calls, []) //固定訊息不出診斷
        })

        //F03(R-FS-DIAG-01規則5): 內層之淨化點(fsGetFileHashCore之同步模式)所得之錯誤, 外層之診斷出口交原錯誤
        it(`F03 a read failure while verifying opt.expected.sha256 gives the diag the original error with syscall (fsCopyFileSafeCore)`, function() {
            let root = mk('F03')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({
                readSync: () => {
                    let e = new Error('EIO: i/o error, read')
                    e.code = 'EIO'
                    e.errno = -4070
                    e.syscall = 'read'
                    throw e
                },
            })
            let lg = mkLog()
            let r = fsCopyFileSafeCore(path.join(root, 'a.txt'), path.join(root, 'b.txt'), { fs: fsx, path, crypto, expected: { sha256: '0'.repeat(64) }, retries: 0, funLog: lg.funLog })
            assert.strict.deepStrictEqual([Object.keys(r), r.error.message, Object.keys(r.error)], [['error'], 'operation failed (code EIO)', ['code']])
            assert.strict.deepStrictEqual(lg.calls.map((c) => [c[0], c[1], Object.keys(c[2]).sort(), c[2].step]), [[lb('fsCopyFileSafe', 'copy file'), { errType: 'Error', errCode: 'EIO' }, ['err', 'step'], 'commit']])
            let de = lg.calls[0][2].err
            assert.strict.deepStrictEqual([de.code, de.syscall, de.message], ['EIO', 'read', 'EIO: i/o error, read'])
            assert.ok(!fs.existsSync(path.join(root, 'b.txt')), 'not committed')
        })

        //F11(外審C F2): verify步(目標即來源本身而以opt.expected驗證該檔之讀檔失敗)
        it(`F11 the target is the source itself and reading it for opt.expected fails (fsCopyFileSafeCore): step verify with the original error`, function() {
            let root = mk('F11-verify')
            put(root, { 'a.txt': 'a' })
            let fsx = injFs({
                readSync: () => {
                    let e = new Error('EIO: i/o error, read')
                    e.code = 'EIO'
                    e.syscall = 'read'
                    throw e
                },
            })
            let lg = mkLog()
            let fp = path.join(root, 'a.txt')
            let r = fsCopyFileSafeCore(fp, fp, { fs: fsx, path, crypto, expected: { sha256: '0'.repeat(64) }, funLog: lg.funLog })
            assert.strict.deepStrictEqual([Object.keys(r), r.error.message], [['error'], 'operation failed (code EIO)'])
            assert.strict.deepStrictEqual(lg.calls.map((c) => [c[0], Object.keys(c[2]).sort(), c[2].step, c[2].err.code, c[2].err.syscall]), [[lb('fsCopyFileSafe', 'copy file'), ['err', 'step'], 'verify', 'EIO', 'read']])
            assert.strict.deepStrictEqual(fs.readFileSync(fp, 'utf8'), 'a')
        })

        //F11: backup步(既有目標移開失敗)
        it(`F11 moving the old target aside fails (fsRenameFolderSafeCore, overwrite): step backup, no leftovers, both folders unchanged`, function() {
            let root = mk('F11-backup')
            put(root, { 'old/a.txt': 'a', 'new/b.txt': 'b' })
            let fsx = injFs({ renameSync: throwIf('renameSync', () => true, (s, t) => nativeErr('EIO', 'rename', s, t)) })
            let lg = mkLog()
            let r = fsRenameFolderSafeCore(path.join(root, 'old'), path.join(root, 'new'), { fs: fsx, path, overwrite: true, retries: 0, funLog: lg.funLog })
            assert.strict.deepStrictEqual([Object.keys(r), r.error.message], [['error'], 'operation failed (code EIO)'])
            assert.strict.deepStrictEqual(lg.calls.map((c) => [c[0], c[1], Object.keys(c[2]).sort(), c[2].step, c[2].err.syscall]), [
                [lb('fsRenameFolderSafe', 'rename folder'), { errType: 'Error', errCode: 'EIO' }, ['err', 'step'], 'backup', 'rename'],
            ])
            assert.strict.deepStrictEqual([fs.readdirSync(root).sort(), fs.readFileSync(path.join(root, 'new', 'b.txt'), 'utf8')], [['new', 'old'], 'b'])
            assert.ok(noAbs(lg.calls[0][2]), 'detail must not contain the absolute path')
        })

        //F11: 暫存資料夾之建立失敗(copy步, rel為根'')
        it(`F11 creating the stage folder fails (fsCopyFolderSafeCore): step copy with rel '' and no leftovers`, function() {
            let root = mk('F11-stage')
            put(root, { 'src/a.txt': 'a' })
            let fsx = injFs({
                mkdirSync: (p, o) => {
                    if (o === undefined) {
                        throw nativeErr('EACCES', 'mkdir', p) //暫存資料夾為非遞迴之建立
                    }
                    return fs.mkdirSync(p, o)
                },
            })
            let lg = mkLog()
            let r = fsCopyFolderSafeCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, funLog: lg.funLog })
            assert.strict.deepStrictEqual([Object.keys(r), r.error.message], [['error'], 'operation failed (code EACCES)'])
            assert.strict.deepStrictEqual(lg.calls.map((c) => [Object.keys(c[2]).sort(), c[2].step, c[2].rel, c[2].err.syscall]), [[['err', 'rel', 'step'], 'copy', '', 'mkdir']])
            assert.strict.deepStrictEqual(fs.readdirSync(root), ['src'])
        })

        //F11: 兩項殘留(移回、清除)與主錯誤之順序(R-FS-DIAG-01規則5: 移回之殘留先於主錯誤, 收尾之清除最後)
        it(`F11 commit, restore and the stage cleanup all fail (fsCopyFolderSafeCore, overwrite): leftovers restore then cleanup, diags restore, commit, cleanup`, function() {
            let root = mk('F11-two')
            put(root, { 'src/a.txt': 'a', 'tar/old.txt': 'o' })
            let n = 0
            let fsx = injFs({
                renameSync: (s, t) => {
                    n++
                    if (n === 1) {
                        return fs.renameSync(s, t) //backup: 移開舊目標
                    }
                    throw n === 2 ? nativeErr('EXDEV', 'rename', s, t) : nativeErr('EIO', 'rename', s, t) //commit、restore
                },
                rmSync: (p) => {
                    throw nativeErr('EACCES', 'rmdir', p) //暫存資料夾之清除
                },
            })
            let lg = mkLog()
            let r = fsCopyFolderSafeCore(path.join(root, 'src'), path.join(root, 'tar'), { fs: fsx, path, overwrite: true, retries: 0, funLog: lg.funLog })
            assert.strict.deepStrictEqual([r.error.code, r.leftovers.map((v) => v.error.code)], ['EXDEV', ['EIO', 'EACCES']])
            assert.strict.deepStrictEqual(lg.calls.map((c) => [c[2].step, c[2].err.code]), [['restore', 'EIO'], ['commit', 'EXDEV'], ['cleanup', 'EACCES']])
            assert.ok(lg.calls.every((c) => noAbs(c[2])), 'detail must not contain the absolute path')
        })

        //F06(主控裁示2、原則14): fsCreateFolder(Core)於入口依序讀fs(Core)、funLog、logDetail、followLink, 再讀debug, 各一次, 先於路徑之檢查
        it(`F06 fsCreateFolderCore and fsCreateFolder read opt at the entry in the order fs (Core), funLog, logDetail, followLink, debug, once each, even for an invalid path`, function() {
            let vals = { fs, funLog: null, logDetail: false, followLink: true, debug: false }
            for (let [name, keys, run] of [
                ['Core', ['fs', 'funLog', 'logDetail', 'followLink', 'debug'], (o) => fsCreateFolderCore('', o)],
                ['wrapper', ['funLog', 'logDetail', 'followLink', 'debug'], (o) => fsCreateFolder('', o)],
            ]) {
                let seen = []
                let o = {}
                for (let k of keys) {
                    Object.defineProperty(o, k, {
                        enumerable: true,
                        get() {
                            seen.push(k)
                            return vals[k]
                        },
                    })
                }
                let r = run(o)
                assert.ok(typeof r.error === 'string' && r.error.startsWith('invalid '), `${name}: an invalid path gives the fixed message`)
                assert.strict.deepStrictEqual(seen, keys, name)
            }
        })

        //規則7(主控裁示2): 批2之16站經readCoreOpt之getOptReader依序預讀fs、path(對外函數與fsDeleteFileSafeCore不讀)、onTrace、retries、overwrite(有者)、createParent(有者)、funLog、logDetail, 其後debug, 各一次
        //  funLog與logDetail列於預讀鍵(不在debug之後才讀); mutcheck(ws1043c)之存活變異M062~M064(刪除keys.push('funLog', 'logDetail')或其引數)之補案
        it(`rule 7: the 16 batch-2 sites read opt once each in the order fs, path, onTrace, retries, overwrite, createParent, funLog, logDetail, debug (keys they do not take are skipped)`, async function() {
            let vals = { fs, path, onTrace: null, retries: 3, overwrite: false, createParent: true, funLog: null, logDetail: false, debug: false }
            let all = ['fs', 'path', 'onTrace', 'retries', 'overwrite', 'createParent', 'funLog', 'logDetail', 'debug']
            let two = (f) => (o) => f('', '', o)
            let one = (f) => (o) => f('', o)
            let wt = (f) => (o) => f('', 'x', o)
            let wb = (f) => (o) => f('', new Uint8Array(1), o)
            //[名稱, 呼叫, 讀path, 有overwrite, 有createParent]; 對外函數固定fs、path而不讀
            let rows = [
                ['fsCopyFolderSafeCore', two(fsCopyFolderSafeCore), true, true, false],
                ['fsCopyFolderSafe', two(fsCopyFolderSafe), null, true, false],
                ['fsCopyFileSafeCore', two(fsCopyFileSafeCore), true, false, false],
                ['fsCopyFileSafe', two(fsCopyFileSafe), null, false, false],
                ['fsDeleteFileSafeCore', one(fsDeleteFileSafeCore), false, false, false],
                ['fsDeleteFileSafe', one(fsDeleteFileSafe), null, false, false],
                ['fsDeleteFolderSafeCore', one(fsDeleteFolderSafeCore), true, false, false],
                ['fsDeleteFolderSafe', one(fsDeleteFolderSafe), null, false, false],
                ['fsRenameFileSafeCore', two(fsRenameFileSafeCore), true, true, false],
                ['fsRenameFileSafe', two(fsRenameFileSafe), null, true, false],
                ['fsRenameFolderSafeCore', two(fsRenameFolderSafeCore), true, true, false],
                ['fsRenameFolderSafe', two(fsRenameFolderSafe), null, true, false],
                ['fsWriteTextAtomicCore', wt(fsWriteTextAtomicCore), true, false, true],
                ['fsWriteTextAtomic', wt(fsWriteTextAtomic), null, false, true],
                ['fsWriteBufferAtomicCore', wb(fsWriteBufferAtomicCore), true, false, true],
                ['fsWriteBufferAtomic', wb(fsWriteBufferAtomic), null, false, true],
            ]
            assert.strict.deepStrictEqual(rows.length, 16)
            for (let [name, run, withPath, withOverwrite, withCreate] of rows) {
                let keys = all.filter((k) => {
                    if (k === 'fs') {
                        return withPath !== null
                    }
                    if (k === 'path') {
                        return withPath === true
                    }
                    if (k === 'overwrite') {
                        return withOverwrite
                    }
                    if (k === 'createParent') {
                        return withCreate
                    }
                    return true
                })
                let seen = []
                let o = {}
                for (let k of all) {
                    Object.defineProperty(o, k, {
                        enumerable: true,
                        get() {
                            seen.push(k)
                            return vals[k]
                        },
                    })
                }
                let r = await run(o)
                assert.ok(typeof r.error === 'string' && r.error.startsWith('invalid '), `${name}: an invalid path gives the fixed message`)
                assert.strict.deepStrictEqual(seen, keys, name)
            }
        })

    })

})


//======== R-FS-DIAG-01 站點全集(盤點) ========
//  以acorn解析各檔, 依呼叫之函數名(Identifier)計數: toResultError(舊淨化, 批1、批2皆不得再用)、toResultErrorDiag、fsDiagCtx與fsDiagCtxRd(其第2、3引數須為字串字面值且等於規則3之label)、pickDiagOpt、readTextWith、writeTextWith、createFolderWith、getOptReader
//  批1之24檔逐檔判準; 批2之16檔與_fsSafe、_fsWriteAtomic逐檔釘住NAMES2之呼叫數(ws1043c, 主控裁示7), label由_fsSafe之ACT表與readCoreOpt之第1引數判定
//  盲點(已知): 以別名或成員存取呼叫(本盤點只認Identifier之callee); 自測案驗其餘寫法(註解、字串內之字樣不計)
let callsOf = (code) => {
    let ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' })
    let out = []
    let walkN = (n) => {
        if (!n || typeof n.type !== 'string') {
            return
        }
        if (n.type === 'CallExpression' && n.callee.type === 'Identifier') {
            out.push({ name: n.callee.name, args: n.arguments.map((a) => (a.type === 'Literal' ? a.value : `<${a.type}${a.type === 'Identifier' ? ':' + a.name : ''}>`)) })
        }
        for (let k of Object.keys(n)) {
            let v = n[k]
            if (Array.isArray(v)) {
                v.forEach(walkN)
            }
            else if (v && typeof v === 'object' && typeof v.type === 'string') {
                walkN(v)
            }
        }
    }
    walkN(ast)
    return out
}

let countOf = (calls, name) => calls.filter((c) => c.name === name).length

//SITES1, 批1: 檔 → { label: [函數名, 動作](fsDiagCtx之字面), diag: toResultErrorDiag之呼叫數(各檔釘住, 外審B第12條: 只驗至少一處時單獨移除某分支之診斷不會轉紅), snap: fsDiagSnapInto之呼叫數(以mergeInject展開之包裝), pass: 須以pickDiagOpt展開(包裝), with: 須呼叫之共用實作 }
let SITES1 = {
    'fsCopyFolderCore.mjs': { label: ['fsCopyFolder', 'copy folder'], diag: 4 }, //同步之走訪、非同步之事前核對與funSkip讀取、非同步之走訪、包裝前之同步入口
    'fsCopyFileCore.mjs': { label: ['fsCopyFile', 'copy file'], diag: 2 }, //同步、非同步
    'fsCreateFolderCore.mjs': { label: ['fsCreateFolder', 'create folder'], diag: 1, reader: 1 }, //ws1043c B04: 警告與診斷共用一次getOptReader(快照為fsDiagCtxRd)
    'fsCreateFileCore.mjs': { label: ['fsCreateFile', 'create file'], diag: 1 },
    'fsDeleteFileCore.mjs': { label: ['fsDeleteFile', 'delete file'], diag: 1 },
    'fsDeleteFolderCore.mjs': { label: ['fsDeleteFolder', 'delete folder'], diag: 1 },
    'fsCleanFolderCore.mjs': { label: ['fsCleanFolder', 'clean folder'], diag: 2 }, //建立目標失敗、清空失敗
    'fsRenameFileCore.mjs': { label: ['fsRenameFile', 'rename file'], diag: 1 },
    'fsRenameFolderCore.mjs': { label: ['fsRenameFolder', 'rename folder'], diag: 1 },
    'fsReadTextCore.mjs': { label: ['fsReadText', 'read file'], diag: 1 },
    'fsReadJsonCore.mjs': { label: ['fsReadJson', 'read file'], with: 'readTextWith', reader: 1 }, //opt.parse之讀取
    'fsWriteTextCore.mjs': { label: ['fsWriteText', 'write file'], diag: 1 },
    'fsAppendLineCore.mjs': { label: ['fsAppendLine', 'append line'], diag: 1 }, //R-FS-APPEND-LINE-01
    'fsWriteJsonCore.mjs': { label: ['fsWriteJson', 'write json'], diag: 1, with: 'writeTextWith' },
    'fsWriteJson.mjs': { with: 'writeJsonWith' },
    'fsCopyFolder.mjs': { label: ['fsCopyFolder', 'copy folder'], diag: 1, snap: 1 },
    'fsCopyFile.mjs': { label: ['fsCopyFile', 'copy file'], diag: 1, snap: 1 },
    'fsCreateFile.mjs': { label: ['fsCreateFile', 'create file'], diag: 1, snap: 1 },
    'fsCreateFolder.mjs': { with: 'createFolderWith' },
    'fsReadJson.mjs': { pass: true },
    'fsCleanFolder.mjs': { pass: true },
    'fsDeleteFile.mjs': { pass: true },
    'fsDeleteFolder.mjs': { pass: true },
    'fsReadText.mjs': { pass: true },
    'fsRenameFile.mjs': { pass: true },
    'fsRenameFolder.mjs': { pass: true },
    'fsWriteText.mjs': { pass: true },
    'fsAppendLine.mjs': { pass: true },
}

//SITES2, 批2(ws1043c已套, 主控裁示7): Safe 6對、原子寫入2對與其兩個共用實作; 檔 → NAMES2各呼叫數(未列者須為0)
//  單一淨化點(主控裁示3、4): 主錯誤只在runWork之catch(4個Core共用之resultErrorOf)、fsWriteAtomic之catch(resultErrorOf)、deleteSafe之catch(toResultErrorStep); leftovers經addLeftover(toResultErrorStep)
//  _fsSafe之toResultErrorStep 3處: deleteSafe之主錯誤、addLeftover、resultErrorOf; 快照經readCoreOpt內之fsDiagCtxRd一處(警告與診斷共用同一次讀取, 主控裁示2)
//  fsCopyFolderSafeCore改經拋原錯誤之內部入口copyFolderSyncRaw, 不再呼叫fsCopyFolderCore(其回傳之淨化結果會使主錯誤淨化兩次)
let NAMES2 = ['toResultError', 'toResultErrorDiag', 'toResultErrorStep', 'fsDiagCtx', 'fsDiagCtxRd', 'resultErrorOf', 'readCoreOpt', 'getOptReader', 'copyFolderSyncRaw', 'fsCopyFolderCore', 'fsCopyFolderCoreSync', 'runCore', 'deleteSafe', 'fsWriteAtomic']
let SITES2 = {
    '_fsSafe.mjs': { toResultErrorStep: 3, resultErrorOf: 1, fsDiagCtxRd: 1, readCoreOpt: 1, getOptReader: 1 }, //resultErrorOf: 4個Core共用之外框runWork(wl2135b)
    '_fsWriteAtomic.mjs': { resultErrorOf: 1, readCoreOpt: 1 },
    'fsCopyFolderSafeCore.mjs': { readCoreOpt: 1, copyFolderSyncRaw: 1, runCore: 1 },
    'fsCopyFileSafeCore.mjs': { readCoreOpt: 1, runCore: 1 },
    'fsRenameFileSafeCore.mjs': { readCoreOpt: 1, runCore: 1 },
    'fsRenameFolderSafeCore.mjs': { readCoreOpt: 1, runCore: 1 },
    'fsDeleteFileSafeCore.mjs': { deleteSafe: 1 },
    'fsDeleteFolderSafeCore.mjs': { deleteSafe: 1 },
    'fsWriteTextAtomicCore.mjs': { fsWriteAtomic: 1 },
    'fsWriteBufferAtomicCore.mjs': { fsWriteAtomic: 1 },
    'fsCopyFolderSafe.mjs': { runCore: 1 },
    'fsCopyFileSafe.mjs': { runCore: 1 },
    'fsRenameFileSafe.mjs': { runCore: 1 },
    'fsRenameFolderSafe.mjs': { runCore: 1 },
    'fsDeleteFileSafe.mjs': { deleteSafe: 1 },
    'fsDeleteFolderSafe.mjs': { deleteSafe: 1 },
    'fsWriteTextAtomic.mjs': { fsWriteAtomic: 1 },
    'fsWriteBufferAtomic.mjs': { fsWriteAtomic: 1 },
}

//ACT2, 批2之label動作(規則3: '[wsemi <對外函數名>] can not <動作>'; _fsSafe之ACT表, readCoreOpt以fn查得)
let ACT2 = {
    fsCopyFolderSafe: 'copy folder',
    fsCopyFileSafe: 'copy file',
    fsDeleteFileSafe: 'delete file',
    fsDeleteFolderSafe: 'delete folder',
    fsRenameFileSafe: 'rename file',
    fsRenameFolderSafe: 'rename folder',
    fsWriteTextAtomic: 'write file',
    fsWriteBufferAtomic: 'write file',
}

//objLit, 取模組頂層`let <name> = { 鍵: 字串字面值 }`之內容(非字面值者記為<型別>)
let objLit = (code, name) => {
    let ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' })
    for (let st of ast.body) {
        if (st.type !== 'VariableDeclaration') {
            continue
        }
        for (let d of st.declarations) {
            if (d.id.type === 'Identifier' && d.id.name === name && d.init && d.init.type === 'ObjectExpression') {
                return Object.fromEntries(d.init.properties.map((p) => [p.key.type === 'Identifier' ? p.key.name : String(p.key.value), p.value.type === 'Literal' ? p.value.value : `<${p.value.type}>`]))
            }
        }
    }
    return null
}

describe(`R-FS-DIAG-01 站點全集(盤點)`, function() {

    it(`the call counter should count identifier calls only (not in comments or strings) with literal arguments`, function() {
        let calls = callsOf(`// toResultError(e)\nlet s = 'toResultError(e)'\n/* fsDiagCtx(o, 'x', 'y') */\nfsDiagCtx(opt, 'fsA', 'do a')\ntoResultErrorDiag(e, d)\nobj.toResultError(e)`)
        assert.strict.deepStrictEqual(calls, [{ name: 'fsDiagCtx', args: ['<Identifier:opt>', 'fsA', 'do a'] }, { name: 'toResultErrorDiag', args: ['<Identifier:e>', '<Identifier:d>'] }])
    })

    it(`batch 1 (28 files, 29 sites): no toResultError, the diag point with the fixed label (rule 3) or the pass-through of pickDiagOpt`, function() {
        let got = {}
        let exp = {}
        for (let [name, s] of Object.entries(SITES1)) {
            let calls = callsOf(fs.readFileSync(path.resolve('./src', name), 'utf8'))
            let ctx = calls.filter((c) => c.name === 'fsDiagCtx' || c.name === 'fsDiagCtxRd') //fsDiagCtxRd(rd, 函數名, 動作): 自既有之getOptReader取快照(ws1043c B04), 第2、3引數之位置同fsDiagCtx
            got[name] = {
                toResultError: countOf(calls, 'toResultError'),
                diag: countOf(calls, 'toResultErrorDiag'),
                ctx: ctx.length, //快照於入口取一次(規則7): 每檔至多1處
                snap: countOf(calls, 'fsDiagSnapInto'),
                labels: [...new Set(ctx.map((c) => `${c.args[1]}|${c.args[2]}`))],
                pass: countOf(calls, 'pickDiagOpt') > 0,
                with: s.with ? countOf(calls, s.with) > 0 : null,
                reader: countOf(calls, 'getOptReader'), //警告與診斷共用一次讀取者(主控裁示2)
            }
            exp[name] = {
                toResultError: 0,
                diag: s.diag || 0,
                ctx: s.label ? 1 : 0,
                snap: s.snap || 0,
                labels: s.label ? [`${s.label[0]}|${s.label[1]}`] : [],
                pass: s.pass === true,
                with: s.with ? true : null,
                reader: s.reader || 0,
            }
        }
        assert.strict.deepStrictEqual(got, exp)
    })

    it(`batch 2 (16 files and 2 shared implementations) is applied: one sanitizing point each, no toResultError nor fsCopyFolderCore, counts pinned per file`, function() {
        let got = {}
        for (let name of Object.keys(SITES2)) {
            let calls = callsOf(fs.readFileSync(path.resolve('./src', name), 'utf8'))
            got[name] = Object.fromEntries(NAMES2.map((n) => [n, countOf(calls, n)]).filter((v) => v[1] > 0))
        }
        assert.strict.deepStrictEqual(got, SITES2)
    })

    it(`batch 2 labels (rule 3): the action table of _fsSafe maps each public function name to its fixed action`, function() {
        assert.strict.deepStrictEqual(objLit(fs.readFileSync(path.resolve('./src/_fsSafe.mjs'), 'utf8'), 'ACT'), ACT2)
        //readCoreOpt之第1引數為對外函數名之字面值(Core 4檔、deleteSafe依isDir二選一)
        let fns = {}
        for (let name of ['fsCopyFolderSafeCore.mjs', 'fsCopyFileSafeCore.mjs', 'fsRenameFileSafeCore.mjs', 'fsRenameFolderSafeCore.mjs']) {
            fns[name] = callsOf(fs.readFileSync(path.resolve('./src', name), 'utf8')).filter((c) => c.name === 'readCoreOpt').map((c) => c.args[0])
        }
        assert.strict.deepStrictEqual(fns, {
            'fsCopyFolderSafeCore.mjs': ['fsCopyFolderSafe'],
            'fsCopyFileSafeCore.mjs': ['fsCopyFileSafe'],
            'fsRenameFileSafeCore.mjs': ['fsRenameFileSafe'],
            'fsRenameFolderSafeCore.mjs': ['fsRenameFolderSafe'],
        })
    })

})
