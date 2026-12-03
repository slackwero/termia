import { describe, expect, it } from 'vitest'
import { MAX_WATCH_DIRS, MAX_WATCH_FILES, type DirEntry } from '../../src/shared/files'
import {
  highlightedRel,
  newTree,
  treeFor,
  updateTree,
  visibleRows,
  watchSetFor,
  withEntries,
  withExpanded,
  type TreeState
} from '../../src/renderer/src/state/explorerState'
import type { EditorTab } from '../../src/renderer/src/state/store'

const dir = (name: string): DirEntry => ({ name, kind: 'dir', ignored: false })
const file = (name: string, ignored = false): DirEntry => ({ name, kind: 'file', ignored })

// /p/proyecto con docs/, src/ (lib/ con b.ts, y a.ts) y README.md. Los listados
// llegan sin ordenar, como los da el disco.
function tree(): TreeState {
  let s = newTree('/p/proyecto')
  s = withEntries(s, '', [file('README.md'), dir('src'), dir('docs')])
  s = withEntries(s, 'src', [file('a.ts'), dir('lib')])
  s = withEntries(s, 'src/lib', [file('b.ts')])
  return s
}

// Cada fila como "profundidad:ruta".
const shape = (s: TreeState): string[] => visibleRows(s).map((r) => `${r.depth}:${r.rel}`)

describe('visibleRows', () => {
  it('la raíz es la primera fila, con el nombre del proyecto, y debajo van carpetas y después archivos', () => {
    const s = tree()
    expect(shape(s)).toEqual(['0:', '1:docs', '1:src', '1:README.md'])
    expect(visibleRows(s)[0]?.entry).toEqual({ name: 'proyecto', kind: 'dir', ignored: false })
  })

  it('respeta lo desplegado y la profundidad', () => {
    let s = withExpanded(tree(), 'src', true)
    expect(shape(s)).toEqual(['0:', '1:docs', '1:src', '2:src/lib', '2:src/a.ts', '1:README.md'])
    s = withExpanded(s, 'src/lib', true)
    expect(shape(s)).toEqual(['0:', '1:docs', '1:src', '2:src/lib', '3:src/lib/b.ts', '2:src/a.ts', '1:README.md'])
    expect(visibleRows(s).find((r) => r.rel === 'src/lib/b.ts')?.entry.name).toBe('b.ts')
  })

  it('una carpeta desplegada que todavía no se listó no muestra hijos', () => {
    expect(shape(withExpanded(tree(), 'docs', true))).toEqual(['0:', '1:docs', '1:src', '1:README.md'])
  })

  it('plegar una carpeta oculta sus hijos sin olvidar lo desplegado dentro', () => {
    let s = withExpanded(withExpanded(tree(), 'src', true), 'src/lib', true)
    s = withExpanded(s, 'src', false)
    expect(shape(s)).toEqual(['0:', '1:docs', '1:src', '1:README.md'])
    expect(s.expanded.has('src/lib')).toBe(true)
    s = withExpanded(s, 'src', true)
    expect(shape(s)).toContain('3:src/lib/b.ts')
  })

  it('plegar la raíz deja solo su fila', () => {
    expect(shape(withExpanded(tree(), '', false))).toEqual(['0:'])
  })

  it('una carpeta que desaparece del listado deja de mostrarse, aunque siga desplegada', () => {
    let s = withExpanded(tree(), 'src', true)
    s = withEntries(s, '', [file('README.md'), dir('docs')])
    expect(shape(s)).toEqual(['0:', '1:docs', '1:README.md'])
  })
})

describe('withExpanded y withEntries', () => {
  it('devuelven un estado nuevo y no tocan el anterior', () => {
    const before = tree()
    const expanded = withExpanded(before, 'src', true)
    expect(expanded).not.toBe(before)
    expect(before.expanded.has('src')).toBe(false)
    const listed = withEntries(before, 'docs', [file('guia.md')])
    expect(before.entries.has('docs')).toBe(false)
    expect(listed.entries.get('docs')).toEqual([file('guia.md')])
  })

  it('un listado nulo olvida lo que había en esa carpeta', () => {
    const s = withEntries(withExpanded(tree(), 'src', true), 'src', null)
    expect(shape(s)).toEqual(['0:', '1:docs', '1:src', '1:README.md'])
  })
})

