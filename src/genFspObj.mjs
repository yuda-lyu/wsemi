import genErr from './genErr.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import isfile from './isfile.mjs'
import isblob from './isblob.mjs'
import isPlainObj from './isPlainObj.mjs'
import tagOf from './_tagOf.mjs'
import { readLength } from './_arrayLength.mjs'
import chkFsPath from './_chkFsPath.mjs'
import pathPosix, { argErr, segsOf } from './_pathPosix.mjs'


//READ_MAX, 一次讀入之大小上限(位元組), 同Node之fs.promises.readFile(2 GiB), 超過者拋ERR_FS_FILE_TOO_LARGE
let READ_MAX = 2147483647


//SYS_TEXT, 系統錯誤之說明: 除EIO外同Node; 訊息與欄位皆不帶路徑(R-FS-MSG-V20-01)
let SYS_TEXT = {
    ENOENT: 'no such file or directory',
    ENOTDIR: 'not a directory',
    EISDIR: 'illegal operation on a directory',
    EIO: 'i/o error, the file can not be read or was changed after it was selected',
}


//sysErr, 系統錯誤: code、syscall同Node, 使fs*Core得以分辨不存在與其他錯誤; 有原錯誤者置於cause(不可列舉)
function sysErr(code, syscall, cause) {
    let extra = cause === undefined ? { syscall } : { syscall, cause }
    return genErr(code, `${code}: ${SYS_TEXT[code]}, ${syscall}`, extra)
}


//foldName, 檔名之大小寫摺疊, 對照規則同NTFS: 逐一UTF-16碼元轉大寫, 只採可再轉回原字者('ß'不成為'SS', 'ı'不成為'I')
//  例外: 喬治亞、切羅基與較新之拉丁、西里爾等擴充字母NTFS不摺疊而此摺疊; 帶下標iota之希臘字母(U+1F80至U+1FFC, 27對)NTFS摺疊而此不摺疊
function foldName(name) {
    if (/^[ -~]*$/.test(name)) {
        return name.toUpperCase()
    }
    return name.split('').map((c) => {
        let u = c.toUpperCase()
        return u.toLowerCase() === c ? u : c
    }).join('')
}


//toList, 陣列或FileList取成元素清單; 其他輸入、length不可信或讀取拋錯者拋錯
function toList(files) {
    let vs = null
    try {
        if (Array.isArray(files)) {
            let n = readLength(files)
            vs = n === null ? null : Array.from({ length: n }, (_, i) => files[i])
        }
        else if (tagOf(files) === '[object FileList]') {
            let n = files.length
            vs = Number.isInteger(n) && n >= 0 ? Array.from(files) : null
        }
    }
    catch (err) {
        vs = null
    }
    if (vs === null) {
        throw new Error('invalid files: must be a FileList or an array')
    }
    return vs
}


//FOLDER, 資料夾之內容欄位
let FOLDER = { file: null, size: 0, mtimeMs: 0 }


//toItem, 元素取成{ path, file, size, mtimeMs }, 資料夾之file為null; 大小與修改時間於此時取好: 選入後才被刪除或改動之檔案, 其後才取者各瀏覽器之值不一(可能為0)
function toItem(v, i) {
    let msg = `invalid files[${i}]: must be a File, { path, file } or { path, type: 'folder' }`
    let r = null
    try {
        if (isfile(v)) {
            r = { path: v.webkitRelativePath || v.name, type: 'file', file: v }
        }
        else if (v !== null && typeof v === 'object' && v.path !== undefined) {
            r = { path: v.path, type: v.type, file: v.file }
        }
    }
    catch (err) {
        r = null
    }
    if (r === null) {
        throw new Error(msg)
    }

    //check, 路徑須為非空字串且不含NUL字元
    let msgPath = chkFsPath(r.path, `files[${i}].path`)
    if (msgPath) {
        throw new Error(msgPath)
    }

    //資料夾
    if (r.type === 'folder') {
        if (r.file !== undefined && r.file !== null) {
            throw new Error(`invalid files[${i}].file: must not be given for a folder`)
        }
        return { path: r.path, ...FOLDER }
    }

    //檔案, 大小與修改時間讀取拋錯或無法取整數者同非Blob, 不帶出原錯誤
    let f = null
    try {
        if (isblob(r.file)) {
            let ms = Math.trunc(r.file.lastModified) //Blob沒有修改時間, 為0
            f = { path: r.path, file: r.file, size: r.file.size, mtimeMs: Number.isFinite(ms) ? ms : 0 }
        }
    }
    catch (err) {}
    if (f === null) {
        throw new Error(`invalid files[${i}].file: must be a Blob or a File`)
    }
    return f
}


