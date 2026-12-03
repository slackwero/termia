import { useSyncExternalStore } from 'react'
import { compareEntries, MAX_WATCH_DIRS, MAX_WATCH_FILES, type DirEntry, type WatchSet } from '../../../shared/files'
import { RootMemory } from './rootMemory'
import type { EditorTab } from './store'

// El árbol del explorador de un proyecto. Las rutas son relativas a `root`, con
// `/` entre partes; la raíz misma es ''. `expanded` guarda lo desplegado, aunque
// quede dentro de una carpeta plegada, y `entries` lo listado de cada carpeta,
// ya ordenado. `denied`: el proceso principal siguió negando la raíz.
export type TreeState = { root: string; expanded: Set<string>; entries: Map<string, DirEntry[]>; denied: boolean }

export interface TreeRow {
  rel: string
  depth: number
  entry: DirEntry
}

export function childRel(dir: string, name: string): string {
  return dir === '' ? name : `${dir}/${name}`
}

// La ruta absoluta de una fila del árbol.
export function absPath(root: string, rel: string): string {
  return rel === '' ? root : `${root}/${rel}`
}

// Un árbol nuevo: la raíz desplegada y nada listado todavía.
export function newTree(root: string): TreeState {
  return { root, expanded: new Set(['']), entries: new Map(), denied: false }
}

export function withDenied(s: TreeState, denied: boolean): TreeState {
  return s.denied === denied ? s : { ...s, denied }
}

export function withExpanded(s: TreeState, rel: string, on: boolean): TreeState {
  if (s.expanded.has(rel) === on) return s
  const expanded = new Set(s.expanded)
  if (on) expanded.add(rel)
  else expanded.delete(rel)
  return { ...s, expanded }
}

// Guarda el listado de una carpeta, ordenado. Con null se olvida (la carpeta ya no existe).
export function withEntries(s: TreeState, rel: string, list: DirEntry[] | null): TreeState {
  const entries = new Map(s.entries)
  if (list === null) entries.delete(rel)
  else entries.set(rel, [...list].sort(compareEntries))
  return { ...s, entries }
}

function rootEntry(root: string): DirEntry {
  return { name: root.split('/').filter(Boolean).pop() ?? root, kind: 'dir', ignored: false }
}

// Las filas que se ven, en orden: la raíz y, debajo, lo listado de cada carpeta
// desplegada cuyas carpetas de arriba también lo estén.
export function visibleRows(s: TreeState): TreeRow[] {
  const rows: TreeRow[] = [{ rel: '', depth: 0, entry: rootEntry(s.root) }]
  if (!s.expanded.has('')) return rows
  const walk = (dir: string, depth: number): void => {
    for (const entry of s.entries.get(dir) ?? []) {
      const rel = childRel(dir, entry.name)
      rows.push({ rel, depth, entry })
      if (entry.kind === 'dir' && s.expanded.has(rel)) walk(rel, depth + 1)
    }
  }
  walk('', 1)
  return rows
}

// La fila que se resalta para el archivo del editor activo: el archivo si se
// ve; si no, la carpeta plegada que lo contiene (la más cercana, que es la única
// visible de sus ancestros). null si no hay archivo o no está en lo listado.
// `rows` son las filas visibles de `s` que el explorador ya calculó: recorrer
// el árbol otra vez en cada dibujo (también al desplazar) costaría de más.
export function highlightedRel(s: TreeState, rows: TreeRow[], activeRel: string | null): string | null {
  if (activeRel === null) return null
  if (rows.some((r) => r.rel === activeRel)) return activeRel
  const folded = rows.find(
    (r) => r.entry.kind === 'dir' && !s.expanded.has(r.rel) && (r.rel === '' || activeRel.startsWith(`${r.rel}/`))
  )
  return folded ? folded.rel : null
}

// Las carpetas desplegadas que se ven, empezando por la raíz.
export function visibleDirs(s: TreeState): string[] {
  if (!s.expanded.has('')) return []
  const dirs = ['']
  for (const r of visibleRows(s)) if (r.entry.kind === 'dir' && r.rel !== '' && s.expanded.has(r.rel)) dirs.push(r.rel)
  return dirs
}

// Lo que hay que vigilar: las carpetas desplegadas que se ven del árbol a la
// vista (ninguna si no se ve un árbol) y los archivos abiertos en editores,
// dentro de los topes que acepta el proceso principal. Cada archivo lleva el
// hash que su editor conoce del disco (`hashOf`); mientras no lo leyó, nulo.
export function watchSetFor(
  s: TreeState | null,
  editors: EditorTab[],
  hashOf: (id: EditorTab['id']) => string | null = () => null
): WatchSet {
  return {
    root: s?.root ?? null,
    dirs: s ? visibleDirs(s).slice(0, MAX_WATCH_DIRS) : [],
    files: editors
      .filter((e) => !e.log)
      .slice(0, MAX_WATCH_FILES)
      .map((e) => ({ root: e.root, rel: e.rel, hash: hashOf(e.id) }))
  }
}

// Los árboles se recuerdan por raíz mientras TermIA está abierta: al volver a
// un proyecto se ve como se dejó. Solo los de las últimas raíces usadas.
const trees = new RootMemory<TreeState>()
const listeners = new Set<() => void>()

export function treeFor(root: string): TreeState {
  let s = trees.get(root)
  if (!s) trees.set(root, (s = newTree(root)))
  return s
}

export function updateTree(root: string, change: (s: TreeState) => TreeState): void {
  const before = treeFor(root)
  const after = change(before)
  if (after === before) return
  trees.set(root, after)
  for (const listener of listeners) listener()
}

export function subscribeTrees(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useTree(root: string): TreeState {
  return useSyncExternalStore(subscribeTrees, () => treeFor(root))
}
