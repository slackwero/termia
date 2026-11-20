import { describe, expect, it } from 'vitest'
import { quoteForCd } from '../../src/shared/shellQuote'

describe('quoteForCd', () => {
  it('cita una ruta con espacios', () => {
    expect(quoteForCd('/Users/ana/Mis cosas')).toBe("cd -- '/Users/ana/Mis cosas'")
  })
  it('escapa la comilla simple', () => {
    expect(quoteForCd("/tmp/it's")).toBe("cd -- '/tmp/it'\\''s'")
  })
  it('no deja expandir sustituciones', () => {
    expect(quoteForCd('/tmp/$(rm -rf ~)')).toBe("cd -- '/tmp/$(rm -rf ~)'")
  })
  it('rechaza rutas relativas', () => {
    expect(quoteForCd('relativa')).toBeNull()
  })
  it('rechaza saltos de línea', () => {
    expect(quoteForCd('/tmp/a\nrm -rf ~')).toBeNull()
  })
  it('rechaza otros caracteres de control', () => {
    expect(quoteForCd('/tmp/a\u0007b')).toBeNull()
  })
})
