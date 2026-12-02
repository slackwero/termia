import { describe, expect, it } from 'vitest'
import { createRendererGoneHandler } from '../../src/main/rendererCrash'

function setup(startAt = 1_000_000) {
  let now = startAt
  const calls: string[] = []
  const handle = createRendererGoneHandler({
    saveLayout: () => calls.push('foto'),
    disposeConsoles: () => calls.push('consolas'),
    resetBusy: () => calls.push('ocupadas'),
    resetBadge: () => calls.push('número del Dock'),
    reload: () => calls.push('recargar'),
    now: () => now
  })
  return { handle, calls, advance: (ms: number) => (now += ms) }
}

describe('qué pasa cuando la interfaz se cae', () => {
  it('cierra las consolas, borra el conteo de ocupadas y el número del Dock, y recarga', () => {
    const { handle, calls } = setup()
    handle('crashed')
    expect(calls).toEqual(['foto', 'consolas', 'ocupadas', 'número del Dock', 'recargar'])
  })

  it('una salida limpia no toca nada', () => {
    const { handle, calls } = setup()
    handle('clean-exit')
    expect(calls).toEqual([])
  })

  it('no recarga dos veces en 10 s, pero igual limpia el número del Dock', () => {
    const { handle, calls, advance } = setup()
    handle('crashed')
    calls.length = 0
    advance(5_000)
    handle('crashed')
    expect(calls).toEqual(['foto', 'consolas', 'ocupadas', 'número del Dock'])
    calls.length = 0
    advance(6_000)
    handle('oom')
    expect(calls).toContain('recargar')
  })
})
