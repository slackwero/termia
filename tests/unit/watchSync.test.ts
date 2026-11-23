import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { RootRegistry } from '../../src/main/files/RootRegistry'
import { createWatchSync, permitido, PinCount, saveAndNote } from '../../src/main/files/watchSync'
import type { WatchSet } from '../../src/shared/files'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'termia-sync-')))
afterAll(() => rmSync(base, { recursive: true, force: true }))

let n = 0
// Una carpeta temporal nueva: resolveInside necesita rutas reales.
function carpeta(): string {
  const dir = join(base, `c${n++}`)
  mkdirSync(join(dir, 'src'), { recursive: true })
  return dir
}

// Un registro de raíces falso: permite las de `permitidas` y anota qué se fija y se suelta.
function falso(permitidas: Set<string>) {
  const pinned: string[] = []
  const roots = {
    isAllowed: vi.fn(async (r: string) => permitidas.has(r)),
    pin: vi.fn(async (r: string) => {
      pinned.push(r)
      return r
    }),
    unpin: vi.fn((r: string) => {
      pinned.splice(pinned.indexOf(r), 1)
    })
  }
  const sets: WatchSet[] = []
  const watcher = { set: vi.fn((s: WatchSet) => void sets.push(s)) }
  return { roots, watcher, pinned, sets }
}

const archivo = (root: string, rel: string) => ({ root, rel, hash: null })

describe('permitido', () => {
  it('deja solo las carpetas y los archivos de raíces permitidas, y nada que escape de ellas', async () => {
    const si = carpeta()
    const no = carpeta()
    const { roots } = falso(new Set([si]))
    const r = await permitido(roots, {
      root: si,
      dirs: ['src', '../afuera'],
      files: [archivo(si, 'src/a.ts'), archivo(si, '../b.ts'), archivo(no, 'c.ts')]
    })
    expect(r).toEqual({ root: si, dirs: ['src'], files: [archivo(si, 'src/a.ts')] })
  })

  it('con la raíz del árbol negada no vigila sus carpetas, pero sí los archivos de otras raíces permitidas', async () => {
    const no = carpeta()
    const si = carpeta()
    const { roots } = falso(new Set([si]))
    const r = await permitido(roots, { root: no, dirs: ['src'], files: [archivo(si, 'a.ts')] })
    expect(r).toEqual({ root: no, dirs: [], files: [archivo(si, 'a.ts')] })
  })

  it('consulta cada raíz una sola vez', async () => {
    const si = carpeta()
    const { roots } = falso(new Set([si]))
    await permitido(roots, { root: si, dirs: ['src'], files: [archivo(si, 'a.ts'), archivo(si, 'b.ts')] })
    expect(roots.isAllowed).toHaveBeenCalledTimes(1)
  })
})

describe('saveAndNote', () => {
  const H = 'c'.repeat(64)

  it('un guardado exitoso le pasa el hash nuevo a la vigilancia de ese archivo', async () => {
    const files = { write: vi.fn(async () => ({ status: 'saved' as const, hash: H })) }
    const watcher = { noteSaved: vi.fn() }
    const r = await saveAndNote({ files, watcher }, '/p', 'a.ts', 'texto', null)
    expect(r).toEqual({ status: 'saved', hash: H })
    expect(files.write).toHaveBeenCalledWith('/p', 'a.ts', 'texto', null)
    expect(watcher.noteSaved).toHaveBeenCalledWith('/p', 'a.ts', H)
  })

  it('un conflicto o un error no tocan la vigilancia', async () => {
    const watcher = { noteSaved: vi.fn() }
    for (const result of [{ status: 'conflict' as const, diskHash: H }, { status: 'read-only' as const }, { status: 'error' as const }]) {
      const files = { write: vi.fn(async () => result) }
      expect(await saveAndNote({ files, watcher }, '/p', 'a.ts', 'texto', H)).toEqual(result)
    }
    expect(watcher.noteSaved).not.toHaveBeenCalled()
  })
})

describe('PinCount', () => {
  // La clave canónica de este falso: sin distinguir mayúsculas, como APFS.
  function contar() {
    const fijadas = new Map<string, number>()
    const roots = {
      pin: vi.fn(async (r: string) => {
        const k = r.toLowerCase()
        fijadas.set(k, (fijadas.get(k) ?? 0) + 1)
        return k
      }),
      unpin: vi.fn((k: string) => void fijadas.delete(k))
    }
    return { pins: new PinCount(roots), roots, fijadas }
  }

  it('suelta con la clave que devolvió pin, no con la ruta cruda', async () => {
    const { pins, roots } = contar()
    await pins.sync(new Set(['/p/Proj']))
    await pins.sync(new Set())
    expect(roots.unpin).toHaveBeenCalledWith('/p/proj')
  })

  it('cuenta las grafías de cada clave: suelta cuando sale la última', async () => {
    const { pins, roots, fijadas } = contar()
    await pins.sync(new Set(['/p/Proj', '/p/PROJ']))
    await pins.sync(new Set(['/p/PROJ']))
    expect(roots.unpin).not.toHaveBeenCalled()
    expect(fijadas.has('/p/proj')).toBe(true)
    await pins.sync(new Set())
    expect(roots.unpin).toHaveBeenCalledTimes(1)
    expect(fijadas.has('/p/proj')).toBe(false)
  })

  it('una carpeta que cambia de grafía de un conjunto al siguiente no se suelta', async () => {
    const { pins, roots } = contar()
    await pins.sync(new Set(['/p/Proj']))
    await pins.sync(new Set(['/p/PROJ']))
    expect(roots.unpin).not.toHaveBeenCalled()
  })
})

