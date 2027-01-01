import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import alive from '../src/alive.mjs'
import arr2dt from '../src/arr2dt.mjs'
import arrGroupByMaxmin from '../src/arrGroupByMaxmin.mjs'
import arrLookupByMaxmin from '../src/arrLookupByMaxmin.mjs'
import arrPull from '../src/arrPull.mjs'
import arrPullAt from '../src/arrPullAt.mjs'
import arrReverse from '../src/arrReverse.mjs'
import clearXSS from '../src/clearXSS.mjs'
import composeToTree from '../src/composeToTree.mjs'
import dtmapping from '../src/dtmapping.mjs'
import filepathToTree from '../src/filepathToTree.mjs'


//規格: R-CLONE-DATA-01規則5: 複製使用端之任意資料後交出者一律經cloneData, 交出者不與傳入之值共用位元組值之記憶體; 無法複製者(Error、函數等)為原物件
//  lodash之cloneDeep於打包後之CommonJS對Buffer得到共用記憶體之值, src下看不出, 故另以打包後之形式執行同一組案例
//  沿用cloneDeep者(只複製本套件自己產生之純資料, 或複製後不交出)列於KEEP, 新增之使用處須先判定再列入


//limit0、prep0, 載入本檔當下之Error設定: w-package-tools之rollupFile打包時會改動且不還原(同cloneData.test.mjs)
let limit0 = Error.stackTraceLimit
let prep0 = Error.prepareStackTrace


//uses, 各函數: (函數集w, 使用端之值v)=>交出之資料內對應v者之陣列
let uses = {
    alive: async (w, v) => {
        let oc = w.alive({ timeAlive: 60000 })
        try {
            //enter延後派發, clear只交回已派發enter之單元, 故先等該事件; 該事件之data為傳入之原物件(不複製), 不列入
            let pm = new Promise((resolve) => oc.on('message', resolve))
            oc.trigger('k', v)
            await pm
            return [oc.get()[0].data, oc.clear()[0].data]
        }
        finally {
            oc.clear()
        }
    },
    arr2dt: (w, v) => Object.values(w.arr2dt(['a', 'b'], { v })).map((r) => r.v),
    arrGroupByMaxmin: (w, v) => w.arrGroupByMaxmin([{ value: 1 }], [{ min: 0, max: 2, v }]).map((r) => r.v),
    arrLookupByMaxmin: (w, v) => w.arrLookupByMaxmin([{ value: 1, v }], [{ min: 0, max: 2 }]).map((r) => r.v),
    arrPull: (w, v) => w.arrPull([v, 1], 1),
    arrPullAt: (w, v) => w.arrPullAt([v, 1], 1),
    arrReverse: (w, v) => w.arrReverse([v]),
    clearXSS: (w, v) => [w.clearXSS([v])[0], w.clearXSS({ v }).v],
    composeToTree: (w, v) => w.composeToTree([{ id: 1, v }]).map((r) => r.v),
    dtmapping: (w, v) => Object.values(w.dtmapping({}, ['a', 'b'], { v })).map((r) => r.v),
    filepathToTree: (w, v) => {
        let r = w.filepathToTree([{ type: 'folder', path: 'a', v }])
        let vs = []
        let find = (items) => {
            for (let t of items) {
                if (t.data) {
                    vs.push(t.data.v)
                }
                find(t.children || [])
            }
        }
        find(r.treeItems)
        find(r.treeItemsFolder)
        return vs
    },
}


//KEEP, src內直接使用lodash cloneDeep(clone同)之檔案與理由
let KEEP = {
    'arrFilterByNum.mjs': '複本只供篩選, 只交出轉換後之數字',
    'arrFilterByPnum.mjs': '複本只供篩選, 只交出轉換後之數字',
    'arrSort.mjs': '複製本檔自建之{ key, value }(索引與字串), 交出者取自原陣列',
    'domShowImages.mjs': '複製顯示圖片之選項, 不是資料; 函數值之選項保留原參照',
    'flattenToConn.mjs': '複製treeObj所給之鍵路徑(字串、數字、Symbol)',
    'fsTask.mjs': '複製自紀錄檔(JSON)讀得之字典',
    'treeObj.mjs': '複製本檔自建之鍵路徑',
}


