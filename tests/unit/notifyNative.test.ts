import { describe, expect, it, vi } from 'vitest'
import { DockBadge } from '../../src/main/notify/DockBadge'
import { retainNotification, revealWindow, type NotificationLike } from '../../src/main/notify/native'

function fakeNotification() {
  const handlers = new Map<string, () => void>()
  const n: NotificationLike & { emit: (e: string) => void } = {
    on: (event, cb) => {
      handlers.set(event, cb)
      return n
    },
    show: vi.fn(),
    emit: (e) => handlers.get(e)?.()
  }
  return n
}

describe('retainNotification', () => {
  it('guarda la notificación viva hasta el clic, el cierre o una falla', () => {
    const alive = new Set<NotificationLike>()
    const [a, b, c] = [fakeNotification(), fakeNotification(), fakeNotification()]
    retainNotification(alive, a)
    retainNotification(alive, b)
    retainNotification(alive, c)
    expect(alive.size).toBe(3)
    a.emit('click')
    b.emit('close')
    c.emit('failed')
    expect(alive.size).toBe(0)
  })
  it('guarda como máximo las últimas 20', () => {
    const alive = new Set<NotificationLike>()
    const all = Array.from({ length: 25 }, fakeNotification)
    for (const n of all) retainNotification(alive, n)
    expect(alive.size).toBe(20)
    expect(alive.has(all[0]!)).toBe(false)
    expect(alive.has(all[24]!)).toBe(true)
  })
})

describe('revealWindow', () => {
  it('restaura la ventana minimizada antes de mostrarla y enfocarla', () => {
    const calls: string[] = []
    const w = {
      isMinimized: () => true,
      restore: () => calls.push('restore'),
      show: () => calls.push('show'),
      focus: () => calls.push('focus')
    }
    revealWindow(w)
    expect(calls).toEqual(['restore', 'show', 'focus'])
  })
  it('sin minimizar, solo la muestra y la enfoca', () => {
    const calls: string[] = []
    revealWindow({ isMinimized: () => false, restore: () => calls.push('restore'), show: () => calls.push('show'), focus: () => calls.push('focus') })
    expect(calls).toEqual(['show', 'focus'])
  })
})

describe('DockBadge', () => {
  it('recuerda el último número y lo vuelve a aplicar', () => {
    const apply = vi.fn()
    const badge = new DockBadge(apply)
    badge.set(2)
    badge.reapply()
    expect(apply.mock.calls).toEqual([[2], [2]])
  })
})
