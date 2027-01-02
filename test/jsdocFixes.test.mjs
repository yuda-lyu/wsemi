import assert from 'assert'
import fs from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import fsCreateFile from '../src/fsCreateFile.mjs'
import fsCreateFileCore from '../src/fsCreateFileCore.mjs'
import chkPath from '../src/chkPath.mjs'
import fsDeleteFileSafeCore from '../src/fsDeleteFileSafeCore.mjs'
import getErrorMessage from '../src/getErrorMessage.mjs'
import ispm from '../src/ispm.mjs'
import pm2resolve from '../src/pm2resolve.mjs'
import pmRetry from '../src/pmRetry.mjs'
import waitFun from '../src/waitFun.mjs'


//規格: 排程第492項第1批(盤點報告〈建議之處理批次〉批6, 文件修正不改行為); dspec〈輸入參數之檢測機制〉§8 V23(JSDoc須寫明種類與處置)
//  JSDoc之型別錯字Unit8Array、參數名/回傳型別/說明與程式不符者, 以本檔鎖定(JSDoc為文字, 以讀src檔斷言)


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdSrc = join(__dirname, '..', 'src')

let readSrc = (name) => fs.readFileSync(join(fdSrc, `${name}.mjs`), 'utf8')

//getDoc, 取第一個JSDoc區塊(第一個/**至*/)
let getDoc = (name) => {
    let c = readSrc(name)
    let i = c.indexOf('/**')
    let j = c.indexOf('*/', i)
    return c.slice(i, j)
}

//getSigNames, 取函數簽名之參數名(依序), 不含預設值; 函數為名稱同檔名之function
let getSigNames = (name) => {
    let c = readSrc(name)
    let m = new RegExp(`function\\s+${name}\\s*\\(`).exec(c)
    assert.ok(m, `no function ${name}`)
    let i = m.index + m[0].length
    let depth = 1
    let j = i
    for (; j < c.length && depth > 0; j++) {
        let ch = c[j]
        if (ch === '(' || ch === '[' || ch === '{') {
            depth++
        }
        else if (ch === ')' || ch === ']' || ch === '}') {
            depth--
        }
    }
    let s = c.slice(i, j - 1)
    let names = []
    let d = 0
    let cur = ''
    for (let ch of s) {
        if (ch === '(' || ch === '[' || ch === '{') {
            d++
        }
        else if (ch === ')' || ch === ']' || ch === '}') {
            d--
        }
        if (ch === ',' && d === 0) {
            names.push(cur)
            cur = ''
        }
        else {
            cur += ch
        }
    }
    names.push(cur)
    return names.map((x) => x.split('=')[0].trim()).filter((x) => x !== '')
}

//getDocParamsAll, 取JSDoc之全部@param名稱(含巢狀, 如opt.xxx)
let getDocParamsAll = (name) => {
    let d = getDoc(name)
    let names = []
    for (let m of d.matchAll(/@param\s+\{[^}]*\}\s+\[?([A-Za-z_$][\w$.]*)/g)) {
        names.push(m[1])
    }
    return names
}

//getDocParams, 取JSDoc之頂層@param名稱(依序、去重), 巢狀名稱(如opt.xxx、data.binarys)取其根名稱
let getDocParams = (name) => {
    let names = []
    for (let n of getDocParamsAll(name)) {
        let root = n.split('.')[0]
        if (!names.includes(root)) {
            names.push(root)
        }
    }
    return names
}


