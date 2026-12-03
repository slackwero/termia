import { isAbsolute } from 'node:path'
import { readJson, writeJsonAtomic } from '../store/jsonFile'

const MAX_FOLDERS = 200
const MAX_ENTRIES = 50
const PROJECT_PATH = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/

interface Folder {
  seguidos: Array<{ clon: string; proyecto: string }>
  ocultos: string[]
}

interface FileShape {
  version: 1
  carpetas: Record<string, Folder>
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isProject = (x: unknown): x is string => typeof x === 'string' && x.length <= 255 && PROJECT_PATH.test(x) && !x.split('/').includes('..')
const isPath = (x: unknown): x is string => typeof x === 'string' && x.length <= 4096 && isAbsolute(x)

const isShape = (x: unknown): x is FileShape => isRecord(x) && x.version === 1 && isRecord(x.carpetas)

// Lo que el usuario hace a mano en la vista GitLab, por carpeta de consola: los
// repos que sigue (un clon local y su proyecto) y los que ocultó. Nada de lo que
// sale de las conversaciones de Claude se guarda aquí.
export class FollowStore {
  private data = new Map<string, Folder>()
  // Las escrituras van en fila: dos a la vez compartirían el archivo temporal.
  private writing: Promise<void> = Promise.resolve()

  constructor(private readonly d: { file: string }) {}

  async load(): Promise<void> {
    const raw = await readJson<FileShape>(this.d.file, isShape, { version: 1, carpetas: {} })
    this.data = new Map()
    for (const [folder, value] of Object.entries(raw.carpetas)) {
      if (this.data.size >= MAX_FOLDERS) break
      if (!isPath(folder) || !isRecord(value)) continue
      const seguidos = (Array.isArray(value.seguidos) ? value.seguidos : [])
        .filter((e): e is { clon: string; proyecto: string } => isRecord(e) && isPath(e.clon) && isProject(e.proyecto))
        .map((e) => ({ clon: e.clon, proyecto: e.proyecto }))
        .slice(-MAX_ENTRIES)
      const ocultos = (Array.isArray(value.ocultos) ? value.ocultos : []).filter(isProject).slice(-MAX_ENTRIES)
      this.data.set(folder, { seguidos, ocultos })
    }
  }

  followed(folder: string): Array<{ clone: string; project: string }> {
    return (this.data.get(folder)?.seguidos ?? []).map((e) => ({ clone: e.clon, project: e.proyecto }))
  }

  hidden(folder: string): Set<string> {
    return new Set(this.data.get(folder)?.ocultos ?? [])
  }

  async follow(folder: string, clone: string, project: string): Promise<void> {
    const f = this.folder(folder)
    f.seguidos = [...f.seguidos.filter((e) => e.proyecto !== project), { clon: clone, proyecto: project }].slice(-MAX_ENTRIES)
    f.ocultos = f.ocultos.filter((p) => p !== project)
    await this.save()
  }

  async hide(folder: string, project: string): Promise<void> {
    const f = this.folder(folder)
    f.seguidos = f.seguidos.filter((e) => e.proyecto !== project)
    f.ocultos = [...f.ocultos.filter((p) => p !== project), project].slice(-MAX_ENTRIES)
    await this.save()
  }

  private folder(folder: string): Folder {
    let f = this.data.get(folder)
    if (!f) {
      f = { seguidos: [], ocultos: [] }
      this.data.set(folder, f)
      // La carpeta más vieja sale primero si se pasa del tope.
      while (this.data.size > MAX_FOLDERS) this.data.delete(this.data.keys().next().value!)
    }
    return f
  }

  private save(): Promise<void> {
    const write = async (): Promise<void> => {
      // Cada escritura guarda el estado de ese momento, con todos los cambios anteriores.
      const carpetas: Record<string, Folder> = {}
      for (const [k, v] of this.data) if (v.seguidos.length > 0 || v.ocultos.length > 0) carpetas[k] = v
      await writeJsonAtomic(this.d.file, { version: 1, carpetas }, { mode: 0o600 })
    }
    const next = this.writing.then(write, write)
    this.writing = next.catch(() => undefined)
    return next
  }
}
