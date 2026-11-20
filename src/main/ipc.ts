import { ipcMain, shell, type WebContents } from 'electron'
import type { ProjectResolver } from './projects/ProjectResolver'
import type { PtyManager } from './pty/PtyManager'
import {
  InvalidInputError,
  asAbsolutePath,
  asConsoleId,
  asDimension,
  asExternalUrl,
  asNonNegativeInt,
  asPtyInput,
  asSpawnRequest
} from './validate'

export type SenderCheck = (sender: WebContents) => boolean

// Registra un canal de una vía. Los mensajes de otro remitente se ignoran y los
// inválidos se descartan sin tumbar el proceso principal.
function onChannel(isTrusted: SenderCheck, channel: string, fn: (...args: unknown[]) => void): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (!isTrusted(event.sender)) return
    try {
      fn(...args)
    } catch (err) {
      if (!(err instanceof InvalidInputError)) console.error(`[ipc] ${channel}:`, err)
    }
  })
}

// Registra un canal con respuesta. Un error llega a la interfaz como promesa rechazada.
function handleChannel(isTrusted: SenderCheck, channel: string, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!isTrusted(event.sender)) throw new Error('remitente no autorizado')
    return fn(...args)
  })
}

export function registerAppIpc(
  isTrusted: SenderCheck,
  deps: { closeWindow: () => void; setBusyCount: (n: number) => void }
): void {
  onChannel(isTrusted, 'app:openExternal', (url) => {
    void shell.openExternal(asExternalUrl(url))
  })
  onChannel(isTrusted, 'app:closeWindow', () => deps.closeWindow())
  onChannel(isTrusted, 'app:setBusyCount', (n) => deps.setBusyCount(asNonNegativeInt(n)))
}

export function registerProjectsIpc(resolver: ProjectResolver, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'projects:resolve', (cwd) => resolver.resolve(asAbsolutePath(cwd)))
}

export function registerPtyIpc(manager: PtyManager, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'pty:spawn', (req) => manager.spawn(asSpawnRequest(req)))
  handleChannel(isTrusted, 'pty:foreground', (id) => manager.foregroundProcess(asConsoleId(id)))
  onChannel(isTrusted, 'pty:write', (id, data) => manager.write(asConsoleId(id), asPtyInput(data)))
  onChannel(isTrusted, 'pty:resize', (id, cols, rows) =>
    manager.resize(asConsoleId(id), asDimension(cols), asDimension(rows))
  )
  onChannel(isTrusted, 'pty:kill', (id) => manager.kill(asConsoleId(id)))
  onChannel(isTrusted, 'pty:ack', (id, chars) => manager.ack(asConsoleId(id), asNonNegativeInt(chars)))
}
