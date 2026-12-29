import assert from 'assert/strict'
import cp from 'child_process'
import { mock } from 'node:test'
import execProcess from '../src/execProcess.mjs'


//規則: R-EXEC-POSIX-01
//  exec模式之指令列尾端只於Windows加'& exit'; 其他平台之'&'為轉至背景執行, 使離開碼恆為0, 失敗回報為成功
describe(`execProcess exec模式之指令列尾端與離開碼(R-EXEC-POSIX-01)`, function() {

    //withPlatform, 執行fun期間以指定平台名稱取代process.platform
    let withPlatform = async (platform, fun) => {
        let d = Object.getOwnPropertyDescriptor(process, 'platform')
        Object.defineProperty(process, 'platform', { ...d, value: platform })
        try {
            return await fun()
        }
        finally {
            Object.defineProperty(process, 'platform', d)
        }
    }

    for (let [platform, isWin] of [['win32', true], ['linux', false], ['darwin', false]]) {
        it(`should ${isWin ? 'append' : 'not append'} '& exit' on ${platform}`, async function() {
            let cmds = []
            let orig = cp.exec
            let m = mock.method(cp, 'exec', (cmd, ...a) => {
                cmds.push(cmd)
                return orig('exit 0', ...a) //只驗所組出之指令列
            })
            try {
                await withPlatform(platform, () => execProcess('prog', ['a'], { mode: 'exec' }).catch(() => {}))
            }
            finally {
                m.mock.restore()
            }
            assert.equal(cmds.length, 1)
            assert.equal(/ & exit$/.test(cmds[0]), isWin, cmds[0])
            assert.equal(cmds[0].replace(/ & exit$/, '').includes('&'), false)
        })
    }

    it(`should reject with the exit code of the program on this platform`, async function() {
        let prog = process.execPath.includes(' ') ? `"${process.execPath}"` : process.execPath
        let run = (code) => execProcess(prog, `-e "process.exit(${code})"`, { mode: 'exec' }).then(() => 'ok', (e) => String(e))
        assert.equal(await run(0), 'ok')
        assert.match(await run(3), /code\[3\]/)
    })

    it(`should reject when the program does not exist or is ended by a signal (platforms with a posix shell)`, async function() {
        if (process.platform === 'win32') {
            this.skip()
        }
        let run = (prog, args) => execProcess(prog, args, { mode: 'exec' }).then(() => 'ok', (e) => String(e))
        assert.match(await run('zz-no-such-program', ''), /code\[127\]/)
        assert.match(await run(process.execPath, `-e "process.kill(process.pid, 'SIGKILL')"`), /code\[137\]|signal/)
    })

})
