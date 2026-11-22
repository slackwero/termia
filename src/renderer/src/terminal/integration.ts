import type { IDisposable, IMarker, Terminal } from '@xterm/xterm'
import { decodeOsc7 } from '../../../shared/osc'
import type { ConsoleId } from '../../../shared/types'
import { formatDuration, type ConsoleEvent } from '../state/consoleState'
import { parseProgramStatus, PROBE_REPLY } from './claudeStatus'
import { readCommandOutput, setLastOutput } from './commandOutput'
import { parseCommandLine, parseMark, parseSecretsMark } from './marks'

// Lee las marcas de la integración de shell y las convierte en eventos de la
// consola, incluidos los secretos cargados (633;S). Solo cuentan las que traen el nonce de esta consola. También dibuja
// la marca de cada comando en el margen: verde si salió con 0, naranja si no,
// con el código y la duración al pasar el mouse.
export function installIntegration(
  term: Terminal,
  dispatch: (e: ConsoleEvent) => void,
  nonce: string,
  id: ConsoleId
): IDisposable {
  let promptMarker: IMarker | undefined
  // Dónde empieza la salida del comando en curso (133;C).
  let outputStart: IMarker | undefined
  let startedAt: number | null = null
  const disposables: IDisposable[] = []

  const decorate = (marker: IMarker | undefined, exitCode: number, durationMs: number | null): void => {
    if (!marker || marker.isDisposed) return
    const decoration = term.registerDecoration({ marker, x: 0, width: 1, height: 1 })
    decoration?.onRender((el) => {
      el.classList.add('cmd-mark', exitCode === 0 ? 'cmd-mark--ok' : 'cmd-mark--fail')
      el.title = durationMs === null ? `salió con ${exitCode}` : `salió con ${exitCode} · ${formatDuration(durationMs)}`
    })
  }

  // La salida del comando que acaba de terminar, o null si no se puede leer:
  // usó la pantalla alternativa (vim, htop) o el marcador ya salió del búfer.
  const captureOutput = (): string | null => {
    const buffer = term.buffer.active
    if (buffer.type !== 'normal' || !outputStart || outputStart.isDisposed || outputStart.line < 0) return null
    return readCommandOutput(buffer, outputStart.line, buffer.baseY + buffer.cursorY)
  }

  disposables.push(
    term.parser.registerOscHandler(133, (data) => {
      const mark = parseMark(data, nonce)
      if (mark?.type === 'promptStart') {
        promptMarker = term.registerMarker(0)
        dispatch({ type: 'promptStart' })
      } else if (mark?.type === 'commandStart') {
        startedAt = Date.now()
        outputStart?.dispose()
        outputStart = term.registerMarker(0)
        dispatch({ type: 'commandStart', at: startedAt })
      } else if (mark?.type === 'commandEnd') {
        const at = Date.now()
        decorate(promptMarker, mark.exitCode, startedAt === null ? null : at - startedAt)
        startedAt = null
        setLastOutput(id, captureOutput())
        outputStart?.dispose()
        outputStart = undefined
        dispatch({ type: 'commandEnd', exitCode: mark.exitCode, at })
      }
      return true
    })
  )

  disposables.push(
    term.parser.registerOscHandler(7, (data) => {
      const cwd = decodeOsc7(data)
      if (cwd) dispatch({ type: 'cwd', cwd })
      return true
    })
  )

  disposables.push(
    term.parser.registerOscHandler(633, (data) => {
      if (data.startsWith('S;')) {
        const secrets = parseSecretsMark(data, nonce)
        if (secrets !== null) dispatch({ type: 'secrets', secrets })
        return true
      }
      const commandLine = parseCommandLine(data, nonce)
      if (commandLine !== null) dispatch({ type: 'commandLine', commandLine })
      return true
    })
  )

  // El protocolo de estado de Claude Code (OSC 7501, ver claudeStatus.ts). Claude
  // pregunta si la terminal lo soporta y cierra la pregunta con DA1: la respuesta
  // debe salir antes que la de DA1, así que va por el mismo camino que las
  // respuestas de xterm.js (term.input → onData) y dentro de este handler.
  let answering = false
  disposables.push(
    term.parser.registerOscHandler(7501, (data) => {
      if (data === '?') {
        answering = true
        try {
          term.input(PROBE_REPLY, false)
        } finally {
          answering = false
        }
        return true
      }
      const status = parseProgramStatus(data)
      if (status) dispatch({ type: 'claudeStatus', status })
      return true
    })
  )

  // La respuesta a Claude no es algo que escribió el usuario.
  disposables.push(
    term.onData(() => {
      if (!answering) dispatch({ type: 'userInput' })
    })
  )

  return {
    dispose: () => {
      for (const d of disposables) d.dispose()
    }
  }
}
