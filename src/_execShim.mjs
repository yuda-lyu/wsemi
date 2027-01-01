import path from 'path'
import envLookup from './_envLookup.mjs'


//本檔為內部使用, 不由index匯出: 解析套件管理工具於Windows產生之指令檔(.cmd), 供execCliCore取得其執行之程式而不經cmd.exe(cmd.exe不能傳多行參數)(R-EXEC-FAIL-01之6b)
//  涵蓋: npm 7以上(cmd-shim之%dp0%與%_prog%), npm 6以下與yarn 1(%~dp0, IF EXIST之兩支), pnpm(同上而另設NODE_PATH); 全域安裝(node_modules\…)與專案之node_modules\.bin(..\…)皆可
//  整份須符合產生器寫出之結構才算(不是逐行看是否認得): 使用端自寫之批次檔可能以IF判斷決定環境變數或是否執行, 於執行後才設環境變數、切換資料夾, 跳過cmd.exe即得到不同結果, 故有一處不符即回null


//reNodePath, pnpm設定NODE_PATH之五行: 未設定者用第一段, 已設定者用第二段
let reNodePath = /^if not defined node_path \(\n(set [^\n]+)\n\) else \(\n(set [^\n]+)\n\)$/im

//reShape, 整份之結構(各行已去除行首之空白與@, 空行不計, 以\n相接): 取得所在資料夾、所設之環境變數, 其後為三種執行方式之一:
//  ①npm 7以上: 以IF決定_prog再執行 ②npm 6以下、yarn 1與pnpm: IF之兩支各執行一次 ③只有執行行(沒有寫明直譯器, 或寫明其絕對路徑)
//  各組: 1 setlocal, 2 所設之環境變數, 3～5 ①之直譯器, 6 ①之執行行, 7 ②之直譯器, 8與9 ②之兩執行行, 10 ③之執行行
let T_EXE = '([^"\\n%]+)\\.exe'
let T_EXT = '(?:set pathext=%pathext:;\\.js;=;%\\n)?'
let reShape = new RegExp([
    '^(?:echo off\\n)?(?:goto start\\n:find_dp0\\nset dp0=%~dp0\\nexit /b\\n:start\\n)?(setlocal\\n)?(?:call :find_dp0\\n)?',
    '((?:set [^\\n]+\\n)*)',
    '(?:',
    `if exist "%dp0%\\\\${T_EXE}" \\(\\nset "_prog=%dp0%\\\\${T_EXE}"\\n\\) else \\(\\nset "_prog=([^"\\n%]+)"\\n${T_EXT}\\)\\n([^\\n]+)`,
    `|if exist "(?:%dp0%|%~dp0)\\\\${T_EXE}" \\(\\n([^\\n]+)\\n\\) else \\(\\n(?:setlocal\\n)?${T_EXT}([^\\n]+)\\n\\)`,
    '|([^\\n]+)',
    ')(?:\\nendlocal)?(?:\\nexit /b %errorlevel%)?(?:\\n:find_dp0\\nset dp0=%~dp0\\nexit /b)?$',
].join(''), 'i')

//reSet, 環境變數(整個加引號, 或不加而值不含cmd.exe會解讀之字元與尾端空白): 名稱不含空白與斜線, 故SET /a、SET /p不算
let reSet = /^set (?:"([a-z_][\w.()-]*)=([^"]*)"|([a-z_][\w.()-]*)=((?:[^"&|<>^]*[^"&|<>^\s])?))$/i

//reHead, 執行行之前綴(避免「要終止批次工作嗎」之詢問); 其endLocal使先前所設之環境變數失效
let reHead = /^endlocal & goto #_undefined_# 2>nul \|\| title %comspec% & (?:set pathext=%pathext:;\.js;=;% & )?/i

//reTokens, 以空白分隔之各項(整項加引號或不含引號)
let reTokens = /^(?:"[^"]*"|[^\s"]+)(?:\s+(?:"[^"]*"|[^\s"]+))*$/

//rePlain, 不加引號而照原樣傳給程式之項: 不含cmd.exe會解讀之字元
let rePlain = /^[^%^&|<>()!]+$/

