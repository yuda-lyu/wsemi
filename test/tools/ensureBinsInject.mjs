import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { spawn } from 'child_process'
import fsEnsureBinsCore from '../../src/fsEnsureBinsCore.mjs'
import ensureBinsOpt from '../../src/_ensureBinsOpt.mjs'


//只供測試之注入通道(ws1215e, 規則帳本R-BIN-ENSURE-01規則24⑪):
//fsEnsureBins與fsEnsureBinsBudget以固定之Node內建為ensureBinsOpt之defaults(第1引數), 使用者之設定只經opt.callerOpt進入, 且其內之fs、path不讀取、不採用;
//測試要注入假之fs、path等(如記錄用之替身)時, 改由本函數把注入物併入defaults(第1引數), 再交同一個ensureBinsOpt與fsEnsureBinsCore, 流程與fsEnsureBins相同, 而注入物不經callerOpt、也不經外層opt.
//defaults不是任何公開函數(fsEnsureBins、fsEnsureBinsBudget)之參數, ensureBinsOpt為內部模組(src/index.mjs不匯出), 故使用端無法經公開API(含其opt與callerOpt)觸及


/**
 * 以注入物執行fsEnsureBins之等價流程(測試專用)
 *
 * @param {Object|String} manifest 輸入清單物件或其JSON檔路徑
 * @param {Object} opt 輸入設定物件(同fsEnsureBins之opt, 可含callerOpt)
 * @param {Object} [inject={}] 輸入注入物, 併入ensureBinsOpt之defaults, 可含fs、path、crypto、Readable、pipeline、spawn、env
 * @returns {Promise} 回傳Promise, 同fsEnsureBins
 */
async function runInject(manifest, opt, inject = {}) {
    let optIn = ensureBinsOpt({ fs, path, crypto, Readable, pipeline, spawn, env: process.env, ...inject }, opt)
    return fsEnsureBinsCore(manifest, optIn)
}


export default runInject
