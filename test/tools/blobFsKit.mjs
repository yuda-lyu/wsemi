//blobFsKit.mjs: 以Blob為內容之唯讀fs與path(供注入fs之測試共用, 不帶.test., 不被runner抓取)
//  形態同瀏覽器內以使用者選入之File為內容者: 是否存在、大小、列舉為同步, 內容只能非同步讀取(promises.readFile、openAsBlob), 沒有createReadStream與寫入方法, readFileSync拋錯
//  不匯入任何Node內建模組, 可於封鎖內建模組且沒有全域process與Buffer之環境使用


//mkErr, 同Node之錯誤形狀(訊息帶路徑, 另有code)
let mkErr = (code, act, fp) => Object.assign(new Error(`${code}: ${act} '${fp}'`), { code, syscall: act, path: fp })


//toSegs, 路徑轉為各段
let toSegs = (fp) => {
    let rs = []
    for (let s of String(fp).split('/')) {
        if (s === '..') {
            rs.pop()
        }
        else if (s !== '' && s !== '.') {
            rs.push(s)
        }
    }
    return rs
}


//blobPath, 以'/'分隔之path, 只提供注入之Core所需者(工作路徑固定為根)
let blobPath = {
    sep: '/',
    resolve: (...ps) => `/${toSegs(ps.reduce((a, p) => (String(p).startsWith('/') ? p : `${a}/${p}`), '')).join('/')}`,
    basename: (fp) => toSegs(fp).pop() || '',
    dirname: (fp) => `/${toSegs(fp).slice(0, -1).join('/')}`,
}


/**
 * 建立以Blob為內容之唯讀fs
 *
 * @param {Object} files 輸入檔案物件，鍵為以'/'起首之絕對路徑，值為Uint8Array、字串或Blob；上層資料夾自動建立
 * @param {Array} [folders=[]] 輸入另須存在之空資料夾之絕對路徑陣列，預設[]
 * @returns {Object} 回傳{ fs, calls }，calls為各內容讀取方法之呼叫紀錄陣列，元素為[方法名, ...引數]
 */
function mkBlobFs(files, folders = []) {
    let calls = []

    //nodes, 資料夾之值為Set(其下之名稱), 檔案之值為Blob
    let nodes = new Map([['/', new Set()]])
    let addDir = (fd) => {
        if (!nodes.has(fd)) {
            nodes.set(fd, new Set())
            addDir(blobPath.dirname(fd)).add(blobPath.basename(fd))
        }
        return nodes.get(fd)
    }
    for (let fd of folders) {
        addDir(fd)
    }
    for (let [fp, v] of Object.entries(files)) {
        addDir(blobPath.dirname(fp)).add(blobPath.basename(fp))
        nodes.set(fp, v instanceof Blob ? v : new Blob([v]))
    }

    let getNode = (fp, act) => {
        let t = nodes.get(blobPath.resolve(fp))
        if (t === undefined) {
            throw mkErr('ENOENT', act, fp)
        }
        return t
    }
    let getBlob = (fp) => {
        let t = getNode(fp, 'open')
        if (t instanceof Set) {
            throw mkErr('EISDIR', 'read', fp)
        }
        return t
    }
    let stat = (fp) => {
        let t = getNode(fp, 'stat')
        return {
            size: t instanceof Set ? 0 : t.size,
            isFile: () => !(t instanceof Set),
            isDirectory: () => t instanceof Set,
            isSymbolicLink: () => false,
        }
    }

    let fs = {
        statSync: stat,
        lstatSync: stat,
        readdirSync: (fd) => [...getNode(fd, 'scandir')],
        readFileSync: (fp) => {
            throw mkErr('ENOSYS', 'read', fp)
        },
        openAsBlob: async (fp) => {
            calls.push(['openAsBlob', fp])
            return getBlob(fp)
        },
        promises: {
            readFile: async (fp, enc) => {
                calls.push(['readFile', fp, enc])
                let u8a = new Uint8Array(await getBlob(fp).arrayBuffer())
                return enc === 'utf8' ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(u8a) : u8a //ignoreBOM為true者保留檔首之U+FEFF, 同Node之'utf8'
            },
        },
    }

    return { fs, calls }
}


export { blobPath }
export default mkBlobFs
