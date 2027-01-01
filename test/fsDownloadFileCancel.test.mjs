import fs from 'fs'
import assert from 'assert'
import { fileURLToPath } from 'url'
import path, { dirname, join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import fsDownloadFile from '../src/fsDownloadFile.mjs'
import fsDownloadFileCore from '../src/fsDownloadFileCore.mjs'


//非2xx(或沒有本體)之回應: 取消本體以釋放連線, 但不等取消完成; 取消遲遲不落定、失敗或同步拋錯皆不影響回報, 亦不成為未處理之拒絕
//  不連網: globalThis.fetch以替身取代


let __dirname = dirname(fileURLToPath(import.meta.url))
let fdFix = join(__dirname, '_tmp', 'fsDownloadFileCancel') //測試夾具, after刪除

//WAIT, 逾此時限仍未落定者視為懸置
let WAIT = 5000
let settle = (pm) => {
    let t = null
    let hang = new Promise((resolve) => {
        t = setTimeout(() => resolve('pending'), WAIT)
    })
    return Promise.race([pm.then(() => 'resolved', (err) => err), hang]).finally(() => clearTimeout(t))
}


describe(`fsDownloadFile cancel body`, function() {

    let fetchOld = null
    let unhandled = []
    let onUnhandled = (reason) => unhandled.push(reason)

    this.timeout(60000)

    before(function() {
        fs.rmSync(fdFix, { recursive: true, force: true })
        fs.mkdirSync(fdFix, { recursive: true })
        process.on('unhandledRejection', onUnhandled)
    })

    after(function() {
        process.off('unhandledRejection', onUnhandled)
        fs.rmSync(fdFix, { recursive: true, force: true })
    })

    beforeEach(function() {
        fetchOld = globalThis.fetch
        unhandled = []
    })

    afterEach(function() {
        globalThis.fetch = fetchOld
    })

    let CALLS = [
        ['fsDownloadFileCore', (fp) => fsDownloadFileCore('http://fake.invalid/x', fp, { fs, Readable, pipeline, path })],
        ['fsDownloadFile', (fp) => fsDownloadFile('http://fake.invalid/x', fp)],
    ]

    let CANCELS = [
        ['never settles', () => new Promise(() => {})],
        ['rejects', () => Promise.reject(new Error('cancel failed'))],
        ['rejects later', () => new Promise((resolve, reject) => setTimeout(() => reject(new Error('cancel failed later')), 20))],
        ['throws', () => {
            throw new Error('cancel threw')
        }],
        ['returns a value that is not a promise', () => 1],
    ]

    for (let [fn, call] of CALLS) {
        for (let [kind, cancel] of CANCELS) {

            it(`${fn}: should reject E_HTTP without waiting when body.cancel() ${kind}`, async function() {
                let n = 0
                globalThis.fetch = async () => ({
                    ok: false,
                    status: 404,
                    statusText: 'Not Found',
                    headers: new Headers(),
                    body: {
                        cancel: () => {
                            n++
                            return cancel()
                        },
                    },
                })
                let fp = join(fdFix, `${fn}-${kind.replace(/\W+/g, '-')}.txt`)
                fs.writeFileSync(fp, 'old')
                let r = await settle(call(fp))
                assert.ok(r !== 'pending', 'the promise should settle without waiting for body.cancel()')
                assert.strict.deepStrictEqual([r.code, r.message, n], ['E_HTTP', 'failed to download: status[404] Not Found', 1])
                assert.strict.deepStrictEqual(fs.readFileSync(fp, 'utf8'), 'old')
                await new Promise((resolve) => setTimeout(resolve, 60))
                assert.strict.deepStrictEqual(unhandled.length, 0)
                assert.strict.deepStrictEqual(fs.readdirSync(fdFix).filter((v) => v.endsWith('.tmp')), [])
            })

        }

        it(`${fn}: should reject E_HTTP for a response without a body`, async function() {
            globalThis.fetch = async () => ({ ok: true, status: 204, statusText: 'No Content', headers: new Headers(), body: null })
            let r = await settle(call(join(fdFix, `${fn}-nobody.txt`)))
            assert.strict.deepStrictEqual([r.code, r.message], ['E_HTTP', 'failed to download: status[204] No Content'])
        })
    }

})
