import isFileName from './isFileName.mjs'
import { TMP_PATTERN, fitName, buildTmpRule } from './_tmpName.mjs'


/**
 * 由暫存檔名之樣板建立規則物件，以同一條規則產生檔名、辨認檔名、取出原檔名與行程編號
 *
 * 產生與辨認出自同一樣板，日後改命名時不會只改到一邊。辨認只看名稱，不讀檔案。
 *
 * 樣板之記號(其餘文字照字面，英文字母區分大小寫)：
 * 1. {name}：原檔名，至多一個
 * 2. {pid}：產生者之行程編號，至多一個；沒有行程編號之環境(瀏覽器)以0代之，此類名稱不辨認
 * 3. {time}：產生時之毫秒時間戳，以base36表示(8至9碼小寫英數)
 * 4. {id:N}：N碼亂碼，N為1至64；產生時為小寫英數，辨認時大小寫英數皆可
 * 5. {id:N-M}：N至M碼亂碼。亂碼取自Math.random()之base36小數部分，其長度偶爾較短，故本套件寫檔所用者為1至4碼；新定之命名請用固定長度
 *
 * 樣板不合下列規則者同步拋出Error：
 * 1. 須有{pid}、{time}、{id:N}(或{id:N-M})至少一個，否則(如'{name}.tmp')會認到使用者自己之檔案
 * 2. {name}、{pid}、{time}、{id:N-M}之長度不固定，兩者之間須有固定文字，且其中至少一個字元不是英文字母或數字(如'.'、'-'、'_')，否則同一檔名有多種拆法
 * 3. 產生之檔名須為各平台皆有效之檔名，扣除{name}之部分至多200位元組
 *
 * 辨認只看文字，樣板沒有專屬之固定文字(使用者之檔名不會出現者)時會認到使用者之檔案：'{name}.{pid}'認到'app.log.20261101'，'{name}.{time}'認到'README.markdown'，'{name}.{id:1-4}'認到'a.json'。要據以刪除者，樣板須有專屬之固定文字(如'{name}.myapp-{pid}-{id:8}.tmp')，並宜含{pid}而以行程是否結束判定。
 *
 * 亂碼不是密碼學用途，請以排他方式(如fs之旗標'wx')建立檔案。
 *
 * 規則物件可直接給fsDeleteByRule之opt.match。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/genTmpNameRule.test.mjs Github}
 * @memberOf wsemi
 * @param {String|Array} [pattern='{name}.{pid}-{time}-{id:1-4}.tmp'] 輸入樣板字串，或樣板字串陣列(以第1個產生，依序辨認，任一個符合即為符合)，未給(undefined)為本套件寫檔函數所用之規則；給了而無效(含null、空字串、空陣列)拋出Error，訊息為固定詞彙不含輸入值
 * @returns {Object} 回傳規則物件{ gen, is, parse, hasPid }，前三者為同步函數：gen(name)回傳產生之檔名字串，樣板含{name}時name須為不含路徑之有效檔名，無效者拋出Error，結果超過255位元組者截短原檔名之部分，樣板不含{name}時不看name；is(name)回傳名稱是否符合之布林值，不拋錯；parse(name)回傳{ name, pid }，name為原檔名字串(曾被截短者為截短後)，樣板不含{name}者為null，pid為行程編號正整數，樣板不含{pid}、超過2147483647、或樣板陣列中數個符合者解出之編號不同者為null，名稱不符合者回傳null，不拋錯；hasPid為是否有樣板含{pid}之布林值
 * @example
 *
 * let r = genTmpNameRule() //本套件寫檔所用之規則
 * console.log(r.parse('a.json.1234-mjw8k2ab-x9f2.tmp'))
 * // => { name: 'a.json', pid: 1234 }
 * console.log(r.is('report.2027-01-01.tmp'))
 * // => false
 *
 * let job = genTmpNameRule('job_{pid}_{id:8}')
 * console.log(job.gen())
 * // => 例如 job_1234_0k3m9x2q
 * console.log(job.is(job.gen()), job.is('job_report'))
 * // => true false
 *
 * try {
 *     genTmpNameRule('{name}.tmp')
 * }
 * catch (err) {
 *     console.log(err.message)
 *     // => invalid pattern: must have {pid}, {time} or {id:N}
 * }
 *
 */
function genTmpNameRule(pattern = TMP_PATTERN) {
    let rule = buildTmpRule(pattern)

    //gen
    let gen = (name) => {
        if (!rule.hasName) {
            return rule.pair()[0]
        }
        if (typeof name !== 'string' || !isFileName(name)) {
            throw new Error('invalid name: must be a file name without a path')
        }
        return fitName(name, ...rule.pair())
    }

    //is
    let is = (name) => rule.parse(name) !== null

    return { gen, is, parse: rule.parse, hasPid: rule.hasPid }
}


export default genTmpNameRule
