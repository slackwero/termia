import { describe, expect, it } from 'vitest'
import { PALETTE, colorForProject } from '../../src/shared/palette'

describe('colorForProject', () => {
  it('devuelve un color de la paleta', () => {
    expect(PALETTE).toContain(colorForProject('/Users/ana/proyectos/termia', {}))
  })
  it('es estable para el mismo proyecto', () => {
    const a = colorForProject('/Users/ana/proyectos/termia', {})
    expect(colorForProject('/Users/ana/proyectos/termia', {})).toBe(a)
  })
  it('el color elegido manda', () => {
    expect(colorForProject('/x', { '/x': '#F78FB3' })).toBe('#F78FB3')
  })
  it('reparte proyectos distintos entre varios colores', () => {
    const roots = Array.from({ length: 40 }, (_, i) => `/Users/ana/proyectos/p${i}`)
    expect(new Set(roots.map((r) => colorForProject(r, {}))).size).toBeGreaterThan(4)
  })
})
