import fs from 'fs'
import path from 'path'
import readline from 'readline' //已是nodejs內建函數, rollup為舊版無法偵測故會提示
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import chkFsPath from './_chkFsPath.mjs'
import { entryOf, wantErr } from './_fsSafe.mjs'
import fsPathAbs from './_fsPathAbs.mjs'
import toResultError from './_toResultError.mjs'


/**
 * 使用stream從檔案讀utf8文字
 *
 * line事件為同步派發，不等候監聽器：監聽器為async函數時，其內之await不會使後續各列暫停，close亦可能早於各監聽器完成。須逐列等候(如逐列寫入資料庫)或讀到某列即停止者，改用Node內建之node:readline/promises以for await逐列讀取(見下方範例二)
 *
 * 相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，讀寫之位置不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsBuildReadStreamText.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入讀取檔案路徑字串
 * @returns {EventEmitter} 回傳EventEmitter，可監聽create、line、close、error事件，line事件接收讀入各列字串，create於回傳後延後派發故可被監聽。底層stream出錯(如開檔時檔案已消失、無讀取權限)以error事件回報{ fun: 'stream', msg }且隨後仍派發close，msg為帶code之Error，訊息為'operation failed (code ENOENT)'(不帶路徑)。事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發(通知型)：監聽器同步拋錯不使行程崩潰，其後之監聽器照呼叫；監聽器回傳之原生Promise被reject(如async監聽器)亦由本模組攔截，不成unhandledRejection。每個拋出值改以error事件回報{ fun: 'listener', name, msg, args }，無error監聽者則console.error輸出安全摘要，監聽error時請先以fun欄位分流。fp非檔案(連結不算檔案)時同步拋出訊息為'invalid fp: must be an existing file'之Error而不回傳EventEmitter，不存在者code為'ENOENT'、資料夾為'EISDIR'、連結與特殊項目(裝置、具名管道等)為'EINVAL'(R-FS-STATEERR-01)；讀不到路徑之狀態(如無權限、開啟之檔案過多)者不當成不存在，不開啟檔案，拋出訊息為'operation failed (code EPERM)'而code為該系統錯誤碼之Error(R-FS-STATE-01)；呼叫端須自行try，路徑參數須為非空字串且不含NUL字元，無效時同步拋出沒有code之Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)
 * @example
 * need test in nodejs.
 *
 * let test = async () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsBuildReadStreamText'
 *     fsCreateFolder(fdt) //創建臨時任務資料夾
 *
 *     let fn = 't1.txt'
 *     let fp = `${fdt}/${fn}`
 *
 *     fs.writeFileSync(fp, `abc
 * 測試中文
 * def123xyz
 * `, 'utf8')
 *
 *     let ev = fsBuildReadStreamText(fp)
 *
 *     ev.on('create', () => {
 *         console.log('create')
 *         ms.push({ 'create': '' })
 *     })
 *
 *     ev.on('line', (line) => {
 *         console.log('line', line)
 *         ms.push({ line })
 *     })
 *
 *     let pm = genPm()
 *     ev.on('close', () => {
 *         console.log('close')
 *         pm.resolve()
 *         ms.push({ 'close': '' })
 *     })
 *     await pm
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * await test()
 * // create
 * // line abc
 * // line 測試中文
 * // line def123xyz
 * // close
 * // ms [
 * //   { create: '' },
 * //   { line: 'abc' },
 * //   { line: '測試中文' },
 * //   { line: 'def123xyz' },
 * //   { close: '' }
 * // ]
 *
 * //範例二: 逐列等候, 並於讀到指定之列即停止
 * import fs from 'fs'
 * import readline from 'node:readline/promises'
 *
 * let test2 = async () => {
 *
 *     let fdt = './_test_fsBuildReadStreamText2'
 *     fsCreateFolder(fdt)
 *     let fp = `${fdt}/t1.txt`
 *     fs.writeFileSync(fp, 'abc\nstop\nxyz\n', 'utf8')
 *
 *     let stream = fs.createReadStream(fp, { encoding: 'utf8' })
 *     let rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
 *     let ls = []
 *     for await (let line of rl) {
 *         if (line === 'stop') {
 *             break //離開迴圈即關閉rl
 *         }
 *         await delay(10) //下一列會等候本列完成
 *         ls.push(line)
 *     }
 *     stream.destroy() //提早離開者須自行關閉stream
 *
 *     fsDeleteFolder(fdt)
 *     console.log(ls)
 *     return ls
 * }
 * await test2()
 * // => [ 'abc' ]
 *
 */
function fsBuildReadStreamText(fp) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01)
    let msgFp = chkFsPath(fp, 'fp')
    if (msgFp) {
        throw new Error(msgFp)
    }

    //check, 一次取得種類(連結不算檔案), 讀不到狀態者不當成不存在(R-FS-STATE-01); 拋出者為帶code之Error(R-FS-STATEERR-01)
    let ent = entryOf(fp, { fs })
    if (ent.kind !== 'file') {
        throw toResultError(wantErr(ent, 'file', 'invalid fp: must be an existing file'))
    }

    //ev
    let ev = evem() //line/close事件於readline與stream回呼內派發, 監聽器出錯不得殺行程, 故派發處以evEmit攔截

    //stream, 串流於下一輪事件才開檔, 故以呼叫當時之絕對路徑開啟(R-FS-CWD-01)
    let stream = fs.createReadStream(fsPathAbs(fp, path), { encoding: 'utf8' })

    //stream error, 底層stream之error(如open時檔案已消失ENOENT、無權限EACCES)無人監聽會殺行程, readline亦不轉發, 故轉為ev之error事件(msg為帶code之Error, 訊息改固定詞彙加錯誤碼, 不帶路徑); stream出錯後會自行destroy並派發close
    stream.on('error', (err) => {
        evEmit(ev, 'error', [{ fun: 'stream', msg: toResultError(err) }], { tag: 'fsBuildReadStreamText' })
    })

    //create, 須延後至呼叫端取得ev並註冊監聽器後才派發(同步emit時呼叫端尚未取得ev, 永遠監聽不到); nextTick早於任何I/O回呼, 而stream之open與read皆為非同步I/O, 故create必先於error、line與close
    process.nextTick(() => {
        evEmit(ev, 'create', [], { tag: 'fsBuildReadStreamText' })
    })

    //rl
    let rl = readline.createInterface({
        input: stream,
        crlfDelay: Infinity, //支援\r\n或\n
    })

    //rl line
    rl.on('line', (line) => {
        // console.log(`line`,line)
        evEmit(ev, 'line', [line], { tag: 'fsBuildReadStreamText' })
    })

    //rl error, 新版nodejs(實測v24)之readline會將input之error再於Interface上emit('error'), 無監聽者同樣殺行程; 同一錯誤已由stream.on('error')轉發, 此處僅吸收避免重複派發
    rl.on('error', () => {})

    // //rl close
    // rl.on('close', () => {
    //     // console.log('close')
    // })

    //stream close
    stream.on('close', () => {
        //stream close事件才代表檔案可刪除
        evEmit(ev, 'close', [], { tag: 'fsBuildReadStreamText' })
    })

    // //stream end
    // stream.on('end', () => {
    //     //stream end事件只是讀寫結束, 不代表檔案可刪除
    // })

    return ev
}


export default fsBuildReadStreamText
