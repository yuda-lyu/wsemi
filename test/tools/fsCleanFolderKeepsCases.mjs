//fsCleanFolder(Core)之opt.keeps之案例(R-FS-CLEAN-KEEPS-01), 供test/fsCleanFolderKeeps.test.mjs執行: 以參數收被測函數, 每案為[案名, 函數({ dir, skip })], dir()建立並回傳該案專用之空資料夾
import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'


let MSG_WIN = 'invalid opt.keeps: must not contain a name that is not allowed on Windows'
let MSG = `invalid opt.keeps: must be an array of single names without path separators, not '.' or '..'`


//treeOf, 資料夾內全部項目之相對路徑(以'/'相接, 不跟隨連結)
let treeOf = (fd, up = '') => fs.readdirSync(path.join(fd, up), { withFileTypes: true }).flatMap((e) => {
    let r = up === '' ? e.name : `${up}/${e.name}`
    return e.isDirectory() ? [r, ...treeOf(fd, r)] : [r]
}).sort()


//mk, 夾具: 檔案2個與含內容之資料夾2個
let mk = (d) => {
    fs.mkdirSync(path.join(d, 'logs', 'deep'), { recursive: true })
    fs.mkdirSync(path.join(d, 'old'))
    fs.writeFileSync(path.join(d, 'logs', 'deep', 'x.txt'), 'x')
    fs.writeFileSync(path.join(d, 'old', 'logs'), 'inner')
    fs.writeFileSync(path.join(d, 'conf.json'), '{}')
    fs.writeFileSync(path.join(d, 'a.txt'), 'a')
    return d
}
let ALL = ['a.txt', 'conf.json', 'logs', 'logs/deep', 'logs/deep/x.txt', 'old', 'old/logs']


//memFs, 只記錄之替身: 第1層之名稱為names(皆為檔案), 回傳{ fs, dels }; 供測其他平台之比對, 不動磁碟
let memFs = (names) => {
    let dels = []
    let st = (isDir) => ({ isDirectory: () => isDir, isFile: () => !isDir, isSymbolicLink: () => false })
    let stat = (fp) => st(!names.some((n) => fp.endsWith('/' + n) || fp.endsWith('\\' + n)))
    return {
        dels,
        fs: {
            statSync: stat,
            lstatSync: stat,
            readdirSync: () => names.slice(),
            rmSync: (fp) => dels.push(fp),
            unlinkSync: (fp) => dels.push(fp.split(/[\\/]/).pop()),
        },
    }
}


