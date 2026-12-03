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
    app: {
      closeWindow: vi.fn(),
      setBusyCount: vi.fn(),
      setDirtyCount: vi.fn(),
      notifyClaude: vi.fn(),
      setAttentionCount: vi.fn()
    },
    explain: {
      start: vi.fn(async (_r: unknown) => 'req-1'),
      cancel: vi.fn(),
      onEvent: vi.fn((cb: (e: unknown) => void) => {
        explainListener = cb
        return () => {}
      })
    },
    projects: { resolve: vi.fn(async (cwd: string) => ({ root: cwd, name: 'x', inRepo: false })) },
    git: { status: vi.fn(async (_cwd: string): Promise<GitInfo | null> => null) },
    routes: { touchRecent: vi.fn(async () => ({ favorites: [], recents: [], colors: {} })) },
    layout: { get: vi.fn(async () => null), report: vi.fn() },
    gitlab: {
      jobLog: vi.fn(async (_p: number, _j: number) => 'línea 1\nlínea 2'),
      explainJob: vi.fn(async (_p: number, _j: number) => 'req-job')
    },
    config: { renderer: 'dom', home: '/home/u' }
  }
}

let termia: ReturnType<typeof fakeTermia>
let explainListener: ((e: unknown) => void) | null = null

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

  it('una shell que sale con 0 en la última pestaña cierra la ventana', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.handleExit('id-1', 0)
    expect(store.getState().consoles).toHaveLength(0)
    expect(termia.app.closeWindow).toHaveBeenCalledTimes(1)
    expect(termia.pty.spawn).toHaveBeenCalledTimes(1)
  })

  it('cerrar a mano la última consola cierra la ventana', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.closeConsole('id-1')
    expect(termia.app.closeWindow).toHaveBeenCalledTimes(1)
    expect(termia.pty.spawn).toHaveBeenCalledTimes(1)
  })

  it('con dos consolas, cerrar una no cierra la ventana', async () => {
    const store = await loadStore()
    await store.addConsole()
    await store.addConsole()
    store.closeConsole('id-1')
    expect(store.getState().consoles.map((c) => c.id)).toEqual(['id-2'])
    expect(termia.app.closeWindow).not.toHaveBeenCalled()
  })

  it('una shell que sale con error deja la pestaña marcada', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.handleExit('id-1', 3)
    expect(store.getState().consoles).toHaveLength(1)
    expect(store.getState().consoles[0]).toMatchObject({ phase: 'exited', lastExitCode: 3 })
    expect(termia.app.closeWindow).not.toHaveBeenCalled()
  })

  it('abrir una ruta sin pedir «esta consola» abre una consola nueva aunque la activa esté libre', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.openRoute('/a', false)
    expect(termia.pty.write).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(termia.pty.spawn).toHaveBeenCalledTimes(2))
    expect(termia.pty.spawn).toHaveBeenLastCalledWith({ cols: 80, rows: 24, cwd: '/a' })
  })

  it('después de escribir un cd, un segundo clic abre otra consola', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.openRoute('/a', true)
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', "cd -- '/a'\r")
    store.openRoute('/b', true)
    expect(termia.pty.write).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(termia.pty.spawn).toHaveBeenCalledTimes(2))
    expect(termia.pty.spawn).toHaveBeenLastCalledWith({ cols: 80, rows: 24, cwd: '/b' })
  })
})

describe('retomar una sesión', () => {
  const ID = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
  const session = (over: Record<string, unknown> = {}) => ({ id: ID, title: 't', cwd: '/proj', branch: null, updatedAt: 1, ...over })

  it('un id que no es UUID no abre nada', async () => {
    const store = await loadStore()
    await store.resumeSession(session({ id: 'no-uuid' }))
    expect(termia.pty.spawn).not.toHaveBeenCalled()
  })

  it('rechaza ids con saltos de línea o comandos pegados y acepta mayúsculas', async () => {
    const { isSessionId } = await import('../../src/shared/sessions')
    expect(isSessionId(`${ID}\n`)).toBe(false)
    expect(isSessionId(`${ID}; rm -rf ~`)).toBe(false)
    expect(isSessionId(ID.toUpperCase())).toBe(true)
  })

  it('abre la consola en la carpeta y escribe el comando solo en el primer prompt', async () => {
    const store = await loadStore()
    await store.resumeSession(session())
    expect(termia.pty.spawn).toHaveBeenCalledWith({ cols: 80, rows: 24, cwd: '/proj' })
    expect(termia.pty.write).not.toHaveBeenCalled()
    store.dispatch('id-1', { type: 'promptStart' })
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', `claude --resume ${ID}\r`)
    store.dispatch('id-1', { type: 'promptStart' })
    expect(termia.pty.write).toHaveBeenCalledTimes(1)
  })

  it('sin carpeta en la sesión usa la raíz del proyecto activo', async () => {
    const store = await loadStore()
    await store.addConsole('/raiz')
    store.dispatch('id-1', { type: 'project', project: { root: '/raiz', name: 'raiz', inRepo: false } })
    await store.resumeSession(session({ cwd: null }))
    expect(termia.pty.spawn).toHaveBeenLastCalledWith({ cols: 80, rows: 24, cwd: '/raiz' })
  })
})

