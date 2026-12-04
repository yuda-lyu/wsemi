//time864Runner.mjs: test/time864.test.mjs之子行程執行器(排程第864項), 由測試以TZ環境變數設定系統時區後執行, 印出各呼叫之結果(JSON)
//  argv[2]: JSON之設定{ calls: [[函數名, ...引數]], now?: epoch毫秒(以之替換Date.now), dayjsLocale?: true(先以dayjs之preParsePostFormat外掛加阿拉伯語系設為全域), probe?: [epoch毫秒] }
//    引數中之{ $date: 毫秒 }於子行程內轉為Date物件
//    genClockTZ之呼叫寫為['genClockTZ', timeZone, 方法名, ...方法引數]; ['__dayjsFormat', 毫秒, 格式]為子行程內全域dayjs之format結果(鑑別前提)
//  回傳{ tz, tzo, results }: tz為子行程之系統時區名稱, tzo為probe各時刻之getTimezoneOffset(供測試斷言TZ確已生效)
//  修前紅驗證: 環境變數WSEMI_TIME864_SRC指向舊版src資料夾時改載該處之模組; 該處無此模組者其呼叫之結果為'THROW:'起首之字串(不使其他呼叫失效)
import path from 'path'
import { pathToFileURL } from 'url'
import dayjs from 'dayjs'
import preParsePostFormat from 'dayjs/plugin/preParsePostFormat.js'
import 'dayjs/locale/ar.js'


let root = process.env.WSEMI_TIME864_SRC ? path.resolve(process.env.WSEMI_TIME864_SRC) : path.resolve(import.meta.dirname, '..', '..', 'src')
let cfg = JSON.parse(process.argv[2])

if (cfg.dayjsLocale === true) {
    dayjs.extend(preParsePostFormat)
    dayjs.locale('ar')
}
if (typeof cfg.now === 'number') {
    let fixed = cfg.now
    Date.now = () => fixed
}

let fns = {}
let load = async (n) => {
    if (fns[n] === undefined) {
        try {
            fns[n] = (await import(pathToFileURL(path.join(root, `${n}.mjs`)).href)).default
        }
        catch (err) {
            let msg = `module not loaded: ${n}`
            fns[n] = () => {
                throw new Error(msg)
            }
        }
    }
    return fns[n]
}

let toArg = (a) => (a !== null && typeof a === 'object' && typeof a.$date === 'number' ? new Date(a.$date) : a)

let results = []
for (let [fn, ...args] of cfg.calls) {
    if (fn === '__dayjsFormat') {
        //鑑別前提: 子行程內之全域dayjs以args[1]格式化args[0](毫秒)之結果(確認外掛與語系已生效)
        results.push(dayjs(args[0]).format(args[1]))
        continue
    }
    let f = await load(fn)
    try {
        if (fn === 'genClockTZ') {
            let [timeZone, method, ...margs] = args
            results.push(f(timeZone)[method](...margs))
        }
        else {
            results.push(f(...args.map(toArg)))
        }
    }
    catch (err) {
        results.push(`THROW:${err && err.message}`)
    }
}

process.stdout.write(JSON.stringify({
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    tzo: (cfg.probe || []).map((ms) => new Date(ms).getTimezoneOffset()),
    results,
}))
