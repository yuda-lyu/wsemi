//本檔為內部使用, 不由index匯出: execProcessList(含其opt.useSync同步模式)之指令、解析、判定與流程(解析與事件欄位之單一擁有者; list為兩種模式之單一流程, 規格〈同步與非同步模式之統一〉S8)
//  Windows: PowerShell一次取得全部程序(優先以Reflection.Emit動態定義P/Invoke呼叫NtQuerySystemInformation, 不編譯C#、不產生暫存檔, 不需逐一開啟程序故權限不足之系統程序亦有; 失敗、受限語言模式或32位元PowerShell退回Get-CimInstance Win32_Process, 欄位與語意相同)
//  其他平台: env LC_ALL=C.UTF-8 TZ=UTC0 ps -A -o pid= -o ppid= -o rss= -o time= -o lstart= -o comm=
//    固定語系使lstart可解析(LC_ALL=C會把非ASCII之行程名印成?, C.UTF-8不存在之系統退回C); 固定UTC使lstart無夏令時間重複時段之歧義; 各欄各用一個-o(procps手冊: 合併寫法隨personality而異)
//    Linux之comm為主執行緒之名稱, 程式可自行改名: node 24起一律為'MainThread'而看不出為何程式, 故該名稱者改取執行檔之檔名(mainThreadNames)
//  不取命令列(命令列可能含憑證)

import fs from 'fs'
import getOptReader from './_getOptReaderBase.mjs'
import getTrace from './getTrace.mjs'
import isfun from './isfun.mjs'
import isThenable from './isThenable.mjs'
import execSysRoot from './_execSysRoot.mjs'
import execSpawnError from './_execSpawnError.mjs'
import { fsErrCode } from './_fsErrMsg.mjs'
import execThrownMsg from './_execThrownMsg.mjs'
import portKit from './_execPortPids.mjs'
import { isNativePm } from './_pmMarkHandled.mjs'


//TIMEOUT_DEF, 子指令之預設逾時毫秒; 高負載下退回Get-CimInstance時耗時可能數十秒
let TIMEOUT_DEF = 30000

//MAX_BUFFER, stdout之上限位元組數
let MAX_BUFFER = 64 * 1024 * 1024

//輸出邊界, 缺任一邊界即視為輸出不完整
let PS_BEGIN = 'WSEMI-PROCLIST-BEGIN'
let PS_END = 'WSEMI-PROCLIST-END'
let PS_ERR = 'WSEMI-PROCLIST-ERR'

//FT_EPOCH, 1970-01-01之FILETIME(自1601-01-01起之100奈秒數), 字串供BigInt
let FT_EPOCH = '116444736000000000'


