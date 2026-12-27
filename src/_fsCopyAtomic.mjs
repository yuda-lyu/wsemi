import { fsStateErr } from './_fsErrMsg.mjs'
import { opFailedErr, opFailedMsg } from './_opFailed.mjs'
import { copyByStream } from './_fsStreamDone.mjs'
import { MSG_COPY_TAR_LINK, copyTarOf } from './_fsLink.mjs'
import { codeOf, tmpPathOf, siblingOf, entryOf, commitTmpAsync, commitReplace, removeOwned, newState, ownedId } from './_fsSafe.mjs'


//同步(fsSyncFolderCore)之單一檔原子複製(R-FS-SYNC-ATOMIC-01), 內部共用不對外: 以串流寫至與目標同資料夾之暫存檔, 讀寫兩端關閉後才改名就位; 任一步失敗者目標之前次內容不變


//ATOMIC_KEY, 令fsCopyFileCore、fsCopyFolderCore(皆限useSync為false)以copyAtomic寫入目標檔之鍵, 為模組內之Symbol, 只供套件內部於opt附上true(使用端之opt無此鍵, 不入公開文件); 未附者照舊直接寫入目標檔
const ATOMIC_KEY = Symbol('fsAtomicCopy')


//MAX_NAME, 取暫存名至多嘗試次數(與來源同層之項目同名者換名)
let MAX_NAME = 5


//tarErr, 就位前目標已非「不存在或一般檔案」時之錯誤: 連結為目標含連結之訊息, 資料夾為代碼EISDIR(同copyTarOf), 其他(特殊項目)為代碼EINVAL
function tarErr(kind) {
    if (kind === 'link') {
        return fsStateErr(MSG_COPY_TAR_LINK, 'EINVAL')
    }
    let code = kind === 'dir' ? 'EISDIR' : 'EINVAL'
    return fsStateErr(opFailedMsg(code), code)
}


//tmpNameFree, 取暫存名: 來源同層不得有同名之項目(該項目之目標即為此路徑); 強制終止而留下之暫存檔因此恆為來源所無, 由下一次差異同步當成目標多出之項目移除; 來源讀不到狀態者不採用該名
function tmpNameFree(fpSrc, fpTar, { fs, path }) {
    let tmp = ''
    for (let i = 0; i < MAX_NAME; i++) {
        tmp = tmpPathOf(fpTar, tmp)
        let name = tmp.slice(siblingOf(tmp, '', path).length)
        if (entryOf(siblingOf(fpSrc, name, path), { fs }).kind === 'none') {
            return tmp
        }
    }
    throw opFailedErr('EEXIST')
}


//copyAtomic, 複製單一檔案, 回傳Promise, resolve是否有寫入(false為目標即來源本身而不寫), 失敗reject原錯誤(原值, 由呼叫端之淨化點處理); 上層資料夾須已存在
//  暫存檔以排他方式('wx')建立: 同名項目已存在(EEXIST)者非本次建立, 不清除; 其餘失敗皆清除, 清除失敗者留待下一次差異同步移除
//  就位經commitTmpAsync(每次嘗試前重判目標種類與暫存檔之識別, 占用類錯誤重試之次數與間隔同原子寫檔, 等待期間不阻塞事件迴圈), 仍失敗即拋錯, 不改為直接覆寫
//  目標為連結數大於1且唯讀之檔案者, Windows不能以改名取代(EPERM), 經commitReplace先移開目標此一名稱再就位(失敗則移回): 原即以移除該名稱而可寫入者維持可寫入; 其他硬連結之內容與屬性不變
async function copyAtomic(fpSrc, fpTar, { fs, path }) {

    //tar, 目標即來源本身者不寫; 目標為資料夾、來源已非檔案者拋錯
    let tar = copyTarOf(fpSrc, fpTar, { fs })
    if (tar.same) {
        return false
    }

    //st, 供_fsSafe之就位與清除使用
    let st = newState()
    st.fs = fs
    st.tmp = tmpNameFree(fpSrc, fpTar, { fs, path })

    try {

        //copyByStream, 讀寫兩端皆關閉後才落定
        let seen = { errWrite: null }
        try {
            await copyByStream(fpSrc, st.tmp, { fs, excl: true, seen })
        }
        catch (err) {
            if (codeOf(seen.errWrite) === 'EEXIST') {
                st.tmp = ''
            }
            else {
                st.tmpId = ownedId(st.tmp, fs)
            }
            throw err
        }
        st.tmpId = ownedId(st.tmp, fs)

        //commit
        if (tar.hard && tar.readOnly) {
            commitReplace(st.tmp, fpTar, { isDir: false, exists: true, avoid: st.tmp, expectId: tar.id, fromId: st.tmpId, tarErr }, st)
        }
        else {
            await commitTmpAsync(st.tmp, fpTar, st, tarErr)
        }
        st.tmp = ''

    }
    finally {
        if (st.tmp !== '') {
            removeOwned(st.tmp, false, st, st.tmpId)
        }
    }

    return true
}


export {
    ATOMIC_KEY
}
export default copyAtomic
