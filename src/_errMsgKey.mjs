//getErrorMessage之內部模式鍵(內部模組不進index), 規則見sgud/rule/rulebook_cverr.md R-CV-ERR-01
//
//NO_CAUSE, 內部呼叫(cvErr)於opt附此鍵且值為true者: 不取最外層物件之cause(取訊息與轉JSON皆不帶), message為物件者其最外層之cause亦同;
//以Symbol為鍵, 使用端之opt無此鍵, 非公開選項(同_diagKit.mjs之MODE_KEY)
const NO_CAUSE = Symbol('noCause')


export { NO_CAUSE }