//PS_SCRIPT, 每列: pid ppid 起始FILETIME(不明為0) 工作集位元組 使用者加核心之CPU時間(100奈秒) 映像名之UTF-16碼元(逗號分隔, 純ASCII輸出免編碼問題, 受限語言模式亦可用)
//  列之位元組配置(SYSTEM_PROCESS_INFORMATION, x64): NextEntryOffset@0x00, CreateTime@0x20, UserTime@0x28, KernelTime@0x30, ImageName@0x38(Length@0x38, Buffer@0x40), UniqueProcessId@0x50, InheritedFromUniqueProcessId@0x58, WorkingSetSize@0x90
//  自我核對: 本PowerShell之列須存在且映像名、起始時間(毫秒)相符, CPU時間與工作集在合理範圍, 否則視為配置不符而退回Get-CimInstance
let PS_SCRIPT = [
    '$ErrorActionPreference = \'Stop\'',
    '$ProgressPreference = \'SilentlyContinue\'',
    'try {',
    '    $rows = $null',
    '    $via = \'cim\'',
    '    try {',
    '        if ([IntPtr]::Size -ne 8) { throw \'bitness\' }',
    '        $M = [Runtime.InteropServices.Marshal]',
    '        $ab = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object Reflection.AssemblyName \'WsemiProcList\'), \'Run\')',
    '        $tb = $ab.DefineDynamicModule(\'WsemiProcList\').DefineType(\'WsemiProcListNt\', \'Public,Class\')',
    '        $mi = $tb.DefinePInvokeMethod(\'NtQuerySystemInformation\', \'ntdll.dll\', \'Public,Static,PinvokeImpl\', \'Standard\', [int], [Type[]]@([int], [IntPtr], [int], [int].MakeByRefType()), \'Winapi\', \'Auto\')',
    //PreserveSig: 回傳值照原樣給呼叫端(否則緩衝不足之0xC0000004被轉為例外, 走不到放大重取)
    '        $mi.SetImplementationFlags($mi.GetMethodImplementationFlags() -bor [Reflection.MethodImplAttributes]::PreserveSig)',
    '        $t = $tb.CreateType()',
    //查詢前先量本行程之CPU時間, 作自我核對之下界(讀錯位移而得過小之值者不通過)
    '        $self = [Diagnostics.Process]::GetCurrentProcess()',
    '        $cpuBefore = $self.TotalProcessorTime.Ticks',
    '        $size = 1048576; $buf = [IntPtr]::Zero; $st = 0; $need = 0',
    '        for ($i = 0; $i -lt 16; $i++) {',
    '            $buf = $M::AllocHGlobal($size)',
    '            $st = $t::NtQuerySystemInformation(5, $buf, $size, [ref]$need)',
    '            if ($st -ne -1073741820) { break }',
    '            $M::FreeHGlobal($buf); $buf = [IntPtr]::Zero; $size = [int][Math]::Max($size * 2, $need + 65536)',
    '        }',
    '        if ($st -ne 0) { throw \'query\' }',
    '        $selfStart = [long][Math]::Floor($self.StartTime.ToFileTimeUtc() / 10000)',
    '        $selfName = $self.ProcessName + \'.exe\'',
    '        $selfOk = $false',
    '        $off = [long]0; $base = $buf.ToInt64()',
    '        $sb = New-Object Text.StringBuilder',
    '        while ($true) {',
    '            if ($off -lt 0 -or ($off + 0x98) -gt $size) { throw \'range\' }',
    '            $p = [IntPtr]($base + $off)',
    '            $id = $M::ReadIntPtr($p, 0x50).ToInt64()',
    '            $ppid = $M::ReadIntPtr($p, 0x58).ToInt64()',
    '            $ft = $M::ReadInt64($p, 0x20)',
    '            $cpu = $M::ReadInt64($p, 0x28) + $M::ReadInt64($p, 0x30)',
    '            $ws = $M::ReadInt64($p, 0x90)',
    '            $len = [int]($M::ReadInt16($p, 0x38) -band 0xFFFF)',
    '            $np = $M::ReadIntPtr($p, 0x40)',
    '            $name = if ($id -eq 0) { \'System Idle Process\' } elseif ($np -eq [IntPtr]::Zero -or $len -eq 0) { \'\' } else { $M::PtrToStringUni($np, [int]($len / 2)) }',
    '            if ($id -eq $self.Id -and $name -eq $selfName -and [long][Math]::Floor($ft / 10000) -eq $selfStart) {',
    '                $self.Refresh()',
    '                if ($cpu -gt 0 -and $cpu -ge ($cpuBefore / 2) -and $cpu -le ($self.TotalProcessorTime.Ticks + 10000000) -and $ws -ge ($self.WorkingSet64 / 4) -and $ws -le ($self.WorkingSet64 * 4)) { $selfOk = $true }',
    '            }',
    '            if ($ft -lt 0) { $ft = 0 }',
    '            $null = $sb.AppendLine((\'{0} {1} {2} {3} {4} {5}\' -f $id, $ppid, $ft, $ws, $cpu, (([int[]][char[]]$name) -join \',\')))',
    '            $next = $M::ReadInt32($p, 0)',
    '            if ($next -eq 0) { break }',
    '            $off += $next',
    '        }',
    '        if (-not $selfOk) { throw \'layout\' }',
    '        $rows = @($sb.ToString() -split "`r?`n" | Where-Object { $_ -ne \'\' })',
    '        $via = \'api\'',
    '    }',
    '    catch {',
    '        $rows = $null',
    '    }',
    '    if ($via -ne \'api\') {',
    //只取所需屬性(不向WMI要CommandLine等)
    '        $rows = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,CreationDate,WorkingSetSize,KernelModeTime,UserModeTime,Name | ForEach-Object {',
    '            $ft = 0',
    '            if ($_.CreationDate) { $ft = $_.CreationDate.ToFileTimeUtc() }',
    '            \'{0} {1} {2} {3} {4} {5}\' -f $_.ProcessId, $_.ParentProcessId, $ft, [uint64]$_.WorkingSetSize, [uint64]($_.KernelModeTime + $_.UserModeTime), (([int[]][char[]][string]$_.Name) -join \',\')',
    '        })',
    '    }',
    `    Write-Output ('${PS_BEGIN} ' + $via)`,
    '    Write-Output $rows',
    `    Write-Output ('${PS_END} ' + @($rows).Count)`,
    '}',
    'catch {',
    `    Write-Output '${PS_ERR}'`,
    '    exit 1',
    '}',
].join('\n')


