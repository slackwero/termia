import { useCallback, useEffect, useRef, useState } from 'react'
import {
  SIDEBAR_DEFAULT,
  SIDEBAR_MIN,
  TOOLS_DEFAULT,
  TOOLS_MIN,
  clampPaneWidths,
  maxPaneWidth,
  readSidebarWidth,
  readToolsWidth,
  saveSidebarWidth,
  saveToolsWidth,
  type WidthStorage
} from '../state/sidebarWidth'

const KEY_STEP = 16
const KEY_STEP_BIG = 64

function storage(): WidthStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export interface PaneWidths {
  sidebar: number
  panel: number
  // El mayor ancho que se puede pedir a cada uno con esta ventana y el otro a la vista.
  sidebarMax: number
  panelMax: number
  setSidebar: (width: number, save: boolean) => void
  setPanel: (width: number, save: boolean) => void
}

// Los anchos elegidos para la barra lateral y el panel de herramientas, ajustados
// a la ventana actual y a cuál de los dos se ve. Si la ventana se achica, el
// panel cede primero y después la barra; al agrandarla, recuperan lo elegido.
export function usePaneWidths(sidebarVisible: boolean, panelVisible: boolean): PaneWidths {
  const [wantedSidebar, setWantedSidebar] = useState(() => {
    const s = storage()
    return s ? readSidebarWidth(s) : SIDEBAR_DEFAULT
  })
  const [wantedPanel, setWantedPanel] = useState(() => {
    const s = storage()
    return s ? readToolsWidth(s) : TOOLS_DEFAULT
  })
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const onResize = (): void => setWindowWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const sidebarMax = maxPaneWidth('sidebar', panelVisible ? wantedPanel : null, windowWidth)
  const panelMax = maxPaneWidth('panel', sidebarVisible ? wantedSidebar : null, windowWidth)
  // Lo que se guarda es lo que se ve: se limita al máximo de ahora.
  const setSidebar = useCallback(
    (width: number, save: boolean): void => {
      const next = Math.round(Math.min(sidebarMax, Math.max(SIDEBAR_MIN, width)))
      setWantedSidebar(next)
      const s = save ? storage() : null
      if (s) saveSidebarWidth(s, next)
    },
    [sidebarMax]
  )
  const setPanel = useCallback(
    (width: number, save: boolean): void => {
      const next = Math.round(Math.min(panelMax, Math.max(TOOLS_MIN, width)))
      setWantedPanel(next)
      const s = save ? storage() : null
      if (s) saveToolsWidth(s, next)
    },
    [panelMax]
  )
  const fit = clampPaneWidths(sidebarVisible ? wantedSidebar : null, panelVisible ? wantedPanel : null, windowWidth)
  return {
    sidebar: fit.sidebar ?? wantedSidebar,
    panel: fit.panel ?? wantedPanel,
    sidebarMax,
    panelMax,
    setSidebar,
    setPanel
  }
}

interface PaneResizerProps {
  testId: string
  label: string
  min: number
  max: number
  initial: number
  width: number
  onChange: (width: number, save: boolean) => void
}

// El borde derecho de una zona lateral (la barra lateral o el panel de
// herramientas): se arrastra para cambiar el ancho, se ajusta con las flechas
// del teclado y vuelve al ancho inicial con doble clic.
export function PaneResizer(p: PaneResizerProps): React.JSX.Element {
  const drag = useRef<{ startX: number; startWidth: number; last: number } | null>(null)
  const fit = (w: number): number => Math.round(Math.min(p.max, Math.max(p.min, w)))

  // Al soltar manda la posición del evento: el último movimiento puede no haber
  // llegado todavía (Chromium junta los movimientos por cuadro).
  const end = (clientX: number | null): void => {
    const d = drag.current
    if (!d) return
    drag.current = null
    document.body.classList.remove('is-resizing-pane')
    const final = clientX === null ? d.last : fit(d.startWidth + clientX - d.startX)
    p.onChange(final, true)
  }

  return (
    <div
      className="pane-resizer"
      data-testid={p.testId}
      role="separator"
      aria-orientation="vertical"
      aria-label={p.label}
      aria-valuemin={p.min}
      aria-valuemax={p.max}
      aria-valuenow={p.width}
      tabIndex={0}
      title="Arrastra para cambiar el ancho. Doble clic: ancho inicial."
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { startX: e.clientX, startWidth: p.width, last: p.width }
        document.body.classList.add('is-resizing-pane')
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        d.last = fit(d.startWidth + e.clientX - d.startX)
        p.onChange(d.last, false)
      }}
      onPointerUp={(e) => end(e.clientX)}
      onPointerCancel={() => end(null)}
      onLostPointerCapture={() => end(null)}
      onDoubleClick={() => p.onChange(p.initial, true)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? KEY_STEP_BIG : KEY_STEP
        let next: number | null = null
        if (e.key === 'ArrowLeft') next = p.width - step
        else if (e.key === 'ArrowRight') next = p.width + step
        else if (e.key === 'Home') next = p.min
        else if (e.key === 'End') next = p.max
        if (next === null) return
        e.preventDefault()
        p.onChange(fit(next), true)
      }}
    />
  )
}
