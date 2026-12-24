import fs from 'fs'
import path from 'path'
import fsAppendLineCore from './fsAppendLineCore.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'


/**
 * 後端nodejs於utf-8文字檔之尾端附寫一列或數列
 *
 * 供逐列累加之紀錄檔(如JSON Lines)使用：檔尾沒有換行時(前次寫入中斷、或他程式寫入而未加換行)先補換行再附寫，使新增之列不與原最末列相連；補之換行與本次各列為同一次寫入
 *
 * 不提供鎖：多個行程或執行緒同時附寫同一檔時，可能多出空行(兩方皆判定檔尾缺換行)或各列互相交錯，需要互斥者由呼叫端處理
 *
 * 只寫入一部分(磁碟已滿等)時回傳error而不截斷檔案(截斷可能刪到他方剛附寫之內容)，檔案可能留下不完整之最末列；下一次呼叫會先補換行，故其後附寫之各列不受影響，讀取端須能略過不完整之列
 *
 * 已知限制：Windows上fp為目標已不存在之目錄連結(junction)時，回傳code為'EISDIR'之Error物件而不寫入，惟系統會於該連結所指之處建出空資料夾(以附寫方式開檔所致；fsWriteText以覆寫方式開檔，為ENOENT且不建出)
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsAppendLine.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑字串，檔案不存在時自動建立(含不存在之上層資料夾)；為符號連結者附寫至其指向之檔案，為硬連結者就地附寫(各名稱之內容仍一致)
 * @param {String|Array} text 輸入欲附寫之一列文字字串，或各列文字字串陣列(每個元素為一列，全部各列為同一次寫入)，各列之後皆加換行'\n'(固定，不依平台)，呼叫端不需自行加上換行；字串與陣列各元素皆須為非空字串且不含'\r'與'\n'，陣列不可為空，任一不合者整批不寫入，回傳error為說明字串(不帶輸入值，陣列者帶第一個不合元素之索引，如'invalid text[1]: must not contain a CR or LF character')，不建立上層資料夾亦不開檔，細節見fsAppendLineCore
 * @param {Object} [opt={}] 輸入設定物件，只讀取其logDetail與funLog鍵(fs與path固定為Node內建)，讀取拋錯或非物件者視為未給，預設{}
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時(Node原生錯誤被改為固定詞彙時)是否於console.log輸出遮罩後之原錯誤布林值，須為true才生效，預設false(靜默)，細節見fsAppendLineCore
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，失敗時(Node原生錯誤被改為固定詞彙時)以(label, { errType, errCode }, detail)呼叫(label為'[wsemi fsAppendLine] can not append line'，detail為原錯誤，其path遮為'***'(長度3以上者，同R-DIAG-01之路徑下限))，給予時只交給它而不寫console，預設null，細節見fsAppendLineCore
 * @returns {Object} 回傳結果物件，不拋錯，提供鍵success代表附寫之檔案路徑字串，提供鍵error代表錯誤訊息：路徑無效者為說明字串(同fsWriteText，惟本機之Windows具名管道亦拒收，為'invalid fp: must be a file path')，路徑實際為具名管道、裝置等非一般檔案者為說明字串'invalid fp: must be a file or not exist'，為資料夾、被占用、無權限、檔尾讀不到、只寫入一部分或上層資料夾建立失敗者為帶code之Error物件(訊息不帶路徑)，細節見fsAppendLineCore
 * @example
 * need test in nodejs.
 *
 * let test = () => {
 *
 *     let ms = []
 *
 *     let fdt = './_test_fsAppendLine'
 *     let fp = `${fdt}/log/a.jsonl`
 *
 *     let r1 = fsAppendLine(fp, '{"id":1}') //檔案與上層資料夾不存在, 自動建立
 *     console.log('one line', r1)
 *     ms.push({ 'one line': r1 })
 *
 *     let r2 = fsAppendLine(fp, ['{"id":2}', '{"id":3}']) //每個元素為一列
 *     console.log('two lines', r2)
 *     ms.push({ 'two lines': r2 })
 *
 *     fs.appendFileSync(fp, '{"id":4,"na', 'utf8') //模擬前次寫入中斷, 檔尾為不完整之列且沒有換行
 *     let r3 = fsAppendLine(fp, '{"id":5}') //先補換行再附寫
 *     console.log('after a broken line', r3)
 *     ms.push({ 'after a broken line': r3 })
 *
 *     let r4 = fsAppendLine(fp, ['{"id":6}', '{"id":7}\n']) //任一元素含換行, 整批不寫入
 *     console.log('with a line break', r4)
 *     ms.push({ 'with a line break': r4 })
 *
 *     let c = fs.readFileSync(fp, 'utf8')
 *     console.log('lines', c.split('\n'))
 *     ms.push({ 'lines': c.split('\n') })
 *
 *     fsDeleteFolder(fdt) //刪除臨時任務資料夾
 *
 *     console.log('ms', ms)
 *     return ms
 * }
 * test()
 * // one line { success: './_test_fsAppendLine/log/a.jsonl' }
 * // two lines { success: './_test_fsAppendLine/log/a.jsonl' }
 * // after a broken line { success: './_test_fsAppendLine/log/a.jsonl' }
 * // with a line break { error: 'invalid text[1]: must not contain a CR or LF character' }
 * // lines [ '{"id":1}', '{"id":2}', '{"id":3}', '{"id":4,"na', '{"id":5}', '' ]
 * // ms [
 * //   { 'one line': { success: './_test_fsAppendLine/log/a.jsonl' } },
 * //   { 'two lines': { success: './_test_fsAppendLine/log/a.jsonl' } },
 * //   {
 * //     'after a broken line': { success: './_test_fsAppendLine/log/a.jsonl' }
 * //   },
 * //   {
 * //     'with a line break': { error: 'invalid text[1]: must not contain a CR or LF character' }
 * //   },
 * //   {
 * //     lines: [
 * //       '{"id":1}',
 * //       '{"id":2}',
 * //       '{"id":3}',
 * //       '{"id":4,"na',
 * //       '{"id":5}',
 * //       ''
 * //     ]
 * //   }
 * // ]
 *
 */
function fsAppendLine(fp, text, opt = {}) {
    return fsAppendLineCore(fp, text, { fs, path, ...pickDiagOpt(opt) }) //只取診斷出口之快照(R-FS-DIAG-01規則7), fs與path固定
}


export default fsAppendLine
