import execSysRoot from './_execSysRoot.mjs'
import procKit from './_execProcList.mjs'
import { TASKKILL_NOT_FOUND, taskkillArgs, taskkillExe } from './_execKillKit.mjs'


//本檔為內部使用, 不由index匯出: execProcessKillPid之起始時刻核對(opt.startMs)之時限、子指令、判讀與失敗訊息, 兩種模式共用之單一擁有者
//  不併入_execKillKit: 該檔為isPidAlive與fsEnsureBinsCore所用, 屬可於瀏覽器以記憶體檔案系統執行之匯入閉包, 不得引用child_process與fs; 本檔引用_execProcList而含之


//TIMEOUT_VERIFY, 未給opt.timeout時起始時刻核對步驟(opt.startMs)之時限毫秒, 兩種模式相同(同execProcessList單次查詢之預設): Windows須先起PowerShell, 不可無限等; 有給opt.timeout者核對與終止共用該值
let TIMEOUT_VERIFY = procKit.TIMEOUT_DEF

//TIMEOUT_DRAIN, 非同步模式之Windows於時限到期而尚未得知核對結果時, 結束子指令後等其close(讀完已輸出之內容)之上限毫秒: 子指令已結束者close隨即發生; 仍不發生者(如taskkill繼承其輸出管道而仍在執行)依已讀到者定案
let TIMEOUT_DRAIN = 1000

//起始時刻核對之失敗訊息(固定詞彙, 接於`pid[N] kill failed: `之後): 不符、查不到起始時刻(含核對之子指令無法啟動、逾時、輸出無法解析、無權限)、行程已不存在(只有Windows以失敗回報, 其他平台同未給opt.startMs時視為已不存在而成功)
let MSG_MISMATCH = 'start time does not match opt.startMs'
let MSG_UNVERIFIED = 'can not verify the start time'
let MSG_GONE = 'process not found'

//VERIFY_TAG, EXIT_TAG, Windows核對腳本之輸出行標記: 核對結果、taskkill之離開碼
let VERIFY_TAG = 'WSEMI-KILLPID-VERIFY'
let EXIT_TAG = 'WSEMI-KILLPID-EXIT'


//verifyCmdWin, Windows下「核對起始時刻, 相符才終止」之單一子指令{ prog, args }(PowerShell, 絕對路徑, 不經shell):
//  先取得Process物件並讀其Handle(開啟行程控制代碼), 持有期間作業系統不會把該PID配給他行程, 故比對StartTime與其後taskkill所殺者為同一行程; 起始時刻之換算同execProcessList(FILETIME以整數運算去尾至毫秒)
//  輸出一行核對結果'<VERIFY_TAG> match|mismatch|gone|unknown', 相符者另輸出taskkill之離開碼'<EXIT_TAG> <離開碼>'; taskkill之stderr由本子指令之stderr原樣帶出(位元組不變)
//  只用受限語言模式亦允許之語法(Get-Process、屬性讀取、DateTime之方法); 取不到Handle或StartTime(如無權限)為unknown, 不終止(fail-closed)
//  pid與startMs皆為已檢查之整數, 不含可注入之文字; SystemRoot內之單引號以兩個單引號跳脫
let verifyCmdWin = (pid, startMs) => {
    let sysRoot = execSysRoot()
    let ps = [
        '$ErrorActionPreference = \'Stop\'',
        '$ProgressPreference = \'SilentlyContinue\'',
        '$p = $null',
        '$s = \'unknown\'',
        'try {',
        `    $p = Get-Process -Id ${pid}`,
        '    if ($p.Handle) {',
        '        $d = [long]$p.StartTime.ToFileTimeUtc() - 116444736000000000',
        `        if ((($d - ($d % 10000)) / 10000) -eq ${startMs}) { $s = 'match' } else { $s = 'mismatch' }`,
        '    }',
        '}',
        'catch {',
        '    if ($_.FullyQualifiedErrorId -like \'NoProcessFoundForGivenId*\') { $s = \'gone\' }',
        '}',
        `Write-Output ('${VERIFY_TAG} ' + $s)`,
        'if ($s -ne \'match\') { exit 0 }',
        '$ErrorActionPreference = \'Continue\'',
        `& '${taskkillExe().replace(/'/g, '\'\'')}' ${taskkillArgs(pid).join(' ')} | Out-Null`,
        `Write-Output ('${EXIT_TAG} ' + $LASTEXITCODE)`,
        '$null = $p.Handle', //Process物件須存活至taskkill結束, 其控制代碼才持續持有
        'exit 0',
    ].join('\n')
    let b64 = Buffer.from(ps, 'utf16le').toString('base64') //以-EncodedCommand(UTF-16LE之base64)傳腳本, 免命令列引號之跳脫
    return { prog: `${sysRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', b64] }
}


//verifyStateWin, 由核對腳本之(部分)輸出取核對結果: 'match'、'mismatch'、'gone'、'unknown', 尚無完整之該行者為null
let verifyStateWin = (text) => {
    let m = new RegExp(`^${VERIFY_TAG} (match|mismatch|gone|unknown)\\r?\\n`, 'm').exec(text)
    return m ? m[1] : null
}


//verifyExitWin, 由核對腳本之輸出取taskkill之離開碼數字, 無者為null
let verifyExitWin = (text) => {
    let m = new RegExp(`^${EXIT_TAG} (-?\\d+)\\r?$`, 'm').exec(text)
    return m ? Number(m[1]) : null
}


//verifyCmdPs, 其他平台下核對起始時刻所用之ps(含lstart, 秒級精度)與其解析: 同execProcessList之指令與換算(其startMs與本核對為同一組換算); parse無法解析回null
let verifyCmdPs = () => {
    let { prog, args } = procKit.buildCmd('linux')
    return {
        prog,
        args,
        parse: (buf) => {
            let r = procKit.parsePs(buf.toString('utf8'))
            return r.ok ? r.rows : null
        },
    }
}


//verifyStatePs, 由ps之列判定pid之核對結果: 無此pid為'gone', 該列無起始時刻為'unknown'
let verifyStatePs = (rows, pid, startMs) => {
    let row = rows.find((r) => r.pid === pid)
    if (row === undefined) {
        return 'gone'
    }
    if (!Number.isInteger(row.startMs)) {
        return 'unknown'
    }
    return row.startMs === startMs ? 'match' : 'mismatch'
}


//verifyFailed, 核對結果不為'match'時(未終止任何行程)之{ err, info }; win32為是否Windows(行程已不存在者: Windows同taskkill找不到行程〔失敗, 離開碼128〕, 其他平台同ESRCH〔成功〕), timedOut為是否因逾時而查不到
let verifyFailed = (state, win32, timedOut = false) => {
    let info = { code: null, notFound: false, mismatch: false, timedOut: false }
    if (state === 'gone') {
        return { err: win32 ? new Error(MSG_GONE) : null, info: { ...info, code: win32 ? TASKKILL_NOT_FOUND : null, notFound: true } }
    }
    if (state === 'mismatch') {
        return { err: new Error(MSG_MISMATCH), info: { ...info, mismatch: true } }
    }
    return { err: new Error(MSG_UNVERIFIED), info: { ...info, timedOut } }
}


export { TIMEOUT_VERIFY, TIMEOUT_DRAIN, verifyCmdWin, verifyStateWin, verifyExitWin, verifyCmdPs, verifyStatePs, verifyFailed }
