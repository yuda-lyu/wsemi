export { default as pmMap } from '../../src/pmMap.mjs'
export { default as ispint } from '../../src/ispint.mjs'
export { default as isfun } from '../../src/isfun.mjs'
export { default as iseobj } from '../../src/iseobj.mjs'
export { default as isearr } from '../../src/isearr.mjs'
export { default as isbol } from '../../src/isbol.mjs'
//用不含診斷出口之本體: rollupParfor之樣板只以單一引數呼叫, 用src/cint.mjs會使每份產物多帶診斷輸出之相依(R-BUNDLE-LOWER-01規則5)
export { default as cint } from '../../src/_cintBase.mjs'
