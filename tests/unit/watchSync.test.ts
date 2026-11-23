import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { WatchSet } from '../../src/shared/files'
import { createWatchSync, permitido } from '../../src/main/files/watchSync'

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
    }),
    unpin: vi.fn(async (r: string) => {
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