describe('unloadSecrets', () => {
  const secrets = { type: 'secrets' as const, secrets: [{ variable: 'DEMO_TOKEN', name: 'demo' }] }
  const consoleOf = (store: Awaited<ReturnType<typeof loadStore>>, id: string) =>
    store.getState().consoles.find((c) => c.id === id)

  it('en el prompt y con la línea vacía escribe el comando fijo en esa consola y cuenta como escrito', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-1', secrets)
    store.unloadSecrets('id-1')
    expect(termia.pty.write).toHaveBeenCalledTimes(1)
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', 'termia-secreto descargar\r')
    expect(consoleOf(store, 'id-1')?.typedSincePrompt).toBe(true)
  })

  it('escribe en la consola pedida aunque no sea la activa', async () => {
    const store = await loadStore()
    await store.addConsole()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-1', secrets)
    store.activate('id-2')
    store.unloadSecrets('id-1')
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', 'termia-secreto descargar\r')
  })

  it('sin secretos cargados no escribe nada', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.unloadSecrets('id-1')
    expect(termia.pty.write).not.toHaveBeenCalled()
  })

  it('con un comando en curso no escribe nada', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-1', secrets)
    store.dispatch('id-1', { type: 'commandStart', at: 1 })
    store.unloadSecrets('id-1')
    expect(termia.pty.write).not.toHaveBeenCalled()
  })

  it('con algo ya escrito en la línea no escribe nada', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-1', secrets)
    store.dispatch('id-1', { type: 'userInput' })
    store.unloadSecrets('id-1')
    expect(termia.pty.write).not.toHaveBeenCalled()
  })

  it('con una consola que no existe no hace nada', async () => {
    const store = await loadStore()
    store.unloadSecrets('no-existe')
    expect(termia.pty.write).not.toHaveBeenCalled()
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

  it('con la ventana minimizada (visibilityState hidden) avisa aunque la ventana conserve el foco', async () => {
    const store = await loadStore()
    await store.addConsole()
    const doc = { hasFocus: () => true, visibilityState: 'visible' }
    ;(globalThis as unknown as { document: unknown }).document = doc
    try {
      store.syncWindowFocus()
      expect(store.getState().windowFocused).toBe(true)
      // Se minimiza: el documento deja de estar visible, pero hasFocus() sigue en true.
      doc.visibilityState = 'hidden'
      store.syncWindowFocus()
      expect(store.getState().windowFocused).toBe(false)
      store.dispatch('id-1', done)
      expect(termia.app.notifyClaude).toHaveBeenCalledWith(expect.objectContaining({ consoleId: 'id-1', alert: 'done' }))
      expect(termia.app.setAttentionCount).toHaveBeenLastCalledWith(1)
      // Se restaura: vuelve a estar a la vista y el done queda visto.
      doc.visibilityState = 'visible'
      store.syncWindowFocus()
      expect(claudeOf(store, 'id-1')?.seen).toBe(true)
      expect(termia.app.setAttentionCount).toHaveBeenLastCalledWith(0)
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
      expect(termia.git.status).toHaveBeenCalledWith('/r', { fresh: true })
    })

    it('fuera de un repo no consulta git', async () => {
      const store = await loadStore()
      await store.addConsole()
      store.dispatch('id-1', { type: 'cwd', cwd: '/x' })
      await vi.waitFor(() => expect(store.getState().consoles[0]?.project).not.toBeNull())
      expect(termia.git.status).not.toHaveBeenCalled()
    })

    it('un refresco durante una consulta en curso corre exactamente una consulta más, fresca', async () => {
      const store = await loadStore()
      termia.projects.resolve.mockResolvedValueOnce({ root: '/r', name: 'r', inRepo: true })
      let finish: (v: GitInfo) => void = () => {}
      termia.git.status.mockReturnValueOnce(new Promise<GitInfo | null>((r) => (finish = r)))
      termia.git.status.mockResolvedValue(info)
      await store.addConsole()
      store.dispatch('id-1', { type: 'cwd', cwd: '/r' })
      await vi.waitFor(() => expect(termia.git.status).toHaveBeenCalledTimes(1))
      void store.refreshGit('id-1', { fresh: true })
      void store.refreshGit('id-1')
      finish(info)
      await vi.waitFor(() => expect(termia.git.status).toHaveBeenCalledTimes(2))
      await new Promise((r) => setTimeout(r, 20))
      expect(termia.git.status).toHaveBeenCalledTimes(2)
      expect(termia.git.status).toHaveBeenLastCalledWith('/r', { fresh: true })
    })

    it('con un editor activo no se consulta git de la consola oculta, ni cada 5 s ni al recuperar el foco', async () => {
      const store = await loadStore()
      const { startGitPolling } = await import('../../src/renderer/src/state/gitPolling')
      termia.projects.resolve.mockResolvedValue({ root: '/r', name: 'r', inRepo: true })
      termia.git.status.mockResolvedValue(info)
      await store.addConsole()
      store.dispatch('id-1', { type: 'cwd', cwd: '/r' })
      await vi.waitFor(() => expect(store.getState().consoles[0]?.git).toEqual(info))
      store.setWindowFocused(true)
      vi.useFakeTimers()
      startGitPolling()
      // Con la consola a la vista, el sondeo consulta.
      termia.git.status.mockClear()
      await vi.advanceTimersByTimeAsync(5000)
      expect(termia.git.status).toHaveBeenCalledTimes(1)

      termia.git.status.mockClear()
      store.openFile('/r', 'a.ts')
      await vi.advanceTimersByTimeAsync(15_000)
      store.setWindowFocused(false)
      store.setWindowFocused(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(termia.git.status).not.toHaveBeenCalled()

      // Al volver a la consola, se consulta enseguida y el sondeo sigue.
      store.activate('id-1')
      await vi.advanceTimersByTimeAsync(0)
      expect(termia.git.status).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(5000)
      expect(termia.git.status).toHaveBeenCalledTimes(2)
    })
  })
})

