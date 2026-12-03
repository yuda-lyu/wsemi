//slotEnvRunner.mjs: isblob、isfile 於不同執行環境(無全域File、無全域Blob、載入後才提供Blob、載入後全域被換掉)之案例執行器(第836項)
//  約定同runChildCase: node slotEnvRunner.mjs <caseName>, 結果以一行'@@R@@'開頭之JSON輸出至stdout
//  以子行程執行: 各案須於匯入受測模組之前改動全域(模組於載入時取得內建存取器)
import { Blob as BufBlob, File as BufFile } from 'buffer'

let caseName = process.argv[2]

let out = (o) => {
    console.log('@@R@@' + JSON.stringify(o))
}

let imp = async () => {
    let isblob = (await import('../../src/isblob.mjs')).default
    let isfile = (await import('../../src/isfile.mjs')).default
    return { isblob, isfile }
}

let fakeTag = (t) => ({ [Symbol.toStringTag]: t })

let cases = {

    //Node 18之情形: 全域無File(buffer模組仍有File); isfile退為「真Blob且內部標籤為[object File]」
    noGlobalFile: async () => {
        delete globalThis.File
        let { isblob, isfile } = await imp()
        let fl = new BufFile(['ab'], 'a.txt')
        let bb = new BufBlob(['ab'])
        let bbTagFile = Object.defineProperty(new BufBlob(['x']), Symbol.toStringTag, { value: 'File' })
        return {
            hasGlobalFile: typeof globalThis.File,
            file: isfile(fl),
            blob: isfile(bb),
            fakeTagFile: isfile(fakeTag('File')),
            blobTaggedFile: isfile(bbTagFile), //退路之已知限制: 真Blob而自設File標籤者通過
            plain: isfile({}),
            nul: isfile(null),
            isblobOfFile: isblob(fl),
        }
    },

    //全域無Blob與File: 一律為false(含buffer模組之真Blob, 及偽造標籤者)
    noGlobalBlob: async () => {
        delete globalThis.Blob
        delete globalThis.File
        let { isblob, isfile } = await imp()
        return {
            blob: isblob(new BufBlob(['ab'])),
            fileAsBlob: isblob(new BufFile(['ab'], 'a.txt')),
            fakeTagBlob: isblob(fakeTag('Blob')),
            file: isfile(new BufFile(['ab'], 'a.txt')),
            fakeTagFile: isfile(fakeTag('File')),
        }
    },

    //載入時無Blob、File, 載入後才提供(呼叫時再取存取器)
    lateGlobal: async () => {
        delete globalThis.Blob
        delete globalThis.File
        let { isblob, isfile } = await imp()
        let before = isblob(new BufBlob(['ab']))
        globalThis.Blob = BufBlob
        globalThis.File = BufFile
        return {
            before,
            blob: isblob(new BufBlob(['ab'])),
            file: isfile(new BufFile(['ab'], 'a.txt')),
            fileOfBlob: isfile(new BufBlob(['ab'])),
            fakeTagBlob: isblob(fakeTag('Blob')),
            //以下兩者與「標籤退路」之結果相反, 證明延後出現之File.prototype.name已被取得(ws836外審sol #16)
            fileTaggedBlob: isfile(Object.defineProperty(new BufFile(['x'], 'b'), Symbol.toStringTag, { value: 'Blob' })),
            blobTaggedFile: isfile(Object.defineProperty(new BufBlob(['x']), Symbol.toStringTag, { value: 'File' })),
        }
    },

    //載入前全域Blob、File即為polyfill(存取器不做品牌檢查, 對任何物件皆回值): 自檢不合而不採用, 一律為false, 不使一般物件通過(ws836外審sol #1)
    polyBeforeLoad: async () => {
        class PolyBlob {
            constructor() {
                this.n = 0
            }

            get size() {
                return 0
            }
        }
        class PolyFile extends PolyBlob {
            get name() {
                return 'p'
            }
        }
        globalThis.Blob = PolyBlob
        globalThis.File = PolyFile
        let { isblob, isfile } = await imp()
        let r = {
            plainAsBlob: isblob({}),
            plainAsFile: isfile({}),
            polyBlob: isblob(new PolyBlob()),
            polyFile: isfile(new PolyFile()),
        }
        //其後換回原生: 於呼叫時再取並自檢通過, 原生實例為true、一般物件仍為false
        globalThis.Blob = BufBlob
        globalThis.File = BufFile
        r.nativeBlobAfter = isblob(new BufBlob(['ab']))
        r.nativeFileAfter = isfile(new BufFile(['ab'], 'a.txt'))
        r.plainAfter = isblob({})
        return r
    },

    //全域Blob、File為讀取即拋錯之存取器: 載入與判定皆不拋錯, 一律為false(ws836外審sol #2)
    throwingGlobal: async () => {
        for (let nm of ['Blob', 'File']) {
            Object.defineProperty(globalThis, nm, {
                configurable: true,
                get() {
                    throw new Error('boom')
                },
            })
        }
        let { isblob, isfile } = await imp()
        return {
            blob: isblob(new BufBlob(['ab'])),
            file: isfile(new BufFile(['ab'], 'a.txt')),
            plain: isblob({}),
        }
    },

    //載入後全域Blob、File被換成他實作(polyfill): 判定仍依載入時之內建存取器, 原生實例為true, 他實作之實例為false
    replacedAfterLoad: async () => {
        let { isblob, isfile } = await imp()
        class PolyBlob {
            get size() {
                return 0
            }

            get [Symbol.toStringTag]() {
                return 'Blob'
            }
        }
        class PolyFile extends PolyBlob {
            get name() {
                return 'p'
            }

            get [Symbol.toStringTag]() {
                return 'File'
            }
        }
        globalThis.Blob = PolyBlob
        globalThis.File = PolyFile
        return {
            nativeBlob: isblob(new BufBlob(['ab'])),
            nativeFile: isfile(new BufFile(['ab'], 'a.txt')),
            polyBlob: isblob(new PolyBlob()),
            polyFile: isfile(new PolyFile()),
            polyFileAsBlob: isblob(new PolyFile()),
        }
    },

}

let fn = cases[caseName]
if (!fn) {
    out({ error: `unknown case ${caseName}` })
    process.exit(1)
}
fn().then((r) => {
    out({ ok: true, r })
    process.exit(0)
}, (e) => {
    out({ ok: false, err: String(e && e.message) })
    process.exit(0)
})
