import { describe, expect, it } from 'vitest'
import { DockBadge } from '../../src/main/notify/DockBadge'

describe('DockBadge con el ajuste del Dock', () => {
  it('apagado borra el número pero lo recuerda; al encender vuelve el conteo actual', () => {
    const applied: number[] = []
    const badge = new DockBadge((n) => applied.push(n))
    badge.set(3)
    badge.setEnabled(false)
    expect(applied.at(-1)).toBe(0)
    badge.set(5)
    badge.reapply()
    expect(applied.at(-1)).toBe(0)
    badge.setEnabled(true)
    expect(applied.at(-1)).toBe(5)
  })
})
