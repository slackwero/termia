export interface DirEntry {
  name: string
  kind: 'dir' | 'file' | 'link-outside' | 'link-broken'
  ignored: boolean
}

export type DirListing = { status: 'ok'; entries: DirEntry[] } | { status: 'not-allowed' } | { status: 'missing' }

export type FileRead =
  | { status: 'ok'; text: string; hash: string }
  | { status: 'too-big'; size: number }
  | { status: 'binary' }
  | { status: 'missing' }
  | { status: 'not-allowed' }

export type FileWrite =
  | { status: 'saved'; hash: string }
  | { status: 'conflict'; diskHash: string | null }
  | { status: 'not-allowed' }
  | { status: 'error' }

// Por encima de este tamaño el editor no abre el archivo.
export const MAX_EDIT_BYTES = 2 * 1024 * 1024

// Carpetas primero; dentro de cada grupo, por nombre sin distinguir mayúsculas ni acentos.
export function compareEntries(a: DirEntry, b: DirEntry): number {
  const da = a.kind === 'dir' ? 0 : 1
  const db = b.kind === 'dir' ? 0 : 1
  if (da !== db) return da - db
  return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
}
