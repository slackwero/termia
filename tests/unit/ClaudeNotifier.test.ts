import { describe, expect, it, vi } from 'vitest'
import { ClaudeNotifier } from '../../src/main/notify/ClaudeNotifier'
import type { ClaudeNoticeRequest } from '../../src/shared/api'

const aviso = (consoleId: string): ClaudeNoticeRequest => ({ consoleId, alert: 'done', title: 'Claude terminó · x', body: '' })

function setup() {
  let t = 1_000_000
  const shown: { n: ClaudeNoticeRequest; onClick: () => void }[] = []
  const activate = vi.fn()
  const notifier = new ClaudeNotifier({ now: () => t, show: (n, onClick) => shown.push({ n, onClick }), activate })
  return { notifier, shown, activate, advance: (ms: number) => (t += ms) }
}

describe('ClaudeNotifier', () => {
  it('como máximo una notificación por consola cada 5 s', () => {
    const { notifier, shown, advance } = setup()
    expect(notifier.notify(aviso('c1'))).toBe(true)
    advance(1000)
    expect(notifier.notify(aviso('c1'))).toBe(false)
    advance(4000)
    expect(notifier.notify(aviso('c1'))).toBe(true)
    expect(shown).toHaveLength(2)
  })
  it('como máximo 6 por minuto en total', () => {
    const { notifier, advance } = setup()
    for (let i = 1; i <= 6; i++) {
      expect(notifier.notify(aviso(`c${i}`))).toBe(true)
      advance(5000)
    }
    expect(notifier.notify(aviso('c7'))).toBe(false)
    advance(31_000) // 61 s después del primero
    expect(notifier.notify(aviso('c7'))).toBe(true)
  })
  it('después de mostrar un aviso, avisa (para volver a aplicar el número del Dock)', () => {
    const afterShow = vi.fn()
    const notifier = new ClaudeNotifier({ now: () => 0, show: () => {}, activate: () => {}, afterShow })
    notifier.notify(aviso('c1'))
    notifier.notify(aviso('c1')) // descartado por el límite
    expect(afterShow).toHaveBeenCalledTimes(1)
  })
  it('el clic activa la consola del aviso', () => {
    const { notifier, shown, activate } = setup()
    notifier.notify(aviso('c1'))
    shown[0]!.onClick()
    expect(activate).toHaveBeenCalledWith('c1')
  })
})
