import readNewKey from './_optNewKey.mjs'


//本檔為內部使用, 不由index匯出: fs列舉之opt.excludeNames(排除之資料夾名稱)之單一讀取(排程第895項B9)


//readExcludeNames, 回傳{ err, names }: names為Set或null(未給); 決定列舉範圍之鍵, 給了而非「非空字串之陣列」即回訊息(不視為未給); 元素於此讀為快照
function readExcludeNames(opt) {
    let names = null
    let check = (v) => {
        if (!Array.isArray(v)) {
            return false
        }
        //依索引取元素(不經迭代器: 自訂迭代器不得改變排除範圍)
        let c = []
        for (let i = 0; i < v.length; i++) {
            c.push(v[i])
        }
        if (!c.every((s) => typeof s === 'string' && s !== '')) {
            return false
        }
        names = new Set(c)
        return true
    }
    let r = readNewKey(opt, 'excludeNames', check, 'an array of non-empty strings')
    return { err: r.err, names }
}


export default readExcludeNames
