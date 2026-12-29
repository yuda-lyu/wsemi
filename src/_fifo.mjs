//本檔為內部使用, 不由index匯出: 先進先出之清單, 取出以指標前移(不搬移其餘元素), 供queue與_yieldTask共用


//COMPACT_MIN, 已取出之格數達此值且過半時才截去, 使截去之成本攤於每次取出為固定
let COMPACT_MIN = 1024


/**
 * 建立先進先出之清單，內部共用不對外
 *
 * 陣列以splice(0,1)取出者每次搬移其餘元素，逐一取完之成本隨個數平方成長；本清單取出只前移指標，已取出之格立即清空(不保留對元素之參照)，過半時才截去
 *
 * @returns {Object} 回傳物件：push(v)加入尾端，shift()取出最前者(空時回undefined，須先以size()判定)，size()為目前個數，toArray()為目前全部元素之新陣列，clear()清空
 */
function fifo() {
    let vs = []
    let head = 0

    function push(v) {
        vs.push(v)
    }

    function shift() {
        if (head >= vs.length) {
            return undefined
        }
        let v = vs[head]
        vs[head] = undefined
        head += 1
        if (head === vs.length) {
            vs = []
            head = 0
        }
        else if (head >= COMPACT_MIN && head * 2 >= vs.length) {
            vs = vs.slice(head)
            head = 0
        }
        return v
    }

    function size() {
        return vs.length - head
    }

    function toArray() {
        return vs.slice(head)
    }

    function clear() {
        vs = []
        head = 0
    }

    return { push, shift, size, toArray, clear }
}


export default fifo
