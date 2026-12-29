import fs from 'fs'
import get from 'lodash-es/get.js'
import { isMissing } from './_fsLink.mjs'


//本檔為內部使用, 不由index匯出: 初次掃描所得而可能尚未寫完之檔之處置(R-WATCH-WRITE-01), fsWatchFolder與fsWatchFile共用
//  chokidar之awaitWriteFinish只對初次掃描完成後之事件等待, 初次掃描所得之檔不等待, 故由此處補上


//msWrite, 檔案須連續多久無變動才視為寫完(毫秒), 同chokidar之awaitWriteFinish預設
let msWrite = 2000


//isWriting, 初次掃描所得之檔是否可能尚未寫完: 其修改時間距今不足msWrite
function isWriting(stats) {
    return Math.abs(Date.now() - Number(get(stats, 'mtimeMs'))) < msWrite
}


//genWatchHold, 建立暫不通知之檔案表; onHold(fp)為開始等待時之通知, onAdd(fp, stats)為等得寫完時之通知; 回傳{ step, dropAll }
function genWatchHold({ onHold, onAdd }) {

    //holds, 絕對路徑 → { stats, t }: 尚未通知其add, 連續msWrite無變動者才通知
    let holds = new Map()

    let drop = (fp) => {
        clearTimeout(holds.get(fp).t)
        holds.delete(fp)
    }

    let dropAll = () => {
        for (let fp of [...holds.keys()]) {
            drop(fp)
        }
    }

    let hold = (fp, stats) => {
        let v = { stats, t: null }
        let look = () => {
            let s = v.stats
            try {
                s = fs.statSync(fp, { bigint: typeof v.stats.size === 'bigint' }) //與chokidar所給之狀態同型別(初次掃描者可能為BigInt), 才能比對且通知之stats不變
            }
            catch (err) {
                if (isMissing(err)) {
                    return //已不存在: 保留於holds, 由chokidar之unlink移除而不通知, 或由其後之add、change通知
                }
                //其他錯誤無從判定是否寫完, 以所知之狀態通知, 不使該檔漏通知
            }
            if (s.size !== v.stats.size || s.mtimeMs !== v.stats.mtimeMs) {
                v.stats = s
                v.t = setTimeout(look, msWrite)
                return
            }
            holds.delete(fp)
            onAdd(fp, s)
        }
        v.t = setTimeout(look, msWrite)
        holds.set(fp, v)
        onHold(fp)
    }

    //step, chokidar一個事件之處置: 回傳應通知之種類, 不通知者(開始等待, 或等待中被移除而從未通知其add)為null
    //  等待中之檔, 其後chokidar通知寫完(change)或再次出現(add)者皆以add通知; ready為初次掃描是否已完成
    let step = (type, fp, stats, ready) => {
        if (holds.has(fp)) {
            drop(fp)
            return type === 'unlink' ? null : 'add'
        }
        if (type === 'add' && !ready && isWriting(stats)) {
            hold(fp, stats)
            return null
        }
        return type
    }

    return { step, dropAll }
}


export default genWatchHold
