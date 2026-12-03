import { useSyncExternalStore } from 'react'

// Lo plegado y desplegado a mano en la vista GitLab. Un grupo de consola sin
// tocar sigue a la consola activa (abierto si es la suya); un repo sin tocar va
// abierto. Lo elegido se recuerda entre aperturas, como el ancho de los paneles.

export interface FoldStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

// true = abierto. La clave de un repo es `${carpeta}\u0000${proyecto}`.
export interface Folds {
  groups: ReadonlyMap<string, boolean>
  repos: ReadonlyMap<string, boolean>
}

const KEY = 'termia.gitlabPlegado'
const MAX_GROUPS = 200
const MAX_REPOS = 400

const repoKey = (folder: string, project: string): string => `${folder}\u0000${project}`

function pairs(x: unknown): Map<string, boolean> {
  const out = new Map<string, boolean>()
  if (!Array.isArray(x)) return out
  for (const p of x) if (Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'boolean') out.set(p[0], p[1])
  return out
}

// Lo guardado, o nada tocado si no hay almacenamiento o lo guardado no se entiende.
export function readFolds(storage: FoldStorage | null): Folds {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(KEY) ?? 'null')
    if (raw && typeof raw === 'object') {
      const o = raw as { grupos?: unknown; repos?: unknown }
      return { groups: pairs(o.grupos), repos: pairs(o.repos) }
    }
  } catch {
    // Sin almacenamiento o con algo ilegible: nada tocado.
  }
  return { groups: new Map(), repos: new Map() }
}

export function saveFolds(storage: FoldStorage | null, f: Folds): void {
  try {
    storage?.setItem(KEY, JSON.stringify({ grupos: [...f.groups], repos: [...f.repos] }))
  } catch {
    // Sin almacenamiento, dura lo que dure la ventana.
  }
}

// Lo tocado pasa al final; con el tope lleno sale lo tocado hace más tiempo.
function touched(m: ReadonlyMap<string, boolean>, key: string, open: boolean, max: number): Map<string, boolean> {
  const next = new Map(m)
  next.delete(key)
  next.set(key, open)
  while (next.size > max) next.delete(next.keys().next().value!)
  return next
}

export function withGroup(f: Folds, folder: string, open: boolean): Folds {
  return { ...f, groups: touched(f.groups, folder, open, MAX_GROUPS) }
}

export function withRepo(f: Folds, folder: string, project: string, open: boolean): Folds {
  return { ...f, repos: touched(f.repos, repoKey(folder, project), open, MAX_REPOS) }
}

export function isGroupOpen(f: Folds, folder: string, active: boolean): boolean {
  return f.groups.get(folder) ?? active
}

export function isRepoOpen(f: Folds, folder: string, project: string): boolean {
  return f.repos.get(repoKey(folder, project)) ?? true
}

function storage(): FoldStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

let folds: Folds | null = null
const listeners = new Set<() => void>()

function current(): Folds {
  folds ??= readFolds(storage())
  return folds
}

function update(next: Folds): void {
  folds = next
  saveFolds(storage(), next)
  for (const l of listeners) l()
}

export function setGroupOpen(folder: string, open: boolean): void {
  update(withGroup(current(), folder, open))
}

export function setRepoOpen(folder: string, project: string, open: boolean): void {
  update(withRepo(current(), folder, project, open))
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useGitlabFolds(): Folds {
  return useSyncExternalStore(subscribe, current)
}
