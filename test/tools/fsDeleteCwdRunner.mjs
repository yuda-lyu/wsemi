//fsDeleteCwdRunner.mjs: 於指定之工作目錄(spawn之cwd, 一律為test/_tmp下自建之夾具)內, 以真實檔案系統對各路徑呼叫刪除與清空資料夾之函數; 供fsDeleteCwd.test.mjs以runChildCase呼叫
//  caseName為夾具內之清單檔絕對路徑, 內容為JSON陣列[[說明, 路徑, 標記檔], …]; 每一列、每一函數之前以標記檔重建該資料夾
//  結果: { [函數名]: { [說明]: [error摘要或'success', 標記檔是否仍在] } }
import fs from 'fs'
import path from 'path'
import fsDeleteFolder from '../../src/fsDeleteFolder.mjs'
import fsDeleteFolderCore from '../../src/fsDeleteFolderCore.mjs'
import fsDeleteFolderSafe from '../../src/fsDeleteFolderSafe.mjs'
import fsDeleteFolderSafeCore from '../../src/fsDeleteFolderSafeCore.mjs'
import fsCleanFolder from '../../src/fsCleanFolder.mjs'
import fsCleanFolderCore from '../../src/fsCleanFolderCore.mjs'


let funs = {
    fsDeleteFolder,
    fsDeleteFolderCore: (fd) => fsDeleteFolderCore(fd, { fs, path }),
    fsDeleteFolderSafe: (fd) => fsDeleteFolderSafe(fd, { retries: 0 }),
    fsDeleteFolderSafeCore: (fd) => fsDeleteFolderSafeCore(fd, { fs, path, retries: 0 }),
    fsCleanFolder,
    fsCleanFolderCore: (fd) => fsCleanFolderCore(fd, { fs, path }),
}


//check, 工作目錄、各刪除目標(各種寫法, 不分大小寫比對)與各標記檔須在自建之夾具內(其下至少一層), 不符即不執行任何刪除
let mark = (path.join('test', '_tmp', 'fsSafe', 'deleteCwd') + path.sep).toLowerCase()
let inFixture = (p) => (path.resolve(p).toLowerCase().split(mark)[1] || '') !== ''
let rows = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
if (!inFixture(process.cwd()) || !rows.every(([, fd, fp]) => inFixture(fd) && inFixture(fp))) {
    throw new Error('the working directory and every target must be in the fixture')
}

let r = {}
for (let [name, f] of Object.entries(funs)) {
    r[name] = {}
    for (let [lab, fd, fp] of rows) {
        fs.mkdirSync(path.dirname(fp), { recursive: true })
        fs.writeFileSync(fp, 'x')
        let x = f(fd)
        let e = x.error
        r[name][lab] = [e === undefined ? 'success' : (typeof e === 'string' ? e : `${e.message}|${e.code}`), fs.existsSync(fp)]
    }
}
console.log('@@R@@' + JSON.stringify(r))
