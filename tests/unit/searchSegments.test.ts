import { describe, expect, it } from 'vitest'
import { lineSegments } from '../../src/renderer/src/components/tools/searchSegments'

const texts = (s: ReturnType<typeof lineSegments>): string[] => s.map((x) => (x.hit ? `[${x.text}]` : x.text))

describe('lineSegments', () => {
  it('parte la línea en trozos con lo encontrado marcado', () => {
    expect(texts(lineSegments('Foo foo', [[0, 3], [4, 7]]))).toEqual(['[Foo]', ' ', '[foo]'])
  })

  it('cada trozo marcado dice de qué rango viene, aunque haya sangría, rangos vacíos o rangos fuera del recorte', () => {
    expect(lineSegments('Foo foo', [[0, 3], [4, 7]]).map((x) => x.range)).toEqual([0, undefined, 1])
    // La sangría se quita pero el índice es el del arreglo original.
    expect(lineSegments('    foo foo', [[4, 7], [8, 11]]).filter((x) => x.hit).map((x) => x.range)).toEqual([0, 1])
    // Un rango vacío no es un trozo marcado y no se salta el índice del siguiente.
    expect(lineSegments('a b', [[1, 1], [2, 3]]).filter((x) => x.hit).map((x) => x.range)).toEqual([1])
    // Un rango fuera del recorte desaparece, y los demás conservan su índice.
    const text = 'foo' + 'x'.repeat(500) + 'foo'
    expect(lineSegments(text, [[0, 3], [503, 506]]).filter((x) => x.hit).map((x) => x.range)).toEqual([0])
  })

  it('sin rangos devuelve la línea entera', () => {
    expect(lineSegments('hola', [])).toEqual([{ text: 'hola', hit: false }])
  })

  it('quita la sangría y corre los rangos', () => {
    expect(texts(lineSegments('    foo()', [[4, 7]]))).toEqual(['[foo]', '()'])
  })

  it('recorta con puntos suspensivos alrededor de la primera coincidencia en líneas largas', () => {
    const text = 'a'.repeat(300) + 'foo' + 'b'.repeat(300)
    const segs = lineSegments(text, [[300, 303]])
    const joined = segs.map((s) => s.text).join('')
    expect(joined.startsWith('…')).toBe(true)
    expect(joined.endsWith('…')).toBe(true)
    expect(joined.length).toBeLessThan(260)
    expect(segs.filter((s) => s.hit).map((s) => s.text)).toEqual(['foo'])
  })

  it('descarta los rangos que quedan fuera del recorte', () => {
    const text = 'foo' + 'x'.repeat(500) + 'foo'
    const segs = lineSegments(text, [[0, 3], [503, 506]])
    expect(segs.filter((s) => s.hit)).toHaveLength(1)
  })

  it('no confunde un rango vacío con una coincidencia', () => {
    expect(lineSegments('abc', [[1, 1]]).filter((s) => s.hit)).toEqual([])
  })

  describe('el recorte no parte un par sustituto', () => {
    const SUELTA = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
    const emoji = '😀'
    const unido = (segs: ReturnType<typeof lineSegments>): string => segs.map((x) => x.text).join('')

    it('con un emoji en el borde inicial', () => {
      // La coincidencia empieza en la unidad 100: el recorte empieza en la 88, que es la mitad baja del emoji de 87 y 88.
      const text = 'a'.repeat(87) + emoji + 'b'.repeat(11) + 'foo' + 'c'.repeat(400)
      const segs = lineSegments(text, [[100, 103]])
      expect(unido(segs)).not.toMatch(SUELTA)
      expect(segs.filter((s) => s.hit).map((s) => s.text)).toEqual(['foo'])
    })

    it('con un emoji en el borde final', () => {
      // El recorte termina en la unidad 103 + 160 = 263: el emoji ocupa la 262 y la 263.
      const text = 'a'.repeat(100) + 'foo' + 'b'.repeat(159) + emoji + 'c'.repeat(300)
      const segs = lineSegments(text, [[100, 103]])
      expect(unido(segs)).not.toMatch(SUELTA)
      expect(unido(segs).endsWith('…')).toBe(true)
    })
  })
})