describe('createWatchSync', () => {
  it('solo fija las raíces permitidas de los archivos abiertos, y vigila lo filtrado', async () => {
    const si = carpeta()
    const no = carpeta()
    const { roots, watcher, pinned, sets } = falso(new Set([si]))
    const aplicar = createWatchSync({ roots, watcher })
    await aplicar({ root: null, dirs: [], files: [archivo(si, 'a.ts'), archivo(no, 'b.ts')] })
    expect(pinned).toEqual([si])
    expect(sets).toEqual([{ root: null, dirs: [], files: [archivo(si, 'a.ts')] }])
  })

  it('una raíz que sale del conjunto se suelta, y una que sigue no se vuelve a fijar', async () => {
    const a = carpeta()
    const b = carpeta()
    const { roots, watcher, pinned } = falso(new Set([a, b]))
    const aplicar = createWatchSync({ roots, watcher })
    await aplicar({ root: null, dirs: [], files: [archivo(a, 'x.ts'), archivo(b, 'y.ts')] })
    await aplicar({ root: null, dirs: [], files: [archivo(b, 'y.ts')] })
    expect(pinned).toEqual([b])
    expect(roots.pin).toHaveBeenCalledTimes(2)
    await aplicar({ root: null, dirs: [], files: [] })
    expect(pinned).toEqual([])
  })

  it('un conjunto viejo que todavía esperaba se descarta: se aplica solo el más nuevo', async () => {
    const a = carpeta()
    const b = carpeta()
    const { roots, watcher, sets } = falso(new Set([a, b]))
    // La primera consulta tarda: mientras tanto llegan dos conjuntos más.
    let soltar: () => void = () => {}
    roots.isAllowed.mockImplementationOnce(async () => {
      await new Promise<void>((r) => (soltar = r))
      return true
    })
    const aplicar = createWatchSync({ roots, watcher })
    const primero = aplicar({ root: a, dirs: ['src'], files: [] })
    await vi.waitFor(() => expect(roots.isAllowed).toHaveBeenCalledTimes(1))
    const segundo = aplicar({ root: b, dirs: [], files: [] })
    const tercero = aplicar({ root: b, dirs: ['src'], files: [] })
    soltar()
    await Promise.all([primero, segundo, tercero])
    expect(sets).toEqual([{ root: b, dirs: ['src'], files: [] }])
  })

  // Un registro real, con una shell que entra a una carpeta y sale de ella.
  function registro(home: string) {
    let cwd: string | null = null
    let t = 0
    const reg = new RootRegistry({
      shellPids: () => (cwd === null ? new Map() : new Map([['c1', 100]])),
      shellCwds: async (pids) => new Map(pids.map((p) => [p, cwd as string])),
      projectRoot: async () => null,
      home,
      now: () => t
    })
    // Cada cambio deja vencido lo que el registro recuerda de las shells.
    const ir = (c: string | null): void => {
      cwd = c
      t += 5000
    }
    return { reg, ir }
  }

  it('una raíz fijada por un enlace que después desaparece se suelta igual', async () => {
    const home = carpeta()
    const real = join(home, 'proyecto')
    mkdirSync(real)
    const enlace = join(base, `enlace${n++}`)
    symlinkSync(real, enlace)
    const { reg, ir } = registro(home)
    const aplicar = createWatchSync({ roots: reg, watcher: { set: () => undefined } })
    ir(enlace)
    await aplicar({ root: null, dirs: [], files: [archivo(enlace, 'a.ts')] })
    // La shell se va y el enlace se borra: la ruta cruda ya no lleva a la carpeta fijada.
    ir(null)
    unlinkSync(enlace)
    await aplicar({ root: null, dirs: [], files: [] })
    expect(await reg.isAllowed(real)).toBe(false)
  })

  it('dos grafías de la misma raíz: cerrar el archivo de una no suelta la raíz del otro', async () => {
    const home = carpeta()
    const real = join(home, 'proyecto')
    mkdirSync(real)
    const enlace = join(base, `enlace${n++}`)
    symlinkSync(real, enlace)
    const { reg, ir } = registro(home)
    const aplicar = createWatchSync({ roots: reg, watcher: { set: () => undefined } })
    ir(real)
    await aplicar({ root: null, dirs: [], files: [archivo(real, 'a.ts'), archivo(enlace, 'b.ts')] })
    ir(null)
    await aplicar({ root: null, dirs: [], files: [archivo(enlace, 'b.ts')] })
    expect(await reg.isAllowed(enlace)).toBe(true)
    await aplicar({ root: null, dirs: [], files: [] })
    expect(await reg.isAllowed(enlace)).toBe(false)
  })

  it('un error al aplicar un conjunto no traba los siguientes', async () => {
    const a = carpeta()
    const { roots, watcher, sets } = falso(new Set([a]))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    roots.isAllowed.mockRejectedValueOnce(new Error('falló'))
    const aplicar = createWatchSync({ roots, watcher })
    await aplicar({ root: a, dirs: [], files: [] })
    await aplicar({ root: a, dirs: ['src'], files: [] })
    expect(sets).toEqual([{ root: a, dirs: ['src'], files: [] }])
    expect(error).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})
