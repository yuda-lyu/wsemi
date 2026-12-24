import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'


//package.json之engines.node不得低於各直接相依之宣告, 且README之數字與其相同(R-DEP-MAJOR-01 規則5, sgud/rule/rulebook_deps.md)
//  升級直接相依而其最低Node提高時, 本測試轉紅, 提醒同步engines.node與README
let fdRoot = fileURLToPath(new URL('..', import.meta.url))


//lowerBound, engines.node宣告之下限[主, 次, 修]: 只認'>=x'與'^x || >=y'(取較低者)兩種寫法, 未宣告、空字串與'*'為無下限; 其他寫法拋錯, 須人工判定後才擴充
function lowerBound(range) {
    if (range === undefined || range === null || (typeof range === 'string' && ['', '*'].includes(range.trim()))) {
        return [0, 0, 0]
    }
    let ver = '(\\d+)(?:\\.(\\d+))?(?:\\.(\\d+))?'
    let m = typeof range === 'string' ? new RegExp(`^\\s*(?:\\^\\s*${ver}\\s*\\|\\|\\s*)?>=\\s*${ver}\\s*$`).exec(range) : null
    if (m === null) {
        throw new Error(`unknown form of engines.node: ${JSON.stringify(range)}`)
    }
    let toVer = (i) => [m[i], m[i + 1], m[i + 2]].map((v) => Number(v || 0))
    let vs = [toVer(4)]
    if (m[1] !== undefined) {
        vs.push(toVer(1))
    }
    return vs.sort(cmp)[0]
}


//cmp, 比較兩個[主, 次, 修]
function cmp(a, b) {
    for (let i = 0; i < 3; i++) {
        if (a[i] !== b[i]) {
            return a[i] - b[i]
        }
    }
    return 0
}


//readDepPkg, 讀直接相依之package.json: 自本套件根逐層往上找node_modules(同Node之解析), 找不到則拋錯
function readDepPkg(name) {
    let fd = fdRoot
    while (true) {
        let fp = path.join(fd, 'node_modules', name, 'package.json')
        if (fs.existsSync(fp)) {
            return JSON.parse(fs.readFileSync(fp, 'utf8'))
        }
        let up = path.dirname(fd)
        if (up === fd) {
            throw new Error(`can not find dependency ${name}`)
        }
        fd = up
    }
}


describe(`engines.node and the direct dependencies`, function() {

    let pkg = JSON.parse(fs.readFileSync(path.join(fdRoot, 'package.json'), 'utf8'))

    it(`lowerBound: takes >=x and ^x || >=y, treats *, an empty string and no declaration as no lower bound, and rejects any other form`, function() {
        let rows = [
            ['>=24', [24, 0, 0]], ['>= 20.19.0', [20, 19, 0]], ['>=22.13', [22, 13, 0]], [' >=6 ', [6, 0, 0]],
            ['^20.16.0 || >=22.3.0', [20, 16, 0]], ['^20.19||>= 22', [20, 19, 0]], ['^24 || >=22', [22, 0, 0]],
            ['*', [0, 0, 0]], ['', [0, 0, 0]], [undefined, [0, 0, 0]],
        ]
        for (let [range, exp] of rows) {
            assert.deepEqual(lowerBound(range), exp, String(range))
        }
        for (let range of ['24', '^24', '24.x', '>24', '>=18 <25', '>=18 || >=20', '^18 || ^20 || >=22', 'node >=18', '>=x', 24, {}]) {
            assert.throws(() => lowerBound(range), /^Error: unknown form of engines\.node/, String(range))
        }
    })

    it(`cmp: compares by major, minor and patch as numbers`, function() {
        assert.deepEqual([cmp([24, 0, 0], [22, 13, 0]) > 0, cmp([20, 9, 0], [20, 19, 0]) < 0, cmp([20, 19, 1], [20, 19, 0]) > 0, cmp([24, 0, 0], [24, 0, 0])], [true, true, true, 0])
    })

    it(`engines.node is not lower than what any direct dependency declares`, function() {
        let own = lowerBound(pkg.engines.node)
        let names = Object.keys(pkg.dependencies)
        assert.equal(names.length > 0, true)
        let bads = []
        let nDeclared = 0
        for (let name of names) {
            let engines = readDepPkg(name).engines
            let range = engines === undefined ? undefined : engines.node
            let v = lowerBound(range)
            if (v[0] > 0) {
                nDeclared++
            }
            if (cmp(own, v) < 0) {
                bads.push(`${name} ${range}`)
            }
        }
        assert.equal(nDeclared > 0, true) //前提: 確有相依宣告下限, 非因讀不到而全數略過
        assert.deepEqual(bads, [], `engines.node ${pkg.engines.node} is lower than: ${bads.join(', ')}`)
    })

    it(`README states the same lowest Node.js version as engines.node`, function() {
        let md = fs.readFileSync(path.join(fdRoot, 'README.md'), 'utf8')
        let ms = [...md.matchAll(/Node\.js >= (\d+(?:\.\d+){0,2}) is required/g)].map((m) => m[1])
        assert.deepEqual(ms.map((v) => lowerBound(`>=${v}`)), [lowerBound(pkg.engines.node)])
    })

})
