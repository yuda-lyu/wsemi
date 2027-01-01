import filter from 'lodash-es/filter.js'
import get from 'lodash-es/get.js'
import toArray from 'lodash-es/toArray.js'
import evem from './evem.mjs'
import evEmit from './evEmit.mjs'
import pickDiagOpt from './pickDiagOpt.mjs'
import domCancelEvent from './domCancelEvent.mjs'
import pmSeries from './pmSeries.mjs'
import genPm from './genPm.mjs'
import isIE from './isIE.mjs'
import isEle from './isEle.mjs'
import isfun from './isfun.mjs'
import getTrace from './getTrace.mjs'


function readFilePromise(entry) {
    let pm = genPm()
    try {
        entry.file(pm.resolve, pm.reject)
    }
    catch (err) {
        pm.reject(err)
    }
    return pm
}


function readEntriesPromise(directoryReader) {
    let pm = genPm()
    try {
        directoryReader.readEntries(pm.resolve, pm.reject)
    }
    catch (err) {
        pm.reject(err)
    }
    return pm
}


//readAllEntries, 同一directoryReader重複呼叫readEntries並累加至回傳空陣列: 瀏覽器每次只回傳一批(Chromium至多100個), 只呼叫一次即漏檔
async function readAllEntries(directoryReader) {
    let rs = []
    for (;;) {
        let es = await readEntriesPromise(directoryReader)
        if (es.length === 0) {
            return rs
        }
        for (let i = 0; i < es.length; i++) {
            rs.push(es[i])
        }
    }
}


//readAllHandles, 取得目錄控制代碼之全部子控制代碼
async function readAllHandles(dirHandle) {
    let rs = []
    for await (let h of dirHandle.values()) {
        rs.push(h)
    }
    return rs
}


//treeEntry, 以項目(entry)讀法前序走訪, 依序推入out; top為最外層檔案讀不到時改推入之元素(見readDrop之tops), 資料夾內之項目不給而拋出該錯誤
async function treeEntry(entry, out, top = null) {
    let file = null
    if (entry.isFile) {
        try {
            file = await readFilePromise(entry)
        }
        catch (err) {
            if (!top) {
                throw err
            }
            out.push(top)
            return
        }
    }
    out.push({
        type: entry.isDirectory ? 'folder' : entry.isFile ? 'file' : 'unknow',
        path: entry.fullPath,
        name: entry.name,
        entry,
        handle: null,
        file,
    })
    if (entry.isDirectory) {
        let es = await readAllEntries(entry.createReader())
        await pmSeries(es, (v) => treeEntry(v, out))
    }
}


//treeHandle, 以檔案控制代碼讀法前序走訪, 依序推入out; path由上層各控制代碼之名稱組成, 形式同entry之fullPath(以'/'開頭); top同treeEntry
async function treeHandle(handle, path, out, top = null) {
    let isDir = handle.kind === 'directory'
    let file = null
    if (!isDir) {
        try {
            file = await handle.getFile()
        }
        catch (err) {
            if (!top) {
                throw err
            }
            out.push(top)
            return
        }
    }
    out.push({
        type: isDir ? 'folder' : 'file',
        path,
        name: handle.name,
        entry: null,
        handle,
        file,
    })
    if (isDir) {
        let hs = await readAllHandles(handle)
        await pmSeries(hs, (v) => treeHandle(v, `${path}/${v.name}`, out))
    }
}


//canReadStorage, 本頁之來源能否讀取localStorage, 用以分辨不透明來源(沙箱框架等, 讀取即拋SecurityError): file://頁面本身與其內之沙箱框架, window.origin皆為'null'而分不出來;
//  只讀取該屬性, 不寫入任何資料; 拋錯、未提供或為空者一律視為不可
function canReadStorage() {
    try {
        return !!localStorage
    }
    catch (err) {
        return false
    }
}


