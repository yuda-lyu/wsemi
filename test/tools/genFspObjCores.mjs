//genFspObjCores.mjs: 以genFspObj之回傳逐一呼叫全部fs*Core之呼叫表與執行(genFspObj.test.mjs與其子行程genFspObjRunner.mjs共用, 不帶.test., 不被runner抓取)
//  不匯入任何Node內建模組, 可於封鎖內建模組且沒有全域process與Buffer之環境使用


//mkFiles, 固定之選入內容: 文字、帶BOM之JSON、空檔、二進位與空資料夾
let bin = new Uint8Array(3000).map((v, i) => i % 251)
let mkFiles = () => [
    { path: 'd/a.txt', file: new Blob(['abc中文']) },
    { path: 'd/a.json', file: new Blob(['\uFEFF{"n":[1,"測試"]}']) },
    { path: 'd/sub/b.bin', file: new Blob([bin]) },
    { path: 'd/sub/zero.bin', file: new Blob([]) },
    { path: 'd/empty', type: 'folder' },
]


//CALLS, 各fs*Core之引數(不含最後之opt); 讀取類與雜湊類為read, 其餘(寫入、刪除、下載)為write
let CALLS = {
    read: {
        fsChkFileTargetCore: ['/d/a.txt', 'fp'],
        fsExistsCore: ['d/a.txt'],
        fsGetEntryKindCore: ['d/sub'],
        fsGetFilesInFolderCore: ['d'],
        fsGetFoldersInFolderCore: ['d'],
        fsIsFileCore: ['d/a.txt'],
        fsIsFolderCore: ['d/empty'],
        fsIsPathOverlapCore: [['/d', '/d/sub']],
        fsIsSameFileCore: ['/d/a.txt', 'd/sub/../a.txt'],
        fsTreeFolderCore: ['d'],
        fsReadTextCore: ['d/a.txt'],
        fsReadJsonCore: ['d/a.json'],
        fsRealPathCore: ['d/a.txt'],
        fsGetFileHashCore: ['d/sub/b.bin'],
        fsGetFileBasicHashCore: ['d/sub/b.bin'],
        fsGetFileXxHashCore: ['d/sub/b.bin'],
        fsGetFilesWithHashInFolderCore: ['d'],
        fsTreeFolderWithHashCore: ['d'],
        fsGetFolderBasicHashCore: ['d/sub'],
    },
    write: {
        fsAppendLineCore: ['e.txt', 'x'],
        fsCleanFolderCore: ['d'],
        fsCopyFileCore: ['d/a.txt', 'd/n.txt'],
        fsCopyFileSafeCore: ['d/a.txt', 'd/n.txt'],
        fsCopyFolderCore: ['d', 'e'],
        fsCopyFolderSafeCore: ['d', 'e'],
        fsCreateFileCore: ['e.txt', 'x'],
        fsCreateFolderCore: ['e'],
        fsDeleteFileCore: ['d/a.txt'],
        fsDeleteFileSafeCore: ['d/a.txt'],
        fsDeleteFolderCore: ['d'],
        fsDeleteFolderSafeCore: ['d'],
        fsDownloadFileCore: ['http://x.invalid/a', 'e.txt'],
        fsDownloadFileVerifyCore: ['http://x.invalid/a', 'e.txt', { sha256: 'a'.repeat(64) }],
        fsEnsureBinsCore: [{}],
        fsMergeFilesCore: [['d/a.txt'], 'e.txt'],
        fsRenameFileCore: ['d/a.txt', 'd/n.txt'],
        fsRenameFileSafeCore: ['d/a.txt', 'd/n.txt'],
        fsRenameFolderCore: ['d', 'e'],
        fsRenameFolderSafeCore: ['d', 'e'],
        fsSyncFolderCore: ['d', 'e'],
        fsWriteBufferAtomicCore: ['e.txt', new Uint8Array(1)],
        fsWriteJsonCore: ['e.txt', {}],
        fsWriteTextAtomicCore: ['e.txt', 'x'],
        fsWriteTextCore: ['e.txt', 'x'],
    },
}


//MORE, 另加入opt之鍵(未列者無)
let MORE = {
    fsTreeFolderWithHashCore: { forFolder: true },
}


/**
 * 以genFspObj之回傳呼叫一支fs*Core
 *
 * @param {Function} core 輸入fs*Core函數
 * @param {Array} args 輸入引數陣列(不含opt)
 * @param {Object} fsp 輸入genFspObj之回傳
 * @param {Object} [more={}] 輸入另加入opt之鍵，如{ useSync: false }
 * @returns {Promise<Object>} 回傳{ mode, r }或{ mode, err }，mode為'sync'或'async'，err為{ error }、拋出或reject之訊息字串
 */
async function callCore(core, args, fsp, more = {}) {
    let mode = 'sync'
    try {
        let p = core(...args, { ...fsp, ...more })
        mode = p instanceof Promise ? 'async' : 'sync'
        let r = await p
        return r !== null && typeof r === 'object' && 'error' in r ? { mode, err: r.error instanceof Error ? r.error.message : r.error } : { mode, r }
    }
    catch (err) {
        return { mode, err: err instanceof Error ? err.message : err }
    }
}


/**
 * 以genFspObj之回傳逐一呼叫全部fs*Core
 *
 * @param {Function} imp 輸入依名稱取得src函數之函數，格式為async(name)=>Function
 * @returns {Promise<Object>} 回傳物件，鍵為函數名稱(有兩種模式者另有'名稱 useSync false'或'名稱 useSync true'，即非預設之模式)，值為callCore之結果
 */
async function runCores(imp) {
    let genFspObj = await imp('genFspObj')
    let rs = {}
    for (let [name, args] of Object.entries({ ...CALLS.read, ...CALLS.write })) {
        let core = await imp(name)
        rs[name] = await callCore(core, args, genFspObj(mkFiles()), MORE[name])
        if (['fsReadTextCore', 'fsReadJsonCore'].includes(name)) {
            rs[`${name} useSync false`] = await callCore(core, args, genFspObj(mkFiles()), { useSync: false })
        }
        if (name === 'fsGetFileHashCore') {
            rs[`${name} useSync true`] = await callCore(core, args, genFspObj(mkFiles()), { useSync: true })
        }
    }
    return JSON.parse(JSON.stringify(rs))
}


export { CALLS, bin, runCores }
