import path from 'path'
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import genPm from './genPm.mjs'
import debounce from './debounce.mjs'
import ltdtDiffByKey from './ltdtDiffByKey.mjs'
import fsWatchFile from './fsWatchFile.mjs'
import getTrace from './getTrace.mjs'
import getDiag from './getDiag.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import { chkRecordFolder, readRecord, writeRecord } from './_fsRecord.mjs'
import fsPathAbs from './_fsPathAbs.mjs'


/**
 * 後端nodejs偵測指定資料夾下之檔案變化，分來源與偵測端
 *
 * Windows上，fdSrc與fdTar之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面同步拋出Error，訊息為'invalid <參數名>: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid <參數名>: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid <參數名>: must not contain a lone surrogate'
 *
 * fdSrc與fdTar之相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，其後各次讀寫紀錄之位置不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsTaskCp.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fdSrc 輸入來源端更新紀錄之資料夾路徑字串
 * @param {String} fdTar 輸入偵測端已紀錄之資料夾路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，供buildTar所建立之偵測端使用，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'recv'時為收到來源端紀錄檔之變更(含kind為檔案監看事件種類'add'、'change'或'unlink'，隨後排入300ms之debounce)，'run'時為debounce到期而開始偵測，'skip'時為來源端無紀錄(紀錄檔不存在或內容為空物件)而不偵測(含reason為'no src')，'fail'時為紀錄檔讀寫失敗而即將通報(含fun為'readKp'或'writeKp'；讀取失敗者不偵測、不派發change，寫入失敗者不通知record)，'emit'時為即將派發change事件(含add、del、diff、same為kpCmp各類件數)，'settle'時為change之pm已settle而即將據以處理(含ok為任務是否成功)，'record'時為任務成功後偵測端紀錄檔已更新，'clear'時為已呼叫偵測端之clear；clear後不再通知；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響偵測，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入診斷是否於console輸出遮罩後之細節，須為true才生效，建立時讀一次，用於偵測端內部監看(buildTar內部之fsWatchFile，轉傳)之停止監看錯誤之記錄與其監聽器拋錯之通報，以及本函數自身派發set、remove、change事件時之監聽器拋錯通報(同一快照)，預設false(只輸出安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數，格式為(label, safe, detail)=>{}，須為函數才生效，建立時讀一次(同一快照)，給予時偵測端內部監看之停止監看錯誤之記錄與監聽器拋錯之通報、本函數自身派發set、remove、change事件時之監聽器拋錯通報(無error監聽者時)皆只交給它而不寫console，預設null
 * @returns {Object} 回傳物件，包含buildSrc與buildTar函數，buildSrc回傳監聽事件物件ev, 可使用ev.set進行紀錄變更，buildTar回傳監聽事件物件，可監聽change事件，並使用接收事件資訊msg內的pm做為回傳執行成功與否狀態。兩事件物件皆為事件物件為原生EventEmitter(eventemitter3)。本模組以evEmit派發：change為回覆型，監聽器同步拋錯時中止該次派發之其後監聽器；監聽器同步拋錯或回傳之原生Promise被reject(如async監聽器)時先reject該次msg.pm(視為執行失敗、不更新紀錄檔)再通報；其餘事件為通知型(某監聽器出錯，其後者照呼叫)。皆不使行程崩潰、不成unhandledRejection，每個拋出值以error事件回報{ fun: 'listener', name, msg, args }，無error監聽者則console.error輸出安全摘要，路徑參數須為非空字串且不含NUL字元，無效時同步拋出Error(訊息如'invalid <參數名>: must be a non-empty string'，不帶輸入值，與路徑不存在分開)。紀錄檔之讀寫失敗一律回報不靜默(R-FS-RECORD-01)：fdSrc或fdTar無法建立或使用為資料夾(如該路徑或其上層已是檔案、讀不到狀態)、或其內fpHash.json讀不到狀態或已存在而不是檔案者，建立時同步拋出Error('fsTaskCp: fdSrc can not be created or used as a folder'或fdTar者)，原因之錯誤碼設於code(該路徑或其上層為檔案者ENOTDIR、fpHash.json之位置為資料夾者EISDIR、讀不到者為該系統錯誤碼)；兩端之set、get、remove、readKp、writeKp遇紀錄檔讀取失敗(不存在除外，視為無紀錄)同步拋出Error('failed to read task record')，紀錄檔內容不是JSON物件(含空檔、陣列、null)拋出Error('invalid task record: must be a JSON object')，寫入失敗拋出Error('failed to write task record')，writeKp之kp不是一般物件拋出Error('invalid kp: must be an object')，訊息皆不帶路徑與原錯誤之訊息，原錯誤為系統錯誤者其代碼設於code(如ENOTDIR、EISDIR、EPERM)；set、remove失敗時不派發set、remove事件。偵測端於偵測時讀取失敗不派發change，於任務成功後寫入失敗不更新紀錄(下次偵測再列出同一批)，兩者皆以error事件回報{ fun: 'readKp'或'writeKp', msg: 上述Error }，無error監聽者時經診斷輸出(同opt.logDetail、opt.funLog之快照，預設以console.error輸出固定詞彙與安全摘要)。偵測端之clear為停止偵測函數：呼叫後不再派發change與error事件，已排入debounce或進行中之偵測亦然；已派發之change其pm於clear之後才settle者不更新紀錄檔(再次偵測時會再列出同一批)。紀錄檔以原子寫入(暫存檔再更名)更新，讀取端不會讀到寫一半之內容；紀錄之鍵表為無原型物件，鍵為'__proto__'、'constructor'、含'.'者皆照字面儲存與取得，readKp回傳及change之kpSrc、kpTar亦為無原型物件(無hasOwnProperty等繼承方法，請用Object.prototype.hasOwnProperty.call或Object.keys)
 * @example
 * //need test in nodejs
 *
 * import fsDeleteFile from './src/fsDeleteFile.mjs'
 * import fsCreateFolder from './src/fsCreateFolder.mjs'
 * import fsDeleteFolder from './src/fsDeleteFolder.mjs'
 * import fsTaskCp from './src/fsTaskCp.mjs'
 *
 * let test = async () => {
 *     return new Promise((resolve, reject) => {
 *         let msSrc = []
 *         let msTar = []
 *
 *         let fp = './_taskcp'
 *         fsDeleteFolder(fp) //預先清除fsTaskCp持久化數據資料夾
 *
 *         let fpc = './_taskcpSrc'
 *         fsDeleteFolder(fpc) //預先清除fsTaskCp持久化數據資料夾
 *
 *         let fpt = './_taskcpTar'
 *         fsDeleteFolder(fpt) //預先清除fsTaskCp持久化數據資料夾
 *
 *         let otk = fsTaskCp(fpc, fpt)
 *
 *         let otkSrc = otk.buildSrc()
 *         otkSrc.on('set', (msg) => {
 *             console.log(`src send task...`, msg)
 *             msSrc.push({ type: 'src-send', msg: JSON.stringify(msg) })
 *         })
 *         otkSrc.on('remove', (msg) => {
 *             console.log(`src send task...`, msg)
 *             msSrc.push({ type: 'src-send', msg: JSON.stringify(msg) })
 *         })
 *
 *         let otkTar = otk.buildTar()
 *         otkTar.on('change', (msg) => {
 *             // console.log('otkTar change', msg)
 *
 *             //接收任務
 *             console.log(`tar recv task...`, msg.kpCmp)
 *             msTar.push({ type: 'tar-recv', msg: JSON.stringify(msg.kpCmp) })
 *
 *             setTimeout(() => {
 *                 console.log(`tar deal task done`)
 *                 msTar.push({ type: 'tar-done', msg: JSON.stringify(msg.kpCmp) })
 *                 msg.pm.resolve()
 *             }, 1000)
 *
 *         })
 *
 *         setTimeout(() => {
 *             fsCreateFolder(fp)
 *         }, 1)
 *
 *         setTimeout(() => {
 *             fs.writeFileSync(`${fp}/abc.txt`, 'abc', 'utf8')
 *             otkSrc.set('abc.txt', 'hash_a1')
 *         }, 3000)
 *
 *         setTimeout(() => {
 *             fs.writeFileSync(`${fp}/abc.txt`, 'mnop', 'utf8')
 *             otkSrc.set('abc.txt', 'hash_a2')
 *             fs.writeFileSync(`${fp}/def.txt`, 'def', 'utf8')
 *             otkSrc.set('def.txt', 'hash_b1')
 *         }, 6000)
 *
 *         setTimeout(() => {
 *             fsDeleteFile(`${fp}/abc.txt`)
 *             otkSrc.remove('abc.txt')
 *         }, 9000)
 *
 *         setTimeout(() => {
 *             otkTar.clear()
 *         }, 12000)
 *
 *         setTimeout(() => {
 *             fsDeleteFolder(fp)
 *             fsDeleteFolder(fpc)
 *             fsDeleteFolder(fpt)
 *             let ms = {
 *                 msSrc,
 *                 msTar,
 *             }
 *             console.log('ms', ms)
 *             resolve(ms)
 *         }, 15000)
 *
 *     })
 * }
 * await test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * // src send task... { type: 'set', fp: 'abc.txt', hash: 'hash_a1' }
 * // tar recv task... {
 * //   del: [],
 * //   add: [ { fp: 'abc.txt', hash: 'hash_a1' } ],
 * //   same: [],
 * //   diff: []
 * // }
 * // tar deal task done
 * // src send task... { type: 'set', fp: 'abc.txt', hash: 'hash_a2' }
 * // src send task... { type: 'set', fp: 'def.txt', hash: 'hash_b1' }
 * // tar recv task... {
 * //   del: [],
 * //   add: [ { fp: 'def.txt', hash: 'hash_b1' } ],
 * //   same: [],
 * //   diff: [ { fp: 'abc.txt', hash: 'hash_a2' } ]
 * // }
 * // src send task... { type: 'remove', fp: 'abc.txt' }
 * // tar deal task done
 * // tar recv task... {
 * //   del: [ { fp: 'abc.txt', hash: 'hash_a2' } ],
 * //   add: [],
 * //   same: [ { fp: 'def.txt', hash: 'hash_b1' } ],
 * //   diff: []
 * // }
 * // tar deal task done
 * // ms {
 * //   msSrc: [
 * //     {
 * //       type: 'src-send',
 * //       msg: '{"type":"set","fp":"abc.txt","hash":"hash_a1"}'
 * //     },
 * //     {
 * //       type: 'src-send',
 * //       msg: '{"type":"set","fp":"abc.txt","hash":"hash_a2"}'
 * //     },
 * //     {
 * //       type: 'src-send',
 * //       msg: '{"type":"set","fp":"def.txt","hash":"hash_b1"}'
 * //     },
 * //     { type: 'src-send', msg: '{"type":"remove","fp":"abc.txt"}' }
 * //   ],
 * //   msTar: [
 * //     {
 * //       type: 'tar-recv',
 * //       msg: '{"del":[],"add":[{"fp":"abc.txt","hash":"hash_a1"}],"same":[],"diff":[]}'
 * //     },
 * //     {
 * //       type: 'tar-done',
 * //       msg: '{"del":[],"add":[{"fp":"abc.txt","hash":"hash_a1"}],"same":[],"diff":[]}'
 * //     },
 * //     {
 * //       type: 'tar-recv',
 * //       msg: '{"del":[],"add":[{"fp":"def.txt","hash":"hash_b1"}],"same":[],"diff":[{"fp":"abc.txt","hash":"hash_a2"}]}'
 * //     },
 * //     {
 * //       type: 'tar-done',
 * //       msg: '{"del":[],"add":[{"fp":"def.txt","hash":"hash_b1"}],"same":[],"diff":[{"fp":"abc.txt","hash":"hash_a2"}]}'
 * //     },
 * //     {
 * //       type: 'tar-recv',
 * //       msg: '{"del":[{"fp":"abc.txt","hash":"hash_a2"}],"add":[],"same":[{"fp":"def.txt","hash":"hash_b1"}],"diff":[]}'
 * //     },
 * //     {
 * //       type: 'tar-done',
 * //       msg: '{"del":[{"fp":"abc.txt","hash":"hash_a2"}],"add":[],"same":[{"fp":"def.txt","hash":"hash_b1"}],"diff":[]}'
 * //     }
 * //   ]
 * // }
 *
 */