describe('Explicar el último error', () => {
  async function failedConsole() {
    const store = await loadStore()
    const out = await import('../../src/renderer/src/terminal/commandOutput')
    await store.addConsole()
    store.dispatch('id-1', { type: 'cwd', cwd: '/tmp/p' })
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-1', { type: 'commandLine', commandLine: 'ls /no/existe' })
    store.dispatch('id-1', { type: 'commandStart', at: 1 })
    out.setLastOutput('id-1', 'ls: /no/existe: No such file or directory')
    store.dispatch('id-1', { type: 'commandEnd', exitCode: 1, at: 5 })
    store.dispatch('id-1', { type: 'promptStart' })
    return { store, out }
  }

  it('explainLast manda el comando, el código, la carpeta y la salida', async () => {
    const { store } = await failedConsole()
    const p = store.explainLast('id-1')
    expect(store.getState().explain).toMatchObject({ consoleId: 'id-1', status: 'running' })
    await p
    expect(termia.explain.start).toHaveBeenCalledWith({
      commandLine: 'ls /no/existe',
      exitCode: 1,
      cwd: '/tmp/p',
      output: 'ls: /no/existe: No such file or directory'
    })
    expect(store.getState().explain).toMatchObject({ requestId: 'req-1', status: 'running' })
  })

  it('sin salida guardada manda una cadena vacía', async () => {
    const { store, out } = await failedConsole()
    out.setLastOutput('id-1', null)
    await store.explainLast('id-1')
    expect(termia.explain.start).toHaveBeenCalledWith(expect.objectContaining({ output: '' }))
  })

  it('no hace nada si el último comando salió bien', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-1', { type: 'commandStart', at: 1 })
    store.dispatch('id-1', { type: 'commandEnd', exitCode: 0, at: 2 })
    store.dispatch('id-1', { type: 'promptStart' })
    await store.explainLast('id-1')
    expect(termia.explain.start).not.toHaveBeenCalled()
    expect(store.getState().explain).toBeNull()
  })

  it('un evento done con su requestId pasa a done; el de otro id se ignora', async () => {
    const { store } = await failedConsole()
    await store.explainLast('id-1')
    explainListener?.({ requestId: 'otro', kind: 'done', text: 'ajeno' })
    expect(store.getState().explain?.status).toBe('running')
    explainListener?.({ requestId: 'req-1', kind: 'done', text: 'Falta el archivo' })
    expect(store.getState().explain).toMatchObject({ status: 'done', text: 'Falta el archivo' })
  })

  it('un evento error deja el mensaje', async () => {
    const { store } = await failedConsole()
    await store.explainLast('id-1')
    explainListener?.({ requestId: 'req-1', kind: 'error', message: 'No encontré «claude» en el PATH' })
    expect(store.getState().explain).toMatchObject({ status: 'error', text: 'No encontré «claude» en el PATH' })
  })

  it('un evento que llega antes que la respuesta de start no se pierde', async () => {
    const { store } = await failedConsole()
    termia.explain.start.mockImplementationOnce(async () => {
      explainListener?.({ requestId: 'req-9', kind: 'done', text: 'rápido' })
      return 'req-9'
    })
    await store.explainLast('id-1')
    expect(store.getState().explain).toMatchObject({ status: 'done', text: 'rápido' })
  })

  it('closeExplain cancela si sigue en curso, y no si ya terminó', async () => {
    const { store } = await failedConsole()
    await store.explainLast('id-1')
    store.closeExplain()
    expect(termia.explain.cancel).toHaveBeenCalledWith('req-1')
    expect(store.getState().explain).toBeNull()

    await store.explainLast('id-1')
    explainListener?.({ requestId: 'req-1', kind: 'done', text: 'x' })
    store.closeExplain()
    expect(termia.explain.cancel).toHaveBeenCalledTimes(1)
  })

  it('cerrar el panel mientras start no responde cancela la petición cuando llega', async () => {
    const { store } = await failedConsole()
    const p = store.explainLast('id-1')
    store.closeExplain()
    await p
    expect(termia.explain.cancel).toHaveBeenCalledWith('req-1')
    expect(store.getState().explain).toBeNull()
  })

  it('una explicación nueva cancela la que seguía en curso', async () => {
    const { store } = await failedConsole()
    await store.explainLast('id-1')
    termia.explain.start.mockResolvedValueOnce('req-2')
    await store.explainLast('id-1')
    expect(termia.explain.cancel).toHaveBeenCalledTimes(1)
    expect(termia.explain.cancel).toHaveBeenCalledWith('req-1')
    expect(store.getState().explain).toMatchObject({ requestId: 'req-2', status: 'running' })
  })

  it('cancelExplain cancela y deja el panel con el aviso', async () => {
    const { store } = await failedConsole()
    await store.explainLast('id-1')
    store.cancelExplain()
    expect(termia.explain.cancel).toHaveBeenCalledWith('req-1')
    expect(store.getState().explain).toMatchObject({ status: 'error', text: 'Cancelado.' })
  })

  it('si start falla, el panel muestra el error', async () => {
    const { store } = await failedConsole()
    termia.explain.start.mockRejectedValueOnce(new Error('petición inválida'))
    await store.explainLast('id-1')
    expect(store.getState().explain).toMatchObject({ status: 'error' })
  })

  it('al cerrar la consola se descarta su salida y se cierra su panel', async () => {
    const { store, out } = await failedConsole()
    await store.explainLast('id-1')
    store.removeConsole('id-1')
    expect(out.getLastOutput('id-1')).toBeNull()
    expect(store.getState().explain).toBeNull()
    expect(termia.explain.cancel).toHaveBeenCalledWith('req-1')
  })

  it('showView cambia de vista, la oculta al repetir y la vuelve a mostrar', async () => {
    const store = await loadStore()
    expect(store.getState()).toMatchObject({ sidebarVisible: true, sidebarView: 'routes' })
    store.showView('ports')
    expect(store.getState()).toMatchObject({ sidebarVisible: true, sidebarView: 'ports' })
    store.showView('ports')
    expect(store.getState().sidebarVisible).toBe(false)
    store.showView('ports')
    expect(store.getState()).toMatchObject({ sidebarVisible: true, sidebarView: 'ports' })
  })

  it('con la barra oculta, showView muestra la vista pedida', async () => {
    const store = await loadStore()
    store.toggleSidebar()
    store.showView('routes')
    expect(store.getState()).toMatchObject({ sidebarVisible: true, sidebarView: 'routes' })
  })

  it('toggleSidebar conserva la vista', async () => {
    const store = await loadStore()
    store.showView('consoles')
    store.toggleSidebar()
    expect(store.getState().sidebarVisible).toBe(false)
    store.toggleSidebar()
    expect(store.getState()).toMatchObject({ sidebarVisible: true, sidebarView: 'consoles' })
  })
})

