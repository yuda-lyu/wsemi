import path from 'path'
import fs from 'fs'
import ot from 'dayjs'
import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import map from 'lodash-es/map.js'
import join from 'lodash-es/join.js'
import trim from 'lodash-es/trim.js'
import isestr from './isestr.mjs'
import isbol from './isbol.mjs'
import isobj from './isobj.mjs'
import isarr from './isarr.mjs'
import cstr from './cstr.mjs'
import now2str from './now2str.mjs'
import sep from './sep.mjs'
import strleft from './strleft.mjs'
import strright from './strright.mjs'
import strdelleft from './strdelleft.mjs'
import strdelright from './strdelright.mjs'
import fsIsFolder from './fsIsFolder.mjs'
import fsCreateFolder from './fsCreateFolder.mjs'
import chkFsPath from './_chkFsPath.mjs'
import chkFsWinName from './_chkFsWinName.mjs'
import getDiag from './getDiag.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import fsPathAbs from './_fsPathAbs.mjs'


/**
 * 後端顯示與紀錄log訊息
 *
 * log函數之本務為以console.log顯示並寫入log檔；本函數自身之診斷(寫入log檔失敗、呼叫端位置無法解碼、useLoc=true而無法解析呼叫堆疊)經getDiag(opt)之出口(R-DIAG-01規則14、20)：
 * 預設以console.error只輸出固定詞彙之label('[wsemi fsSrlog] can not save log'、'[wsemi fsSrlog] can not decode the caller location'、'[wsemi fsSrlog] can not parse stackLines')與安全摘要{ errType, errCode }(不輸出錯誤本體、路徑與堆疊行)；
 * opt.logDetail為true時改輸出遮罩後之細節；opt.funLog為函數時只交給它而不寫console；opt於建立時取快照
 *
 * Windows上，opt.fdLog之路徑不得含以點或半形空白結尾之名稱，亦不得有不帶副檔名之保留裝置名(NUL、CON、PRN、AUX、COM1等)：其他程式無法開啟或刪除此類項目，故只依字面同步拋出Error，訊息為'invalid opt.fdLog: must not contain a name that is reserved on Windows or ends with a dot or space'，不建立亦不寫入任何項目；con.txt等帶副檔名者可用。任一段含控制字元或<>:"|?*者亦依字面拒收(磁碟代號、UNC之伺服器名與分享名、\\?\前綴與本機具名管道除外)，訊息為'invalid opt.fdLog: must not contain a parent folder name with control characters or <>:"|?*'。其他平台不受此限。各平台皆拒收含孤立代理碼元之路徑(系統會以取代字元存檔，不同之路徑可落在同一檔)，訊息為'invalid opt.fdLog: must not contain a lone surrogate'
 *
 * opt.fdLog之相對路徑以呼叫當時之工作目錄為準：呼叫後才切換工作目錄(process.chdir)者，其後寫入之位置不變。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsSrlog.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.fdSys=path.resolve()] 輸入工作路徑字串，若useLocRela=true時取代用，預設path.resolve()
 * @param {String} [opt.fdLog='./syslog'] 輸入儲存log檔案之資料夾位置字串，須為非空字串且不含NUL字元；未給(undefined、null)取預設；決定寫入目標之鍵，給了而無效即同步拋出Error，不改用預設：非原始字串(含包裝String、Buffer)或讀取拋錯為'invalid opt.fdLog: must be a non-empty string'，空字串同，含NUL字元為'invalid opt.fdLog: must not contain a NUL character'(不帶輸入值)；讀此鍵故opt本身給了而非一般物件(陣列、類別實例、函數、字串等)或不可讀(已撤銷之Proxy)時同步拋出Error('invalid opt: must be a readable object')；皆先於讀取其他鍵與建立資料夾，預設'./syslog'
 * @param {String} [opt.dlm='ꓹ'] 輸入分隔log參數字串，預設'ꓹ'
 * @param {Boolean} [opt.useTime=true] 輸入是否給予紀錄時間布林值，預設true
 * @param {Boolean} [opt.useLoc=true] 輸入是否紀錄觸發程式碼位置布林值，預設true
 * @param {Boolean} [opt.useLocRela=true] 輸入當useLoc=true時，是否紀錄觸發程式碼位置改用相對工作路徑之位置布林值，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入本函數自身之診斷是否於console輸出遮罩後之細節，須為true才生效，同getDiag，建立時取快照，預設false(只輸出安全摘要)
 * @param {Function} [opt.funLog=null] 輸入本函數自身之診斷輸出函數，格式為(label, safe, detail)=>{}，給予時診斷只交給它而不寫console(log函數本身之console.log顯示不受影響)，同getDiag，預設null
 * @returns {Function} 回傳log函數，比照console.log使用，寫入log檔失敗(如參數含循環參照、資料夾無法寫入)時經診斷出口記錄不外拋；useLoc=true而呼叫堆疊中無呼叫端之file:位置(如以setTimeout(srlog, 0, ...)直接排程呼叫)時，log函數同步拋出Error物件(can not parse stackLines)，呼叫端須自行try或改設useLoc=false
 * @example
 * need test in nodejs.
 *
 * let opt = {
 *     useTime: false,
 * }
 * let srlog = fsSrlog(opt)
 * srlog('abc', 123, 4.56, { xyz: ['a', 'bc', true, { xy: 'z' }] })
 *
 */
