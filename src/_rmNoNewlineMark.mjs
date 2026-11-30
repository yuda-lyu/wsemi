let MARK = '\\ No newline at end of file'


/**
 * 移除unified diff內之「\ No newline at end of file」標記列，內部共用不對外(strDiffToHtml、domCompareText交給diff2html繪製前使用)
 *
 * diff於內容末端無換行時於該側附此標記列；diff2html 3.4.65以前不繪此列，3.4.66起繪為一列(以'\'為前綴)，使繪製結果隨diff2html版本而變。
 * 以'\n'切列，整列恰為此標記(或其後帶'\r')者移除：unified diff之內容列皆以' '、'+'、'-'起首，不受影響；內容含CR或U+2028等字元者亦不被誤切(不以正規式之多行模式比對)。
 * 只差末端換行之兩段文字(如'a\n'與'a')移除標記後，兩列文字相同而看不出差異(同diff2html 3.4.65以前之繪製結果)
 *
 * @param {String} patch 輸入unified diff字串
 * @returns {String} 回傳移除標記列後之unified diff字串
 */
function rmNoNewlineMark(patch) {
    return patch.split('\n').filter((s) => s !== MARK && s !== `${MARK}\r`).join('\n')
}


export default rmNoNewlineMark
