import { describe, expect, it } from 'vitest'
import { lineSegments } from '../../src/renderer/src/components/tools/searchSegments'

const texts = (s: ReturnType<typeof lineSegments>): string[] => s.map((x) => (x.hit ? `[${x.text}]` : x.text))

describe('lineSegments', () => {
  it('parte la línea en trozos con lo encontrado marcado', () => {
    expect(texts(lineSegments('Foo foo', [[0, 3], [4, 7]]))).toEqual(['[Foo]', ' ', '[foo]'])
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
})
