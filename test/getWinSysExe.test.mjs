import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawnSync } from 'child_process'
import getWinSysExe from '../src/getWinSysExe.mjs'
import { getWinSysExeBase } from '../src/_execSysRoot.mjs'


//規格: src/getWinSysExe.mjs之JSDoc; 規則帳本R-EXEC-ABSPATH-01(sgud/rule/rulebook_execopt.md)
describe(`getWinSysExe`, function() {

    let isWin = process.platform === 'win32'
    let itWin = isWin ? it : it.skip

    //withEnv, 呼叫期間暫換平台與環境變數SystemRoot(undefined為移除), 結束即還原
    let withEnv = (platform, root, f) => {
        let d = Object.getOwnPropertyDescriptor(process, 'platform')
        let bak = process.env.SystemRoot
        let set = (v) => {
            if (v === undefined) {
                delete process.env.SystemRoot
            }
            else {
                process.env.SystemRoot = v
            }
        }
        try {
            Object.defineProperty(process, 'platform', { ...d, value: platform })
            set(root)
            return f()
        }
        finally {
            Object.defineProperty(process, 'platform', d)
            set(bak)
        }
    }

    let test = () => {

        let ms = []

        //以Windows與固定之系統資料夾示意, 其他平台回傳原名稱
        for (let name of ['tasklist', 'chcp', 'powershell', 'taskkill.exe']) {
            let r = withEnv('win32', 'C:\\Windows', () => getWinSysExe(name))
            // console.log(name, r)
            ms.push({ [name]: r })
        }
        let r = withEnv('linux', undefined, () => getWinSysExe('tasklist'))
        // console.log('linux', r)
        ms.push({ 'linux': r })

        // console.log('ms', ms)
        return ms
    }
    // tasklist C:\Windows\System32\tasklist.exe
    // chcp C:\Windows\System32\chcp.com
    // powershell C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe
    // taskkill.exe C:\Windows\System32\taskkill.exe
    // linux tasklist
    let ms = [
        { 'tasklist': 'C:\\Windows\\System32\\tasklist.exe' },
        { 'chcp': 'C:\\Windows\\System32\\chcp.com' },
        { 'powershell': 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' },
        { 'taskkill.exe': 'C:\\Windows\\System32\\taskkill.exe' },
        { 'linux': 'tasklist' },
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, function() {
        assert.deepEqual(test(), ms)
    })

    it(`the file name extension: .com for the programs that have it, kept when given, .exe otherwise; upper and lower case are kept`, function() {
        let S = 'D:\\WINNT\\System32\\'
        let cases = {
            ...Object.fromEntries(['chcp', 'diskcomp', 'diskcopy', 'format', 'mode', 'more', 'tree'].map((v) => [v, `${S}${v}.com`])),
            ...Object.fromEntries(['taskkill', 'netstat', 'reg', 'icacls', 'where', 'cmd', 'tar'].map((v) => [v, `${S}${v}.exe`])),
            'CHCP': `${S}CHCP.com`,
            'TaskList': `${S}TaskList.exe`,
            'chcp.com': `${S}chcp.com`,
            'tasklist.EXE': `${S}tasklist.EXE`,
            'PowerShell': `${S}WindowsPowerShell\\v1.0\\PowerShell.exe`,
            'powershell.exe': `${S}WindowsPowerShell\\v1.0\\powershell.exe`,
            'powershell_ise': `${S}powershell_ise.exe`,
            'a b': `${S}a b.exe`,
        }
        for (let [name, want] of Object.entries(cases)) {
            assert.deepEqual([name, withEnv('win32', 'D:\\WINNT', () => getWinSysExe(name)), getWinSysExeBase(name, 'D:\\WINNT')], [name, want, want])
            assert.equal(withEnv('darwin', 'D:\\WINNT', () => getWinSysExe(name)), name)
        }
    })

    itWin(`the files exist on this Windows`, function() {
        for (let name of ['tasklist', 'taskkill', 'netstat', 'reg', 'cmd', 'chcp', 'mode', 'more', 'tree', 'powershell']) {
            assert.equal(fs.statSync(getWinSysExe(name)).isFile(), true, name)
        }
    })

    it(`SystemRoot is read at each call; one that is not set or not an absolute path is C:\\Windows`, function() {
        let f = () => getWinSysExe('reg')
        assert.deepEqual([withEnv('win32', 'E:\\A', f), withEnv('win32', 'F:\\B', f)], ['E:\\A\\System32\\reg.exe', 'F:\\B\\System32\\reg.exe'])
        for (let v of [undefined, '', '.', 'Windows', '..\\x', '\\Windows']) {
            assert.equal(withEnv('win32', v, f), 'C:\\Windows\\System32\\reg.exe', String(v))
        }
    })

    it(`an invalid name throws a fixed message on every platform`, function() {
        let bads = [undefined, null, 5, '', ' ', 'reg ', ' reg', 'a/b', 'a\\b', '..\\x', '..', '.', 'C:reg', 'C:\\Windows\\System32\\reg.exe', 'reg\0', 'a*b', 'a"b', 'a<b', 'reg.', 'nul', 'con', ['reg'], {}]
        for (let platform of ['win32', 'linux', 'darwin']) {
            for (let v of bads) {
                assert.throws(() => withEnv(platform, 'C:\\Windows', () => getWinSysExe(v)), (err) => err instanceof Error && err.message === 'invalid name: must be a program name without a path', String(v))
            }
        }
    })

    itWin(`a file of the same name in the working directory and at the front of PATH is not run, while the bare name runs it`, function() {
        let fd = path.resolve('./test/_tmp/getWinSysExe')
        fs.rmSync(fd, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(fd, { recursive: true })
        try {
            fs.copyFileSync(getWinSysExe('whoami'), path.join(fd, 'hostname.exe')) //同名之他程式, 輸出'網域\\帳號'; 系統之hostname只輸出電腦名稱
            let env = { ...process.env }
            delete env.NoDefaultCurrentDirectoryInExePath //有此變數者不搜尋工作目錄, 對照案即不成立
            let k = Object.keys(env).find((v) => v.toLowerCase() === 'path') || 'PATH'
            env[k] = `${fd}${path.delimiter}${env[k] || ''}`
            let run = (exe) => spawnSync(exe, [], { cwd: fd, env, encoding: 'latin1', windowsHide: true }).stdout.trim()
            assert.equal(run('hostname').includes('\\'), true) //前提: 裸名起到夾具
            let s = run(getWinSysExe('hostname'))
            assert.deepEqual([s.length > 0, s.includes('\\')], [true, false])
        }
        finally {
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        }
    })

    it(`the source of this package has one way only to make such a path`, function() {
        //組'\\System32\\'路徑者只有getWinSysExeBase; fsEnsureBinsCore以呼叫端注入之環境變數取系統資料夾, 為其選項之語意, 故另組
        let names = fs.readdirSync('./src').filter((f) => f.endsWith('.mjs'))
        assert.ok(names.length > 400)
        let hits = []
        for (let f of names) {
            let c = fs.readFileSync(`./src/${f}`, 'utf8').split(/\r?\n/).filter((s) => !/^\s*(?:\/\/|\*|\/\*)/.test(s)).map((s) => s.replace(/ \/\/.*$/, ''))
            if (c.some((s) => /System32/i.test(s))) {
                hits.push(f)
            }
        }
        assert.deepEqual(hits.sort(), ['_execSysRoot.mjs', 'fsEnsureBinsCore.mjs'])
    })

})
