import assert from 'assert/strict'
import nodeFs from 'fs'
import fsCopyFile from '../src/fsCopyFile.mjs'
import fsCopyFolder from '../src/fsCopyFolder.mjs'


//路徑寫法之檢查先於任何opt.fs之呼叫(fsCopyFile、fsCopyFolder之JSDoc): 寫法無效者不呼叫opt.fs之任何函數即回傳error
//  以每個函數皆只記錄之替身判定: 內建fs之全部函數(含promises之下者)都換掉, 故日後改用別的函數亦看得到
//  對照: 寫法有效者會呼叫, 證明替身確實接到(否則次數0沒有意義)


//recAll, 內建fs之每個函數皆只記錄名稱後拋ENOENT之替身(不碰磁碟)
let recAll = () => {
    let calls = []
    let wrap = (o, pre) => {
        let r = {}
        for (let k of Object.keys(o)) {
            if (typeof o[k] === 'function') {
                r[k] = () => {
                    calls.push(pre + k)
                    throw Object.assign(new Error('stub'), { code: 'ENOENT' })
                }
            }
        }
        return r
    }
    let fs = wrap(nodeFs, '')
    fs.constants = nodeFs.constants
    fs.promises = wrap(nodeFs.promises, 'promises.')
    return { fs, calls }
}


let win = process.platform === 'win32'
let EMPTY = 'must be a non-empty string'

//COMMON, 兩參數皆拒收之寫法: [說明, 值]
let COMMON = [
    ['undefined', undefined], ['null', null], ['數字', 5], ['物件', {}], ['陣列', ['a']], ['布林', true],
    ['空字串', ''], ['含NUL', 'a\u0000b'],
]

//FILE_ONLY, 只有fsCopyFile拒收者: 以分隔字元結尾、根、最末段為'.'或'..'
let FILE_ONLY = ['a/', 'a\\', '/', '\\', '.', '..', 'a/.', 'a/..', 'C:\\', 'C:', '\\\\srv\\share', '//srv/share/', '\\\\.\\C:']

//TAR_WIN, 只於Windows拒收之目標名稱
let TAR_WIN = ['a.', 'a ', 'NUL', 'con', 'COM1', 'd./a.txt', 'd /a.txt', 'nul/a.txt', 'a<b.txt', 'a|b/c.txt', 'ab:c/d.txt', 'a\u0001b.txt']

//TAR_ALL, 各平台皆拒收之目標名稱: 含孤立代理碼元
let TAR_ALL = ['a\ud800b.txt', 'd\udc00/a.txt']


describe('fsCopyFile, fsCopyFolder check how a path is written before calling opt.fs', function() {

    let funs = { fsCopyFile, fsCopyFolder }

    for (let name of Object.keys(funs)) {
        for (let useSync of [true, false]) {

            //run, 執行一次並回報{ r, calls }
            let run = async (src, tar) => {
                let rec = recAll()
                let r = await funs[name](src, tar, { useSync, fs: rec.fs })
                return { r, calls: rec.calls }
            }

            it(`${name} useSync:${useSync} does not call opt.fs for an invalid path`, async function() {
                let rows = []
                for (let [lab, v] of COMMON) {
                    rows.push([`fpSrc ${lab}`, v, 'b', 'fpSrc'])
                    rows.push([`fpTar ${lab}`, 'a', v, 'fpTar'])
                }
                if (name === 'fsCopyFile') {
                    for (let v of FILE_ONLY) {
                        rows.push([`fpSrc ${v}`, v, 'b', 'fpSrc'])
                        rows.push([`fpTar ${v}`, 'a', v, 'fpTar'])
                    }
                }
                for (let v of [...TAR_ALL, ...(win ? TAR_WIN : [])]) {
                    rows.push([`fpTar ${JSON.stringify(v)}`, 'a', v, 'fpTar'])
                }
                for (let [lab, src, tar, key] of rows) {
                    let { r, calls } = await run(src, tar)
                    assert.deepEqual(calls, [], lab)
                    assert.deepEqual(Object.keys(r), ['error'], lab)
                    assert.equal(typeof r.error, 'string', lab)
                    assert.ok(r.error.startsWith(`invalid ${key}: `), `${lab}: ${r.error}`)
                }
                assert.ok(rows.length >= COMMON.length * 2 + TAR_ALL.length)
                assert.equal((await run('', 'b')).r.error, `invalid fpSrc: ${EMPTY}`)
            })

            it(`${name} useSync:${useSync} calls opt.fs for a valid path`, async function() {
                let { r, calls } = await run('a', 'b')
                assert.ok(calls.length > 0)
                assert.equal(r.success, undefined)
            })

            if (!win) {
                it(`${name} useSync:${useSync} accepts names that only Windows refuses`, async function() {
                    for (let v of TAR_WIN) {
                        let { calls } = await run('a', v)
                        assert.ok(calls.length > 0, JSON.stringify(v))
                    }
                })
            }

        }
    }

})
