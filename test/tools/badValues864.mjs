//badValues864.mjs: 排程第864項新增函數之無效輸入軸(非字串、包裝物件、已撤銷之Proxy、讀取即拋錯之物件等), 案名以索引表示(不以String(v), 避免Symbol與已撤銷之Proxy拋錯)


function badValues() {
    let { proxy, revoke } = Proxy.revocable({}, {})
    revoke()
    let getterThrow = {}
    Object.defineProperty(getterThrow, 'disambiguation', {
        get() {
            throw new Error('getter')
        },
    })
    return [
        undefined, null, true, false, 0, 1, -1, NaN, Infinity, -Infinity, 1n, Symbol('s'),
        // eslint-disable-next-line no-new-wrappers
        '', ' ', 'abc', [], [1], {}, () => {}, new String('2019-01-01'), new Number(1), new Date(NaN),
        proxy, getterThrow,
    ]
}


export default badValues
