//本檔為內部使用, 不由index匯出: 強制落定後子程序真正結束之通知(R-EXEC-EXIT-01), execProcess與execCli共用, 使兩者之事件種類與欄位相同
//  強制落定: 逾時或中止後已終止程序樹而仍收不到close, 於時限後逕行落定; 其後close才發生者由此通知一次, 使呼叫端得知子程序何時結束
//  close於子程序已結束且其管線皆已關閉後才由node發出, 故通知當下該pid已不存在; 只表示子程序本身已結束, 其衍生之行程可能仍在執行


//execExitTrace, trace為getTrace所得之函數(未給onTrace者為null, 不通知); code非數字(因訊號結束)與signal非字串(正常結束)者為null
function execExitTrace(trace, pid, code, signal) {
    if (trace === null) {
        return
    }
    trace('exit', {
        pid: typeof pid === 'number' ? pid : null,
        code: typeof code === 'number' ? code : null,
        signal: typeof signal === 'string' ? signal : null,
    })
}


export default execExitTrace
