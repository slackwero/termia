import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ConsoleId } from '../../shared/types'

export interface OpenFolderDeps {
  shellPid: (id: ConsoleId) => number | undefined
  // Carpeta actual de ese proceso (lsof), o null si no se pudo saber.
  shellCwd: (pid: number) => Promise<string | null>
  isBundle: (dir: string) => Promise<boolean>
  // shell.openPath: devuelve '' si abrió, o el texto del error.
  open: (dir: string) => Promise<string>
  reveal: (dir: string) => void
}

// «Abrir en Finder» del menú de una consola. La carpeta no la manda la interfaz:
// se le pregunta a la shell de esa consola, así la interfaz no puede pedir que se
// abra cualquier ruta, y una sesión ssh no hace abrir una ruta remota.
export async function openConsoleFolder(deps: OpenFolderDeps, id: ConsoleId): Promise<void> {
  const pid = deps.shellPid(id)
  if (pid === undefined) return
  const dir = await deps.shellCwd(pid)
  if (!dir) return
  // Abrir una .app la lanzaría: se muestra seleccionada en su carpeta.
  if (await deps.isBundle(dir)) {
    deps.reveal(dir)
    return
  }
  const error = await deps.open(dir)
  if (error) console.error('[consolas] abrir en el Finder:', error)
}

// Una app, un framework o un plugin de macOS: carpeta con Contents/Info.plist.
export async function isBundle(dir: string): Promise<boolean> {
  try {
    return (await stat(join(dir, 'Contents', 'Info.plist'))).isFile()
  } catch {
    return false
  }
}
