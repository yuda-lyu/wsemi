//本檔為內部使用, 不由index匯出: 暫存名之最末段長度上限(R-FS-SAFE-01規則14)之單一實作, 供_fsSafe(Safe系與原子寫入家族之暫存名)與fsDownloadFileVerifyCore(下載之.part暫存名)共用(排程第917項); 截短(headBytes)另供genTmpFilePath之prefix(排程第920項b輪)
//截短依碼位之單一實作在strleft之opt.byUtf8Bytes(第1370項), 位元組數在_utf8Len; 本檔之headBytes只是其呼叫端


import utf8Len from './_utf8Len.mjs'
import strleft from './strleft.mjs'


//TMP_NAME_MAX, 暫存名最末段之上限(UTF-8位元組): NTFS之一段上限為255個UTF-16碼元、ext4等為255位元組; 每個字元之UTF-8位元組數不小於其UTF-16碼元數, 取255位元組則兩者皆合
let TMP_NAME_MAX = 255


//headBytes, 字串自頭保留之最長前段, 其UTF-8位元組數不超過maxBytes(依碼位, 不拆代理對; 孤立代理碼元以3位元組計); maxBytes不大於0者回空字串
//  暫存名截短之單一實作: tmpNameOf(最末段與suffix合計不超過TMP_NAME_MAX)與genTmpFilePath(prefix不超過150位元組, 排程第920項b輪)共用
//  strleft之n為非預期(負數、小數)者取整串, 故不足1者先回空字串、小數先取整數部分(位元組數為整數, 結果與比較小數上限者同)
function headBytes(s, maxBytes) {
    if (maxBytes < 1) {
        return ''
    }
    return strleft(s, Math.floor(maxBytes), { byUtf8Bytes: true })
}


//tmpNameOf, 暫存名: 目標之最末段加suffix不超過TMP_NAME_MAX者為「目標+suffix」(同前版); 超過者截短最末段(依碼位自頭保留, 不拆代理對)使其與suffix合計不超過上限, 上層資料夾部分不變(排程第917項, dp916回饋#9: 原於目標名約230字元以上時暫存名超過一段之上限而寫出失敗, 同名之就地寫入可寫)
//  最末段之分隔字元: Windows為'/'與反斜線, 其他平台只有'/'(posix之反斜線為合法之檔名字元); win32為呼叫端已取得之平台(fsDownloadFileVerifyCore之ctx.win32), 未給者依全域process, 無全域process時(非Node環境)為非Windows(外審ws917b-sol#3)
//  截短後之名與目標名相同者(目標名不超過上限而恰以suffix結尾; 比對不分大小寫, 涵蓋不分大小寫之檔案系統)再少保留一個碼位, 使暫存名不會是正式檔(外審ws917b-sol#1)
function tmpNameOf(fp, suffix, win32) {
    if (win32 === undefined) {
        win32 = typeof process !== 'undefined' && process !== null && process.platform === 'win32'
    }
    let i = fp.length
    while (i > 0 && fp[i - 1] !== '/' && !(win32 && fp[i - 1] === '\\')) { // eslint-disable-line no-unmodified-loop-condition
        i--
    }
    let name = fp.slice(i)
    let room = TMP_NAME_MAX - utf8Len(suffix)
    if (utf8Len(name) <= room) {
        return fp + suffix
    }
    let keep = headBytes(name, room)
    if ((keep + suffix).toLowerCase() === name.toLowerCase()) {
        let cs = [...keep]
        cs.pop()
        keep = cs.join('')
    }
    return fp.slice(0, i) + keep + suffix
}


export { TMP_NAME_MAX, utf8Len, headBytes, tmpNameOf }