function fsSrlog(opt = {}) {

    //fdLog, 決定寫入目標(log檔所在資料夾)之鍵, 為dspec K3之例外(主控裁定, 第784項; R-OPT-WRITE-TARGET-01): 未給(undefined、null)取預設'./syslog', 給了而無效(非原始字串、空字串、含NUL、讀取拋錯)即同步拋錯(V19, 不帶輸入值), 不改用預設; opt本身給了而非一般物件或不可讀亦拋錯(rd.strict, dspec §4 V4丙); 先於讀取其他鍵(opt本身之判定先於lodash get之讀取)與建立資料夾
    let rd = getOptReader('wsemi fsSrlog', opt, { keys: ['fdLog'] })
    let fdLog = rd.strict('fdLog', './syslog', (v) => typeof v === 'string', 'a non-empty string')
    let msgFdLog = chkFsPath(fdLog, 'opt.fdLog') || chkFsWinName(fdLog, 'opt.fdLog', {}, true) //空字串、含NUL(R-FS-INVALID-PATH-01之訊息), 含Windows上其他程式無法開啟或刪除之名稱(R-FS-WINNAME-01)
    if (msgFdLog !== null) {
        throw new Error(msgFdLog)
    }

    //fdLog, 於呼叫當時定案為絕對路徑(R-FS-CWD-01): 回傳之函數於其後每次呼叫才寫檔
    fdLog = fsPathAbs(fdLog, path)

    //fdSys
    let fdSys = get(opt, 'fdSys', '')
    if (!isestr(fdSys)) {
        fdSys = path.resolve()
        fdSys = fdSys.replaceAll('\\', '/')
    }
    // console.log('fdSys', fdSys)

    //fdLog之資料夾
    if (!fsIsFolder(fdLog)) {
        fsCreateFolder(fdLog)
    }

    //dlm
    let dlm = get(opt, 'dlm', '')
    if (!isestr(dlm)) {
        dlm = 'ꓹ' //用特殊符號取代逗號, 供切分資料之需求
    }

    //useTime
    let useTime = get(opt, 'useTime', null)
    if (!isbol(useTime)) {
        useTime = true
    }

    //useLoc
    let useLoc = get(opt, 'useLoc', null)
    if (!isbol(useLoc)) {
        useLoc = true
    }

    //useLocRela
    let useLocRela = get(opt, 'useLocRela', null)
    if (!isbol(useLocRela)) {
        useLocRela = true
    }

    //diag, 本函數自身之診斷出口(opt.logDetail、opt.funLog, 建立時取快照; 錯誤本體、路徑與堆疊行不原樣console輸出, R-DIAG-01規則14、20; 永不拋錯)
    let diag = getDiag(opt)

    //gneFp
    let gneFp = () => {
        let cdday = ot().format('YYYY-MM-DD')
        let fp = `${fdLog}/${cdday}.log`
        return fp
    }

    async function core(time, loc, ...args) {

        //fp
        let fp = gneFp()

        //cargs
        let cargs = map(args, (v) => {
            let t = ''
            if (isobj(v) || isarr(v)) {
                t = JSON.stringify(v)
            }
            else if (isbol(v)) {
                t = v ? 'true' : 'false'
            }
            else {
                t = cstr(v)
            }
            return t
        })

        //appendFileSync
        let c = ''
        if (useTime) {
            c = `[${time}]\n`
            fs.appendFileSync(fp, c, 'utf8')
        }
        if (useLoc) {
            c = `[${loc}]\n`
            fs.appendFileSync(fp, c, 'utf8')
        }
        if (true) {
            c = `${join(cargs, `${dlm} `)}\n\n`
            fs.appendFileSync(fp, c, 'utf8')
        }

    }

    function srlog(...args) {
        // console.log(...args)

        //time
        let time = ''
        if (useTime) {
            time = now2str()
        }

        //locInfor, locInforRela
        let locInfor = ''
        let locInforRela = ''
        let stackLines = []
        if (useLoc) {

            //e
            let e = new Error()

            //stackLines
            stackLines = sep(e.stack, '\n')
            // console.log('stackLines', stackLines)

            //locInfor
            each(stackLines, (s) => {

                //trim
                s = trim(s)

                //check
                if (s.indexOf(`file:`) < 0) { //沒有file資訊則跳出
                    return true //跳出換下一個
                }
                if (s.indexOf('fsSrlog.mjs') >= 0) { //為srlog則跳出
                    return true //跳出換下一個
                }

                //ss, 依照空白切分
                let ss = sep(s, ' ')

                //尋找file:
                each(ss, (v) => {
                    if (v.indexOf('file:') >= 0) {
                        locInfor = v
                        return false //跳出
                    }
                })

                //check
                if (isestr(locInfor)) {
                    return false //跳出
                }

            })

            //清理locInfor, locInforRela
            if (isestr(locInfor)) {

                //locInfor
                if (strleft(locInfor, 1) === '(') {
                    locInfor = strdelleft(locInfor, 1)
                }
                if (strright(locInfor, 1) === ')') {
                    locInfor = strdelright(locInfor, 1)
                }
                try {
                    locInfor = decodeURIComponent(locInfor)
                }
                catch (err) {
                    diag('[wsemi fsSrlog] can not decode the caller location', diag.brief(err), () => err, 'error') //解碼失敗時照用原字串
                }

                // console.log('locInfor', locInfor, locInfor.length)
                // console.log('fdSys', fdSys, fdSys.length)

                //locInforRela
                locInforRela = locInfor
                locInforRela = strdelleft(locInforRela, path.sep === '\\' ? 8 : 7) //去除「file:///」; 非Windows者末一「/」為絕對路徑之根, 須保留才能對上工作路徑
                // console.log('locInforRela(strdelleft)', locInforRela)
                locInforRela = locInforRela.replace(fdSys, '')
                // console.log('locInforRela(replace)', locInforRela)

            }
            else {
                let lines = stackLines
                diag('[wsemi fsSrlog] can not parse stackLines', undefined, () => ({ stackLines: lines }), 'error') //堆疊行含本機路徑, 只在logDetail或funLog時以遮罩後細節交出
                throw new Error(`can not parse stackLines`)
            }
            // console.log('locInfor', locInfor)
            // console.log('locInforRela', locInforRela)

        }

        //ags
        let ags = []
        if (useTime) {
            ags = [
                ...ags,
                `[${time}]`
            ]
        }
        let loc = ''
        if (useLoc) {
            loc = locInfor
            if (useLocRela) {
                loc = locInforRela
            }
            ags = [
                ...ags,
                `[${loc}]`
            ]
        }
        if (true) {
            ags = [
                ...ags,
                ...args
            ]
        }

        //show log
        console.log(...ags)

        //save log, core為async且無人持有其Promise: 參數含循環參照(JSON.stringify拋錯)或寫檔失敗時即成unhandledRejection(未掛處理器之行程崩潰), 改經診斷出口記錄(diag永不拋錯; 預設只出label與{ errType, errCode }, 不帶路徑)
        core(time, loc, ...args)
            .catch((err) => {
                diag('[wsemi fsSrlog] can not save log', diag.brief(err), () => err, 'error')
            })

    }

    return srlog
}


export default fsSrlog
