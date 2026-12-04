# 規則帳本:偽隨機數

本檔記 `pseudoRandom` 系與 `random` 系亂數之規則(索引見 `rulebook.md`).

## R-PRNG-01 偽隨機數一律經 `pseudoRandom` 之 MT19937,輸出以公開參考值與獨立實作驗(2026-12-04 ws885／ws885b,排程第 885 項,Gitea #287、#294)

提出端於 #294 建議之 R-PSEUDO-MT-01 併入本條,不另立.

- **規則 1(演算法)**:`pseudoRandom` 為 MT19937(`init_genrand` 播種、`genrand_int32`),換算用 `genrand_real2`(int32 / 4294967296,[0,1),解析度 32 位元);`mag01` 恆為 `[0x0, MATRIX_A]`.輸出須與參考值逐位相同:`init_genrand(5489)` 前 10 個為 3499211612、581869302、3890346734、3586334585、545404204、4161255391、3922919429、949333985、2715962298、1323567403,第 10000 個為 4123659995(ISO C++ 對 `mt19937` 之要求值);`init_genrand(1)` 前 10 個為 1791095845、4282876139、3093770124、4005303368、491263、550290313、1298508491、4290846341、630311759、1013994432.
  - 修前之缺陷(1.9.99 以前):`mag01 = new Array(0x9908b0df)`(單一數值引數是**長度**,得長度 2567483615 之空陣列),扭轉漏了與 `MATRIX_A` 之互斥或,輸出等同參考實作取 `mag = [0, 0]`,不是 MT19937(seed 5489 第 2 個為 3694752794).
  - **後果**:任何種子皆約自第 12,050 個輸出起,與相隔 7,264 次取值之前者相同(所測 10 個種子之最小週期即 7,264;seed 1、123、1733300000000 之 100 萬個只有約 1.89 萬個相異值,100 格卡方 1.1 萬～1.8 萬);`random` 家族共用一條每模組實例(通常每行程)一個之串流,故累計取值逾約 1.2 萬個後即重複(以**底層取值數**計,`randomsRange(0, 1, n)` 一次取 n 個).所測種子之前 624 與前 1 萬個卡方正常,故只取少量之用法看不出.固定種子 20 萬個 `u<0.5` 之旗標流:單點頻率 |z| 17.8(seed 7)、遊程 15.2(seed 123)、自相關 18.7(seed 2024).舊測試只斷言當時之輸出(現狀指紋),長期為綠.
  - 同形站點:`Grep "new Array\(" src` 之各處中,除此缺陷站外皆為長度意圖.
- **規則 2(亂數來源之單一出處)**:`random`(以載入時之毫秒時間戳播種)、`randomRange`／`randomsRange`／`randomIntRange`／`randomIntsRange`(經 `random`)、`pseudoRandomRange`／`pseudoRandomsRange`／`pseudoRandomIntRange`／`pseudoRandomIntsRange`／`pseudoRandomIntsNdpRange`(經 `pseudoRandom(seed)`)不另寫亂數演算法.
  - 刻意不套:`randomIntsNdpRange`(lodash `sampleSize`,`Math.random`)、`genID`(`Math.random`)、fs 系之暫存名與退避抖動(`Math.random`)——不需可重現,與種子無關.