//genTree, 各檔案與其全部上層資料夾之樹: 逐段以Map存放, 不以完整路徑為鍵; 名稱為'__proto__'等者與一般檔名無異, 路徑內之「..」夾在根之內
function genTree(files, keyOf) {
    let ino = 0

    //node, file為null者為資料夾; by為建立此項之元素索引, given為明確給過此路徑之元素索引(由檔案路徑推得之上層資料夾與根為null); list為排序後之內容, 首次列舉時產生
    let node = (name, up, it, by) => {
        ino++
        return { name, up, ino, file: it.file, size: it.size, mtimeMs: it.mtimeMs, kids: it.file === null ? new Map() : null, by, given: null, list: null }
    }

    //errBoth, 同一路徑既為檔案又為資料夾之錯誤: 以索引指出相衝之元素, 不帶路徑
    let errBoth = (i, t) => {
        return new Error(`invalid files[${i}].path: must not be both a file and a folder (conflicts with files[${t.by}])`)
    }

    let root = node('', null, FOLDER, null)

    toList(files).forEach((v, i) => {
        let it = toItem(v, i)
        let segs = segsOf(it.path, true)
        if (segs.length === 0 && it.file !== null) { //根恆為資料夾, 並非與某一元素相衝
            throw new Error(`invalid files[${i}].path: must be a file path`)
        }
        let t = root
        segs.forEach((s, k) => {
            let kid = t.kids === null ? null : t.kids.get(keyOf(s))
            if (kid === undefined) {
                kid = node(s, t, k === segs.length - 1 ? it : FOLDER, i)
                t.kids.set(keyOf(s), kid)
            }
            if (kid === null) { //上層為已給過之檔案
                throw errBoth(i, t)
            }
            t = kid
        })
        if ((t.file === null) !== (it.file === null)) {
            throw errBoth(i, t)
        }
        if (t.given !== null) {
            throw new Error(`invalid files[${i}].path: must be a unique ${it.file === null ? 'folder' : 'file'} path (duplicated with files[${t.given}])`)
        }
        t.given = i
    })

    return root
}


//readFsOpt, 封裝版fs各方法之選項: keys為支援之鍵, 給了不支援之選項即拋錯(不忽略: 忽略recursive會使呼叫端少列檔案而不自知); 值為undefined、null者視為未給, 不支援之選項給false者等同不使用
function readFsOpt(opt, keys) {
    let r = Object.create(null)
    if (opt === undefined || opt === null) {
        return r
    }
    if (typeof opt === 'string' && keys.includes('encoding')) {
        r.encoding = opt //fs之字串選項為編碼
    }
    else if (isPlainObj(opt)) {
        for (let k of Object.keys(opt)) {
            let v = opt[k]
            if (v === undefined || v === null) {
                continue
            }
            if (keys.includes(k)) {
                r[k] = v
            }
            else if (v !== false) {
                throw argErr('ERR_INVALID_ARG_VALUE', keys.length > 0 ? `invalid opt: must only contain ${keys.join(', ')}` : 'invalid opt: must not contain any option')
            }
        }
    }
    else {
        throw argErr('ERR_INVALID_ARG_TYPE', 'invalid opt: must be an object')
    }
    if (r.encoding !== undefined && !(typeof r.encoding === 'string' && /^utf-?8$/i.test(r.encoding))) {
        throw argErr('ERR_INVALID_ARG_VALUE', 'invalid opt.encoding: must be utf8')
    }
    return r
}


//kindOf, 項目種類之三個判定函數(fs.Stats與fs.Dirent共用); 選入之檔案沒有連結
function kindOf(t) {
    return {
        isFile: () => t.kids === null,
        isDirectory: () => t.kids !== null,
        isSymbolicLink: () => false,
    }
}


