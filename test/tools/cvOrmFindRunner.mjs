//cvOrmFindRunner.mjs: 於限額子行程執行 cvOrmFind 之極大輸入案例(R-FIND-01), 實作若依輸入宣稱之大小配置記憶體或迭代, 會耗盡記憶體或無法結束
//  約定同runChildCase: node [--expose-gc] [--max-old-space-size=N] cvOrmFindRunner.mjs <caseName>, 結果以一行'@@R@@'開頭之JSON輸出至stdout
//  caseName: '<kind>:<數字>'
//    dag:N      共享參照指數展開(深度N之{$and:[x,x]}), 應於節點預算內拒收
//    deep:N     深度N(極深)之$and鏈, 應於深度上限拒收且不因遞迴而堆疊溢位
//    inlen:N    $in為length讀得N之Proxy陣列, 應於長度上限拒收而不配置不迭代
//    sparse:N   $in為new Array(N)之稀疏陣列, 同上
//    andlen:N   $and為length讀得N之Proxy陣列
//    keys:N     頂層物件含N個自有鍵, N超過節點上限時應直接拒收
//    lenkey:N   {length:N,a:1}: length為一般欄名, 不得依length迭代, 應接受且複本保留length值
//    str:N      欄值為長度N之字串, 字串長度不另限, 應接受
//    many:N     N個欄位等值, N為節點上限內之最大值時應接受
//    taproto:N  原型改為null之N位元組Uint8Array, 應於列舉自有索引鍵之前拒收(列舉會依元素數配置鍵而耗盡記憶體)
//    shared:N:L {name:{$in:[s,s,...]}}: 同一個長度L之字串被引用N次(碼元總長N*L), 應接受; 結構化複製對重複字串每次皆寫出並讀回,
//               記憶體與總長成正比, 故逾門檻不複製(規則16)
import cvOrmFind from '../../src/cvOrmFind.mjs'


let caseName = process.argv[2] || ''
let [kind, sn, sl] = caseName.split(':')
let n = Number(sn)

//mk, 依種類建構輸入(m為規模, l為shared之字串長度)
let mk = (m, l) => {
    let inp
    if (kind === 'dag') {
        let x = { g: 'A' }
        for (let i = 0; i < m; i++) {
            x = { $and: [x, x] }
        }
        inp = x
    }
    else if (kind === 'deep') {
        let o = { g: 'A' }
        for (let i = 0; i < m; i++) {
            o = { $and: [o] }
        }
        inp = o
    }
    else if (kind === 'inlen' || kind === 'andlen') {
        let op = kind === 'inlen' ? '$in' : '$and'
        let arr = new Proxy([], {
            get(t, k, r) {
                return k === 'length' ? m : Reflect.get(t, k, r)
            }
        })
        inp = kind === 'inlen' ? { name: { [op]: arr } } : { [op]: arr }
    }
    else if (kind === 'sparse') {
        inp = { name: { $in: new Array(m) } }
    }
    else if (kind === 'keys') {
        inp = {}
        for (let i = 0; i < m; i++) {
            inp['f' + i] = i
        }
    }
    else if (kind === 'lenkey') {
        inp = { length: m, a: 1 }
    }
    else if (kind === 'str') {
        inp = { name: 'x'.repeat(m) }
    }
    else if (kind === 'taproto') {
        inp = Object.setPrototypeOf(new Uint8Array(m), null)
    }
    else if (kind === 'shared') {
        let str = 'x'.repeat(Number(l))
        inp = { name: { $in: Array.from({ length: m }, () => str) } }
    }
    else if (kind === 'many') {
        inp = {}
        for (let i = 0; i < m; i++) {
            inp['f' + i] = i
        }
    }
    else {
        throw new Error('unknown case: ' + caseName)
    }
    return inp
}

