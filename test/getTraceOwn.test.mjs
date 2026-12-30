import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import fsEvem from '../src/fsEvem.mjs'
import fsTask from '../src/fsTask.mjs'
import pmKeyMutex from '../src/pmKeyMutex.mjs'


//R-TRACE-01規則: 入口已以getOptReader讀opt之函數, 其opt.onTrace亦須取自同一讀取器(只讀自有屬性), 不以getTrace(opt)另讀(其以lodash get讀取, 會讀到繼承鍵, 如被汙染之Object.prototype)
describe(`getTrace 入口有getOptReader之函數只採用自有之opt.onTrace`, function() {

    let root = path.resolve('./test/_tmp/getTraceOwn')
    let mk = (name) => {
        let fd = path.join(root, name)
        fs.mkdirSync(fd, { recursive: true })
        return fd
    }

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    after(function() {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    //withInherited, 期間內使Object.prototype帶onTrace(僅同步期間), 結束即還原
    let withInherited = (fn, f) => {
        Object.defineProperty(Object.prototype, 'onTrace', { value: fn, configurable: true, writable: true }) //eslint-disable-line no-extend-native
        try {
            return f()
        }
        finally {
            delete Object.prototype.onTrace
        }
    }

    //各函數於同步期間即有事件者: fsEvem與fsTask之clear, pmKeyMutex之queue
    let cases = [
        ['fsEvem', 'clear', (opt) => {
            fsEvem({ fd: mk('evem'), ...opt }).clear()
        }],
        ['fsTask', 'clear', (opt) => {
            fsTask(mk('task'), { fdStorage: mk('taskStorage'), ...opt }).clear()
        }],
        ['pmKeyMutex', 'queue', (opt) => {
            pmKeyMutex()('k', () => 1, { waitMs: 1000, ...opt })
        }],
    ]

    for (let [name, type, run] of cases) {

        it(`${name}: 自有之onTrace收到'${type}'(對照); 只在原型上之onTrace不被採用; 自有者優先於原型上者`, function() {
            let own = []
            let inh = []
            run({ onTrace: (e) => own.push(e.type) })
            assert.ok(own.includes(type), JSON.stringify(own))
            withInherited((e) => inh.push(e.type), () => run({}))
            assert.deepEqual(inh, [])
            own = []
            withInherited((e) => inh.push(e.type), () => run({ onTrace: (e) => own.push(e.type) }))
            assert.deepEqual([own.includes(type), inh], [true, []])
        })

        it(`${name}: onTrace之存取器拋錯或非函數者視為未給, 不影響函數本身`, function() {
            let n = 0
            let bad = {}
            Object.defineProperty(bad, 'onTrace', {
                enumerable: true,
                get: () => {
                    n++
                    throw new Error('getter')
                },
            })
            let opts = [{ onTrace: 'x' }, { onTrace: null }]
            for (let o of opts) {
                assert.doesNotThrow(() => run(o))
            }
            //存取器須留在opt本身(展開會先觸發), 故直接組於各函數之opt
            let runBad = {
                fsEvem: () => fsEvem(Object.defineProperties({ fd: mk('evem') }, Object.getOwnPropertyDescriptors(bad))).clear(),
                fsTask: () => fsTask(mk('task'), Object.defineProperties({ fdStorage: mk('taskStorage') }, Object.getOwnPropertyDescriptors(bad))).clear(),
                pmKeyMutex: () => pmKeyMutex()('k', () => 1, bad),
            }[name]
            assert.doesNotThrow(runBad)
            assert.equal(n, 1) //每鍵只取一次
        })

    }

    it(`原始碼掃描: 匯入讀取器而仍以getTrace(opt)取回調者為0檔; 盲點自測: 改回即被列出`, function() {
        let hit = (code) => {
            let t = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '')
            return /from\s+['"]\.\/(?:getOptReader|_getOptReaderBase)\.mjs['"]/.test(t) && /\bgetTrace\(\s*opt\s*\)/.test(t)
        }
        let files = fs.readdirSync('./src').filter((f) => f.endsWith('.mjs'))
        let n = files.filter((f) => /\bgetTrace\(/.test(fs.readFileSync(`./src/${f}`, 'utf8'))).length
        assert.ok(n > 30) //掃描確有命中使用getTrace之檔
        assert.deepEqual(files.filter((f) => hit(fs.readFileSync(`./src/${f}`, 'utf8'))), [])
        assert.equal(hit(`import getOptReader from "./_getOptReaderBase.mjs"\nlet trace = getTrace( opt )`), true)
        assert.equal(hit(`import getOptReader from './_getOptReaderBase.mjs'\nlet trace = getTrace({ onTrace: rd.read('onTrace') })`), false)
    })

})
