import assert from 'assert/strict'
import treeObj from '../src/treeObj.mjs'
import filepathToTree from '../src/filepathToTree.mjs'
import getDataFromExcelFileU8Arr from '../src/getDataFromExcelFileU8Arr.mjs'
import execProcess from '../src/execProcess.mjs'
import execCli from '../src/execCli.mjs'
import execCliJsonRpc from '../src/execCliJsonRpc.mjs'
import buildXlsx from './tools/buildXlsx.mjs'


//鍵名來自外部資料而為'__proto__'者, 結果須有此自有鍵且原型不變(R-KEYMAP-01): 直接以o[k]=v寫入時, 值為原始值者整鍵遺失, 值為物件者改掉結果之原型
//  期望值以JSON.parse產生: 其對'__proto__'建立自有鍵, 不受被測程式影響


let P = '__proto__'
let node = process.execPath


//plain, 物件之原型仍為Object.prototype
let plain = (o) => Object.getPrototypeOf(o) === Object.prototype


describe('a key named __proto__ taken from outside data is kept as an own key', function() {

    it('getDataFromExcelFileU8Arr keeps a column whose head is __proto__', async function() {
        let u8a = buildXlsx([
            [{ s: 'a' }, { s: P }, { s: 'c' }],
            [{ s: '1' }, { s: 'x' }, { s: '3' }],
            [{ n: 4 }, null, { n: 6 }],
        ])
        let r = await getDataFromExcelFileU8Arr(u8a, { fmt: 'ltdt' })
        assert.equal(r[0].data.length, 2)
        assert.equal(JSON.stringify(r[0].data[0]), `{"a":"1","${P}":"x","c":"3"}`)
        assert.deepEqual(Object.getOwnPropertyDescriptor(r[0].data[0], P), { value: 'x', writable: true, enumerable: true, configurable: true })
        assert.deepEqual(Object.keys(r[0].data[1]), ['a', 'c']) //空cell為略鍵, 此欄亦同
        for (let dt of r[0].data) {
            assert.ok(plain(dt))
        }
    })

    it('getDataFromExcelFileU8Arr keeps the prototype of a row when the value is a Date', async function() {
        //valueToString為false時日期為Date物件: 直接指派會使該列之原型成為該Date
        let u8a = buildXlsx([
            [{ s: P }, { s: 'c' }],
            [{ n: 45293, fmt: 14 }, { n: 3 }],
        ])
        let r = await getDataFromExcelFileU8Arr(u8a, { fmt: 'ltdt', valueToString: false })
        let dt = r[0].data[0]
        assert.ok(plain(dt))
        assert.deepEqual(Object.keys(dt), [P, 'c'])
        assert.ok(Object.getOwnPropertyDescriptor(dt, P).value instanceof Date)
        assert.equal(dt.c, 3)
    })

    it('getDataFromExcelFileU8Arr treats a repeated __proto__ head as any other repeated head', async function() {
        let rows = (h) => buildXlsx([[{ s: h }, { s: 'b' }, { s: h }], [{ s: '1' }, { s: '2' }, { s: '3' }]])
        let r = await getDataFromExcelFileU8Arr(rows(P), { fmt: 'ltdt' })
        let rr = await getDataFromExcelFileU8Arr(rows('xx'), { fmt: 'ltdt' })
        assert.equal(JSON.stringify(r[0].data), JSON.stringify(rr[0].data).split('xx').join(P))
        assert.ok(JSON.stringify(r[0].data).includes(P))
    })

    it('treeObj keeps the key at every level', function() {
        let r = treeObj(JSON.parse(`{"a":{"${P}":2},"${P}":{"b":1}}`), (v) => (typeof v === 'number' ? v + 10 : v))
        assert.equal(JSON.stringify(r), `{"a":{"${P}":12},"${P}":{"b":11}}`)
        assert.ok(plain(r) && plain(r.a))
    })

    it('filepathToTree accepts a folder named __proto__, also as bindRoot', function() {
        let run = (k) => {
            let fps = [{ path: `${k}/a.txt`, type: 'file' }, { path: k, type: 'folder' }, { path: `${k}/b/c.txt`, type: 'file' }]
            return [filepathToTree(fps), filepathToTree(fps, { bindRoot: k })]
        }
        let r = run(P)
        let rr = run('xx')
        assert.equal(JSON.stringify(r).split(P).join('xx'), JSON.stringify(rr))
        assert.ok(plain(r[0].kpPath))
        assert.ok(Object.keys(r[0].kpPath).some((k) => k.includes(P)))
    })

    //子行程列出名稱含proto之環境變數
    let code = 'for(let k in process.env){if(/proto/.test(k)){console.log(k+"="+Object.getOwnPropertyDescriptor(process.env,k).value)}}'
    let env = JSON.parse(`{"${P}":"v5","xproto":"v6"}`)

    it('execProcess passes an environment variable named __proto__', async function() {
        let r = await execProcess(node, ['-e', code], { env })
        assert.deepEqual(r.trim().split(/\r?\n/).sort(), [`${P}=v5`, 'xproto=v6'])
    })

    it('execCli passes an environment variable named __proto__', async function() {
        let r = await execCli(node, ['-e', code], { env })
        assert.equal(r.ok, true)
        assert.deepEqual(r.stdout.trim().split(/\r?\n/).sort(), [`${P}=v5`, 'xproto=v6'])
    })

    it('execCliJsonRpc keeps the result of a method named __proto__', async function() {
        let sv = 'process.stdin.on("data",(d)=>{for(let l of String(d).split("\\n")){if(l.trim()){let m=JSON.parse(l);process.stdout.write(JSON.stringify({id:m.id,result:{v:m.method}})+"\\n")}}})'
        let r = await execCliJsonRpc(node, ['-e', sv], [{ method: P, params: {} }, { method: 'a', params: {} }])
        assert.equal(r.ok, true)
        assert.equal(JSON.stringify(r.results), `{"${P}":{"v":"${P}"},"a":{"v":"a"}}`)
        assert.ok(plain(r.results))
    })

})
