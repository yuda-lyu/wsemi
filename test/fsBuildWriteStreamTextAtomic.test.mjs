import fs from 'fs'
import path from 'path'
import fsBuildWriteStreamText from '../src/fsBuildWriteStreamText.mjs'
import { mkRoot, rmRoot } from './tools/fsSafeKit.mjs'
import casesOf from './tools/fsBuildWriteStreamTextAtomicCases.mjs'


//規格: fsBuildWriteStreamText之JSDoc之opt.atomic、R-FS-WRITE-ATOMIC-STREAM-01; 案例內容在test/tools/fsBuildWriteStreamTextAtomicCases.mjs
let NAME = 'writeStreamAtomic'


describe(`fsBuildWriteStreamText: opt.atomic為true時寫於同夾暫存檔, 正常結束才就位`, function() {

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
        root = path.resolve(mkRoot(NAME)) //有案切換工作目錄, 故用絕對路徑
    })

    after(function() {
        rmRoot(NAME)
    })

    for (let [name, fn] of casesOf({ fsBuildWriteStreamText })) {
        it(name, function() {
            return fn({ dir, skip: () => this.skip() })
        })
    }

})
