import { describe, expect, it } from 'vitest'
import { cleanText } from '../../src/shared/sanitize'

describe('cleanText', () => {
  it('saca los caracteres de control salvo salto de línea y tabulador', () => {
    expect(cleanText('a\x00b\x07c\x7fd\u0085e\u009ff\ng\th', 100)).toBe('abcdef\ng\th')
  })
  it('saca las secuencias ANSI completas', () => {
    expect(cleanText('\x1b[31mrojo\x1b[0m', 100)).toBe('rojo')
    expect(cleanText('\x1b]0;título\x07texto', 100)).toBe('texto')
  })
  it('corta por puntos de código sin partir un emoji', () => {
    expect(cleanText('ab😀cd', 3)).toBe('ab😀…')
    expect(cleanText('abc', 3)).toBe('abc')
  })
  it('devuelve cadena vacía si no es string', () => {
    expect(cleanText(42, 10)).toBe('')
    expect(cleanText(null, 10)).toBe('')
  })
  it('saca controles bidi y caracteres de ancho cero', () => {
    expect(cleanText('a\u202eb\u2066c\u200bd\ufeffe\u2069', 100)).toBe('abcde')
  })
  it('saca también las marcas de dirección U+200E y U+200F', () => {
    expect(cleanText('a\u200eb\u200fc', 100)).toBe('abc')
  })
})
