import type { IDisposable, IMarker, Terminal } from '@xterm/xterm'
import { decodeOsc7, parseOsc633 } from '../../../shared/osc'
import { formatDuration, type ConsoleEvent } from '../state/consoleState'

// Lee las marcas de la integración de shell y las convierte en eventos de la
// consola. También dibuja la marca de cada comando en el margen: verde si salió
// con 0, naranja si no, con el código y la duración al pasar el mouse.
export function installIntegration(term: Terminal, dispatch: (e: ConsoleEvent) => void): IDisposable {
  let promptMarker: IMarker | undefined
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

  disposables.push(
    term.parser.registerOscHandler(133, (data) => {
      const [kind, arg] = data.split(';')
      if (kind === 'A') {
        promptMarker = term.registerMarker(0)
        dispatch({ type: 'promptStart' })
      } else if (kind === 'C') {
        startedAt = Date.now()
        dispatch({ type: 'commandStart', at: startedAt })
      } else if (kind === 'D') {
        const parsed = Number.parseInt(arg ?? '', 10)
        const exitCode = Number.isFinite(parsed) ? parsed : 0
        decorate(promptMarker, exitCode, startedAt === null ? null : Date.now() - startedAt)
        startedAt = null
        dispatch({ type: 'commandEnd', exitCode })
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
      const parsed = parseOsc633(data)
      if (parsed) dispatch({ type: 'commandLine', commandLine: parsed.commandLine })
      return true
    })
  )

  disposables.push(term.onData(() => dispatch({ type: 'userInput' })))

  return {
    dispose: () => {
      for (const d of disposables) d.dispose()
    }
  }
}
