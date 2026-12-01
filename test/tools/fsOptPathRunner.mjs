//fsOptPathRunner.mjs: fsLevelLimitOptPath.test.mjs之子行程執行器, 驗決定寫入目標之路徑型opt鍵(fsSrlog.fdLog、fsTask.fdStorage、fsEvem.fd; 第784項, R-OPT-WRITE-TARGET-01): 未給取預設資料夾(相對於工作目錄), 給了而無效即同步拋錯且不建立任何資料夾, opt本身非一般物件或不可讀亦拋錯
//  node <runner> <caseName>; 測試檔以夾具資料夾為子行程之cwd; 每個值於cwd下自建之子資料夾內(chdir)執行, 結果列拋錯訊息與該子資料夾內產生之項目名稱
//  案例: srlog(鍵fdLog, 預設./syslog)、evem(鍵fd, 預設./_evps)、task(鍵fdStorage, 預設./_tkfs)
/* eslint-disable no-new-wrappers */ //本執行器刻意以包裝物件(new String)作為無效輸入
import fs from 'fs'
import fsSrlog from '../../src/fsSrlog.mjs'
import fsEvem from '../../src/fsEvem.mjs'
import fsTask from '../../src/fsTask.mjs'


let caseName = process.argv[2]
let key = { srlog: 'fdLog', evem: 'fd', task: 'fdStorage' }[caseName]
if (!key) {
    throw new Error(`unknown case: ${caseName}`)
}

//各案之opt: 鍵之值(非字串、空字串、含NUL、包裝String、Buffer、型別標籤拋錯之物件、未給與null、有效字串)、鍵之讀取拋錯、opt本身非一般物件或不可讀、opt為null
let cases = () => {
    let vals = [
        ['nul', 'a\0b'],
        ['nulOnly', '\0'],
        ['empty', ''],
        ['num', 5],
        ['zero', 0],
        ['obj', {}],
        ['arr', ['x']],
        ['true', true],
        ['strobj', new String('x')],
        ['buffer', Buffer.from('x')],
        ['badTag', {
            get [Symbol.toStringTag]() {
                throw new Error('bad tag') //型別標籤之getter拋錯: 不得使型別判定拋錯而蓋過固定訊息
            }
        }],
        ['null', null],
        ['undef', undefined],
        ['valid', 'given'],
    ]
    let revoked = Proxy.revocable({}, {})
    revoked.revoke()
    return [
        ...vals.map(([k, v]) => [k, caseName === 'task' ? { [key]: v, timeInterval: 100000 } : { [key]: v }]),
        ['getterThrows', Object.defineProperty({}, key, {
            enumerable: true,
            get() {
                throw new Error('getter')
            },
        })],
        ['inherited', Object.create({ [key]: 'inh' })], //原型非Object.prototype: 非一般物件
        ['optArray', Object.assign([], { [key]: 'x' })],
        ['optClass', new (class A {
            constructor() {
                this[key] = 'x'
            }
        })()],
        ['optString', 'abc'],
        ['optRevoked', revoked.proxy],
        ['optNull', null],
    ]
}

let r = {}
for (let [k, opt] of cases()) {
    let base = `w_${k}`
    fs.mkdirSync(base)
    process.chdir(base)
    let item = { threw: '', items: [] }
    try {
        if (caseName === 'srlog') {
            fsSrlog(opt)
        }
        else if (caseName === 'evem') {
            let ev = fsEvem(opt)
            item.items = fs.readdirSync('.').sort() //clear會刪除事件資料夾, 先取其產生之項目
            ev.clear()
        }
        else {
            fs.mkdirSync('watch')
            let ev = fsTask('watch', opt)
            ev.clear()
        }
    }
    catch (err) {
        item.threw = String(err && err.message).slice(0, 80)
    }
    if (caseName !== 'evem' || item.threw !== '') {
        item.items = fs.readdirSync('.').sort()
    }
    process.chdir('..')
    r[k] = item
}
process.stdout.write('@@R@@' + JSON.stringify(r) + '\n')
process.exit(0)
