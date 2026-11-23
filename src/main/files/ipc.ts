import { handleChannel, onChannel, type SenderCheck } from '../ipc'
import { asEditorText, asOptionalHash, asRelPath, asRootPath, asWatchSet } from '../validate'
import type { FileService } from './FileService'
import type { FileWatcher } from './FileWatcher'
import { resolveInside } from './paths'
import type { RootRegistry } from './RootRegistry'
import { createWatchSync, saveAndNote } from './watchSync'

export interface FilesIpcDeps {
  files: FileService
  roots: RootRegistry
  watcher: FileWatcher
  // Muestra una ruta ya resuelta en el Finder.
  reveal: (abs: string) => void
}

export function registerFilesIpc(deps: FilesIpcDeps, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'files:list', (root, rel) => deps.files.list(asRootPath(root), asRelPath(rel)))
  handleChannel(isTrusted, 'files:read', (root, rel) => deps.files.read(asRootPath(root), asRelPath(rel)))
  handleChannel(isTrusted, 'files:write', (root, rel, text, expectedHash) =>
    saveAndNote(deps, asRootPath(root), asRelPath(rel), asEditorText(text), asOptionalHash(expectedHash))
  )

  const applyWatch = createWatchSync({ roots: deps.roots, watcher: deps.watcher })
  onChannel(isTrusted, 'files:watch', (raw) => {
    void applyWatch(asWatchSet(raw))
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
