import assert from 'assert'
import _ from 'lodash-es'
import fsCreateFolder from '../src/fsCreateFolder.mjs'
import fsDeleteFolder from '../src/fsDeleteFolder.mjs'
import fsWriteText from '../src/fsWriteText.mjs'
import fsTreeFolderWithHash from '../src/fsTreeFolderWithHash.mjs'
import { itFsHashFail, itOptUnreadable, rejected, rejectedAs, RULE } from './tools/fsHashFailRunner.mjs'
import { stateShape, rejectShape } from './tools/fsErrExpect.mjs'


describe(`fsTreeFolderWithHash`, function() {

    let test = async () => {

        let ms = []

        let fdt = './_test_fsTreeFolderWithHash'
        fsCreateFolder(fdt) //創建臨時任務資料夾

        let fp

        fp = `${fdt}/t0.txt`
        fsWriteText(fp, 't0')

        fp = `${fdt}/abc/t1.txt`
        fsWriteText(fp, 'abc-t1')

        fp = `${fdt}/def/xyz/t2.txt`
        fsWriteText(fp, 'def-xyz-t2')

        let clns = (vfps) => {
            vfps = _.map(vfps, (v) => {
                delete v.path
                return v
            })
            return vfps
        }

        let vfps1 = await fsTreeFolderWithHash(fdt, { levelLimit: 1 })
        vfps1 = clns(vfps1)
        // console.log('fsTreeFolderWithHash(1,file,md5)', vfps1)
        ms.push({ 'fsTreeFolderWithHash(1,file,md5)': vfps1 })

        let vfps2 = await fsTreeFolderWithHash(fdt)
        vfps2 = clns(vfps2)
        // console.log('fsTreeFolderWithHash(unset,file,md5)', vfps2)
        ms.push({ 'fsTreeFolderWithHash(unset,file,md5)': vfps2 })

        let vfps3 = await fsTreeFolderWithHash(fdt, { levelLimit: 1, type: 'sha256' })
        vfps3 = clns(vfps3)
        // console.log('fsTreeFolderWithHash(1,file,sha256)', vfps3)
        ms.push({ 'fsTreeFolderWithHash(1,file,sha256)': vfps3 })

        let vfps4 = await fsTreeFolderWithHash(fdt, { forFile: true, forFolder: true })
        vfps4 = clns(vfps4)
        // console.log('fsTreeFolderWithHash(unset,file+folder,md5)', vfps4)
        ms.push({ 'fsTreeFolderWithHash(unset,file+folder,md5)': vfps4 })

        fsDeleteFolder(fdt) //刪除臨時任務資料夾

        // console.log('ms', JSON.stringify(ms, null, 2))
        return ms
    }
    // await test()
    //     .catch((err) => {
    //         console.log(err)
    //     })
    // fsTreeFolderWithHash(1,file,md5) [
    //   { isFolder: true, level: 1, name: 'abc', hash: '' },
    //   { isFolder: true, level: 1, name: 'def', hash: '' },
    //   {
    //     isFolder: false,
    //     level: 1,
    //     name: 't0.txt',
    //     hash: '809d4580aaed41565abc38d58f77f840'
    //   }
    // ]
    // fsTreeFolderWithHash(unset,file,md5) [
    //   { isFolder: true, level: 1, name: 'abc', hash: '' },
    //   {
    //     isFolder: false,
    //     level: 2,
    //     name: 't1.txt',
    //     hash: '45d11ad27b97bc3bb664260189ec0dcc'
    //   },
    //   { isFolder: true, level: 1, name: 'def', hash: '' },
    //   { isFolder: true, level: 2, name: 'xyz', hash: '' },
    //   {
    //     isFolder: false,
    //     level: 3,
    //     name: 't2.txt',
    //     hash: 'ac8cf7366d7adf0743d6561133d404b3'
    //   },
    //   {
    //     isFolder: false,
    //     level: 1,
    //     name: 't0.txt',
    //     hash: '809d4580aaed41565abc38d58f77f840'
    //   }
    // ]
    // fsTreeFolderWithHash(1,file,sha256) [
    //   { isFolder: true, level: 1, name: 'abc', hash: '' },
    //   { isFolder: true, level: 1, name: 'def', hash: '' },
    //   {
    //     isFolder: false,
    //     level: 1,
    //     name: 't0.txt',
    //     hash: '512f26ada3c3d634ac3c6b12b7b33cb50bb0963c3f6d9924241619c84ec78ff2'
    //   }
    // ]
    // fsTreeFolderWithHash(unset,file+folder,md5) [
    //   {
    //     isFolder: true,
    //     level: 1,
    //     name: 'abc',
    //     hash: '45d11ad27b97bc3bb664260189ec0dcc'
    //   },
    //   {
    //     isFolder: false,
    //     level: 2,
    //     name: 't1.txt',
    //     hash: '45d11ad27b97bc3bb664260189ec0dcc'
    //   },
    //   {
    //     isFolder: true,
    //     level: 1,
    //     name: 'def',
    //     hash: 'ac8cf7366d7adf0743d6561133d404b3'
    //   },
    //   {
    //     isFolder: true,
    //     level: 2,
    //     name: 'xyz',
    //     hash: 'ac8cf7366d7adf0743d6561133d404b3'
    //   },
    //   {
    //     isFolder: false,
    //     level: 3,
    //     name: 't2.txt',
    //     hash: 'ac8cf7366d7adf0743d6561133d404b3'
    //   },
    //   {
    //     isFolder: false,
    //     level: 1,
    //     name: 't0.txt',
    //     hash: '809d4580aaed41565abc38d58f77f840'
    //   }
    // ]
    // ms [
    //   {
    //     "fsTreeFolderWithHash(1,file,md5)": [
    //       {
    //         "isFolder": true,
    //         "level": 1,
    //         "name": "abc",
    //         "hash": ""
    //       },
    //       {
    //         "isFolder": true,
    //         "level": 1,
    //         "name": "def",
    //         "hash": ""
    //       },
    //       {
    //         "isFolder": false,
    //         "level": 1,
    //         "name": "t0.txt",
    //         "hash": "809d4580aaed41565abc38d58f77f840"
    //       }
    //     ]
    //   },
    //   {
    //     "fsTreeFolderWithHash(unset,file,md5)": [
    //       {
    //         "isFolder": true,
    //         "level": 1,
    //         "name": "abc",
    //         "hash": ""
    //       },
    //       {
    //         "isFolder": false,
    //         "level": 2,
    //         "name": "t1.txt",
    //         "hash": "45d11ad27b97bc3bb664260189ec0dcc"
    //       },
    //       {
    //         "isFolder": true,
    //         "level": 1,
    //         "name": "def",
    //         "hash": ""
    //       },
    //       {
    //         "isFolder": true,
    //         "level": 2,
    //         "name": "xyz",
    //         "hash": ""
    //       },
    //       {
    //         "isFolder": false,
    //         "level": 3,
    //         "name": "t2.txt",
    //         "hash": "ac8cf7366d7adf0743d6561133d404b3"
    //       },
    //       {
    //         "isFolder": false,
    //         "level": 1,
    //         "name": "t0.txt",
    //         "hash": "809d4580aaed41565abc38d58f77f840"
    //       }
    //     ]
    //   },
    //   {
    //     "fsTreeFolderWithHash(1,file,sha256)": [
    //       {
    //         "isFolder": true,
    //         "level": 1,
    //         "name": "abc",
    //         "hash": ""
    //       },
    //       {
    //         "isFolder": true,
    //         "level": 1,
    //         "name": "def",
    //         "hash": ""
    //       },
    //       {
    //         "isFolder": false,
    //         "level": 1,
    //         "name": "t0.txt",
    //         "hash": "512f26ada3c3d634ac3c6b12b7b33cb50bb0963c3f6d9924241619c84ec78ff2"
    //       }
    //     ]
    //   },
    //   {
    //     "fsTreeFolderWithHash(unset,file+folder,md5)": [
    //       {
    //         "isFolder": true,
    //         "level": 1,
    //         "name": "abc",
    //         "hash": "45d11ad27b97bc3bb664260189ec0dcc"
    //       },
    //       {
    //         "isFolder": false,
    //         "level": 2,
    //         "name": "t1.txt",
    //         "hash": "45d11ad27b97bc3bb664260189ec0dcc"
    //       },
    //       {
    //         "isFolder": true,
    //         "level": 1,
    //         "name": "def",
    //         "hash": "ac8cf7366d7adf0743d6561133d404b3"
    //       },
    //       {
    //         "isFolder": true,
    //         "level": 2,
    //         "name": "xyz",
    //         "hash": "ac8cf7366d7adf0743d6561133d404b3"
    //       },
    //       {
    //         "isFolder": false,
    //         "level": 3,
    //         "name": "t2.txt",
    //         "hash": "ac8cf7366d7adf0743d6561133d404b3"
    //       },
    //       {
    //         "isFolder": false,
    //         "level": 1,
    //         "name": "t0.txt",
    //         "hash": "809d4580aaed41565abc38d58f77f840"
    //       }
    //     ]
    //   }
    // ]
    let ms = [
        {
            'fsTreeFolderWithHash(1,file,md5)': [
                {
                    'isFolder': true,
                    'level': 1,
                    'name': 'abc',
                    'hash': ''
                },
                {
                    'isFolder': true,
                    'level': 1,
                    'name': 'def',
                    'hash': ''
                },
                {
                    'isFolder': false,
                    'level': 1,
                    'name': 't0.txt',
                    'hash': '809d4580aaed41565abc38d58f77f840'
                }
            ]
        },
        {
            'fsTreeFolderWithHash(unset,file,md5)': [
                {
                    'isFolder': true,
                    'level': 1,
                    'name': 'abc',
                    'hash': ''
                },
                {
                    'isFolder': false,
                    'level': 2,
                    'name': 't1.txt',
                    'hash': '45d11ad27b97bc3bb664260189ec0dcc'
                },
                {
                    'isFolder': true,
                    'level': 1,
                    'name': 'def',
                    'hash': ''
                },
                {
                    'isFolder': true,
                    'level': 2,
                    'name': 'xyz',
                    'hash': ''
                },
                {
                    'isFolder': false,
                    'level': 3,
                    'name': 't2.txt',
                    'hash': 'ac8cf7366d7adf0743d6561133d404b3'
                },
                {
                    'isFolder': false,
                    'level': 1,
                    'name': 't0.txt',
                    'hash': '809d4580aaed41565abc38d58f77f840'
                }
            ]
        },
        {
            'fsTreeFolderWithHash(1,file,sha256)': [
                {
                    'isFolder': true,
                    'level': 1,
                    'name': 'abc',
                    'hash': ''
                },
                {
                    'isFolder': true,
                    'level': 1,
                    'name': 'def',
                    'hash': ''
                },
                {
                    'isFolder': false,
                    'level': 1,
                    'name': 't0.txt',
                    'hash': '512f26ada3c3d634ac3c6b12b7b33cb50bb0963c3f6d9924241619c84ec78ff2'
                }
            ]
        },
        {
            'fsTreeFolderWithHash(unset,file+folder,md5)': [
                {
                    'isFolder': true,
                    'level': 1,
                    'name': 'abc',
                    'hash': '45d11ad27b97bc3bb664260189ec0dcc'
                },
                {
                    'isFolder': false,
                    'level': 2,
                    'name': 't1.txt',
                    'hash': '45d11ad27b97bc3bb664260189ec0dcc'
                },
                {
                    'isFolder': true,
                    'level': 1,
                    'name': 'def',
                    'hash': 'ac8cf7366d7adf0743d6561133d404b3'
                },
                {
                    'isFolder': true,
                    'level': 2,
                    'name': 'xyz',
                    'hash': 'ac8cf7366d7adf0743d6561133d404b3'
                },
                {
                    'isFolder': false,
                    'level': 3,
                    'name': 't2.txt',
                    'hash': 'ac8cf7366d7adf0743d6561133d404b3'
                },
                {
                    'isFolder': false,
                    'level': 1,
                    'name': 't0.txt',
                    'hash': '809d4580aaed41565abc38d58f77f840'
                }
            ]
        }
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, async function() {
        let r = await test()
        let rr = ms
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`fsTreeFolderWithHash 失敗回報(R-FS-REJECT-01)`, function() {

    //每案於獨立子行程執行(test/tools/fsHashFailRunner.mjs), 夾具建於test/_tmp/fsHashFail-<案名>/並由執行器刪除(拒讀ACL先以icacls解除)
    //id為審計輸入空間表(tmp/run01-1016/fs/fs-reject-table.md)之列號(TW06為規則2之補列); want以子行程回報之事實組出期望; rule為期望所對應之規則句
    this.timeout(60000)

    itFsHashFail([
        //TW01~TW03: 不存在、不是資料夾/檔案之訊息固定且不帶路徑(V19、V20)而帶代碼, 期望為固定值(不含o.fd、o.fpDangling)
        { id: 'TW01', when: '真實fs: 資料夾不存在', want: () => rejectedAs(stateShape('invalid fd: must be an existing folder', 'ENOENT')), rule: RULE.e1state },
        { id: 'TW02', when: '真實fs: 夾內含懸空junction', want: () => rejectedAs(stateShape('invalid fp: must be an existing file', 'EINVAL')), rule: RULE.e1state },
        { id: 'TW03', when: '真實fs: forFolder=true, 子夾內含懸空junction', want: () => rejectedAs(stateShape('invalid fp: must be an existing file', 'EINVAL')), rule: RULE.e1state },
        //TW04: type不支援('nope'不在crypto.getHashes())於入口以固定說明字串reject(夾內有檔案; 舊為讀檔時createHash拋'Error: Digest method not supported')
        { id: 'TW04', when: '真實crypto: type不支援(不在crypto.getHashes())', want: () => rejected('invalid opt.type: must be one of crypto.getHashes()'), rule: RULE.rType },
        //TW05: 原生錯誤(EPERM)之拒絕值為帶code之Error, 訊息為固定詞彙加錯誤碼(o.err為子行程對同一真實錯誤依rejectShape算出之形狀)
        { id: 'TW05', when: '真實fs: 子資料夾ACL拒列(readdirSync EPERM)', want: (o) => rejectedAs(o.err), rule: RULE.e2tree, win: true },
        { id: 'TW06', when: '對外函數+opt.fs: lstatSync拋null', want: () => rejectedAs(rejectShape(null)), rule: RULE.e2lstat },
    ])

    //opt本身或其屬性不可讀(getter拋錯、已撤銷之Proxy), 對外與Core各一案(外審 opus F02; 斷言與規則句見itOptUnreadable: RULE.e2opt)
    //已撤銷之Proxy於第2參數(opt)之遷移期檢查即判為非物件(R-LEVEL-LIMIT-02), 以固定說明字串reject
    itOptUnreadable(['fsTreeFolderWithHash', 'fsTreeFolderWithHashCore'], { revokedMsg: 'invalid opt: must be an object' })

})