describe('pestañas de consola y de editor', () => {
  const done = { type: 'claudeStatus' as const, status: { state: 'done' as const, msg: 'Listo' } }
  type Store = Awaited<ReturnType<typeof loadStore>>
  const order = (store: Store) => store.getState().tabOrder.map((t) => (t.kind === 'settings' ? t.kind : `${t.kind}:${t.id}`))
  // La pestaña activa: el editor, si hay uno activo; si no, la consola.
  const active = (store: Store) => {
    const s = store.getState()
    return s.activeEditorId !== null ? `editor:${s.activeEditorId}` : `console:${s.activeId}`
  }

  // Dos consolas y, con la primera activa, un editor entre ambas: [id-1, editor, id-2].
  async function mixedTabs() {
    const store = await loadStore()
    await store.addConsole()
    await store.addConsole()
    store.activate('id-1')
    const ed = store.openFile('/p', 'src/a.ts')
    return { store, ed }
  }

  it('openFile agrega la pestaña a la derecha de la activa en tabOrder y la activa', async () => {
    const { store, ed } = await mixedTabs()
    expect(order(store)).toEqual(['console:id-1', `editor:${ed}`, 'console:id-2'])
    expect(store.getState().activeEditorId).toBe(ed)
    // activeId sigue siendo la última consola activa.
    expect(store.getState().activeId).toBe('id-1')
    expect(store.getState().editors).toEqual([{ id: ed, root: '/p', rel: 'src/a.ts', dirty: false }])
    // Con el editor activo, el siguiente archivo va a su derecha.
    const ed2 = store.openFile('/p', 'b.ts')
    expect(order(store)).toEqual(['console:id-1', `editor:${ed}`, `editor:${ed2}`, 'console:id-2'])
    expect(active(store)).toBe(`editor:${ed2}`)
  })

  it('abrir otra vez el mismo archivo no duplica: activa su pestaña', async () => {
    const { store, ed } = await mixedTabs()
    store.activate('id-2')
    expect(store.getState().activeEditorId).toBeNull()
    expect(store.openFile('/p', 'src/a.ts')).toBe(ed)
    expect(store.getState().editors).toHaveLength(1)
    expect(order(store)).toEqual(['console:id-1', `editor:${ed}`, 'console:id-2'])
    expect(active(store)).toBe(`editor:${ed}`)
    // El mismo nombre en otro proyecto es otro archivo.
    expect(store.openFile('/otro', 'src/a.ts')).not.toBe(ed)
    expect(store.getState().editors).toHaveLength(2)
  })

  it('openFile con una posición la deja pedida para el editor, también si ya estaba abierto', async () => {
    const { store, ed } = await mixedTabs()
    expect(store.getState().editorReveal).toBeNull()
    store.openFile('/p', 'src/a.ts', { line: 3, from: 4, to: 7 })
    const first = store.getState().editorReveal
    expect(first).toMatchObject({ id: ed, at: { line: 3, from: 4, to: 7 } })
    store.openFile('/p', 'src/a.ts', { line: 3, from: 4, to: 7 })
    // Un pedido repetido es otro pedido: el editor vuelve a mostrar la coincidencia.
    expect(store.getState().editorReveal?.seq).toBeGreaterThan(first?.seq ?? Infinity)
    store.closeEditor(ed)
    expect(store.getState().editorReveal).toBeNull()
  })

  it('activateTabAt recorre el orden mixto', async () => {
    const { store, ed } = await mixedTabs()
    store.activateTabAt(2)
    expect(active(store)).toBe('console:id-2')
    store.activateTabAt(1)
    expect(active(store)).toBe(`editor:${ed}`)
    expect(store.getState().activeId).toBe('id-2')
    store.activateTabAt(0)
    expect(active(store)).toBe('console:id-1')
    // Una posición sin pestaña no cambia nada.
    store.activateTabAt(8)
    expect(active(store)).toBe('console:id-1')
  })

  it('cycleTab recorre las pestañas en su orden y da la vuelta', async () => {
    const { store, ed } = await mixedTabs()
    store.activate('id-1')
    store.cycleTab(-1)
    expect(active(store)).toBe('console:id-2')
    store.cycleTab(-1)
    expect(active(store)).toBe(`editor:${ed}`)
    store.cycleTab(1)
    expect(active(store)).toBe('console:id-2')
    store.cycleTab(1)
    expect(active(store)).toBe('console:id-1')
  })

  it('con un editor activo, una consola que termina su Claude cuenta como no vista', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.setWindowFocused(true)
    store.openFile('/p', 'a.ts')
    store.dispatch('id-1', done)
    expect(termia.app.notifyClaude).toHaveBeenCalledWith(expect.objectContaining({ consoleId: 'id-1', alert: 'done' }))
    expect(store.getState().consoles[0]?.claude?.seen).toBe(false)
    expect(termia.app.setAttentionCount).toHaveBeenLastCalledWith(1)
    // Al volver a la consola, queda visto.
    store.activate('id-1')
    expect(store.getState().consoles[0]?.claude?.seen).toBe(true)
    expect(termia.app.setAttentionCount).toHaveBeenLastCalledWith(0)
  })

  it('cerrar la consola activa con un editor a la derecha activa la vecina según tabOrder', async () => {
    const { store, ed } = await mixedTabs()
    store.activate('id-1')
    store.closeConsole('id-1')
    expect(termia.pty.kill).toHaveBeenCalledWith('id-1')
    expect(order(store)).toEqual([`editor:${ed}`, 'console:id-2'])
    expect(active(store)).toBe(`editor:${ed}`)
    // La última consola activa pasa a ser la que queda.
    expect(store.getState().activeId).toBe('id-2')
  })

  it('cerrar la última consola de la tira con un editor a su izquierda activa ese editor', async () => {
    const { store, ed } = await mixedTabs()
    // [id-1, editor, id-2]: se cierra id-2, la de más a la derecha.
    store.activate('id-2')
    store.closeConsole('id-2')
    expect(order(store)).toEqual(['console:id-1', `editor:${ed}`])
    expect(active(store)).toBe(`editor:${ed}`)
    // La última consola activa pasa a ser la que queda.
    expect(store.getState().activeId).toBe('id-1')

    // Y si era la única consola: queda el editor solo, sin consola activa, y la ventana sigue.
    store.activate('id-1')
    store.closeConsole('id-1')
    expect(order(store)).toEqual([`editor:${ed}`])
    expect(active(store)).toBe(`editor:${ed}`)
    expect(store.getState().activeId).toBeNull()
    expect(termia.app.closeWindow).not.toHaveBeenCalled()
  })

  it('cerrar el editor activo activa la vecina según tabOrder', async () => {
    const { store, ed } = await mixedTabs()
    store.closeEditor(ed)
    expect(order(store)).toEqual(['console:id-1', 'console:id-2'])
    expect(active(store)).toBe('console:id-2')
  })

  it('cerrar el editor activo pide git fresco de la consola que pasa a verse', async () => {
    const { store, ed } = await mixedTabs()
    termia.projects.resolve.mockResolvedValue({ root: '/r', name: 'r', inRepo: true })
    store.dispatch('id-2', { type: 'cwd', cwd: '/r' })
    await vi.waitFor(() => expect(store.getState().consoles[1]?.project?.inRepo).toBe(true))
    await vi.waitFor(() => expect(termia.git.status).toHaveBeenCalled())
    termia.git.status.mockClear()
    store.closeEditor(ed)
    expect(active(store)).toBe('console:id-2')
    await vi.waitFor(() => expect(termia.git.status).toHaveBeenCalledWith('/r', { fresh: true }))
    expect(termia.git.status).toHaveBeenCalledTimes(1)
  })

  it('requestCloseEditor de un editor sucio no lo cierra y deja la confirmación', async () => {
    const { store, ed } = await mixedTabs()
    store.setEditorDirty(ed, true)
    store.requestCloseEditor(ed)
    expect(store.getState().editors).toHaveLength(1)
    expect(store.getState().confirmCloseEditorId).toBe(ed)
    store.cancelCloseEditor()
    expect(store.getState().confirmCloseEditorId).toBeNull()
    expect(store.getState().editors).toHaveLength(1)
    // Uno limpio se cierra sin preguntar.
    store.setEditorDirty(ed, false)
    store.requestCloseEditor(ed)
    expect(store.getState().editors).toHaveLength(0)
    expect(store.getState().confirmCloseEditorId).toBeNull()
  })

  it('setDirtyCount se informa al proceso principal cuando cambia', async () => {
    const store = await loadStore()
    await store.addConsole()
    const a = store.openFile('/p', 'a.ts')
    const b = store.openFile('/p', 'b.ts')
    expect(termia.app.setDirtyCount).not.toHaveBeenCalled()
    store.setEditorDirty(a, true)
    store.setEditorDirty(a, true)
    store.setEditorDirty(b, true)
    store.closeEditor(a)
    store.setEditorDirty(b, false)
    expect(termia.app.setDirtyCount.mock.calls).toEqual([[1], [2], [1], [0]])
  })

  it('cerrar la última consola con un editor abierto deja TermIA con el editor; cerrar ese editor cierra la ventana', async () => {
    const store = await loadStore()
    await store.addConsole()
    const ed = store.openFile('/p', 'a.ts')
    store.closeConsole('id-1')
    expect(store.getState().activeId).toBeNull()
    expect(active(store)).toBe(`editor:${ed}`)
    expect(termia.app.closeWindow).not.toHaveBeenCalled()
    store.closeEditor(ed)
    expect(order(store)).toEqual([])
    expect(termia.app.closeWindow).toHaveBeenCalledTimes(1)
    expect(termia.pty.spawn).toHaveBeenCalledTimes(1)
  })

  it('una consola nueva va al final de tabOrder y queda activa', async () => {
    const { store, ed } = await mixedTabs()
    await store.addConsole()
    expect(order(store)).toEqual(['console:id-1', `editor:${ed}`, 'console:id-2', 'console:id-3'])
    expect(active(store)).toBe('console:id-3')
  })

  it('panelRoot: la raíz del proyecto de la consola, su carpeta o la raíz del editor', async () => {
    const store = await loadStore()
    expect(store.panelRoot()).toBeNull()
    await store.addConsole()
    // La consola todavía no informó su carpeta.
    expect(store.panelRoot()).toBeNull()
    termia.projects.resolve.mockResolvedValueOnce({ root: '/r', name: 'r', inRepo: false })
    store.dispatch('id-1', { type: 'cwd', cwd: '/r/sub' })
    expect(store.panelRoot()).toBe('/r/sub')
    await vi.waitFor(() => expect(store.panelRoot()).toBe('/r'))
    store.openFile('/otro', 'a.ts')
    expect(store.panelRoot()).toBe('/otro')
    store.activate('id-1')
    expect(store.panelRoot()).toBe('/r')
  })

  it('toggleToolsPanel muestra y oculta el panel; showToolsView lo abre en esa vista', async () => {
    const store = await loadStore()
    expect(store.getState().toolsPanel).toEqual({ visible: false, view: 'explorer' })
    store.toggleToolsPanel()
    expect(store.getState().toolsPanel).toEqual({ visible: true, view: 'explorer' })
    store.showToolsView('search')
    expect(store.getState().toolsPanel).toEqual({ visible: true, view: 'search' })
    // Pedir la vista que ya se ve no oculta el panel: ⇧⌘F siempre lo deja abierto.
    store.showToolsView('search')
    expect(store.getState().toolsPanel).toEqual({ visible: true, view: 'search' })
    store.toggleToolsPanel()
    expect(store.getState().toolsPanel).toEqual({ visible: false, view: 'search' })
  })

  it('saveEditor le pide guardar a quien sabe hacerlo, solo para un editor abierto', async () => {
    const store = await loadStore()
    await store.addConsole()
    const ed = store.openFile('/p', 'a.ts')
    expect(await store.saveEditor(ed)).toBe(false)
    const saver = vi.fn(async (_id: string) => true)
    store.setEditorSaver(saver)
    expect(await store.saveEditor(ed)).toBe(true)
    expect(saver).toHaveBeenCalledWith(ed)
    expect(await store.saveEditor('no-existe')).toBe(false)
    expect(saver).toHaveBeenCalledTimes(1)
  })

  it('saveEditor no deja escapar el fallo de quien guarda: devuelve false', async () => {
    const store = await loadStore()
    await store.addConsole()
    const ed = store.openFile('/p', 'a.ts')
    store.setEditorSaver(async () => {
      throw new Error('IPC caído')
    })
    await expect(store.saveEditor(ed)).resolves.toBe(false)
  })

  it('con un editor activo, descargar secretos no le da el foco a la consola oculta', async () => {
    const store = await loadStore()
    const registry = await import('../../src/renderer/src/terminal/registry')
    await store.addConsole()
    const focus = vi.fn()
    registry.attachTerminal('id-1', { focus } as unknown as Parameters<typeof registry.attachTerminal>[1], () => {})
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-1', { type: 'secrets', secrets: [{ variable: 'DEMO_TOKEN', name: 'demo' }] })
    store.openFile('/p', 'a.ts')
    store.unloadSecrets('id-1')
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', 'termia-secreto descargar\r')
    expect(focus).not.toHaveBeenCalled()
  })

  it('con un editor activo, abrir una ruta hace cd en la última consola y la muestra', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.openFile('/p', 'a.ts')
    store.openRoute('/a', true)
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', "cd -- '/a'\r")
    expect(store.getState().activeEditorId).toBeNull()
    expect(store.getState().activeId).toBe('id-1')
  })
})