//buildCmd, 依平台組子指令: src為資料來源字串'powershell'或'ps'
function buildCmd(platform) {
    if (platform === 'win32') {
        let sysRoot = execSysRoot() //絕對路徑起powershell, 不依PATH(R-EXEC-ABSPATH-01)
        //以-EncodedCommand(UTF-16LE之base64)傳腳本, 免命令列引號之跳脫
        let b64 = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64')
        return { src: 'powershell', prog: `${sysRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', b64] }
    }
    return { src: 'ps', prog: 'env', args: ['LC_ALL=C.UTF-8', 'TZ=UTC0', 'ps', '-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'rss=', '-o', 'time=', '-o', 'lstart=', '-o', 'comm='] }
}


//parseWin, 解析PowerShell輸出, 回{ ok, via, rows }; 缺邊界、列不符、筆數不符、空清單皆為ok: false(不以部分結果代替)
function parseWin(text) {
    let ng = { ok: false, via: '', rows: null }
    let lines = text.split(/\r?\n/)
    let i0 = lines.findIndex((l) => l.startsWith(`${PS_BEGIN} `))
    if (i0 < 0) {
        return ng
    }
    let via = lines[i0].slice(PS_BEGIN.length + 1).trim()
    if (via !== 'api' && via !== 'cim') {
        return ng
    }
    let rows = []
    let nEnd = null
    for (let i = i0 + 1; i < lines.length; i++) {
        let l = lines[i].trim()
        if (l === '') {
            continue
        }
        let me = /^WSEMI-PROCLIST-END (\d+)$/.exec(l)
        if (me) {
            nEnd = Number(me[1])
            break
        }
        let m = /^(\d+) (\d+) (\d+) (\d+) (\d+)(?: (\d+(?:,\d+)*))?$/.exec(l)
        if (!m) {
            return ng
        }
        let name = ''
        if (m[6] !== undefined) {
            for (let c of m[6].split(',')) {
                name += String.fromCharCode(Number(c))
            }
        }
        let startMs = null
        if (m[3] !== '0') {
            startMs = Number((BigInt(m[3]) - BigInt(FT_EPOCH)) / BigInt(10000))
        }
        rows.push({ pid: Number(m[1]), ppid: Number(m[2]), name, startMs, memBytes: Number(m[4]), cpuMs: Number(BigInt(m[5]) / BigInt(10000)) })
    }
    if (nEnd === null || nEnd !== rows.length || rows.length === 0) {
        return ng
    }
    return { ok: true, via, rows }
}


//cpuTimeToMs, ps之time欄('[[日-]時:]分:秒[.小數]')轉毫秒; Linux為'00:00:01'或'1-02:03:04', macOS為'0:01.23'(分:秒.百分秒, 分可超過60)
function cpuTimeToMs(s) {
    let days = 0
    let i = s.indexOf('-')
    if (i >= 0) {
        days = Number(s.slice(0, i))
        s = s.slice(i + 1)
    }
    let sec = 0
    for (let part of s.split(':')) {
        sec = sec * 60 + Number(part)
    }
    return Math.round((days * 86400 + sec) * 1000)
}


//parsePs, 解析ps輸出, 回{ ok, rows }; 任一非空列不符、lstart無法解析、空清單皆為ok: false
function parsePs(text) {
    let ng = { ok: false, via: '', rows: null }
    let re = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+((?:\d+-)?\d+(?::\d+)+(?:\.\d+)?)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s+\d{4})(?:\s+(.*?))?\s*$/
    let rows = []
    for (let line of text.split(/\r?\n/)) {
        if (line.trim() === '') {
            continue
        }
        let m = re.exec(line)
        if (!m) {
            return ng
        }
        let startMs = Date.parse(`${m[5]} GMT`) //ps以TZ=UTC0執行(見buildCmd)
        if (!Number.isFinite(startMs)) {
            return ng
        }
        //macOS之comm為完整路徑, 取檔名; Linux之comm不含目錄(核心執行緒名可含'/', 故只在以'/'開頭時取檔名)
        let name = m[6] === undefined ? '' : m[6]
        if (name.startsWith('/')) {
            name = name.slice(name.lastIndexOf('/') + 1)
        }
        rows.push({ pid: Number(m[1]), ppid: Number(m[2]), name, startMs, memBytes: Number(m[3]) * 1024, cpuMs: cpuTimeToMs(m[4]) })
    }
    if (rows.length === 0) {
        return ng
    }
    return { ok: true, via: '', rows }
}


//mainThreadNames, Linux之comm恰為'MainThread'者(node 24起於啟動時改名; 其他程式亦可能如此)改以執行檔之檔名為name: 由readLink(路徑)讀'/proc/<pid>/exe'之指向, 去除執行檔已被取代或刪除時核心所附之' (deleted)'
//  讀不到者(他人之行程無權限、已結束、無/proc)維持'MainThread'; 其餘名稱不動亦不讀取; 就地改寫rows
let COMM_MAIN = 'MainThread'
function mainThreadNames(rows, readLink) {
    for (let r of rows) {
        if (r.name !== COMM_MAIN) {
            continue
        }
        try {
            let fp = String(readLink(`/proc/${r.pid}/exe`)).replace(/ \(deleted\)$/, '')
            let name = fp.slice(fp.lastIndexOf('/') + 1)
            if (name !== '') {
                r.name = name
            }
        }
        catch (err) {}
    }
    return rows
}


//failOf, 子指令之失敗結果; errorCode同_execPortPids之failOf(只於reason為'error'時給錯誤碼字串, 其餘為null)
function failOf(reason, code, detail, errorCode = null) {
    return { ok: false, reason, code, errorCode, via: '', rows: null, detail }
}


//classify, 由執行結果{ status, stdout, error }判定, 不拋錯
function classify(src, res, timeout) {
    try {
        if (res === null || typeof res !== 'object') {
            return failOf('exec', null, 'exec failed: result is not an object')
        }
        let error = res.error
        let status = res.status
        let stdout = res.stdout
        if (error !== null && error !== undefined) {
            let e = execSpawnError(error)
            if (e.code === 'ETIMEDOUT') {
                return failOf('timeout', null, `timeout[${timeout}ms]`)
            }
            return failOf('error', null, `error[${e.code}]: ${e.message}`, fsErrCode(error))
        }
        let text = ''
        if (Buffer.isBuffer(stdout)) {
            text = stdout.toString('utf8')
        }
        else if (typeof stdout === 'string') {
            text = stdout
        }
        else if (stdout !== null && stdout !== undefined) {
            return failOf('exec', null, 'exec failed: stdout is not a string')
        }
        let code = typeof status === 'number' ? status : null
        if (code !== 0) {
            return failOf('code', code, `code[${code}]`)
        }
        let p = src === 'powershell' ? parseWin(text) : parsePs(text)
        if (!p.ok) {
            return failOf('parse', code, 'unparseable output')
        }
        p.rows.sort((a, b) => a.pid - b.pid)
        return { ok: true, reason: 'ok', code, errorCode: null, via: p.via, rows: p.rows, detail: '' }
    }
    catch (err) {
        return failOf('exec', null, `exec failed: ${execThrownMsg(execSpawnError(err), err)}`)
    }
}


//classifyThrown, 執行函數拋錯(或非同步版之rejection)
function classifyThrown(err) {
    return failOf('exec', null, `exec failed: ${execThrownMsg(execSpawnError(err), err)}`)
}


//currentPlatform, 執行平台字串; 無process(瀏覽器)者為''
function currentPlatform() {
    try {
        let v = globalThis.process.platform
        return typeof v === 'string' ? v : ''
    }
    catch (err) {
        return ''
    }
}


//readInputRd, 由已建立之讀取器讀取各鍵(一般鍵, 非一般物件、讀取拋錯、非預期之值視為未給, K3、V4), 不拋錯
function readInputRd(rd, execDef) {
    //timeout, 小數無條件進位(spawn之timeout須為整數, 有效值至多2147483647, 進位後不超過上限)
    let timeout = Math.ceil(rd.num('timeout', TIMEOUT_DEF, { use: 'timer', gt: 0 }, 'a number of milliseconds greater than 0 and at most 2147483647'))
    let platform = rd('platform', currentPlatform(), (v) => typeof v === 'string' && v !== '', 'a non-empty string', 'the current platform')
    let exec = rd('exec', execDef, isfun, 'a function', 'the built-in executor')
    let trace = getTrace({ onTrace: rd('onTrace', null, isfun, 'a function', 'null') })
    return { timeout, platform, exec, trace }
}


//readInput, opt之讀取(回傳{ timeout, platform, exec, trace }), 不拋錯
function readInput(fn, opt, execDef) {
    return readInputRd(getOptReader(`wsemi ${fn}`, opt), execDef)
}


//msgOf, 整體失敗之訊息
let msgOf = (src, c) => `process list query failed: ${src} ${c.detail}`


//traceRun, traceResult, traceSettle, 觀察回調之事件(兩版共用同一組欄位)
function traceRun(trace, src, timeout) {
    if (trace) {
        trace('run', { src, timeout })
    }
}
function traceResult(trace, src, c) {
    if (trace) {
        trace('result', { src, ok: c.ok, reason: c.reason, code: c.code, errorCode: c.errorCode, via: c.via, count: c.ok ? c.rows.length : null })
    }
}
function traceSettle(trace, src, c) {
    if (trace) {
        trace('settle', { ok: c.ok, reason: c.ok ? 'ok' : c.reason, src, count: c.ok ? c.rows.length : null, msg: c.ok ? '' : msgOf(src, c) })
    }
}


//execDefAsync, 非同步模式之預設執行函數: 同execProcessPortPids(spawn、隱藏視窗、不經shell、逾時即強制結束), stdout由位元組以utf8解碼
let execDefAsync = async (prog, args, o) => {
    let r = await portKit.runCmd(prog, args, o)
    return { status: r.status, stdout: Buffer.from(r.stdout, 'latin1').toString('utf8'), error: r.error }
}


//execDefSync, 同步模式之預設執行函數: 同execProcessPortPids之同步模式(spawnSync、隱藏視窗、不經shell、逾時或輸出過大即強制結束), stdout由位元組以utf8解碼
let execDefSync = (prog, args, o) => {
    let r = portKit.runCmdSync(prog, args, o)
    return { status: r.status, stdout: Buffer.from(r.stdout, 'latin1').toString('utf8'), error: r.error }
}


/**
 * 列出本機程序之單一流程(兩種模式共用，內部共用不對外)：讀opt、組指令、執行、判定、事件，同步與非同步只差執行(等待)之方式
 *
 * @param {String} fn 輸入函數名(警告訊息之標籤，如'execProcessList')
 * @param {*} opt 輸入呼叫端之設定物件
 * @returns {Promise|Array} 同步模式回傳程序陣列或拋Error(message同非同步reject之字串)；非同步模式回傳Promise，resolve程序陣列，reject說明字串
 */
function list(fn, opt) {

    let rd = getOptReader(`wsemi ${fn}`, opt)

    //useSync, 先於其餘鍵讀取(其值決定預設執行函數); 非布林視為未給取預設false
    let useSync = rd('useSync', false, (v) => typeof v === 'boolean', 'a boolean', 'false') === true
    let { timeout, platform, exec, trace } = readInputRd(rd, useSync ? execDefSync : execDefAsync)

    let src = platform === 'win32' ? 'powershell' : 'ps'

    //resOf, 判定結果; 本機Linux且經內建執行函數取得者另還原主執行緒名(注入之執行函數其pid未必為本機之行程, 不讀/proc)
    let resOf = (c) => {
        if (c.ok && platform === 'linux' && currentPlatform() === 'linux' && (exec === execDefAsync || exec === execDefSync)) {
            mainThreadNames(c.rows, fs.readlinkSync)
        }
        return c
    }

    //begin, 組指令並通知'run'; callExec, 呼叫執行函數(同步模式回傳結果, 非同步模式回傳Promise或結果)
    let begin = () => {
        let cmd = buildCmd(platform)
        traceRun(trace, src, timeout)
        return cmd
    }
    let callExec = (cmd) => exec(cmd.prog, cmd.args, { src: cmd.src, timeout, maxBuffer: MAX_BUFFER })

    //同步模式
    if (useSync) {
        let c
        try {
            let cmd = begin()
            let res = callExec(cmd)
            let native = isNativePm(res) //原生Promise(含原型為null、跨realm)於判定時即標記已處理
            if (native || isThenable(res)) {
                //同步模式無法等待, 先標記已處理再視為失敗, 免其rejection成為未處理
                if (!native) {
                    try {
                        res.then(null, () => {})
                    }
                    catch (err) {}
                }
                c = classifyThrown('exec returned a Promise, which the sync version cannot wait for') //訊息文字為既有契約, 不改
            }
            else {
                c = resOf(classify(cmd.src, res, timeout))
            }
        }
        catch (err) {
            c = classifyThrown(err)
        }
        traceResult(trace, src, c)
        traceSettle(trace, src, c)
        if (!c.ok) {
            throw new Error(msgOf(src, c))
        }
        return c.rows
    }

    //非同步模式
    return (async () => {
        let c
        try {
            let cmd = begin()
            let res = await callExec(cmd)
            c = resOf(classify(cmd.src, res, timeout))
        }
        catch (err) {
            c = classifyThrown(err)
        }
        traceResult(trace, src, c)
        traceSettle(trace, src, c)
        if (!c.ok) {
            return Promise.reject(msgOf(src, c))
        }
        return c.rows
    })()
}


let kit = {
    TIMEOUT_DEF,
    MAX_BUFFER,
    PS_SCRIPT,
    buildCmd,
    parseWin,
    parsePs,
    mainThreadNames,
    cpuTimeToMs,
    classify,
    classifyThrown,
    readInput,
    msgOf,
    traceRun,
    traceResult,
    traceSettle,
    list,
}


export default kit