describe(`JSDoc文字修正(排程第492項第1批, 不改行為)`, function() {

    describe(`型別錯字Unit8Array(應為Uint8Array)`, function() {

        it(`should not contain the misspelled type Unit8Array in any src file`, function() {
            let bad = []
            for (let f of fs.readdirSync(fdSrc)) {
                if (!f.endsWith('.mjs')) {
                    continue
                }
                if (readSrc(f.slice(0, -4)).indexOf('Unit8Array') >= 0) {
                    bad.push(f)
                }
            }
            assert.strict.deepStrictEqual(bad, [])
        })

        //[函數, 該JSDoc應含之正確寫法]
        let fixed = [
            ['ab2u8arr', '@returns {Uint8Array|Object}'],
            ['bs2u8arr', '@returns {Uint8Array|Object}'],
            ['getBufferSize', '@param {Uint8Array|Buffer} buf'],
            ['obj2stru8arr', '各Uint8Array數據'],
            ['stru8arr2obj', '@param {Array} data.binarys 輸入Uint8Array陣列'],
            ['u8arr2bs', '@param {Uint8Array} u8a'],
            ['u8arr2blob', '@param {Uint8Array} u8a'],
        ]
        for (let [name, s] of fixed) {
            it(`${name}: the JSDoc should state Uint8Array`, function() {
                assert.ok(getDoc(name).indexOf(s) >= 0, s)
            })
        }

    })

    describe(`@param名稱須與函數簽名一致(參數名不符之處)`, function() {

        //前13個為任務書所列之函數與本批改動之函數; 後7個為Uint8Array錯字所在之函數(外審terra #16 指出bs2u8arr之bs、obj2stru8arr之data與簽名不符)
        let names = ['domCancelEvent', 'domCompareText', 'domFinds', 'domElementsFromPoint', 'domDropFiles', 'fsCreateFile', 'fsCreateFileCore', 'fsTreeFolderWithHash', 'fsTreeFolderWithHashCore', 'treeToFilepath', 'objSortByKeys', 'arr2dt', 'pseudoRandomIntsNdpRange', 'ab2u8arr', 'bs2u8arr', 'getBufferSize', 'obj2stru8arr', 'stru8arr2obj', 'u8arr2bs', 'u8arr2blob']
        for (let name of names) {
            it(`${name}: the top-level @param names should equal the signature names`, function() {
                assert.strict.deepStrictEqual(getDocParams(name), getSigNames(name))
            })
        }

    })

    describe(`@param名稱須與函數簽名一致(全庫斷言, ws492j: 由20個函數擴至src全部對外函數)`, function() {

        //getDocOf, 取緊接於函數宣告之前之JSDoc區塊(第一個JSDoc區塊可能屬輔助函數, 如execCli之buildValidator)
        let getDocOf = (name) => {
            let c = readSrc(name)
            let m = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(c)
            if (!m) {
                return null
            }
            let before = c.slice(0, m.index)
            let j = before.lastIndexOf('*/')
            let i = before.lastIndexOf('\n/**', j) //JSDoc區塊之起點須在行首(範例文字內之'//***@'等不算)
            if (j < 0 || i < 0 || before.slice(j + 2).trim() !== '') {
                return null
            }
            return before.slice(i + 1, j)
        }

        let rootsOf = (d) => {
            let names = []
            for (let m of d.matchAll(/@param\s+\{[^}]*\}\s+\[?([A-Za-z_$][\w$.]*)/g)) {
                let root = m[1].split('.')[0]
                if (!names.includes(root)) {
                    names.push(root)
                }
            }
            return names
        }

        //以arguments讀取之不定參數函數: 簽名無具名參數, JSDoc以arguments為名
        let variadic = ['arrAdd', 'arrMulti', 'arrProduct', 'bodyLog']

        let all = fs.readdirSync(fdSrc).filter((f) => f.endsWith('.mjs') && f[0] !== '_' && f !== 'index.mjs').map((f) => f.slice(0, -4)).sort()

        it(`should cover every public function file of src (guard against an empty list)`, function() {
            assert.ok(all.length > 400, String(all.length))
        })

        it(`every public function whose name equals the file name: the top-level @param names (of the JSDoc right above the declaration) equal the signature names`, function() {
            let bad = []
            let checked = 0
            for (let name of all) {
                let d = getDocOf(name)
                if (d === null) {
                    continue //非「名稱同檔名之function」或其前無JSDoc者(如以const匯出之物件)不在本斷言範圍
                }
                checked++
                let sig = getSigNames(name)
                let doc = rootsOf(d)
                if (variadic.includes(name)) {
                    //簽名無具名參數: JSDoc以arguments為名, 可另帶opt(以最後一個一般物件參數辨識, 如arrAdd)
                    if (sig.length !== 0 || (doc.join() !== 'arguments' && doc.join() !== 'arguments,opt')) {
                        bad.push(`${name}: sig [${sig}] doc [${doc}]`)
                    }
                    continue
                }
                if (sig.join() !== doc.join()) {
                    bad.push(`${name}: sig [${sig}] doc [${doc}]`)
                }
            }
            assert.ok(checked > 400, `checked ${checked}`)
            assert.strict.deepStrictEqual(bad, [])
        })

    })

    describe(`逐項`, function() {

        it(`domCancelEvent: the event parameter is e and its type is Event`, function() {
            let d = getDoc('domCancelEvent')
            assert.ok(d.indexOf('@param {Event} e ') >= 0)
            assert.ok(d.indexOf('HTMLEvent') < 0)
            assert.ok(d.indexOf('@param {HTMLEvent} event') < 0)
        })

        it(`domCompareText: the display mode key is opt.format (the code reads format), not opt.fmt`, function() {
            let d = getDoc('domCompareText')
            assert.ok(d.indexOf('opt.format') >= 0)
            assert.ok(d.indexOf('opt.fmt') < 0)
            //程式讀取之鍵名與JSDoc一致
            assert.ok(readSrc('domCompareText').indexOf(`get(opt, 'format')`) >= 0)
        })

        it(`domFinds: returns a NodeList (document.querySelectorAll), not an Array`, function() {
            let d = getDoc('domFinds')
            assert.ok(d.indexOf('@returns {NodeList|Array}') >= 0) //ws492e: 無效輸入時回空陣列[](查詢類), 有效時為NodeList
            assert.ok(d.indexOf('@returns {Array}') < 0)
            assert.ok(readSrc('domFinds').indexOf('document.querySelectorAll') >= 0)
        })

        it(`domElementsFromPoint: clientY is the y coordinate of the viewport`, function() {
            let d = getDoc('domElementsFromPoint')
            let line = d.split('\n').find((l) => l.indexOf('@param {Number|String} clientY') >= 0) //ws492e: 型別改為Number|String(有效數字, 數字字串亦可)
            assert.ok(line, 'no clientY line')
            assert.ok(line.indexOf('y座標') >= 0, line)
            assert.ok(line.indexOf('x座標') < 0, line)
            //clientX維持x座標
            let lineX = d.split('\n').find((l) => l.indexOf('@param {Number|String} clientX') >= 0)
            assert.ok(lineX.indexOf('x座標') >= 0)
        })

        for (let name of ['fsTreeFolderWithHash', 'fsTreeFolderWithHashCore']) {
            it(`${name}: opt.forFolder is whether to compute the hash for folders (not for files)`, function() {
                let d = getDoc(name)
                let line = d.split('\n').find((l) => l.indexOf('opt.forFolder') >= 0)
                assert.ok(line, 'no forFolder line')
                assert.ok(line.indexOf('針對資料夾計算HASH值') >= 0, line)
                assert.ok(line.indexOf('針對檔案') < 0, line)
                //forFile仍為檔案
                let lineFile = d.split('\n').find((l) => l.indexOf('opt.forFile') >= 0)
                assert.ok(lineFile.indexOf('針對檔案計算HASH值') >= 0)
            })
        }

        for (let name of ['fsCreateFile', 'fsCreateFileCore']) {
            it(`${name}: opt is an object only (a string such as an encoding is not accepted as opt)`, function() {
                let d = getDoc(name)
                let line = d.split('\n').find((l) => /@param \{[^}]*\} \[opt=\{\}\]/.test(l))
                assert.ok(line, 'no opt line')
                assert.ok(line.indexOf('Object|String') < 0, line)
                assert.ok(line.indexOf('或是編碼字串') < 0, line)
                assert.ok(line.indexOf('@param {Object} [opt={}]') >= 0, line)
                assert.ok(getDocParamsAll(name).includes('opt.encoding'))
            })
        }

        describe(`fsCreateFile: 實際行為與JSDoc一致(真檔案於test/_tmp/jsdocFixes/)`, function() {

            let fd = join(__dirname, '_tmp', 'jsdocFixes')

            before(function() {
                fs.rmSync(fd, { recursive: true, force: true })
                fs.mkdirSync(fd, { recursive: true })
            })

            after(function() {
                fs.rmSync(fd, { recursive: true, force: true })
            })

            it(`a string opt (an encoding shorthand) is not used: the data is written as utf8`, function() {
                let fp = join(fd, 'str-opt.txt')
                let r = fsCreateFile(fp, '€', 'latin1')
                assert.ok(typeof r.success === 'string', JSON.stringify(r))
                assert.strict.deepStrictEqual([...fs.readFileSync(fp)], [0xE2, 0x82, 0xAC]) //utf8之€; 若採latin1則為單一位元組0x3F
            })

            it(`an object opt.encoding is used`, function() {
                let fp = join(fd, 'obj-opt.txt')
                let r = fsCreateFile(fp, 'é', { encoding: 'latin1' })
                assert.ok(typeof r.success === 'string', JSON.stringify(r))
                assert.strict.deepStrictEqual([...fs.readFileSync(fp)], [0xE9])
            })

            it(`opt.mode and opt.flag are not passed to writeFileSync, and the JSDoc does not mention them (ws492j: removed from the JSDoc, formerly marked 'not implemented')`, function() {
                let fp = join(fd, 'mode-flag.txt')
                let captured = null
                let wrapped = {
                    ...fs,
                    writeFileSync: (p, d, o) => {
                        captured = o
                        return fs.writeFileSync(p, d, o)
                    },
                }
                let r = fsCreateFileCore(fp, 'x', { fs: wrapped, mode: 0o600, flag: 'a' })
                assert.ok(typeof r.success === 'string', JSON.stringify(r))
                assert.strict.deepStrictEqual(captured, { encoding: 'utf8', flag: 'wx' }) //opt.mode、opt.flag不傳; flag恆為內部之排他建立'wx'(c774, JSDoc @returns)
                for (let name of ['fsCreateFile', 'fsCreateFileCore']) {
                    let d = getDoc(name)
                    for (let k of ['opt.mode', 'opt.flag', '目前未實作']) {
                        assert.ok(d.indexOf(k) < 0, `${name} ${k}`)
                    }
                }
            })

        })

        it(`domDropFiles: @returns describes the evem emitter (on/emit), the events dropIn, dropOut, getFiles, error and that off() removes the DOM listeners`, function() {
            let d = getDoc('domDropFiles')
            let i = d.indexOf('@returns')
            let line = d.slice(i, d.indexOf('\n', i))
            for (let s of ['dropIn', 'dropOut', 'getFiles', 'error', 'on', 'off', 'cb']) {
                assert.ok(line.indexOf(s) >= 0, s)
            }
            //修前寫「包含emit與off事件」, 而off為函數、不是事件, 且emit為EventEmitter之方法
            assert.ok(line.indexOf('包含emit與off事件') < 0, line)
            assert.ok(line.indexOf('移除') >= 0, line)
            //外審terra #12: off呼叫前已排定之100ms判定仍會派發dropOut, 故不得寫「不再觸發事件」
            assert.ok(line.indexOf('不再觸發事件') < 0, line)
            assert.ok(line.indexOf('呼叫前已排定之100ms判定與讀取中者，其對ev之派發維持原行為') >= 0, line)
            //程式: ev.off = off(覆寫EventEmitter.off, 無事件名參數)
            assert.ok(readSrc('domDropFiles').indexOf('ev.off = off') >= 0)
        })

        it(`domDropFiles: the JSDoc states the getFiles payload, the two ways of reading (file:// and its four conditions), the failure contract and the limitations (第1493項)`, function() {
            let d = getDoc('domDropFiles')
            assert.ok(d.indexOf('三個條件') < 0)
            for (let s of [
                '{ ev, files, filesTree, entries, cb }', '{ type, path, name, entry, handle, file }', `以'/'開頭`, 'file://', 'isSecureContext為true', 'getAsFileSystemHandle', '不派發getFiles', '自行離場一次',
                '四個條件缺一即走項目讀法', '頁面之來源不是不透明來源', '非安全環境與不透明來源(如file://頁面內之沙箱iframe)不呼叫getAsFileSystemHandle',
                '最外層檔案讀不到時不算失敗, 改用dataTransfer.files內對應之File', '恰一者有值',
                '拖入內容含資料夾時為error, 只拖檔案則正常', '瀏覽器會略過部分檔名(如*.lnk、*.url、desktop.ini、含~之短檔名)而不報錯', '改用http(s)頁面', '目錄連結由瀏覽器略過', '不檢查其內容可否讀取', '判別類型請用副檔名',
            ]) {
                assert.ok(d.indexOf(s) >= 0, s)
            }
        })

        it(`domCompareText: opt is spread into Diff2Html after outputFormat (so an opt.outputFormat overrides what format gives), and the JSDoc says so (terra #15)`, function() {
            let c = readSrc('domCompareText')
            assert.ok(c.indexOf('outputFormat,\n        ...opt,') >= 0 || c.indexOf('outputFormat,\r\n        ...opt,') >= 0)
            assert.ok(getDoc('domCompareText').indexOf('outputFormat若有給則覆蓋由format換算之值') >= 0)
        })

    })

    describe(`說明所寫之行為`, function() {

        //mkThen, 只有then之物件或函數與其then被呼叫之次數
        let mkThen = (o) => {
            let n = 0
            o.then = (ok) => {
                n++
                ok('T')
            }
            return [o, () => n]
        }

        it(`getErrorMessage: an input with no information gives '' or the JSON of an empty object or array`, function() {
            let vs = [undefined, null, '', NaN, new Error(''), { message: '' }, {}, Object.create(null), []]
            assert.strict.deepStrictEqual(vs.map((v) => getErrorMessage(v)), ['', '', '', '', '', '', '{}', '{}', '[]'])
            assert.ok(getDoc('getErrorMessage').indexOf(`沒有內容之一般物件與陣列回傳其JSON('{}'、'[]')而非空字串`) >= 0)
        })

        it(`waitFun: a timeoutMs not greater than timeInterval leaves the first call only`, async function() {
            for (let [timeInterval, timeoutMs] of [[1000, 20], [20, 20], [undefined, 20]]) {
                let n = 0
                let r = await waitFun(() => {
                    n++
                    return n >= 2
                }, { timeInterval, timeoutMs }).then(() => 'resolve', (err) => err)
                assert.strict.deepStrictEqual([n, r], [1, 'exceeded timeoutMs'])
            }
            assert.ok(getDoc('waitFun').indexOf('不大於opt.timeInterval(預設1000)者') >= 0)
        })

        it(`ispm and pm2resolve: an object that only has then is not a Promise and its then is not called; a function with then is`, async function() {
            let [a, na] = mkThen({})
            assert.strict.deepStrictEqual([ispm(a), na()], [false, 0])
            let r1 = await pm2resolve(() => a)()
            assert.ok(r1.state === 'success' && r1.msg === a && na() === 0)
            let r2 = await pm2resolve(async () => await a)()
            assert.strict.deepStrictEqual([r2, na()], [{ state: 'success', msg: 'T' }, 1])
            let [b, nb] = mkThen({})
            assert.strict.deepStrictEqual([await pm2resolve(async () => b)(), nb()], [{ state: 'success', msg: 'T' }, 1])
            let [f, nf] = mkThen(() => 1)
            assert.strict.deepStrictEqual([ispm(f), nf()], [true, 0])
            assert.strict.deepStrictEqual([await pm2resolve(() => f)(), nf()], [{ state: 'success', msg: 'T' }, 1])
            assert.ok(getDoc('ispm').indexOf('兩者皆不呼叫其then') >= 0)
            assert.ok(getDoc('pm2resolve').indexOf('不呼叫其then(即不執行)') >= 0)
        })

        it(`chkPath: an absolute path is checked with the names of the folders above, so check what the caller gave`, function() {
            let opt = { file: true, winName: true, platform: 'win32' }
            assert.strict.strictEqual(chkPath('out/a.txt', 'fp', opt), '')
            assert.strict.strictEqual(chkPath('/my dir./out/a.txt', 'fp', opt), 'invalid fp: must not contain a name that is reserved on Windows or ends with a dot or space')
            assert.ok(getDoc('chkPath').indexOf('檢測對象為使用端所給之原字串') >= 0)
        })

        it(`functions that wait synchronously before a retry: the JSDoc tells how to retry without blocking, and that works`, async function() {
            for (let n of ['fsCopyFileSafe', 'fsCopyFolderSafe', 'fsDeleteFileSafe', 'fsDeleteFolderSafe', 'fsRenameFileSafe', 'fsRenameFolderSafe', 'fsWriteBufferAtomic', 'fsWriteTextAtomic']) {
                for (let f of [n, `${n}Core`]) {
                    let l = getDoc(f).split('\n').find((v) => v.indexOf('[opt.retries=3]') >= 0)
                    assert.ok(l.indexOf('主執行緒不可阻塞者(如伺服器、視窗程式)給0，並以pmRetry重試') >= 0, f)
                }
            }
            //以注入之fs: 前兩次占用, 第三次成功; retries為0者每次呼叫只試一次
            let n = 0
            let fsx = {
                ...fs,
                lstatSync: () => {
                    if (n >= 3) { //已刪除者不存在(刪除後確認, R-FS-SAFE-01規則20)
                        throw Object.assign(new Error('gone'), { code: 'ENOENT' })
                    }
                    return { isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false }
                },
                unlinkSync: () => {
                    n++
                    if (n < 3) {
                        throw Object.assign(new Error('busy'), { code: 'EBUSY' })
                    }
                },
            }
            let ns = []
            let r = await pmRetry(() => {
                let v = fsDeleteFileSafeCore('./test/_tmp/jsdocFixes-none.txt', { fs: fsx, retries: 0 })
                ns.push(n)
                return v
            }, { maxAttempts: 4, delayMs: 1, shouldRetry: (v) => v.status === 'rejected' || v.value.error !== undefined })
            assert.strict.deepStrictEqual([ns, r.error, r.success !== undefined], [[1, 2, 3], undefined, true])
        })

    })

})
