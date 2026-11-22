import { describe, expect, it } from 'vitest'
import { MenuQueue } from '../../src/main/menuQueue'
import type { MenuAction } from '../../src/shared/types'

describe('MenuQueue', () => {
  it('guarda las acciones hasta que la interfaz escucha y las entrega en orden', () => {
    const got: MenuAction[] = []
    const q = new MenuQueue((a) => got.push(a))
    q.push({ type: 'newConsole' })
    q.push({ type: 'nextTab' })
    expect(got).toEqual([])
    q.markReady()
    expect(got).toEqual([{ type: 'newConsole' }, { type: 'nextTab' }])
  })
  it('una vez lista, entrega directo y no repite lo anterior', () => {
    const got: MenuAction[] = []
    const q = new MenuQueue((a) => got.push(a))
    q.push({ type: 'clear' })
    q.markReady()
    q.push({ type: 'toggleSidebar' })
    q.markReady()
    expect(got).toEqual([{ type: 'clear' }, { type: 'toggleSidebar' }])
  })
  it('al recargar la interfaz vuelve a guardar', () => {
    const got: MenuAction[] = []
    const q = new MenuQueue((a) => got.push(a))
    q.markReady()
    q.reset()
    q.push({ type: 'newConsole' })
    expect(got).toEqual([])
    q.markReady()
    expect(got).toEqual([{ type: 'newConsole' }])
  })
})