describe('escribir una ruta en la consola', () => {
  it('la pega citada y sin Enter en la última consola activa, que pasa a verse con el foco', async () => {
    const store = await loadStore()
    const registry = await import('../../src/renderer/src/terminal/registry')
    await store.addConsole()
    const focus = vi.fn()
    const paste = vi.fn()
    registry.attachTerminal('id-1', { focus, paste } as unknown as Parameters<typeof registry.attachTerminal>[1], () => {})
    store.dispatch('id-1', { type: 'promptStart' })
    store.openFile('/p', 'a.ts')
    expect(store.writePathToConsole("/p/it's a.ts")).toBe(true)
    // Como un pegado de la terminal: con bracketed paste, la shell lo recibe como texto pegado y no como teclas.
    expect(paste).toHaveBeenCalledWith("'/p/it'\\''s a.ts'")
    expect(termia.pty.write).not.toHaveBeenCalled()
    expect(store.getState().activeEditorId).toBeNull()
    expect(store.getState().activeId).toBe('id-1')
    // La línea ya no está limpia: un clic en una ruta abre otra consola en vez de pegar un cd.
    expect(store.getState().consoles[0]?.typedSincePrompt).toBe(true)
    expect(focus).toHaveBeenCalled()
  })

  it('sin consola, sin su terminal, con la shell terminada o con una ruta que no se puede citar no escribe nada', async () => {
    const store = await loadStore()
    const registry = await import('../../src/renderer/src/terminal/registry')
    expect(store.writePathToConsole('/p/a.ts')).toBe(false)
    await store.addConsole()
    // La terminal todavía no está montada: no hay dónde pegar.
    expect(store.writePathToConsole('/p/a.ts')).toBe(false)
    const paste = vi.fn()
    registry.attachTerminal('id-1', { focus: vi.fn(), paste, write: vi.fn() } as unknown as Parameters<typeof registry.attachTerminal>[1], () => {})
    expect(store.writePathToConsole('/p/a\nrm -rf ~')).toBe(false)
    store.handleExit('id-1', 1)
    expect(store.writePathToConsole('/p/a.ts')).toBe(false)
    expect(paste).not.toHaveBeenCalled()
    expect(termia.pty.write).not.toHaveBeenCalled()
  })
})

