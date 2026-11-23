import type { FSWatcher, watch as fsWatch } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { FilesChange, WatchSet } from '../../shared/files'

export interface FileWatcherDeps {
  watch: typeof fsWatch
  // Hash actual del archivo, o null si ya no existe.
  readHash: (root: string, rel: string) => Promise<string | null>
  emit: (e: FilesChange) => void
  debounceMs?: number
  maxWaitMs?: number
}

// Los eventos que esperan para avisar: `timer` vence tras la calma y
// `deadline`, a la espera máxima desde el primero.
interface Pending {
  timer: ReturnType<typeof setTimeout> | null
  deadline: ReturnType<typeof setTimeout> | null
}

interface DirWatch extends Pending {
  root: string
  rel: string
  handle: FSWatcher
}

interface FileEntry extends Pending {
  root: string
  rel: string
  known: string | null
  // Sube cada vez que `known` cambia desde fuera (la interfaz o un guardado):
  // una lectura que empezó antes no sabe si vio el disco de antes o de después.
  gen: number
}

interface ParentWatch {
  handle: FSWatcher
  files: Map<string, FileEntry>
}

const SEP = '\0'

// Vigila lo que la interfaz tiene a la vista: las carpetas abiertas del árbol y
// los archivos abiertos en el editor. Un watcher por carpeta (sin recursión) y
// los eventos se juntan hasta 150 ms de calma, pero nunca más de 500 ms desde
// el primero: un archivo que se escribe sin pausa (un registro) no deja ciega
// a la vigilancia. Un archivo solo avisa si su contenido cambió de verdad, así
// que guardar desde TermIA no provoca una recarga.
//
// Un archivo se vigila por su carpeta y no por sí mismo: un guardado atómico
// (escribir un temporal y renombrarlo) cambia el inodo y dejaría ciego a un
// watcher puesto sobre el archivo.
export class FileWatcher {
  private readonly dirs = new Map<string, DirWatch>()
  private readonly parents = new Map<string, ParentWatch>()
  private readonly debounceMs: number
  private readonly maxWaitMs: number
  private disposed = false

  constructor(private readonly deps: FileWatcherDeps) {
    this.debounceMs = deps.debounceMs ?? 150
    this.maxWaitMs = deps.maxWaitMs ?? 500
  }

  set(desired: WatchSet): void {
    if (this.disposed) return
    const wantDirs = new Map<string, { root: string; rel: string }>()
    if (desired.root !== null) {
      for (const rel of desired.dirs) wantDirs.set(desired.root + SEP + rel, { root: desired.root, rel })
    }
    for (const [key, d] of this.dirs) {
      if (wantDirs.has(key)) continue
      this.closeDir(d)
      this.dirs.delete(key)
    }
    for (const [key, w] of wantDirs) {
      if (this.dirs.has(key)) continue
      const d = this.openDir(w.root, w.rel)
      if (d) this.dirs.set(key, d)
    }

    // Archivos: se agrupan por carpeta contenedora.
    const wantFiles = new Map<string, Map<string, { root: string; rel: string; hash: string | null }>>()
    for (const f of desired.files) {
      const parentKey = f.root + SEP + dirname(f.rel)
      let group = wantFiles.get(parentKey)
      if (!group) wantFiles.set(parentKey, (group = new Map()))
      group.set(f.rel, f)
    }
    for (const [key, p] of this.parents) {
      const group = wantFiles.get(key)
      for (const [rel, entry] of p.files) {
        if (group?.has(rel)) continue
        this.cancel(entry)
        p.files.delete(rel)
      }
      if (!group) {
        p.handle.close()
        this.parents.delete(key)
      }
    }
    for (const [key, group] of wantFiles) {
      let p = this.parents.get(key)
      if (!p) {
        const [root, relDir] = key.split(SEP) as [string, string]
        const abierto = this.openParent(root, relDir)
        if (!abierto) continue
        this.parents.set(key, (p = abierto))
      }
      for (const [rel, f] of group) {
        const existing = p.files.get(rel)
        // El hash de la interfaz es la referencia más reciente: se adopta.
        if (existing) this.adopt(existing, f.hash)
        else p.files.set(rel, { root: f.root, rel, known: f.hash, gen: 0, timer: null, deadline: null })
      }
    }
  }