function casesOf({ fsCleanFolder, fsCleanFolderCore }) {
    let cases = []
    let add = (name, fn) => cases.push([name, fn])
    let FNS = [['fsCleanFolder', (fd, opt) => fsCleanFolder(fd, opt)], ['fsCleanFolderCore', (fd, opt) => fsCleanFolderCore(fd, Object.assign(opt, { fs, path }))]]

    for (let [nm, f] of FNS) {

        add(`${nm}: should keep only the first-level entries whose whole name is in opt.keeps, with everything inside them`, ({ dir }) => {
            for (let [keeps, want] of [
                [['logs'], ['logs', 'logs/deep', 'logs/deep/x.txt']], //內層之old/logs不算
                [['conf.json', 'logs', 'none'], ['conf.json', 'logs', 'logs/deep', 'logs/deep/x.txt']], //不存在之名稱不算錯
                [['conf'], []], //全名比對
                [[' a.txt'], []], //不去頭尾空白
                ...(process.platform === 'win32' ? [] : [[['*.txt', 'a.*'], []], [['conf.json '], []]]), //不是樣式; Windows不允許之名稱另見下
                [['none'], []],
                [['a.txt', 'a.txt'], ['a.txt']],
            ]) {
                let d = mk(dir())
                assert.deepStrictEqual([keeps, f(d, { keeps }), treeOf(d)], [keeps, { success: 'done: ' + d }, want])
            }
        })

        add(`${nm}: should clean everything when opt.keeps is not given, undefined or an empty array`, ({ dir }) => {
            for (let opt of [{}, { keeps: undefined }, { keeps: [] }]) {
                let d = mk(dir())
                assert.deepStrictEqual([f(d, opt), treeOf(d)], [{ success: 'done: ' + d }, []])
            }
        })

        add(`${nm}: should reject an opt.keeps which is given but invalid, without deleting or creating anything`, ({ dir }) => {
            let thrower = () => {
                throw new Error('secret')
            }
            let { proxy, revoke } = Proxy.revocable([], {})
            revoke()
            let hole = ['logs']
            hole.length = 2
            let bads = [null, 'logs', '', 0, false, true, {}, { 0: 'logs', length: 1 }, new Set(['logs']), () => ['logs'], proxy, hole,
                [undefined], [null], [1], [['logs']], [Object('logs')], [''], ['.'], ['..'], ['logs/deep'], ['logs/'], ['/logs'], ['logs\\deep'], ['C:\\logs'], ['a\0b'],
                ['logs', 'conf.json', ''], Object.defineProperty(['logs'], 0, { get: thrower })]
            for (let [i, keeps] of bads.entries()) {
                let d = mk(dir())
                assert.deepStrictEqual([i, f(d, { keeps }), treeOf(d)], [i, { error: MSG }, ALL])
                let none = path.join(d, 'none')
                assert.deepStrictEqual([i, f(none, { keeps }), fs.existsSync(none)], [i, { error: MSG }, false])
            }
            assert.strictEqual(bads.length, 28)
            let d = mk(dir())
            assert.deepStrictEqual([f(d, Object.defineProperty({}, 'keeps', { enumerable: true, get: thrower })), treeOf(d)], [{ error: MSG }, ALL])
        })

        add(`${nm}: should reject an opt which is not a plain object but has its own keeps`, ({ dir }) => {
            class A {
                constructor() {
                    this.keeps = ['logs']
                }
            }
            for (let opt of [new A(), Object.assign([], { keeps: ['logs'] }), Object.assign(() => {}, { keeps: ['logs'] })]) {
                let d = mk(dir())
                assert.deepStrictEqual([f(d, opt), treeOf(d)], [{ error: 'invalid opt: must be a readable object' }, ALL])
            }
        })

        add(`${nm}: should read opt.keeps and each of its elements once, and use the values which were checked`, ({ dir }) => {
            let d = mk(dir())
            let n = { keeps: 0, el: 0 }
            let keeps = Object.defineProperty([''], 0, {
                get: () => {
                    n.el++
                    return n.el === 1 ? 'logs' : 'old'
                },
            })
            let opt = Object.defineProperty({}, 'keeps', {
                enumerable: true,
                get: () => {
                    n.keeps++
                    return n.keeps === 1 ? keeps : []
                },
            })
            assert.deepStrictEqual([f(d, opt), n, treeOf(d)], [{ success: 'done: ' + d }, { keeps: 1, el: 1 }, ['logs', 'logs/deep', 'logs/deep/x.txt']])
        })

        add(`${nm}: should keep a link itself when its name is in opt.keeps, and never touch what the links point to`, ({ dir, skip }) => {
            let d = dir()
            let out = mk(dir())
            try {
                fs.symlinkSync(out, path.join(d, 'k'), 'junction')
                fs.symlinkSync(out, path.join(d, 'r'), 'junction')
            }
            catch (err) {
                return skip()
            }
            assert.deepStrictEqual([f(d, { keeps: ['k'] }), fs.readdirSync(d), treeOf(out)], [{ success: 'done: ' + d }, ['k'], ALL])
        })

        add(`${nm}: should still create a missing folder, and refuse a file, with a valid opt.keeps`, ({ dir }) => {
            let d = mk(dir())
            let none = path.join(d, 'none')
            assert.deepStrictEqual([f(none, { keeps: ['a'] }), fs.readdirSync(none)], [{ success: 'done: ' + none }, []])
            let r = f(path.join(d, 'a.txt'), { keeps: ['a'] })
            assert.deepStrictEqual([r.error.message, r.error.code], ['invalid fd: must be a folder or not exist', 'ENOTDIR'])
        })

    }

    add(`fsCleanFolderCore: should compare names regardless of case with a Windows path, and character by character with a posix path`, () => {
        let names = ['Report.TXT', 'report.txt2', 'K', '\u212A', 'ß', 'SS', 'x']
        let keeps = ['REPORT.txt', 'k', 'ss', ' X']
        let a = memFs(names)
        assert.deepStrictEqual(fsCleanFolderCore('C:\\d\\e', { fs: a.fs, path: path.win32, keeps }), { success: 'done: C:\\d\\e' })
        //S1: 'K'與U+212A同鍵, 兩項皆保留(寧可多保留); 'ß'與'ss'不同鍵
        assert.deepStrictEqual(a.dels, ['report.txt2', 'ß', 'x'])
        if (process.platform !== 'darwin') {
            let b = memFs(names)
            assert.deepStrictEqual(fsCleanFolderCore('/d/e', { fs: b.fs, path: path.posix, keeps: [...keeps, 'x', 'K'] }), { success: 'done: /d/e' })
            assert.deepStrictEqual(b.dels, ['Report.TXT', 'report.txt2', '\u212A', 'ß', 'SS'])
        }
    })

    add(`fsCleanFolderCore: should refuse a name that can not exist on Windows with a Windows path, before any query, and use it as it is with a posix path`, () => {
        let n = 0
        for (let s of ['x.json.', 'x.json ', '*.json', 'a?', 'a|b', '"a"', '<a>', 'a:b', 'C:', 'NUL', 'con', 'a\x01']) {
            for (let p of [path.win32, { ...path.win32, dirname: undefined }]) {
                let a = memFs(['y', s])
                let q = 0
                let f = { ...a.fs }
                for (let k of ['statSync', 'lstatSync', 'readdirSync']) {
                    f[k] = (...v) => {
                        q++
                        return a.fs[k](...v)
                    }
                }
                assert.deepStrictEqual([s, fsCleanFolderCore('C:\\d\\e', { fs: f, path: p, keeps: ['y', s] }), a.dels, q], [s, { error: MSG_WIN }, [], 0])
            }
            let b = memFs(['y', s])
            assert.deepStrictEqual([s, fsCleanFolderCore('/d/e', { fs: b.fs, path: path.posix, keeps: [s] }), b.dels], [s, { success: 'done: /d/e' }, ['y']])
            n++
        }
        assert.strictEqual(n, 12)
    })

    add(`fsCleanFolderCore: should follow the sep of a path object without dirname when comparing names`, () => {
        let a = memFs(['Report.TXT', 'y'])
        assert.deepStrictEqual(fsCleanFolderCore('C:\\d\\e', { fs: a.fs, path: { ...path.win32, dirname: undefined }, keeps: ['report.txt'] }), { success: 'done: C:\\d\\e' })
        assert.deepStrictEqual(a.dels, ['y'])
        if (process.platform !== 'darwin') {
            let b = memFs(['Report.TXT', 'y'])
            assert.deepStrictEqual(fsCleanFolderCore('/d/e', { fs: b.fs, path: { ...path.posix, dirname: undefined }, keeps: ['report.txt', 'y.'] }), { success: 'done: /d/e' })
            assert.deepStrictEqual(b.dels, ['Report.TXT', 'y'])
        }
    })

    add(`fsCleanFolderCore: should follow the platform when the path object has dirname but no sep`, () => {
        let desc = Object.getOwnPropertyDescriptor(process, 'platform')
        let go = (platform, keeps, win = platform === 'win32', full = false) => {
            let m = memFs(['Report.TXT', 'y'])
            let pm = win ? path.win32 : path.posix
            Object.defineProperty(process, 'platform', { ...desc, value: platform })
            try {
                return [fsCleanFolderCore(win ? 'C:\\d\\e' : '/d/e', { fs: m.fs, path: full ? pm : { join: pm.join, dirname: pm.dirname }, keeps }), m.dels]
            }
            finally {
                Object.defineProperty(process, 'platform', desc)
            }
        }
        assert.deepStrictEqual(go('win32', ['report.txt']), [{ success: 'done: C:\\d\\e' }, ['y']])
        assert.deepStrictEqual(go('win32', ['*.txt']), [{ error: MSG_WIN }, []])
        assert.deepStrictEqual(go('linux', ['report.txt']), [{ success: 'done: /d/e' }, ['Report.TXT', 'y']])
        assert.deepStrictEqual(go('linux', ['*.txt']), [{ success: 'done: /d/e' }, ['Report.TXT', 'y']])
        //有sep者依其sep, 不看執行平台
        assert.deepStrictEqual(go('linux', ['*.txt'], true, true), [{ error: MSG_WIN }, []])
        assert.deepStrictEqual(go('win32', ['*.txt'], false, true), [{ success: 'done: /d/e' }, ['Report.TXT', 'y']])
    })

    add(`fsCleanFolderCore: should also ignore the composition form of the names on macOS`, () => {
        let desc = Object.getOwnPropertyDescriptor(process, 'platform')
        let go = (platform, keeps) => {
            let m = memFs(['Cafe\u0301', 'caf\u00e9', 'cafe'])
            Object.defineProperty(process, 'platform', { ...desc, value: platform })
            try {
                assert.deepStrictEqual(fsCleanFolderCore('/d/e', { fs: m.fs, path: path.posix, keeps }), { success: 'done: /d/e' })
            }
            finally {
                Object.defineProperty(process, 'platform', desc)
            }
            return m.dels
        }
        assert.deepStrictEqual([go('darwin', ['CAF\u00c9']), go('linux', ['CAF\u00c9']), go('linux', ['caf\u00e9'])], [['cafe'], ['Cafe\u0301', 'caf\u00e9', 'cafe'], ['Cafe\u0301', 'cafe']])
    })

    add(`fsCleanFolderCore: should not query the state of a kept entry nor list its content`, ({ dir }) => {
        let d = mk(dir())
        let seen = []
        let rec = (m) => (fp, ...a) => {
            seen.push(path.relative(d, fp).split(path.sep)[0])
            return fs[m](fp, ...a)
        }
        let f = { ...fs, lstatSync: rec('lstatSync'), statSync: rec('statSync'), readdirSync: rec('readdirSync') }
        assert.deepStrictEqual(fsCleanFolderCore(d, { fs: f, path, keeps: ['logs'] }), { success: 'done: ' + d })
        assert.deepStrictEqual([seen.includes('logs'), seen.includes('old')], [false, true])
    })

    return cases
}


export default casesOf