- **規則 3(逐值產生器)**:需要「給種子 → 逐值取數」者用 `pseudoRandom(seed, true)`:每次呼叫回該種子之下一個值,各產生器各有獨立狀態,同種子同序列、前段不變,第 1 個值等於 `pseudoRandom(seed)`(`'start1'` 每次呼叫自增,不在此限).不另新增平行之亂數家族(可播種之亂數歸本套件;使用端不自寫).
- **規則 4(種子之收嚴,2026-12-04 ws885b,主控裁定;種子決定可重現性)**:只收 `'start1'`、有效數字(`isenum` 之原始數字:有限;小數、負數、超出 32 位元者照收,取 `seed >>> 0`)與字串(`str2hint` 取低 32 位;字串 `'123'` 與數字 123 不同;`''` → 0);省略與 `undefined` 為未給 → `'start1'`(行程內自 1 起每次呼叫加 1).其他(`null`、布林、NaN、±Infinity、BigInt、Symbol、包裝物件、物件、陣列、函數、Date、已撤銷之 Proxy)同步 `throw Error('invalid seed: must be a string or a valid number')`(V19、不回顯),先於任何產生與 `'start1'` 計數;不改用 `'start1'`(結果會隨呼叫次數而異,呼叫端以為可重現而實則不可).單一擁有者為 `pseudoRandom`,5 個 wrapper 原樣轉交(範圍參數先檢).
  - 數值之值域處置(負數、小數、超過 uint32)**維持**取整與模數語意:皆為決定性、可重現,收嚴無可重現性之效益;裁定亦明列「含既有之取整／模數語意」.
  - 收嚴前(1.9.99 與 ws885):`null`、布林、NaN、±Infinity、物件、陣列等成為種子 0;BigInt 與包裝物件依其文字.舊裁定「`seed` 為任意值」(`rulebook_judge_sites_r2e.md` ws426)自本條起不再適用.
- **盤點指令(可重跑)**:`Grep pattern="from '\./pseudoRandom\.mjs'|from '\./random\.mjs'" path=src`(除 `index.mjs` 外應只有上列 6＋4 站);`Grep pattern="mag01" path=src/pseudoRandom.mjs`;`Grep pattern="invalid seed" path=src`(只有 `pseudoRandom.mjs` 拋出,餘為 JSDoc).
- **測試**:`test/pseudoRandom.test.mjs`(參考實作先以公開參考值驗、`pseudoRandom` 與參考值及 BigInt 參考實作逐位相同〔數字與字串種子〕、不進入短週期、產生器獨立與前段、種子之取值與收嚴〔含 5 個 wrapper〕、統計粗查〔頻率、遊程、延遲 1～5、8、32、397、624 之自相關、100 格卡方〕與負對照)、`test/pseudoRandom*Range.test.mjs`、`test/random.test.mjs`(假時鐘後重新載入 `random.mjs` 比對載入時種子之串流;子行程固定時鐘,`random` 與四個 `random*Range` 逐值比對同一條參考串流逾 3 萬個,含不重複之斷言;執行器 `test/tools/randomFamilyRunner.mjs`).oracle:`test/tools/mt19937Ref.mjs`(BigInt,不用 JavaScript 之位元運算)、`test/tools/randOracle.mjs`;統計量 `test/tools/randStats.mjs`.**範圍函數之斷言取自參考值,不取當下輸出**.統計與週期之檢查窗須遠大於 1.2 萬(前數百個看不出缺陷).
- **下游之效度(模擬,2026-12-04)**:w-statistic `makeShifts` 每次自種子重起、只取數百個,不及週期化之起點;以修前、修後之產生器經 `opt.rng` 對照:①種子 0～19999 各自 1,000 個候選抽 5 個,20 格卡方 修前 23.0、修後 21.6(自由度 19,0.1% 臨界值 43.8);②段長 1,000、分數 AR(1)(φ = 0.95)對獨立之伯努利標記(p = 0.3)、位移 100 個、3,000 次、雙尾名目 5%,拒絕率 修前 4.57%、修後 4.03%.兩項皆未見偏寬鬆.逐次抽取逾約 1.2 萬個之用法不在此結論內.
- **已知限制**:MT19937 非密碼學安全;統計粗查(|z| < 4)只能擋明顯缺陷,不代替完整之隨機性檢定;`returnFun` 以真假值判定(非布林亦視為其真假值).範圍函數之換算式未改(2026-12-04 外審記下,屬既有):實數系於相鄰浮點之極窄或極寬範圍可回上界或 `Infinity`;整數系於安全整數邊界因浮點捨入而分佈不均(只以鉗制保證值域);`*IntsNdpRange` 依跨度配置整個陣列,極大跨度即拋 `RangeError` 或耗盡記憶體.
