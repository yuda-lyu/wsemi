//回呼回傳值是否為generator物件(含async generator), 內部共用不對外(R-CALLBACK-01)
//  generator函數(含async function*)之呼叫只回傳該物件而本體未執行, 其物件恆為真值; 以回傳值作布林或數值判定之站點須視為呼叫失敗
//  以內建標籤判定(跨realm皆成立); 判定拋錯(如已撤銷之Proxy)回false


function isGenObj(v) {
    if (v === null || typeof v !== 'object') {
        return false
    }
    try {
        let t = Object.prototype.toString.call(v)
        return t === '[object Generator]' || t === '[object AsyncGenerator]'
    }
    catch (err) {
        return false
    }
}


export default isGenObj