//canUseHandle, 是否改以檔案控制代碼讀取: file://下entry之readEntries與file一律失敗(EncodingError), 控制代碼可讀;
//  非安全環境或不透明來源呼叫getAsFileSystemHandle會使分頁之渲染行程被瀏覽器結束(不是拋錯, 接不住; file://頁面內之沙箱框架isSecureContext仍為true), 故四個條件(file://、安全環境、項目具該方法、非不透明來源)缺一即走entry讀法且不呼叫之
function canUseHandle(items) {
    return typeof location !== 'undefined' && get(location, 'protocol') === 'file:' &&
        typeof isSecureContext !== 'undefined' && isSecureContext === true &&
        items.every((item) => isfun(item.getAsFileSystemHandle)) &&
        canReadStorage()
}


//settleHandle, 取一項目之控制代碼, 回傳{ handle }或{ err }(被拒或同步拋錯), 不reject(不成unhandled rejection); 呼叫當下即同步取用該項目
async function settleHandle(item) {
    try {
        return { handle: await item.getAsFileSystemHandle() }
    }
    catch (err) {
        return { err }
    }
}


//readDrop, 讀取拖曳內容, 回傳{ files, entries }; 最外層檔案讀不到時改用已取得之File(見tops), 其餘任一項讀取失敗即reject(不交出部分結果)
//  首個await之前為drop事件處理函數之同步段: dataTransfer於事件派發結束後即不可讀, 故files、items與各項目之entry與控制代碼須在此取得
async function readDrop(dataTransfer) {
    let files = toArray(get(dataTransfer, 'files', []))
    let items = isIE() ? [] : toArray(get(dataTransfer, 'items', [])) //IE11不提供項目讀法
    let useHandle = canUseHandle(items)
    let kinds = items.map((item) => item.kind)

    //ens, 各項目之entry: 非檔案類項目為null、不提供項目讀法者為undefined; 控制代碼讀法亦取得(只供tops判定與改用, 取得時拋錯不影響控制代碼之讀取, 視為無從判定)
    let ens = items.map((item) => {
        if (!isfun(item.webkitGetAsEntry)) {
            return undefined
        }
        if (!useHandle) {
            return item.webkitGetAsEntry()
        }
        try {
            return item.webkitGetAsEntry()
        }
        catch (err) {
            return undefined
        }
    })

    //pmHandles, 控制代碼讀法之各項目結果{ handle }或{ err }
    let pmHandles = useHandle ? items.map(settleHandle) : []

    //iFiles, 各項目對應之dataTransfer.files索引, 字串項目為-1: files之第i個對應第i個非字串項目(真瀏覽器實測: 拖曳文字、連結為字串項目且可排在檔案項目之前); paired為兩者數量相符, 不符即無從對應
    let nFile = 0
    let iFiles = kinds.map((kind) => (kind === 'string' ? -1 : nFile++))
    let paired = nFile === files.length

    //tops, 各最外層檔案讀不到(含控制代碼被拒)時改用之entries元素, 其file為已由dataTransfer.files取得之File; 字串項目、無從對應、非檔案或無從判定(取不到entry)者為null, 讀不到即失敗
    let tops = ens.map((entry, i) => {
        if (!paired || iFiles[i] < 0 || get(entry, 'isDirectory') !== false) {
            return null
        }
        return {
            type: 'file',
            path: entry.fullPath,
            name: entry.name,
            entry,
            handle: null,
            file: files[iFiles[i]],
        }
    })

    //rs, 各項目之控制代碼結果, 非檔案類項目之handle為null或undefined; 被拒而無從改用者即整次失敗
    let rs = []
    if (useHandle) {
        rs = await Promise.all(pmHandles)
        let bad = rs.find((r, i) => 'err' in r && !tops[i])
        if (bad) {
            throw bad.err
        }
    }

    //isDirs, 各項目是否為資料夾, undefined表示無從判定; 控制代碼被拒而改用File者不是資料夾
    let isDirs = useHandle ? rs.map((r) => get(r, 'handle.kind') === 'directory') : ens.map((entry) => (entry === undefined ? undefined : get(entry, 'isDirectory') === true))

    //files, 資料夾依項目之isDirectory或控制代碼之kind排除, 其餘皆列入(瀏覽器認不出類型者類型為空, 不得以類型判定資料夾); 無從判定(不提供項目讀法)或無從對應時沿用類型為空即略過
    let fileDirs = isDirs.filter((v, i) => iFiles[i] >= 0)
    let rsFiles = []
    files.forEach((v, i) => {
        let isDir = paired ? fileDirs[i] : undefined
        if (isDir === undefined ? v.type : !isDir) {
            rsFiles.push({
                type: 'file',
                name: v.name,
                file: v,
            })
        }
    })

    //entries, 依項目順序前序走訪; 非檔案類項目(null或undefined)略過
    let entries = []
    await pmSeries(items.map((item, i) => i), async (i) => {
        if (!useHandle) {
            if (ens[i]) {
                await treeEntry(ens[i], entries, tops[i])
            }
            return
        }
        let { handle } = rs[i]
        if (handle) {
            await treeHandle(handle, `/${handle.name}`, entries, tops[i])
        }
        else if ('err' in rs[i]) {
            entries.push(tops[i])
        }
    })

    return {
        files: rsFiles,
        entries,
    }
}


