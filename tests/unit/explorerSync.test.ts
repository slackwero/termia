import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DirListing, FilesChange } from '../../src/shared/files'

// La sincronización habla con window.termia y con el store. Aquí se reemplaza
// window.termia por uno falso y se cargan módulos nuevos en cada prueba.

const ROOT = '/Users/ana/proyecto'
let changeListener: ((e: FilesChange) => void) | null = null

function fakeTermia() {
  return {
    config: { home: '/Users/ana', renderer: 'dom' },
    files: {
      list: vi.fn(async (_root: string, _rel: string): Promise<DirListing> => ({ status: 'ok', entries: [] })),
      watch: vi.fn(),
      onChange: vi.fn((cb: (e: FilesChange) => void) => {
        changeListener = cb
        return () => {}
      })
    },
    pty: { spawn: vi.fn(async () => ({ id: 'id-1', shellName: 'zsh', nonce: 'n' })), write: vi.fn() },
    app: { setBusyCount: vi.fn(), setDirtyCount: vi.fn(), setAttentionCount: vi.fn(), closeWindow: vi.fn() },
    projects: { resolve: vi.fn(async (cwd: string) => ({ root: cwd, name: 'proyecto', inRepo: false })) },
    git: { status: vi.fn(async () => null) },
    routes: { touchRecent: vi.fn(async () => ({ favorites: [], recents: [], colors: {} })) }
  }
}

let termia: ReturnType<typeof fakeTermia>

// Una consola en ROOT con el panel abierto en el Explorador.
async function load() {
  vi.resetModules()
  termia = fakeTermia()
  ;(globalThis as unknown as { window: unknown }).window = { termia }
  const { appStore } = await import('../../src/renderer/src/state/store')
  const state = await import('../../src/renderer/src/state/explorerState')
  const { startExplorerSync } = await import('../../src/renderer/src/state/explorerSync')
  await appStore.addConsole()
  appStore.dispatch('id-1', { type: 'cwd', cwd: ROOT })
  appStore.showToolsView('explorer')
  return { store: appStore, state, start: startExplorerSync }
}

const lastWatch = () => termia.files.watch.mock.calls.at(-1)?.[0]
const flush = () => vi.advanceTimersByTimeAsync(0)

afterEach(() => {
  vi.useRealTimers()
})

