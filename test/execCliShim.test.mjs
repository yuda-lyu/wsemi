import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import execCli from '../src/execCli.mjs'
import execCliCore from '../src/execCliCore.mjs'
import parseShim, { parseExec } from '../src/_execShim.mjs'


//規格: R-EXEC-FAIL-01之6b: Windows之指令檔(.cmd)由套件管理工具寫出且以node執行其入口者, 直接以node執行入口(多行參數原樣送達), 不經cmd.exe;
//  以其他程式執行者不以node執行; 使用端自寫之批次檔不受影響. 夾具為各產生器所寫之原文(不安裝任何套件)


let { buildSpawnArgs } = execCliCore
let isWin = process.platform === 'win32'
let fdTmp = path.join(path.dirname(fileURLToPath(import.meta.url)), '_tmp', 'execCliShim') //測試夾具, after刪除
let crlf = (ls) => [...ls, ''].join('\r\n')

let HEAD = ['@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0']

//GENS, 各產生器: (rel 入口相對於指令檔之路徑, prog 直譯器, args shebang所給之參數)=>指令檔內容; prog為null代表入口沒有shebang
let GENS = {
    'npm 9+ (cmd-shim 6+)': (rel, prog = 'node', args = '') => prog === null
        ? crlf([...HEAD, `"%dp0%\\${rel}"   %*`])
        : crlf([...HEAD, '', `IF EXIST "%dp0%\\${prog}.exe" (`, `  SET "_prog=%dp0%\\${prog}.exe"`, ') ELSE (', `  SET "_prog=${prog}"`, '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '', `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" ${args} "%dp0%\\${rel}" %*`]),
    'npm 11 (cmd-shim 8)': (rel, prog = 'node', args = '') => prog === null
        ? crlf([...HEAD, `"%dp0%\\${rel}"   %*`])
        : crlf([...HEAD, '', `IF EXIST "%dp0%\\${prog}.exe" (`, `  SET "_prog=%dp0%\\${prog}.exe"`, ') ELSE (', `  SET "_prog=${prog}"`, ')', '', `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & set PATHEXT=%PATHEXT:;.JS;=;% & "%_prog%" ${args} "%dp0%\\${rel}" %*`]),
    'npm 7 (cmd-shim 4)': (rel, prog = 'node', args = '') => prog === null
        ? crlf(['@ECHO off', 'SETLOCAL', 'CALL :find_dp0', `"%dp0%\\${rel}"   %*`, 'ENDLOCAL', 'EXIT /b %errorlevel%', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b'])
        : crlf(['@ECHO off', 'SETLOCAL', 'CALL :find_dp0', '', `IF EXIST "%dp0%\\${prog}.exe" (`, `  SET "_prog=%dp0%\\${prog}.exe"`, ') ELSE (', `  SET "_prog=${prog}"`, '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '', `"%_prog%" ${args} "%dp0%\\${rel}" %*`, 'ENDLOCAL', 'EXIT /b %errorlevel%', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b']),
    'npm 6 and yarn 1 (cmd-shim 2)': (rel, prog = 'node', args = '') => prog === null
        ? crlf([`@"%~dp0\\${rel}"   %*`])
        : crlf([`@IF EXIST "%~dp0\\${prog}.exe" (`, `  "%~dp0\\${prog}.exe" ${args} "%~dp0\\${rel}" %*`, ') ELSE (', '  @SETLOCAL', '  @SET PATHEXT=%PATHEXT:;.JS;=;%', `  ${prog} ${args} "%~dp0\\${rel}" %*`, ')']),
    'pnpm': (rel, prog = 'node', args = '', np = 'C:\\s\\node_modules;C:\\s\\p\\node_modules') => crlf([
        '@SETLOCAL',
        '@IF NOT DEFINED NODE_PATH (', `  @SET "NODE_PATH=${np}"`, ') ELSE (', `  @SET "NODE_PATH=${np};%NODE_PATH%"`, ')',
        ...(prog === null ? [`@"%~dp0\\${rel}"   %*`] : [`@IF EXIST "%~dp0\\${prog}.exe" (`, `  "%~dp0\\${prog}.exe" ${args} "%~dp0\\${rel}" %*`, ') ELSE (', '  @SET PATHEXT=%PATHEXT:;.JS;=;%', `  ${prog} ${args} "%~dp0\\${rel}" %*`, ')']),
    ]),
}

//PLACES, 入口相對於指令檔之位置
let PLACES = {
    'global': ['node_modules\\pkg\\bin\\cli.js', 'C:\\d\\node_modules\\pkg\\bin\\cli.js'],
    'local node_modules\\.bin': ['..\\pkg\\bin\\cli.js', 'C:\\pkg\\bin\\cli.js'],
}


describe(`parseShim`, function() {

    for (let [gen, mk] of Object.entries(GENS)) {
        let vars = gen === 'pnpm' ? { NODE_PATH: 'C:\\s\\node_modules;C:\\s\\p\\node_modules' } : {}

        for (let [place, [rel, entry]] of Object.entries(PLACES)) {
            it(`${gen}, ${place}: should give the entry run by node`, function() {
                assert.deepEqual(parseShim(mk(rel), 'C:\\d', {}), { entry, kind: 'node', file: null, args: [], tail: [], vars })
                //換行為LF、大小寫不同者亦同
                assert.deepEqual(parseShim(mk(rel).replace(/\r/g, ''), 'C:\\d', {}), { entry, kind: 'node', file: null, args: [], tail: [], vars })
            })

            it(`${gen}, ${place}: should keep the arguments given to node, and tell an entry run by another program`, function() {
                assert.deepEqual(parseShim(mk(rel, 'node', '--no-warnings --max-old-space-size=64'), 'C:\\d', {}).args, ['--no-warnings', '--max-old-space-size=64'])
                for (let prog of ['python', 'python3', 'bash', 'bun', 'tsx', 'node-gyp', 'anode', '/bin/sh']) {
                    let r = parseShim(mk(rel, prog), 'C:\\d', {})
                    assert.deepEqual([prog, r.kind, r.entry], [prog, 'other', entry])
                }
                for (let prog of ['nodejs', '/usr/bin/node', 'NODE']) {
                    assert.deepEqual([prog, parseShim(mk(rel, prog), 'C:\\d', {}).kind], [prog, 'node'])
                }
            })

            it(`${gen}, ${place}: should take only an .exe when the entry names no program: cmd.exe decides what the others run`, function() {
                for (let n of ['cli.exe', 'cli.EXE']) {
                    assert.deepEqual(parseShim(mk(rel.replace('cli.js', n), null), 'C:\\d', {}), { entry: entry.replace('cli.js', n), kind: 'exe', file: null, args: [], tail: [], vars })
                }
                for (let n of ['cli', 'cli.js', 'cli.cjs', 'cli.ts', 'cli.cmd', 'cli.bat', 'cli.py', 'cli.ps1']) {
                    assert.equal(parseShim(mk(rel.replace('cli.js', n), null), 'C:\\d', {}), null, n)
                }
            })
        }
    }

    it(`pnpm: should add the folders in front of a NODE_PATH that is already set, whatever its case`, function() {
        let c = GENS.pnpm('..\\a\\b.js', 'node', '', 'C:\\x')
        assert.deepEqual(parseShim(c, 'C:\\d', { NODE_PATH: 'D:\\y' }).vars, { NODE_PATH: 'C:\\x;D:\\y' })
        assert.deepEqual(parseShim(c, 'C:\\d', { Node_Path: 'D:\\y' }).vars, { NODE_PATH: 'C:\\x;D:\\y' })
        assert.deepEqual(parseShim(c, 'C:\\d', { NODE_PATH: '' }).vars, { NODE_PATH: 'C:\\x' })
        assert.deepEqual(parseShim(c, 'C:\\d', { NODE_PATH: undefined }).vars, { NODE_PATH: 'C:\\x' })
    })

    it(`pnpm: should accept a full path of the entry and of node, and arguments after the entry`, function() {
        let c = crlf(['@SETLOCAL', '@"C:\\n\\node.exe"  "D:\\p\\cli.js" run --x=1 %*'])
        assert.deepEqual(parseShim(c, 'C:\\d', {}), { entry: 'D:\\p\\cli.js', kind: 'node', file: 'C:\\n\\node.exe', args: [], tail: ['run', '--x=1'], vars: {} })
        assert.equal(parseShim(crlf(['@"C:\\n\\python.exe"  "D:\\p\\cli.py" %*']), 'C:\\d', {}).kind, 'other')
    })

    it(`should apply the variables set by the file in order, except those dropped by endLocal`, function() {
        let sets = ['@SET A=1', '@SET "B=%A%2;%c%"', '@SET a=%A%3', '@SET D=', '@SET "E="']
        let c = crlf([...sets, ...GENS['npm 6 and yarn 1 (cmd-shim 2)']('..\\a\\b.js').split('\r\n')])
        assert.deepEqual(parseShim(c, 'C:\\d', { C: 'z' }).vars, { B: '12;z', a: '13', D: undefined, E: undefined })
        assert.equal(parseShim(c, 'C:\\d', {}), null) //沒有%c%: 可能為cmd.exe自行求值者(%cd%、%random%等), 不猜
        let c8 = GENS['npm 11 (cmd-shim 8)']('..\\a\\b.js').replace('CALL :find_dp0\r\n', 'CALL :find_dp0\r\n@SET A=1\r\n')
        assert.deepEqual(parseShim(c8, 'C:\\d', {}).vars, {}) //執行行先endLocal, 所設者已失效
        let c4 = GENS['npm 7 (cmd-shim 4)']('..\\a\\b.js').replace('CALL :find_dp0\r\n', 'CALL :find_dp0\r\n@SET A=1\r\n')
        assert.deepEqual(parseShim(c4, 'C:\\d', {}).vars, { A: '1' })
        assert.deepEqual(parseShim(c8.replace('SETLOCAL\r\n', ''), 'C:\\d', {}).vars, { A: '1' }) //沒有setLocal者, endLocal不使其失效
    })

    //規格: 整份須符合產生器寫出之結構; 每一行各自看來都像、而次序或條件不同者, 跳過cmd.exe即得到不同結果
    it(`should give null for a batch file whose lines are known one by one but whose structure is another`, function() {
        let RUN = '"%~dp0\\tool.exe" %*'
        let END = 'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & '
        assert.equal(parseShim(crlf(['@echo off', 'set APP_ENV=one', RUN]), 'C:\\d', {}).vars.APP_ENV, 'one') //對照: 依序設定後執行者可直接執行
        let cs = [
            ['@echo off', 'if exist "%~dp0\\dev.flag" (', '  set APP_ENV=dev', ') else (', '  set APP_ENV=prod', ')', RUN], //依旗標檔決定環境變數
            ['@echo off', 'if exist "%~dp0\\disabled.txt" (', '  exit /b', ')', RUN], //依旗標檔決定是否執行
            ['@echo off', 'set APP_ENV=one', RUN, 'set APP_ENV=two'], //執行後才設
            ['@echo off', 'set /a APP_ENV=1+1', RUN],
            ['@echo off', 'set /p APP_ENV=', RUN],
            ['@echo off', 'set dp0=%~dp0', 'set "APP_ENV=%dp0%lib"', RUN],
            ['@echo off', 'set "APP_ENV=%~dp0lib"', RUN],
            ['@echo off', 'set APP_ENV=%cd%', RUN],
            ['@echo off', 'set APP_ENV=a ', RUN], //值含尾端空白
            ['@echo off', 'exit /b', RUN],
            ['@echo off', RUN, RUN],
            ['@echo off', '"%dp0%\\tool.exe" %*'], //沒有取得%dp0%之子程序
            ['@echo off', 'setlocal', 'call :find_dp0', '"%dp0%\\tool.exe" %*'],
            ['@echo off', 'if exist "%~dp0\\node.exe" (', '  "%~dp0\\node.exe" "%~dp0\\a.js" %*', ') else (', '  python "%~dp0\\a.js" %*', ')'],
            ['@echo off', 'if exist "%~dp0\\a.exe" (', '  "%~dp0\\node.exe" "%~dp0\\a.js" %*', ') else (', '  node "%~dp0\\a.js" %*', ')'],
            ['@echo off', 'if exist "%~dp0\\node.exe" (', '  "%~dp0\\node.exe" "%~dp0\\a.js" %*', ') else (', '  "%~dp0\\a.js" %*', ')'], //只有一支寫明直譯器
            ['@echo off', 'if exist "%~dp0\\node.exe" (', '  "%~dp0\\a.js" %*', ') else (', '  node "%~dp0\\a.js" %*', ')'],
            ['@echo off', 'if exist "%~dp0\\node.exe" (', `  ${END}"%~dp0\\node.exe" "%~dp0\\a.js" %*`, ') else (', '  node "%~dp0\\a.js" %*', ')'], //只有一支先endLocal
            ['@echo off', 'if exist "%~dp0\\node.exe" (', '  "%~dp0\\node.exe" "%~dp0\\a.js" %*', ') else (', `  ${END}node "%~dp0\\a.js" %*`, ')'],
            ['@SET NODE_PATH=C:\\x', ...GENS.pnpm('..\\a\\b.js').split('\r\n').slice(1)],
        ]
        assert.deepEqual(cs.map((c) => parseShim(crlf(c), 'C:\\d', {})), cs.map(() => null))
    })

    it(`should give null for a file that is not saved as UTF-8, whose paths and values are lost`, function() {
        let c = crlf(['@echo off', '"%~dp0\\\u5de5\u5177\\tool.exe" %*'])
        assert.equal(parseShim(c, 'C:\\d', {}).entry, 'C:\\d\\\u5de5\u5177\\tool.exe')
        let big5 = Buffer.concat([Buffer.from('@echo off\r\n"%~dp0\\'), Buffer.from([0xa4, 0x75, 0xa8, 0xe3]), Buffer.from('\\tool.exe" %*\r\n')])
        assert.equal(parseShim(big5.toString('utf8'), 'C:\\d', {}), null)
    })

    it(`should give null for a batch file that is not written by a package manager, even if only one line differs`, function() {
        let base = GENS['npm 11 (cmd-shim 8)']('..\\a\\b.js')
        let cs = [
            '',
            crlf(['@echo off', 'echo hi']),
            crlf(['@echo off', 'node "%~dp0\\app.js" %*']), //使用端自寫: 用PATH上之node
            crlf(['@echo off', '"%~dp0\\node.exe" "%~dp0\\app.js" %*']), //使用端自寫: 用自帶之node
            crlf(['@echo off', 'cd /d "%~dp0"', '"%~dp0\\node_modules\\a\\b.js" %*']),
            crlf(['@echo off', 'call "%~dp0\\node_modules\\a\\b.cmd" %*']),
            base.replace('SETLOCAL\r\n', 'SETLOCAL\r\nchcp 65001\r\n'),
            base.replace('SETLOCAL\r\n', 'SETLOCAL\r\nREM note\r\n'),
            base.replace(' %*', ''),
            base.replace(' %*', ' %1 %2'),
            base.replace(' %*', ' %* > out.txt'),
            base.replace('  SET "_prog=node"', '  SET "_prog=%NODE_EXE%"'),
            base.replace('  SET "_prog=node"', '  SET _prog=%NODE_EXE%'),
            base.replace('"_prog=node"', '"_prog=python"'), //兩支之直譯器不同
            base.replace('IF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\n', ''), //未設_prog
            base.replace('%dp0%\\..\\a', '%ROOT%\\a'),
            base.replace('%dp0%\\..\\a', '%dp0%\\%V%\\a'),
            base.replace('"%_prog%" ', '"%_prog%" --x="a b"'),
            base.replace('"%_prog%" ', '"%_prog%" %OPTS%'),
            base.replace('CALL :find_dp0\r\n', 'CALL :find_dp0\r\n@SET "A=%B:x=y%"\r\n').replace(/endLocal & .* & "%_prog%"/i, '"%_prog%"'),
            GENS['npm 6 and yarn 1 (cmd-shim 2)']('..\\a\\b.js').replace('  node ', '  node --x '), //兩支之參數不同
            `${base}${base.slice(base.indexOf('endLocal'))}`.replace(/b\.js" %\*\r\n$/, 'c.js" %*\r\n'),
        ]
        assert.deepEqual(cs.map((c) => parseShim(c, 'C:\\d', {})), cs.map(() => null))
    })

    it(`parseExec: should give null for a line of another form`, function() {
        for (let l of ['', '%*', '"a', '"a"b %*', 'a"b" %*', 'a b %*', '"a" "b" "c" %*', 'a "b" "c" %*', '"a" %* x', 'a & "b" %*', '"a" x|y %*', '"a" (x %*']) {
            assert.equal(parseExec(l), null, l)
        }
        assert.deepEqual(parseExec('"a b"   %*'), { prog: null, args: [], target: 'a b', tail: [], bEnd: false })
        assert.deepEqual(parseExec('n -x "a" y %*'), { prog: 'n', args: ['-x'], target: 'a', tail: ['y'], bEnd: false })
    })

    it(`should take time in proportion to the length of the file`, function() {
        let t0 = performance.now()
        for (let c of ['@SET "A='.repeat(20000), '"a" '.repeat(50000), ' '.repeat(200000) + '"', `"${' '.repeat(200000)}`, '%a'.repeat(100000), 'IF NOT DEFINED NODE_PATH (\n'.repeat(5000)]) {
            parseShim(c, 'C:\\d', {})
        }
        assert.ok(performance.now() - t0 < 5000)
    })

})


describe(`buildSpawnArgs with command files written by package managers (Windows)`, function() {

    this.timeout(180000)

    let SCRIPT = `console.log(JSON.stringify({ argv: process.argv.slice(2), execArgv: process.execArgv, np: process.env.NODE_PATH === undefined ? null : process.env.NODE_PATH, cwd: process.cwd() }))\n`
    let bin = (place) => place === 'global' ? path.join(fdTmp, 'g') : path.join(fdTmp, 'l', 'node_modules', '.bin')
    let write = (fp, c) => {
        fs.mkdirSync(path.dirname(fp), { recursive: true })
        fs.writeFileSync(fp, c)
    }

    before(function() {
        if (!isWin) {
            this.skip()
        }
        fs.rmSync(fdTmp, { recursive: true, force: true })
        write(path.join(fdTmp, 'g', 'node_modules', 'pkg', 'bin', 'cli.js'), SCRIPT)
        write(path.join(fdTmp, 'l', 'node_modules', 'pkg', 'bin', 'cli.js'), SCRIPT)
        write(path.join(fdTmp, 'l', 'node_modules', 'pkg', 'bin', 'run.cmd'), '@echo ran-by-cmd\r\n')
        for (let place of Object.keys(PLACES)) {
            Object.values(GENS).forEach((mk, i) => {
                write(path.join(bin(place), `s${i}.cmd`), mk(PLACES[place][0], 'node', '--no-warnings'))
            })
        }
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    let run = (file, args, opt) => {
        let r = spawnSync(file, args, { cwd: fdTmp, encoding: 'utf8', windowsHide: true, timeout: 60000, ...opt })
        return JSON.parse(r.stdout)
    }

    Object.keys(GENS).forEach((gen, i) => {
        for (let place of Object.keys(PLACES)) {
            it(`${gen}, ${place}: should start node with the same arguments and environment as cmd.exe does, and keep an argument of many lines`, function() {
                let fp = path.join(bin(place), `s${i}.cmd`)
                for (let np of [undefined, 'D:\\own']) {
                    let env = { ...process.env, NODE_PATH: np }
                    if (np === undefined) {
                        delete env.NODE_PATH
                    }
                    let args = ['a b', '-x=1', 'c']
                    let sp = buildSpawnArgs(fp, args, { env })
                    assert.equal(sp.file, process.execPath)
                    let got = run(sp.file, sp.args, { env, ...sp.opt })
                    let exp = run(process.env.ComSpec, ['/d', '/s', '/c', `""${fp}" "a b" -x=1 c"`], { env, windowsVerbatimArguments: true }) //對照: 經cmd.exe執行同一指令檔
                    assert.deepEqual(got, exp)
                    assert.deepEqual([got.argv, got.execArgv, got.np === null], [args, ['--no-warnings'], np === undefined && gen !== 'pnpm'])
                }
                let many = ['line 1\nline 2\r\n"line" 3 %PATH% & ^', '']
                let sp = buildSpawnArgs(fp, many)
                assert.deepEqual(run(sp.file, sp.args, sp.opt).argv, many)
            })
        }
    })

    it(`execCli: should deliver an argument of many lines through a file of node_modules\\.bin, and the variable set by pnpm`, async function() {
        let r = await execCli(path.join(bin('l'), 's4.cmd'), ['1\n2\n3'], { env: { NODE_PATH: 'D:\\own' } })
        assert.equal(r.ok, true)
        let o = JSON.parse(r.stdout)
        assert.deepEqual([o.argv, o.np], [['1\n2\n3'], 'C:\\s\\node_modules;C:\\s\\p\\node_modules;D:\\own'])
    })

    it(`should keep the other variables of opt.env when the file sets one`, function() {
        let sp = buildSpawnArgs(path.join(bin('l'), 's4.cmd'), [], { env: { A: '1', Node_Path: 'D:\\own' } })
        assert.deepEqual(sp.opt.env, { A: '1', NODE_PATH: 'C:\\s\\node_modules;C:\\s\\p\\node_modules;D:\\own' })
    })

    it(`should not run an entry of another program with node`, function() {
        Object.values(GENS).forEach((mk, i) => {
            for (let [place, [rel]] of Object.entries(PLACES)) {
                let fp = path.join(bin(place), `p${i}.cmd`)
                write(fp, mk(rel, 'python'))
                let sp = buildSpawnArgs(fp, ['a'])
                assert.ok(/cmd\.exe$/i.test(sp.file), `${i} ${place} ${sp.file}`)
                assert.deepEqual(sp.opt, { windowsVerbatimArguments: true })
            }
        })
        //實際執行: 以cmd執行入口(不另給參數: cmd /c後有兩段引號時其自身會剝除頭尾之引號)
        let fp = path.join(bin('l'), 'c.cmd')
        write(fp, GENS['npm 11 (cmd-shim 8)']('..\\pkg\\bin\\run.cmd', 'cmd', '/c'))
        let sp = buildSpawnArgs(fp, [])
        let r = spawnSync(sp.file, sp.args, { cwd: fdTmp, encoding: 'utf8', windowsHide: true, timeout: 60000, ...sp.opt })
        assert.equal(r.stdout.trim(), 'ran-by-cmd')
    })

    it(`should not run an entry of another program with node when other lines are in the file (the former way to find the entry)`, function() {
        let mk = (...ls) => {
            let fp = path.join(bin('global'), 'u.cmd')
            write(fp, crlf(['@echo off', 'SET dp0=%~dp0', 'title own', ...ls]))
            return buildSpawnArgs(fp, ['a'])
        }
        let E = '"%dp0%\\node_modules\\pkg\\bin\\cli.js"'
        for (let ls of [['SET "_prog=python"', `"%_prog%"  ${E} %*`], ['set _prog=python', `"%_prog%"  ${E} %*`], [`python ${E} %*`], [`  @python -u ${E} %*`], [`"%dp0%\\python.exe" ${E} %*`]]) {
            assert.ok(/cmd\.exe$/i.test(mk(...ls).file), ls.join('|'))
        }
        for (let n of ['run.cmd', 'x.py']) {
            write(path.join(bin('global'), 'node_modules', 'pkg', 'bin', n), '')
            assert.ok(/cmd\.exe$/i.test(mk(`"%dp0%\\node_modules\\pkg\\bin\\${n}" %*`).file), n)
        }
        //以node執行者照舊直接執行
        for (let ls of [['SET "_prog=node"', `"%_prog%"  ${E} %*`], [`"%_prog%"  ${E} %*`], [`node ${E} %*`], [`@node ${E} %*`], [`  @ node ${E} %*`], [`${E} %*`], [`"%dp0%\\node.exe" ${E} %*`]]) {
            let sp = mk(...ls)
            assert.deepEqual([sp.file, sp.args, sp.opt], [process.execPath, [path.join(bin('global'), 'node_modules', 'pkg', 'bin', 'cli.js'), 'a'], {}], ls.join('|'))
        }
    })

    it(`should let cmd.exe run an entry without a program and without .exe, which can be another file of the same name`, function() {
        let fd = path.join(fdTmp, 'l', 'node_modules', 'pkg', 'bin')
        write(path.join(fd, 'tool.cmd'), '@echo ran-tool-cmd\r\n')
        write(path.join(fd, 'tool'), '#!/bin/sh\necho sh\n')
        for (let [i, mk] of Object.values(GENS).entries()) {
            let fp = path.join(bin('l'), `t${i}.cmd`)
            write(fp, mk('..\\pkg\\bin\\tool', null))
            let sp = buildSpawnArgs(fp, [])
            let r = spawnSync(sp.file, sp.args, { cwd: fdTmp, encoding: 'utf8', windowsHide: true, timeout: 60000, ...sp.opt })
            assert.equal(r.stdout.trim(), 'ran-tool-cmd', String(i))
        }
        //沒有寫明直譯器之.js: 全域安裝者沿用原判定以node執行, 其餘由cmd.exe依副檔名之關聯執行
        write(path.join(bin('global'), 'j.cmd'), GENS['npm 9+ (cmd-shim 6+)']('node_modules\\pkg\\bin\\cli.js', null))
        write(path.join(bin('l'), 'j.cmd'), GENS['npm 9+ (cmd-shim 6+)']('..\\pkg\\bin\\cli.js', null))
        assert.equal(buildSpawnArgs(path.join(bin('global'), 'j.cmd'), []).file, process.execPath)
        assert.ok(/cmd\.exe$/i.test(buildSpawnArgs(path.join(bin('l'), 'j.cmd'), []).file))
    })

    it(`should throw ENOENT with the path of the entry when the entry of any form is missing`, function() {
        Object.values(GENS).forEach((mk, i) => {
            for (let place of Object.keys(PLACES)) {
                let fp = path.join(bin(place), `m${i}.cmd`)
                let rel = PLACES[place][0].replace('cli.js', 'none.js')
                write(fp, mk(rel))
                let entry = path.join(bin(place), rel)
                assert.throws(() => buildSpawnArgs(fp, []), { code: 'ENOENT', message: `spawn ${entry} ENOENT`, path: entry })
            }
        })
    })

    it(`should start an .exe entry itself`, function() {
        Object.values(GENS).forEach((mk, i) => {
            for (let place of Object.keys(PLACES)) {
                let rel = PLACES[place][0].replace('cli.js', 'own.exe')
                let fp = path.join(bin(place), `e${i}.cmd`)
                write(fp, mk(rel, null))
                write(path.join(bin(place), rel), '')
                let sp = buildSpawnArgs(fp, ['a\nb'])
                assert.deepEqual([sp.file, sp.args], [path.join(bin(place), rel), ['a\nb']])
            }
        })
    })

})