  // TermIA acaba de guardar el archivo con este hash: pasa a ser el conocido
  // ya, sin esperar a que la interfaz reenvíe el conjunto, así el evento de su
  // propio guardado no avisa de un cambio.
  noteSaved(root: string, rel: string, hash: string): void {
    const entry = this.parents.get(root + SEP + dirname(rel))?.files.get(rel)
    if (entry) this.adopt(entry, hash)
  }

  private adopt(entry: FileEntry, hash: string | null): void {
    if (entry.known === hash) return
    entry.known = hash
    entry.gen++
  }

  // Suelta todo y no vuelve a avisar: una lectura en vuelo encuentra su
  // archivo fuera de la lista y se descarta, y un set tardío no abre nada.
  dispose(): void {
    this.disposed = true
    for (const d of this.dirs.values()) this.closeDir(d)
    this.dirs.clear()
    for (const p of this.parents.values()) {
      for (const e of p.files.values()) this.cancel(e)
      p.files.clear()
      p.handle.close()
    }
    this.parents.clear()
  }

  private closeDir(d: DirWatch): void {
    this.cancel(d)
    d.handle.close()
  }

  // Un evento más: avisa tras la calma, o al cumplirse la espera máxima desde
  // el primero, lo que llegue antes.
  private bump(p: Pending, fire: () => void): void {
    const run = (): void => {
      this.cancel(p)
      fire()
    }
    if (p.timer) clearTimeout(p.timer)
    p.timer = setTimeout(run, this.debounceMs)
    p.deadline ??= setTimeout(run, this.maxWaitMs)
  }

  private cancel(p: Pending): void {
    if (p.timer) clearTimeout(p.timer)
    if (p.deadline) clearTimeout(p.deadline)
    p.timer = null
    p.deadline = null
  }

  private open(root: string, rel: string, onEvent: (name: string | null) => void): FSWatcher | null {
    try {
      const handle = this.deps.watch(join(root, rel), { persistent: false }, (_event, name) =>
        onEvent(name === null || name === undefined ? null : String(name))
      )
      // Un error posterior (la carpeta se borró) no debe tumbar el proceso.
      handle.on?.('error', () => undefined)
      return handle
    } catch {
      // La carpeta no existe o no se puede vigilar: se ignora.
      return null
    }
  }

  private openDir(root: string, rel: string): DirWatch | null {
    const d: DirWatch = { root, rel, handle: null as never, timer: null, deadline: null }
    const handle = this.open(root, rel, () => this.bump(d, () => this.deps.emit({ root, rel, kind: 'dir' })))
    if (!handle) return null
    d.handle = handle
    return d
  }

  private openParent(root: string, relDir: string): ParentWatch | null {
    const p: ParentWatch = { handle: null as never, files: new Map() }
    const handle = this.open(root, relDir, (name) => {
      for (const entry of p.files.values()) {
        if (name === null || basename(entry.rel) === name) this.schedule(p, entry)
      }
    })
    if (!handle) return null
    p.handle = handle
    return p
  }

  private schedule(p: ParentWatch, entry: FileEntry): void {
    this.bump(entry, () => void this.check(p, entry))
  }

  private async check(p: ParentWatch, entry: FileEntry): Promise<void> {
    const gen = entry.gen
    let hash: string | null
    try {
      hash = await this.deps.readHash(entry.root, entry.rel)
    } catch {
      return
    }
    // Pudo dejar de vigilarse mientras se leía.
    if (p.files.get(entry.rel) !== entry || hash === entry.known) return
    // El hash conocido cambió mientras se leía (TermIA guardó): lo leído puede
    // ser de antes. Se vuelve a leer en vez de avisar de algo viejo.
    if (entry.gen !== gen) {
      this.schedule(p, entry)
      return
    }
    entry.known = hash
    this.deps.emit({ root: entry.root, rel: entry.rel, kind: 'file', hash })
  }
}
