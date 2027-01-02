//V4_NOT_PUBLIC, 不算公開之IPv4區段[位址, 前綴長度, 說明]; 說明後為登錄表之配置年月
//  依據為IANA之IPv4 Special-Purpose Address Registry(<updated> 2026-12-08, 2027-01-02取用)之全部25列; 該表列為可全球到達(Globally Reachable為True)而仍列於此者: 192.0.0.9/32、192.0.0.10/32(協定專用之任播位址, 隨192.0.0.0/24整段較嚴處理)
//  未列於此者: 192.31.196.0/24(AS112, 2014-12)、192.52.193.0/24(AMT, 2014-12)、192.175.48.0/24(AS112, 1996-01), 登錄表皆為可全球到達
let V4_NOT_PUBLIC = /*#__PURE__*/[
    ['0.0.0.0', 8, '本網路, 含0.0.0.0/32(1981-09)'],
    ['10.0.0.0', 8, '私有(1996-02)'],
    ['100.64.0.0', 10, '電信業者共用(2012-04)'],
    ['127.0.0.0', 8, '本機(1981-09)'],
    ['169.254.0.0', 16, '鏈路本地, 含雲端主機之中繼資料位址(2005-05)'],
    ['172.16.0.0', 12, '私有(1996-02)'],
    ['192.0.0.0', 24, 'IETF協定專用, 含192.0.0.0/29(2011-06)、192.0.0.8/32(2015-03)、192.0.0.9/32(2015-10)、192.0.0.10/32(2017-02)、192.0.0.170/32與192.0.0.171/32(2013-02)(2010-01)'],
    ['192.0.2.0', 24, '文件範例TEST-NET-1(2010-01)'],
    ['192.88.99.0', 24, '已停用之6to4轉接任播(2001-06, 2015-03終止), 含192.88.99.2/32(2012-10)'],
    ['192.168.0.0', 16, '私有(1996-02)'],
    ['198.18.0.0', 15, '效能量測(1999-03)'],
    ['198.51.100.0', 24, '文件範例TEST-NET-2(2010-01)'],
    ['203.0.113.0', 24, '文件範例TEST-NET-3(2010-01)'],
    ['224.0.0.0', 4, '多播; 不在上述登錄表, 依IANA之IPv4 Address Space Registry'],
    ['240.0.0.0', 4, '保留(1989-08), 含255.255.255.255/32廣播(1984-10)'],
].map(([s, n]) => [toV4(s), n])


//V6_NOT_PUBLIC, 不算公開之IPv6區段: 2000::/3(全球單播)以外者一律不算公開, 此表只列其內者
//  依據為IANA之IPv6 Special-Purpose Address Registry(<updated> 2025-10-09, 2027-01-02取用)之全部25列
//  在2000::/3以外而不必列者: ::1/128與::/128(2006-02)、::ffff:0:0/96(2006-02, 依內嵌者)、64:ff9b::/96(2010-10, 依內嵌者)、64:ff9b:1::/48(2017-06)、100::/64(2012-06)、100:0:0:1::/64(2025-04)、5f00::/16(2024-04)、fc00::/7(2005-10)、fe80::/10(2006-02)
//  在2000::/3以內而不列者: 2002::/16(2001-02, 依內嵌者)、2620:4f:8000::/48(AS112, 2011-05, 可全球到達)
let V6_NOT_PUBLIC = /*#__PURE__*/[
    ['2001::', 23, 'IETF協定專用(2000-09), 整段較嚴處理: 含2001::/32(2006-01)、2001:1::1/128(2015-10)、2001:1::2/128(2017-02)、2001:1::3/128(2024-04)、2001:2::/48(2008-04)、2001:3::/32(2014-12)、2001:4:112::/48(2014-12)、2001:10::/28(2007-03, 2014-03終止)、2001:20::/28(2014-07)、2001:30::/28(2022-12)'],
    ['2001:db8::', 32, '文件範例(2004-07)'],
    ['3fff::', 20, '文件範例(2024-07)'],
].map(([s, n]) => [toV6(s), n])


//V6_EMBED, 內嵌IPv4之IPv6區段[位址, 前綴長度, IPv4起始之16位元組序], 依內嵌之IPv4判定
let V6_EMBED = /*#__PURE__*/[
    ['::ffff:0:0', 96, 6], //IPv4對映(2006-02)
    ['64:ff9b::', 96, 6], //IPv4與IPv6轉譯(2010-10)
    ['2002::', 16, 1], //6to4(2001-02)
].map(([s, n, i]) => [toV6(s), n, i])


//toV4, 四段十進位之IPv4轉為2個16位元之陣列, 不合者為null: 各段0至255, 不收前導零、縮寫(127.1)、十六進位與八進位(其意義依解析程式而異)
function toV4(s) {
    let m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
    if (m === null) {
        return null
    }
    let b = m.slice(1)
    if (b.some((v) => Number(v) > 255 || (v.length > 1 && v[0] === '0'))) {
        return null
    }
    return [Number(b[0]) * 256 + Number(b[1]), Number(b[2]) * 256 + Number(b[3])]
}


