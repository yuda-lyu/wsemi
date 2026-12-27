//fsSyncCwdRunner.mjs: 於位在同步目標「多出之資料夾」內之工作目錄(spawn之cwd, 一律為test/_tmp下自建之夾具)內呼叫fsSyncFolder; 供fsDeleteCwd.test.mjs以runChildCase呼叫
//  caseName為夾具根資料夾之絕對路徑, 其下src為來源、tar為目標
//  結果: ['resolve', 值]或['reject', 是否為Error實例, code]
import path from 'path'
import fsSyncFolder from '../../src/fsSyncFolder.mjs'


//check, 工作目錄須在夾具之tar內、夾具須在自建之暫存夾內, 不符即不執行任何同步
let root = path.resolve(process.argv[2])
let mark = (path.join('test', '_tmp', 'fsSafe', 'deleteCwd') + path.sep).toLowerCase()
if (!root.toLowerCase().includes(mark) || !process.cwd().toLowerCase().startsWith((path.join(root, 'tar') + path.sep).toLowerCase())) {
    throw new Error('the working directory must be inside the target of the fixture')
}

let r = await fsSyncFolder(path.join(root, 'src'), path.join(root, 'tar'))
    .then((v) => ['resolve', v], (e) => ['reject', e instanceof Error, e?.code ?? null])
console.log('@@R@@' + JSON.stringify(r))
