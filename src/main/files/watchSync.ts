import type { WatchSet } from '../../shared/files'
import type { FileWatcher } from './FileWatcher'
import { resolveInside } from './paths'
import type { RootRegistry } from './RootRegistry'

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

// Aplica los conjuntos que pide la interfaz, uno tras otro: fijar y soltar
// raíces no se mezcla. Si mientras uno espera llega otro más nuevo, el viejo se
// descarta. Las raíces de los archivos abiertos quedan fijadas mientras estén
// en el conjunto, para que el editor siga pudiendo guardar si su shell se cierra.
// Devuelve la promesa de la aplicación de ese conjunto (para las pruebas).
export function createWatchSync(deps: WatchSyncDeps): (set: WatchSet) => Promise<void> {
  const fijadas = new Set<string>()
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
        const roots = new Set(filtrado.files.map((f) => f.root))
        for (const r of roots) if (!fijadas.has(r)) await deps.roots.pin(r)
        for (const r of fijadas) if (!roots.has(r)) await deps.roots.unpin(r)
        fijadas.clear()
        for (const r of roots) fijadas.add(r)
        deps.watcher.set(filtrado)
      })
      .catch((err) => console.error('[files] watch:', err))
    return cola
  }
}