describe('colores de proyecto', () => {
  async function colliding(): Promise<[string, string]> {
    const { colorForProject } = await import('../../src/shared/palette')
    const seen = new Map<string, string>()
    for (let i = 0; ; i++) {
      const root = `/p${i}`
      const color = colorForProject(root, {})
      const other = seen.get(color)
      if (other) return [other, root]
      seen.set(color, root)
    }
  }

  it('dos consolas en proyectos que el hash pinta igual se ven con colores distintos, y el segundo conserva el suyo al cerrar el primero', async () => {
    const [a, b] = await colliding()
    const store = await loadStore()
    const { projectColorOf } = await import('../../src/renderer/src/state/store')
    await store.addConsole()
    await store.addConsole()
    store.dispatch('id-1', { type: 'cwd', cwd: a })
    await vi.waitFor(() => expect(store.getState().consoles[0]?.project?.root).toBe(a))
    store.dispatch('id-2', { type: 'cwd', cwd: b })
    await vi.waitFor(() => expect(store.getState().consoles[1]?.project?.root).toBe(b))
    const colorA = projectColorOf(store.getState(), a)
    const colorB = projectColorOf(store.getState(), b)
    expect(colorB).not.toBe(colorA)
    store.closeConsole('id-1')
    expect(projectColorOf(store.getState(), b)).toBe(colorB)
  })

  it('projectColors no cambia de referencia si no cambian los proyectos abiertos', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'cwd', cwd: '/r' })
    await vi.waitFor(() => expect(store.getState().consoles[0]?.project?.root).toBe('/r'))
    const before = store.getState().projectColors
    expect(Object.keys(before)).toEqual(['/r'])
    store.toggleSidebar()
    expect(store.getState().projectColors).toBe(before)
  })
})

describe('colores elegidos', () => {
  it('los colores guardados aparte cuentan como elegidos y el de una favorita manda', async () => {
    const store = await loadStore()
    store.setRoutes({
      favorites: [{ path: '/fav', name: null, color: '#79B8FF', addedAt: 1 }],
      recents: [],
      colors: { '/fav': '#C792EA', '/otro': '#F78FB3' }
    })
    expect(store.getState().colorOverrides).toEqual({ '/fav': '#79B8FF', '/otro': '#F78FB3' })
  })

  it('setProjectColor guarda el color por el proceso principal', async () => {
    const store = await loadStore()
    const setColor = vi.fn(async () => ({ favorites: [], recents: [], colors: {} }))
    ;(termia.routes as Record<string, unknown>).setColor = setColor
    store.setProjectColor('/r', '#F78FB3')
    store.setProjectColor('/r', null)
    expect(setColor.mock.calls).toEqual([
      ['/r', '#F78FB3'],
      ['/r', null]
    ])
  })
})

describe('fijar consolas', () => {
  const order = (store: Awaited<ReturnType<typeof loadStore>>) =>
    store.getState().tabOrder.map((t) => (t.kind === 'settings' ? t.kind : `${t.kind}:${t.id}`))
  const pinned = (store: Awaited<ReturnType<typeof loadStore>>) => store.getState().consoles.filter((c) => c.pinned).map((c) => c.id)

  async function threeConsoles() {
    const store = await loadStore()
    await store.addConsole()
    await store.addConsole()
    await store.addConsole()
    return store
  }

  it('fijar una consola la pasa al principio de la tira, después de las ya fijadas', async () => {
    const store = await threeConsoles()
    store.togglePin('id-3')
    expect(order(store)).toEqual(['console:id-3', 'console:id-1', 'console:id-2'])
    expect(pinned(store)).toEqual(['id-3'])
    store.togglePin('id-2')
    expect(order(store)).toEqual(['console:id-3', 'console:id-2', 'console:id-1'])
  })

  it('desfijar deja la consola justo después de las fijadas', async () => {
    const store = await threeConsoles()
    store.togglePin('id-3')
    store.togglePin('id-2')
    store.togglePin('id-3')
    expect(order(store)).toEqual(['console:id-2', 'console:id-3', 'console:id-1'])
    expect(pinned(store)).toEqual(['id-2'])
  })

  it('un editor abierto desde una consola fijada queda después del bloque de fijadas', async () => {
    const store = await threeConsoles()
    store.togglePin('id-1')
    store.togglePin('id-2')
    store.activate('id-1')
    const ed = store.openFile('/p', 'a.ts')
    expect(order(store)).toEqual(['console:id-1', 'console:id-2', `editor:${ed}`, 'console:id-3'])
  })
})

describe('volver al color automático', () => {
  it('elegir un color y volver a automático recupera el color automático de antes', async () => {
    const { colorForProject, PALETTE } = await import('../../src/shared/palette')
    const store = await loadStore()
    const { projectColorOf } = await import('../../src/renderer/src/state/store')
    await store.addConsole()
    store.dispatch('id-1', { type: 'cwd', cwd: '/r' })
    await vi.waitFor(() => expect(store.getState().consoles[0]?.project?.root).toBe('/r'))
    const auto = projectColorOf(store.getState(), '/r')
    expect(auto).toBe(colorForProject('/r', {}))
    const chosen = PALETTE.find((c) => c !== auto)!
    store.setRoutes({ favorites: [], recents: [], colors: { '/r': chosen } })
    expect(projectColorOf(store.getState(), '/r')).toBe(chosen)
    store.setRoutes({ favorites: [], recents: [], colors: {} })
    expect(projectColorOf(store.getState(), '/r')).toBe(auto)
  })
})

describe('con la pestaña Configuración activa', () => {
  it('abrir una ruta en esta consola hace cd en la última consola y la muestra', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.dispatch('id-1', { type: 'promptStart' })
    store.openSettings()
    store.openRoute('/a', true)
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', "cd -- '/a'\r")
    expect(store.getState().settingsActive).toBe(false)
    expect(store.getState().activeId).toBe('id-1')
  })

  it('escribir una ruta la pega en la última consola y la muestra', async () => {
    const store = await loadStore()
    const registry = await import('../../src/renderer/src/terminal/registry')
    await store.addConsole()
    registry.attachTerminal('id-1', { focus: vi.fn(), paste: vi.fn() } as unknown as Parameters<typeof registry.attachTerminal>[1], () => {})
    store.dispatch('id-1', { type: 'promptStart' })
    store.openSettings()
    expect(store.writePathToConsole('/p/a.ts')).toBe(true)
    expect(store.getState().settingsActive).toBe(false)
    expect(store.getState().activeId).toBe('id-1')
  })
})