//readBytes, 讀取Blob之內容: 選入後被刪除者為ENOENT, 其syscall由呼叫端給(同Node: readFile為open, openAsBlob為stat); 被改動、無權限或讀得之長度不符者為EIO
async function readBytes(blob, size, syscall) {
    let ab = null
    try {
        ab = await blob.arrayBuffer()
    }
    catch (err) {
        if (err && err.name === 'NotFoundError') {
            throw sysErr('ENOENT', syscall, err)
        }
        throw sysErr('EIO', 'read', err)
    }
    if (ab.byteLength !== size) {
        throw sysErr('EIO', 'read')
    }
    return new Uint8Array(ab)
}


//decodeUtf8, 解碼並保留BOM(同Node); 超過執行環境之字串長度上限時有拋錯者亦有回空字串者, 皆拋ERR_STRING_TOO_LONG
function decodeUtf8(u8a) {
    let td = new TextDecoder('utf-8', { ignoreBOM: true }) //置於try之外: 執行環境沒有TextDecoder者為其原錯誤, 不誤報為過長
    let c = ''
    let extra = {}
    try {
        c = td.decode(u8a)
    }
    catch (err) {
        extra = { cause: err }
    }
    if (c === '' && u8a.length > 0) {
        throw genErr('ERR_STRING_TOO_LONG', 'the file is too long to be read as a string, read it without encoding or use openAsBlob', extra)
    }
    return c
}


//genFs, 以樹為內容之唯讀fs
function genFs(root, keyOf) {

    //find, 取路徑所指之項目, 沒有者為null; 工作路徑為根, 故相對路徑亦自根起算
    let find = (fp) => {
        let t = root
        for (let s of segsOf(fp, true)) {
            t = t.kids === null ? undefined : t.kids.get(keyOf(s))
            if (t === undefined) {
                return null
            }
        }
        return t
    }

    //need, 同find, 但路徑無效或沒有該項目者拋錯
    let need = (fp, syscall) => {
        if (typeof fp !== 'string') {
            throw argErr('ERR_INVALID_ARG_TYPE', 'invalid path: must be a string')
        }
        if (fp.includes('\0')) {
            throw argErr('ERR_INVALID_ARG_VALUE', 'invalid path: must not contain a NUL character')
        }
        let t = fp === '' ? null : find(fp)
        if (t === null) {
            throw sysErr('ENOENT', syscall)
        }
        return t
    }

    //needFile, 同need, 但為資料夾者拋錯
    let needFile = (fp, syscall) => {
        let t = need(fp, syscall)
        if (t.kids !== null) {
            throw sysErr('EISDIR', 'read')
        }
        return t
    }

    let existsSync = (fp) => {
        return typeof fp === 'string' && fp !== '' && find(fp) !== null
    }

    let genStat = (syscall) => (fp, opt) => {
        let o = readFsOpt(opt, ['bigint', 'throwIfNoEntry'])
        let t = null
        try {
            t = need(fp, syscall)
        }
        catch (err) {
            if (o.throwIfNoEntry === false && err.code === 'ENOENT') {
                return undefined
            }
            throw err
        }
        let num = o.bigint ? BigInt : Number
        return { ...kindOf(t), dev: num(1), ino: num(t.ino), nlink: num(1), size: num(t.size), mtimeMs: num(t.mtimeMs), mtime: new Date(t.mtimeMs) }
    }
    let statSync = genStat('stat')
    let lstatSync = genStat('lstat')

    //readdirSync, 次序固定而與選入之方式無關: 依大小寫摺疊後之名稱排序(同Windows之檔案系統), 相同者再依原名稱
    let readdirSync = (fd, opt) => {
        let o = readFsOpt(opt, ['withFileTypes', 'encoding'])
        let t = need(fd, 'scandir')
        if (t.kids === null) {
            throw sysErr('ENOTDIR', 'scandir')
        }
        if (t.list === null) {
            t.list = [...t.kids.values()]
                .map((kid) => ({ kid, fold: foldName(kid.name) }))
                .sort((a, b) => (a.fold < b.fold ? -1 : a.fold > b.fold ? 1 : a.kid.name < b.kid.name ? -1 : 1))
                .map((v) => v.kid)
        }
        return t.list.map((kid) => (o.withFileTypes ? { name: kid.name, parentPath: fd, ...kindOf(kid) } : kid.name))
    }

    //realpathSync, 沒有連結, 故為解析後之絕對路徑; 不分大小寫時回傳選入時之原名稱
    let realpathSync = (fp, opt) => {
        readFsOpt(opt, ['encoding'])
        let names = []
        for (let t = need(fp, 'lstat'); t.up !== null; t = t.up) {
            names.unshift(t.name)
        }
        return `/${names.join('/')}`
    }

    let readFile = async (fp, opt) => {
        let o = readFsOpt(opt, ['encoding'])
        let t = needFile(fp, 'open')
        if (t.size > READ_MAX) {
            throw genErr('ERR_FS_FILE_TOO_LARGE', 'the file is larger than 2 GiB, use openAsBlob')
        }
        let u8a = await readBytes(t.file, t.size, 'open')
        return o.encoding === undefined ? u8a : decodeUtf8(u8a)
    }

    //openAsBlob, 回傳選入之File或Blob本身(不讀入內容, 可供分段讀取); 先讀首個位元組確認仍可讀, 避免已被刪除之檔案其後以分段讀取時當成空檔
    let openAsBlob = async (fp, opt) => {
        readFsOpt(opt, [])
        let t = needFile(fp, 'stat')
        await readBytes(t.size > 0 ? t.file.slice(0, 1) : t.file, Math.min(t.size, 1), 'stat')
        return t.file
    }

    return {
        existsSync,
        statSync,
        lstatSync,
        readdirSync,
        realpathSync,
        openAsBlob,
        promises: {
            stat: async (fp, opt) => statSync(fp, opt),
            lstat: async (fp, opt) => lstatSync(fp, opt),
            readdir: async (fd, opt) => readdirSync(fd, opt),
            readFile,
        },
    }
}


