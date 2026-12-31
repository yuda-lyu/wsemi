import fs from 'fs'
import path from 'path'
import isfun from './isfun.mjs'
import isarr from './isarr.mjs'
import getOptReader from './_getOptReaderBase.mjs'
import execOptRead, { execOptChk } from './_execOptRead.mjs'
import execCli from './execCli.mjs'
import execCliFailDetail from './execCliFailDetail.mjs'
import makeLineEmitter from './_makeLineEmitter.mjs'
import callUser from './_callUser.mjs'
import fsErrMsg from './_fsErrMsg.mjs'
import { isProtectedFilePath } from './_fsLink.mjs'
import { readLength } from './_arrayLength.mjs'
import { EXEC_REASON, failFields } from './_execFailReason.mjs'


//isStr, 非空原始字串(傳給spawn與檔案路徑者只收原始字串, 不收String包裝物件)
function isStr(v) {
    return typeof v === 'string' && v !== ''
}


//failResult, 失敗物件之單一出處: fields為機器可判讀欄位{ failReason, errorCode? }, 詞彙與組法同execCli(R-EXEC-REASON-01)
function failResult(message, fields) {
    return { status: 'error', message, ...fields }
}


//readInput, 讀取並判型呼叫端輸入, 一次讀取成快照; 輸入不可讀(getter拋錯、已撤銷之Proxy等)時直接拋出, 由呼叫端承接
function readInput(opt) {

    //opt, 以getOptReader讀(dspec V4、R-EXEC-OWNOPT-01): 只讀一般物件之自有屬性、每鍵只取一次, 繼承鍵(如被汙染之Object.prototype)不洩入; 非一般物件(陣列、類別實例等)視為未給(其後script檢查會回報缺漏)
    //  opt本身不可讀(已撤銷之Proxy等)經execOptChk拋出; 各鍵經execOptRead讀, 其getter拋錯者(不可讀)拋出; 皆由execCliJsonFile以固定訊息之失敗物件回報(同修前); debug、funLog除外, 取rd.debug、rd.funLog(不可讀者視為未給, 同execCli)
    let rd = getOptReader('wsemi execCliJsonFile', opt)
    execOptChk(rd)
    let rk = (key) => execOptRead(rd, key)

    //script, outputPath, 必須參數
    let script = rk('script')
    let outputPath = rk('outputPath')
    let missing = ''
    if (!isStr(script)) {
        missing = 'script'
    }
    else if (!isStr(outputPath)) {
        missing = 'outputPath'
    }

    //args, 非陣列視為[]; 取快照(逐項讀取); 陣列Proxy謊報length者(R-ARRAY-LENGTH-01, 展開照length走訪)標記argsBad而不展開
    let args = rk('args')
    let argsBad = false
    if (!isarr(args)) {
        args = []
    }
    else if (Array.isArray(args) && readLength(args) === null) {
        argsBad = true
        args = []
    }
    else {
        args = [...args]
    }

    //exe, 非預期輸入改用'node'
    let exe = rk('exe')
    if (!isStr(exe)) {
        exe = 'node'
    }

    //onProgress, progressPrefix, onTrace
    let onProgress = rk('onProgress')
    if (!isfun(onProgress)) {
        onProgress = null
    }
    let prefix = rk('progressPrefix')
    if (typeof prefix !== 'string') {
        prefix = ''
    }
    let onTrace = rk('onTrace')
    if (!isfun(onTrace)) {
        onTrace = null
    }

    //execCli之選項, 值原樣交execCli判型(非預期輸入由其改用預設); 不轉交failOnTruncated(本函數之結果來自結果檔而非stdout, stdout被丟棄與否不影響結果, 其餘之execCli選項亦同: input、maxBuffer、onStdout、onStderr、keepFailOutput不收)
    let optCli = {
        timeoutMs: rk('timeoutMs'),
        cwd: rk('cwd'),
        maxRetries: rk('maxRetries'),
        retryDelayMs: rk('retryDelayMs'),
        env: rk('env'),
        validate: rk('validate'),
        stopRetryIf: rk('stopRetryIf'),
        beforeRetry: rk('beforeRetry'),
        debug: rd.debug,
        funLog: rd.funLog,
    }

    return { missing, script, outputPath, args, argsBad, exe, onProgress, prefix, onTrace, optCli }
}