//run, 對函數集w逐一驗: 交出者各自獨立且與傳入之值不共用記憶體; 回傳不合者
let run = async (w) => {
    let bad = []
    for (let [name, f] of Object.entries(uses)) {
        let b = Buffer.from('abc')
        let rs = await f(w, b)
        if (rs.length === 0 || !rs.every((r) => Buffer.isBuffer(r) && r !== b)) {
            bad.push(`${name}: shape`)
            continue
        }
        rs.forEach((r, i) => {
            r[0] = 120 + (i % 5)
        })
        if (b.toString() !== 'abc') {
            bad.push(`${name}: shared with the input`)
        }
        b[1] = 90
        if (!rs.every((r, i) => r.toString() === String.fromCharCode(120 + (i % 5)) + 'bc')) {
            bad.push(`${name}: shared with each other or with the input`)
        }
    }
    return bad
}


//runRaw, 無法複製者(函數、Error)為原物件; 回傳不合者
let runRaw = async (w) => {
    let bad = []
    for (let [name, f] of Object.entries(uses)) {
        for (let v of [() => 1, new Error('x'), new URL('https://example.invalid/a')]) {
            let rs = await f(w, v)
            if (rs.length === 0 || !rs.every((r) => r === v)) {
                bad.push(name)
            }
        }
    }
    return bad
}


describe(`functions that copy data of the caller use cloneData (R-CLONE-DATA-01)`, function() {

    this.timeout(180000)

    let wSrc = { alive, arr2dt, arrGroupByMaxmin, arrLookupByMaxmin, arrPull, arrPullAt, arrReverse, clearXSS, composeToTree, dtmapping, filepathToTree }

    it(`src: a Buffer in the data is copied, and what can not be copied is the same object`, async function() {
        assert.deepEqual(await run(wSrc), [])
        assert.deepEqual(await runRaw(wSrc), [])
    })

    it(`bundled (as in dist, loaded as CommonJS): the same; a copy made by buffer.slice() shares the memory, so this form can tell`, async function() {
        let fd = path.resolve('./test/_tmp/cloneDataUses')
        let code = ''
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
        try {
            let names = Object.keys(uses)
            fs.writeFileSync(path.join(fd, 'entry.mjs'), [
                ...names.map((n) => `import ${n} from ${JSON.stringify(path.relative(fd, path.resolve('./src', `${n}.mjs`)).split(path.sep).join('/'))}`),
                `import cloneDeepWith from 'lodash-es/cloneDeepWith.js'`,
                `let shareDeep = (v) => cloneDeepWith(v, (x) => (Buffer.isBuffer(x) ? x.slice() : undefined))`,
                `export default { ${names.join(', ')}, shareDeep }`,
                '',
            ].join('\n'))
            let { default: rollupFile } = await import('w-package-tools/src/rollupFile.mjs')
            code = await rollupFile({ fn: 'entry.mjs', fdSrc: fd, hookNameDist: () => 'wcdu', bBanner: false, bLog: false, bMinify: true, bSourcemap: false, globals: {}, external: [] })
        }
        finally {
            Error.stackTraceLimit = limit0
            Error.prepareStackTrace = prep0
            fs.rmSync(fd, { recursive: true, force: true })
        }
        let m = { exports: {} }
        // eslint-disable-next-line no-new-func
        new Function('module', 'exports', 'require', code)(m, m.exports, createRequire(import.meta.url))
        let w = m.exports
        assert.deepEqual(await run(w), [])
        assert.deepEqual(await runRaw(w), [])
        let b = Buffer.from('abc')
        w.shareDeep([b])[0][0] = 90
        assert.equal(b.toString(), 'Zbc') //對照: 共用記憶體者於此形式測得出
    })

    it(`the files that use lodash cloneDeep directly are the listed ones, each with a reason`, function() {
        let names = fs.readdirSync('./src').filter((n) => n.endsWith('.mjs') && /^import .*\bfrom 'lodash-es\/(cloneDeep|clone)(\.js)?'/m.test(fs.readFileSync(`./src/${n}`, 'utf8')))
        assert.deepEqual(names.sort(), Object.keys(KEEP).sort())
        assert.ok(Object.values(KEEP).every((s) => s !== ''))
    })

})
