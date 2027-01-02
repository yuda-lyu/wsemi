import get from 'lodash-es/get.js'
import isFileName from './isFileName.mjs'
import { getWinSysExeBase } from './_execSysRoot.mjs'


/**
 * 後端nodejs取得Windows系統內建程式之絕對路徑，供起子行程時使用
 *
 * Windows以名稱(如'tasklist')起程式時，會先找工作目錄與環境變數PATH所列之資料夾，其中若有同名檔案就會執行到該檔案；改給絕對路徑即不經搜尋。
 *
 * 規則：
 * 1. 回傳「系統資料夾\System32\名稱」，未帶副檔名者補'.exe'；chcp、diskcomp、diskcopy、format、mode、more、tree補'.com'；已帶副檔名者照用。名稱之大小寫照用
 * 2. powershell(Windows PowerShell 5.1)位於'System32\WindowsPowerShell\v1.0'，由本函數處理；其他不在System32根層之程式(如wmic、ssh、explorer)不適用，請自行組路徑
 * 3. 系統資料夾於每次呼叫當下讀環境變數SystemRoot，未設或不是絕對路徑者用'C:\Windows'
 * 4. 非Windows系統原樣回傳名稱(系統程式之位置依發行版而異)，故各平台可用同一行程式
 * 5. 不檢查檔案是否存在，程式不存在時由起子行程之函數回報ENOENT
 *
 * 只適用於系統內建程式；使用者另行安裝之程式(如git、node)請依其安裝位置取得。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/getWinSysExe.test.mjs Github}
 * @memberOf wsemi
 * @param {String} name 輸入程式名稱字串，不可含路徑，不可為空字串、前後有空白，或含Windows檔名不允許之字元；無效者各平台皆同步拋出Error，訊息為固定詞彙不含輸入值
 * @returns {String} 回傳程式之絕對路徑字串，非Windows系統為原名稱
 * @example
 * need test in nodejs.
 *
 * console.log(getWinSysExe('tasklist'))
 * // => C:\Windows\System32\tasklist.exe (Linux、macOS為'tasklist')
 *
 * console.log(getWinSysExe('powershell'))
 * // => C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe
 *
 * console.log(getWinSysExe('chcp'))
 * // => C:\Windows\System32\chcp.com
 *
 */
function getWinSysExe(name) {

    //check, 各平台同一規則(Windows之檔名規則), 避免只在Windows才發現名稱無效
    if (typeof name !== 'string' || name !== name.trim() || !isFileName(name, { platform: 'win32', win32Strict: true })) {
        throw new Error('invalid name: must be a program name without a path')
    }

    if (get(globalThis, 'process.platform') !== 'win32') {
        return name
    }

    return getWinSysExeBase(name)
}


export default getWinSysExe
