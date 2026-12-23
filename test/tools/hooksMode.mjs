//hooksMode.mjs: 以module.registerHooks封鎖內建模組之測試, 於執行之Node沒有該函數時之處置(不帶.test., 不被runner抓取)


/**
 * 判定須用module.registerHooks之測試應執行、略過或以失敗案報出
 *
 * 較舊而仍在package.json之engines範圍內之Node沒有registerHooks，略過；主版本24以上應有而沒有者(更名或移除)不得靜默略過，以失敗案報出
 *
 * @param {String} version 輸入Node版本字串，如'24.1.0'
 * @param {*} registerHooks 輸入module之registerHooks，沒有者為undefined
 * @returns {String} 回傳'run'、'skip'或'fail'
 */
function hooksMode(version, registerHooks) {
    if (typeof registerHooks === 'function') {
        return 'run'
    }
    return parseInt(version, 10) >= 24 ? 'fail' : 'skip'
}


export default hooksMode
