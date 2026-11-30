//fsWriteBufferAtomicRunner.mjs: fsWriteBufferAtomic.test.mjs與fsWriteBufferAtomicCore.test.mjs之子行程執行器, 模擬寫入暫存檔(或目標檔)寫到一半時行程被終止
//  node <runner> <caseName>; 目標檔路徑由環境變數WSEMI_BUFATOMIC_TARGET給定(測試檔建立與刪除); 寫一半後以離開碼7結束(process.exit模擬中止, 之後的清理與rename都不會執行)
//  案例: crashAtomic(原子寫入: 暫存檔寫一半即終止)、crashPlain(對照: 直接對目標檔以fs.writeFileSync寫一半即終止)、bareName(純檔名寫入子行程之工作目錄)
import fs from 'fs'
import fsWriteBufferAtomic from '../../src/fsWriteBufferAtomic.mjs'
import fsWriteBufferAtomicCore from '../../src/fsWriteBufferAtomicCore.mjs'


let caseName = process.argv[2]
let fp = process.env.WSEMI_BUFATOMIC_TARGET

//新內容(12位元組, 皆為不合法之utf-8起首或接續位元組), 寫入前半(4位元組)後立即終止
let NEW = Buffer.from([0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa, 0xfb])
let fsx = {
    ...fs,
    writeFileSync: (p, c, o) => {
        fs.writeFileSync(p, c.subarray(0, 4), o) //轉傳寫入選項(774b: 暫存檔以flag 'wx'排他建立, 替身不得丟掉)
        process.exit(7)
    },
}

if (caseName === 'bareName') {
    //純檔名(無資料夾部分)寫入工作目錄(測試檔以夾具資料夾為子行程之cwd)
    let r = fsWriteBufferAtomic('bare.bin', Buffer.from([0, 255, 128, 13, 10]))
    process.stdout.write('@@R@@' + JSON.stringify({ r: r.error ? { error: String(r.error) } : r }) + '\n')
    process.exit(0)
}
else if (caseName === 'crashAtomic') {
    fsWriteBufferAtomicCore(fp, NEW, { fs: fsx })
}
else if (caseName === 'crashPlain') {
    fsx.writeFileSync(fp, NEW) //非原子: 直接寫目標檔(對照)
}
else {
    throw new Error(`unknown case: ${caseName}`)
}
process.exit(0) //不應到達
