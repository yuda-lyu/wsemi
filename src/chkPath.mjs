import getOptReader from './_getOptReaderBase.mjs'
import chkPathMsg from './_chkPathMsg.mjs'


/**
 * 檢查路徑參數或路徑之一段(檔名、資料夾名)，回傳說明字串
 *
 * 基本(各平台皆同)：須為非空字串且不含NUL字元(與fs系函數之路徑檢查同一判定)；不檢查存在與否
 * 檢測對象為使用端所給之原字串：相對路徑先以本函數檢測再轉為絕對路徑，轉換後不再重驗；檢測絕對路徑會一併判定工作目錄之各上層名稱(opt.winName、opt.file、opt.nonBlank者)，使用端所給之名稱有效而仍被拒收
 * 預設收純空白字串(如'   '，經path.resolve即成為名稱為空白之資料夾)；opt.nonBlank為true時拒收(trim後為空者，含全形空白、不換行空白、U+FEFF)，訊息'invalid <name>: must be a non-blank string'；路徑之任一段為純空白者(以'/'與反斜線切分，第一段先去除磁碟代號，如'./  '、'a/ /b'、'C:  ')亦拒收，訊息'invalid <name>: must not contain a blank path segment'，空段('a//b'、起首或結尾之分隔字元、UNC之前置雙反斜線)與首尾帶空白而非全空白之段(如' a'、'a /b')放行；皆先於segment之判定
 * opt.segment為true時另須只指向上層資料夾內之一個項目：不含'/'與反斜線、不為'.'與'..'、不含控制字元(0x00~0x1F，同Windows檔名規則；DEL與C1控制字元不在此列)與<>:"|?*(冒號含磁碟機代號，如'D:')、尾端非點或空白、不為Windows保留裝置名(CON、PRN、AUX、NUL、COM0~COM9、LPT0~LPT9等，大小寫不分，含加副檔名者如'nul.txt')；判定同isFileName(v, { platform: 'win32', win32Strict: true })，固定套Windows之嚴格規則而不依執行環境，同一值於各平台之結果相同
 * opt.file為true時另須為可寫入之檔案路徑(排程第917項，與寫入類fs函數如fsWriteTextAtomic、fsCopyFileSafe之入口拒收同一判定，R-FS-PROTECTED-01)：不以'/'或反斜線結尾、最末段不為'.'或'..'、不含孤立之代理碼元(訊息同opt.wellFormed)、不為根(空根'\'與'/'、磁碟根'C:\'與'C:'、UNC之\\srv與分享根\\srv\share)、不為\\.\起首之裝置命名空間(含具名管道; \\.\<磁碟>:\…依內層路徑判定)、\\?\與\\.\之磁碟或UNC寫法不以'..'退到根之上、不為\\?\起首而其後非磁碟亦非UNC者(\\?\GLOBALROOT\…、\\?\Volume{…}\…)、不為遠端具名管道\\srv\pipe\…，且最末段(以'/'與反斜線切分；只有一段而以磁碟代號起首者如'C:a.txt'去除磁碟代號)須為單一檔名(同opt.segment之規則：非Windows保留裝置名如nul、con.txt，無控制字元與<>:"|?*，尾端非點或空白)；只依字面判定、不存取檔案系統，不檢查存在與否與權限，於segment之後判定。\\.\<磁碟>:\…之寫法(如\\.\C:\a\b.docx)因Node之fs可正常寫入而放行，但Office類程式(Word、Excel等)無法存取以此寫法表示之檔案，路徑要交給這類外部程式者，由呼叫端先去除\\.\前綴或自行拒收
 * opt.file或opt.winName為true時，依Windows語意(依opt.platform，未給依執行環境)另拒收上層任一段(最末段除外)含控制字元(0x00~0x1F)或<>:"|?*者：Windows上此類資料夾無從存在亦無從建立，故先行拒收(寫入類函數於入口亦同一判定與訊息)；\\?\與\\.\前綴、磁碟代號、UNC之伺服器名與分享名不在判定之列，與'..'相消之段不判定，本機具名管道整條不判定；其他平台為合法名稱故不判定；訊息'invalid <name>: must not contain a parent folder name with control characters or <>:"|?*'，於file與winName之名稱判定之後(原已被拒收者之訊息不變)
 * opt.wellFormed為true時另拒收含孤立代理碼元(UTF-16代理對只剩一半)之字串：Node於Windows可建立此類名稱，但轉為UTF-8或系統字碼頁時會被換成其他字元，外部程式收到之路徑即不是原檔；訊息'invalid <name>: must not contain a lone surrogate'，於NUL之後、nonBlank之前判定
 * opt.winName為true時另拒收Windows上其他程式無法開啟或刪除之名稱(檔案總管刪不掉)：路徑任一段以點或半形空白結尾(如'a./b.txt'、'a /b.txt')，或為不含副檔名之保留裝置名(如'nul/b.txt'、'con'；'nul.txt'放行)，與寫入類、建立資料夾類fs函數(如fsWriteTextAtomic、fsCreateFolder)之拒收為同一判定與訊息(R-FS-WINNAME-01)，供呼叫端於工作開始前先檢查輸出路徑；只適用Windows(依opt.platform，未給依執行環境；瀏覽器等取不到平台者不判定)，只依字面判定、不存取檔案系統，於file之後判定。Windows語意下最末段含控制字元或<>:"|?*者亦拒收(如'C:/x/a:b.txt')，因不知該路徑為檔案或資料夾，訊息為'invalid <name>: must not contain a name with control characters or <>:"|?*'(寫入類函數於此為'must be a file path'，建立資料夾類為上列parent folder name之訊息)。拒收與否與寫入類、建立資料夾類函數恰同，惟受保護路徑(根、最末段為'..'等，見opt.file)與孤立之代理碼元(opt.wellFormed)不在其內；併給file者，最末段另套opt.file之檔名規則而較嚴(如'nul.txt'亦拒收)。要連同目標之狀態一併檢查者用fsChkFileTarget
 * 有效回傳空字串''，無效回傳說明字串，格式依輸入規格V19：'invalid <name>: must …'，不含輸入值(K9)；本函數不拋錯(含name非字串、opt非一般物件或不可讀)
 * 訊息：非字串或空字串為'invalid <name>: must be a non-empty string'；含NUL為'invalid <name>: must not contain a NUL character'；opt.nonBlank為true而為純空白為'invalid <name>: must be a non-blank string'、而其中一段為純空白為'invalid <name>: must not contain a blank path segment'；opt.segment為true而非單一段為'invalid <name>: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)'；opt.wellFormed或opt.file為true而含孤立代理碼元為'invalid <name>: must not contain a lone surrogate'；opt.file為true而非可寫入之檔案路徑為'invalid <name>: must be a file path'；opt.file或opt.winName為true而Windows上之上層段含不允許之字元為'invalid <name>: must not contain a parent folder name with control characters or <>:"|?*'；opt.winName為true而含此類名稱為'invalid <name>: must not contain a name that is reserved on Windows or ends with a dot or space'，而Windows上之最末段含不允許之字元為'invalid <name>: must not contain a name with control characters or <>:"|?*'
 * name經淨化(控制字元、零寬與方向控制字元換成?，至多64字元)，非字串或空字串時用'value'
 * opt須為一般物件(V4)，非一般物件或不可讀時視為未給(segment為false)；opt.segment非布林時視為false(opt.debug為true時另輸出警告)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/chkPath.test.mjs Github}
 * @memberOf wsemi
 * @param {*} v 輸入路徑或名稱
 * @param {String} [name='value'] 輸入參數名稱(用於訊息)，如'fp'、'opt.fdData'、'name'，預設'value'
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.segment=false] 輸入是否須為路徑之一段(單一檔名或資料夾名)，須為true才生效，預設false
 * @param {Boolean} [opt.nonBlank=false] 輸入是否拒收純空白字串與含純空白之段之路徑(見上)，須為true才生效，非布林視為false(opt.debug為true時另輸出警告)，預設false
 * @param {Boolean} [opt.file=false] 輸入是否須為可寫入之檔案路徑(見上)，須為true才生效，非布林視為false(opt.debug為true時另輸出警告)，預設false
 * @param {Boolean} [opt.winName=false] 輸入是否拒收Windows上其他程式無法開啟或刪除之名稱與無法建立之名稱(見上)，須為true才生效，非布林視為false(opt.debug為true時另輸出警告)，預設false
 * @param {Boolean} [opt.wellFormed=false] 輸入是否拒收含孤立代理碼元之字串(見上)，路徑要交給外部程式者用之，須為true才生效，非布林視為false(opt.debug為true時另輸出警告)，預設false
 * @param {String} [opt.platform] 輸入opt.winName與opt.file之上層各段判定所依之平台字串，'win32'為Windows，其餘字串為非Windows(不判定)，未給或非字串則依執行環境之process.platform
 * @param {Boolean} [opt.debug=false] 輸入opt之鍵非預期時是否輸出警告，須恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，同getOptReader，預設null
 * @returns {String} 回傳說明字串，有效為''
 * @example
 *
 * console.log(chkPath('./data', 'opt.fdData'))
 * // => ''
 *
 * console.log(chkPath('', 'opt.fdData'))
 * // => invalid opt.fdData: must be a non-empty string
 *
 * console.log(chkPath('a\0b', 'fp'))
 * // => invalid fp: must not contain a NUL character
 *
 * console.log(chkPath('   ', 'opt.fdOut'))
 * // =>
 *
 * console.log(chkPath('   ', 'opt.fdOut', { nonBlank: true }))
 * // => invalid opt.fdOut: must be a non-blank string
 *
 * console.log(chkPath('BTCUSDT', 'name', { segment: true }))
 * // => ''
 *
 * console.log(chkPath('../x', 'name', { segment: true }))
 * // => invalid name: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)
 *
 * console.log(chkPath('nul.txt', 'name', { segment: true }))
 * // => invalid name: must be a single file or folder name (no path separators, not '.' or '..', no control characters or <>:"|?*, no trailing dot or space, not a Windows reserved device name)
 *
 * console.log(chkPath('out/nul/a.txt', 'opt.fpOut', { file: true, winName: true, platform: 'win32' }))
 * // => invalid opt.fpOut: must not contain a name that is reserved on Windows or ends with a dot or space
 *
 * console.log(chkPath('out/nul/a.txt', 'opt.fpOut', { file: true, winName: true, platform: 'linux' }))
 * // =>
 *
 * console.log(chkPath('out/a?b/c.txt', 'opt.fpOut', { file: true, platform: 'win32' }))
 * // => invalid opt.fpOut: must not contain a parent folder name with control characters or <>:"|?*
 *
 * console.log(chkPath('out/a?b/c.txt', 'opt.fpOut', { file: true, platform: 'linux' }))
 * // =>
 *
 * console.log(chkPath('out/\ud83d.txt', 'opt.fpOut', { wellFormed: true }))
 * // => invalid opt.fpOut: must not contain a lone surrogate
 *
 */
function chkPath(v, name, opt) {

    //判定之單一實作為_chkPathMsg(與getOptReader之rd.strictPath共用, 第1081項⑫); opt依V4經getOptReader讀segment、nonBlank、file、winName、platform、wellFormed
    return chkPathMsg(v, name, getOptReader('wsemi chkPath', opt))

}


export default chkPath
