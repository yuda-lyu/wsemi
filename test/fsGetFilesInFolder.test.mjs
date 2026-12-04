import assert from 'assert'
import _ from 'lodash-es'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsWriteText from '../src/fsWriteText.mjs'
import fsGetFilesInFolder from '../src/fsGetFilesInFolder.mjs'
import fs from 'fs'
import path from 'path'
import fsGetFilesInFolderCore from '../src/fsGetFilesInFolderCore.mjs'
import fsTreeFolderCore from '../src/fsTreeFolderCore.mjs'


describe(`fsGetFilesInFolder`, function() {

    let test = () => {

        let ms = []

        let t = '_test_fsGetFilesInFolder'
        let fdt = './_test_fsGetFilesInFolder'
        fsCreateFolder(fdt) //創建臨時任務資料夾

        let ftpath = (v) => {
            // console.log(v, 'v.path', v.path)
            let ss = _.split(v.path, t)
            // console.log('ss', ss)
            let p = ss[1]
            p = p.replaceAll('\\', '/')
            p = `.${p}`
            // console.log('p', p)
            v.path = p
            return v
        }

        let ftpaths = (vs) => {
            return _.map(_.cloneDeep(vs), ftpath)
        }

        fsWriteText(`${fdt}/z1.txt`, 'z1')
        fsWriteText(`${fdt}/abc/z2.txt`, 'z2')
        fsWriteText(`${fdt}/def/ijk/z3.txt`, 'z3')
        fsCreateFolder(`${fdt}/mno/pqr`)

        let r1 = fsGetFilesInFolder(fdt, { levelLimit: 1 })
        // console.log('fsGetFilesInFolder(levelLimit=1)', ftpaths(r1))
        ms.push({ 'fsGetFilesInFolder(evelLimit=1)': ftpaths(r1) })

        let rall = fsGetFilesInFolder(fdt)
        // console.log('fsGetFilesInFolder(levelLimit=unset)', ftpaths(rall))
        ms.push({ 'fsGetFilesInFolder(evelLimit=unset)': ftpaths(rall) })

        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', JSON.stringify(ms))
        return ms
    }
    // test()
    // fsGetFilesInFolder(levelLimit=1) [ { level: 1, path: './z1.txt', name: 'z1.txt' } ]
    // fsGetFilesInFolder(levelLimit=unset) [
    //   { level: 2, path: './abc/z2.txt', name: 'z2.txt' },
    //   { level: 3, path: './def/ijk/z3.txt', name: 'z3.txt' },
    //   { level: 1, path: './z1.txt', name: 'z1.txt' }
    // ]
    let ms = [{ 'fsGetFilesInFolder(evelLimit=1)': [{ 'level': 1, 'path': './z1.txt', 'name': 'z1.txt' }] }, { 'fsGetFilesInFolder(evelLimit=unset)': [{ 'level': 2, 'path': './abc/z2.txt', 'name': 'z2.txt' }, { 'level': 3, 'path': './def/ijk/z3.txt', 'name': 'z3.txt' }, { 'level': 1, 'path': './z1.txt', 'name': 'z1.txt' }] }]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsGetFilesInFolder opt.excludeNames (排程第895項B9)`, function() {

    let fd = './test/_tmp/fsGetFilesInFolderExclude'
    let MSG = 'invalid opt.excludeNames: must be an array of non-empty strings'

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        for (let f of ['a.txt', 'node_modules/m/x.js', 'keep/node_modules/y.js', 'keep/b.txt', 'Node_Modules2/z.txt', 'x/.git']) {
            fs.mkdirSync(path.dirname(`${fd}/${f}`), { recursive: true })
            fs.writeFileSync(`${fd}/${f}`, 'f')
        }
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    let rels = (rs) => rs.map((r) => path.relative(fd, r.path).replace(/\\/g, '/')).sort()
    let all = ['Node_Modules2/z.txt', 'a.txt', 'keep/b.txt', 'keep/node_modules/y.js', 'node_modules/m/x.js', 'x/.git']

    it(`should keep listing everything without excludeNames or with []`, function() {
        for (let opt of [undefined, {}, { excludeNames: null }, { excludeNames: [] }]) {
            assert.strict.deepStrictEqual(rels(fsGetFilesInFolder(fd, opt)), all)
        }
    })

    it(`should not enter folders whose name matches, keeping files of the same name`, function() {
        let want = ['Node_Modules2/z.txt', 'a.txt', 'keep/b.txt', 'x/.git']
        assert.strict.deepStrictEqual(rels(fsGetFilesInFolder(fd, { excludeNames: ['node_modules', '.git', 'node_modules2'] })), want) //區分大小寫; 檔案'.git'照列
        assert.strict.deepStrictEqual(rels(fsGetFilesInFolderCore(fd, { fs, path, excludeNames: ['node_modules'] })), want)
        let tree = fsTreeFolderCore(fd, { fs, path, excludeNames: ['node_modules', 'keep'] })
        assert.strict.ok(!tree.some((r) => r.name === 'node_modules' || r.name === 'keep' || r.name === 'y.js'))
        assert.strict.deepStrictEqual(rels(fsGetFilesInFolder(fd, { excludeNames: ['node_modules'], levelLimit: 1 })), ['a.txt'])
    })

    //被排除之資料夾不走入: 注入之readdirSync記錄
    it(`should not read excluded folders at all`, function() {
        let seen = []
        let spy = {
            ...fs,
            statSync: fs.statSync,
            lstatSync: fs.lstatSync,
            readdirSync: (p) => {
                seen.push(path.basename(p))
                return fs.readdirSync(p)
            }
        }
        fsGetFilesInFolderCore(fd, { fs: spy, path, excludeNames: ['node_modules'] })
        assert.strict.ok(!seen.includes('node_modules') && !seen.includes('m'), seen.join())
    })

    it(`should throw for an invalid excludeNames (it decides the scope), and not touch other keys`, function() {
        for (let v of ['node_modules', [''], [1], ['a', null], {}, true]) {
            assert.throws(() => fsGetFilesInFolder(fd, { excludeNames: v }), { message: MSG }, JSON.stringify(v))
            assert.throws(() => fsGetFilesInFolderCore(fd, { fs, path, excludeNames: v }), { message: MSG })
            assert.throws(() => fsTreeFolderCore(fd, { fs, path, excludeNames: v }), { message: MSG })
        }
        class Opt {
            constructor() {
                this.excludeNames = ['node_modules']
            }
        }
        assert.throws(() => fsGetFilesInFolder(fd, new Opt()), { message: 'invalid opt: must be a readable object' }) //嚴格鍵之opt須為一般物件(V4)
        class Opt2 {
            constructor() {
                this.levelLimit = 1
            }
        }
        assert.strict.deepStrictEqual(rels(fsGetFilesInFolder(fd, new Opt2())), ['a.txt']) //未給excludeNames者類別實例opt之既有行為不變
    })

})


describe(`fsGetFilesInFolder opt.excludeNames之元素讀取 (排程第895項外審)`, function() {

    let fd = './test/_tmp/fsGetFilesInFolderIter'

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(`${fd}/keep`, { recursive: true })
        fs.writeFileSync(`${fd}/keep/k.txt`, 'k')
        fs.writeFileSync(`${fd}/a.txt`, 'a')
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    it(`should take the names by index, not through a custom iterator`, function() {
        let excludeNames = Object.assign(['keep'], { [Symbol.iterator]: function*() {} })
        let r = fsGetFilesInFolder(fd, { excludeNames })
        assert.strict.deepStrictEqual(r.map((v) => v.name), ['a.txt'])
    })

})