/**
 * 前端取得拖曳進指定元素的檔案陣列
 *
 * 【getFiles事件之內容】為物件{ ev, files, filesTree, entries, cb }:
 * ev為drop事件;
 * files為拖入之最外層檔案陣列, 元素為{ type: 'file', name, file }(file為File), 不含資料夾與拖曳之文字、連結, 瀏覽器認不出類型之檔案(類型為空, 如無副檔名者)亦列入(瀏覽器不提供項目讀法時類型為空者略過);
 * entries為前序走訪全部拖入項目(含各層子資料夾)所得之陣列, 元素為{ type, path, name, entry, handle, file }, type為'folder'、'file'或'unknow', path以'/'開頭(如'/dir/sub/a.txt'), file為File(資料夾為null), entry(FileSystemEntry)與handle(FileSystemHandle)恰一者有值而另一為null: 以項目讀取者為entry, 以檔案控制代碼讀取者為handle, 惟最外層檔案改用已取得之File者(見【讀取失敗】)不論讀法皆為entry;
 * filesTree為entries中type為'file'者;
 * cb為離場函數, 呼叫後100ms判定期間內未再移入即派發dropOut;
 * 拖曳文字、連結等非檔案內容時files、filesTree、entries皆為空陣列, 照常派發getFiles
 *
 * 【讀法】一般以項目(webkitGetAsEntry)讀取; 下列四個條件皆成立時(file://下項目之讀取一律失敗), 改以檔案控制代碼讀取: 頁面為file://、isSecureContext為true、項目具getAsFileSystemHandle、頁面之來源不是不透明來源(以能否讀取localStorage判定, 只讀取不寫入, 無從判定者視為不透明);
 * 四個條件缺一即走項目讀法, 非安全環境與不透明來源(如file://頁面內之沙箱iframe)不呼叫getAsFileSystemHandle(呼叫會使分頁被瀏覽器結束)
 *
 * 【讀取失敗】任一資料夾或資料夾內之檔案讀不到(含readEntries之錯誤回呼、file()或getFile()失敗、控制代碼被拒)時以error事件通報該錯誤本身, 不派發getFiles(不交出部分結果);
 * 最外層檔案讀不到時不算失敗, 改用dataTransfer.files內對應之File(該元素之handle為null、entry為webkitGetAsEntry所得者), 惟項目數與dataTransfer.files數不符而無從對應、或取不到entry而無從判定其為檔案者仍為error;
 * getFiles之監聽器拋錯亦以error事件通報該拋出值;
 * 失敗或監聽器拋錯之後使用端取不到cb, 由本函數自行離場一次(同呼叫cb, 100ms判定後派發dropOut); 監聽器於拋錯前已呼叫cb者不重複離場, 自行離場之後呼叫該次之cb無作用
 *
 * 【限制】不透明來源之頁面(沙箱iframe、CSP sandbox、file://頁面內之srcdoc與blob iframe)讀不到資料夾: 拖入內容含資料夾時為error, 只拖檔案則正常;
 * file://下以檔案控制代碼讀取資料夾時, 瀏覽器會略過部分檔名(如*.lnk、*.url、desktop.ini、含~之短檔名)而不報錯, 本函數無從得知, 需要完整清單者改用http(s)頁面;
 * 資料夾內之目錄連結由瀏覽器略過; 只檢查能否取得檔案物件, 不檢查其內容可否讀取; file.type依讀法與瀏覽器而異, 判別類型請用副檔名
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/domDropFiles.test.mjs Github}
 * @memberOf wsemi
 * @param {HTMLElement} ele 輸入dom元素，非元素則拋錯
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，於內部事件發生當下同步呼叫，傳入一個凍結之事件物件{ type, ... }，供測試以事件(而非等待時間)同步與診斷；type為'in'時為收到dragenter、dragover或drop而即將依狀態決定是否派發dropIn(含emit為是否為自上次移出後首次移入而即將派發dropIn)，'out'時為收到dragleave或呼叫getFiles之cb而暫視為移出並排定100ms後判定(含by為'dragleave'或'cb'、ms固定為100；讀取失敗或getFiles之監聽器拋錯後由本函數自行離場者by亦為'cb')，'leave'時為100ms後之判定(含emit為期間未再移入而即將派發dropOut，false代表期間又收到in而不派發)，'drop'時為收到drop事件而開始讀取拖曳內容，'files'時為拖曳內容讀取完成而即將派發getFiles(含files為派發之files之數量、filesTree為遍歷資料夾後之檔案數量、entries為遍歷後之檔案與資料夾項目總數)，'error'時為讀取失敗或getFiles之監聽器拋錯而即將派發error，'off'時為呼叫off；事件皆於派發對應事件之前通知；呼叫off之後不再通知(含off前已排定之100ms判定與讀取中者，其對ev之派發維持原行為)；回調不帶接收者呼叫，其拋錯與回傳值皆忽略，不影響拖曳處理，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入監聽器拋錯之通報(無error監聽者時)輸出至console時是否改列遮罩後之細節，須恰為true才生效，同getDiag，建立時取快照，預設false(只輸出固定詞彙與安全摘要)
 * @param {Function} [opt.funLog=null] 輸入診斷之出口函數，格式為(label, safe, detail)=>{}：監聽器拋錯之通報(無error監聽者時)以(label, { errType, errCode? }, detail)呼叫(同getDiag)而不寫console，未給則用console.error，預設null
 * @returns {Object} 回傳事件物件(evem產生之EventEmitter)，以on監聽dropIn、dropOut、getFiles、error事件，通過監聽getFiles即可取得拖曳進指定元素的檔案陣列，並呼叫其內回調函數cb，方能繼續觸發dropOut事件；其off為本函數覆寫之函數(不接受事件名)，呼叫後移除ele上之拖曳監聽、不再接收新之拖曳事件(呼叫前已排定之100ms判定與讀取中者，其對ev之派發維持原行為，見opt.onTrace說明)；100ms判定後之dropOut與讀取失敗之error經evEmit派發，監聽器之同步拋錯不成為uncaught exception或unhandled rejection(有error監聽者時dropOut之拋錯以error事件{ fun: 'listener', name, msg, args }通報，否則經getDiag輸出固定標籤與安全摘要)；getFiles之監聽器拋錯仍轉為error事件(payload為該拋出值本身)
 * @throws {Error} ele非元素拋出Error('invalid ele: must be an element')，先於任何監聽之掛載與evem之建立，訊息不含輸入值
 * @example
 * need test in browser
 *
 * let ele = document.querySelector('#id')
 * let ev = domDropFiles(ele)
 * ev.on('getFiles', ({ files, filesTree, entries, cb }) => {
 *     console.log(files, filesTree, entries)
 *     cb()
 * })
 * ev.on('dropIn', () => {
 *     console.log('dropIn')
 * })
 * ev.on('dropOut', () => {
 *     console.log('dropOut')
 * })
  * ev.on('error', (err) => {
 *     console.log('error', err)
 * })
 *
 */
