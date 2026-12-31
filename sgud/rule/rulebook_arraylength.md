# 規則帳本: 陣列 Proxy 之 length(R-ARRAY-LENGTH-01,排程第 845 項②、第 867 項,2026-12-04)

## R-ARRAY-LENGTH-01 收陣列而照 `length` 走訪之非同步流程與子程序參數,須先確認 `length` 可信

背景: 陣列 Proxy(`Array.isArray` 為 true)之 `get` 陷阱可回任意 `length`: `NaN` 使走訪成空而照常成功,少報使其後元素靜默略過(`fsMergeFiles` 即只合併前段並刪除該段切片),非法值使引擎 `RangeError` 外洩.

### 規則

1. `length` 須為合法陣列長度(原始數字、整數、0~2^32-1),且不小於 `Object.getOwnPropertyDescriptor(arr, 'length')` 所示(2026-12-31 ws2063,晚於 1.9.133;原為不小於自有可列舉索引鍵所示,須列出全部鍵);真陣列恆成立.依據: `length` 為真陣列不可重新設定之自有屬性,Proxy 之屬性描述陷阱不能隱藏它,只攔截 `get` 者之描述即實際長度.單一擁有者 `src/_arrayLength.mjs`(`isArrayLengthOk(arr, n)` 收呼叫端已讀得之值;`readLength(arr)` 讀一次並檢核,不可信或讀取拋錯回 `null`;`typedLen` 為型別陣列之內建長度存取器).對外為 `arrLength(v)`(收真陣列與型別陣列,不可用者回 `null`,不拋錯),與內部為同一份判定.不複製陣列: 元素仍照原順序逐一讀取、逐一使用(blob 系取一個即啟動一個之讀取).
2. `length` 之檢核值只讀一次即為走訪所用之值;例外 `fsMergeFilesCore` 只在入口檢核(其後之走訪與 `some`、`chkParts` 逐次讀 `length`,避免偽陣列物件與合併中變動之陣列行為改變),入口另拒讀得 0 者(`isearr` 讀得非 0 而檢核時讀得 0).
3. 不可信者以該函數既有之「容器無效」固定訊息走其失敗通道(不回顯值),不呼叫任何任務、不讀寫檔案、不啟動子程序;pm 系之先行產生原生 Promise 元素逐一包 try 標記已處理(某元素讀取拋錯不改拒絕值、不影響其餘).
4. 只套於真陣列(`Array.isArray`)分支;以 `Symbol.toStringTag` 偽稱 Array 之物件行為不變.

### 盤點指令

`git grep -n -E "isArrayLengthOk|readLength|pmReadItems\(|snapArgs\(" -- src`

### 站點全集與判準(2026-12-04)

判準(同形): 以 `isarr`／`Array.isArray` 收呼叫端陣列、再照其 `length` 走訪(含展開 `[...arr]`)之 pm 系／非同步函數,含其傳給子程序之參數陣列.

