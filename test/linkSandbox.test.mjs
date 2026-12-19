//測試工具test/tools/linkSandbox.mjs: 懸空掛載點型目錄連結(指向已刪除)之走訪與清除(第1360項)
//  Node之lstat對指向磁碟區GUID路徑而目標已刪除之junction回ENOENT(非連結亦非資料夾), 須以上層列舉之Dirent辨識後照樣移除
import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { makeMountLink, snapshot, listLinks, removeSandbox } from './tools/linkSandbox.mjs'


describe(`linkSandbox dangling mount-point junction`, function() {

    let root = path.resolve('./test/_tmp/linkSandbox')
    let box = path.join(root, 'box')
    let fdTar = path.join(root, 'out', 'tar')
    let fpLink = path.join(box, 'mtGone')

    //setup, box內建掛載點型目錄連結mtGone指向box外之tar, 再刪除tar; 不支援掛載點型者(非Windows)回false
    let setup = () => {
        fs.mkdirSync(box, { recursive: true })
        fs.mkdirSync(fdTar, { recursive: true })
        fs.writeFileSync(path.join(box, 'a.txt'), 'a')
        if (!makeMountLink(fdTar, fpLink)) {
            return false
        }
        fs.rmdirSync(fdTar)
        return true
    }

    //drop, 不經被測工具之清除(工具本身未修時亦可清乾淨): rmdirSync只移除連結本身
    let drop = () => {
        try {
            fs.rmdirSync(fpLink)
        }
        catch (err) {}
        fs.rmSync(root, { recursive: true, force: true })
    }

    beforeEach(drop)
    after(drop)

    it(`should list the dangling junction, include it in the snapshot, and remove the sandbox`, function() {
        if (!setup()) {
            this.skip()
        }
        assert.throws(() => fs.lstatSync(fpLink), { code: 'ENOENT' }) //夾具前提: lstat取不到而列舉之Dirent仍在
        assert.deepStrictEqual(listLinks(box), [fpLink])
        assert.deepStrictEqual(snapshot(box), ['f a.txt=a', 'l mtGone'])
        removeSandbox(box)
        assert.ok(!fs.existsSync(box))
    })

})
