import fs from 'fs'
import path from 'path'
import fsCopyFileSafe from '../src/fsCopyFileSafe.mjs'
import fsCopyFileSafeCore from '../src/fsCopyFileSafeCore.mjs'
import fsCopyFolderSafe from '../src/fsCopyFolderSafe.mjs'
import fsCopyFolderSafeCore from '../src/fsCopyFolderSafeCore.mjs'
import fsRenameFileSafe from '../src/fsRenameFileSafe.mjs'
import fsRenameFileSafeCore from '../src/fsRenameFileSafeCore.mjs'
import fsRenameFolderSafe from '../src/fsRenameFolderSafe.mjs'
import fsRenameFolderSafeCore from '../src/fsRenameFolderSafeCore.mjs'
import fsDeleteFileSafe from '../src/fsDeleteFileSafe.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import fsDeleteFolderSafe from '../src/fsDeleteFolderSafe.mjs'
import fsDeleteFolderSafeCore from '../src/fsDeleteFolderSafeCore.mjs'
import { mkRoot, rmRoot } from './tools/fsSafeKit.mjs'
import casesOf from './tools/fsSafeUseSyncCases.mjs'


//規格: fs*Safe六對函數之JSDoc之opt.useSync、R-SYNC-ASYNC-01、R-FS-SAFE-01規則21、R-FS-CWD-01; 案例內容在test/tools/fsSafeUseSyncCases.mjs
let NAME = 'safeUseSync'


describe(`fsCopyFileSafe等六對Safe系函數: opt.useSync為false時以計時器等待並回傳Promise`, function() {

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

    let cases = casesOf({ fsCopyFileSafe, fsCopyFileSafeCore, fsCopyFolderSafe, fsCopyFolderSafeCore, fsRenameFileSafe, fsRenameFileSafeCore, fsRenameFolderSafe, fsRenameFolderSafeCore, fsDeleteFileSafe, fsDeleteFileSafeCore, fsDeleteFolderSafe, fsDeleteFolderSafeCore })
    for (let [name, fn] of cases) {
        it(name, async function() {
            await fn({ dir, skip: () => this.skip() })
        })
    }

})
