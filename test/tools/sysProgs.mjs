//sysProgs.mjs: 測試所需之系統程式(Linux、macOS之ps、lsof、bsdtar、gzip等)不存在時, 印出原因並略過該案
//  只於程式確實不存在(ENOENT)時略過; 程式存在而執行失敗者照跑照紅; Windows一律不略過(所用者為系統內建)
import { spawnSync } from 'child_process'


let kpHas = {} //鍵為固定之程式名


//hasProg, PATH上是否有該程式(結果沿用)
function hasProg(name) {
    if (kpHas[name] === undefined) {
        let r = spawnSync(name, ['--version'], { stdio: 'ignore', windowsHide: true, timeout: 30000 })
        kpHas[name] = !(r.error && r.error.code === 'ENOENT')
    }
    return kpHas[name]
}


//needProgs, ctx為mocha之this, names為所需之程式名(元素為陣列者, 其中任一存在即可)
function needProgs(ctx, names) {
    if (process.platform === 'win32') {
        return
    }
    let miss = names.filter((n) => Array.isArray(n) ? !n.some(hasProg) : !hasProg(n))
    if (miss.length > 0) {
        let title = ctx.test ? ctx.test.title : ''
        console.log(`      skipped, program not found: ${miss.map((n) => Array.isArray(n) ? n.join(' or ') : n).join(', ')} (${title.slice(0, 80)})`)
        ctx.skip()
    }
}


export { hasProg, needProgs }
