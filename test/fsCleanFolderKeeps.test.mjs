import fs from 'fs'
import path from 'path'
import fsCleanFolder from '../src/fsCleanFolder.mjs'
import fsCleanFolderCore from '../src/fsCleanFolderCore.mjs'
import { mkRoot, rmRoot } from './tools/fsSafeKit.mjs'
import casesOf from './tools/fsCleanFolderKeepsCases.mjs'


//規格: fsCleanFolder(Core)之JSDoc之opt.keeps、R-FS-CLEAN-KEEPS-01; 案例內容在test/tools/fsCleanFolderKeepsCases.mjs
let NAME = 'cleanKeeps'


describe(`fsCleanFolder、fsCleanFolderCore: opt.keeps保留指定名稱之項目`, function() {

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

    for (let [name, fn] of casesOf({ fsCleanFolder, fsCleanFolderCore })) {
        it(name, function() {
            return fn({ dir, skip: () => this.skip() })
        })
    }

})
