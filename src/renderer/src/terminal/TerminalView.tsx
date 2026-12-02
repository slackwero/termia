import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef } from 'react'
import { binaryStringToBytes, splitForPty } from '../../../shared/ptyInput'
import type { ConsoleId } from '../../../shared/types'
import { appStore, useAppState } from '../state/store'
import { installIntegration } from './integration'
import { attachTerminal } from './registry'

// La interfaz confirma la salida en tramos de este tamaño. Debe ser menor que
// el umbral de reanudación del proceso principal (5 000).
const ACK_CHUNK = 5_000

const THEME = {
  background: '#0F1115',
  foreground: '#E6E8EB',
  cursor: '#4FD1C5',
  cursorAccent: '#0F1115',
  selectionBackground: '#3A4A5C',
  black: '#1A1E24',
  red: '#F5876B',
  green: '#6FD59A',
  yellow: '#F2B366',
  blue: '#79B8FF',
  magenta: '#C792EA',
  cyan: '#4FD1C5',
  white: '#C3CBD5',
  brightBlack: '#5B636E',
  brightRed: '#FF9E7A',
  brightGreen: '#8BD17C',
  brightYellow: '#E6D36A',
  brightBlue: '#A5CDFF',
  brightMagenta: '#D9B3F0',
  brightCyan: '#7FE3DA',
  brightWhite: '#F5F7FA',
  scrollbarSliderBackground: 'rgba(138, 147, 158, 0.25)',
  scrollbarSliderHoverBackground: 'rgba(138, 147, 158, 0.4)',
  scrollbarSliderActiveBackground: 'rgba(138, 147, 158, 0.55)'
}

export function TerminalView({ id, nonce, active }: { id: ConsoleId; nonce: string; active: boolean }): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const fontSize = useAppState((s) => s.settings.settings.fontSize)
  const lineHeight = useAppState((s) => s.settings.settings.lineHeight)
  const cursorBlink = useAppState((s) => s.settings.settings.cursorBlink)
  const scrollback = useAppState((s) => s.settings.settings.scrollback)

  // Un cambio en Configuración llega en vivo a las consolas abiertas, que se
  // reajustan a su espacio (otro tamaño de letra cambia filas y columnas).
  useEffect(() => {
    const term = termRef.current
    if (!term) return
    if (term.options.fontSize !== fontSize) term.options.fontSize = fontSize
    if (term.options.lineHeight !== lineHeight) term.options.lineHeight = lineHeight
    if (term.options.cursorBlink !== cursorBlink) term.options.cursorBlink = cursorBlink
    if (term.options.scrollback !== scrollback) term.options.scrollback = scrollback
    try {
      fitRef.current?.fit()
    } catch {
      // Oculta (otra pestaña activa): se ajusta al volver a verse.
    }
  }, [fontSize, lineHeight, cursorBlink, scrollback])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    // Tamaño de letra, interlineado (1,25 por omisión, un poco de aire como en
    // Warp), cursor y líneas guardadas: los de la pestaña Configuración.
    const prefs = appStore.getState().settings.settings
    const term = new Terminal({
      scrollback: prefs.scrollback,
      fontFamily: "'SF Mono', Menlo, monospace",
      fontSize: prefs.fontSize,
      lineHeight: prefs.lineHeight,
      cursorBlink: prefs.cursorBlink,
      allowProposedApi: true,
      theme: THEME,
      // Enlaces OSC 8 (ls --hyperlink, compiladores, etc.): al navegador, por el
      // mismo camino validado que los enlaces de texto. Sin esto, xterm.js muestra
      // un confirm() en inglés y luego intenta window.open, que la app bloquea.
      linkHandler: { activate: (_event, uri) => window.termia.openExternal(uri) }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.loadAddon(new WebLinksAddon((_event, uri) => window.termia.openExternal(uri)))
    term.open(el)

    if (window.termia.config.renderer === 'webgl') {
      try {
        const webgl = new WebglAddon()
        webgl.onContextLoss(() => webgl.dispose())
        term.loadAddon(webgl)
      } catch {
        // Sin WebGL, xterm.js sigue con el renderer DOM.
      }
    }

    const integration = installIntegration(term, (event) => appStore.dispatch(id, event), nonce, id)

    let unacked = 0
    const detach = attachTerminal(id, term, (data) => {
      term.write(data, () => {
        unacked += data.length
        if (unacked >= ACK_CHUNK) {
          window.termia.pty.ack(id, unacked)
          unacked = 0
        }
      })
    })
    // Un pegado grande va en trozos que caben en el IPC.
    const input = term.onData((data) => {
      for (const chunk of splitForPty(data)) window.termia.pty.write(id, chunk)
    })
    const binary = term.onBinary((data) => window.termia.pty.writeBinary(id, binaryStringToBytes(data)))
    const resize = term.onResize(({ cols, rows }) => {
      if (cols >= 1 && rows >= 1) window.termia.pty.resize(id, cols, rows)
    })

    // Una consola oculta mide 0: no se ajusta hasta que vuelva a verse.
    const fitIfVisible = (): void => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        try {
          fit.fit()
        } catch {
          // La terminal todavía no tiene medidas.
        }
      }
    }
    const observer = new ResizeObserver(fitIfVisible)
    observer.observe(el)
    fitIfVisible()

    termRef.current = term
    fitRef.current = fit
    return () => {
      observer.disconnect()
      input.dispose()
      binary.dispose()
      resize.dispose()
      integration.dispose()
      detach()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [id, nonce])

  useEffect(() => {
    if (!active) return
    const frame = requestAnimationFrame(() => {
      const el = containerRef.current
      if (el && el.clientWidth > 0) {
        try {
          fitRef.current?.fit()
        } catch {
          // Sin medidas todavía.
        }
      }
      termRef.current?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [active])

  return (
    <div
      ref={containerRef}
      className="terminal"
      data-testid="terminal"
      data-active={active ? 'true' : 'false'}
      style={{ display: active ? 'block' : 'none' }}
    />
  )
}
