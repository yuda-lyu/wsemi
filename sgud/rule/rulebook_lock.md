# 規則帳本:跨行程之鎖

本檔為 `rulebook.md` 之分冊(2027-01-03 新增),總說明與索引見該檔.

## R-FS-LOCK-01 `fsAcquireLock(fd, opt)`: 以作業系統之檔案鎖表示持有,不以行程編號或時間推論(2027-01-03)

- **依據**: 使用者 2027-01-02 裁示收錄(R-SCOPE-01 判準 1: 多個自有套件各自以鎖檔、心跳或行程編號推論存活).以推論者有三種失效: 持有者當掉後行程編號被重用而永遠取不到;持有者暫停或長時間同步計算而被誤判為已死;清除殘留時兩方同時取得.作業系統之檔案鎖隨持有者結束而釋放,三者皆不發生.
- **單一實作**: `src/fsAcquireLock.mjs`.沒有 `Core` 版(鎖檔須由 `node:sqlite` 直接開啟,無從注入 fs).
- **規則**:
  1. **持有**: 對 `<fd>/lock` 以 `node:sqlite` 之 `DatabaseSync` 執行 `BEGIN EXCLUSIVE` 而不提交;釋放即關閉連線.鎖檔恆為 0 位元組,不刪除、不改名、不截斷(刪除重建者兩方各持有不同之檔案).
  2. **同一交易內寫入**: `BEGIN EXCLUSIVE` 後接 `PRAGMA user_version=1`.鎖檔不可寫時 `BEGIN EXCLUSIVE` 只取得讀取鎖而不報錯,少了寫入兩方會同時取得;寫入使其得唯讀之錯誤(`E_LOCK_READONLY`).
  3. **`PRAGMA journal_mode=MEMORY`** 先於交易: 不產生 `-journal` 檔,被強制結束後鎖夾不留殘檔.
  4. **遇占用**: 一律以單調時鐘之實際經過時間重試至少 50 毫秒(`opt.waitMs` 較大者依其值),不看 `holder.json`,不用 `DatabaseSync` 之 `timeout`(Windows 上實際等待遠超過所給之值).前 50 毫秒內每 4 次嘗試才等待一次(Windows 上等待 1 毫秒實際約 15 毫秒,每次皆等待者只有三四次嘗試),其後每 50～100 毫秒一次.
  5. **查看(`opt.peek`)**: 以唯讀開啟並讀取一次,只於讀取之瞬間持有共用之讀取鎖;查看者之間不互斥,也不建立鎖檔.不取獨占鎖.
  6. **`holder.json`**: 只在持有期間改寫,先寫 `holder.json.tmp` 再改名;正常釋放時先刪除它,再釋放鎖.只供顯示與 `took`,不作為是否有人持有之依據.讀寫遇占用類錯誤碼者重試至多 2 秒;仍失敗者釋放鎖並回錯誤.
  7. **`took`**(陣列,由舊至新): 取得時 `holder.json` 仍在,代表前手未正常釋放;其所載之更前手一併帶入,再寫入自己之紀錄,故未 `release()` 即結束者逐次累積.**某次 `release()` 成功即清空**,視為已處理完畢.`holder.json` 無法解析者仍算一筆,各鍵為 `null`.至多 10,000 筆,捨去最舊者.
  8. **失鎖**: `isHeld()` 與 `release()` 皆先判定: 鎖檔不存在或 `ino` 已不同、`holder.json` 載有他人之 `token`、Linux 之 `/proc/locks` 已沒有本行程對該檔之寫入鎖.判定只取狀態,不開啟鎖檔(Linux、macOS 上本行程開啟再關閉鎖檔即失鎖).`/proc/locks` 於取得當下查不到者(沒有 `/proc`、容器隱藏)其後不以之判斷.
  9. **`release()`**: 恆為同步;`{ success: 'released' }` 或 `{ error }`,已失鎖者代碼 `E_LOCK_LOST` 且不刪 `holder.json`(可能已屬他人).不論結果為何皆關閉連線;重複呼叫回傳第一次之同一物件.`isHeld()` 無法確認者回 `false`.
  10. **不支援者不得回 `E_LOCKED`**: 沒有 `node:sqlite` 為 `E_NO_SQLITE`;檔案系統不支援(SQLite 之 `IOERR`、`PROTOCOL`、`NOLFS`,及 macOS 上出現 `lock.lock`)為 `E_LOCK_UNSUPPORTED`;其餘(鎖檔不是本函數所建等)為 `E_LOCK_FAILED`.被占用者只有 `E_LOCKED`,另帶 `holder`.
  11. **載入**: `node:sqlite` 只於呼叫當下以 `process.getBuiltinModule` 取得,不得靜態匯入: 瀏覽器與沒有該模組之環境須照常載入本套件.
  12. **丟棄回傳值**: 連線登記於模組內之表,直到 `release()`;呼叫端未保留回傳物件者,垃圾回收不得釋放鎖.
  13. **參數**: `fd` 無效或為受保護位置者回說明字串;`opt.peek` 給了而非布林值者亦然(只要查看者若改為取得,即無人釋放);`opt.waitMs`、`opt.useSync` 無效者用預設.路徑於呼叫當時轉為絕對,再以 `path.toNamespacedPath` 處理逾 260 字元者.
  14. 取得後以 `utimes` 更新鎖檔時間,使依時間清理者不致視為舊檔;失敗不影響持有(非擁有者不得改時間).
- **適用前提**(JSDoc 同載): `fd` 專供此鎖;本機磁碟;只在呼叫此函數者之間互斥;不同帳號共用者兩檔皆須可寫.
- **盤點**: `git grep -n --untracked -e "node:sqlite" -- src`,只有 `fsAcquireLock.mjs`;其內取得模組者只有 `getDatabase` 一處.
- **測試**: `test/fsAcquireLock.test.mjs`(互斥、釋放、誤取得、誤報占用、失鎖、紀錄檔、檔案與環境、參數);共用夾具 `test/tools/fsLockKit.mjs`(`startPeer` 另一方行程;`race` 多行程反覆競爭並強制結束)、`fsLockChild.mjs`、`fsLockRacer.mjs`.`race` 之鑑別力以拿掉規則 2 之副本證明: 該副本於唯讀之鎖檔測得重疊持有.
- **實測**(2027-01-03): Windows 11、Linux 容器(1.5 核心)各取得 2,100 次並隨機強制結束持有者,重疊持有 0、停滯 0.Linux 上他帳號所建而不可寫之鎖檔: 取得為 `E_LOCK_READONLY`,查看照常.
- **已知限制**:
  1. macOS 未實測.
  2. 一方以不留間隔之迴圈查看時,只試一次之取得者仍有極少數會得 `E_LOCKED`(Windows 實測: 一個查看者 0／1,523,三個同時查看約 1%).
  3. 網路磁碟不可用: 部分情形 SQLite 回報占用而非不支援.
  4. `fd` 之絕對路徑以 UTF-8 位元組計,Windows 至多約 1,000、Linux 至多約 490(SQLite 之上限).
  5. Linux、macOS 上本行程之其他程式開啟再關閉鎖檔時鎖即解除,只能於事後由 `isHeld()`、`release()` 得知.
  6. Node.js 24 之部分版本首次載入 `node:sqlite` 時印實驗性功能之警告.
- **變更紀錄**: 2027-01-03 新訂並實作(晚於 1.9.138).
