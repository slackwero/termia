import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { ClaudeResume, LayoutReport } from '../../src/shared/layout'
import { LayoutStore } from '../../src/main/restore/LayoutStore'

const C1 = '2b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const S1 = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

interface Timer {
  fn: () => void
  ms: number
  canceled: boolean
}

function setup(opts: { content?: string; reopen?: boolean; resume?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'termia-consolas-'))
  const file = join(dir, 'consolas.json')
  if (opts.content !== undefined) writeFileSync(file, opts.content)
  const options = { reopen: opts.reopen ?? true, resume: opts.resume ?? true }
  const timers: Timer[] = []
  const found = new Map<string, ClaudeResume>()
  const lookup = vi.fn(async () => new Map(found))
  const lookupSync = vi.fn(() => new Map(found))
  const dirs = new Set<string>()
  const store = new LayoutStore({
    file,
    home: '/home',
    options: () => options,
    shellPids: () => new Map([[C1, 100]]),
    lookup,
    lookupSync,
    isDir: async (p) => dirs.has(p),
    isFile: async () => true,
    setTimer: (fn, ms) => {
      const t = { fn, ms, canceled: false }
      timers.push(t)
      return () => {
        t.canceled = true
      }
    }
  })
  // Corre los temporizadores pendientes de esa duración y espera lo que disparen.
  const fire = async (ms: number): Promise<void> => {
    for (const t of timers.filter((x) => !x.canceled && x.ms === ms)) {
      t.canceled = true
      t.fn()
    }
    await new Promise((r) => setTimeout(r, 0))
  }
  const read = (): unknown => JSON.parse(readFileSync(file, 'utf8'))
  return { store, file, options, timers, found, lookup, lookupSync, dirs, fire, read }
}

function report(cwd = '/a', running = false): LayoutReport {
  return {
    tabs: [{ kind: 'console', id: C1, cwd, name: null, pinned: false, running, resumeHint: null, active: true }],
    colors: {}
  }
}

const savedConsole = (cwd: string, claude: ClaudeResume | null = null) => ({
  kind: 'console',
  cwd,
  name: null,
  pinned: false,
  claude,
  active: true
})

