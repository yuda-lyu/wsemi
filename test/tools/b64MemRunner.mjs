//b64MemRunner.mjs: 於限制堆積之子行程內轉換大內容一次(R-B64-CALC-01規則2), 供test/b64Core.test.mjs
//  約定同runChildCase: node --max-old-space-size=<MB> b64MemRunner.mjs <案名>, 結果以一行'@@R@@'開頭之JSON輸出至stdout; 轉換之中間資料放進一般陣列者, 16MB內容即超過堆積上限而崩潰
import crypto from 'crypto'
import u8arr2b64 from '../../src/u8arr2b64.mjs'
import b642u8arr from '../../src/b642u8arr.mjs'
import str2b64 from '../../src/str2b64.mjs'
import b642str from '../../src/b642str.mjs'


let N = 16 * 1024 * 1024
let hash = (v) => crypto.createHash('sha256').update(v).digest('hex')
let u8a = new Uint8Array(N).map((v, i) => (i * 31 + (i >>> 8)) & 127) //皆為ASCII, 位元組與字串兩種內容共用

let fns = {
    'u8arr2b64': () => hash(u8arr2b64(u8a)) === hash(Buffer.from(u8a.buffer).toString('base64')),
    'b642u8arr': () => hash(b642u8arr(Buffer.from(u8a.buffer).toString('base64'))) === hash(u8a),
    'str2b64': () => hash(str2b64(new TextDecoder().decode(u8a))) === hash(Buffer.from(u8a.buffer).toString('base64')),
    'b642str': () => hash(b642str(Buffer.from(u8a.buffer).toString('base64'))) === hash(u8a),
}

console.log('@@R@@' + JSON.stringify({ same: fns[process.argv[2]]() }))
