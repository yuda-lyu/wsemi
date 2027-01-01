import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileId } from './_fsLink.mjs'
import fsDeleteFolderSafe from './fsDeleteFolderSafe.mjs'
import { nowMonoMs } from './_nowMono.mjs'


//本檔為內部使用, 不由index匯出: 子程序專用之暫存資料夾(execProcess之opt.useTmpFolder, R-EXEC-TMPFOLDER-01)
//  建立: 於系統暫存夾以mkdtemp取得唯一名稱; 刪除: 子程序結束後由呼叫端調用, 刪除前確認仍為本次所建之夾


//WAITS, 刪除失敗後各次重試前之等待毫秒, 合計1800: 剛結束之程序其檔案可能短暫仍被占用(Windows之防毒掃描、工作目錄之釋放)
let WAITS = [50, 100, 150, 200, 250, 300, 350, 400]


//LIMIT_MS, 刪除之總時限毫秒, 單次刪除本身費時者不再重試
let LIMIT_MS = 2000


//envNames, 子程序據以決定暫存夾之環境變數名
function envNames() {
    return process.platform === 'win32' ? ['TEMP', 'TMP'] : ['TMPDIR']
}


//hasTmpEnv, 呼叫端之env是否已給同名變數(Windows不分大小寫); 值為undefined(代表移除該變數)亦為已給
function hasTmpEnv(env) {
    if (env === undefined) {
        return false
    }
    let win32 = process.platform === 'win32'
    let names = envNames()
    return Object.keys(env).some((k) => names.includes(win32 ? k.toUpperCase() : k))
}


//createTmpFolder, 回傳{ code, tmp }: 成功者code為null而tmp為{ fd, id, env }, 失敗者tmp為null而code為錯誤碼字串; 不拋錯
function createTmpFolder() {
    let fd = null
    try {

        //dir, 相對路徑者先轉為絕對(子程序之工作目錄可能不同); 名稱接於其後而不經path.join: posix之路徑含「連結之後接..」時, 依字面消去會指到別的位置; 已以分隔字元結尾者(根)不再加, 否則成為'//'起首而被當成分享根, 刪除時遭拒
        let dir = os.tmpdir()
        if (!path.isAbsolute(dir)) {
            dir = path.resolve(dir)
        }
        fd = fs.mkdtempSync(`${dir}${dir.endsWith(path.sep) ? '' : path.sep}wsemi-exec-`)

        //id, 建立後立即取得識別鍵供刪除前比對
        let id = fileId(fs.lstatSync(fd, { bigint: true }))
        if (id === null) {
            throw new Error('no file id')
        }

        let env = {}
        for (let k of envNames()) {
            env[k] = fd
        }
        return { code: null, tmp: { fd, id, env } }
    }
    catch (err) {
        if (fd !== null) {
            try {
                fs.rmdirSync(fd) //剛建立之空資料夾
            }
            catch (e) {}
        }
        return { code: typeof err.code === 'string' ? err.code : 'UNKNOWN', tmp: null }
    }
}


//tryRemove, 刪除一次, 回傳{ ok, code, again }: again代表可重試; 目標已非本次所建之資料夾(含已換成連結)者不刪除亦不重試
function tryRemove({ fd, id }) {
    try {
        let st = fs.lstatSync(fd, { bigint: true })
        if (!st.isDirectory() || fileId(st) !== id) {
            return { ok: false, code: 'E_REPLACED', again: false }
        }
    }
    catch (err) {
        if (err.code === 'ENOENT') {
            return { ok: true, code: null, again: false } //子程序已自行刪除
        }
        return { ok: false, code: String(err.code), again: true }
    }
    let r = fsDeleteFolderSafe(fd, { retries: 0 }) //重試於removeTmpFolder以計時器進行, 不阻塞
    if (r.error === undefined) {
        return { ok: true, code: null, again: false }
    }
    return { ok: false, code: typeof r.error.code === 'string' ? r.error.code : null, again: true }
}


//removeTmpFolder, 刪除整夾並於失敗時有上限地重試, 回傳Promise, resolve為{ ok, code, n }(n為嘗試次數), 不reject
async function removeTmpFolder(tmp) {
    let t = nowMonoMs()
    let n = 0
    while (true) {
        let { ok, code, again } = tryRemove(tmp)
        n++
        let ms = WAITS[n - 1]
        if (!again || ms === undefined || nowMonoMs() - t + ms > LIMIT_MS) {
            return { ok, code, n }
        }
        await new Promise((resolve) => {
            setTimeout(resolve, ms)
        })
    }
}


export { hasTmpEnv, createTmpFolder, removeTmpFolder }
