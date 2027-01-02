# 規則帳本(根路徑之判定、不分大小寫之檔名比對鍵)

2026-12-31 新建(ws2063).索引見 `sgud/rule/rulebook.md`.

## R-FS-ROOT-01 路徑是否為磁碟或網路分享之根: 單一判定 `fsIsRoot(fp)`

- **依據**: 刪除、清空、取代資料夾之函數須拒絕以整個磁碟或整個分享為對象,多個使用端各自寫一份而涵蓋之寫法不一(收錄判準 1).
- **規則**:
  1. 磁碟根(`C:\`、`C:/`,含 `\\?\`、`\\.\` 前綴)與不帶磁碟代號之磁碟區根(`\\?\Volume{…}\`、`\\?\GLOBALROOT\Device\HarddiskVolume<n>\`)、Linux 與 macOS 之 `/` 回 `true`.
  2. 網路分享之根(`\\伺服器\分享`,含 `\\?\UNC\`、`\\.\UNC\`)回 `true`,有無尾端分隔字元皆同.只有伺服器名者不是分享之根.
  3. 經 `.`、`..`、重複之分隔字元化簡後為上列者回 `true`.寫法已是根者不查檔案系統(不連線).
  4. `C:` 與相對路徑以實際所指判定,不因寫法而當成根.
  5. 寫法不是根者取實際位置再判: 連結、junction 指向根者,與掛載於資料夾之磁碟區(Windows: 實際位置與其上層不在同一磁碟區)回 `true`;Linux、macOS 之掛載點除非與 `/` 為同一資料夾,否則不是根.
  6. 不存在而寫法不是根者回 `false`;依執行平台解讀寫法.
  7. 非字串、空字串、純空白、含 NUL、讀不到實際位置者回 `false`,不拋錯.**`false` 不代表確定不是根**: 用於拒絕刪除者須另以 `fsGetEntryKind` 確認讀得到,JSDoc 附寫法.
  8. (晚於 1.9.137)磁碟區之裝置寫法與命名空間本身亦為根,前綴 `\\?\`、`\\.\`、有無尾端分隔、大小寫、`/` 皆同,只看寫法而不檢查是否存在.判定依據為 Windows 11 之唯讀開啟(`statSync`、列出前幾筆)與微軟文件所載之路徑命名:

     | 寫法(省略 `\\?\`) | 開啟結果 | 判定 |
     |---|---|---|
     | `BootPartition` | 與 `C:\` 相同之內容 | 根 |
     | `SystemPartition`、`HarddiskVolume<n>`、`Harddisk<n>Partition<m>`(m ≥ 1) | 同一磁碟區之內容;無權限者 `EPERM` | 根 |
     | `GLOBALROOT\Device\HarddiskVolume<n>`、`GLOBALROOT\Device\Harddisk<n>\Partition<m>` | 同上 | 根 |
     | `HarddiskVolumeShadowCopy<n>` | 本機沒有陰影複製,未實測;依文件 | 根 |
     | `HarddiskVolume` 起首之其他名稱 | 不存在之裝置名 | 亦視為根(保守: 只使拒收多一次) |
     | `UNC`、`GLOBALROOT` | 不能列出(`ENOENT`) | 根: 分別為各分享、各裝置之上層,不可能是要處理之資料夾,列入以使拒收者一併拒收 |
     | `pipe`、`PhysicalDrive<n>`、`NUL`、`Harddisk<n>Partition0` | 裝置 | 不是根;使用端另以 `chkPath(fp, name, { file: true })` 拒收 |

  9. (晚於 1.9.137)`opt.onlyText` 為 `true` 時只看寫法(規則 1～4、8),不呼叫 `fs` 之任何函數;規則 5 之連結與掛載看不出來而回 `false`.未給、`false`、無效者同預設;`opt` 於輸入檢查之後讀取,未給者不讀.
- **與 R-FS-PROTECTED-01 之分別**: `_fsProtected` 之 `isProtectedPath` 只依字面且範圍較廣(另含 `C:`、`\\伺服器`、裝置路徑、最末段為 `.` 或 `..`),用途為入口拒收而不是判定根,兩者不互相取代.
- **單一擁有者**: `src/_fsIsRoot.mjs`(`isRootWith(fp, { fs, path })`;根之切分用 `_winNameRule` 之 `segsOf`,實際位置用 `fsRealPathCore` 之 `realPathWith`);公開者 `src/fsIsRoot.mjs` 固定內建 `fs`、`path`.
- **測試**: `test/fsIsRoot.test.mjs`(規則 1～7;根、分享根與掛載以替身之 `fs` 判定,不對真正之網路位址操作);`test/fsIsRootOnlyText.test.mjs`(規則 8、9).
- **盤點指令**: Grep `isRootWith\(|segsOf\(.*\.length === 0` 於 `src/`;本套件內另需判定根者改呼叫 `isRootWith`.
- **已知限制**: 經裝置命名空間之其他別名指到磁碟區者(如 `\\?\Global\C:\`、`\\?\GLOBALROOT\GLOBAL??\C:\`、`\\?\GLOBALROOT\Device\BootDevice\`、有光碟之 `\\.\CdRom0\`)回 `false`;`chkPath` 之 `opt.file` 與刪除類函數之入口皆拒收此類寫法.
- **變更紀錄**: 2027-01-02 wl2135b 增規則 8、9(規則 8 使 `\\?\BootPartition\` 等寫法由 `false` 改為 `true`).

## R-NAME-FOLD-01 不分大小寫之檔名比對鍵: `foldFileName(name)`

- **依據**: 判斷兩個檔名於 Windows 是否為同一檔者,以整串 `toLowerCase()` 會依位置把 `Σ` 轉為 `σ` 或 `ς`,`toUpperCase()` 會使字數改變;多個使用端各自寫一份逐字轉換(收錄判準 1).
- **規則**:
  1. 逐碼位轉小寫;轉後長度改變者(如 `İ`)保留原字元.非字串回空字串.只處理文字,不查磁碟,不做 Unicode 正規化,不檢查是否為合法檔名.
  2. **方向**: 鍵相同而磁碟為兩檔者允許(使用端多擋一次),鍵不同而磁碟為同一檔者不允許(會覆蓋).以 Windows 11 之 NTFS 逐一建檔比對 3,048 個有大小寫之字元: 後者 0 對,前者 522 對(2026-12-31).
  3. **誤判為同一項即有害者不得只用本函數**(晚於 1.9.136): 「是否為同一目錄項」之判定,誤判為同一項即刪去清單所列須保留之項目(`fsSyncFolder` 之 `keepNames`),或把指向同層他項之連結當成原處而刪到他項.此類站點用內部之 `winNameKey`(`src/_fsParentDir.mjs`): 本函數與整串 `toUpperCase()` 之結果**皆相同**才算.磁碟上為同一項者兩者必皆相同;只用前者會把 `k` 與 U+212A 算成一項,只用後者會把 `ß` 與 `SS`、`ı` 與 `i` 算成一項.
     站點: `_fsLink`(連結是否指向原處)、`fsIsSameFileCore`(取不到檔案識別時之字面比對)、`fsSyncFolderCore`(`keepNames`)、`fsPathKey`(`fsMergeFiles` 之切片重複).測試: `fsParentDir`、`fsIsSameFileMissing`、`fsRealDirSibling`、`fsSyncFolderAtomic` 各 `.test.mjs`.
- **測試**: `test/foldFileName.test.mjs`.
- **變更紀錄**: 2026-12-31 ws2063 新增兩條(公開函數 `fsIsRoot`、`foldFileName`;只新增,非破壞).
