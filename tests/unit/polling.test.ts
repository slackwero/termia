import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// El store habla con window.termia: aquí basta uno vacío.
async function load() {
  vi.resetModules()
  ;(globalThis as { window?: unknown }).window = { termia: { config: { renderer: 'canvas', home: '/h' }, git: { status: vi.fn(async () => null) } } }
  const { appStore } = await import('../../src/renderer/src/state/store')
  const { startPolling } = await import('../../src/renderer/src/state/polling')
  return { appStore, startPolling }
}

describe('startPolling', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    delete (globalThis as { window?: unknown }).window
  })

  it('carga al empezar y en cada intervalo mientras la ventana tiene el foco', async () => {
    const { appStore, startPolling } = await load()
    appStore.setWindowFocused(true)
    const fn = vi.fn()
    const stop = startPolling(fn, 1000)
    expect(fn).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2500)
    expect(fn).toHaveBeenCalledTimes(3)
    stop()
    vi.advanceTimersByTime(5000)
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it('sin foco no sondea y al volver el foco refresca una vez', async () => {
    const { appStore, startPolling } = await load()
    appStore.setWindowFocused(true)
    const fn = vi.fn()
    const stop = startPolling(fn, 1000)
    appStore.setWindowFocused(false)
    vi.advanceTimersByTime(10_000)
    expect(fn).toHaveBeenCalledTimes(1)
    appStore.setWindowFocused(true)
    expect(fn).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledTimes(3)
    stop()
  })
})