describe('watchSetFor', () => {
  const editors: EditorTab[] = [
    { id: 'editor-1', root: '/p/proyecto', rel: 'src/a.ts', dirty: false },
    { id: 'editor-2', root: '/q/otro', rel: 'notas.md', dirty: true }
  ]

  it('incluye la raíz, las carpetas desplegadas y los archivos de los editores', () => {
    const s = withExpanded(withExpanded(tree(), 'src', true), 'src/lib', true)
    expect(watchSetFor(s, editors)).toEqual({
      root: '/p/proyecto',
      dirs: ['', 'src', 'src/lib'],
      files: [
        { root: '/p/proyecto', rel: 'src/a.ts', hash: null },
        { root: '/q/otro', rel: 'notas.md', hash: null }
      ]
    })
  })

  it('cada archivo lleva el hash que su editor conoce del disco', () => {
    const hashes: Record<string, string> = { 'editor-2': 'a'.repeat(64) }
    expect(watchSetFor(null, editors, (id) => hashes[id] ?? null).files).toEqual([
      { root: '/p/proyecto', rel: 'src/a.ts', hash: null },
      { root: '/q/otro', rel: 'notas.md', hash: 'a'.repeat(64) }
    ])
  })

  it('no vigila lo que quedó dentro de una carpeta plegada', () => {
    const s = withExpanded(withExpanded(withExpanded(tree(), 'src', true), 'src/lib', true), 'src', false)
    expect(watchSetFor(s, []).dirs).toEqual([''])
  })

  it('con la raíz plegada no vigila ninguna carpeta', () => {
    expect(watchSetFor(withExpanded(tree(), '', false), []).dirs).toEqual([])
  })

  it('sin un árbol a la vista vigila solo los archivos de los editores', () => {
    expect(watchSetFor(null, editors)).toEqual({
      root: null,
      dirs: [],
      files: [
        { root: '/p/proyecto', rel: 'src/a.ts', hash: null },
        { root: '/q/otro', rel: 'notas.md', hash: null }
      ]
    })
  })

  it('no pasa de los topes que acepta el proceso principal', () => {
    const names = Array.from({ length: MAX_WATCH_DIRS + 50 }, (_, i) => `d${i}`)
    let s = withEntries(newTree('/p/grande'), '', names.map(dir))
    for (const n of names) s = withExpanded(s, n, true)
    const many: EditorTab[] = Array.from({ length: MAX_WATCH_FILES + 20 }, (_, i) => ({
      id: `editor-${i}`,
      root: '/p/grande',
      rel: `f${i}.ts`,
      dirty: false
    }))
    const set = watchSetFor(s, many)
    expect(set.dirs).toHaveLength(MAX_WATCH_DIRS)
    expect(set.dirs[0]).toBe('')
    expect(set.files).toHaveLength(MAX_WATCH_FILES)
  })
})

describe('memoria de árboles por raíz', () => {
  it('recuerda las últimas 20 raíces y olvida las más viejas', () => {
    updateTree('/p/vieja', (s) => withExpanded(s, 'src', true))
    expect(treeFor('/p/vieja').expanded.has('src')).toBe(true)
    for (let i = 0; i < 20; i++) treeFor(`/p/otra-${i}`)
    // La vieja quedó fuera: vuelve a empezar, sin lo que tenía desplegado.
    expect(treeFor('/p/vieja').expanded.has('src')).toBe(false)
    // Una raíz usada hace poco sigue como se dejó.
    updateTree('/p/otra-19', (s) => withExpanded(s, 'docs', true))
    for (let i = 0; i < 18; i++) treeFor(`/p/nueva-${i}`)
    expect(treeFor('/p/otra-19').expanded.has('docs')).toBe(true)
  })
})

describe('highlightedRel', () => {
  // Con las filas que muestra el árbol, como las pasa el explorador.
  const resaltada = (s: TreeState, rel: string | null): string | null => highlightedRel(s, visibleRows(s), rel)

  it('con el archivo a la vista, es el archivo', () => {
    const s = withExpanded(tree(), 'src', true)
    expect(resaltada(s, 'src/a.ts')).toBe('src/a.ts')
  })

  it('con su carpeta plegada, es la carpeta plegada más cercana que lo contiene', () => {
    const abierto = withExpanded(withExpanded(tree(), 'src', true), 'src/lib', true)
    expect(resaltada(abierto, 'src/lib/b.ts')).toBe('src/lib/b.ts')
    const libPlegada = withExpanded(abierto, 'src/lib', false)
    expect(resaltada(libPlegada, 'src/lib/b.ts')).toBe('src/lib')
    const srcPlegada = withExpanded(libPlegada, 'src', false)
    expect(resaltada(srcPlegada, 'src/lib/b.ts')).toBe('src')
    expect(resaltada(withExpanded(srcPlegada, '', false), 'src/lib/b.ts')).toBe('')
  })

  it('un nombre que solo empieza igual no cuenta como contenido de la carpeta', () => {
    expect(resaltada(withExpanded(tree(), 'src', false), 'src-viejo/x.ts')).toBeNull()
  })

  it('usa las filas que recibe (las ya calculadas del explorador): no vuelve a recorrer el árbol', () => {
    const s = withExpanded(tree(), 'src', true)
    const filas = visibleRows(s)
    expect(highlightedRel(s, filas, 'src/a.ts')).toBe('src/a.ts')
    // Sin filas no hay nada que resaltar, aunque el árbol sí muestre el archivo.
    expect(highlightedRel(s, [], 'src/a.ts')).toBeNull()
  })

  it('sin archivo activo o con el archivo fuera de lo listado, nada', () => {
    expect(resaltada(tree(), null)).toBeNull()
    expect(resaltada(tree(), 'no-esta.txt')).toBeNull()
  })
})

describe('watchSetFor y los logs de jobs', () => {
  it('no vigila las pestañas de log', () => {
    const w = watchSetFor(null, [
      { id: 'e1', root: '/p', rel: 'a.ts', dirty: false },
      { id: 'e2', root: '', rel: 'test-unit · api', dirty: false, log: { projectId: 7, jobId: 9, text: null, error: null } }
    ])
    expect(w.files.map((f) => f.rel)).toEqual(['a.ts'])
  })
})
