import type { FileWrite, WatchSet } from '../../shared/files'
import type { FileService } from './FileService'
import type { FileWatcher } from './FileWatcher'
import { resolveInside } from './paths'
import type { RootRegistry } from './RootRegistry'

// Guarda y, si se guardó, le pasa el hash nuevo a la vigilancia de ese archivo
// en el acto: el evento del propio guardado no debe avisar de un cambio.
export async function saveAndNote(
  deps: { files: Pick<FileService, 'write'>; watcher: Pick<FileWatcher, 'noteSaved'> },
  root: string,
  rel: string,
  text: string,
  expectedHash: string | null
): Promise<FileWrite> {
  const r = await deps.files.write(root, rel, text, expectedHash)
  if (r.status === 'saved') deps.watcher.noteSaved(root, rel, r.hash)
  return r
}

export interface WatchSyncDeps {
  roots: Pick<RootRegistry, 'isAllowed' | 'pin' | 'unpin'>
  watcher: Pick<FileWatcher, 'set'>
}

// Deja del conjunto pedido solo lo que está dentro de una raíz permitida.
export async function permitido(roots: Pick<RootRegistry, 'isAllowed'>, set: WatchSet): Promise<WatchSet> {
  const rootOk = new Map<string, boolean>()
  const allowed = async (root: string): Promise<boolean> => {
    let ok = rootOk.get(root)
    if (ok === undefined) {
      ok = await roots.isAllowed(root)
      rootOk.set(root, ok)
    }
    return ok
  }
  const dirs: string[] = []
  if (set.root !== null && (await allowed(set.root))) {
    for (const rel of set.dirs) if (await resolveInside(set.root, rel)) dirs.push(rel)
  }
  const files: WatchSet['files'] = []
  for (const f of set.files) {
    if ((await allowed(f.root)) && (await resolveInside(f.root, f.rel))) files.push(f)
  }
  return { root: set.root, dirs, files }
}

// Los pines de las raíces de los archivos abiertos. Cada grafía cruda recuerda
// la clave canónica con que se fijó, para soltar esa misma aunque la carpeta se
// mueva; y cada clave cuenta cuántas grafías la usan, para no soltarla mientras
// otra grafía de la misma carpeta siga en el conjunto.
export class PinCount {
  private readonly keyOf = new Map<string, string>()
  private readonly uses = new Map<string, number>()

  constructor(private readonly roots: Pick<RootRegistry, 'pin' | 'unpin'>) {}

  // Deja fijadas exactamente las raíces de `wanted`. Primero fija lo nuevo y
  // después suelta lo viejo: una carpeta que cambia de grafía no queda suelta ni un momento.
  async sync(wanted: Set<string>): Promise<void> {
    for (const raw of wanted) {
      if (this.keyOf.has(raw)) continue
      const key = await this.roots.pin(raw)
      this.keyOf.set(raw, key)
      this.uses.set(key, (this.uses.get(key) ?? 0) + 1)
    }
    for (const [raw, key] of this.keyOf) {
      if (wanted.has(raw)) continue
      this.keyOf.delete(raw)
      const quedan = (this.uses.get(key) ?? 1) - 1
      if (quedan > 0) {
        this.uses.set(key, quedan)
      } else {
        this.uses.delete(key)
        this.roots.unpin(key)
      }
    }
  }
}

// Aplica los conjuntos que pide la interfaz, uno tras otro: fijar y soltar
// raíces no se mezcla. Si mientras uno espera llega otro más nuevo, el viejo se
// descarta. Las raíces de los archivos abiertos quedan fijadas mientras estén
// en el conjunto, para que el editor siga pudiendo guardar si su shell se cierra.
// Devuelve la promesa de la aplicación de ese conjunto (para las pruebas).
export function createWatchSync(deps: WatchSyncDeps): (set: WatchSet) => Promise<void> {
  const pins = new PinCount(deps.roots)
  let version = 0
  let cola: Promise<void> = Promise.resolve()
  return (set) => {
    const mia = ++version
    cola = cola
      .then(async () => {
        // Llegó un conjunto más nuevo mientras este esperaba.
        if (mia !== version) return
        const filtrado = await permitido(deps.roots, set)
        if (mia !== version) return
        await pins.sync(new Set(filtrado.files.map((f) => f.root)))
        deps.watcher.set(filtrado)
      })
      .catch((err) => console.error('[files] watch:', err))
    return cola
  }
}