function domDropFiles(ele, opt = {}) {

    //check, 會掛載事件監聽, 輸入無效即拋錯且先於任何動作(同domAppend)
    if (!isEle(ele)) {
        throw new Error('invalid ele: must be an element')
    }

    let bMouseIn = false
    let bMouseInTemp = false

    //trace, 觀察回調(opt.onTrace), 未給時為null; off後設為null使之不再通知
    let trace = getTrace(opt)

    //optEmit, evEmit之設定: 監聽器拋錯之通報經opt.logDetail、opt.funLog之快照(R-DIAG-01規則14)
    let optEmit = { tag: 'domDropFiles', ...pickDiagOpt(opt) }

    //ev
    let ev = evem()

    //addEventListener
    ele.addEventListener('dragenter', dgDragin, false)
    ele.addEventListener('dragover', dgDragin, false)
    ele.addEventListener('dragleave', dgDragout, false)
    ele.addEventListener('drop', dgDrop, false)

    function dgIn(e) {
        domCancelEvent(e)
        bMouseInTemp = true //所有滑鼠進入或移動都標記為滑鼠移入狀態
        if (trace) {
            trace('in', { emit: bMouseIn === false })
        }
        if (bMouseIn === false) {
            bMouseIn = true
            ev.emit('dropIn', { ev: e })
        }
    }

    function dgOut(e, by) {
        domCancelEvent(e)
        bMouseInTemp = false //暫時視為滑鼠移出
        if (trace) {
            trace('out', { by, ms: 100 })
        }
        setTimeout(function() {
            if (trace) {
                trace('leave', { emit: !bMouseInTemp })
            }
            if (!bMouseInTemp) { //若100ms後仍為滑鼠移出狀態才emit事件
                bMouseIn = false
                evEmit(ev, 'dropOut', [{ ev: e }], optEmit) //計時器內派發(無呼叫端之堆疊), 監聽器拋錯經evEmit攔截(R-EVEM-RAW-01規則2)
            }
        }, 100)
    }

    function dgDragin(e) {
        dgIn(e)
    }

    function dgDragout(e) {
        dgOut(e, 'dragleave')
    }

    function dgDrop(e) {

        //trace
        if (trace) {
            trace('drop', {})
        }

        //dgIn
        dgIn(e)

        //bCalled為使用端已呼叫本次之cb; bLeft為本函數已因失敗自行離場(其後之cb忽略, 使該次drop之dropOut只派發一次); bFail為本次失敗
        let bCalled = false
        let bLeft = false
        let bFail = false

        //cb for dgOut
        function cb() {
            if (bLeft) {
                return
            }
            bCalled = true
            dgOut(e, 'cb')
        }

        //readDrop
        readDrop(e.dataTransfer)
            .then((r) => {
                // console.log('r', r)

                //filesTree
                let filesTree = filter(r.entries, { type: 'file' })

                //trace
                if (trace) {
                    trace('files', { files: r.files.length, filesTree: filesTree.length, entries: r.entries.length })
                }

                //emit
                ev.emit('getFiles', {
                    ev: e,
                    files: r.files,
                    filesTree,
                    entries: r.entries,
                    cb,
                })

            })
            .catch((err) => {
                bFail = true
                if (trace) {
                    trace('error', {})
                }
                evEmit(ev, 'error', [err], optEmit) //.catch之處理函數內派發(其拋錯無人承接而成unhandled rejection), 經evEmit攔截; error之監聽器拋錯時經getDiag輸出(R-EVEM-RAW-01規則2)
            })
            .then(() => {
                //失敗後使用端取不到cb, 自行離場一次(同呼叫cb之路徑); 另起一段使error之通知先完成
                if (bFail && !bCalled) {
                    bLeft = true
                    dgOut(e, 'cb')
                }
            })

    }

    //off
    function off() {
        if (trace) {
            trace('off', {})
            trace = null //釋放後不再通知
        }
        ele.removeEventListener('dragenter', dgDragin, false)
        ele.removeEventListener('dragover', dgDragin, false)
        ele.removeEventListener('dragleave', dgDragout, false)
        ele.removeEventListener('drop', dgDrop, false)
    }

    //save
    ev.off = off

    return ev
}


export default domDropFiles