//reDp0, 以指令檔所在資料夾為準之路徑; reAbs, 絕對路徑
let reDp0 = /^(?:%dp0%|%~dp0)\\+([^%]+)$/i
let reAbs = /^[a-z]:\\[^%]+$/i

//EXTS_NODE, 以node執行之副檔名(無副檔名者亦同); 其餘(.cmd、.py等)不以node執行
let EXTS_NODE = ['', '.js', '.cjs', '.mjs', '.ts', '.cts', '.mts']


//isNodeProg, 直譯器是否為node: 只看檔名, 可帶資料夾與.exe
function isNodeProg(prog) {
    let name = prog.split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '')
    return name === 'node' || name === 'nodejs'
}


//isNodeExt, 入口之副檔名是否為node所執行者
function isNodeExt(fp) {
    return EXTS_NODE.includes(path.win32.extname(fp).toLowerCase())
}


//parseExec, 解析執行行: [直譯器 [參數…]] "入口" [參數…] %*; 回傳{ prog, args, target, tail, bEnd }, prog為null代表沒有寫明, bEnd為是否帶有endLocal之前綴, 不符形狀者回null
function parseExec(line) {
    let s = line.replace(reHead, '')
    if (!reTokens.test(s)) {
        return null
    }
    let ts = s.match(/"[^"]*"|[^\s"]+/g)
    if (ts.pop() !== '%*') {
        return null
    }
    let qs = ts.map((t, i) => t[0] === '"' ? i : -1).filter((i) => i >= 0)
    let bProg = ts.length > 0 && (ts[0][0] !== '"' || qs.length === 2)
    if (qs.length !== (bProg && ts[0][0] === '"' ? 2 : 1)) {
        return null
    }
    let j = qs[qs.length - 1]
    let args = bProg ? ts.slice(1, j) : []
    let tail = ts.slice(j + 1)
    if (![...args, ...tail].every((t) => rePlain.test(t))) {
        return null
    }
    return {
        prog: bProg ? ts[0].replace(/"/g, '') : null,
        args,
        target: ts[j].replace(/"/g, ''),
        tail,
        bEnd: s !== line,
    }
}


//execOf, 由reShape之比對結果取執行行與直譯器, 回傳parseExec之結果而prog為實際之直譯器(名稱或絕對路徑, 沒有寫明為null); 不符產生器者回null
function execOf(m) {
    let same = (a, b) => a.toLowerCase() === b.toLowerCase()

    //①, IF所看、_prog之兩支須為同一程式, 執行行以%_prog%執行
    if (m[6] !== undefined) {
        let e = parseExec(m[6])
        return e !== null && e.prog !== null && same(e.prog, '%_prog%') && same(m[3], m[4]) && same(m[3], m[5]) ? { ...e, prog: m[5] } : null
    }

    //②, 兩支分別為指令檔旁之程式與PATH上之同名程式, 其餘相同
    if (m[8] !== undefined) {
        let [a, b] = [parseExec(m[8]), parseExec(m[9])]
        if (a === null || b === null || a.prog === null || b.prog === null || a.bEnd || b.bEnd) {
            return null
        }
        let p = reDp0.exec(a.prog)
        let rest = (e) => JSON.stringify([e.args, e.target, e.tail])
        return p !== null && same(p[1], `${m[7]}.exe`) && same(b.prog, m[7]) && rest(a) === rest(b) ? b : null
    }

    //③, 沒有寫明直譯器者只認.exe: 其餘由cmd.exe依PATHEXT與副檔名之關聯決定執行何者(無副檔名者可能為同名之.exe或.bat), 無從得知
    let e = parseExec(m[10])
    return e !== null && (e.prog !== null ? reAbs.test(e.prog) : /\.exe$/i.test(e.target)) ? e : null
}


//varsOf, 依序求出所設之環境變數: 值內之%名稱%取先前所設者, 其次env; 值為空者代表移除該變數; 取不到其值者(無此變數、cmd.exe自行求值之%cd%與%~dp0等、取代寫法)回null
function varsOf(sets, env) {
    let vars = {}
    let get = (k) => {
        let n = Object.keys(vars).find((t) => t.toLowerCase() === k.toLowerCase())
        if (n !== undefined) {
            return vars[n]
        }
        let r = envLookup(env, k, true)
        return r === null ? undefined : r.value
    }
    for (let [k, v] of sets) {
        let bad = /%/.test(v.replace(/%[^%:~]+%/g, ''))
        let r = v.replace(/%([^%:~]+)%/g, (m, n) => {
            let t = get(n)
            bad = bad || t === undefined || n.toLowerCase() === 'dp0' //dp0為指令檔自己所設者, 不在env
            return String(t)
        })
        if (bad) {
            return null
        }
        for (let n of Object.keys(vars)) {
            if (n.toLowerCase() === k.toLowerCase()) {
                delete vars[n]
            }
        }
        vars[k] = r === '' ? undefined : r
    }
    return vars
}


/**
 * 解析指令檔之內容
 *
 * @param {String} content 輸入指令檔內容字串，以UTF-8解碼；含U+FFFD(取代字元)者為以其他編碼(如Big5)存檔，路徑與值已不可得，回傳null
 * @param {String} dir 輸入指令檔所在資料夾之絕對路徑字串
 * @param {Object} env 輸入執行時之環境變數物件
 * @returns {Object|null} 回傳{ entry, kind, file, args, tail, vars }：entry為入口之絕對路徑，kind為'exe'(入口本身可直接執行)、'node'(以node執行)或'other'(以其他程式執行)，file為寫明之node絕對路徑(未寫明為null)，args與tail為指令檔於入口之前與之後所給之參數，vars為指令檔所設之環境變數；不是產生器寫出之結構，或無從得知由何者執行者回傳null
 */
function parseShim(content, dir, env) {
    if (content.includes(String.fromCharCode(0xFFFD))) {
        return null
    }

    //text, 各行去除行首之空白與@, 空行不計
    let text = content.split(/\r?\n/).map((l) => l.replace(/^[ \t]*@?[ \t]*/, '')).filter((l) => l.trim() !== '').join('\n')

    //NODE_PATH之兩段擇一
    let np = envLookup(env, 'NODE_PATH', true)
    text = text.replace(reNodePath, (m, a, b) => np !== null && np.value !== undefined && np.value !== '' ? b : a)

    //m, 整份之結構
    let m = reShape.exec(text)
    if (m === null) {
        return null
    }

    //sets, 所設之環境變數: 直譯器以其他寫法給定(如取自另一個環境變數)與改寫dp0者無從得知; NODE_PATH設兩次者, 上列兩段之擇一不能只看env
    let sets = m[2].split('\n').filter((l) => l !== '').map((l) => reSet.exec(l))
    if (sets.includes(null)) {
        return null
    }
    sets = sets.map((t) => t[1] !== undefined ? [t[1], t[2]] : [t[3], t[4]])
    let ks = sets.map(([k]) => k.toLowerCase())
    if (ks.includes('_prog') || ks.includes('dp0') || ks.filter((k) => k === 'node_path').length > 1) {
        return null
    }

    //e, 執行行與直譯器
    let e = execOf(m)
    if (e === null) {
        return null
    }
    let { prog, args, target, tail, bEnd } = e

    //entry, 用%dp0%者須有取得它之子程序
    if (/%dp0%/i.test(text) && !(/(?:^|\n)call :find_dp0\n/i.test(text) && /\n:find_dp0\nset dp0=%~dp0\n/i.test(text))) {
        return null
    }
    let p = reDp0.exec(target)
    if (p === null && !reAbs.test(target)) {
        return null
    }
    let entry = p !== null ? path.win32.join(dir, p[1]) : target

    //vars, 執行行先endLocal者, setLocal之後所設者已失效
    let vars = varsOf(bEnd && m[1] !== undefined ? [] : sets, env)
    if (vars === null) {
        return null
    }

    //kind
    let bNode = prog !== null && isNodeProg(prog)
    let bExe = /\.exe$/i.test(entry) && (prog === null || bNode)

    return { entry, kind: bExe ? 'exe' : (bNode ? 'node' : 'other'), file: bNode && reAbs.test(prog) ? prog : null, args, tail, vars }
}


export { parseExec, isNodeProg, isNodeExt }
export default parseShim
