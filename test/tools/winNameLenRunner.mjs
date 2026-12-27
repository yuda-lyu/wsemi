//winNameLenRunner.mjs: 於獨立子行程量 _chkFsWinName 於兩種長度(20000、160000個字元)之平均CPU時間(R-TEST-PERF-01規則8)
//  約定同runChildCase: node [...ARGV_SCALE] winNameLenRunner.mjs all, 結果以一行'@@R@@'開頭之JSON輸出至stdout: [{ form, small, big }], 單位微秒
//  為何另起子行程: 同一mocha行程(含--parallel之工作行程)先跑過換掉RegExp.prototype.exec等內建方法之測試檔後, 即使已還原, V8之split(正規表示式)仍走慢速路徑, 耗時為5~10倍且比值不穩
import path from 'path'
import chk from '../../src/_chkFsWinName.mjs'
import { avgCpuUs } from './workScale.mjs'


let win = { path: path.win32 }

let forms = {
    'spaces then a letter': (n) => ' '.repeat(n) + 'x',
    'a letter then spaces': (n) => 'x' + ' '.repeat(n),
    'NUL, spaces, a letter': (n) => 'NUL' + ' '.repeat(n) + 'x',
    'dots then a letter': (n) => '.'.repeat(n) + 'x',
    'slashes then a letter': (n) => '/'.repeat(n) + 'x',
    'a/../ repeated': (n) => 'a/../'.repeat(n / 5) + 'x',
    'backslashes after \\\\?\\': (n) => '\\\\?\\' + '\\'.repeat(n) + 'x',
}

let rs = Object.entries(forms).map(([form, mk]) => {
    let s = mk(20000)
    let b = mk(160000)
    return { form, small: avgCpuUs(() => chk(s, 'fp', win)), big: avgCpuUs(() => chk(b, 'fp', win)) }
})
console.log('@@R@@' + JSON.stringify(rs))