//第167項: 同一行程內量同種類之較小規模(twin)之CPU時間(cpuSmall, 行程user+system微秒, 先暖機一次再取3次最小)與受測規模之CPU時間(cpuBig), 供測試比較複雜度(不以牆鐘門檻); 兩規模皆取3次最小; 小規模之量測與受測規模之重跑皆置於heapMB量測之後, 不汙染heapMB
//  twin之選法: 受測規模於上限(深度32、節點10萬、陣列1000/10000、非一般物件等)被拒收者, 取同種類而規模小得多、同樣被拒收之輸入(正確實作之處理量由上限決定, 與輸入宣稱之大小無關, 比約1;
//  依輸入大小配置或走訪者之比為規模比); 被接受者(lenkey、str、shared、many)取同種類之小輸入(lenkey為length=3、str為5碼元、shared為同引用數而字串長10)或1/10之規模(many, 線性比約10)
//  無「同路徑且較小」之twin者回null(不量cpuSmall, 測試改由拒收訊息與heapMB等決定性斷言負責; ws836外審sol #11): dag之深度逾上限者(dag:40以深度拒收, 而dag:18以節點預算拒收, 路徑不同)、
//  andlen之受測規模不大於2000者(andlen:1001已是剛逾上限之最小規模)、str(5碼元與5000000碼元分處結構化複製門檻兩側, 路徑不同)
let twinOf = () => {
    if (kind === 'dag') {
        return n <= 25 ? mk(18) : null //2^18=26萬節點, 同為節點預算內拒收; 深度逾上限者無同路徑之較小規模
    }
    if (kind === 'andlen' && n <= 2000) {
        return null
    }
    if (kind === 'str') {
        return null
    }
    if (kind === 'deep') {
        return mk(100) //同為深度上限拒收
    }
    if (kind === 'inlen') {
        return mk(20000) //逾$in上限10000而拒收
    }
    if (kind === 'sparse') {
        return mk(20000)
    }
    if (kind === 'andlen') {
        return mk(2000) //逾$and上限1000而拒收
    }
    if (kind === 'keys') {
        return mk(100001) //剛逾節點上限10萬而拒收
    }
    if (kind === 'lenkey') {
        return mk(3)
    }
    if (kind === 'taproto') {
        return mk(100000)
    }
    if (kind === 'shared') {
        return mk(n, 10)
    }
    return mk(Math.floor(n / 10)) //many
}
let inp = mk(n, sl)

if (typeof global.gc === 'function') {
    global.gc()
}
let h0 = process.memoryUsage().heapUsed
let t0 = process.hrtime.bigint()
let c0 = process.cpuUsage()
let out = { kind, n, ok: false, err: '', keys: [], lengthKept: false }
let r = null
try {
    r = cvOrmFind(inp)
    out.ok = true
}
catch (err) {
    out.err = String(err && err.message)
}
//CPU與堆積之取樣緊接於cvOrmFind回傳或拋錯之後, 結果之檢查(列鍵)置於取樣之後, 不計入(ws836外審sol #12)
let cu = process.cpuUsage(c0)
let cpuBigs = [cu.user + cu.system]
out.ms = Number(process.hrtime.bigint() - t0) / 1e6
out.heapMB = (process.memoryUsage().heapUsed - h0) / 1048576
if (out.ok) {
    let ks = Object.keys(r)
    out.keys = ks.length <= 10 ? ks : [`<${ks.length} keys>`]
    out.lengthKept = r.length === n
}
//cpuOnce, 量cvOrmFind執行一次之行程CPU時間(微秒, 拒收者同計), 輸入須由呼叫端先建好, 故建構不計入
let cpuOnce = (v) => {
    let c = process.cpuUsage()
    try {
        cvOrmFind(v)
    }
    catch (err) {
    }
    let d = process.cpuUsage(c)
    return d.user + d.system
}
//受測規模亦取3次之最小(第1522項, 同小規模): 只量1次時, 全機忙碌造成之膨脹只進分子. 第1次即上面量heapMB者, 其後另跑2次只量CPU, 輸入每次重建; 先放開第1次之輸入與結果, 使堆積不因重跑而疊加
inp = null
r = null
for (let i = 0; i < 2; i++) {
    cpuBigs.push(cpuOnce(mk(n, sl)))
}
out.cpuBigs = cpuBigs
out.cpuBig = Math.min(...cpuBigs)
//小規模(twin)之量測置於heapMB量測之後(先跑會改變堆積配置之節奏而使heapMB增量變大), 先暖機一次再取3次最小; 無同路徑之較小規模者為null
let cpuSmall = null
if (twinOf() !== null) {
    cpuSmall = Infinity
    cpuOnce(twinOf())
    for (let i = 0; i < 3; i++) {
        cpuSmall = Math.min(cpuSmall, cpuOnce(twinOf()))
    }
}
out.cpuSmall = cpuSmall
console.log('@@R@@' + JSON.stringify(out))