/**
 * 以子進程執行CLI腳本，結果由子進程寫入JSON檔，執行完成後讀回解析，並可逐行接收子進程之進度輸出
 *
 * 為execCli家族成員(建於execCli之上，沿用其逾時、進程樹清理、重試與其接縫、輸出驗證、環境變數env、診斷警告)，適用於結果不走stdout之情形：子進程之stdout常混有進度訊息與第三方套件雜訊，由stdout切出JSON並不可靠，故約定由腳本將結果JSON寫至指定檔案；進度與重試歷程仍可經onProgress逐行取得。子進程另帶來進程隔離之好處：會啟動瀏覽器之腳本卡死時可被逾時樹殺，不拖住主進程
 *
 * 約定：腳本以[script, ...args, outputPath]之順序接收命令列參數(outputPath恆為最後一個，原樣傳入)，且須於結束前將結果以JSON寫入outputPath；outputPath為相對路徑時，子進程與本函數皆以opt.cwd(未給則為本進程工作目錄)為基準解析，故讀回之檔案即子進程寫入之檔案。結果檔以utf8讀取，檔首之BOM(U+FEFF)於解析前移除恰一個(同fsReadJson)
 *
 * 失敗以結構化物件回報而不reject，呼叫端可在允許個別失敗之迴圈內逐筆處理：子進程失敗(未啟動、逾時、非零離開碼、重試用盡)回傳{ status: 'error', message, failReason }，message為execCli之error字串附上execCliFailDetail之摘要(嘗試次數與stderr前段，超長補刪節號)；成功離開後結果檔不存在、無法讀取或非有效JSON回傳{ status: 'error', message: 'JSON parse failed: ...' }(冒號後為固定詞彙，不含路徑與檔案內容片段：結果檔不存在或無法讀取為'operation failed (code <錯誤碼>)'，內容非有效JSON為'invalid output file: must be a valid JSON text')；opt及其選項值不可讀(getter拋錯、已撤銷之Proxy等；opt.debug、opt.funLog除外，視為未給而照常執行)時回傳{ status: 'error', message: 'invalid opt: must be a readable object' }(固定訊息，不含呼叫端所拋出之文字與錯誤碼，同execCli)。成功時回傳JSON.parse之結果原樣(不包裝)，故腳本自行寫入之內容若含status鍵，呼叫端須自行與失敗物件區分
 *
 * 轉交execCli之選項：timeoutMs、cwd、maxRetries、retryDelayMs、env、validate、stopRetryIf、beforeRetry、debug、funLog、onTrace(語意皆同execCli；每次嘗試之成敗含validate皆由execCli於子進程結束時判定，結果檔於全部嘗試結束且成功後才讀取，各次重試之間不清除outputPath)；execCli之input、maxBuffer、keepFailOutput、failOnTruncated、onStdout、onStderr不收(給了視為未給；子進程輸出之逐行接收用onProgress；本函數之結果取自結果檔而非stdout，stdout因maxBuffer被丟棄不影響結果，故不轉交failOnTruncated)。必須參數(opt.script與opt.outputPath)缺漏或非非空原始字串時reject Error('invalid opt.script: must be a non-empty string')或Error('invalid opt.outputPath: must be a non-empty string')，opt.outputPath以'/'或'\'結尾、為根、磁碟根、UNC分享根、\\.\或\\?\起首而不含磁碟代號之裝置路徑(含具名管道)、最末段為'.'或'..'者(R-FS-PROTECTED-01，只依字面，兩種分隔字元之解讀取聯集)不查狀態即reject Error('invalid opt.outputPath: must be a file path')，此時皆不啟動子進程；其餘opt鍵之非預期輸入視為未給，改用預設。執行前不清除outputPath，若子進程離開碼為0卻未寫入，將讀到該路徑上原有內容，請於每次執行使用新路徑或由腳本確保寫入
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execCliJsonFile.test.mjs Github}
 * @memberOf wsemi
 * @param {Object} opt 輸入設定物件，必須給定，只讀自有屬性且每鍵只取一次(繼承而來之鍵，如被汙染之Object.prototype上之同名屬性，一律不採用)，非一般物件(陣列、類別實例等)視為未給(其後必須參數缺漏而reject)；已撤銷之Proxy等不可讀之opt不屬此列，回傳{ status: 'error', message: 'invalid opt: must be a readable object' }(見上段，不reject)
 * @param {String} opt.script 輸入腳本路徑非空原始字串(傳給exe之第1個參數)，必須給定
 * @param {String} opt.outputPath 輸入結果JSON檔路徑非空原始字串(傳給腳本之最後1個參數，由腳本寫入、本函數讀回)，必須給定
 * @param {Array} [opt.args=[]] 輸入夾在script與outputPath之間之參數陣列，非陣列視為未給，陣列Proxy之length非合法陣列長度或小於其自有可列舉索引鍵所示時回{ status: 'error', message: 'invalid opt.args: must be a readable array' }而不啟動，預設[]
 * @param {String} [opt.exe='node'] 輸入執行檔非空原始字串，非預期輸入視為未給，預設'node'
 * @param {Number} [opt.timeoutMs] 輸入每次嘗試之逾時毫秒正整數，同execCli.timeoutMs(預設120000)
 * @param {String} [opt.cwd] 輸入子進程工作目錄，同execCli.cwd(預設為本進程工作目錄)
 * @param {Number} [opt.maxRetries=0] 輸入失敗後最大重試次數非負整數，同execCli.maxRetries，預設0
 * @param {Number} [opt.retryDelayMs] 輸入重試間隔毫秒正整數，同execCli.retryDelayMs(預設5000，實際間隔為其乘以重試次數且上限15000)
 * @param {Object} [opt.env=undefined] 輸入本次調用額外注入子進程之環境變數物件，原樣轉交execCli，語意同execCli.env(併入process.env之後而同名以此為準，僅作用於子進程；值為undefined代表移除該變數；非物件視為未給)，讀取拋錯時回傳{ status: 'error', message: 'invalid opt.env: must be a readable object…' }，預設undefined代表不覆寫任何變數
 * @param {String|Function} [opt.validate=undefined] 輸入子進程stdout之驗證規則字串或函數，原樣轉交execCli(語意同execCli.validate)：驗證對象為stdout而非結果檔，每次嘗試子進程成功離開後即判定，失敗依maxRetries重試，最終失敗回傳{ status: 'error', message: 'OUTPUT_VALIDATION_FAILED…' }而不讀結果檔；要依結果檔內容重試者，可於函數內讀取outputPath判定，預設undefined
 * @param {Function} [opt.stopRetryIf=null] 輸入重試前判定是否中止之函數，原樣轉交execCli(語意同execCli.stopRetryIf)，預設null
 * @param {Function} [opt.beforeRetry=null] 輸入每次重試前之函數(可回傳{ timeoutMs, stop })，原樣轉交execCli(語意同execCli.beforeRetry；可於此清除前次嘗試殘留之outputPath)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否對非預期之數值選項輸出警告，原樣轉交execCli(語意同execCli.debug)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，原樣轉交execCli(語意同execCli.funLog)，預設null
 * @param {Function} [opt.onProgress=null] 輸入進度回調函數，格式為(line, isErr)=>{}，子進程每輸出一完整行(stdout與stderr各自切行)即同步呼叫，每行先trim(去除前後空白，含行尾\r)，trim後為空者(空行、純空白行)不回報，故回調收到的行已無前後空白，isErr為true代表該行來自stderr；子進程某次嘗試結束時殘留之無換行半行，於該次嘗試結束(settle)時補回報(同受trim規則)，不與下一次嘗試之輸出黏成一行；回調內拋錯之處置同execCli之onStdout(不影響本函數之輸出累積與結果，錯誤原樣重拋為未捕捉例外)，預設null
 * @param {String} [opt.progressPrefix=''] 輸入進度行前綴字串，非空時onProgress只收(trim後)以此字串開頭之行(stdout與stderr皆套用，前綴比對用trim後之字串，故縮排之前綴行亦收)，非字串視為未給，預設''代表全收
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，原樣轉交execCli(事件種類與語意同execCli.onTrace，如'attempt'、'retry'、'settle'、'done'、'exit')，供測試以事件(而非等待時間)同步與診斷，預設null
 * @returns {Promise} 回傳Promise，resolve回傳結果檔JSON解析後之值，或失敗物件{ status: 'error', message, failReason }；必須參數不合時reject Error。failReason為機器可判讀之失敗原因，詞彙同execCli：'params'(opt或opt.args不可讀，以及execCli回報者)、'error'(未能啟動，取得到錯誤碼時另帶errorCode)、'timeout'、'stuck'、'exit'、'signal'、'validate'(opt.validate判定失敗，或子進程以離開碼0結束而結果檔讀不到或不是有效之JSON；兩者以message區分，後者以'JSON parse failed: '起頭)
 * @example
 * need test in nodejs.
 *
 * //腳本/tmp/cli.mjs(以[...args, outputPath]接收參數，將結果寫入outputPath)：
 * //    import fs from 'fs'
 * //    let outputPath = process.argv[process.argv.length - 1]
 * //    console.log('[step] working')
 * //    fs.writeFileSync(outputPath, JSON.stringify({ ok: 1 }), 'utf8')
 *
 * async function test() {
 *
 *     let lines = []
 *     let r1 = await execCliJsonFile({
 *         script: '/tmp/cli.mjs',
 *         outputPath: '/tmp/out.json',
 *         exe: process.execPath,
 *         timeoutMs: 10000,
 *         progressPrefix: '[step]',
 *         onProgress: (line, isErr) => {
 *             lines.push([line, isErr])
 *         },
 *     })
 *     console.log(r1, lines)
 *     // => { ok: 1 } [ [ '[step] working', false ] ]
 *
 *     let r2 = await execCliJsonFile({ script: '/tmp/not-exist.mjs', outputPath: '/tmp/out2.json', exe: process.execPath })
 *     console.log(r2.status, r2.message)
 *     // => error Exit code 1，共試 1 次 → ...Cannot find module...
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
async function execCliJsonFile(opt) {

    //readInput, 輸入不可讀以結構化失敗物件回報(同execCli)
    let inp = null
    try {
        inp = readInput(opt)
    }
    catch (err) {
        return failResult('invalid opt: must be a readable object', failFields(EXEC_REASON.params)) //固定訊息(V19), 不含呼叫端getter所拋出之文字與錯誤碼(V20)
    }
    let { missing, script, outputPath, args, argsBad, exe, onProgress, prefix, onTrace, optCli } = inp

    //check, 必須參數(回傳Promise者以reject回報, 不同步拋出)
    if (missing !== '') {
        throw new Error(`invalid opt.${missing}: must be a non-empty string`)
    }

    //check, outputPath為子程序寫入、成功後本函數讀回之檔案路徑: 受保護路徑與以分隔字元('/'或'\')結尾者(R-FS-PROTECTED-01之isProtectedFilePath)不查狀態即拒收, 先於起子程序(讀回時path.resolve會去掉尾端分隔字元而讀到同名之舊檔)
    if (isProtectedFilePath(outputPath)) {
        throw new Error('invalid opt.outputPath: must be a file path')
    }

    //check, args之length不可信者以結構化失敗回報(同execCli之args不可讀), 不啟動子程序
    if (argsBad) {
        return failResult('invalid opt.args: must be a readable array', failFields(EXEC_REASON.params))
    }

    //base, 結果檔之相對路徑基準於啟動前定案為絕對路徑(同子程序之工作目錄): validate、onProgress等呼叫端回調可能改變本進程之工作目錄
    let base = isStr(optCli.cwd) ? optCli.cwd : '.'
    try {
        base = path.resolve(base)
    }
    catch (err) {
        //本進程工作目錄取不到: 沿用原字串, 讀檔時再失敗即回報JSON parse failed
    }

    //emitter, stdout與stderr各建一份(共用緩衝會互相插隊)
    let emitOut = null
    let emitErr = null
    if (onProgress !== null) {
        emitOut = makeLineEmitter((line) => {
            onProgress(line, false)
        }, prefix)
        emitErr = makeLineEmitter((line) => {
            onProgress(line, true)
        }, prefix)
        optCli.onStdout = emitOut
        optCli.onStderr = emitErr
    }

    //onTrace, 觀察回調原樣轉交execCli(事件同execCli); 有進度回調者另於每次嘗試定案(settle)時先補回報該次殘留之無換行半行, 免延到下次嘗試才回報或與其第一段輸出黏成一行
    if (onTrace !== null || emitOut !== null) {
        optCli.onTrace = (e) => {
            if (emitOut !== null && e.type === 'settle') {
                callUser(emitOut.flush)
                callUser(emitErr.flush)
            }
            if (onTrace !== null) {
                return onTrace(e) //拋錯與回傳之rejection由execCli之getTrace隔離
            }
        }
    }

    //execCli
    let r = await execCli(exe, [script, ...args, outputPath], optCli)

    //最後殘留之半行(未經settle事件者之保險)
    if (emitOut !== null) {
        callUser(emitOut.flush)
        callUser(emitErr.flush)
    }

    //failed
    if (!r.ok) {
        let fields = { failReason: r.failReason } //原樣沿用execCli之判定, errorCode只於其帶有時才有此鍵
        if (r.errorCode !== undefined) {
            fields.errorCode = r.errorCode
        }
        return failResult(`${r.error}${execCliFailDetail(r)}`, fields)
    }

    //read and parse, 相對路徑以子進程之工作目錄為基準(與腳本寫入之位置一致)
    try {
        let j = fs.readFileSync(path.resolve(base, outputPath), 'utf8')
        if (j.charCodeAt(0) === 0xFEFF) {
            j = j.slice(1) //檔首之BOM只移除恰一個(同fsReadJson), 其他位置之U+FEFF不處理
        }
        return JSON.parse(j)
    }
    catch (err) {
        //固定詞彙(V20): 原生訊息帶絕對路徑(讀檔失敗)或檔案內容片段(JSON.parse之SyntaxError); 讀檔失敗為'operation failed (code ENOENT)'形, 內容無效為'invalid output file: must be a valid JSON text'
        let tail = err instanceof SyntaxError ? 'invalid output file: must be a valid JSON text' : fsErrMsg(err)
        return failResult(`JSON parse failed: ${tail}`, failFields(EXEC_REASON.validate)) //子進程已成功結束而其產出未通過檢驗
    }

}


export default execCliJsonFile
