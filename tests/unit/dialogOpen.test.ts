import { describe, expect, it } from 'vitest'
import { dialogOpen } from '../../src/renderer/src/state/dialogs'

describe('dialogOpen', () => {
  it('es verdadero si el documento tiene un diálogo de confirmación o role=dialog', () => {
    const seen: string[] = []
    const doc = { querySelector: (sel: string) => (seen.push(sel), sel.includes('.confirm') ? {} : null) }
    expect(dialogOpen(doc)).toBe(true)
    expect(seen[0]).toContain('[role="dialog"]')
  })
  it('un menú abierto también cuenta: su Escape es suyo', () => {
    const seen: string[] = []
    dialogOpen({ querySelector: (sel: string) => (seen.push(sel), null) })
    expect(seen[0]).toContain('[role="menu"]')
  })
  it('es falso si no hay ninguno', () => {
    expect(dialogOpen({ querySelector: () => null })).toBe(false)
  })
})
