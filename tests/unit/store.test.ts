import { beforeEach, describe, expect, it, vi } from 'vitest'

// El store de la interfaz habla con window.termia. Aquí se reemplaza por uno
// falso y se carga un módulo nuevo en cada prueba, para no arrastrar estado.

function fakeTermia() {
  let next = 0
  return {
    pty: {
      spawn: vi.fn(async () => ({ id: `id-${++next}`, shellName: 'zsh' })),
      write: vi.fn(),
      kill: vi.fn(),
      resize: vi.fn(),
      ack: vi.fn(),
      foregroundProcess: vi.fn(async () => 'zsh'),
      onData: vi.fn(),
      onExit: vi.fn()
    },
    app: { closeWindow: vi.fn(), setBusyCount: vi.fn() },
    projects: { resolve: vi.fn(async (cwd: string) => ({ root: cwd, name: 'x', inRepo: false })) },
    routes: { touchRecent: vi.fn(async () => ({ favorites: [], recents: [] })) }
  }
}

let termia: ReturnType<typeof fakeTermia>

async function loadStore() {
  vi.resetModules()
  termia = fakeTermia()
  ;(globalThis as unknown as { window: unknown }).window = { termia }
  return (await import('../../src/renderer/src/state/store')).appStore
}

beforeEach(() => {
  vi.useRealTimers()
})

describe('appStore', () => {
  it('si la consola no arranca, guarda el error y no cierra la ventana', async () => {
    const store = await loadStore()
    termia.pty.spawn.mockRejectedValueOnce(new Error('posix_spawnp failed'))
    await store.addConsole()
    expect(store.getState().spawnError).toContain('posix_spawnp failed')
    expect(store.getState().consoles).toHaveLength(0)
    expect(termia.app.closeWindow).not.toHaveBeenCalled()
  })

  it('un arranque exitoso borra el error anterior', async () => {
    const store = await loadStore()
    termia.pty.spawn.mockRejectedValueOnce(new Error('falla'))
    await store.addConsole()
    await store.addConsole()
    expect(store.getState().spawnError).toBeNull()
    expect(store.getState().consoles).toHaveLength(1)
  })

  it('una shell que sale con 0 cierra su pestaña', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.handleExit('id-1', 0)
    expect(store.getState().consoles).toHaveLength(0)
    expect(termia.app.closeWindow).toHaveBeenCalled()
  })

  it('una shell que sale con error deja la pestaña marcada', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.handleExit('id-1', 3)
    expect(store.getState().consoles).toHaveLength(1)
    expect(store.getState().consoles[0]).toMatchObject({ phase: 'exited', lastExitCode: 3 })
    expect(termia.app.closeWindow).not.toHaveBeenCalled()
  })

  it('después de escribir un cd, un segundo clic abre otra consola', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.openRoute('/a', false)
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', "cd -- '/a'\r")
    store.openRoute('/b', false)
    expect(termia.pty.write).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(termia.pty.spawn).toHaveBeenCalledTimes(2))
    expect(termia.pty.spawn).toHaveBeenLastCalledWith({ cols: 80, rows: 24, cwd: '/b' })
  })
})
