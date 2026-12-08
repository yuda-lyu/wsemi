//chkKindProbeRunner, 於子行程內以不同之執行環境(globalThis.process、process.getBuiltinModule)重新載入_chkKind, 回報其isBoxed之結果(排程第920項; 供test/chkValue.test.mjs)
//_chkKind於載入時取得util.types(取不到、拋錯、形狀不合者不採用, 改以內建valueOf之品牌檢查), 須以新模組實例(帶查詢字串之網址)才會重新探測
//改動process只在本子行程內, 每案載入後立即還原; 結果以一行JSON輸出
//用法: node test/tools/chkKindProbeRunner.mjs <_chkKind.mjs之file URL>

let url = process.argv[2]
let P = globalThis.process
let gb0 = P.getBuiltinModule

//fakeTypes, 若被採用則任何值皆判為包裝物件(與品牌檢查之結果可分辨)
let fakeTypes = { isProxy: () => true, isBoxedPrimitive: () => true }
let fnTypes = Object.assign(function() {}, fakeTypes)
let fnUtil = Object.assign(function() {}, { types: fakeTypes })

//VS, 受測值: 一般物件、陣列、原始值、包裝物件、原型為null之包裝物件
let VS = () => [{}, [], 1, new Number(1), Object.setPrototypeOf(new String('y'), null)] // eslint-disable-line no-new-wrappers

let withGb = (gb) => () => {
    P.getBuiltinModule = gb
    return () => {
        P.getBuiltinModule = gb0
    }
}
let withProcess = (v) => () => {
    globalThis.process = v
    return () => {
        globalThis.process = P
    }
}

let cases = {
    noGb: withGb(undefined),
    gbThrows: withGb(() => {
        throw new Error('probe')
    }),
    utilIsFunction: withGb(() => fnUtil),
    typesIsFunction: withGb(() => ({ types: fnTypes })),
    typesNoIsProxy: withGb(() => ({ types: { isBoxedPrimitive: () => true } })),
    typesNoIsBoxed: withGb(() => ({ types: { isProxy: () => true } })),
    thisNotProcess: withGb(function() {
        return this === P ? { types: {} } : { types: fakeTypes }
    }),
    processIsFunction: withProcess(Object.assign(function() {}, { getBuiltinModule: () => ({ types: fakeTypes }) })),
    adopted: withGb(function() {
        return this === P ? { types: fakeTypes } : { types: {} }
    }),
    real: () => () => {},
}

let seq = 0
let out = {}
for (let k of Object.keys(cases)) {
    let restore = cases[k]()
    let K = null
    try {
        K = await import(`${url}?probe=${++seq}`)
    }
    catch (err) {
        out[k] = `import failed: ${err && err.name}`
    }
    finally {
        restore()
    }
    if (K !== null) {
        try {
            out[k] = VS().map((v) => K.isBoxed(v))
        }
        catch (err) {
            out[k] = `isBoxed threw: ${err && err.name}`
        }
    }
}
console.log(JSON.stringify(out))
