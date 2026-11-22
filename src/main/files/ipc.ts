import type { WatchSet } from '../../shared/files'
import { handleChannel, onChannel, type SenderCheck } from '../ipc'
import { asEditorText, asOptionalHash, asRelPath, asRootPath, asWatchSet } from '../validate'
import type { FileService } from './FileService'
import type { FileWatcher } from './FileWatcher'
import { resolveInside } from './paths'
import type { RootRegistry } from './RootRegistry'

export interface FilesIpcDeps {
  files: FileService
  roots: RootRegistry
  watcher: FileWatcher
  // Muestra una ruta ya resuelta en el Finder.
  reveal: (abs: string) => void
}

// Deja del conjunto pedido solo lo que está dentro de una raíz permitida.
async function permitido(deps: FilesIpcDeps, set: WatchSet): Promise<WatchSet> {
  const rootOk = new Map<string, boolean>()
  const allowed = async (root: string): Promise<boolean> => {
    let ok = rootOk.get(root)
    if (ok === undefined) {
      ok = await deps.roots.isAllowed(root)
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

export function registerFilesIpc(deps: FilesIpcDeps, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'files:list', (root, rel) => deps.files.list(asRootPath(root), asRelPath(rel)))
  handleChannel(isTrusted, 'files:read', (root, rel) => deps.files.read(asRootPath(root), asRelPath(rel)))
  handleChannel(isTrusted, 'files:write', (root, rel, text, expectedHash) =>
    deps.files.write(asRootPath(root), asRelPath(rel), asEditorText(text), asOptionalHash(expectedHash))
  )

  // Las raíces de los archivos abiertos quedan fijadas mientras estén en el
  // conjunto, para que el editor siga pudiendo guardar si su shell se cierra.
  const fijadas = new Set<string>()
  let version = 0
  // Los conjuntos se aplican uno tras otro: fijar y soltar raíces no se mezcla.
  let cola: Promise<void> = Promise.resolve()
  onChannel(isTrusted, 'files:watch', (raw) => {
    const set = asWatchSet(raw)
    const mia = ++version
    cola = cola
      .then(async () => {
        // Llegó un conjunto más nuevo mientras este esperaba.
        if (mia !== version) return
        const filtrado = await permitido(deps, set)
        if (mia !== version) return
        const roots = new Set(filtrado.files.map((f) => f.root))
        for (const r of roots) if (!fijadas.has(r)) await deps.roots.pin(r)
        for (const r of fijadas) if (!roots.has(r)) await deps.roots.unpin(r)
        fijadas.clear()
        for (const r of roots) fijadas.add(r)
        deps.watcher.set(filtrado)
      })
      .catch((err) => console.error('[files] watch:', err))
  })

  onChannel(isTrusted, 'files:reveal', (root, rel) => {
    const r = asRootPath(root)
    const p = asRelPath(rel)
    void (async () => {
      if (!(await deps.roots.isAllowed(r))) return
      const target = await resolveInside(r, p)
      if (target) deps.reveal(target.abs)
    })().catch((err) => console.error('[files] reveal:', err))
  })
}
