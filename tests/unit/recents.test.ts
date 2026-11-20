import { describe, expect, it } from 'vitest'
import { pushRecent } from '../../src/shared/recents'

describe('pushRecent', () => {
  it('no duplica y pone la última al frente', () => {
    const l1 = pushRecent([], '/a', 1)
    const l2 = pushRecent(l1, '/b', 2)
    expect(pushRecent(l2, '/a', 3).map((r) => r.path)).toEqual(['/a', '/b'])
  })
  it('actualiza la fecha de uso', () => {
    expect(pushRecent(pushRecent([], '/a', 1), '/a', 5)[0]).toEqual({ path: '/a', lastUsedAt: 5 })
  })
  it('no pasa de 30 rutas', () => {
    const full = Array.from({ length: 30 }, (_, i) => ({ path: `/p${i}`, lastUsedAt: i }))
    const next = pushRecent(full, '/n', 99)
    expect(next).toHaveLength(30)
    expect(next[0]?.path).toBe('/n')
  })
})
