//本檔為內部使用, 不由index匯出: 以「/」分隔之路徑函數, 供genFspObj之封裝版path; 不匯入任何Node內建模組, 瀏覽器亦可用
//  結果同Node之path.posix(含對連續之「/」與basename第2參數之處置); 唯一不同為工作路徑固定為根「/」, 不使用process.cwd()
//  非字串之引數拋出TypeError且code為ERR_INVALID_ARG_TYPE(同Node), 訊息為固定詞彙不帶輸入值


//argErr, 引數無效之錯誤: 同Node為帶code之TypeError, 訊息為固定詞彙
function argErr(code, message) {
    let err = new TypeError(message)
    err.code = code
    return err
}


//str, 須為字串, 否則拋錯; 回傳原字串
function str(v, name) {
    if (typeof v !== 'string') {
        throw argErr('ERR_INVALID_ARG_TYPE', `invalid ${name}: must be a string`)
    }
    return v
}


//segsOf, 切成各段並收斂「.」、「..」與連續之分隔字元; abs為true(絕對路徑)時超出根之「..」捨棄, 為false時保留於最前
function segsOf(fp, abs) {
    let rs = []
    for (let s of fp.split('/')) {
        if (s === '' || s === '.') {
            continue
        }
        if (s !== '..') {
            rs.push(s)
        }
        else if (rs.length > 0 && rs[rs.length - 1] !== '..') {
            rs.pop()
        }
        else if (!abs) {
            rs.push(s)
        }
    }
    return rs
}


//lastRange, 最後一段之起訖位置[start, end), 不計尾端之分隔字元; 沒有任何一段(空字串、全為分隔字元)者為[0, 0]
function lastRange(fp) {
    let end = fp.length
    while (end > 0 && fp[end - 1] === '/') {
        end--
    }
    return [end === 0 ? 0 : fp.lastIndexOf('/', end - 1) + 1, end]
}


function isAbsolute(fp) {
    return str(fp, 'path').startsWith('/')
}


function normalize(fp) {
    let abs = isAbsolute(fp)
    let s = segsOf(fp, abs).join('/')
    if (s === '') {
        return abs ? '/' : (fp.endsWith('/') ? './' : '.')
    }
    return `${abs ? '/' : ''}${s}${fp.endsWith('/') ? '/' : ''}`
}


function join(...ps) {
    let s = ps.filter((p) => str(p, 'path') !== '').join('/')
    return s === '' ? '.' : normalize(s)
}


function resolve(...ps) {
    //自右向左接到絕對路徑為止(同Node, 其左側之引數不檢查); 皆非絕對路徑者自根起算
    let s = ''
    for (let i = ps.length - 1; i >= 0; i--) {
        if (str(ps[i], 'path') === '') {
            continue
        }
        s = `${ps[i]}/${s}`
        if (ps[i].startsWith('/')) {
            break
        }
    }
    return `/${segsOf(s, true).join('/')}`
}


function basename(fp, ext) {
    if (ext !== undefined) {
        str(ext, 'ext')
    }
    let [start, end] = lastRange(str(fp, 'path'))
    let s = fp.slice(start, end)
    if (ext === undefined || ext === '' || ext.length > fp.length) {
        return s
    }
    if (ext === fp) {
        return ''
    }
    if (s.length < ext.length && ext.endsWith(s)) {
        return fp.slice(start) //整段皆為ext之尾端而ext尚有未比對者, Node此時不去除尾端之分隔字元
    }
    return s !== ext && s.endsWith(ext) ? s.slice(0, -ext.length) : s
}


function dirname(fp) {
    let [start] = lastRange(str(fp, 'path'))
    if (start === 0) {
        return fp.startsWith('/') ? '/' : '.'
    }
    if (start === 1) {
        return '/'
    }
    if (start === 2 && fp.startsWith('/')) {
        return '//' //「//a」之上層為「//」, 同Node
    }
    return fp.slice(0, start - 1) //只去除一個分隔字元, 「/a//b」之上層為「/a/」, 同Node
}


function extname(fp) {
    let s = basename(fp)
    let i = s.lastIndexOf('.')
    return i <= 0 || s === '..' ? '' : s.slice(i)
}


function relative(from, to) {
    let a = segsOf(resolve(str(from, 'from')), true)
    let b = segsOf(resolve(str(to, 'to')), true)
    let n = 0
    while (n < a.length && n < b.length && a[n] === b[n]) {
        n++
    }
    return [...a.slice(n).map(() => '..'), ...b.slice(n)].join('/')
}


//pathPosix, 凍結: 供多次呼叫共用同一物件, 避免某使用端改寫後影響其他使用端
let pathPosix = Object.freeze({
    sep: '/',
    isAbsolute,
    normalize,
    join,
    resolve,
    basename,
    dirname,
    extname,
    relative,
})


export { argErr, segsOf }
export default pathPosix
