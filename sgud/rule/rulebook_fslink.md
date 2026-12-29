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

## R-FS-DELETE-LINK-01 `fsDeleteFile` 之 `opt.deleteLink`: 只移除連結本身

- 恰為 `true` 而目標為連結(符號連結含懸空者、junction、掛載點型目錄連結)時移除該連結,不動其所指: `lstat` 為資料夾之掛載點型目錄連結以 `rmdirSync`(不遞迴),其餘以 `unlinkSync`.實體資料夾與特殊項目仍為錯誤;一般檔案與不存在者之結果不變.預設拒收連結.
- **測試**: `test/fsFollowLink.test.mjs`.
- **變更紀錄**(兩條): 2026-12-29 wa1929 新增;皆為新選項,非破壞.