| 站點 | 失敗訊息 | 狀態 |
|---|---|---|
| `importResources`(`pathItems`) | `invalid pathItems: must be a non-empty string, an object or an array of them` | 已套(第 845 項②) |
| `pmSeries`、`pmMap`(`rs`;經 `_pmReadItems`) | `invalid rs: must be an array or an object` | 已套 |
| `pmChain`(`pms`;經 `_pmReadItems`) | `invalid pms: must be an array` | 已套 |
| `blobs2u8arrs`、`blobs2b64s`(`bbs`) | `invalid bbs: must be an array` | 已套(原 lodash `map` 照 `length`) |
| `files2data`(`files`) | `invalid files: must be an array of File` | 已套 |
| `fsMergeFilesCore`／`fsMergeFiles`(`fpsIn`) | `invalid fpsIn: must be a non-empty array` | 已套 |
| `fsIsPathOverlapCore`／`fsIsPathOverlap`(`ps`) | `invalid ps: must be an array of non-empty strings without NUL characters` | 已套(第 1461 項;少報即其後路徑略過而回 `false`) |
| `fsAppendLineCore`／`fsAppendLine`(`text`;經 `readLength`) | `invalid text: must be a non-empty string or a non-empty array of non-empty strings` | 已套(2026-12-24;少報即其後各列略過而回成功) |
| `mdTable`(`heads`、`rows`、各列;經 `readLength`) | `invalid heads: must be a readable array`、`invalid rows: must be a readable array`、`invalid rows[i]: must be a readable array` | 已套(2026-12-24;同步函數,少報即其後之欄或列被漏列) |
| `genFspObj`(`files`;`toList`) | `invalid files: must be a FileList or an array` | 已套(2026-12-23 ws1526;少報即其後之檔案被漏列而讀取端得「不存在」) |
| `execCli`／`execCliSession`／`execCliJsonRpc` 之 `args`(`_execSnap.snapArgs`) | `invalid args: must be a readable array` | 已套(原只擋範圍與上限;少報與小數即以缺漏之參數啟動) |
| `execProcess` 之 `args` | `invalid args: must be an array or a string` | 已套(原 `NaN` 即以空參數啟動) |
| `execCliJsonRpc` 之 `requests` | `invalid requests: must be a readable array`(`errorType` `params`) | 已套 |
| `execCliJsonFile` 之 `opt.args` | `{ status: 'error', message: 'invalid opt.args: must be a readable array' }` | 已套(原展開照 `length`) |
| `cache` 之 `opt.inputs` | — | 不同形(原生展開) |
| Excel／資料轉換類(`getExcelU8ArrFromData`、`downloadExcelFileFromData` 等) | — | 不同形(資料轉換,非任務流程) |
| `fsEnsureBins` 之 manifest 內陣列 | — | 不同形(設定檔檢核) |

### 測試

`test/arrayLength.test.mjs`(含 exec 家族之真子程序案)、`test/arrLength.test.mjs`(對外之 `arrLength`)、`test/callbackErrors.test.mjs`〈importResources〉.指令: `npx mocha --no-parallel test/arrayLength.test.mjs test/callbackErrors.test.mjs --timeout 60000`.exec 案不以 `NaN` 實跑(修前版以空參數啟動 node 而等待 stdin).

### 已知限制

- Proxy 之 `get` 與 `getOwnPropertyDescriptor` 兩陷阱一致少報 `length` 者無從偵測(`length` 可寫者,語言規則允許描述之值不同於目標).以 `ownKeys` 陷阱隱藏索引鍵、以不可列舉之索引配合少報者,2026-12-31 起可偵測.
- 多報(大於實際元素而不超過上界)者與稀疏陣列無從分辨,照走訪(缺之元素依各函數既有處置).
- `fsMergeFilesCore` 之元素仍逐次讀取(元素為存取器者前後可不同,另有受保護路徑之再判);入口通過後其走訪仍逐次讀 `length`.
- 檢核之成本與元素數無關(2026-12-31 起;原須列出全部索引鍵,200 萬筆約 0.1 秒).

### 變更紀錄

- 2026-12-31(ws2063): 規則 1 改以屬性描述核對(破壞性變更第 257 項);新增公開函數 `arrLength`.附帶: `chkValues` 對屬性描述陷阱於某索引拋錯之陣列 Proxy,改報該元素(`invalid <name>[i]: must be a readable value`),原報整個容器.
- 2026-12-04(ws867、ws867b): ws867 套 `importResources`;ws867b 抽 `_arrayLength` 並套其餘站點(含外審指出之子程序參數與 `requests`);破壞性變更第 108 項.
- 2026-12-08(ws920a): 〈已知限制〉補不可列舉之索引配合少報 `length` 者無從偵測(`chkValues` 亦經 `_arrayLength`);改以 `Reflect.ownKeys` 列需裁示,本輪未改.
