import net from 'net'
import assert from 'assert/strict'
import isPublicIp from '../src/isPublicIp.mjs'


//規格: src/isPublicIp.mjs之JSDoc; 規則帳本R-NET-PUBLICIP-01(sgud/rule/rulebook_publicip.md)
//  標準答案另以登錄表之列與net.BlockList計算(與被測函數之比對方式不同), 逐區段驗首、末、前一、後一位址
describe(`isPublicIp`, function() {

    let test = () => {

        let ms = []

        for (let addr of ['8.8.8.8', '2606:4700:4700::1111', '192.168.1.1', '169.254.169.254', '::1', '::ffff:8.8.8.8', '::ffff:127.0.0.1', '127.1', '010.0.0.1', 'fe80::1%eth0', 'example.com']) {
            let b = isPublicIp(addr)
            // console.log(addr, b)
            ms.push({ [addr]: b })
        }

        // console.log('ms', ms)
        return ms
    }
    // 8.8.8.8 true
    // 2606:4700:4700::1111 true
    // 192.168.1.1 false
    // 169.254.169.254 false
    // ::1 false
    // ::ffff:8.8.8.8 true
    // ::ffff:127.0.0.1 false
    // 127.1 false
    // 010.0.0.1 false
    // fe80::1%eth0 false
    // example.com false
    let ms = [
        { '8.8.8.8': true },
        { '2606:4700:4700::1111': true },
        { '192.168.1.1': false },
        { '169.254.169.254': false },
        { '::1': false },
        { '::ffff:8.8.8.8': true },
        { '::ffff:127.0.0.1': false },
        { '127.1': false },
        { '010.0.0.1': false },
        { 'fe80::1%eth0': false },
        { 'example.com': false },
    ]

    it(`should return '${JSON.stringify(ms)}' when run test`, function() {
        assert.deepEqual(test(), ms)
    })

    //IANA之IPv4 Special-Purpose Address Registry(2026-12-08版)之全部25列與該表所載之可全球到達欄; 另加該表所無之多播
    let V4 = [
        ['0.0.0.0/8', false], ['0.0.0.0/32', false], ['10.0.0.0/8', false], ['100.64.0.0/10', false], ['127.0.0.0/8', false], ['169.254.0.0/16', false], ['172.16.0.0/12', false],
        ['192.0.0.0/24', false], ['192.0.0.0/29', false], ['192.0.0.8/32', false], ['192.0.0.9/32', true], ['192.0.0.10/32', true], ['192.0.0.170/32', false], ['192.0.0.171/32', false],
        ['192.0.2.0/24', false], ['192.31.196.0/24', true], ['192.52.193.0/24', true], ['192.88.99.0/24', null], ['192.88.99.2/32', false], ['192.168.0.0/16', false], ['192.175.48.0/24', true],
        ['198.18.0.0/15', false], ['198.51.100.0/24', false], ['203.0.113.0/24', false], ['240.0.0.0/4', false], ['255.255.255.255/32', false],
        ['224.0.0.0/4', false],
    ]
    //V4_STRICT, 登錄表為可全球到達而本函數較嚴者
    let V4_STRICT = ['192.0.0.9/32', '192.0.0.10/32']

    //IANA之IPv6 Special-Purpose Address Registry(2025-10-09版)之全部25列; 值為本函數之結果, 'v4'者依內嵌之IPv4
    let V6 = [
        ['::1/128', false], ['::/128', false], ['::ffff:0:0/96', 'v4'], ['64:ff9b::/96', 'v4'], ['64:ff9b:1::/48', false], ['100::/64', false], ['100:0:0:1::/64', false],
        ['2001::/23', false], ['2001::/32', false], ['2001:1::1/128', false], ['2001:1::2/128', false], ['2001:1::3/128', false], ['2001:2::/48', false], ['2001:3::/32', false],
        ['2001:4:112::/48', false], ['2001:10::/28', false], ['2001:20::/28', false], ['2001:30::/28', false], ['2001:db8::/32', false], ['2002::/16', 'v4'], ['2620:4f:8000::/48', true],
        ['3fff::/20', false], ['5f00::/16', false], ['fc00::/7', false], ['fe80::/10', false],
    ]

    let v4Num = (s) => s.split('.').reduce((a, v) => a * 256 + Number(v), 0)
    let v4Str = (n) => [24, 16, 8, 0].map((k) => Math.floor(n / 2 ** k) % 256).join('.')

    //v6Big、v6Str, 以BigInt計算(被測函數以16位元之陣列計算)
    let v6Big = (s) => {
        let [a, b] = s.split('::')
        let as = a === '' ? [] : a.split(':')
        let bs = b === undefined || b === '' ? [] : b.split(':')
        let gs = b === undefined ? as : [...as, ...new Array(8 - as.length - bs.length).fill('0'), ...bs]
        return gs.reduce((r, v) => (r << BigInt(16)) + BigInt(parseInt(v, 16)), BigInt(0))
    }
    let v6Str = (n) => {
        let hex = n.toString(16).padStart(32, '0')
        return Array.from({ length: 8 }, (v, i) => hex.slice(i * 4, i * 4 + 4)).join(':')
    }

    //ref4、ref6, 標準答案: 以net.BlockList登錄不公開之區段
    let bl4 = new net.BlockList()
    for (let [r, g] of V4) {
        if (g !== true || V4_STRICT.includes(r)) {
            let [a, k] = r.split('/')
            bl4.addSubnet(a, Number(k), 'ipv4')
        }
    }
    let ref4 = (s) => !bl4.check(s, 'ipv4')
    let bl6 = new net.BlockList()
    for (let [r, g] of V6) {
        if (g === false) {
            let [a, k] = r.split('/')
            bl6.addSubnet(a, Number(k), 'ipv6')
        }
    }
    let embed = [['::ffff:0:0', 96, 0], ['64:ff9b::', 96, 0], ['2002::', 16, 80]].map(([a, k, sh]) => [v6Big(a) >> BigInt(128 - k), BigInt(128 - k), BigInt(sh)])
    let ref6 = (n) => {
        for (let [pre, sh, at] of embed) {
            if ((n >> sh) === pre) {
                return ref4(v4Str(Number((n >> at) & BigInt(0xffffffff))))
            }
        }
        return (n >> BigInt(125)) === BigInt(1) && !bl6.check(v6Str(n), 'ipv6')
    }

    it(`every row of the IPv4 registry: the first and the last address, the one before and the one after`, function() {
        assert.equal(V4.length, 26 + 1)
        for (let [r, g] of V4) {
            let [a, k] = r.split('/')
            let first = v4Num(a)
            let last = first + 2 ** (32 - Number(k)) - 1
            let want = V4_STRICT.includes(r) ? false : g === true
            assert.deepEqual([r, isPublicIp(v4Str(first)), isPublicIp(v4Str(last))], [r, want, want])
            for (let n of [first - 1, last + 1]) {
                if (n >= 0 && n < 2 ** 32) {
                    let s = v4Str(n)
                    assert.deepEqual([r, s, isPublicIp(s)], [r, s, ref4(s)])
                }
            }
        }
    })

    it(`every row of the IPv6 registry: the first and the last address, the one before and the one after`, function() {
        assert.equal(V6.length, 25)
        let max = (BigInt(1) << BigInt(128)) - BigInt(1)
        for (let [r, g] of V6) {
            let [a, k] = r.split('/')
            let first = v6Big(a)
            let last = first + (BigInt(1) << BigInt(128 - Number(k))) - BigInt(1)
            for (let n of [first, last]) {
                let s = v6Str(n)
                assert.deepEqual([r, s, isPublicIp(s)], [r, s, g === 'v4' ? ref6(n) : g])
            }
            for (let n of [first - BigInt(1), last + BigInt(1)]) {
                if (n >= BigInt(0) && n <= max) {
                    let s = v6Str(n)
                    assert.deepEqual([r, s, isPublicIp(s)], [r, s, ref6(n)])
                }
            }
        }
    })

    it(`the limits of 2000::/3: only addresses inside can be public`, function() {
        assert.deepEqual(['1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', '2000::', '3fff:1000::', '3ffe:ffff::1', '4000::', 'ff02::1', 'fec0::1', '::2', '::8.8.8.8', '64:ff9b:0:0:0:1::1'].map((s) => [s, isPublicIp(s)]), [
            ['1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', false], ['2000::', true], ['3fff:1000::', true], ['3ffe:ffff::1', true], ['4000::', false], ['ff02::1', false], ['fec0::1', false], ['::2', false], ['::8.8.8.8', false], ['64:ff9b:0:0:0:1::1', false],
        ])
    })

    it(`an IPv6 address with an embedded IPv4 address has the result of that IPv4 address, for every row of the IPv4 registry`, function() {
        for (let [r] of V4) {
            let n = v4Num(r.split('/')[0])
            for (let m of [n, Math.max(0, n - 1)]) {
                let s = v4Str(m)
                let hex = [Math.floor(m / 65536), m % 65536].map((v) => v.toString(16)).join(':')
                let want = ref4(s)
                assert.deepEqual([`::ffff:${s}`, `::FFFF:${hex}`, `0:0:0:0:0:ffff:${s}`, `64:ff9b::${s}`, `64:ff9b::${hex}`, `2002:${hex}::1`].map(isPublicIp), new Array(6).fill(want), s)
            }
        }
    })

    it(`the range just before or after one with an embedded IPv4 address is not public`, function() {
        assert.deepEqual(['::fffe:8.8.8.8', '::1:0:8.8.8.8', '64:ff9b::1:8.8.8.8', '64:ff9a:ffff:ffff:ffff:ffff:8.8.8.8'].map((s) => [s, isPublicIp(s)]), [
            ['::fffe:8.8.8.8', false], ['::1:0:8.8.8.8', false], ['64:ff9b::1:8.8.8.8', false], ['64:ff9a:ffff:ffff:ffff:ffff:8.8.8.8', false],
        ])
    })

    it(`random addresses: the same as the calculation with net.BlockList (40000)`, function() {
        let bad = []
        let nPublic = 0
        let rnd = (k) => Math.floor(Math.random() * k)
        for (let i = 0; i < 20000; i++) {
            let s = v4Str(rnd(2 ** 32))
            let b = isPublicIp(s)
            nPublic += b ? 1 : 0
            if (b !== ref4(s)) {
                bad.push(s)
            }

            //一半由表內區段之前段產生, 使各區段皆被命中
            let gs = Array.from({ length: 8 }, () => rnd(65536))
            if (i % 2 === 0) {
                let base = v6Str(v6Big(V6[rnd(V6.length)][0].split('/')[0])).split(':').map((v) => parseInt(v, 16))
                let keep = 1 + rnd(7)
                gs = gs.map((v, j) => (j < keep ? base[j] : v))
            }
            let t = gs.map((v) => v.toString(16)).join(':')
            let b6 = isPublicIp(t)
            nPublic += b6 ? 1 : 0
            if (b6 !== ref6(v6Big(t))) {
                bad.push(t)
            }
        }
        assert.deepEqual(bad.slice(0, 5), [])
        assert.ok(nPublic > 10000 && nPublic < 39000, `${nPublic}`)
    })

    it(`strings that are not an IP address, and other values, are false`, function() {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        let bads = [
            '', ' ', '8.8.8.8 ', ' 8.8.8.8', '8.8.8.8\n', '8.8.8', '8.8.8.8.8', '8.8.8.', '.8.8.8', '8.8.8.256', '8.8.8.-1', '8.8.8.1e1', '8.8.8.08', '08.8.8.8', '8.8.8.00', '0008.8.8.8', '8,8,8,8', '8.8.8.8:80', '８.8.8.8',
            '127.1', '134744072', '0x8.8.8.8', '0x08080808', '010.8.8.8', 'localhost', 'example.com', 'http://8.8.8.8', '8.8.8.8/32',
            '[2606:4700::1]', '2606:4700::1%eth0', '2606:4700::1%', '2606:4700::1/64', '2606:4700::1 ', '2606:4700', '2606:4700:', ':2606:4700::1', '2606::4700::1', '2606:4700:::1', '2606:4700::1:', '2606:47000::1', '2606:470g::1', '2606::+1',
            '1:2:3:4:5:6:7', '2606:2:3:4:5:6:7:8::1::2', '2606:2:3:4:5:6:7:8:9', '2606:2:3:4:5:6:7:8::', '::2606:2:3:4:5:6:7:8', ':', '::ffff:8.8.8', '::ffff:8.8.8.08', '::ffff:8.8.8.8:1', '::8.8.8.8::', '8.8.8.8::', `${'0'.repeat(50)}::1`, '2606::'.padEnd(5000, '1'),
            undefined, null, 8, 134744072, true, {}, [], ['8.8.8.8'], new String('8.8.8.8'), Symbol('a'), () => '8.8.8.8', proxy, // eslint-disable-line no-new-wrappers
        ]
        for (let [i, v] of bads.entries()) {
            assert.ok(isPublicIp(v) === false, `#${i}`)
        }
        assert.ok(bads.length > 60)
    })

    it(`every accepted way of writing an address: letter case, leading zeros of a group, where '::' is, one group or more, the longest form`, function() {
        for (let s of ['2606:4700:4700::1111', '2606:4700:4700::1111'.toUpperCase().replace('2606', '2A00'), '2606:4700:4700:0000:0000:0000:0000:1111', '2606:4700:4700:0:0:0:0:1111', '2606::', '2606:4700:1:2:3:4:5::', '2606:4700:1:2:3:4::5', '2606:4700::1.2.3.4', '2606:4700:1:2:3:4:1.2.3.4', '0000:0000:0000:0000:0000:ffff:108.108.108.108']) {
            assert.deepEqual([s, net.isIPv6(s), isPublicIp(s)], [s, true, true])
        }
    })

})
