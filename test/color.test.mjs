import assert from 'assert'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import each from 'lodash-es/each.js'
import sortBy from 'lodash-es/sortBy.js'
import oc from '../src/color.mjs'
import iseobj from '../src/iseobj.mjs'
import cdbl from '../src/cdbl.mjs'
import { runChildCase } from './tools/runChildCase.mjs'
import { scaleOk } from './tools/workScale.mjs'

let __dirname = dirname(fileURLToPath(import.meta.url))


describe(`color`, function() {

    it(`should return 'rgb(179, 128, 162)' when mix input '#cd', 0.5, 'hsl (320, 50%, 40%)', 0.5, 'toRgbString'`, function() {
        let r = oc.mix('#cd', 0.5, 'hsl (320, 50%, 40%)', 0.5, 'toRgbString')
        let rr = 'rgb(179, 128, 162)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgb(153, 51, 119)' when mix input '#cd', 0, 'hsl (320, 50%, 40%)', 1, 'toRgbString'`, function() {
        let r = oc.mix('#cd', 0, 'hsl (320, 50%, 40%)', 1, 'toRgbString')
        let rr = 'rgb(153, 51, 119)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgb(0, 0, 0)' when mix input '#cd', 0, 'hsl (320, 50%, 40%)', 0, 'toRgbString'`, function() {
        let r = oc.mix('#cd', 0, 'hsl (320, 50%, 40%)', 0, 'toRgbString')
        let rr = 'rgb(0, 0, 0)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return { r: 189, g: 60, b: 68, a: 0.55 } when mix input 'rgb(250, 120, 50)', 0.5, 'hsva (320, 100%, 50%, 0.1)', 0.5, 'toRgba'`, function() {
        let r = oc.mix('rgb(250, 120, 50)', 0.5, 'hsva (320, 100%, 50%, 0.1)', 0.5, 'toRgba')
        let rr = { r: 189, g: 60, b: 68, a: 0.55 }
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(205, 205, 205, 1)' when toRgbaString input '#cd'`, function() {
        let r = oc.toRgbaString('#cd')
        let rr = 'rgba(205, 205, 205, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(102, 170, 51, 1)' when toRgbaString input '#6a3'`, function() {
        let r = oc.toRgbaString('#6a3')
        let rr = 'rgba(102, 170, 51, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(107, 142, 35, 1)' when toRgbaString input '#6b8e23'`, function() {
        let r = oc.toRgbaString('#6b8e23')
        let rr = 'rgba(107, 142, 35, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(135, 206, 235, 1)' when toRgbaString input 'skyblue'`, function() {
        let r = oc.toRgbaString('skyblue')
        let rr = 'rgba(135, 206, 235, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 0, 1)' when toRgbaString input 'rgb (255, 0, 0)'`, function() {
        let r = oc.toRgbaString('rgb (255, 0, 0)')
        let rr = 'rgba(255, 0, 0, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 200, 30, 1)' when toRgbaString input 'rgb (255 200 30)'`, function() {
        let r = oc.toRgbaString('rgb (255 200 30)')
        let rr = 'rgba(255, 200, 30, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 1)' when toRgbaString input 'rgb (50% 12% 8%)'`, function() {
        let r = oc.toRgbaString('rgb (50% 12% 8%)')
        let rr = 'rgba(128, 31, 20, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 0, 1)' when toRgbaString input 'rgb 255, 0, 0'`, function() {
        let r = oc.toRgbaString('rgb 255, 0, 0')
        let rr = 'rgba(255, 0, 0, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 200, 30, 1)' when toRgbaString input 'rgb 255 200 30'`, function() {
        let r = oc.toRgbaString('rgb 255 200 30')
        let rr = 'rgba(255, 200, 30, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 1)' when toRgbaString input 'rgb 50%, 12%, 8%'`, function() {
        let r = oc.toRgbaString('rgb 50%, 12%, 8%')
        let rr = 'rgba(128, 31, 20, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 1)' when toRgbaString input 'rgb 50% 12% 8%'`, function() {
        let r = oc.toRgbaString('rgb 50% 12% 8%')
        let rr = 'rgba(128, 31, 20, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 0, 0.1)' when toRgbaString input 'rgba (255, 0, 0, 0.1)'`, function() {
        let r = oc.toRgbaString('rgba (255, 0, 0, 0.1)')
        let rr = 'rgba(255, 0, 0, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 200, 30, 0.1)' when toRgbaString input 'rgba (255 200 30 0.1)'`, function() {
        let r = oc.toRgbaString('rgba (255 200 30 0.1)')
        let rr = 'rgba(255, 200, 30, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 0.1)' when toRgbaString input 'rgba (50%, 12%, 8%, 0.1)'`, function() {
        let r = oc.toRgbaString('rgba (50%, 12%, 8%, 0.1)')
        let rr = 'rgba(128, 31, 20, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 0.1)' when toRgbaString input 'rgba (50% 12% 8% 0.1)'`, function() {
        let r = oc.toRgbaString('rgba (50% 12% 8% 0.1)')
        let rr = 'rgba(128, 31, 20, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 0, 0.1)' when toRgbaString input 'rgba 255, 0, 0, 0.1'`, function() {
        let r = oc.toRgbaString('rgba 255, 0, 0, 0.1')
        let rr = 'rgba(255, 0, 0, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 200, 30, 0.1)' when toRgbaString input 'rgba 255 200 30 0.1'`, function() {
        let r = oc.toRgbaString('rgba 255 200 30 0.1')
        let rr = 'rgba(255, 200, 30, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 0.1)' when toRgbaString input 'rgba 50%, 12%, 8%, 0.1'`, function() {
        let r = oc.toRgbaString('rgba 50%, 12%, 8%, 0.1')
        let rr = 'rgba(128, 31, 20, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 0.123)' when toRgbaString input 'rgba 50% 12% 8% 0.123456'`, function() {
        let r = oc.toRgbaString('rgba 50% 12% 8% 0.123456')
        let rr = 'rgba(128, 31, 20, 0.123)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 1)' when toRgbaString input 'hsl (320, 100%, 50%)'`, function() {
        let r = oc.toRgbaString('hsl (320, 100%, 50%)')
        let rr = 'rgba(255, 0, 170, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 1)' when toRgbaString input 'hsl (320 100% 50%)'`, function() {
        let r = oc.toRgbaString('hsl (320 100% 50%)')
        let rr = 'rgba(255, 0, 170, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 1)' when toRgbaString input 'hsl (320, 1, 0.5)'`, function() {
        let r = oc.toRgbaString('hsl (320, 1, 0.5)')
        let rr = 'rgba(255, 0, 170, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 1)' when toRgbaString input 'hsl (320 1 0.5)'`, function() {
        let r = oc.toRgbaString('hsl (320 1 0.5)')
        let rr = 'rgba(255, 0, 170, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 1)' when toRgbaString input 'hsl 320, 100%, 50%'`, function() {
        let r = oc.toRgbaString('hsl 320, 100%, 50%')
        let rr = 'rgba(255, 0, 170, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 1)' when toRgbaString input 'hsl 320 100% 50%'`, function() {
        let r = oc.toRgbaString('hsl 320 100% 50%')
        let rr = 'rgba(255, 0, 170, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 1)' when toRgbaString input 'hsl 320, 1, 0.5'`, function() {
        let r = oc.toRgbaString('hsl 320, 1, 0.5')
        let rr = 'rgba(255, 0, 170, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 1)' when toRgbaString input 'hsl 320 1 0.5'`, function() {
        let r = oc.toRgbaString('hsl 320 1 0.5')
        let rr = 'rgba(255, 0, 170, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 0.1)' when toRgbaString input 'hsla (320, 100%, 50%, 0.1)'`, function() {
        let r = oc.toRgbaString('hsla (320, 100%, 50%, 0.1)')
        let rr = 'rgba(255, 0, 170, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 0.1)' when toRgbaString input 'hsla (320 100% 50% 0.1)'`, function() {
        let r = oc.toRgbaString('hsla (320 100% 50% 0.1)')
        let rr = 'rgba(255, 0, 170, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 0.1)' when toRgbaString input 'hsla (320, 1, 0.5, 0.1)'`, function() {
        let r = oc.toRgbaString('hsla (320, 1, 0.5, 0.1)')
        let rr = 'rgba(255, 0, 170, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 0.1)' when toRgbaString input 'hsla (320 1 0.5 0.1)'`, function() {
        let r = oc.toRgbaString('hsla (320 1 0.5 0.1)')
        let rr = 'rgba(255, 0, 170, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 0.1)' when toRgbaString input 'hsla 320, 100%, 50%, 0.1'`, function() {
        let r = oc.toRgbaString('hsla 320, 100%, 50%, 0.1')
        let rr = 'rgba(255, 0, 170, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 0.1)' when toRgbaString input 'hsla 320 100% 50% 0.1'`, function() {
        let r = oc.toRgbaString('hsla 320 100% 50% 0.1')
        let rr = 'rgba(255, 0, 170, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 0.1)' when toRgbaString input 'hsla 320, 1, 0.5, 0.1'`, function() {
        let r = oc.toRgbaString('hsla 320, 1, 0.5, 0.1')
        let rr = 'rgba(255, 0, 170, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 0, 170, 0.1)' when toRgbaString input 'hsla 320 1 0.5 0.1'`, function() {
        let r = oc.toRgbaString('hsla 320 1 0.5 0.1')
        let rr = 'rgba(255, 0, 170, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 1)' when toRgbaString input 'hsv (320, 100%, 50%)'`, function() {
        let r = oc.toRgbaString('hsv (320, 100%, 50%)')
        let rr = 'rgba(128, 0, 85, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 1)' when toRgbaString input 'hsv (320 100% 50%)'`, function() {
        let r = oc.toRgbaString('hsv (320 100% 50%)')
        let rr = 'rgba(128, 0, 85, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 1)' when toRgbaString input 'hsv (320, 1, 0.5)'`, function() {
        let r = oc.toRgbaString('hsv (320, 1, 0.5)')
        let rr = 'rgba(128, 0, 85, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 1)' when toRgbaString input 'hsv (320 1 0.5)'`, function() {
        let r = oc.toRgbaString('hsv (320 1 0.5)')
        let rr = 'rgba(128, 0, 85, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 1)' when toRgbaString input 'hsv 320, 100%, 50%'`, function() {
        let r = oc.toRgbaString('hsv 320, 100%, 50%')
        let rr = 'rgba(128, 0, 85, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 1)' when toRgbaString input 'hsv 320 100% 50%'`, function() {
        let r = oc.toRgbaString('hsv 320 100% 50%')
        let rr = 'rgba(128, 0, 85, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 1)' when toRgbaString input 'hsv 320, 1, 0.5'`, function() {
        let r = oc.toRgbaString('hsv 320, 1, 0.5')
        let rr = 'rgba(128, 0, 85, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 1)' when toRgbaString input 'hsv 320 1 0.5'`, function() {
        let r = oc.toRgbaString('hsv 320 1 0.5')
        let rr = 'rgba(128, 0, 85, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 0.1)' when toRgbaString input 'hsva (320, 100%, 50%, 0.1)'`, function() {
        let r = oc.toRgbaString('hsva (320, 100%, 50%, 0.1)')
        let rr = 'rgba(128, 0, 85, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 0.1)' when toRgbaString input 'hsva (320 100% 50% 0.1)'`, function() {
        let r = oc.toRgbaString('hsva (320 100% 50% 0.1)')
        let rr = 'rgba(128, 0, 85, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 0.1)' when toRgbaString input 'hsva (320, 1, 0.5, 0.1)'`, function() {
        let r = oc.toRgbaString('hsva (320, 1, 0.5, 0.1)')
        let rr = 'rgba(128, 0, 85, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 0.1)' when toRgbaString input 'hsva (320 1 0.5 0.1)'`, function() {
        let r = oc.toRgbaString('hsva (320 1 0.5 0.1)')
        let rr = 'rgba(128, 0, 85, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 0.1)' when toRgbaString input 'hsva 320, 100%, 50%, 0.1'`, function() {
        let r = oc.toRgbaString('hsva 320, 100%, 50%, 0.1')
        let rr = 'rgba(128, 0, 85, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 0.1)' when toRgbaString input 'hsva 320 100% 50% 0.1'`, function() {
        let r = oc.toRgbaString('hsva 320 100% 50% 0.1')
        let rr = 'rgba(128, 0, 85, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 0.1)' when toRgbaString input 'hsva 320, 1, 0.5, 0.1'`, function() {
        let r = oc.toRgbaString('hsva 320, 1, 0.5, 0.1')
        let rr = 'rgba(128, 0, 85, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 0, 85, 0.1)' when toRgbaString input 'hsva 320 1 0.5 0.1'`, function() {
        let r = oc.toRgbaString('hsva 320 1 0.5 0.1')
        let rr = 'rgba(128, 0, 85, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 150, 50, 1)' when toRgbaString input { r: 255, g: 150, b: 50 }`, function() {
        let r = oc.toRgbaString({ r: 255, g: 150, b: 50 })
        let rr = 'rgba(255, 150, 50, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 150, 50, 1)' when toRgbaString input { R: 255, G: 150, B: 50 }`, function() {
        let r = oc.toRgbaString({ R: 255, G: 150, B: 50 })
        let rr = 'rgba(255, 150, 50, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 150, 50, 1)' when toRgbaString input { r: '50%', g: 150, b: 50 }`, function() {
        let r = oc.toRgbaString({ r: '50%', g: 150, b: 50 })
        let rr = 'rgba(128, 150, 50, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 1)' when toRgbaString input { r: '50%', g: '12%', b: '8%' }`, function() {
        let r = oc.toRgbaString({ r: '50%', g: '12%', b: '8%' })
        let rr = 'rgba(128, 31, 20, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 150, 50, 0.1)' when toRgbaString input { r: 255, g: 150, b: 50, a: 0.1 }`, function() {
        let r = oc.toRgbaString({ r: 255, g: 150, b: 50, a: 0.1 })
        let rr = 'rgba(255, 150, 50, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(255, 150, 50, 0.1)' when toRgbaString input { R: 255, G: 150, B: 50, A: 0.1 }`, function() {
        let r = oc.toRgbaString({ R: 255, G: 150, B: 50, A: 0.1 })
        let rr = 'rgba(255, 150, 50, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 150, 50, 0.1)' when toRgbaString input { r: '50%', g: 150, b: 50, a: 0.1 }`, function() {
        let r = oc.toRgbaString({ r: '50%', g: 150, b: 50, a: 0.1 })
        let rr = 'rgba(128, 150, 50, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(128, 31, 20, 0.1)' when toRgbaString input { r: '50%', g: '12%', b: '8%', a: 0.1 }`, function() {
        let r = oc.toRgbaString({ r: '50%', g: '12%', b: '8%', a: 0.1 })
        let rr = 'rgba(128, 31, 20, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(34, 31, 46, 1)' when toRgbaString input { h: 255, s: 0.2, l: 0.15 }`, function() {
        let r = oc.toRgbaString({ h: 255, s: 0.2, l: 0.15 })
        let rr = 'rgba(34, 31, 46, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(34, 31, 46, 1)' when toRgbaString input { H: 255, S: 0.2, L: 0.15 }`, function() {
        let r = oc.toRgbaString({ H: 255, S: 0.2, L: 0.15 })
        let rr = 'rgba(34, 31, 46, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(19, 18, 23, 1)' when toRgbaString input { h: 255, s: '12%', l: '8%' }`, function() {
        let r = oc.toRgbaString({ h: 255, s: '12%', l: '8%' })
        let rr = 'rgba(19, 18, 23, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(31, 46, 46, 1)' when toRgbaString input { h: '50%', s: 0.2, l: 0.15 }`, function() {
        let r = oc.toRgbaString({ h: '50%', s: 0.2, l: 0.15 })
        let rr = 'rgba(31, 46, 46, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(18, 23, 23, 1)' when toRgbaString input { h: '50%', s: '12%', l: '8%' }`, function() {
        let r = oc.toRgbaString({ h: '50%', s: '12%', l: '8%' })
        let rr = 'rgba(18, 23, 23, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(34, 31, 46, 0.1)' when toRgbaString input { h: 255, s: 0.2, l: 0.15, a: 0.1 }`, function() {
        let r = oc.toRgbaString({ h: 255, s: 0.2, l: 0.15, a: 0.1 })
        let rr = 'rgba(34, 31, 46, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(34, 31, 46, 0.1)' when toRgbaString input { H: 255, S: 0.2, L: 0.15, A: 0.1 }`, function() {
        let r = oc.toRgbaString({ H: 255, S: 0.2, L: 0.15, A: 0.1 })
        let rr = 'rgba(34, 31, 46, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(19, 18, 23, 0.1)' when toRgbaString input { h: 255, s: '12%', l: '8%', a: 0.1 }`, function() {
        let r = oc.toRgbaString({ h: 255, s: '12%', l: '8%', a: 0.1 })
        let rr = 'rgba(19, 18, 23, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(31, 46, 46, 0.1)' when toRgbaString input { h: '50%', s: 0.2, l: 0.15, a: 0.1 }`, function() {
        let r = oc.toRgbaString({ h: '50%', s: 0.2, l: 0.15, a: 0.1 })
        let rr = 'rgba(31, 46, 46, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(18, 23, 23, 0.1)' when toRgbaString input { h: '50%', s: '12%', l: '8%', a: 0.1 }`, function() {
        let r = oc.toRgbaString({ h: '50%', s: '12%', l: '8%', a: 0.1 })
        let rr = 'rgba(18, 23, 23, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(33, 31, 38, 1)' when toRgbaString input { h: 255, s: 0.2, v: 0.15 }`, function() {
        let r = oc.toRgbaString({ h: 255, s: 0.2, v: 0.15 })
        let rr = 'rgba(33, 31, 38, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(33, 31, 38, 1)' when toRgbaString input { H: 255, S: 0.2, V: 0.15 }`, function() {
        let r = oc.toRgbaString({ H: 255, S: 0.2, V: 0.15 })
        let rr = 'rgba(33, 31, 38, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(19, 18, 20, 1)' when toRgbaString input { h: 255, s: '12%', v: '8%' }`, function() {
        let r = oc.toRgbaString({ h: 255, s: '12%', v: '8%' })
        let rr = 'rgba(19, 18, 20, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(31, 38, 38, 1)' when toRgbaString input { h: '50%', s: 0.2, v: 0.15 }`, function() {
        let r = oc.toRgbaString({ h: '50%', s: 0.2, v: 0.15 })
        let rr = 'rgba(31, 38, 38, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(18, 20, 20, 1)' when toRgbaString input { h: '50%', s: '12%', v: '8%' }`, function() {
        let r = oc.toRgbaString({ h: '50%', s: '12%', v: '8%' })
        let rr = 'rgba(18, 20, 20, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(33, 31, 38, 0.1)' when toRgbaString input { h: 255, s: 0.2, v: 0.15, a: 0.1 }`, function() {
        let r = oc.toRgbaString({ h: 255, s: 0.2, v: 0.15, a: 0.1 })
        let rr = 'rgba(33, 31, 38, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(33, 31, 38, 0.1)' when toRgbaString input { H: 255, S: 0.2, V: 0.15, A: 0.1 }`, function() {
        let r = oc.toRgbaString({ H: 255, S: 0.2, V: 0.15, A: 0.1 })
        let rr = 'rgba(33, 31, 38, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(19, 18, 20, 0.1)' when toRgbaString input { h: 255, s: '12%', v: '8%', a: 0.1 }`, function() {
        let r = oc.toRgbaString({ h: 255, s: '12%', v: '8%', a: 0.1 })
        let rr = 'rgba(19, 18, 20, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(31, 38, 38, 0.1)' when toRgbaString input { h: '50%', s: 0.2, v: 0.15, a: 0.1 }`, function() {
        let r = oc.toRgbaString({ h: '50%', s: 0.2, v: 0.15, a: 0.1 })
        let rr = 'rgba(31, 38, 38, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(18, 20, 20, 0.1)' when toRgbaString input { h: '50%', s: '12%', v: '8%', a: 0.1 }`, function() {
        let r = oc.toRgbaString({ h: '50%', s: '12%', v: '8%', a: 0.1 })
        let rr = 'rgba(18, 20, 20, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(45, 45, 45, 1)' when toRgbaString input '#2d'`, function() {
        let r = oc.toRgbaString('#2d')
        let rr = 'rgba(45, 45, 45, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(170, 187, 204, 1)' when toRgbaString input '#abc'`, function() {
        let r = oc.toRgbaString('#abc')
        let rr = 'rgba(170, 187, 204, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(170, 187, 204, 1)' when toRgbaString input '#ABC'`, function() {
        let r = oc.toRgbaString('#ABC')
        let rr = 'rgba(170, 187, 204, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(240, 160, 246, 1)' when toRgbaString input '#f0a0f6'`, function() {
        let r = oc.toRgbaString('#f0a0f6')
        let rr = 'rgba(240, 160, 246, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(240, 160, 246, 1)' when toRgbaString input '#F0a0f6'`, function() {
        let r = oc.toRgbaString('#F0a0f6')
        let rr = 'rgba(240, 160, 246, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(240, 160, 246, 0.784)' when toRgbaString input '#f0a0f6c8'`, function() {
        let r = oc.toRgbaString('#f0a0f6c8')
        let rr = 'rgba(240, 160, 246, 0.784)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'rgba(240, 160, 246, 0.784)' when toRgbaString input '#f0A0f6c8'`, function() {
        let r = oc.toRgbaString('#f0A0f6c8')
        let rr = 'rgba(240, 160, 246, 0.784)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(0, 1, 0.5, 1)' when toHslaString input 'rgb (255, 0, 0)'`, function() {
        let r = oc.toHslaString('rgb (255, 0, 0)')
        let rr = 'hsla(0, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(45, 1, 0.559, 1)' when toHslaString input 'rgb (255 200 30)'`, function() {
        let r = oc.toHslaString('rgb (255 200 30)')
        let rr = 'hsla(45, 1, 0.559, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 1)' when toHslaString input 'rgb (50% 12% 8%)'`, function() {
        let r = oc.toHslaString('rgb (50% 12% 8%)')
        let rr = 'hsla(6, 0.724, 0.29, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(0, 1, 0.5, 1)' when toHslaString input 'rgb 255, 0, 0'`, function() {
        let r = oc.toHslaString('rgb 255, 0, 0')
        let rr = 'hsla(0, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(45, 1, 0.559, 1)' when toHslaString input 'rgb 255 200 30'`, function() {
        let r = oc.toHslaString('rgb 255 200 30')
        let rr = 'hsla(45, 1, 0.559, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 1)' when toHslaString input 'rgb 50%, 12%, 8%'`, function() {
        let r = oc.toHslaString('rgb 50%, 12%, 8%')
        let rr = 'hsla(6, 0.724, 0.29, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 1)' when toHslaString input 'rgb 50% 12% 8%'`, function() {
        let r = oc.toHslaString('rgb 50% 12% 8%')
        let rr = 'hsla(6, 0.724, 0.29, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(0, 1, 0.5, 0.1)' when toHslaString input 'rgba (255, 0, 0, 0.1)'`, function() {
        let r = oc.toHslaString('rgba (255, 0, 0, 0.1)')
        let rr = 'hsla(0, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(45, 1, 0.559, 0.1)' when toHslaString input 'rgba (255 200 30 0.1)'`, function() {
        let r = oc.toHslaString('rgba (255 200 30 0.1)')
        let rr = 'hsla(45, 1, 0.559, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 0.1)' when toHslaString input 'rgba (50%, 12%, 8%, 0.1)'`, function() {
        let r = oc.toHslaString('rgba (50%, 12%, 8%, 0.1)')
        let rr = 'hsla(6, 0.724, 0.29, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 0.1)' when toHslaString input 'rgba (50% 12% 8% 0.1)'`, function() {
        let r = oc.toHslaString('rgba (50% 12% 8% 0.1)')
        let rr = 'hsla(6, 0.724, 0.29, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(0, 1, 0.5, 0.1)' when toHslaString input 'rgba 255, 0, 0, 0.1'`, function() {
        let r = oc.toHslaString('rgba 255, 0, 0, 0.1')
        let rr = 'hsla(0, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(45, 1, 0.559, 0.1)' when toHslaString input 'rgba 255 200 30 0.1'`, function() {
        let r = oc.toHslaString('rgba 255 200 30 0.1')
        let rr = 'hsla(45, 1, 0.559, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 0.1)' when toHslaString input 'rgba 50%, 12%, 8%, 0.1'`, function() {
        let r = oc.toHslaString('rgba 50%, 12%, 8%, 0.1')
        let rr = 'hsla(6, 0.724, 0.29, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 0.123)' when toHslaString input 'rgba 50% 12% 8% 0.123456'`, function() {
        let r = oc.toHslaString('rgba 50% 12% 8% 0.123456')
        let rr = 'hsla(6, 0.724, 0.29, 0.123)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 1)' when toHslaString input 'hsv (320, 100%, 50%)'`, function() {
        let r = oc.toHslaString('hsv (320, 100%, 50%)')
        let rr = 'hsla(320, 1, 0.25, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 1)' when toHslaString input 'hsv (320 100% 50%)'`, function() {
        let r = oc.toHslaString('hsv (320 100% 50%)')
        let rr = 'hsla(320, 1, 0.25, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 1)' when toHslaString input 'hsv (320, 1, 0.5)'`, function() {
        let r = oc.toHslaString('hsv (320, 1, 0.5)')
        let rr = 'hsla(320, 1, 0.25, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 1)' when toHslaString input 'hsv (320 1 0.5)'`, function() {
        let r = oc.toHslaString('hsv (320 1 0.5)')
        let rr = 'hsla(320, 1, 0.25, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 1)' when toHslaString input 'hsv 320, 100%, 50%'`, function() {
        let r = oc.toHslaString('hsv 320, 100%, 50%')
        let rr = 'hsla(320, 1, 0.25, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 1)' when toHslaString input 'hsv 320 100% 50%'`, function() {
        let r = oc.toHslaString('hsv 320 100% 50%')
        let rr = 'hsla(320, 1, 0.25, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 1)' when toHslaString input 'hsv 320, 1, 0.5'`, function() {
        let r = oc.toHslaString('hsv 320, 1, 0.5')
        let rr = 'hsla(320, 1, 0.25, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 1)' when toHslaString input 'hsv 320 1 0.5'`, function() {
        let r = oc.toHslaString('hsv 320 1 0.5')
        let rr = 'hsla(320, 1, 0.25, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 0.1)' when toHslaString input 'hsva (320, 100%, 50%, 0.1)'`, function() {
        let r = oc.toHslaString('hsva (320, 100%, 50%, 0.1)')
        let rr = 'hsla(320, 1, 0.25, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 0.1)' when toHslaString input 'hsva (320 100% 50% 0.1)'`, function() {
        let r = oc.toHslaString('hsva (320 100% 50% 0.1)')
        let rr = 'hsla(320, 1, 0.25, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 0.1)' when toHslaString input 'hsva (320, 1, 0.5, 0.1)'`, function() {
        let r = oc.toHslaString('hsva (320, 1, 0.5, 0.1)')
        let rr = 'hsla(320, 1, 0.25, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 0.1)' when toHslaString input 'hsva (320 1 0.5 0.1)'`, function() {
        let r = oc.toHslaString('hsva (320 1 0.5 0.1)')
        let rr = 'hsla(320, 1, 0.25, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 0.1)' when toHslaString input 'hsva 320, 100%, 50%, 0.1'`, function() {
        let r = oc.toHslaString('hsva 320, 100%, 50%, 0.1')
        let rr = 'hsla(320, 1, 0.25, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 0.1)' when toHslaString input 'hsva 320 100% 50% 0.1'`, function() {
        let r = oc.toHslaString('hsva 320 100% 50% 0.1')
        let rr = 'hsla(320, 1, 0.25, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 0.1)' when toHslaString input 'hsva 320, 1, 0.5, 0.1'`, function() {
        let r = oc.toHslaString('hsva 320, 1, 0.5, 0.1')
        let rr = 'hsla(320, 1, 0.25, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(320, 1, 0.25, 0.1)' when toHslaString input 'hsva 320 1 0.5 0.1'`, function() {
        let r = oc.toHslaString('hsva 320 1 0.5 0.1')
        let rr = 'hsla(320, 1, 0.25, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(29, 1, 0.598, 1)' when toHslaString input { r: 255, g: 150, b: 50 }`, function() {
        let r = oc.toHslaString({ r: 255, g: 150, b: 50 })
        let rr = 'hsla(29, 1, 0.598, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(29, 1, 0.598, 1)' when toHslaString input { R: 255, G: 150, B: 50 }`, function() {
        let r = oc.toHslaString({ R: 255, G: 150, B: 50 })
        let rr = 'hsla(29, 1, 0.598, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(74, 0.5, 0.392, 1)' when toHslaString input { r: '50%', g: 150, b: 50 }`, function() {
        let r = oc.toHslaString({ r: '50%', g: 150, b: 50 })
        let rr = 'hsla(74, 0.5, 0.392, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 1)' when toHslaString input { r: '50%', g: '12%', b: '8%' }`, function() {
        let r = oc.toHslaString({ r: '50%', g: '12%', b: '8%' })
        let rr = 'hsla(6, 0.724, 0.29, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(29, 1, 0.598, 0.1)' when toHslaString input { r: 255, g: 150, b: 50, a: 0.1 }`, function() {
        let r = oc.toHslaString({ r: 255, g: 150, b: 50, a: 0.1 })
        let rr = 'hsla(29, 1, 0.598, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(29, 1, 0.598, 0.1)' when toHslaString input { R: 255, G: 150, B: 50, A: 0.1 }`, function() {
        let r = oc.toHslaString({ R: 255, G: 150, B: 50, A: 0.1 })
        let rr = 'hsla(29, 1, 0.598, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(74, 0.5, 0.392, 0.1)' when toHslaString input { r: '50%', g: 150, b: 50, a: 0.1 }`, function() {
        let r = oc.toHslaString({ r: '50%', g: 150, b: 50, a: 0.1 })
        let rr = 'hsla(74, 0.5, 0.392, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(6, 0.724, 0.29, 0.1)' when toHslaString input { r: '50%', g: '12%', b: '8%', a: 0.1 }`, function() {
        let r = oc.toHslaString({ r: '50%', g: '12%', b: '8%', a: 0.1 })
        let rr = 'hsla(6, 0.724, 0.29, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.2, 0.15, 1)' when toHslaString input { h: 255, s: 0.2, l: 0.15 }`, function() {
        let r = oc.toHslaString({ h: 255, s: 0.2, l: 0.15 })
        let rr = 'hsla(255, 0.2, 0.15, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.2, 0.15, 1)' when toHslaString input { H: 255, S: 0.2, L: 0.15 }`, function() {
        let r = oc.toHslaString({ H: 255, S: 0.2, L: 0.15 })
        let rr = 'hsla(255, 0.2, 0.15, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.12, 0.08, 1)' when toHslaString input { h: 255, s: '12%', l: '8%' }`, function() {
        let r = oc.toHslaString({ h: 255, s: '12%', l: '8%' })
        let rr = 'hsla(255, 0.12, 0.08, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(180, 0.2, 0.15, 1)' when toHslaString input { h: '50%', s: 0.2, l: 0.15 }`, function() {
        let r = oc.toHslaString({ h: '50%', s: 0.2, l: 0.15 })
        let rr = 'hsla(180, 0.2, 0.15, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(180, 0.12, 0.08, 1)' when toHslaString input { h: '50%', s: '12%', l: '8%' }`, function() {
        let r = oc.toHslaString({ h: '50%', s: '12%', l: '8%' })
        let rr = 'hsla(180, 0.12, 0.08, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.2, 0.15, 0.1)' when toHslaString input { h: 255, s: 0.2, l: 0.15, a: 0.1 }`, function() {
        let r = oc.toHslaString({ h: 255, s: 0.2, l: 0.15, a: 0.1 })
        let rr = 'hsla(255, 0.2, 0.15, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.2, 0.15, 0.1)' when toHslaString input { H: 255, S: 0.2, L: 0.15, A: 0.1 }`, function() {
        let r = oc.toHslaString({ H: 255, S: 0.2, L: 0.15, A: 0.1 })
        let rr = 'hsla(255, 0.2, 0.15, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.12, 0.08, 0.1)' when toHslaString input { h: 255, s: '12%', l: '8%', a: 0.1 }`, function() {
        let r = oc.toHslaString({ h: 255, s: '12%', l: '8%', a: 0.1 })
        let rr = 'hsla(255, 0.12, 0.08, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(180, 0.2, 0.15, 0.1)' when toHslaString input { h: '50%', s: 0.2, l: 0.15, a: 0.1 }`, function() {
        let r = oc.toHslaString({ h: '50%', s: 0.2, l: 0.15, a: 0.1 })
        let rr = 'hsla(180, 0.2, 0.15, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(180, 0.12, 0.08, 0.1)' when toHslaString input { h: '50%', s: '12%', l: '8%', a: 0.1 }`, function() {
        let r = oc.toHslaString({ h: '50%', s: '12%', l: '8%', a: 0.1 })
        let rr = 'hsla(180, 0.12, 0.08, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.111, 0.135, 1)' when toHslaString input { h: 255, s: 0.2, v: 0.15 }`, function() {
        let r = oc.toHslaString({ h: 255, s: 0.2, v: 0.15 })
        let rr = 'hsla(255, 0.111, 0.135, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.111, 0.135, 1)' when toHslaString input { H: 255, S: 0.2, V: 0.15 }`, function() {
        let r = oc.toHslaString({ H: 255, S: 0.2, V: 0.15 })
        let rr = 'hsla(255, 0.111, 0.135, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.064, 0.075, 1)' when toHslaString input { h: 255, s: '12%', v: '8%' }`, function() {
        let r = oc.toHslaString({ h: 255, s: '12%', v: '8%' })
        let rr = 'hsla(255, 0.064, 0.075, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(180, 0.111, 0.135, 1)' when toHslaString input { h: '50%', s: 0.2, v: 0.15 }`, function() {
        let r = oc.toHslaString({ h: '50%', s: 0.2, v: 0.15 })
        let rr = 'hsla(180, 0.111, 0.135, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(180, 0.064, 0.075, 1)' when toHslaString input { h: '50%', s: '12%', v: '8%' }`, function() {
        let r = oc.toHslaString({ h: '50%', s: '12%', v: '8%' })
        let rr = 'hsla(180, 0.064, 0.075, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.111, 0.135, 0.1)' when toHslaString input { h: 255, s: 0.2, v: 0.15, a: 0.1 }`, function() {
        let r = oc.toHslaString({ h: 255, s: 0.2, v: 0.15, a: 0.1 })
        let rr = 'hsla(255, 0.111, 0.135, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.111, 0.135, 0.1)' when toHslaString input { H: 255, S: 0.2, V: 0.15, A: 0.1 }`, function() {
        let r = oc.toHslaString({ H: 255, S: 0.2, V: 0.15, A: 0.1 })
        let rr = 'hsla(255, 0.111, 0.135, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(255, 0.064, 0.075, 0.1)' when toHslaString input { h: 255, s: '12%', v: '8%', a: 0.1 }`, function() {
        let r = oc.toHslaString({ h: 255, s: '12%', v: '8%', a: 0.1 })
        let rr = 'hsla(255, 0.064, 0.075, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(180, 0.111, 0.135, 0.1)' when toHslaString input { h: '50%', s: 0.2, v: 0.15, a: 0.1 }`, function() {
        let r = oc.toHslaString({ h: '50%', s: 0.2, v: 0.15, a: 0.1 })
        let rr = 'hsla(180, 0.111, 0.135, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(180, 0.064, 0.075, 0.1)' when toHslaString input { h: '50%', s: '12%', v: '8%', a: 0.1 }`, function() {
        let r = oc.toHslaString({ h: '50%', s: '12%', v: '8%', a: 0.1 })
        let rr = 'hsla(180, 0.064, 0.075, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(0, 0, 0.176, 1)' when toHslaString input '#2d'`, function() {
        let r = oc.toHslaString('#2d')
        let rr = 'hsla(0, 0, 0.176, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(210, 0.25, 0.733, 1)' when toHslaString input '#abc'`, function() {
        let r = oc.toHslaString('#abc')
        let rr = 'hsla(210, 0.25, 0.733, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(210, 0.25, 0.733, 1)' when toHslaString input '#ABC'`, function() {
        let r = oc.toHslaString('#ABC')
        let rr = 'hsla(210, 0.25, 0.733, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(296, 0.827, 0.796, 1)' when toHslaString input '#f0a0f6'`, function() {
        let r = oc.toHslaString('#f0a0f6')
        let rr = 'hsla(296, 0.827, 0.796, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(296, 0.827, 0.796, 1)' when toHslaString input '#F0a0f6'`, function() {
        let r = oc.toHslaString('#F0a0f6')
        let rr = 'hsla(296, 0.827, 0.796, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(296, 0.827, 0.796, 0.784)' when toHslaString input '#f0a0f6c8'`, function() {
        let r = oc.toHslaString('#f0a0f6c8')
        let rr = 'hsla(296, 0.827, 0.796, 0.784)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsla(296, 0.827, 0.796, 0.784)' when toHslaString input '#f0A0f6c8'`, function() {
        let r = oc.toHslaString('#f0A0f6c8')
        let rr = 'hsla(296, 0.827, 0.796, 0.784)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(0, 1, 1, 1)' when toHsvaString input 'rgb (255, 0, 0)'`, function() {
        let r = oc.toHsvaString('rgb (255, 0, 0)')
        let rr = 'hsva(0, 1, 1, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(45, 0.882, 1, 1)' when toHsvaString input 'rgb (255 200 30)'`, function() {
        let r = oc.toHsvaString('rgb (255 200 30)')
        let rr = 'hsva(45, 0.882, 1, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 1)' when toHsvaString input 'rgb (50% 12% 8%)'`, function() {
        let r = oc.toHsvaString('rgb (50% 12% 8%)')
        let rr = 'hsva(6, 0.84, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(0, 1, 1, 1)' when toHsvaString input 'rgb 255, 0, 0'`, function() {
        let r = oc.toHsvaString('rgb 255, 0, 0')
        let rr = 'hsva(0, 1, 1, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(45, 0.882, 1, 1)' when toHsvaString input 'rgb 255 200 30'`, function() {
        let r = oc.toHsvaString('rgb 255 200 30')
        let rr = 'hsva(45, 0.882, 1, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 1)' when toHsvaString input 'rgb 50%, 12%, 8%'`, function() {
        let r = oc.toHsvaString('rgb 50%, 12%, 8%')
        let rr = 'hsva(6, 0.84, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 1)' when toHsvaString input 'rgb 50% 12% 8%'`, function() {
        let r = oc.toHsvaString('rgb 50% 12% 8%')
        let rr = 'hsva(6, 0.84, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(0, 1, 1, 0.1)' when toHsvaString input 'rgba (255, 0, 0, 0.1)'`, function() {
        let r = oc.toHsvaString('rgba (255, 0, 0, 0.1)')
        let rr = 'hsva(0, 1, 1, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(45, 0.882, 1, 0.1)' when toHsvaString input 'rgba (255 200 30 0.1)'`, function() {
        let r = oc.toHsvaString('rgba (255 200 30 0.1)')
        let rr = 'hsva(45, 0.882, 1, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 0.1)' when toHsvaString input 'rgba (50%, 12%, 8%, 0.1)'`, function() {
        let r = oc.toHsvaString('rgba (50%, 12%, 8%, 0.1)')
        let rr = 'hsva(6, 0.84, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 0.1)' when toHsvaString input 'rgba (50% 12% 8% 0.1)'`, function() {
        let r = oc.toHsvaString('rgba (50% 12% 8% 0.1)')
        let rr = 'hsva(6, 0.84, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(0, 1, 1, 0.1)' when toHsvaString input 'rgba 255, 0, 0, 0.1'`, function() {
        let r = oc.toHsvaString('rgba 255, 0, 0, 0.1')
        let rr = 'hsva(0, 1, 1, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(45, 0.882, 1, 0.1)' when toHsvaString input 'rgba 255 200 30 0.1'`, function() {
        let r = oc.toHsvaString('rgba 255 200 30 0.1')
        let rr = 'hsva(45, 0.882, 1, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 0.1)' when toHsvaString input 'rgba 50%, 12%, 8%, 0.1'`, function() {
        let r = oc.toHsvaString('rgba 50%, 12%, 8%, 0.1')
        let rr = 'hsva(6, 0.84, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 0.123)' when toHsvaString input 'rgba 50% 12% 8% 0.123456'`, function() {
        let r = oc.toHsvaString('rgba 50% 12% 8% 0.123456')
        let rr = 'hsva(6, 0.84, 0.5, 0.123)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 1)' when toHsvaString input 'hsv (320, 100%, 50%)'`, function() {
        let r = oc.toHsvaString('hsv (320, 100%, 50%)')
        let rr = 'hsva(320, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 1)' when toHsvaString input 'hsv (320 100% 50%)'`, function() {
        let r = oc.toHsvaString('hsv (320 100% 50%)')
        let rr = 'hsva(320, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 1)' when toHsvaString input 'hsv (320, 1, 0.5)'`, function() {
        let r = oc.toHsvaString('hsv (320, 1, 0.5)')
        let rr = 'hsva(320, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 1)' when toHsvaString input 'hsv (320 1 0.5)'`, function() {
        let r = oc.toHsvaString('hsv (320 1 0.5)')
        let rr = 'hsva(320, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 1)' when toHsvaString input 'hsv 320, 100%, 50%'`, function() {
        let r = oc.toHsvaString('hsv 320, 100%, 50%')
        let rr = 'hsva(320, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 1)' when toHsvaString input 'hsv 320 100% 50%'`, function() {
        let r = oc.toHsvaString('hsv 320 100% 50%')
        let rr = 'hsva(320, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 1)' when toHsvaString input 'hsv 320, 1, 0.5'`, function() {
        let r = oc.toHsvaString('hsv 320, 1, 0.5')
        let rr = 'hsva(320, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 1)' when toHsvaString input 'hsv 320 1 0.5'`, function() {
        let r = oc.toHsvaString('hsv 320 1 0.5')
        let rr = 'hsva(320, 1, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 0.1)' when toHsvaString input 'hsva (320, 100%, 50%, 0.1)'`, function() {
        let r = oc.toHsvaString('hsva (320, 100%, 50%, 0.1)')
        let rr = 'hsva(320, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 0.1)' when toHsvaString input 'hsva (320 100% 50% 0.1)'`, function() {
        let r = oc.toHsvaString('hsva (320 100% 50% 0.1)')
        let rr = 'hsva(320, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 0.1)' when toHsvaString input 'hsva (320, 1, 0.5, 0.1)'`, function() {
        let r = oc.toHsvaString('hsva (320, 1, 0.5, 0.1)')
        let rr = 'hsva(320, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 0.1)' when toHsvaString input 'hsva (320 1 0.5 0.1)'`, function() {
        let r = oc.toHsvaString('hsva (320 1 0.5 0.1)')
        let rr = 'hsva(320, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 0.1)' when toHsvaString input 'hsva 320, 100%, 50%, 0.1'`, function() {
        let r = oc.toHsvaString('hsva 320, 100%, 50%, 0.1')
        let rr = 'hsva(320, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 0.1)' when toHsvaString input 'hsva 320 100% 50% 0.1'`, function() {
        let r = oc.toHsvaString('hsva 320 100% 50% 0.1')
        let rr = 'hsva(320, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 0.1)' when toHsvaString input 'hsva 320, 1, 0.5, 0.1'`, function() {
        let r = oc.toHsvaString('hsva 320, 1, 0.5, 0.1')
        let rr = 'hsva(320, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(320, 1, 0.5, 0.1)' when toHsvaString input 'hsva 320 1 0.5 0.1'`, function() {
        let r = oc.toHsvaString('hsva 320 1 0.5 0.1')
        let rr = 'hsva(320, 1, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(29, 0.804, 1, 1)' when toHsvaString input { r: 255, g: 150, b: 50 }`, function() {
        let r = oc.toHsvaString({ r: 255, g: 150, b: 50 })
        let rr = 'hsva(29, 0.804, 1, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(29, 0.804, 1, 1)' when toHsvaString input { R: 255, G: 150, B: 50 }`, function() {
        let r = oc.toHsvaString({ R: 255, G: 150, B: 50 })
        let rr = 'hsva(29, 0.804, 1, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(74, 0.667, 0.588, 1)' when toHsvaString input { r: '50%', g: 150, b: 50 }`, function() {
        let r = oc.toHsvaString({ r: '50%', g: 150, b: 50 })
        let rr = 'hsva(74, 0.667, 0.588, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 1)' when toHsvaString input { r: '50%', g: '12%', b: '8%' }`, function() {
        let r = oc.toHsvaString({ r: '50%', g: '12%', b: '8%' })
        let rr = 'hsva(6, 0.84, 0.5, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(29, 0.804, 1, 0.1)' when toHsvaString input { r: 255, g: 150, b: 50, a: 0.1 }`, function() {
        let r = oc.toHsvaString({ r: 255, g: 150, b: 50, a: 0.1 })
        let rr = 'hsva(29, 0.804, 1, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(29, 0.804, 1, 0.1)' when toHsvaString input { R: 255, G: 150, B: 50, A: 0.1 }`, function() {
        let r = oc.toHsvaString({ R: 255, G: 150, B: 50, A: 0.1 })
        let rr = 'hsva(29, 0.804, 1, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(74, 0.667, 0.588, 0.1)' when toHsvaString input { r: '50%', g: 150, b: 50, a: 0.1 }`, function() {
        let r = oc.toHsvaString({ r: '50%', g: 150, b: 50, a: 0.1 })
        let rr = 'hsva(74, 0.667, 0.588, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(6, 0.84, 0.5, 0.1)' when toHsvaString input { r: '50%', g: '12%', b: '8%', a: 0.1 }`, function() {
        let r = oc.toHsvaString({ r: '50%', g: '12%', b: '8%', a: 0.1 })
        let rr = 'hsva(6, 0.84, 0.5, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.333, 0.18, 1)' when toHsvaString input { h: 255, s: 0.2, l: 0.15 }`, function() {
        let r = oc.toHsvaString({ h: 255, s: 0.2, l: 0.15 })
        let rr = 'hsva(255, 0.333, 0.18, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.333, 0.18, 1)' when toHsvaString input { H: 255, S: 0.2, L: 0.15 }`, function() {
        let r = oc.toHsvaString({ H: 255, S: 0.2, L: 0.15 })
        let rr = 'hsva(255, 0.333, 0.18, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.214, 0.09, 1)' when toHsvaString input { h: 255, s: '12%', l: '8%' }`, function() {
        let r = oc.toHsvaString({ h: 255, s: '12%', l: '8%' })
        let rr = 'hsva(255, 0.214, 0.09, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(180, 0.333, 0.18, 1)' when toHsvaString input { h: '50%', s: 0.2, l: 0.15 }`, function() {
        let r = oc.toHsvaString({ h: '50%', s: 0.2, l: 0.15 })
        let rr = 'hsva(180, 0.333, 0.18, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(180, 0.214, 0.09, 1)' when toHsvaString input { h: '50%', s: '12%', l: '8%' }`, function() {
        let r = oc.toHsvaString({ h: '50%', s: '12%', l: '8%' })
        let rr = 'hsva(180, 0.214, 0.09, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.333, 0.18, 0.1)' when toHsvaString input { h: 255, s: 0.2, l: 0.15, a: 0.1 }`, function() {
        let r = oc.toHsvaString({ h: 255, s: 0.2, l: 0.15, a: 0.1 })
        let rr = 'hsva(255, 0.333, 0.18, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.333, 0.18, 0.1)' when toHsvaString input { H: 255, S: 0.2, L: 0.15, A: 0.1 }`, function() {
        let r = oc.toHsvaString({ H: 255, S: 0.2, L: 0.15, A: 0.1 })
        let rr = 'hsva(255, 0.333, 0.18, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.214, 0.09, 0.1)' when toHsvaString input { h: 255, s: '12%', l: '8%', a: 0.1 }`, function() {
        let r = oc.toHsvaString({ h: 255, s: '12%', l: '8%', a: 0.1 })
        let rr = 'hsva(255, 0.214, 0.09, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(180, 0.333, 0.18, 0.1)' when toHsvaString input { h: '50%', s: 0.2, l: 0.15, a: 0.1 }`, function() {
        let r = oc.toHsvaString({ h: '50%', s: 0.2, l: 0.15, a: 0.1 })
        let rr = 'hsva(180, 0.333, 0.18, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(180, 0.214, 0.09, 0.1)' when toHsvaString input { h: '50%', s: '12%', l: '8%', a: 0.1 }`, function() {
        let r = oc.toHsvaString({ h: '50%', s: '12%', l: '8%', a: 0.1 })
        let rr = 'hsva(180, 0.214, 0.09, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.2, 0.15, 1)' when toHsvaString input { h: 255, s: 0.2, v: 0.15 }`, function() {
        let r = oc.toHsvaString({ h: 255, s: 0.2, v: 0.15 })
        let rr = 'hsva(255, 0.2, 0.15, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.2, 0.15, 1)' when toHsvaString input { H: 255, S: 0.2, V: 0.15 }`, function() {
        let r = oc.toHsvaString({ H: 255, S: 0.2, V: 0.15 })
        let rr = 'hsva(255, 0.2, 0.15, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.12, 0.08, 1)' when toHsvaString input { h: 255, s: '12%', v: '8%' }`, function() {
        let r = oc.toHsvaString({ h: 255, s: '12%', v: '8%' })
        let rr = 'hsva(255, 0.12, 0.08, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(180, 0.2, 0.15, 1)' when toHsvaString input { h: '50%', s: 0.2, v: 0.15 }`, function() {
        let r = oc.toHsvaString({ h: '50%', s: 0.2, v: 0.15 })
        let rr = 'hsva(180, 0.2, 0.15, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(180, 0.12, 0.08, 1)' when toHsvaString input { h: '50%', s: '12%', v: '8%' }`, function() {
        let r = oc.toHsvaString({ h: '50%', s: '12%', v: '8%' })
        let rr = 'hsva(180, 0.12, 0.08, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.2, 0.15, 0.1)' when toHsvaString input { h: 255, s: 0.2, v: 0.15, a: 0.1 }`, function() {
        let r = oc.toHsvaString({ h: 255, s: 0.2, v: 0.15, a: 0.1 })
        let rr = 'hsva(255, 0.2, 0.15, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.2, 0.15, 0.1)' when toHsvaString input { H: 255, S: 0.2, V: 0.15, A: 0.1 }`, function() {
        let r = oc.toHsvaString({ H: 255, S: 0.2, V: 0.15, A: 0.1 })
        let rr = 'hsva(255, 0.2, 0.15, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(255, 0.12, 0.08, 0.1)' when toHsvaString input { h: 255, s: '12%', v: '8%', a: 0.1 }`, function() {
        let r = oc.toHsvaString({ h: 255, s: '12%', v: '8%', a: 0.1 })
        let rr = 'hsva(255, 0.12, 0.08, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(180, 0.2, 0.15, 0.1)' when toHsvaString input { h: '50%', s: 0.2, v: 0.15, a: 0.1 }`, function() {
        let r = oc.toHsvaString({ h: '50%', s: 0.2, v: 0.15, a: 0.1 })
        let rr = 'hsva(180, 0.2, 0.15, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(180, 0.12, 0.08, 0.1)' when toHsvaString input { h: '50%', s: '12%', v: '8%', a: 0.1 }`, function() {
        let r = oc.toHsvaString({ h: '50%', s: '12%', v: '8%', a: 0.1 })
        let rr = 'hsva(180, 0.12, 0.08, 0.1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(0, 0, 0.176, 1)' when toHsvaString input '#2d'`, function() {
        let r = oc.toHsvaString('#2d')
        let rr = 'hsva(0, 0, 0.176, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(210, 0.167, 0.8, 1)' when toHsvaString input '#abc'`, function() {
        let r = oc.toHsvaString('#abc')
        let rr = 'hsva(210, 0.167, 0.8, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(210, 0.167, 0.8, 1)' when toHsvaString input '#ABC'`, function() {
        let r = oc.toHsvaString('#ABC')
        let rr = 'hsva(210, 0.167, 0.8, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(296, 0.35, 0.965, 1)' when toHsvaString input '#f0a0f6'`, function() {
        let r = oc.toHsvaString('#f0a0f6')
        let rr = 'hsva(296, 0.35, 0.965, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(296, 0.35, 0.965, 1)' when toHsvaString input '#F0a0f6'`, function() {
        let r = oc.toHsvaString('#F0a0f6')
        let rr = 'hsva(296, 0.35, 0.965, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(296, 0.35, 0.965, 0.784)' when toHsvaString input '#f0a0f6c8'`, function() {
        let r = oc.toHsvaString('#f0a0f6c8')
        let rr = 'hsva(296, 0.35, 0.965, 0.784)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return 'hsva(296, 0.35, 0.965, 0.784)' when toHsvaString input '#f0A0f6c8'`, function() {
        let r = oc.toHsvaString('#f0A0f6c8')
        let rr = 'hsva(296, 0.35, 0.965, 0.784)'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ff0000' when toHexString input 'rgb (255, 0, 0)'`, function() {
        let r = oc.toHexString('rgb (255, 0, 0)')
        let rr = '#ff0000'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ffc81e' when toHexString input 'rgb (255 200 30)'`, function() {
        let r = oc.toHexString('rgb (255 200 30)')
        let rr = '#ffc81e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input 'rgb (50% 12% 8%)'`, function() {
        let r = oc.toHexString('rgb (50% 12% 8%)')
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ff0000' when toHexString input 'rgb 255, 0, 0'`, function() {
        let r = oc.toHexString('rgb 255, 0, 0')
        let rr = '#ff0000'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ffc81e' when toHexString input 'rgb 255 200 30'`, function() {
        let r = oc.toHexString('rgb 255 200 30')
        let rr = '#ffc81e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input 'rgb 50%, 12%, 8%'`, function() {
        let r = oc.toHexString('rgb 50%, 12%, 8%')
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input 'rgb 50% 12% 8%'`, function() {
        let r = oc.toHexString('rgb 50% 12% 8%')
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ff0000' when toHexString input 'rgba (255, 0, 0, 0.1)'`, function() {
        let r = oc.toHexString('rgba (255, 0, 0, 0.1)')
        let rr = '#ff0000'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ffc81e' when toHexString input 'rgba (255 200 30 0.1)'`, function() {
        let r = oc.toHexString('rgba (255 200 30 0.1)')
        let rr = '#ffc81e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input 'rgba (50%, 12%, 8%, 0.1)'`, function() {
        let r = oc.toHexString('rgba (50%, 12%, 8%, 0.1)')
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input 'rgba (50% 12% 8% 0.1)'`, function() {
        let r = oc.toHexString('rgba (50% 12% 8% 0.1)')
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ff0000' when toHexString input 'rgba 255, 0, 0, 0.1'`, function() {
        let r = oc.toHexString('rgba 255, 0, 0, 0.1')
        let rr = '#ff0000'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ffc81e' when toHexString input 'rgba 255 200 30 0.1'`, function() {
        let r = oc.toHexString('rgba 255 200 30 0.1')
        let rr = '#ffc81e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input 'rgba 50%, 12%, 8%, 0.1'`, function() {
        let r = oc.toHexString('rgba 50%, 12%, 8%, 0.1')
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input 'rgba 50% 12% 8% 0.123456'`, function() {
        let r = oc.toHexString('rgba 50% 12% 8% 0.123456')
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsv (320, 100%, 50%)'`, function() {
        let r = oc.toHexString('hsv (320, 100%, 50%)')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsv (320 100% 50%)'`, function() {
        let r = oc.toHexString('hsv (320 100% 50%)')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsv (320, 1, 0.5)'`, function() {
        let r = oc.toHexString('hsv (320, 1, 0.5)')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsv (320 1 0.5)'`, function() {
        let r = oc.toHexString('hsv (320 1 0.5)')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsv 320, 100%, 50%'`, function() {
        let r = oc.toHexString('hsv 320, 100%, 50%')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsv 320 100% 50%'`, function() {
        let r = oc.toHexString('hsv 320 100% 50%')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsv 320, 1, 0.5'`, function() {
        let r = oc.toHexString('hsv 320, 1, 0.5')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsv 320 1 0.5'`, function() {
        let r = oc.toHexString('hsv 320 1 0.5')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsva (320, 100%, 50%, 0.1)'`, function() {
        let r = oc.toHexString('hsva (320, 100%, 50%, 0.1)')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsva (320 100% 50% 0.1)'`, function() {
        let r = oc.toHexString('hsva (320 100% 50% 0.1)')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsva (320, 1, 0.5, 0.1)'`, function() {
        let r = oc.toHexString('hsva (320, 1, 0.5, 0.1)')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsva (320 1 0.5 0.1)'`, function() {
        let r = oc.toHexString('hsva (320 1 0.5 0.1)')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsva 320, 100%, 50%, 0.1'`, function() {
        let r = oc.toHexString('hsva 320, 100%, 50%, 0.1')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsva 320 100% 50% 0.1'`, function() {
        let r = oc.toHexString('hsva 320 100% 50% 0.1')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsva 320, 1, 0.5, 0.1'`, function() {
        let r = oc.toHexString('hsva 320, 1, 0.5, 0.1')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#800055' when toHexString input 'hsva 320 1 0.5 0.1'`, function() {
        let r = oc.toHexString('hsva 320 1 0.5 0.1')
        let rr = '#800055'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ff9632' when toHexString input { r: 255, g: 150, b: 50 }`, function() {
        let r = oc.toHexString({ r: 255, g: 150, b: 50 })
        let rr = '#ff9632'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ff9632' when toHexString input { R: 255, G: 150, B: 50 }`, function() {
        let r = oc.toHexString({ R: 255, G: 150, B: 50 })
        let rr = '#ff9632'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#809632' when toHexString input { r: '50%', g: 150, b: 50 }`, function() {
        let r = oc.toHexString({ r: '50%', g: 150, b: 50 })
        let rr = '#809632'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input { r: '50%', g: '12%', b: '8%' }`, function() {
        let r = oc.toHexString({ r: '50%', g: '12%', b: '8%' })
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ff9632' when toHexString input { r: 255, g: 150, b: 50, a: 0.1 }`, function() {
        let r = oc.toHexString({ r: 255, g: 150, b: 50, a: 0.1 })
        let rr = '#ff9632'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#ff9632' when toHexString input { R: 255, G: 150, B: 50, A: 0.1 }`, function() {
        let r = oc.toHexString({ R: 255, G: 150, B: 50, A: 0.1 })
        let rr = '#ff9632'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#809632' when toHexString input { r: '50%', g: 150, b: 50, a: 0.1 }`, function() {
        let r = oc.toHexString({ r: '50%', g: 150, b: 50, a: 0.1 })
        let rr = '#809632'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#801f14' when toHexString input { r: '50%', g: '12%', b: '8%', a: 0.1 }`, function() {
        let r = oc.toHexString({ r: '50%', g: '12%', b: '8%', a: 0.1 })
        let rr = '#801f14'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#221f2e' when toHexString input { h: 255, s: 0.2, l: 0.15 }`, function() {
        let r = oc.toHexString({ h: 255, s: 0.2, l: 0.15 })
        let rr = '#221f2e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#221f2e' when toHexString input { H: 255, S: 0.2, L: 0.15 }`, function() {
        let r = oc.toHexString({ H: 255, S: 0.2, L: 0.15 })
        let rr = '#221f2e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#131217' when toHexString input { h: 255, s: '12%', l: '8%' }`, function() {
        let r = oc.toHexString({ h: 255, s: '12%', l: '8%' })
        let rr = '#131217'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#1f2e2e' when toHexString input { h: '50%', s: 0.2, l: 0.15 }`, function() {
        let r = oc.toHexString({ h: '50%', s: 0.2, l: 0.15 })
        let rr = '#1f2e2e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#121717' when toHexString input { h: '50%', s: '12%', l: '8%' }`, function() {
        let r = oc.toHexString({ h: '50%', s: '12%', l: '8%' })
        let rr = '#121717'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#221f2e' when toHexString input { h: 255, s: 0.2, l: 0.15, a: 0.1 }`, function() {
        let r = oc.toHexString({ h: 255, s: 0.2, l: 0.15, a: 0.1 })
        let rr = '#221f2e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#221f2e' when toHexString input { H: 255, S: 0.2, L: 0.15, A: 0.1 }`, function() {
        let r = oc.toHexString({ H: 255, S: 0.2, L: 0.15, A: 0.1 })
        let rr = '#221f2e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#131217' when toHexString input { h: 255, s: '12%', l: '8%', a: 0.1 }`, function() {
        let r = oc.toHexString({ h: 255, s: '12%', l: '8%', a: 0.1 })
        let rr = '#131217'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#1f2e2e' when toHexString input { h: '50%', s: 0.2, l: 0.15, a: 0.1 }`, function() {
        let r = oc.toHexString({ h: '50%', s: 0.2, l: 0.15, a: 0.1 })
        let rr = '#1f2e2e'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#121717' when toHexString input { h: '50%', s: '12%', l: '8%', a: 0.1 }`, function() {
        let r = oc.toHexString({ h: '50%', s: '12%', l: '8%', a: 0.1 })
        let rr = '#121717'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#211f26' when toHexString input { h: 255, s: 0.2, v: 0.15 }`, function() {
        let r = oc.toHexString({ h: 255, s: 0.2, v: 0.15 })
        let rr = '#211f26'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#211f26' when toHexString input { H: 255, S: 0.2, V: 0.15 }`, function() {
        let r = oc.toHexString({ H: 255, S: 0.2, V: 0.15 })
        let rr = '#211f26'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#131214' when toHexString input { h: 255, s: '12%', v: '8%' }`, function() {
        let r = oc.toHexString({ h: 255, s: '12%', v: '8%' })
        let rr = '#131214'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#1f2626' when toHexString input { h: '50%', s: 0.2, v: 0.15 }`, function() {
        let r = oc.toHexString({ h: '50%', s: 0.2, v: 0.15 })
        let rr = '#1f2626'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#121414' when toHexString input { h: '50%', s: '12%', v: '8%' }`, function() {
        let r = oc.toHexString({ h: '50%', s: '12%', v: '8%' })
        let rr = '#121414'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#211f26' when toHexString input { h: 255, s: 0.2, v: 0.15, a: 0.1 }`, function() {
        let r = oc.toHexString({ h: 255, s: 0.2, v: 0.15, a: 0.1 })
        let rr = '#211f26'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#211f26' when toHexString input { H: 255, S: 0.2, V: 0.15, A: 0.1 }`, function() {
        let r = oc.toHexString({ H: 255, S: 0.2, V: 0.15, A: 0.1 })
        let rr = '#211f26'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#131214' when toHexString input { h: 255, s: '12%', v: '8%', a: 0.1 }`, function() {
        let r = oc.toHexString({ h: 255, s: '12%', v: '8%', a: 0.1 })
        let rr = '#131214'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#1f2626' when toHexString input { h: '50%', s: 0.2, v: 0.15, a: 0.1 }`, function() {
        let r = oc.toHexString({ h: '50%', s: 0.2, v: 0.15, a: 0.1 })
        let rr = '#1f2626'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#121414' when toHexString input { h: '50%', s: '12%', v: '8%', a: 0.1 }`, function() {
        let r = oc.toHexString({ h: '50%', s: '12%', v: '8%', a: 0.1 })
        let rr = '#121414'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#2d2d2d' when toHexString input '#2d'`, function() {
        let r = oc.toHexString('#2d')
        let rr = '#2d2d2d'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#aabbcc' when toHexString input '#abc'`, function() {
        let r = oc.toHexString('#abc')
        let rr = '#aabbcc'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#aabbcc' when toHexString input '#ABC'`, function() {
        let r = oc.toHexString('#ABC')
        let rr = '#aabbcc'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#f0a0f6' when toHexString input '#f0a0f6'`, function() {
        let r = oc.toHexString('#f0a0f6')
        let rr = '#f0a0f6'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#f0a0f6' when toHexString input '#F0a0f6'`, function() {
        let r = oc.toHexString('#F0a0f6')
        let rr = '#f0a0f6'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#f0a0f6' when toHexString input '#f0a0f6c8'`, function() {
        let r = oc.toHexString('#f0a0f6c8')
        let rr = '#f0a0f6'
        assert.strict.deepStrictEqual(r, rr)
    })

    it(`should return '#f0a0f6' when toHexString input '#f0A0f6c8'`, function() {
        let r = oc.toHexString('#f0A0f6c8')
        let rr = '#f0a0f6'
        assert.strict.deepStrictEqual(r, rr)
    })

    let gradient = {
        0: 'rgb(255, 255, 255)',
        0.2: 'rgb(254, 178, 76)',
        0.4: 'rgb(252, 78, 42)',
        0.6: 'rgb(220, 58, 38)',
        0.8: 'rgb(200, 40, 23)',
        1: 'rgba(180, 30, 60, 0.5)',
    }
    let fun = oc.interp(gradient)

    // console.log('fun(0)', fun(0))
    //fun(0) rgba(255, 255, 255, 1)
    it(`should return 'rgba(255, 255, 255, 1)' when interp(gradient) input 0`, function() {
        let r = fun(0)
        let rr = 'rgba(255, 255, 255, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    // console.log('fun(0.1)', fun(0.1))
    //fun(0.1) rgba(255, 217, 166, 1)
    it(`should return 'rgba(255, 217, 166, 1)' when interp(gradient) input 0.1`, function() {
        let r = fun(0.1)
        let rr = 'rgba(255, 217, 166, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    // console.log('fun(0.2)', fun(0.2))
    //fun(0.2) rgba(254, 178, 76, 1)
    it(`should return 'rgba(254, 178, 76, 1)' when interp(gradient) input 0.2`, function() {
        let r = fun(0.2)
        let rr = 'rgba(254, 178, 76, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    // console.log('fun(0.8)', fun(0.8))
    //fun(0.8) rgba(200, 40, 23, 1)
    it(`should return 'rgba(200, 40, 23, 1)' when interp(gradient) input 0.8`, function() {
        let r = fun(0.8)
        let rr = 'rgba(200, 40, 23, 1)'
        assert.strict.deepStrictEqual(r, rr)
    })

    // console.log('fun(0.9)', fun(0.9))
    //fun(0.9) rgba(190, 35, 42, 0.75)
    it(`should return 'rgba(190, 35, 42, 0.75)' when interp(gradient) input 0.9`, function() {
        let r = fun(0.9)
        let rr = 'rgba(190, 35, 42, 0.75)'
        assert.strict.deepStrictEqual(r, rr)
    })

    // console.log('fun(1)', fun(1))
    //fun(1) rgba(180, 30, 60, 0.5)
    it(`should return 'rgba(180, 30, 60, 0.5)' when interp(gradient) input 1`, function() {
        let r = fun(1)
        let rr = 'rgba(180, 30, 60, 0.5)'
        assert.strict.deepStrictEqual(r, rr)
    })

    // console.log('fun(2)', fun(2))
    //fun(2) null
    it(`should return null when interp(gradient) input 2`, function() {
        let r = fun(2)
        let rr = null
        assert.strict.deepStrictEqual(r, rr)
    })

    // console.log('fun(-1)', fun(-1))
    //fun(-1) null
    it(`should return null when interp(gradient) input -1`, function() {
        let r = fun(-1)
        let rr = null
        assert.strict.deepStrictEqual(r, rr)
    })

})


describe(`color.interp 使用端物件之迭代(R-OBJ-ITER-01)`, function() {

    //interp於gradient無效時會console.log(不拋錯而回傳灰階函數), 測試中靜音
    let quiet = (f) => {
        let ol = console.log
        console.log = () => {}
        try {
            return f()
        }
        finally {
            console.log = ol
        }
    }

    //取丟出之錯誤訊息, 未丟錯回傳null
    let errMsg = (f) => {
        try {
            quiet(f)
        }
        catch (err) {
            return err.message
        }
        return null
    }

    //NAN_MIX, 權重為NaN時之標記(見legacyInterp); same, 與interp之結果相同(NaN權重時interp得含'NaN'之色字串)
    let NAN_MIX = Symbol('nan-mix')
    let same = (actual, expected) => actual === expected || (expected === NAN_MIX && actual === 'rgba(NaN, NaN, NaN, NaN)')

    //修前之演算法(lodash each迭代), 原樣複製(內部函數改以公開之toRgba、mix取代: toRgba(parseColor(v))同oc.toRgba(v)), 供差分
    let legacyInterp = (gradient) => {

        //check gradient
        if (!iseobj(gradient)) {
            console.log('gradient is not an effective object')
            return (r) => {
                r = Math.min(Math.max(r, 0), 1)
                return `rgb(${r * 255},${r * 255},${r * 255})`
            }
        }

        //gs
        let gs = []
        each(gradient, (v, k) => {
            gs.push([cdbl(k), oc.toRgba(v), v])
        })
        gs = sortBy(gs, 0)

        function getColor(r) {
            let color = null
            for (let i = 1; i < gs.length; i++) {
                let r0 = gs[i - 1][0]
                let c0 = gs[i - 1][1]
                let r1 = gs[i][0]
                let c1 = gs[i][1]
                if (r0 <= r && r1 >= r) {
                    let w0 = (r1 - r) / (r1 - r0)
                    let w1 = (r - r0) / (r1 - r0)
                    //ws492e: 對外之oc.mix已檢測權重(須為0至1之有效數字), 重複之漸變鍵(r0等於r1)使權重為NaN時會拋錯; interp內部自算之權重不經檢測(維持原行為, 得含NaN之色字串), 此處以標記表示, 由nanMix判定
                    try {
                        color = oc.mix(c0, w0, c1, w1, 'toRgbaString')
                    }
                    catch (err) {
                        color = NAN_MIX
                    }
                    break
                }
            }
            return color
        }

        return getColor
    }

    //取樣點
    let rs = [-0.5, -0.1, 0, 0.05, 0.1, 0.25, 0.3333, 0.5, 0.6, 0.75, 0.9, 1, 1.5, 2]

    //以資料屬性設定自有鍵(一般賦值對__proto__會改原型)
    let setOwn = (o, k, v) => {
        Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true })
        return o
    }

    //改名length為foo(保持相對鍵序), 作為不含length之對照組
    let renameLength = (o) => {
        return Object.fromEntries(Object.entries(o).map(([k, v]) => [k === 'length' ? 'foo' : k, v]))
    }

    //'rgba(R, G, B, A)'解析為數字陣列
    let parseRgba = (s) => {
        let m = /^rgba\((-?[\d.]+), (-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)$/.exec(s)
        return m ? m.slice(1).map(Number) : null
    }

    describe(`無陣列樣length鍵之漸層: 與修前演算法逐案相同(行為鎖定)`, function() {

        let seed = 20261017
        let rnd = () => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return seed / 2147483648
        }
        let pick = (arr) => arr[Math.floor(rnd() * arr.length)]
        let poss = ['0', '0.1', '0.25', '0.5', '0.75', '0.9', '1', '2', '-1']
        let hexs = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#808080', '#123456', '#fedcba']
        let others = ['rgb(10, 20, 30)', 'rgba(180, 30, 60, 0.5)', 'hsl(120, 100%, 50%)', 'skyblue']
        //非數字鍵(皆非陣列樣length): 值為字串之length亦非陣列樣, 修前即以自有鍵迭代
        let oddKeys = ['length', 'foo', 'x y']

        let genStops = () => {
            let n = 2 + Math.floor(rnd() * 5)
            let ps = []
            while (ps.length < n) {
                let p = pick(poss)
                if (!ps.includes(p)) {
                    ps.push(p)
                }
            }
            return ps
        }

        //全為十六進位色之漸層, 供獨立期望值
        let hexCases = Array.from({ length: 200 }, () => {
            let g = {}
            for (let p of genStops()) {
                setOwn(g, p, pick(hexs))
            }
            return g
        })

        //混合色彩格式、並可含非數字鍵之漸層, 供與修前差分
        let mixCases = Array.from({ length: 200 }, () => {
            let g = {}
            for (let p of genStops()) {
                setOwn(g, p, pick([...hexs, ...others]))
            }
            if (rnd() < 0.3) {
                setOwn(g, pick(oddKeys), pick([...hexs, ...others]))
            }
            return g
        })

        it(`should equal the legacy algorithm at every sample point on 200 random mixed gradients (including non-numeric keys such as length with a color string)`, function() {
            let bad = []
            for (let i = 0; i < mixCases.length; i++) {
                let g = mixCases[i]
                let f = quiet(() => oc.interp(g))
                let fl = quiet(() => legacyInterp(g))
                for (let r of rs) {
                    if (!same(f(r), fl(r))) {
                        bad.push({ i, r })
                    }
                }
            }
            assert.strict.deepStrictEqual(bad, [])
        })

        it(`should equal the independent piecewise-linear expectation (within 1 of rounding) on 200 random hex gradients`, function() {
            let bad = []
            let hit = 0
            let miss = 0
            for (let i = 0; i < hexCases.length; i++) {
                let g = hexCases[i]
                let f = oc.interp(g)
                //獨立期望: 依位置數值遞增排序, 取第一個涵蓋r之區間線性內插
                let stops = Object.keys(g).map((p) => ({ p: Number(p), c: [1, 3, 5].map((j) => parseInt(g[p].slice(j, j + 2), 16)) }))
                stops.sort((a, b) => a.p - b.p)
                for (let r of rs) {
                    let e = null
                    for (let j = 1; j < stops.length; j++) {
                        let a = stops[j - 1]
                        let b = stops[j]
                        if (a.p <= r && b.p >= r) {
                            let w = (r - a.p) / (b.p - a.p)
                            e = a.c.map((v, q) => v + (b.c[q] - v) * w)
                            break
                        }
                    }
                    let s = f(r)
                    if (e === null) {
                        miss++
                        if (s !== null) {
                            bad.push({ i, r, s })
                        }
                        continue
                    }
                    hit++
                    let t = parseRgba(s)
                    if (t === null || t[3] !== 1 || [0, 1, 2].some((q) => Math.abs(t[q] - e[q]) > 1)) {
                        bad.push({ i, r, s, e })
                    }
                }
            }
            assert.strict.deepStrictEqual(bad, [])
            assert.ok(hit > 500 && miss > 50, `hit=${hit} miss=${miss}`) //須含足夠之區間內與區間外取樣
        })

        it(`should return the known colors for a two-stop gradient`, function() {
            let f = oc.interp({ 0: '#000000', 1: '#ffffff' })
            assert.strict.strictEqual(f(0), 'rgba(0, 0, 0, 1)')
            assert.strict.strictEqual(f(0.5), 'rgba(128, 128, 128, 1)') //127.5捨入為128
            assert.strict.strictEqual(f(1), 'rgba(255, 255, 255, 1)')
            assert.strict.strictEqual(f(2), null)
            assert.strict.strictEqual(f(-1), null)
        })

        it(`should treat a string length value like any other non-numeric key (same as the control renamed to foo)`, function() {
            let g = { length: '#ff0000', 0: '#000000', 1: '#ffffff' }
            let f = oc.interp(g)
            let fc = oc.interp(renameLength(g))
            for (let r of rs) {
                assert.strict.strictEqual(f(r), fc(r))
            }
            assert.strict.strictEqual(f(1), 'rgba(255, 255, 255, 1)')
        })

        it(`should return the gray function for non-effective gradients`, function() {
            for (let g of [null, undefined, {}, [], 'abc', 123, [{ 0: '#000000' }]]) {
                let f = quiet(() => oc.interp(g))
                assert.strict.strictEqual(f(0.5), 'rgb(127.5,127.5,127.5)')
                assert.strict.strictEqual(f(2), 'rgb(255,255,255)')
                assert.strict.strictEqual(f(-1), 'rgb(0,0,0)')
            }
        })

    })

    describe(`漸層帶陣列樣length鍵(非負整數)時, 一律當一般鍵: length值為數字非合法顏色而丟錯`, function() {

        //[名稱, 漸層, 預期錯誤訊息]; 預期訊息為手算: 依鍵序第一個無法解析之值決定, 對照組為改名length為foo者
        let notColor = 'invalid color: must be a string or an object' //ws492e: V19固定訊息(原'color is not a string or an object')
        let cases = [
            ['{length:2,0:#000000,1:#ffffff} (修前不丟錯並忽略length)', { length: 2, 0: '#000000', 1: '#ffffff' }, notColor],
            ['{length:0,0:#000000,1:#ffffff} (修前length為0而得空漸層)', { length: 0, 0: '#000000', 1: '#ffffff' }, notColor],
            ['{length:1,0:#000000,1:#ffffff}', { length: 1, 0: '#000000', 1: '#ffffff' }, notColor],
            ['{length:3,0,1,2} 三色皆在(修前依索引0~2走訪而不丟錯)', { length: 3, 0: '#000000', 1: '#808080', 2: '#ffffff' }, notColor],
            ['{length:5,0~4} 五色皆在', { length: 5, 0: '#000000', 1: '#111111', 2: '#222222', 3: '#333333', 4: '#444444' }, notColor],
            ['{length:1,a:x}', { length: 1, a: 'x' }, notColor],
            ['{a:x,length:1} 鍵序a在前: 先解析a而丟invalid color: must be a valid color(修前丟invalid color: must be a string or an object, 即length之值1非合法顏色)', { a: 'x', length: 1 }, 'invalid color: must be a valid color'],
            ['{length:1}', { length: 1 }, notColor],
            ['{length:1000,0,1} 較大之length(行程內只用小值)', { length: 1000, 0: '#000000', 1: '#ffffff' }, notColor],
        ]
        for (let [name, g, msg] of cases) {
            it(`should throw '${msg}' for ${name}, same as the control renamed to foo`, function() {
                let ctrl = errMsg(() => oc.interp(renameLength(g)))
                assert.strict.strictEqual(ctrl, msg) //對照組(無length鍵)之訊息即手算值
                assert.strict.strictEqual(errMsg(() => oc.interp(g)), msg)
            })
        }

        it(`should throw for length -0 from JSON (isLength(-0) is true: array-like before the fix)`, function() {
            let t = JSON.parse('{"length":-0,"0":"#000000","1":"#ffffff"}')
            assert.ok(Object.is(t.length, -0))
            assert.strict.strictEqual(errMsg(() => oc.interp(t)), notColor)
        })

        it(`should interpolate by own keys when length is a getter on the prototype (class instance)`, function() {
            let plain = oc.interp({ 0: '#000000', 1: '#ffffff' })
            for (let n of [0, 1, 2, 5]) {
                class G {
                    get length() {
                        return n
                    }

                    constructor() {
                        this[0] = '#000000'
                        this[1] = '#ffffff'
                    }
                }
                let f = oc.interp(new G())
                for (let r of rs) {
                    assert.strict.strictEqual(f(r), plain(r), `n=${n} r=${r}`)
                }
                assert.strict.strictEqual(f(0.5), 'rgba(128, 128, 128, 1)')
            }
        })

        it(`should interpolate by own keys when the own length is not enumerable`, function() {
            let plain = oc.interp({ 0: '#000000', 1: '#ffffff' })
            for (let n of [0, 1, 5]) {
                let g = { 0: '#000000', 1: '#ffffff' }
                Object.defineProperty(g, 'length', { value: n, enumerable: false })
                let f = oc.interp(g)
                for (let r of rs) {
                    assert.strict.strictEqual(f(r), plain(r), `n=${n} r=${r}`)
                }
            }
        })

        it(`should ignore inherited keys and an inherited length: own keys only`, function() {
            let g = Object.create({ 9: '#ff0000', length: 1 })
            g[0] = '#000000'
            g[1] = '#ffffff'
            let f = oc.interp(g)
            let plain = oc.interp({ 0: '#000000', 1: '#ffffff' })
            for (let r of rs) {
                assert.strict.strictEqual(f(r), plain(r), `r=${r}`)
            }
            assert.strict.strictEqual(f(2), null) //繼承之鍵9若被走訪, f(2)將落在1與9之間而非null
        })

        it(`should ignore symbol keys and non-enumerable own keys other than length`, function() {
            let g = { 0: '#000000', 1: '#ffffff', [Symbol('s')]: 'x' }
            Object.defineProperty(g, 'hidden', { value: 'x', enumerable: false })
            let f = oc.interp(g)
            assert.strict.strictEqual(f(0.5), 'rgba(128, 128, 128, 1)')
        })

        it(`should not modify the input and accept a frozen input`, function() {
            let g = { 0: '#000000', 1: '#ffffff', foo: 'x' }
            let before = structuredClone(g)
            errMsg(() => oc.interp(g))
            assert.strict.deepStrictEqual(g, before)
            let gl = { length: 2, 0: '#000000', 1: '#ffffff' }
            let beforel = structuredClone(gl)
            errMsg(() => oc.interp(gl))
            assert.strict.deepStrictEqual(gl, beforel)
            assert.strict.deepStrictEqual(Object.keys(gl), ['0', '1', 'length'])
            let f = oc.interp(Object.freeze({ 0: '#000000', 1: '#ffffff' }))
            assert.strict.strictEqual(f(0.5), 'rgba(128, 128, 128, 1)')
        })

        it(`should treat an object that only pretends to be an Array (Symbol.toStringTag) as no effective gradient: gray function, by neither its length nor its keys`, function() {
            let g = { [Symbol.toStringTag]: 'Array', length: 2, 0: '#000000', 1: '#ffffff' }
            let f = quiet(() => oc.interp(g))
            let fl = quiet(() => legacyInterp(g))
            for (let r of rs) {
                assert.strict.strictEqual(same(f(r), fl(r)), true)
            }
            assert.strict.strictEqual(f(0.5), 'rgb(127.5,127.5,127.5)')
            assert.strict.strictEqual(f(2), 'rgb(255,255,255)')
        })

    })

    describe(`極大length於限額子行程: 立即回應, 時間與記憶體只依實際鍵數`, function() {

        let runner = join(__dirname, 'tools', 'objIterG3Runner.mjs')
        let MAX = Number.MAX_SAFE_INTEGER
        //limit 64MB; 修前之實作於索引缺漏處即丟錯(索引2無值), 故不致耗盡資源, 但length被忽略或訊息不同
        let notColor = 'invalid color: must be a string or an object' //ws492e: V19固定訊息(原'color is not a string or an object')
        let cases = [
            ['len', 1e8, { threw: true, msg: notColor }],
            ['len', MAX, { threw: true, msg: notColor }],
            ['len', 4294967295, { threw: true, msg: notColor }],
            ['len', 4294967296, { threw: true, msg: notColor }],
            ['len', 2 ** 53, { threw: true, msg: notColor }], //超過isLength上限, 修前即以自有鍵迭代, 對照
            ['msg', MAX, { threw: true, msg: 'invalid color: must be a valid color' }], //{a:'x', length}: 修前丟invalid color: must be a string or an object
            ['msg', 4294967295, { threw: true, msg: 'invalid color: must be a valid color' }],
            ['tag', MAX, { threw: false, v05: 'rgb(127.5,127.5,127.5)', v2: 'rgb(255,255,255)' }], //Symbol.toStringTag偽稱Array: iseobj為false, 對照
            ['proto', MAX, { threw: false, v05: 'rgba(128, 128, 128, 1)', v2: null }], //原型上之length getter
            ['proto', 4294967295, { threw: false, v05: 'rgba(128, 128, 128, 1)', v2: null }],
            ['hidden', MAX, { threw: false, v05: 'rgba(128, 128, 128, 1)', v2: null }], //不可列舉之自有length
            ['hidden', 1e8, { threw: false, v05: 'rgba(128, 128, 128, 1)', v2: null }],
        ]
        for (let [kind, len, exp] of cases) {
            it(`should finish ${kind}:${len} within 1000 ms and 4 MB of heap with threw=${exp.threw}`, function() {
                let rc = runChildCase(runner, `interp:${kind}:${len}`, { execArgv: ['--expose-gc', '--max-old-space-size=64'], allowNoResult: true, timeout: 20000 })
                assert.strict.strictEqual(rc.status, 0, `status=${rc.status} signal=${rc.signal} stderr=${String(rc.stderr).split('\n').find((l) => /FATAL|Error/.test(l)) || ''}`)
                assert.ok(rc.r !== null, 'no result line')
                let r = rc.r
                assert.strict.strictEqual(r.threw, exp.threw, `threw=${r.threw} msg=${r.msg}`)
                if (exp.threw) {
                    assert.strict.strictEqual(r.msg, exp.msg)
                }
                else {
                    assert.ok(r.isFun)
                    assert.strict.strictEqual(r.v05, exp.v05)
                    assert.strict.strictEqual(r.v2, exp.v2)
                }
                //第167項: 不以牆鐘門檻; 同一行程內同種類小length(16)與受測length之CPU時間比(正確實作與length無關約1, 依length走訪者為length/16倍)
                let sc = scaleOk(r.cpuSmall, r.cpuBig, 20, 16000)
                assert.ok(sc.ok, sc.msg)
                assert.ok(r.heapMB < 4, `heapMB=${r.heapMB}`)
            })
        }

    })

})

describe(`color.interp 讀值與解析順序(R-OBJ-ITER-01 外審補測)`, function() {

    it(`should parse the colors in key order and read each value lazily: the first invalid color is reported before a later throwing getter`, function() {
        //外審 sol F11: 先取完 Object.entries 之變異會先讀到後面之 getter 而先拋 late getter
        let late = new Error('late getter')
        let g = {
            a: 'x',
            get b() {
                throw late
            },
        }
        assert.throws(() => oc.interp(g), (e) => e !== late && /invalid color: must be a valid color/.test(String(e.message)))
    })

})


//ws492e: N-A(主控定): color之必須參數amount(modSaturate、modLighten、modBrighten、modHue)與w1、w2(mix)原無檢測(undefined、'abc'、NaN、數字字串'0.5'以+=串接皆通過而得'rgb(NaN, NaN, NaN)', null被當0), 改為須為有效數字且介於0至1(isenum＋cdbl, K4), 無效拋V19固定訊息; 顏色無效之訊息與console原回顯輸入字串與整個物件(V20), 改為固定訊息; num、fmtOutput之訊息改V19格式
//  規格: dspec〈輸入參數之檢測機制〉K2、K4、V19、V20、§5.3 C8(color屬數值計算依§5.1一律拋錯)
describe(`color 輸入檢測(ws492e)`, function() {

    //capCon, 執行同步函數並收集console各輸出方法之呼叫, 回傳[[方法名, ...參數], ...]
    let capCon = (f) => {
        let ks = ['log', 'info', 'warn', 'error', 'debug']
        let raws = ks.map((k) => console[k])
        let calls = []
        ks.forEach((k) => {
            console[k] = (...args) => calls.push([k, ...args])
        })
        try {
            f()
        }
        finally {
            ks.forEach((k, i) => {
                console[k] = raws[i]
            })
        }
        return calls
    }

    let AMOUNT_FNS = ['modSaturate', 'modLighten', 'modBrighten', 'modHue']
    let BAD = [
        ['undefined', undefined],
        ['null', null],
        ['NaN', NaN],
        ['Infinity', Infinity],
        ['-Infinity', -Infinity],
        [`'abc'`, 'abc'],
        [`''`, ''],
        [`' '`, ' '],
        ['true', true],
        ['false', false],
        ['{}', {}],
        ['[]', []],
        ['[0.5]', [0.5]],
        ['function', () => 0.5],
        ['Symbol', Symbol('x')],
        ['new Number(0.5)', new Number(0.5)], // eslint-disable-line no-new-wrappers
        [`'0x10'`, '0x10'],
        [`'1e400'`, '1e400'],
        ['-0.1', -0.1],
        ['1.1', 1.1],
        ['2', 2],
        ['-1', -1],
        [`'1.5'`, '1.5'],
        [`'-0.5'`, '-0.5'],
    ]

    //spec: amount無效拋Error('invalid amount: must be a number from 0 to 1'), 不得得到NaN輸出
    for (let fn of AMOUNT_FNS) {
        for (let [label, v] of BAD) {
            it(`should throw invalid amount when ${fn} amount is ${label}`, function() {
                assert.throws(() => oc[fn]('red', v), (err) => {
                    assert.strict.deepStrictEqual(err instanceof Error, true)
                    assert.strict.deepStrictEqual(err.message, 'invalid amount: must be a number from 0 to 1')
                    return true
                })
            })
        }
        it(`should throw invalid amount when ${fn} is called without amount (the former rgb(NaN, NaN, NaN))`, function() {
            assert.throws(() => oc[fn]('red'), { message: 'invalid amount: must be a number from 0 to 1' })
        })

        //spec(K4): 有效數字(含數字字串, 邊界0與1)轉為數字後使用, 與同值之數字結果相同, 且不含NaN
        for (let [label, s, n] of [[`'0.5'`, '0.5', 0.5], [`' 0.5 '`, ' 0.5 ', 0.5], [`'.5'`, '.5', 0.5], [`'5e-1'`, '5e-1', 0.5], [`'0'`, '0', 0], [`'1'`, '1', 1], ['0', 0, 0], ['1', 1, 1], ['0.25', 0.25, 0.25]]) {
            it(`should use ${label} as the number ${n} in ${fn}`, function() {
                let a = oc[fn]('rgb(120, 60, 200)', s)
                let b = oc[fn]('rgb(120, 60, 200)', n)
                assert.strict.deepStrictEqual(a, b)
                assert.strict.deepStrictEqual(a.includes('NaN'), false)
            })
        }
    }

    //spec: 顏色參數先於amount被檢測(引數求值順序)
    it(`should report the color before the amount`, function() {
        assert.throws(() => oc.modLighten(null, 'x'), { message: 'invalid color: must be a string or an object' })
        assert.throws(() => oc.modLighten('not-a-color-zzz', 'x'), { message: 'invalid color: must be a valid color' })
    })

    //spec: mix之w1、w2各有自己之訊息(原w2誤報w1), 檢測順序w1、w2
    for (let [label, v] of BAD) {
        it(`should throw invalid w1 when mix w1 is ${label}`, function() {
            assert.throws(() => oc.mix('red', v, 'blue', 0.5), { message: 'invalid w1: must be a number from 0 to 1' })
        })
        it(`should throw invalid w2 when mix w2 is ${label}`, function() {
            assert.throws(() => oc.mix('red', 0.5, 'blue', v), { message: 'invalid w2: must be a number from 0 to 1' })
        })
    }
    it(`should report w1 before w2 and accept numeric strings and the boundaries 0 and 1`, function() {
        assert.throws(() => oc.mix('red', 'x', 'blue', 'y'), { message: 'invalid w1: must be a number from 0 to 1' })
        assert.strict.deepStrictEqual(oc.mix('red', '0.5', 'blue', ' 0.5 ', 'toRgbString'), oc.mix('red', 0.5, 'blue', 0.5, 'toRgbString'))
        assert.strict.deepStrictEqual(oc.mix('red', 0, 'blue', 1, 'toRgbString'), oc.mix('red', '0', 'blue', '1', 'toRgbString'))
    })

    //spec(V20、R-COLOR-ARG-01第2點): 顏色參數無效之訊息不含輸入值, 且只拋錯、不另輸出console
    it(`should not echo an invalid color (string or object) in the error message, nor print anything`, function() {
        let logs = capCon(() => {
            assert.throws(() => oc.toRgb('secretvalue-9f3a'), { message: 'invalid color: must be a valid color' })
            assert.throws(() => oc.toRgb({ r: 'secretobj-9f3a', g: 1, b: 2 }), { message: 'invalid color: must be a valid color' })
            assert.throws(() => oc.toRgb(null), { message: 'invalid color: must be a string or an object' })
            assert.throws(() => oc.toRgb(12345678), { message: 'invalid color: must be a string or an object' })
            assert.throws(() => oc.toRgb(['secretarr-9f3a']), { message: 'invalid color: must be a string or an object' })
        })
        assert.strict.deepStrictEqual(logs, [])
    })

    //spec: 無法解析之字串(含純空白)與物件(含讀取即拋錯者)於各轉換方法皆只拋同一訊息, console各方法皆0次; 訊息不含getter所拋之文字
    for (let [label, c] of [
        [`'zzz'`, 'zzz'],
        [`'   '`, '   '],
        ['{ x: 1 }', { x: 1 }],
        ['an object whose getter throws', {
            get r() {
                throw new Error('SENSITIVE')
            },
            g: 1,
            b: 2,
        }],
    ]) {
        it(`should only throw the fixed message and print nothing when the color is ${label}`, function() {
            let msgs = new Set()
            let n = 0
            let logs = capCon(() => {
                for (let k of Object.keys(oc).filter((k) => /^to/.test(k))) {
                    n++
                    try {
                        oc[k](c)
                        msgs.add(`${k}: no throw`)
                    }
                    catch (err) {
                        msgs.add(err.message)
                    }
                }
            })
            assert.strict.deepStrictEqual([n >= 26, [...msgs], logs], [true, ['invalid color: must be a valid color'], []])
        })
    }

    //spec: 非字串亦非一般物件、空字串、空物件為另一固定訊息, 同樣不輸出
    it(`should only throw the type message and print nothing for '', {}, null and 5`, function() {
        let logs = capCon(() => {
            for (let c of ['', {}, null, 5]) {
                assert.throws(() => oc.toRgbaString(c), { message: 'invalid color: must be a string or an object' })
            }
        })
        assert.strict.deepStrictEqual(logs, [])
    })

    //spec: interp之漸層內含無效色者同為只拋錯; gradient本身無效者不拋錯, 其固定訊息為唯一提示, 故保留輸出1次
    it(`should only throw for an invalid color in the gradient of interp, but print once and return a gray function for an invalid gradient`, function() {
        let logs1 = capCon(() => {
            assert.throws(() => oc.interp({ 0: '#000', 1: 'zzz' }), { message: 'invalid color: must be a valid color' })
        })
        let gray = null
        let logs2 = capCon(() => {
            gray = oc.interp({})
        })
        assert.strict.deepStrictEqual([logs1, logs2, gray(0.2)], [[], [['log', 'invalid gradient: must be a non-empty object']], 'rgb(51,51,51)'])
    })

    //spec: 28個轉換方法與mod、spread、mix皆經同一解析, 顏色無效一律同訊息
    it(`should throw the same fixed message for an invalid color in every conversion method`, function() {
        for (let k of Object.keys(oc)) {
            if (k === 'interp' || k === 'isColor') { //isColor以回傳false表示無效, 不拋錯
                continue
            }
            let args = ['not-a-color-zzz']
            if (k.startsWith('mod') && k !== 'modGrey' && k !== 'modComplement') {
                args.push(0.5)
            }
            if (k.startsWith('spread')) {
                args.push(3)
            }
            if (k === 'mix') {
                args = ['not-a-color-zzz', 0.5, 'red', 0.5]
            }
            assert.throws(() => oc[k](...args), { message: 'invalid color: must be a valid color' }, k)
        }
    })

    //spec: fmtOutput須為輸出格式名稱(自有鍵), 非字串與原型鏈成員名('constructor'等)亦無效, 同一V19訊息
    for (let [label, v] of [[`'toXxx'`, 'toXxx'], [`'constructor'`, 'constructor'], [`'toString'`, 'toString'], [`'__proto__'`, '__proto__'], ['5', 5], ['null', null], ['{}', {}], [`''`, '']]) {
        it(`should throw invalid fmtOutput and print nothing when fmtOutput is ${label}`, function() {
            let logs = capCon(() => {
                assert.throws(() => oc.modLighten('red', 0.5, v), { message: 'invalid fmtOutput: must be one of the output formats' })
                assert.throws(() => oc.mix('red', 0.5, 'blue', 0.5, v), { message: 'invalid fmtOutput: must be one of the output formats' })
            })
            assert.strict.deepStrictEqual(logs, [])
        })
    }

    //spec: num須為有效整數, 訊息V19
    it(`should throw invalid num for spreadHue and spreadMonochromatic`, function() {
        for (let v of ['x', 1.5, NaN, Infinity, null, undefined, true]) {
            assert.throws(() => oc.spreadHue('red', v), { message: 'invalid num: must be an integer' })
            assert.throws(() => oc.spreadMonochromatic('red', v), { message: 'invalid num: must be an integer' })
        }
    })

    //spec: interp內部自算之權重不經對外mix之檢測(維持原行為): 重複之漸變鍵使權重為NaN時不拋錯
    it(`should not throw in interp when the weights computed from duplicated gradient keys are NaN`, function() {
        let f = oc.interp({ '0.5': 'red', '.5': 'blue', '1': 'green' })
        assert.doesNotThrow(() => f(0.5))
        assert.strict.deepStrictEqual(f(0.5), 'rgba(NaN, NaN, NaN, NaN)') //維持修前之輸出(NaN色字串), 不因對外mix之檢測而拋錯
    })

})


//spec: R-COLOR-ARG-01第4點, toHsv與toHsva之opt.useRound
describe(`color 字串之解析範圍`, function() {

    //spec(JSDoc): 十六進位字串須為'#'後接2、3、6或8個十六進位數字; rgb、hsl、hsv系之字串須有3個分量, 可另加alpha; 其餘為'invalid color: must be a valid color'
    let OK = [
        ['#cd', 'rgb(205, 205, 205)'],
        ['#CD', 'rgb(205, 205, 205)'],
        ['#abc', 'rgb(170, 187, 204)'],
        ['#a1b2c3', 'rgb(161, 178, 195)'],
        ['#a1b2c380', 'rgb(161, 178, 195)'],
        [' #a1b2c3 ', 'rgb(161, 178, 195)'],
        ['rgb(1,2,3)', 'rgb(1, 2, 3)'],
        ['rgb(1 2 3)', 'rgb(1, 2, 3)'],
        ['rgba(1,2,3,0.5)', 'rgb(1, 2, 3)'],
        ['rgb(1,2,3,0.5)', 'rgb(1, 2, 3)'],
        ['hsl(120,50%,50%)', 'rgb(64, 191, 64)'],
        ['rgb ( 1 , 2 , 3 )', 'rgb(1, 2, 3)'],
        ['rgb( 1 2 3 )', 'rgb(1, 2, 3)'],
        ['rgb(1, 2 3)', 'rgb(1, 2, 3)'],
        ['rgb 1 2 3', 'rgb(1, 2, 3)'],
        ['rgb 1,2,3', 'rgb(1, 2, 3)'],
        ['RGB(1,2,3)', 'rgb(1, 2, 3)'],
        ['rgba 1 2 3 0.5', 'rgb(1, 2, 3)'],
        ['rgb(50%,0,0)', 'rgb(128, 0, 0)'],
        ['hsv(120,50%,50%)', 'rgb(64, 128, 64)'],
    ]
    for (let [c, exp] of OK) {
        it(`should read '${c}' as ${exp}`, function() {
            assert.strict.deepStrictEqual(oc.toRgbString(c), exp)
        })
    }
    let BAD = [
        '#', '#1', '#1g', '#1g2233', '#g12233', '#12223g', '#1234', '#12345', '#1234567', '#123456789', '#12 345', 'x#123456', '#123456;', '##123456',
        'rgb()', 'rgb(255)', 'rgb(1,2)', 'rgb(1,2,3,0.5,6)', 'rgba()', 'rgba(1,2)', 'hsl()', 'hsl(120)', 'hsl(120,50%)', 'hsv(120)', 'hsv(120,50%)',
        'rgb(2rgb55,0,0)', 'rgb(rgb 1,2,3)', 'rgb(2(5)5,0,0)', 'rgb((255,0,0', 'rgb((255,0,0))', 'rgb(255,0,0', 'rgb 255,0,0)', 'rgb255,0,0', 'rgb(1,2,3)4', 'rgb(1,2,3);', //名稱只在開頭, 括號只有成對之一組且其後沒有文字
        'rgb(255,,0,0)', 'rgb(,255,0,0)', 'rgb(255,0,0,)', 'rgb(1,2,,)', 'hsl(120,,50%)', 'hsv(120,50%,)', //空分量
        'rgb(50%%,0,0)', 'rgb(%50,0,0)', 'rgb(5%0,0,0)', 'rgb(%,0,0)', 'hsl(120,%50,50%)', 'hsv(120,50%%,50%)', //百分號只在結尾一個
    ]
    for (let c of BAD) {
        it(`should throw the invalid color message for '${c}'`, function() {
            assert.throws(() => oc.toRgbString(c), (err) => {
                assert.strict.deepStrictEqual(err.message, 'invalid color: must be a valid color')
                return true
            })
        })
    }

})


describe(`color useRound`, function() {

    //collect, 執行並收集console.warn
    let collect = (f) => {
        let raw = console.warn
        let ws = []
        console.warn = (...args) => ws.push(args.join(' '))
        try {
            return { r: f(), ws }
        }
        finally {
            console.warn = raw
        }
    }

    //colors, 每通道之17倍數格點與固定種子之亂數, 含全部單位元組端點
    let colors = () => {
        let cs = []
        for (let r = 0; r < 256; r += 51) {
            for (let g = 0; g < 256; g += 17) {
                for (let b = 0; b < 256; b += 17) {
                    cs.push({ r, g, b })
                }
            }
        }
        let sd = 7
        let rnd = () => {
            sd = (sd * 48271) % 2147483647
            return sd % 256
        }
        for (let i = 0; i < 3000; i++) {
            cs.push({ r: rnd(), g: rnd(), b: rnd() })
        }
        return cs
    }

    let hsvR = { h: 80, s: 0.754, v: 0.557 }

    it(`should round by default and with true, without a warning`, function() {
        for (let args of [[], [undefined], [null], [{}], [{ useRound: undefined }], [{ useRound: null }], [{ useRound: true }]]) {
            let t = collect(() => [oc.toHsv('#6b8e23', ...args), oc.toHsva('#6b8e2380', ...args)])
            assert.strict.deepStrictEqual(t.r, [hsvR, { ...hsvR, a: 0.502 }])
            assert.strict.deepStrictEqual(t.ws, [])
        }
    })

    it(`should give h, s and v without rounding with false, a keeps 3 decimals`, function() {
        let r = oc.toHsv('#6b8e23', { useRound: false })
        assert.strict.deepStrictEqual(Object.keys(r), ['h', 's', 'v'])
        //#6b8e23為(107, 142, 35): max為g, h=((b-r)/d+2)*60, d=107
        assert.strict.ok(Math.abs(r.h - ((35 - 107) / 107 + 2) * 60) < 1e-10)
        assert.strict.ok(Math.abs(r.s - 107 / 142) < 1e-12)
        assert.strict.ok(Math.abs(r.v - 142 / 255) < 1e-12)
        let ra = oc.toHsva('#6b8e2380', { useRound: false })
        assert.strict.deepStrictEqual(ra, { ...r, a: 0.502 })
    })

    it(`should turn back into the same color with false, for every color tested; the rounded one does not`, function() {
        let same = (p, q) => p.r === q.r && p.g === q.g && p.b === q.b
        let cs = colors()
        let bad = cs.filter((c) => !same(oc.toRgb(oc.toHsv(c, { useRound: false })), c) || !same(oc.toRgb(oc.toHsva(c, { useRound: false })), c))
        assert.strict.deepStrictEqual(bad, [])
        //對照: 取整者確有不符, 否則上列之比對沒有鑑別力
        assert.strict.ok(cs.some((c) => !same(oc.toRgb(oc.toHsv(c)), c)))
    })

    it(`should round when useRound is not a boolean`, function() {
        for (let v of [0, 1, 'false', '', NaN, {}, [], Object(false)]) {
            let t = collect(() => [oc.toHsv('#6b8e23', { useRound: v }), oc.toHsva('#6b8e23', { useRound: v })])
            assert.strict.deepStrictEqual(t.r, [hsvR, { ...hsvR, a: 1 }])
            assert.strict.deepStrictEqual(t.ws, [])
        }
    })

    it(`should report a useRound that is not a boolean when debug is true, without the given value`, function() {
        for (let k of ['toHsv', 'toHsva']) {
            let logs = []
            oc[k]('#6b8e23', { useRound: 'secret', debug: true, funLog: (msg, info) => logs.push([msg, info]) })
            assert.strict.deepStrictEqual(logs, [[
                `[wsemi color.${k}] invalid opt.useRound: must be a boolean, using default true`,
                { fn: `wsemi color.${k}`, reason: 'invalid', key: 'useRound' },
            ]])
        }
    })

    it(`should round when opt is not an object or can not be read, as when used as a callback of map`, function() {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        for (let opt of [0, 1, 'x', [], proxy]) {
            assert.strict.deepStrictEqual(collect(() => oc.toHsv('#6b8e23', opt)).r, hsvR)
        }
        assert.strict.deepStrictEqual(['#6b8e23', '#6b8e23'].map(oc.toHsv), [hsvR, hsvR])
    })

    it(`should always round as fmtOutput`, function() {
        assert.strict.deepStrictEqual(oc.mix('#6b8e23', 1, '#000', 0, 'toHsv'), hsvR)
        assert.strict.deepStrictEqual(oc.mix('#6b8e23', 1, '#000', 0, 'toHsva'), { ...hsvR, a: 1 })
    })

    it(`should report an invalid color before opt is read`, function() {
        let n = 0
        let opt = {
            get useRound() {
                n++
                return false
            }
        }
        assert.throws(() => oc.toHsv('zz', opt), { message: 'invalid color: must be a valid color' })
        assert.strict.strictEqual(n, 0)
    })

})