describe('LayoutStore', () => {
  it('un informe se escribe a los 500 ms, con la versión', async () => {
    const t = setup()
    await t.store.load()
    t.store.report(report())
    expect(existsSync(t.file)).toBe(false)
    await t.fire(500)
    expect(t.read()).toEqual({ version: 1, tabs: [savedConsole('/a')], colors: {} })
  })

  it('un informe igual no vuelve a escribir', async () => {
    const t = setup()
    await t.store.load()
    t.store.report(report())
    await t.fire(500)
    writeFileSync(t.file, 'marca')
    t.store.report(report())
    await t.fire(500)
    expect(readFileSync(t.file, 'utf8')).toBe('marca')
  })

  it('con un comando en curso vuelve a buscar a los 15 s; sin comandos, no', async () => {
    const t = setup()
    await t.store.load()
    t.store.report(report('/a', false))
    await t.fire(500)
    expect(t.timers.filter((x) => x.ms === 15_000 && !x.canceled)).toHaveLength(0)
    t.store.report(report('/a', true))
    await t.fire(500)
    expect(t.timers.filter((x) => x.ms === 15_000 && !x.canceled)).toHaveLength(1)
    t.found.set(C1, { sessionId: S1, cwd: '/a' })
    await t.fire(15_000)
    expect(t.read()).toMatchObject({ tabs: [{ claude: { sessionId: S1, cwd: '/a' } }] })
  })

  it('freeze(false) busca de forma síncrona, escribe y después ignora los informes', async () => {
    const t = setup()
    await t.store.load()
    t.store.report(report('/a', true))
    t.found.set(C1, { sessionId: S1, cwd: '/a' })
    t.store.freeze(false)
    expect(t.lookupSync).toHaveBeenCalled()
    expect(t.read()).toMatchObject({ tabs: [{ cwd: '/a', claude: { sessionId: S1 } }] })
    t.store.report(report('/b'))
    await t.fire(500)
    expect(t.read()).toMatchObject({ tabs: [{ cwd: '/a' }] })
  })

  it('freeze(true) deja la foto vacía', async () => {
    const t = setup()
    await t.store.load()
    t.store.report(report())
    t.store.freeze(true)
    expect(t.read()).toEqual({ version: 1, tabs: [], colors: {} })
  })

  it('salir o caerse antes del primer informe deja la foto cargada tal cual', async () => {
    const content = JSON.stringify({ version: 1, tabs: [savedConsole('/viejo')], colors: {} })
    const t = setup({ content })
    await t.store.load()
    t.store.snapshotNow()
    t.store.freeze(false)
    expect(readFileSync(t.file, 'utf8')).toBe(content)
  })

  it('un consolas.json de más de 1 MB se aparta y no hay nada que reabrir', async () => {
    const t = setup({ content: JSON.stringify({ version: 1, tabs: [], relleno: 'x'.repeat(1_100_000) }) })
    await t.store.load()
    expect(await t.store.plan()).toBeNull()
    expect(existsSync(`${t.file}.bak`)).toBe(true)
  })

  it('un consolas.json con JSON roto no tiene nada que reabrir', async () => {
    const t = setup({ content: '{"version":1,' })
    await t.store.load()
    expect(await t.store.plan()).toBeNull()
  })

  it('con Reabrir apagado no escribe, borra lo guardado y no hay plan', async () => {
    const t = setup({ content: JSON.stringify({ version: 1, tabs: [savedConsole('/a')], colors: {} }), reopen: false })
    t.dirs.add('/a')
    await t.store.load()
    expect(await t.store.plan()).toBeNull()
    t.store.report(report('/b'))
    await t.fire(500)
    expect(readFileSync(t.file, 'utf8')).toContain('/a')
    t.store.settingsChanged()
    expect(existsSync(t.file)).toBe(false)
    t.store.freeze(false)
    expect(existsSync(t.file)).toBe(false)
  })

  it('al encender Reabrir se guarda de inmediato el último informe', async () => {
    const t = setup({ reopen: false })
    await t.store.load()
    t.store.report(report('/b'))
    t.options.reopen = true
    t.store.settingsChanged()
    await t.fire(0)
    expect(t.read()).toMatchObject({ tabs: [{ cwd: '/b' }] })
  })

  it('con Retomar apagado no busca sesiones, y apagarlo reescribe sin ellas', async () => {
    const t = setup()
    await t.store.load()
    t.found.set(C1, { sessionId: S1, cwd: '/a' })
    t.store.report(report('/a', true))
    await t.fire(500)
    expect(t.read()).toMatchObject({ tabs: [{ claude: { sessionId: S1 } }] })
    t.options.resume = false
    t.lookup.mockClear()
    t.store.settingsChanged()
    await t.fire(0)
    expect(t.lookup).not.toHaveBeenCalled()
    expect(t.read()).toMatchObject({ tabs: [{ claude: null }] })
  })

  it('snapshotNow escribe y después sigue aceptando informes', async () => {
    const t = setup()
    await t.store.load()
    t.store.report(report('/a'))
    t.store.snapshotNow()
    expect(t.read()).toMatchObject({ tabs: [{ cwd: '/a' }] })
    t.store.report(report('/b'))
    await t.fire(500)
    expect(t.read()).toMatchObject({ tabs: [{ cwd: '/b' }] })
  })

  it('plan() comprueba las carpetas y usa la última foto, no la del arranque', async () => {
    const t = setup({ content: JSON.stringify({ version: 1, tabs: [savedConsole('/viejo')], colors: {} }) })
    t.dirs.add('/nuevo')
    await t.store.load()
    expect((await t.store.plan())?.tabs[0]).toMatchObject({ cwd: '/home', missing: '/viejo' })
    t.store.report(report('/nuevo'))
    t.store.snapshotNow()
    expect((await t.store.plan())?.tabs[0]).toMatchObject({ cwd: '/nuevo', missing: null })
  })

  it('una búsqueda que termina después de cerrar no escribe encima', async () => {
    const t = setup()
    await t.store.load()
    let release: (m: Map<string, ClaudeResume>) => void = () => {}
    t.lookup.mockImplementationOnce(() => new Promise((r) => (release = r)))
    t.store.report(report('/a'))
    await t.fire(500)
    t.store.report(report('/b'))
    t.store.freeze(false)
    release(new Map())
    await new Promise((r) => setTimeout(r, 0))
    expect(t.read()).toMatchObject({ tabs: [{ cwd: '/b' }] })
  })
})

describe('LayoutStore tras una caída de la interfaz', () => {
  it('salir antes de que la interfaz recargada informe deja la foto de la caída intacta', async () => {
    const t = setup()
    await t.store.load()
    t.found.set(C1, { sessionId: S1, cwd: '/a' })
    t.store.report(report('/a', true))
    t.store.snapshotNow()
    const afterCrash = readFileSync(t.file, 'utf8')
    expect(afterCrash).toContain(S1)
    // La interfaz recargada todavía restaura: las shells nuevas no tienen ese Claude.
    t.found.clear()
    t.store.freeze(false)
    expect(readFileSync(t.file, 'utf8')).toBe(afterCrash)
  })
})
