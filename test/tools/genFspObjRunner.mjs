//genFspObjRunner.mjs: 於子行程封鎖全部Node內建模組並拿掉全域process與Buffer後, 才載入src之genFspObj與fs*Core執行(由genFspObj.test.mjs起)
//  驗genFspObj及其相依閉包不匯入Node內建模組, 亦不取用Node特有之全域變數(打包至瀏覽器之環境)
//  用法: node genFspObjRunner.mjs <案名>; 結果以一行'@@R@@'開頭之JSON寫至stdout(同runChildCase之約定)
import { registerHooks, isBuiltin } from 'module'
import { runCores } from './genFspObjCores.mjs'


let caseName = process.argv[2]
let write = process.stdout.write.bind(process.stdout)


//封鎖Node內建模組: 其後載入之模組凡匯入內建模組者即拋錯
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (isBuiltin(specifier)) {
            throw new Error(`BLOCKED ${specifier}`)
        }
        return nextResolve(specifier, context)
    },
})


//拿掉全域process與Buffer, 載入與執行期皆沒有
delete globalThis.process
delete globalThis.Buffer


let imp = async (name) => (await import(`../../src/${name}.mjs`)).default


let cases = {

    //封鎖確實生效(不成立者其餘案例之結果無意義)
    blocked: async () => {
        let msg = ''
        try {
            await import('fs')
        }
        catch (err) {
            msg = err.message
        }
        return [typeof process, typeof Buffer, msg]
    },

    //未給或無效之files: 訊息同Node(沒有process, 以及有能給出內建模組之process, 皆不改變結果)
    invalid: async () => {
        let genFspObj = await imp('genFspObj')
        let msgOf = (...args) => {
            try {
                genFspObj(...args)
                return 'ok'
            }
            catch (err) {
                return err.message
            }
        }
        let rs = []
        for (let p of [undefined, { getBuiltinModule: () => ({}) }]) {
            if (p) {
                globalThis.process = p
            }
            rs.push([msgOf(), msgOf(undefined), msgOf(null), msgOf(0), msgOf('a.txt'), msgOf(false), msgOf({}), msgOf({ length: 0 }), msgOf([])])
        }
        delete globalThis.process
        return rs
    },

    //全部fs*Core
    cores: () => runCores(imp),

    //列舉、判定與讀取
    files: async () => {
        let genFspObj = await imp('genFspObj')
        let { fs, path } = genFspObj([
            { path: 'data/a.txt', file: new Blob(['abc中文']) },
            { path: 'data/sub/b.txt', file: new Blob(['b']) },
            { path: 'data/empty', type: 'folder' },
        ])
        return {
            tree: (await imp('fsTreeFolderCore'))('data', { fs, path }).map((v) => [v.path, v.isFolder]),
            isFile: (await imp('fsIsFileCore'))('data/a.txt', { fs }),
            isFolder: (await imp('fsIsFolderCore'))('data/empty', { fs }),
            overlap: (await imp('fsIsPathOverlapCore'))(['data', 'data/sub'], { fs, path }),
            text: await fs.promises.readFile('data/a.txt', 'utf8'),
            bytes: [...await fs.promises.readFile('data/sub/b.txt')],
            blob: (await fs.openAsBlob('data/a.txt')).size,
            missing: await fs.promises.readFile('data/nope').catch((err) => err.code),
        }
    },

}


let r = await cases[caseName]()
write(`@@R@@${JSON.stringify(r)}\n`)
