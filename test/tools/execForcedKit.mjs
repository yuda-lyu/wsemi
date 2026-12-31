//execForcedKit.mjs: 使execProcess、execCli之逾時或中止於終止程序後仍收不到close而強制落定(R-EXEC-EXIT-01、R-EXEC-TMPFOLDER-01之測試共用)
//  noKill: 使execProcessKillPid終止不了程序(taskkill、ps以立即結束之node代替, process.kill不送出訊號), 子程序因而於強制落定後仍在執行
//  gateCode: 子程序腳本(寫成檔案後以node執行), 輸出'up'後輪詢閘門檔, 出現後以指定離開碼自行結束; 40秒未等到亦結束(測試中斷時不殘留)
import cp from 'child_process'
import path from 'path'


//noKill, 回傳還原函數; 被測物所起之子程序不受影響(只換終止程序所用之指令), signal 0之查詢照常
function noKill() {
    let realSpawn = cp.spawn
    let realKill = process.kill
    cp.spawn = function(file, args, opt) {
        let name = path.basename(String(file)).toLowerCase()
        if (name === 'taskkill.exe' || name === 'taskkill' || name === 'ps') {
            return realSpawn.call(this, process.execPath, ['-e', 'process.exit(1)'], opt)
        }
        return realSpawn.apply(this, arguments)
    }
    process.kill = function(pid, sig) {
        if (sig === 0) {
            return realKill.call(process, pid, 0)
        }
        return true
    }
    return () => {
        cp.spawn = realSpawn
        process.kill = realKill
    }
}


//gateCode, gate為閘門檔絕對路徑, code為離開碼, pre為輸出'up'之前執行之程式碼
function gateCode(gate, code, pre = '') {
    return `
import fs from 'fs'
import os from 'os'
import path from 'path'
${pre}
process.stdout.write('up:' + process.pid + ';')
let t0 = Date.now()
setInterval(() => {
    if (fs.existsSync(${JSON.stringify(gate)})) {
        process.exit(${code})
    }
    if (Date.now() - t0 > 40000) {
        process.exit(99)
    }
}, 20)
`
}


export { noKill, gateCode }