describe('explorerSync', () => {
  it('con el panel abierto lista la raíz y la vigila; al cerrarlo suelta las carpetas y sigue vigilando los editores', async () => {
    vi.useFakeTimers()
    const { store, start } = await load()
    start()
    await flush()
    expect(termia.files.list).toHaveBeenCalledWith(ROOT, '')
    expect(lastWatch()).toEqual({ root: ROOT, dirs: [''], files: [] })

    store.openFile(ROOT, 'a.ts')
    expect(lastWatch()).toEqual({ root: ROOT, dirs: [''], files: [{ root: ROOT, rel: 'a.ts', hash: null }] })
    store.hideToolsPanel()
    expect(lastWatch()).toEqual({ root: null, dirs: [], files: [{ root: ROOT, rel: 'a.ts', hash: null }] })
  })

  it('desplegar una carpeta la lista y la suma a la vigilancia; un cambio en ella la vuelve a listar', async () => {
    vi.useFakeTimers()
    const { state, start } = await load()
    termia.files.list.mockImplementation(async (_root, rel) =>
      rel === '' ? { status: 'ok', entries: [{ name: 'src', kind: 'dir', ignored: false }] } : { status: 'ok', entries: [] }
    )
    start()
    await flush()
    state.updateTree(ROOT, (s) => state.withExpanded(s, 'src', true))
    await flush()
    expect(termia.files.list).toHaveBeenCalledWith(ROOT, 'src')
    expect(lastWatch()?.dirs).toEqual(['', 'src'])

    termia.files.list.mockClear()
    termia.files.list.mockResolvedValue({ status: 'ok', entries: [{ name: 'b.ts', kind: 'file', ignored: false }] })
    changeListener?.({ root: ROOT, rel: 'src', kind: 'dir' })
    // Un cambio de una carpeta que no está a la vista no lista nada.
    changeListener?.({ root: ROOT, rel: 'otra', kind: 'dir' })
    await flush()
    expect(termia.files.list.mock.calls).toEqual([[ROOT, 'src']])
    expect(state.treeFor(ROOT).entries.get('src')).toEqual([{ name: 'b.ts', kind: 'file', ignored: false }])
  })

  it('una raíz que el proceso principal todavía no reconoce se reintenta y, al listarse, se reenvía la vigilancia', async () => {
    vi.useFakeTimers()
    const { state, start } = await load()
    termia.files.list.mockResolvedValueOnce({ status: 'not-allowed' })
    termia.files.list.mockResolvedValueOnce({ status: 'ok', entries: [{ name: 'README.md', kind: 'file', ignored: false }] })
    start()
    await flush()
    expect(termia.files.list).toHaveBeenCalledTimes(1)
    expect(termia.files.watch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(termia.files.list).toHaveBeenCalledTimes(2)
    expect(state.treeFor(ROOT).entries.get('')).toEqual([{ name: 'README.md', kind: 'file', ignored: false }])
    expect(termia.files.watch).toHaveBeenCalledTimes(2)
    expect(lastWatch()).toEqual({ root: ROOT, dirs: [''], files: [] })
  })

  it('la vigilancia lleva el hash que conoce cada editor y se reenvía cuando cambia (al leer o al guardar)', async () => {
    vi.useFakeTimers()
    const { store, start } = await load()
    const registry = await import('../../src/renderer/src/editor/registry')
    start()
    await flush()
    const id = store.openFile(ROOT, 'a.ts')
    expect(lastWatch()?.files).toEqual([{ root: ROOT, rel: 'a.ts', hash: null }])

    // El editor leyó el archivo: su hash entra en la vigilancia.
    const view = {} as Parameters<typeof registry.registerEditor>[1]['view']
    const format = { eol: 'lf', finalNewline: true, bom: false } as const
    registry.registerEditor(id, { view, format, diskHash: 'a'.repeat(64), keepMine: false }, async () => true)
    expect(lastWatch()?.files).toEqual([{ root: ROOT, rel: 'a.ts', hash: 'a'.repeat(64) }])

    // Guardó: se reenvía con el hash nuevo.
    termia.files.watch.mockClear()
    registry.setDiskHash(id, 'b'.repeat(64))
    expect(termia.files.watch).toHaveBeenCalledTimes(1)
    expect(lastWatch()?.files).toEqual([{ root: ROOT, rel: 'a.ts', hash: 'b'.repeat(64) }])

    // El mismo hash no reenvía nada.
    registry.setDiskHash(id, 'b'.repeat(64))
    expect(termia.files.watch).toHaveBeenCalledTimes(1)
  })

  it('una respuesta vieja no pisa a una más nueva de la misma carpeta', async () => {
    vi.useFakeTimers()
    const { state, start } = await load()
    let answerOld: (l: DirListing) => void = () => {}
    termia.files.list.mockImplementationOnce(() => new Promise<DirListing>((r) => (answerOld = r)))
    termia.files.list.mockResolvedValueOnce({ status: 'ok', entries: [{ name: 'nuevo.ts', kind: 'file', ignored: false }] })
    start()
    changeListener?.({ root: ROOT, rel: '', kind: 'dir' })
    await flush()
    answerOld({ status: 'ok', entries: [{ name: 'viejo.ts', kind: 'file', ignored: false }] })
    await flush()
    expect(state.treeFor(ROOT).entries.get('')).toEqual([{ name: 'nuevo.ts', kind: 'file', ignored: false }])
  })

  it('una raíz que sigue negada se reintenta una sola vez y el árbol queda marcado para decirlo', async () => {
    vi.useFakeTimers()
    const { state, start } = await load()
    termia.files.list.mockResolvedValue({ status: 'not-allowed' })
    start()
    await flush()
    expect(state.treeFor(ROOT).denied).toBe(false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(termia.files.list).toHaveBeenCalledTimes(2)
    expect(state.treeFor(ROOT).denied).toBe(true)
  })

  it('«Reintentar» vuelve a listar la raíz negada y, si se permite, el árbol deja de estar negado', async () => {
    vi.useFakeTimers()
    const { state, start } = await load()
    const { retryRoot } = await import('../../src/renderer/src/state/explorerSync')
    termia.files.list.mockResolvedValue({ status: 'not-allowed' })
    start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(state.treeFor(ROOT).denied).toBe(true)

    termia.files.list.mockResolvedValue({ status: 'ok', entries: [{ name: 'README.md', kind: 'file', ignored: false }] })
    retryRoot(ROOT)
    await flush()
    expect(state.treeFor(ROOT).denied).toBe(false)
    expect(state.treeFor(ROOT).entries.get('')).toEqual([{ name: 'README.md', kind: 'file', ignored: false }])
  })

  it('los pedidos pendientes se recuerdan solo de las últimas 20 raíces', async () => {
    vi.useFakeTimers()
    const { store, start } = await load()
    const { requestedRootCount } = await import('../../src/renderer/src/state/explorerSync')
    start()
    await flush()
    for (let i = 0; i < 25; i++) {
      store.dispatch('id-1', { type: 'cwd', cwd: `/Users/ana/proyecto-${i}` })
      await flush()
    }
    expect(requestedRootCount()).toBe(20)
  })
})
