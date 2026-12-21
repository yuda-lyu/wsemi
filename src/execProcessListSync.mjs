import kit from './_execProcList.mjs'


/**
 * 列出本機目前之全部程序之同步版(跨平台，Windows/Linux/macOS)(將於下一版移除，改用execProcessList({ ...opt, useSync: true }))，供行程之exit、signal處理器等不可非同步之處使用，非同步版見execProcessList
 *
 * 舊名暫留(規格〈同步與非同步模式之統一〉S1)，與execProcessList之同步模式共用同一份實作，行為不變：資料來源、欄位與判定同execProcessList(兩者共用同一套指令與解析)；子指令以child_process.spawnSync執行，期間阻塞事件迴圈，最久約opt.timeout(預設30000毫秒)
 * 不拋錯：查詢失敗(指令無法啟動、逾時、離開碼非0、輸出不完整或無法解析、清單為空)回傳null，絕不以空陣列表示失敗；失敗訊息(同execProcessList之reject字串)可由opt.onTrace之settle事件之msg取得
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/execProcessListSync.test.mjs Github}
 * @memberOf wsemi
 * @deprecated 將於下一版移除，改用execProcessList({ ...opt, useSync: true })(成功值相同；失敗由回傳null改為拋Error)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀自有屬性)，非預期之輸入視為未給，預設{}
 * @param {Number} [opt.timeout=30000] 輸入子指令之逾時毫秒數，判定同execProcessList，預設30000
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串，'win32'走PowerShell，其餘走ps，供測試，預設process.platform
 * @param {Function} [opt.exec=null] 輸入同步執行子指令之函數，供測試以固定輸出驗證，格式與結果物件同execProcessList之opt.exec；回傳Promise(同步版無法等待)視為查詢失敗。預設null為內建執行函數
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，事件同execProcessList('run'、'result'、'settle')，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵非預期時輸出警告布林值，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {Array|null} 回傳程序陣列[{ pid, ppid, name, startMs, memBytes, cpuMs }]，依pid由小到大；查詢失敗回傳null
 * @example
 * //need test in nodejs
 *
 * if (true) {
 *     let ps = execProcessListSync()
 *     if (ps === null) {
 *         //查詢失敗, 不可當成沒有程序
 *     }
 *     else {
 *         let names = new Map(ps.map((p) => [p.pid, p.name]))
 *         console.log(names.get(process.pid))
 *         // => node.exe
 *     }
 * }
 *
 */
function execProcessListSync(opt = {}) {
    try {
        return kit.list('execProcessListSync', opt, true)
    }
    catch (err) {
        return null //舊契約: 不拋錯, 失敗回傳null(新寫法execProcessList({ useSync: true })失敗拋Error)
    }
}


export default execProcessListSync
