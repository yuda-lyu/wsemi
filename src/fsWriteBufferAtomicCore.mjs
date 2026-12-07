import fsWriteAtomic, { KIND_BUF } from './_fsWriteAtomic.mjs'


/**
 * 後端nodejs原子寫入二進位內容(Buffer或Uint8Array)至檔案(先以排他方式寫入同資料夾之暫存檔，再以rename取代目標檔)，注入fs版
 *
 * 同fsWriteTextAtomicCore之契約(兩者共用同一份實作)，差別只在內容為二進位：逐位元組寫入暫存檔(fs.writeFileSync之第3參數為{ flag: 'wx' }，不帶編碼，不經任何字串轉換)。寫入中途中止(行程被終止、當機)時，目標檔不會是寫到一半的半份，仍為原內容或完整新內容；適用於正式輸出之圖檔、二進位快取與索引檔等由記憶體位元組產生之檔案(fsCreateFile只建立新檔且直接寫入、fs.writeFileSync為直接覆寫，中止時皆會留下半份)。不呼叫fsync，故不保證斷電後之耐久性
 *
 * buf須為Uint8Array(Node之Buffer屬之；以內部槽判定，不讀可偽造之Symbol.toStringTag；跨realm與子類亦收；長度0為有效內容，寫出零長度檔)且可讀：底層ArrayBuffer已分離(transfer後)、可變長ArrayBuffer縮小後之越界檢視(含長度追蹤者)回傳error說明字串'invalid buf: must be readable binary'；判定後以內建存取器(buffer、byteOffset、byteLength)重建一份檢視寫入，只寫出其檢視之範圍(子類覆寫之byteLength不影響)；寫入暫存檔之前再判一次(其間之注入fs、opt.path可執行呼叫端之程式而使緩衝區分離或縮小，此時回傳同一說明字串，不寫出較短或0位元組之檔)，內容不另複製(其間被改寫之位元組照寫)。底層為SharedArrayBuffer者照收，寫入期間被他執行緒改寫時寫出之位元組為混合(同fs.writeFileSync)
 *
 * 目標須不存在或為一般檔案；為資料夾、連結或特殊項目者回傳error說明字串'invalid fp: must be a file or not exist'；Windows下目標檔被占用時rename之有上限重試、用盡即失敗不退回就地覆寫、任何失敗路徑清除本次建立之暫存檔(仍無法清除者附leftovers)、暫存檔名與殘留，皆同fsWriteTextAtomicCore
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/fsWriteBufferAtomicCore.test.mjs Github}
 * @memberOf wsemi
 * @param {String} fp 輸入檔案路徑非空字串，必須給定；上層資料夾不存在時自動建立(mkdirSync recursive，上層為連結亦可；opt.createParent為false者不建立)
 * @param {Uint8Array} buf 輸入檔案內容，必須給定且為可讀之Uint8Array(Node之Buffer屬之)；字串、null、ArrayBuffer、DataView與其他TypedArray皆為無效，回傳error說明字串'invalid buf: must be a Uint8Array'，不隱含轉換(字串請用fsWriteTextAtomicCore)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(原型為Object.prototype或null)，只讀其自有屬性且每鍵只讀一次(經getOptReader)；未給或為null時各鍵取預設，非一般物件或不可讀時各鍵視為未給(opt.fs亦取不到而為相依無效)，預設{}
 * @param {Object} opt.fs 輸入注入之fs模組，必須給定，須提供lstatSync、mkdirSync、writeFileSync(第3參數為{ flag: 'wx' })、renameSync、unlinkSync；缺漏(未給、null、非物件、缺少必要方法)為相依無效，回傳error為說明字串'invalid opt.fs: must be an object providing …'(不帶輸入值)，不動任何檔案
 * @param {Object} [opt.path] 選配之path物件，提供dirname函數者以之推導上層資料夾；未給或不提供dirname者依執行平台之dirname語意推導(同fsWriteTextAtomicCore)
 * @param {Number} [opt.retries=3] 輸入rename遇占用類錯誤時之最大重試次數非負整數(數字字串亦可，轉換後使用)，非預期輸入或讀取拋錯視為未給，預設3
 * @param {Boolean} [opt.createParent=true] 輸入上層資料夾不存在時是否自動建立布林值，只有原始布林false才不建立(同fsWriteTextAtomicCore)，預設true(自動建立)
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.retries、opt.createParent為非預期之輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值，如'[wsemi fsWriteBufferAtomic] invalid opt.retries: must be a non-negative integer, using default 3')，出口為opt.funLog或console.warn，同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，僅opt.debug為true時讀取，未給則用console.warn，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，事件種類同fsWriteTextAtomicCore('attempt'、'retry'、'leftover'含step，'done'含ok與reason)，預設null
 * @returns {Object} 回傳結果物件，提供鍵success代表寫入之檔案路徑字串(同fsWriteTextAtomicCore)；提供鍵error代表錯誤訊息(輸入無效時為說明字串，如'invalid fp: must be a non-empty string'、'invalid fp: must be a file path'、'invalid buf: must be a Uint8Array'、'invalid buf: must be readable binary'、'invalid fp: must be a file or not exist'，不帶輸入值；其餘同fsWriteTextAtomicCore)；暫存檔無法清除時另帶leftovers為[{ fp, error }]
 * @example
 * need test in nodejs.
 *
 * //see fsWriteBufferAtomic
 *
 */
function fsWriteBufferAtomicCore(fp, buf, opt = {}) {
    return fsWriteAtomic(fp, buf, opt, KIND_BUF, null)
}


export default fsWriteBufferAtomicCore
