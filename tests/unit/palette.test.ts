import { describe, expect, it } from 'vitest'
import { PALETTE, assignProjectColors, colorForProject } from '../../src/shared/palette'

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

// Dos raíces distintas que el hash pinta del mismo color.
function collidingRoots(): [string, string] {
  const seen = new Map<string, string>()
  for (let i = 0; ; i++) {
    const root = `/Users/ana/proyectos/p${i}`
    const color = colorForProject(root, {})
    const other = seen.get(color)
    if (other) return [other, root]
    seen.set(color, root)
  }
}

describe('assignProjectColors', () => {
  it('dos raíces que el hash pinta igual reciben colores distintos', () => {
    const [a, b] = collidingRoots()
    const out = assignProjectColors([a, b], {}, {})
    expect(out[a]).toBe(colorForProject(a, {}))
    expect(out[b]).not.toBe(out[a])
    expect(PALETTE).toContain(out[b])
  })

  it('el color elegido manda y la raíz automática que lo tenía se mueve', () => {
    const [a, b] = collidingRoots()
    const chosen = colorForProject(a, {})
    const out = assignProjectColors([a, b], { [b]: chosen }, {})
    expect(out[b]).toBe(chosen)
    expect(out[a]).not.toBe(chosen)
  })

  it('una raíz conserva el color que recordaba si está libre, aunque su hash sea otro', () => {
    const root = '/Users/ana/proyectos/termia'
    const remembered = PALETTE.find((c) => c !== colorForProject(root, {}))!
    expect(assignProjectColors([root], {}, { [root]: remembered })[root]).toBe(remembered)
  })

  it('con 9 raíces, las 8 primeras usan los 8 colores y la novena el de su hash', () => {
    const roots = Array.from({ length: 9 }, (_, i) => `/Users/ana/proyectos/q${i}`)
    const out = assignProjectColors(roots, {}, {})
    expect(new Set(roots.slice(0, 8).map((r) => out[r])).size).toBe(8)
    expect(out[roots[8]!]).toBe(colorForProject(roots[8]!, {}))
  })
})