//toV6, IPv6轉為8個16位元之陣列, 不合者為null: '::'至多一個且至少代表一段, 末段可為四段十進位之IPv4; 不收區域識別('%eth0')與方括號
function toV6(s) {

    //末段為IPv4者先換成兩段十六進位
    let i = s.lastIndexOf(':')
    if (i >= 0 && s.includes('.')) {
        let v4 = toV4(s.slice(i + 1))
        if (v4 === null) {
            return null
        }
        s = s.slice(0, i + 1) + v4.map((v) => v.toString(16)).join(':')
    }

    let ps = s.split('::')
    if (ps.length > 2) {
        return null
    }
    let gs = ps.map((p) => p === '' ? [] : p.split(':'))
    if (gs.some((g) => g.some((v) => !/^[0-9a-f]{1,4}$/i.test(v)))) {
        return null
    }
    let n = gs[0].length + (ps.length === 2 ? gs[1].length : 0)
    if (ps.length === 2 ? n > 7 : n !== 8) {
        return null
    }
    let r = ps.length === 2 ? [...gs[0], ...new Array(8 - n).fill('0'), ...gs[1]] : gs[0]
    return r.map((v) => parseInt(v, 16))
}


//inRange, 位址(16位元之陣列)是否在區段內
function inRange(a, base, bits) {
    for (let i = 0; bits > 0; i++, bits -= 16) {
        let shift = bits >= 16 ? 0 : 16 - bits
        if ((a[i] >> shift) !== (base[i] >> shift)) {
            return false
        }
    }
    return true
}


/**
 * 判斷字串是否為公開(可經由網際網路到達)之IP位址
 *
 * 供伺服器代使用者連線前，排除本機、內部網路、雲端主機中繼資料位址與各種保留位址。判斷依IANA之兩份特殊用途位址登錄表(IPv4為2026-12-08版，IPv6為2025-10-09版)，只作計算，不查詢網路，前後端皆可用。
 *
 * 規則：
 * 1. IPv4：私有、本機、鏈路本地(169.254.0.0/16)、電信業者共用(100.64.0.0/10)、文件範例、效能量測、多播、保留等區段為false，其餘為true；192.0.0.0/24與192.88.99.0/24整段為false
 * 2. IPv6：全球單播(2000::/3)以外者為false；其內之2001::/23、2001:db8::/32、3fff::/20為false，其餘為true
 * 3. 內嵌IPv4之IPv6(::ffff:0:0/96、64:ff9b::/96、2002::/16)依內嵌之IPv4判定
 * 4. 不是IP位址之字串與非字串一律為false，包括：主機名稱、前後有空白、含方括號或埠號、含區域識別('fe80::1%eth0')、有前導零('010.0.0.1')、縮寫('127.1')、十六進位或整數寫法('0x7f000001'、'2130706433')。後四種寫法各程式之解讀不同，故不猜測
 *
 * 只判斷所給之位址。主機名稱須先解析成位址，並直接連線至判斷過之位址；判斷後再以名稱連線者，第二次解析可能得到別的位址。轉址後之位址亦須重新判斷。自己機構之公開網段若只供內部使用，本函數仍回true，須另行排除。
 *
 * Unit Test: {@link https://github.com/yuda-lyu/wsemi/blob/master/test/isPublicIp.test.mjs Github}
 * @memberOf wsemi
 * @param {String} addr 輸入IP位址字串
 * @returns {Boolean} 回傳是否為公開位址之布林值，不拋錯
 * @example
 *
 * console.log(isPublicIp('8.8.8.8'), isPublicIp('2606:4700:4700::1111'))
 * // => true true
 *
 * console.log(isPublicIp('192.168.1.1'), isPublicIp('169.254.169.254'), isPublicIp('::1'))
 * // => false false false
 *
 * console.log(isPublicIp('::ffff:8.8.8.8'), isPublicIp('::ffff:127.0.0.1'))
 * // => true false
 *
 * console.log(isPublicIp('127.1'), isPublicIp('010.0.0.1'), isPublicIp('fe80::1%eth0'), isPublicIp('example.com'))
 * // => false false false false
 *
 */
function isPublicIp(addr) {
    if (typeof addr !== 'string' || addr.length > 45) { //45為IPv6最長之寫法(末段為IPv4者)
        return false
    }

    //IPv4
    let isPublicV4 = (a) => !V4_NOT_PUBLIC.some(([base, bits]) => inRange(a, base, bits))
    let v4 = toV4(addr)
    if (v4 !== null) {
        return isPublicV4(v4)
    }

    //IPv6
    let v6 = toV6(addr)
    if (v6 === null) {
        return false
    }
    for (let [base, bits, i] of V6_EMBED) {
        if (inRange(v6, base, bits)) {
            return isPublicV4(v6.slice(i, i + 2))
        }
    }
    return (v6[0] >> 13) === 1 && !V6_NOT_PUBLIC.some(([base, bits]) => inRange(v6, base, bits)) //2000::/3
}


export default isPublicIp
