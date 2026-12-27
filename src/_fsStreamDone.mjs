//檔案串流之完成時點(R-FS-STREAM-DONE-01), 供以串流寫檔與以串流讀檔計算雜湊之各函數共用; 本檔為內部使用, 不由index匯出
//  寫入流之finish只代表資料已寫出, 檔案於其後之close才關閉: 於finish即回報完成者, 呼叫端隨即改名或刪除所在之資料夾時, Windows得EPERM、EBUSY
//  失敗時亦同: destroy只是要求關閉, 尚未關閉即回報者, 呼叫端刪不掉半成品
//  讀取流亦同: 讀畢(取得null或end)時檔案仍開著, 於其後之close才關閉


//CLOSE_WAIT_MS, 等串流關閉之上限毫秒: 注入之opt.fs所產串流可能既不發出close亦無closed屬性, 無從得知何時關閉, 滿此時間即不再等, 不懸置
let CLOSE_WAIT_MS = 5000


//_closed, 已發出close之串流(watchClose所監看者)
let _closed = new WeakSet()


//_destroyed, 已由destroyStream銷毀之串流
let _destroyed = new WeakSet()


//watchClose, 串流建立後即監看其close事件, 回傳原串流: 沒有closed屬性之串流, close於開始等待之前已發出者(如讀取流早於寫入流關閉)方能得知
//  沒有on者略過(如只交給注入之pipeline消費之寫入流、async generator)
function watchClose(s) {
    try {
        s.on('close', () => {
            _closed.add(s)
        })
    }
    catch (err) {}
    return s
}


//closedOf, 是否已關閉: true、false, 或undefined(未發出close而沒有closed屬性, 或讀取拋錯)
function closedOf(s) {
    if (_closed.has(s)) {
        return true
    }
    try {
        return typeof s.closed === 'boolean' ? s.closed : undefined
    }
    catch (err) {
        return undefined
    }
}


//waitClose, 等串流關閉, 最多等CLOSE_WAIT_MS毫秒, 回傳Promise, resolve是否已關閉, 不reject; s為null(未建立)者視為已關閉
//  除close事件外也輪詢closed屬性: 串流以emitClose:false建立時已關閉但不會發出close事件
//  沒有on亦沒有closed屬性者沒有任何跡象可等, 立即resolve為false
function waitClose(s) {
    if (s === null || closedOf(s) === true) {
        return Promise.resolve(true)
    }
    return new Promise((resolve) => {
        let timer = null
        let poll = null
        let done = (v) => {
            clearTimeout(timer)
            clearInterval(poll)
            try {
                s.removeListener('close', onClose)
            }
            catch (err) {} //注入之串流可不提供removeListener
            resolve(v)
        }
        let onClose = () => {
            done(true)
        }
        timer = setTimeout(() => {
            done(false)
        }, CLOSE_WAIT_MS)
        poll = setInterval(() => {
            if (closedOf(s) === true) {
                done(true)
            }
        }, 20)
        try {
            s.on('close', onClose)
        }
        catch (err) {
            if (closedOf(s) === undefined) {
                done(false)
            }
        }
    })
}


//destroyStream, 銷毀串流(要求關閉檔案), 每支只呼叫一次destroy; 未建立、不提供destroy或其拋錯者略過
//  注入之串流可於每次destroy皆同步再發出error: 各函數之error監聽又會呼叫本函數, 不記錄已銷毀者即互相呼叫至堆疊溢位而永不落定
//  先掛空的error監聽: 此時沒有監聽者(如合併之讀取流)之error會由emit拋出, 使destroy中斷而未關閉檔案
function destroyStream(s) {
    if (_destroyed.has(s)) {
        return
    }
    try {
        _destroyed.add(s)
        s.on('error', () => {})
    }
    catch (err) {}
    try {
        s.destroy()
    }
    catch (err) {}
}


//genSettle, 產生落定函數settle(s, fun, v), 供只讀檔者(計算雜湊)使用: 等串流s關閉後以v呼叫fun(Promise之resolve或reject), 只取最先之一次
//  讀畢即已得結果, 其後之錯誤(如關閉時回報者)不取代之; 出錯後才到之讀畢亦不取代錯誤
//  呼叫端須先settle再destroyStream: 銷毀可使串流同步再發出錯誤, 先銷毀者會以之取代真正之原因
function genSettle() {
    let b = false
    return (s, fun, v) => {
        if (b) {
            return
        }
        b = true
        waitClose(s)
            .then(() => {
                fun(v)
            })
    }
}


//copyByStream, 以串流複製單一檔案, 回傳Promise; 讀寫兩端皆關閉後才落定, 失敗reject最先出錯者之原值(注入之串流可以null等任意值出錯, 是否出錯以旗標判定)
//  任一端出錯即銷毀兩端: pipe不會於來源出錯時關閉目的端, 亦不會於目的端出錯時關閉來源
//  excl為true者以排他方式('wx')建立fpTar, 已存在者以EEXIST失敗; seen(選配)之errWrite記寫入端最先之錯誤(含建立寫入流時拋出者), 供呼叫端分辨fpTar是否為本次所建立
function copyByStream(fpSrc, fpTar, { fs, excl = false, seen = { errWrite: null } }) {
    return new Promise((resolve, reject) => {
        let streamRead = null
        let streamWrite = null
        let bErr = false
        let errCopy = null
        let bEnd = false

        //end, 等兩端關閉後落定, 只執行一次; 寫入流於等待期間才出錯(如關閉時回報之寫入失敗)者亦為失敗
        let end = () => {
            if (bEnd) {
                return
            }
            bEnd = true
            Promise.all([waitClose(streamRead), waitClose(streamWrite)])
                .then(() => {
                    if (bErr) {
                        reject(errCopy)
                    }
                    else {
                        resolve()
                    }
                })
        }

        //fail
        let fail = (err) => {
            if (!bErr) {
                bErr = true
                errCopy = err
            }
            destroyStream(streamRead)
            destroyStream(streamWrite)
            end()
        }

        //寫入流之建構子可同步拋錯(如路徑含NUL), 此時已建立之讀取流須銷毀
        try {

            //streamRead, streamWrite
            streamRead = watchClose(fs.createReadStream(fpSrc))
            try {
                streamWrite = watchClose(fs.createWriteStream(fpTar, ...(excl ? [{ flags: 'wx' }] : [])))
            }
            catch (err) {
                seen.errWrite = err
                throw err
            }

            //on, 內容已全部寫出之後, 讀取流之錯誤不影響結果: 先end才銷毀讀取流, 銷毀可使其同步再發出錯誤
            streamRead.on('error', (err) => {
                if (!bEnd) {
                    fail(err)
                }
            })
            streamWrite.on('error', (err) => {
                if (seen.errWrite === null) {
                    seen.errWrite = err
                }
                fail(err)
            })
            streamWrite.on('finish', () => {
                end()
                destroyStream(streamRead)
            })

            //pipe
            streamRead.pipe(streamWrite)

        }
        catch (err) {
            fail(err)
        }

    })
}


export {
    watchClose,
    waitClose,
    destroyStream,
    genSettle,
    copyByStream
}