describe('sin pestañas y con «Cerrar la última consola» apagado', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0))
  it('abre una consola nueva; si la shell se cierra sola una y otra vez, deja de reabrir y cierra TermIA', async () => {
    const store = await loadStore()
    store.setSettings({ settings: { ...store.getState().settings.settings, closeOnLastTab: false }, openAtLogin: false })
    await store.addConsole()
    store.handleExit('id-1', 0)
    await flush()
    expect(store.getState().consoles.map((c) => c.id)).toEqual(['id-2'])
    expect(termia.app.closeWindow).not.toHaveBeenCalled()
    // Una shell que se cierra apenas abre (un .zshrc roto): no se reabre sin fin.
    for (let i = 2; i <= 4; i++) {
      store.handleExit(`id-${i}`, 0)
      await flush()
    }
    expect(termia.app.closeWindow).toHaveBeenCalled()
    expect(termia.pty.spawn.mock.calls.length).toBeLessThanOrEqual(4)
  })
})

describe('reabrir las consolas', () => {
  const SID = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
  type Plan = import('../../src/shared/layout').RestorePlan
  type Planned = import('../../src/shared/layout').PlannedTab
  const con = (cwd: string, extra: Partial<Extract<Planned, { kind: 'console' }>> = {}): Planned => ({
    kind: 'console',
    cwd,
    name: null,
    pinned: false,
    resume: null,
    missing: null,
    active: false,
    ...extra
  })
  const plan = (...tabs: Planned[]): Plan => ({ tabs, colors: {} })
  const lastReport = () => termia.layout.report.mock.calls.at(-1)?.[0] as import('../../src/shared/layout').LayoutReport

  it('abre las consolas en su carpeta, con nombre, fijada, el editor, Configuración y la activa', async () => {
    const store = await loadStore()
    await store.restoreLayout(
      plan(
        con('/a'),
        { kind: 'editor', root: '/r', rel: 'x.ts', active: false },
        { kind: 'settings', active: false },
        con('/b', { pinned: true, name: 'api', active: true })
      )
    )
    expect(termia.pty.spawn).toHaveBeenCalledWith({ cols: 80, rows: 24, cwd: '/a' })
    expect(termia.pty.spawn).toHaveBeenCalledWith({ cols: 80, rows: 24, cwd: '/b' })
    const s = store.getState()
    const b = s.consoles.find((c) => c.manualName === 'api')
    const a = s.consoles.find((c) => c.manualName === null)
    expect(b?.pinned).toBe(true)
    expect(s.tabOrder).toEqual([
      { kind: 'console', id: b?.id },
      { kind: 'console', id: a?.id },
      { kind: 'editor', id: s.editors[0]?.id },
      { kind: 'settings' }
    ])
    expect(s.editors[0]).toMatchObject({ root: '/r', rel: 'x.ts', dirty: false })
    expect(s.activeId).toBe(b?.id)
    expect(s.activeEditorId).toBeNull()
    expect(s.settingsActive).toBe(false)
  })

  it('el orden de la tira es el del plan aunque una consola tarde más en abrir', async () => {
    const store = await loadStore()
    termia.pty.spawn.mockImplementationOnce(
      () => new Promise((r) => setTimeout(() => r({ id: 'lenta', shellName: 'zsh' }), 20))
    )
    await store.restoreLayout(plan(con('/a'), con('/b')))
    expect(store.getState().tabOrder.map((t) => (t.kind === 'console' ? t.id : t.kind))).toEqual(['lenta', 'id-1'])
  })

  it('una consola con sesión escribe claude --resume en su primer prompt; un id inválido no escribe nada', async () => {
    const store = await loadStore()
    await store.restoreLayout(plan(con('/a', { resume: SID }), con('/b', { resume: 'no-es-uuid' })))
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-2', { type: 'promptStart' })
    expect(termia.pty.write).toHaveBeenCalledTimes(1)
    expect(termia.pty.write).toHaveBeenCalledWith('id-1', `claude --resume ${SID}\r`)
  })

  it('si no abre la consola activa, queda activa la que ocupa su lugar', async () => {
    const store = await loadStore()
    termia.pty.spawn
      .mockResolvedValueOnce({ id: 'id-a', shellName: 'zsh' })
      .mockRejectedValueOnce(new Error('falla'))
      .mockResolvedValueOnce({ id: 'id-c', shellName: 'zsh' })
    await store.restoreLayout(plan(con('/a'), con('/b', { active: true }), con('/c')))
    expect(store.getState().tabOrder).toHaveLength(2)
    expect(store.getState().activeId).toBe('id-c')
  })

  it('si no abre ninguna y no hay otras pestañas, abre una consola en la carpeta personal', async () => {
    const store = await loadStore()
    termia.pty.spawn.mockRejectedValueOnce(new Error('falla')).mockRejectedValueOnce(new Error('falla'))
    await store.restoreLayout(plan(con('/a'), con('/b')))
    expect(termia.pty.spawn).toHaveBeenLastCalledWith({ cols: 80, rows: 24 })
    expect(store.getState().consoles).toHaveLength(1)
  })

  it('una carpeta que ya no existe deja un aviso que la terminal escribe antes que la salida de la shell', async () => {
    const store = await loadStore()
    await store.restoreLayout(plan(con('/home/u', { missing: '/home/u/viejo' }), con('/home/u', { missing: '/otra/vieja' })))
    const registry = await import('../../src/renderer/src/terminal/registry')
    const written: string[] = []
    const term = { write: (t: string) => written.push(`term:${t}`) } as unknown as import('@xterm/xterm').Terminal
    registry.attachTerminal('id-1', term, (d) => written.push(`pty:${d}`))
    expect(written[0]).toContain('La carpeta ~/viejo ya no existe')
    const other: string[] = []
    registry.attachTerminal('id-2', { write: (t: string) => other.push(t) } as unknown as import('@xterm/xterm').Terminal, () => {})
    expect(other[0]).toContain('/otra/vieja')
  })

  it('la pista de Claude retomado va en el informe hasta que ese comando termina', async () => {
    const store = await loadStore()
    await store.restoreLayout(plan(con('/a', { resume: SID })))
    store.startLayoutReporting()
    const hintOf = () => (lastReport().tabs[0] as { resumeHint: unknown }).resumeHint
    expect(hintOf()).toEqual({ sessionId: SID, cwd: '/a' })
    store.dispatch('id-1', { type: 'promptStart' })
    store.dispatch('id-1', { type: 'commandStart', at: 1 })
    expect(hintOf()).toEqual({ sessionId: SID, cwd: '/a' })
    store.dispatch('id-1', { type: 'commandEnd', exitCode: 0, at: 2 })
    store.dispatch('id-1', { type: 'promptStart' })
    expect(hintOf()).toBeNull()
  })

  it('los colores automáticos de la foto vuelven iguales', async () => {
    const { colorForProject, PALETTE } = await import('../../src/shared/palette')
    const store = await loadStore()
    const other = PALETTE.find((c) => c !== colorForProject('/a', {}))!
    await store.restoreLayout({ tabs: [con('/a')], colors: { '/a': other } })
    store.dispatch('id-1', { type: 'cwd', cwd: '/a' })
    await vi.waitFor(() => expect(store.getState().projectColors['/a']).toBe(other))
  })

  it('informa al empezar y en cada cambio, sin repetir el mismo informe', async () => {
    const store = await loadStore()
    await store.addConsole('/a')
    store.startLayoutReporting()
    expect(termia.layout.report).toHaveBeenCalledTimes(1)
    store.setWindowFocused(!store.getState().windowFocused)
    expect(termia.layout.report).toHaveBeenCalledTimes(1)
    store.dispatch('id-1', { type: 'cwd', cwd: '/b' })
    expect(termia.layout.report).toHaveBeenCalledTimes(2)
    expect(lastReport().tabs[0]).toMatchObject({ cwd: '/b' })
  })

  it('mientras restaura no informa nada a medias', async () => {
    const store = await loadStore()
    let release: () => void = () => {}
    termia.pty.spawn.mockImplementationOnce(
      () => new Promise((r) => (release = () => r({ id: 'id-x', shellName: 'zsh' })))
    )
    const restoring = store.restoreLayout(plan(con('/a')))
    store.startLayoutReporting()
    expect(termia.layout.report).not.toHaveBeenCalled()
    release()
    await restoring
    expect(termia.layout.report).toHaveBeenCalledTimes(1)
    expect(lastReport().tabs).toHaveLength(1)
  })
})

