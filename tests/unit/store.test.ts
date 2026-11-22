import type { GitInfo } from '../../src/shared/git'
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
    app: { closeWindow: vi.fn(), setBusyCount: vi.fn(), notifyClaude: vi.fn(), setAttentionCount: vi.fn() },
    projects: { resolve: vi.fn(async (cwd: string) => ({ root: cwd, name: 'x', inRepo: false })) },
    git: { status: vi.fn(async (_cwd: string): Promise<GitInfo | null> => null) },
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

describe('avisos de Claude Code', () => {
  const blocked = { type: 'claudeStatus' as const, status: { state: 'blocked' as const, kind: 'permission' as const, msg: 'Bash(npm test)' } }
  const done = { type: 'claudeStatus' as const, status: { state: 'done' as const, msg: 'Listo' } }
  const claudeOf = (store: Awaited<ReturnType<typeof loadStore>>, id: string) =>
    store.getState().consoles.find((c) => c.id === id)?.claude

  it('un blocked en una consola que no está a la vista avisa y suma al Dock', async () => {
    const store = await loadStore()
    await store.addConsole()
    await store.addConsole()
    store.activate('id-2')
    store.setWindowFocused(true)
    store.dispatch('id-1', blocked)
    expect(termia.app.notifyClaude).toHaveBeenCalledWith(
      expect.objectContaining({ consoleId: 'id-1', alert: 'blocked', body: 'Pide permiso: Bash(npm test)' })
    )
    expect(termia.app.setAttentionCount).toHaveBeenLastCalledWith(1)
  })

  it('en la consola a la vista no avisa y el done nace visto', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.setWindowFocused(true)
    store.dispatch('id-1', done)
    expect(termia.app.notifyClaude).not.toHaveBeenCalled()
    expect(claudeOf(store, 'id-1')?.seen).toBe(true)
    expect(termia.app.setAttentionCount).not.toHaveBeenCalledWith(1)
  })

  it('al recuperar el foco, el done de la consola activa queda visto y el Dock baja', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.setWindowFocused(false)
    store.dispatch('id-1', done)
    expect(termia.app.notifyClaude).toHaveBeenCalledTimes(1)
    expect(termia.app.setAttentionCount).toHaveBeenLastCalledWith(1)
    store.setWindowFocused(true)
    expect(claudeOf(store, 'id-1')?.seen).toBe(true)
    expect(termia.app.setAttentionCount).toHaveBeenLastCalledWith(0)
  })

  it('al arrancar, toma el foco real de la ventana aunque el evento ya haya pasado', async () => {
    const store = await loadStore()
    ;(globalThis as unknown as { document: unknown }).document = { hasFocus: () => true, visibilityState: 'visible' }
    try {
      store.syncWindowFocus()
      expect(store.getState().windowFocused).toBe(true)
    } finally {
      delete (globalThis as unknown as { document?: unknown }).document
    }
  })

  it('activar la consola marca visto su done', async () => {
    const store = await loadStore()
    await store.addConsole()
    await store.addConsole()
    store.activate('id-2')
    store.setWindowFocused(true)
    store.dispatch('id-1', done)
    store.activate('id-1')
    expect(claudeOf(store, 'id-1')?.seen).toBe(true)
    expect(termia.app.setAttentionCount).toHaveBeenLastCalledWith(0)
  })
  describe('git', () => {
    const info: GitInfo = {
      root: '/r', branch: 'main', commit: 'abc1234', upstream: null, ahead: 0, behind: 0,
      staged: 0, unstaged: 1, untracked: 0, conflicts: 0, operation: null, step: null, partial: false
    }

    it('al resolver un proyecto en un repo consulta git y guarda el resultado', async () => {
      const store = await loadStore()
      termia.projects.resolve.mockResolvedValueOnce({ root: '/r', name: 'r', inRepo: true })
      termia.git.status.mockResolvedValue(info)
      await store.addConsole()
      store.dispatch('id-1', { type: 'cwd', cwd: '/r' })
      await vi.waitFor(() => expect(store.getState().consoles[0]?.git).toEqual(info))
      expect(termia.git.status).toHaveBeenCalledWith('/r')
    })

    it('fuera de un repo no consulta git', async () => {
      const store = await loadStore()
      await store.addConsole()
      store.dispatch('id-1', { type: 'cwd', cwd: '/x' })
      await vi.waitFor(() => expect(store.getState().consoles[0]?.project).not.toBeNull())
      expect(termia.git.status).not.toHaveBeenCalled()
    })

    it('si ya hay una consulta en curso para la consola, no lanza otra', async () => {
      const store = await loadStore()
      termia.projects.resolve.mockResolvedValueOnce({ root: '/r', name: 'r', inRepo: true })
      let finish: (v: GitInfo) => void = () => {}
      termia.git.status.mockReturnValue(new Promise<GitInfo | null>((r) => (finish = r)))
      await store.addConsole()
      store.dispatch('id-1', { type: 'cwd', cwd: '/r' })
      await vi.waitFor(() => expect(termia.git.status).toHaveBeenCalledTimes(1))
      void store.refreshGit('id-1')
      store.dispatch('id-1', { type: 'promptStart' })
      expect(termia.git.status).toHaveBeenCalledTimes(1)
      finish(info)
      await vi.waitFor(() => expect(store.getState().consoles[0]?.git).toEqual(info))
      await store.refreshGit('id-1')
      expect(termia.git.status).toHaveBeenCalledTimes(2)
    })
  })
})