function fsTaskCp(fdSrc, fdTar, opt = {}) {

    //check, 路徑須為非空字串(無效與不存在分開判定, 不走到fs, 不回顯輸入值; R-FS-INVALID-PATH-01), 不得含Windows上其他程式無法開啟或刪除之名稱(兩者不存在時皆會建立; R-FS-WINNAME-01)
    let msgPath = chkFsPath(fdSrc, 'fdSrc') || chkFsPath(fdTar, 'fdTar') || chkFsWinName(fdSrc, 'fdSrc', {}, true) || chkFsWinName(fdTar, 'fdTar', {}, true)
    if (msgPath) {
        throw new Error(msgPath)
    }

    //fdSrc, fdTar, 於呼叫當時定案為絕對路徑(R-FS-CWD-01): 讀寫紀錄與監看皆在其後
    fdSrc = fsPathAbs(fdSrc, path)
    fdTar = fsPathAbs(fdTar, path)

    //optDiag, 診斷之兩鍵(opt.logDetail須===true、opt.funLog須為函數, 其餘視為未給; 建立時讀一次), 轉傳給偵測端內部之fsWatchFile
    let optDiag = pickDiagOpt(opt)

    //chkFolder, 紀錄資料夾無法建立或使用時同步拋錯(R-FS-RECORD-01, 同fsTask之opt.fdStorage): 否則紀錄讀寫皆失敗而各項照列成功
    let chkFolder = (fd, name) => {
        chkRecordFolder(fd, ['fpHash.json'], `fsTaskCp: ${name} can not be created or used as a folder`)
    }
    chkFolder(fdSrc, 'fdSrc')
    chkFolder(fdTar, 'fdTar')

    //fpHashSrc, fpHashTar
    let fpHashSrc = `${fdSrc}/fpHash.json`
    let fpHashTar = `${fdTar}/fpHash.json`

    //_readKpOb, 讀取失敗(不存在除外)與內容非JSON物件皆拋出固定訊息之Error(R-FS-RECORD-01); 回傳無原型物件(鍵__proto__為一般鍵)
    let _readKpOb = (fpHash) => {
        return readRecord(fpHash, 'task record')
    }

    //_writeKpOb, 原子寫入, 失敗拋出固定訊息之Error(R-FS-RECORD-01)
    let _writeKpOb = (fpHash, kp) => {
        writeRecord(fpHash, kp, 'task record')
    }

    //_getOb, 只取自有鍵(鍵不經lodash get之路徑解析, 'a.b'、'constructor'等照字面)
    let _getOb = (fpHash, fp) => {

        //_readKpOb
        let kpOb = _readKpOb(fpHash)

        //r
        let k = String(fp)
        let r = Object.prototype.hasOwnProperty.call(kpOb, k) ? kpOb[k] : ''

        return r
    }

    //_setOb
    let _setOb = (fpHash, fp, hash) => {

        //_readKpOb
        let kpOb = _readKpOb(fpHash)
        // console.log('kpOb', kpOb)

        //save, 無原型物件: 鍵__proto__以一般鍵寫入
        kpOb[String(fp)] = hash

        //_writeKpOb
        _writeKpOb(fpHash, kpOb)

    }

    //_removeOb
    let _removeOb = (fpHash, fp) => {

        //_readKpOb
        let kpOb = _readKpOb(fpHash)
        // console.log('kpOb', kpOb)

        //delete
        let k = String(fp)
        if (Object.prototype.hasOwnProperty.call(kpOb, k)) {
            delete kpOb[k]
        }

        //_writeKpOb
        _writeKpOb(fpHash, kpOb)

    }

    let readKpObSrc = () => {
        return _readKpOb(fpHashSrc)
    }
    let writeKpObSrc = (kp) => {
        return _writeKpOb(fpHashSrc, kp)
    }
    let getObSrc = (fp) => {
        return _getOb(fpHashSrc, fp)
    }
    let setObSrc = (fp, hash) => {
        return _setOb(fpHashSrc, fp, hash)
    }
    let removeObSrc = (fp) => {
        return _removeOb(fpHashSrc, fp)
    }

    let readKpObTar = () => {
        return _readKpOb(fpHashTar)
    }
    let writeKpObTar = (kp) => {
        return _writeKpOb(fpHashTar, kp)
    }
    let getObTar = (fp) => {
        return _getOb(fpHashTar, fp)
    }
    let setObTar = (fp, hash) => {
        return _setOb(fpHashTar, fp, hash)
    }
    let removeObTar = (fp) => {
        return _removeOb(fpHashTar, fp)
    }

    let cvKpToLtdt = (kp) => {
        let ltdt = []
        if (kp === null || kp === undefined) { //紀錄檔內容為null時(j2o得null)視為無紀錄, 同原each對null不迭代
            return ltdt
        }
        for (let k of Object.keys(kp)) { //以自有鍵迭代, 檔案路徑鍵為length時不得被lodash each當成陣列樣物件而依索引迭代(R-OBJ-ITER-01)
            ltdt.push({ fp: k, hash: kp[k] })
        }
        return ltdt
    }

    //buildSrc
    let buildSrc = () => {
        //紀錄檔案變更至fpHashSrc, 供buildTar偵測驅動使用

        //ev
        let ev = evem() //set/remove於呼叫端同步派發(不帶pm), 監聽器出錯不得回拋至set/remove而中斷紀錄流程, 故派發處以evEmit攔截

        //_set
        let _set = (fp, hash) => {
            setObSrc(fp, hash)
            evEmit(ev, 'set', [{ type: 'set', fp, hash }], { tag: 'fsTaskCp', ...optDiag }) //監聽器出錯不得回拋至set而中斷紀錄流程; 其通報經同一快照之opt.logDetail、opt.funLog(排程第621項①)
        }

        //_remove
        let _remove = (fp) => {
            removeObSrc(fp)
            evEmit(ev, 'remove', [{ type: 'remove', fp }], { tag: 'fsTaskCp', ...optDiag }) //同上
        }

        //save
        ev.set = _set
        ev.get = getObSrc
        ev.remove = _remove
        ev.readKp = readKpObSrc
        ev.writeKp = writeKpObSrc

        return ev
    }

    //buildTar
    let buildTar = () => {
        //讀取對方紀錄fpHashSrc, 讀取自己備份紀錄fpHashTar, 偵測差異後emit觸發事件使用

        //ev
        let ev = evem() //事件於watcher回呼內派發(change並帶pm), 監聽器出錯不得殺行程, 故派發處以evEmit攔截並先reject pm

        //dbc
        let dbc = debounce(300)

        //trace, 觀察回調(opt.onTrace), 未給時為null; 偵測端clear後設為null不再通知
        let trace = getTrace(opt)

        //cleared, 是否已clear: 去除抖動中與進行中之一輪不再通報、派發與寫紀錄(寫紀錄會重建已被使用端刪除之紀錄資料夾); 觀察回調可能於其內呼叫clear, 故於其後才判定
        let cleared = false

        //report, 紀錄檔讀寫失敗之通報(R-FS-RECORD-01): 有error監聽者以error事件交出{ fun, msg }(fun為'readKp'或'writeKp', msg為固定訊息之Error), 無監聽者經getDiag(同一快照之opt.logDetail、opt.funLog)輸出, 二擇一不重複; 通報本身不拋錯
        let report = (fun, err) => {
            if (trace) {
                trace('fail', { fun })
            }
            if (cleared) {
                return
            }
            try {
                if (ev.listenerCount('error') > 0) {
                    evEmit(ev, 'error', [{ fun, msg: err }], { tag: 'fsTaskCp', ...optDiag })
                    return
                }
                let diag = getDiag(optDiag)
                diag(`[wsemi fsTaskCp] can not ${fun === 'readKp' ? 'read' : 'write'} task record`, diag.brief(err), () => ({ err }), 'error')
            }
            catch (err2) {}
        }

        //core, 回傳pmm(外部任務執行狀態), 派發前已clear則回傳'cleared', 來源無紀錄則回傳'no src', 紀錄檔讀取失敗則回傳'read failed'(已通報, 不派發change); 原碼另建一個永不settle之外層pm回傳, 無人await故無害但為死碼, 已移除
        let core = async (msg) => {
            // console.log('core', msg)

            //kpSrc, kpTar, 讀取失敗即通報且不派發(否則以空紀錄比對而各項照列為新增)
            let kpSrc = null
            let kpTar = null
            try {
                kpSrc = readKpObSrc()
                kpTar = readKpObTar()
            }
            catch (err) {
                report('readKp', err)
                return 'read failed'
            }

            //check
            if (Object.keys(kpSrc).length === 0) {
                //來源無紀錄檔案或紀錄為空物件, 故不偵測
                if (trace) {
                    trace('skip', { reason: 'no src' })
                }
                return 'no src'
            }

            //ltdtSrc, ltdtTar
            let ltdtSrc = cvKpToLtdt(kpSrc)
            let ltdtTar = cvKpToLtdt(kpTar)
            // console.log('kpSrc', kpSrc)
            // console.log('kpTar', kpTar)

            //ltdtDiffByKey
            let r = ltdtDiffByKey(ltdtTar, ltdtSrc, 'fp', { withInfor: false })
            // console.log('ltdtDiffByKey', r)

            //pmm, 供外部提供任務執行狀態
            let pmm = genPm()
            pmm
                .then((res) => {
                    // console.log('執行任務成功, 更新紀錄檔案', kpSrc)
                    if (trace) {
                        trace('settle', { ok: true })
                    }
                    if (cleared) {
                        return
                    }
                    try {
                        writeKpObTar(kpSrc)
                    }
                    catch (err) {
                        report('writeKp', err) //紀錄寫不出即通報(下次偵測會再列出同一批)
                        return
                    }
                    if (trace) {
                        trace('record', {})
                    }
                })
                .catch(() => {
                    //執行任務失敗, 不更新紀錄檔
                    if (trace) {
                        trace('settle', { ok: false })
                    }
                })

            //trace, 於派發前通知(監聽器同步拋錯時仍已通知)
            if (trace) {
                trace('emit', { add: r.add.length, del: r.del.length, diff: r.diff.length, same: r.same.length })
            }

            //check
            if (cleared) {
                return 'cleared'
            }

            //emit, 於watcher回呼內派發且帶pm, 監聽器同步拋錯時須先reject該pm再通報, 否則呼叫端之流程懸置
            evEmit(ev, 'change', [{ kpSrc, kpTar, kpCmp: r, pm: pmm }], {
                tag: 'fsTaskCp',
                ...optDiag, //監聽器拋錯之通報經同一快照之opt.logDetail、opt.funLog(排程第621項①)
                funSettle: (err) => {
                    pmm.reject(err)
                },
            })

            return pmm
        }

        //evFile
        let evFile = fsWatchFile(fpHashSrc, optDiag) //轉傳opt.logDetail、opt.funLog(停止監看錯誤之記錄與其監聽器拋錯之通報)
        evFile.on('change', (msg) => {
            // console.log(msg.type, getFileName(msg.fp))

            //trace, kind為檔案監看事件種類(add、change、unlink)
            if (trace) {
                trace('recv', { kind: msg.type })
            }

            dbc(() => {
                if (trace) {
                    trace('run', {})
                }
                if (cleared) {
                    return
                }
                core(msg)
                    .catch(() => {})
            })

        })

        //save
        ev.set = setObTar
        ev.get = getObTar
        ev.remove = removeObTar
        ev.readKp = readKpObTar
        ev.writeKp = writeKpObTar
        ev.clear = () => {
            cleared = true
            evFile.clear()
            if (trace) {
                trace('clear', {})
                trace = null //釋放後不再通知
            }
        }

        return ev
    }

    //r
    let r = {
        buildSrc,
        buildTar,
    }

    return r
}


export default fsTaskCp