describe('reabrir las consolas: la carpeta antes del primer prompt', () => {
  const lastReport = () => termia.layout.report.mock.calls.at(-1)?.[0] as import('../../src/shared/layout').LayoutReport

  it('el primer informe tras restaurar lleva la carpeta del plan, no null', async () => {
    const store = await loadStore()
    await store.restoreLayout({
      tabs: [{ kind: 'console', cwd: '/a', name: null, pinned: false, resume: null, missing: null, active: true }],
      colors: {}
    })
    store.startLayoutReporting()
    expect(lastReport().tabs[0]).toMatchObject({ cwd: '/a' })
  })

  it('una consola nueva en una carpeta la informa antes de su primer prompt', async () => {
    const store = await loadStore()
    store.startLayoutReporting()
    await store.addConsole('/b')
    expect(lastReport().tabs[0]).toMatchObject({ cwd: '/b' })
    store.dispatch('id-1', { type: 'cwd', cwd: '/c' })
    expect(lastReport().tabs[0]).toMatchObject({ cwd: '/c' })
  })
})

describe('el log de un job en una pestaña', () => {
  const order = (store: Awaited<ReturnType<typeof loadStore>>) => store.getState().tabOrder.map((t) => (t.kind === 'settings' ? 'settings' : `${t.kind}:${t.id}`))

  it('openCiLog abre una pestaña de solo lectura y baja el log', async () => {
    const store = await loadStore()
    await store.addConsole()
    const id = store.openCiLog(7, 9, 'test-unit · api-cambios')
    expect(order(store)).toEqual(['console:id-1', `editor:${id}`])
    expect(store.getState().activeEditorId).toBe(id)
    await vi.waitFor(() => expect(store.getState().editors[0]!.log?.text).toBe('línea 1\nlínea 2'))
    expect(store.getState().editors[0]).toMatchObject({ rel: 'test-unit · api-cambios', dirty: false, log: { projectId: 7, jobId: 9, error: null } })
    expect(termia.gitlab.jobLog).toHaveBeenCalledWith(7, 9)
  })

  it('el nombre de la pestaña: el del archivo, o el título entero de un log aunque traiga «/»', async () => {
    const { editorTabName } = await import('../../src/renderer/src/state/store')
    expect(editorTabName({ id: 'e1', root: '/r', rel: 'src/app.ts', dirty: false })).toBe('app.ts')
    expect(
      editorTabName({ id: 'e2', root: '', rel: 'deploy/prod · api-pagos', dirty: false, log: { projectId: 7, jobId: 9, text: null, error: null } })
    ).toBe('deploy/prod · api-pagos')
  })

  it('openCiLog no duplica la pestaña de un mismo job', async () => {
    const store = await loadStore()
    await store.addConsole()
    const id = store.openCiLog(7, 9, 'test-unit · api')
    store.activate('id-1')
    expect(store.openCiLog(7, 9, 'test-unit · api')).toBe(id)
    expect(store.getState().editors).toHaveLength(1)
    expect(store.getState().activeEditorId).toBe(id)
  })

  it('si el log no se puede bajar, la pestaña muestra el error', async () => {
    const store = await loadStore()
    await store.addConsole()
    termia.gitlab.jobLog.mockRejectedValueOnce(new Error("Error invoking remote method 'gitlab:jobLog': Error: GitLab tardó demasiado en responder"))
    store.openCiLog(7, 9, 'x')
    await vi.waitFor(() => expect(store.getState().editors[0]!.log?.error).toBe('GitLab tardó demasiado en responder'))
  })

  it('cerrar el log activa la pestaña vecina', async () => {
    const store = await loadStore()
    await store.addConsole()
    const id = store.openCiLog(7, 9, 'x')
    store.closeEditor(id)
    expect(store.getState().editors).toEqual([])
    expect(store.getState().activeEditorId).toBeNull()
    expect(store.getState().activeId).toBe('id-1')
  })

  it('panelRoot con un log activo es null', async () => {
    const store = await loadStore()
    await store.addConsole()
    store.openCiLog(7, 9, 'x')
    expect(store.panelRoot()).toBeNull()
  })

  it('explainCiJob usa el panel de Explicar sobre la consola activa', async () => {
    const store = await loadStore()
    await store.addConsole()
    await store.explainCiJob(7, 9, 'test-unit · api-cambios !34')
    expect(termia.gitlab.explainJob).toHaveBeenCalledWith(7, 9)
    expect(store.getState().explain).toMatchObject({ consoleId: 'id-1', commandLine: 'test-unit · api-cambios !34', requestId: 'req-job', status: 'running' })
    explainListener?.({ requestId: 'req-job', kind: 'done', text: 'Falló un test' })
    expect(store.getState().explain).toMatchObject({ status: 'done', text: 'Falló un test' })
  })
})