/**
 * 將選入之檔案做成唯讀之檔案操作物件{ fs, path }，可直接作為fs*Core系函數之opt，使同一段檔案讀取程式於瀏覽器與Node皆可執行
 *
 * files為必須參數，於瀏覽器與Node之行為相同：fs之內容即為該等檔案，path以「/」分隔。本函數不匯入亦不回傳執行環境內建之fs；Node端要讀取磁碟檔案者，由其入口自行匯入fs與path，注入同一段程式(見範例)
 *
 * 唯讀fs提供existsSync、statSync、lstatSync、readdirSync、realpathSync、openAsBlob、promises.stat、promises.lstat、promises.readdir、promises.readFile。瀏覽器之主執行緒無法同步讀取檔案內容，故不提供readFileSync，亦不提供任何寫入方法；需要該等方法之fs*Core會回報opt.fs缺少之方法名稱
 * 1. 路徑以「/」分隔，工作路徑固定為根「/」：'a/b.txt'與'/a/b.txt'為同一檔案，超出根之「..」夾在根之內；選入之檔案沒有連結，lstatSync與statSync結果相同
 * 2. statSync之size、mtimeMs、mtime為呼叫本函數當下之大小與修改時間，資料夾與沒有修改時間之Blob為0；另提供dev、ino、nlink；支援選項bigint、throwIfNoEntry
 * 3. readdirSync之次序固定而與選入之方式無關，同Windows之Node；支援選項withFileTypes、encoding(僅utf8)。此次序與opt.useIgnoreCase之大小寫對照，於喬治亞、切羅基、帶下標iota之希臘字母及較新之拉丁、西里爾等擴充字母與Windows不盡相同
 * 4. promises.readFile未給編碼回傳Uint8Array，編碼給'utf8'回傳字串並保留BOM(同Node)，其他編碼拋錯；超過2 GiB者錯誤碼為ERR_FS_FILE_TOO_LARGE，過長而無法成為字串者為ERR_STRING_TOO_LONG。openAsBlob以Promise回傳選入之File或Blob本身，供大檔分段讀取，不支援選項；其回傳後檔案才被刪除或改動者，讀取該File或Blob時為執行環境之原錯誤(DOMException，name為NotFoundError或NotReadableError)，不帶第5點之錯誤碼
 * 5. 選入後檔案被刪除者，讀取時錯誤碼為ENOENT，但執行環境未區分刪除與改動者(如Node之fs.openAsBlob所得之Blob)為EIO；被改動或無法讀取者為EIO。執行環境之原錯誤於cause，須重新選入。Chromium系瀏覽器只依修改時間判斷檔案是否改動，內容已改而修改時間未變者，promises.readFile於長度亦改變時仍為EIO，長度未變者及openAsBlob無法察覺
 * 6. 錯誤之code與syscall同Node(ENOENT、ENOTDIR、EISDIR、EIO，引數無效為ERR_INVALID_ARG_TYPE、ERR_INVALID_ARG_VALUE)，訊息與欄位不帶路徑；給了上列以外之選項(如readdirSync之recursive)者拋錯而不忽略
 *
 * path提供sep、isAbsolute、normalize、join、resolve、basename、dirname、extname、relative，結果同Node之path.posix於工作路徑為「/」時
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/genFspObj.test.mjs Github}
 * @memberOf wsemi
 * @param {FileList|Array} files 輸入檔案清單，必須參數，可為FileList(檔案輸入框、拖放)或陣列，空清單為只有根資料夾；非FileList或陣列者(含未給、null、類陣列物件)同步拋出Error('invalid files: must be a FileList or an array')。元素可為：
 *   File：路徑取webkitRelativePath(以資料夾選入者)，沒有者取name(瀏覽器之資料夾輸入框不提供空資料夾)；
 *   { path, file }：file為File或Blob，domDropFiles回傳之filesTree(只有檔案)與entries(含資料夾)可直接給入；
 *   { path, type: 'folder' }：資料夾，供列出空資料夾(有檔案之資料夾不必給)。
 *   元素不合者同步拋出Error(如'invalid files[0]: must be a File, { path, file } or { path, type: 'folder' }')；路徑重複者('invalid files[2].path: must be a unique file path (duplicated with files[0])'，資料夾者為folder path)、同一路徑既為檔案又為資料夾者('invalid files[2].path: must not be both a file and a folder (conflicts with files[0])')、檔案之路徑為根者('invalid files[0].path: must be a file path')亦同步拋出Error；訊息以索引指出元素，皆不帶檔名
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useIgnoreCase=false] 輸入路徑是否不分大小寫布林值，true為不分(同Windows，只有大小寫不同之兩路徑視為重複)，列舉與realpathSync仍回傳原名稱；須為原始布林，非預期之輸入視為未給，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.useIgnoreCase為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳檔案操作物件，fs欄位為檔案系統物件，path欄位為路徑物件
 * @example
 *
 * async function test() {
 *
 *     let files = [
 *         { path: 'data/readme.txt', file: new Blob(['abc中文']) },
 *         { path: 'data/sub/b.json', file: new Blob(['{"n":1}']) },
 *         { path: 'data/empty', type: 'folder' },
 *     ]
 *     let { fs, path } = genFspObj(files)
 *
 *     console.log(fs.readdirSync('data'))
 *     // => [ 'empty', 'readme.txt', 'sub' ]
 *
 *     console.log(path.join('data', 'sub', 'b.json'), fs.existsSync('/data/sub/b.json'))
 *     // => data/sub/b.json true
 *
 *     console.log(await fs.promises.readFile('data/readme.txt', 'utf8'))
 *     // => abc中文
 *
 *     console.log(fsGetFilesInFolderCore('data', { fs, path }).map((v) => v.path))
 *     // => [ '/data/readme.txt', '/data/sub/b.json' ]
 *
 *     try {
 *         genFspObj(null)
 *     }
 *     catch (err) {
 *         console.log(err.message)
 *     }
 *     // => invalid files: must be a FileList or an array
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 * //one reading function for the browser and for nodejs, fsp is { fs, path }
 * //let listFiles = (fsp) => fsGetFilesInFolderCore('data', fsp).map((v) => v.name)
 *
 * //entry of the browser: the files selected by <input type="file" webkitdirectory>
 * //listFiles(genFspObj(input.files))
 *
 * //entry of nodejs: import the built-in fs and path there, genFspObj is not needed
 * //import fs from 'fs'
 * //import path from 'path'
 * //listFiles({ fs, path })
 *
 */
function genFspObj(files, opt = {}) {

    //useIgnoreCase
    let rd = getOptReader('wsemi genFspObj', opt, { keys: ['useIgnoreCase'] })
    let useIgnoreCase = rd('useIgnoreCase', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true

    //keyOf, 一段名稱之鍵
    let keyOf = useIgnoreCase ? foldName : (name) => name

    return { fs: genFs(genTree(files, keyOf), keyOf), path: pathPosix }
}


export default genFspObj
