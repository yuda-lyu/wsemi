//MSG_UNREADABLE, 不可讀時拋出之固定訊息(V19, 同各函數對不可讀opt之固定訊息; 不含getter所拋之文字, V20)
let MSG_UNREADABLE = 'invalid opt: must be a readable object'


//execOptChk, opt本身不可讀(已撤銷之Proxy、getPrototypeOf陷阱拋錯)時拋出固定訊息, 其餘(未給、陣列或類別實例等非一般物件)不拋
//  修前即以「opt本身不可讀」回報錯誤之函數於讀取各鍵之前呼叫一次(execProcess、execProcessPortPids系、execCliJsonFile、buildSpawnArgs), 維持其既有之結果形狀;
//  修前視為未給而照常執行者(execCli、execCliSession、execCliJsonRpc: 批6裁定③, 已撤銷之Proxy非一般物件, 依K3視為未給)不呼叫
function execOptChk(rd) {
    if (rd.opt === 'unreadable') {
        throw new Error(MSG_UNREADABLE)
    }
}


//execOptRead, 以getOptReader(rd)讀opt之一個自有鍵, 內部共用不對外(dspec V4、R-EXEC-OWNOPT-01)
//  getOptReader只讀一般物件之自有屬性(不讀繼承鍵: Object.prototype被汙染時不洩入), 每鍵只取一次(getter只呼叫一次), 取描述子或getter拋錯為'unreadable'
//  本函數於該鍵為'unreadable'時拋出(該鍵之取描述子、getter拋錯), 由呼叫端之try承接並以各函數既有之結果物件或reject說明字串回報(固定訊息, 不含getter所拋之文字, V19、V20); 其餘(未給、opt為陣列、類別實例、已撤銷之Proxy等非一般物件)回傳undefined或原值(opt本身不可讀之處置見execOptChk)
//  不是第二套讀取器: 只包一層rd.status與rd.read, 讀取之單一實作仍在getOptReader
function execOptRead(rd, key) {
    let v = rd.read(key)
    if (rd.status(key) === 'unreadable') {
        throw new Error(MSG_UNREADABLE)
    }
    return v
}


//execOptDbg, 取opt.debug與opt.funLog(已由getOptReader於入口讀過, 不再讀呼叫端之opt)之{ debug, funLog }, 供optVal.defer之flush與下層函數沿用
//  debug不可讀、或debug為true而funLog不可讀時拋出(同execOptRead, 維持「讀取拋錯以各函數既有之結果回報」之行為); funLog只於debug為true時才讀(同getOptReader)
function execOptDbg(rd) {
    if (rd.status('debug') === 'unreadable') {
        throw new Error(MSG_UNREADABLE)
    }
    if (rd.debug && rd.status('funLog') === 'unreadable') {
        throw new Error(MSG_UNREADABLE)
    }
    return { debug: rd.debug, funLog: rd.funLog }
}


export { execOptDbg, execOptChk }
export default execOptRead
