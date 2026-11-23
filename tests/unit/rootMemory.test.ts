import { describe, expect, it } from 'vitest'
import { MAX_REMEMBERED_ROOTS, RootMemory } from '../../src/renderer/src/state/rootMemory'

describe('RootMemory', () => {
  it('recuerda hasta el tope y olvida la raíz que hace más que no se usa', () => {
    const m = new RootMemory<number>(3)
    m.set('a', 1)
    m.set('b', 2)
    m.set('c', 3)
    m.set('d', 4)
    expect([...m.keys()]).toEqual(['b', 'c', 'd'])
    expect(m.get('a')).toBeUndefined()
  })

  it('leer una raíz la deja como la más reciente', () => {
    const m = new RootMemory<number>(3)
    m.set('a', 1)
    m.set('b', 2)
    m.set('c', 3)
    expect(m.get('a')).toBe(1)
    m.set('d', 4)
    expect([...m.keys()]).toEqual(['c', 'a', 'd'])
  })

  it('reescribir una raíz no crece ni expulsa a otra', () => {
    const m = new RootMemory<number>(2)
    m.set('a', 1)
    m.set('b', 2)
    m.set('a', 9)
    expect(m.size).toBe(2)
    expect(m.get('a')).toBe(9)
    expect(m.get('b')).toBe(2)
  })

  it('el tope de las memorias por raíz es 20', () => {
    expect(MAX_REMEMBERED_ROOTS).toBe(20)
  })
})
