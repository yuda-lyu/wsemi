//實體檔案系統之連結沙盒(Windows建立junction, 其他平台建立符號連結), 供fsSync系之連結測試; 只用於test/_tmp之下
//  快照與清除一律以lstat走訪、不跟進連結; 清除時先逐一移除連結本身並回驗其指向仍在, 確認沙盒內無連結後才遞迴刪除
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'


//makeLink, 建立指向資料夾to之目錄連結fp(Windows之junction不需權限; 其他平台忽略型別而建符號連結)
function makeLink(to, fp) {
    fs.symlinkSync(path.resolve(to), fp, 'junction')
}


//rmLink, 只移除目錄連結fp本身(其指向不動): Windows之junction以rmdirSync, 其他平台之符號連結以unlinkSync(rmdirSync對符號連結為ENOTDIR)
function rmLink(fp) {
    if (process.platform === 'win32') {
        fs.rmdirSync(fp)
    }
    else {
        fs.unlinkSync(fp)
    }
}


//volumeGuidOf, 路徑所在磁碟區之GUID路徑('\\?\Volume{...}\'), 只Windows(mountvol列出不需系統管理員權限); 取不到者null
function volumeGuidOf(fp) {
    if (process.platform !== 'win32') {
        return null
    }
    let drive = path.resolve(fp).slice(0, 2)
    let r = spawnSync('mountvol', [drive + '\\', '/L'], { windowsHide: true, encoding: 'utf8' })
    let m = /\\\\\?\\Volume\{[0-9a-fA-F-]+\}\\/.exec(String(r.stdout || ''))
    return m ? m[0] : null
}


//makeMountLink, 建立指向資料夾to之掛載點型目錄連結fp(junction之指向以磁碟區GUID路徑表示; Node之lstat回報為資料夾而非連結, 只有realpathSync.native解得出指向); 成功回true, 不支援(非Windows、取不到GUID、建立後lstat仍回報為連結)者回false且不留下連結
function makeMountLink(to, fp) {
    let guid = volumeGuidOf(to)
    if (guid === null) {
        return false
    }
    let abs = path.resolve(to)
    fs.symlinkSync(guid + abs.slice(3), fp, 'junction')
    let s = fs.lstatSync(fp)
    if (s.isSymbolicLink() || !s.isDirectory()) {
        fs.rmdirSync(fp)
        return false
    }
    return true
}


//isLinkEnt, 目錄項是否為連結: Dirent之isSymbolicLink(libuv對全部重解析點皆是, 含lstat回報為資料夾之掛載點型目錄連結)或lstat之isSymbolicLink(s為null即lstat取不到)
function isLinkEnt(ent, s) {
    return ent.isSymbolicLink() || (s !== null && s.isSymbolicLink())
}


//lstatEnt, 取lstat; 掛載點型目錄連結之目標刪除後Windows之lstat拋ENOENT(上層列舉之Dirent仍為連結), 此情形回null(第1360項)
function lstatEnt(fp, ent) {
    try {
        return fs.lstatSync(fp)
    }
    catch (err) {
        if (err.code === 'ENOENT' && ent.isSymbolicLink()) {
            return null
        }
        throw err
    }
}


//walk, 不跟進連結地走訪root之下全部項目, 依名稱排序, 對每項呼叫fn(路徑, lstat結果, 是否為連結)
function walk(root, fn) {
    let ents = fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : (a.name > b.name ? 1 : 0)))
    for (let ent of ents) {
        let fp = path.join(root, ent.name)
        let s = lstatEnt(fp, ent)
        let link = isLinkEnt(ent, s)
        fn(fp, s, link)
        if (!link && s.isDirectory()) {
            walk(fp, fn)
        }
    }
}


//snapshot, root之下全部項目: 'd <相對路徑>'、'f <相對路徑>=<內容>'、'l <相對路徑>'
function snapshot(root) {
    let rs = []
    walk(root, (fp, s, link) => {
        let rel = path.relative(root, fp).replaceAll(path.sep, '/')
        if (link) {
            rs.push(`l ${rel}`)
        }
        else if (s.isDirectory()) {
            rs.push(`d ${rel}`)
        }
        else {
            rs.push(`f ${rel}=${fs.readFileSync(fp, 'utf8')}`)
        }
    })
    return rs
}


//listLinks, root之下全部連結之路徑
function listLinks(root) {
    let links = []
    walk(root, (fp, s, link) => {
        if (link) {
            links.push(fp)
        }
    })
    return links
}


//targetOf, 連結之指向(readlinkSync; 掛載點型者readlinkSync回EINVAL, 改以realpathSync.native); 取不到者null
function targetOf(fp) {
    try {
        return path.resolve(path.dirname(fp), fs.readlinkSync(fp))
    }
    catch (err) {}
    try {
        return fs.realpathSync.native(fp)
    }
    catch (err) {}
    return null
}


//removeSandbox, 清除沙盒root; 不存在時不做事; 移除連結本身後其指向若原存在而消失即拋錯
function removeSandbox(root) {
    if (!fs.existsSync(root)) {
        return
    }
    for (let fp of listLinks(root)) {
        let to = targetOf(fp)
        let existed = to !== null && fs.existsSync(to)
        try {
            fs.unlinkSync(fp)
        }
        catch (err) {
            fs.rmdirSync(fp)
        }
        if (existed && !fs.existsSync(to)) {
            throw new Error(`link target lost: ${to}`)
        }
    }
    if (listLinks(root).length > 0) {
        throw new Error(`links remain under sandbox`)
    }
    fs.rmSync(root, { recursive: true, force: true })
}


export { makeLink, rmLink, makeMountLink, volumeGuidOf, snapshot, listLinks, removeSandbox }
