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
  // Existe, pero no se pudo leer: sin permiso u otro error del disco.
  | { status: 'unreadable' }
  | { status: 'not-allowed' }

export type FileWrite =
  | { status: 'saved'; hash: string }
  | { status: 'conflict'; diskHash: string | null }
  | { status: 'not-allowed' }
  // El archivo existe pero no tiene permiso de escritura: no se reemplaza.
  | { status: 'read-only' }
  | { status: 'error' }

// Por encima de este tamaño el editor no abre el archivo.
export const MAX_EDIT_BYTES = 2 * 1024 * 1024

// Un solo comparador para todos los nombres. `localeCompare` con idioma y
// opciones arma uno nuevo en cada llamada: ordenar una carpeta de 5000
// archivos así tarda unos 60 ms, y con este, unos 3.
const byName = new Intl.Collator('es', { sensitivity: 'base' })

// Carpetas primero; dentro de cada grupo, por nombre sin distinguir mayúsculas ni acentos.
// Un enlace que sale de la raíz (o roto) va entre los archivos aunque apunte a
// una carpeta: no se sigue, así que no se sabe qué es.
export function compareEntries(a: DirEntry, b: DirEntry): number {
  const da = a.kind === 'dir' ? 0 : 1
  const db = b.kind === 'dir' ? 0 : 1
  if (da !== db) return da - db
  return byName.compare(a.name, b.name)
}

// Lo que la interfaz quiere vigilar. `root` es la raíz del proyecto de las
// carpetas; cada archivo abierto trae su propia raíz y el hash con el que lo leyó.
export type WatchSet = {
  root: string | null
  dirs: string[]
  files: Array<{ root: string; rel: string; hash: string | null }>
}

// Un cambio en disco. Un `hash` nulo significa que el archivo se borró.
export type FilesChange =
  | { root: string; rel: string; kind: 'dir' }
  | { root: string; rel: string; kind: 'file'; hash: string | null }

export const MAX_WATCH_DIRS = 500
export const MAX_WATCH_FILES = 100
