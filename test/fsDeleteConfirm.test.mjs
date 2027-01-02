import fs from 'fs'
import path from 'path'
import fsDeleteFile from '../src/fsDeleteFile.mjs'
import fsDeleteFileCore from '../src/fsDeleteFileCore.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsDeleteFolderCore from '../src/fsDeleteFolderCore.mjs'
import fsDeleteFileSafe from '../src/fsDeleteFileSafe.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import fsDeleteFolderSafe from '../src/fsDeleteFolderSafe.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import { mkRoot, rmRoot } from './tools/fsSafeKit.mjs'
import casesOf from './tools/fsDeleteConfirmCases.mjs'


//規格: 刪除檔案與資料夾四對函數之JSDoc(刪除後確認)與R-FS-SAFE-01規則20、R-FS-STATE-01; 案例內容在test/tools/fsDeleteConfirmCases.mjs
let NAME = 'delConfirm'


describe(`fsDeleteFile、fsDeleteFolder與Safe版: 刪除後確認項目已不存在`, function() {

    this.timeout(30000)
    let root = ''
    let nCase = 0
    let dir = () => {
        nCase++
        let d = path.join(root, `c${nCase}`)
        fs.mkdirSync(d)
        return d
    }

    before(function() {
        root = mkRoot(NAME)
    })

    after(function() {
        rmRoot(NAME)
    })

    let cases = casesOf({ fsDeleteFile, fsDeleteFileCore, fsDeleteFolder, fsDeleteFolderCore, fsDeleteFileSafe, fsDeleteFileSafeCore, fsDeleteFolderSafe, fsDeleteFolderSafeCore })
    for (let [name, fn] of cases) {
        it(name, async function() {
            await fn({ dir, skip: () => this.skip() })
        })
    }

})
