import tz from './_tz.mjs'


//本檔為內部使用, 不由index匯出(排程第864項)


/**
 * 取現在時間於執行環境之本機時區之牆鐘欄位字串與偏移(供now2str、nowms2str、nowDay2str、now2strp、nowms2strp之單一實作):
 * 不經dayjs之format(不受使用端dayjs全域語系與preParsePostFormat等外掛影響, 偏移不捨入至15分), 牆鐘與偏移同date2str(tz.zoneWall)
 *
 * @returns {Object} 回傳{ wall, iso }: wall為真實牆鐘'YYYY-MM-DDTHH:mm:ss.SSS'(供nowDay2str、now2strp、nowms2strp), iso為'YYYY-MM-DDTHH:mm:ss.SSS±HH:mm'(同datems2str, 供now2str、nowms2str); 年份超出0000~9999時為''
 */
function nowLocal() {
    let ms = Date.now()
    let { wall, offM } = tz.zoneWall(ms)
    return {
        wall: tz.fmtWall(wall, true),
        iso: tz.instantIso(ms, offM, true),
    }
}


export default nowLocal
