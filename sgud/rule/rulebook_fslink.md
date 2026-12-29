# 規則帳本(目標為連結時之同意選項)

2026-12-29 新建;全部條目之索引見 `sgud/rule/rulebook.md`〈索引〉.寫入、改名、刪除類函數預設拒收連結目標(R-FS-ATOMIC-01、R-FS-SAFE-01、R-FS-ENTRY-01);本檔記使用端明示同意後之處置.

## R-FS-ATOMIC-03 `opt.followLink`: 寫入連結所指之檔而保留連結;`opt.name`: 訊息所用之參數名稱

- **依據**: 四個使用端套件各自先解析連結再呼叫原子寫入(2026-12-29,晚於 1.9.129).
- **適用**: `fsWriteTextAtomic`、`fsWriteBufferAtomic`(`opt.followLink`、`opt.name`)、`fsRenameFileSafe`(`opt.followLink` 只對 `fpNew`,且僅於 `opt.overwrite` 為 `true` 時有作用;`opt.nameOld`、`opt.nameNew`),與其 Core.
- **規則**:
  1. 只有原始布林 `true` 生效;未給者之行為、讀取次數與相依要求不變.
  2. 位置只解一次(`src/_fsSafe.mjs` 之 `followTarget`,經 `realPathWith`),其後之種類判定、暫存檔、就位與就位前之重判皆以此位置為準;連結於其間改指他處者不跟著改.暫存檔建於所指之檔之資料夾,故為同一磁碟區之改名.
  3. | 連結之情形 | 處置 |
     |---|---|
     | 指向一般檔案 | 取代所指之檔,連結保留;`success` 為所給之路徑 |
     | 懸空 | 於其所指之位置建立(上層資料夾依 `opt.createParent`) |
     | 循環、解析途中無權限 | `invalid fp: must be a file or not exist`,`EINVAL` |
     | 指向資料夾 | 同訊息,`EISDIR` |
     | (`fsRenameFileSafe`)所指即 `fpOld` | `invalid fpNew: must not be the same file as fpOld`,`EINVAL` |
  4. 解出之位置另經 Windows 名稱檢查(R-FS-WINNAME-01): 該處可能尚未存在而將建立.
  5. `name` 系之鍵只換訊息內之名稱,不影響判定;淨化同 `chkPath`(`_safeText`,64 字元),非非空字串者取預設名.
- **測試**: `test/fsFollowLink.test.mjs`(記憶體 fs 之 posix 與 win32 兩種語意、真實連結).
- **盤點指令**: Grep `src` 之 `followTarget(`: 定義一處,使用兩處(`_fsWriteAtomic`、`fsRenameFileSafeCore`).

## R-FS-ATOMIC-04 `opt.mtime`: 就位之前即設好修改時間,設不了者不就位

- **依據**: 使用端於寫檔後另以 `utimesSync` 設時間,其間讀到之檔帶現在之時間,設定失敗亦無從還原(2026-12-30,晚於 1.9.130;使用端回報).
- **適用**: `fsWriteTextAtomic`、`fsWriteBufferAtomic` 與其 Core;單一實作在 `src/_fsWriteAtomic.mjs`(`msOfTime`、`setMtime`).
- **規則**:
  1. 值為毫秒之有限數(可為小數、負數)或有效之 `Date`,於入口讀一次並取為數字;未給、`undefined`、`null` 不設定,亦不要求 `utimesSync`.
  2. **給了而無效者拒收,不視為未給**: NaN、Infinity、Invalid Date、字串、`opt` 不是一般物件而有此鍵等,寫入前即回 `invalid opt.mtime: must be a finite number of milliseconds or a valid Date`,不建立任何項目.順序在路徑與內容之後、相依之前.
  3. 對暫存檔設定,其後才改名: 目標自出現起即為此時間.設定失敗者不就位、清除暫存檔、回帶 `code` 之 Error,原檔不變.
  4. **設定後回讀核對**,相差逾 2 秒者為 `invalid opt.mtime: must be a time that the file system can store`(`EINVAL`).理由: Windows 之 Node 對 1970 年以前與 2106-02-07T06:28:16Z 以後之時刻不報錯而存成另一個時刻(差 2 的 32 次方秒);2 秒為 FAT 之單位.
  5. 負值以 `Date` 交給 `utimesSync`: Node 對負數字靜默改用現在.
- **實測**(Windows NTFS,3,000 個隨機時刻): 與所給相差最大 0.002 毫秒;改名後不變.
- **測試**: `test/fsWriteAtomicMtime.test.mjs`(四個函數).

## R-FS-DELETE-LINK-01 `fsDeleteFile` 之 `opt.deleteLink`: 只移除連結本身

- 恰為 `true` 而目標為連結(符號連結含懸空者、junction、掛載點型目錄連結)時移除該連結,不動其所指: `lstat` 為資料夾之掛載點型目錄連結以 `rmdirSync`(不遞迴),其餘以 `unlinkSync`.實體資料夾與特殊項目仍為錯誤;一般檔案與不存在者之結果不變.預設拒收連結.
- **測試**: `test/fsFollowLink.test.mjs`.
- **變更紀錄**(R-FS-ATOMIC-03 與本條): 2026-12-29 wa1929 新增;皆為新選項,非破壞.2026-12-30 wc1966 新增 R-FS-ATOMIC-04;新選項,非破壞.
