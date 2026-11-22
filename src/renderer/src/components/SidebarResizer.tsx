import { useCallback, useEffect, useRef, useState } from 'react'
import {
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  clampSidebarWidth,
  readSidebarWidth,
  saveSidebarWidth,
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

// El ancho elegido para la barra lateral, ajustado a la ventana actual. Si la
// ventana se achica, la barra cede; al agrandarla, recupera el ancho elegido.
export function useSidebarWidth(): [number, (width: number, save: boolean) => void] {
  const [wanted, setWanted] = useState(() => {
    const s = storage()
    return s ? readSidebarWidth(s) : SIDEBAR_DEFAULT
  })
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const onResize = (): void => setWindowWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const set = useCallback((width: number, save: boolean): void => {
    const next = clampSidebarWidth(width, window.innerWidth)
    setWanted(next)
    const s = save ? storage() : null
    if (s) saveSidebarWidth(s, next)
  }, [])
  return [clampSidebarWidth(wanted, windowWidth), set]
}

// El borde derecho de la barra lateral: se arrastra para cambiar el ancho, se
// ajusta con las flechas del teclado y vuelve al ancho inicial con doble clic.
export function SidebarResizer(p: { width: number; onChange: (width: number, save: boolean) => void }): React.JSX.Element {
  const drag = useRef<{ startX: number; startWidth: number; last: number } | null>(null)

  // Al soltar manda la posición del evento: el último movimiento puede no haber
  // llegado todavía (Chromium junta los movimientos por cuadro).
  const end = (clientX: number | null): void => {
    const d = drag.current
    if (!d) return
    drag.current = null
    document.body.classList.remove('is-resizing-sidebar')
    const final = clientX === null ? d.last : clampSidebarWidth(d.startWidth + clientX - d.startX, window.innerWidth)
    p.onChange(final, true)
  }

  return (
    <div
      className="sidebar-resizer"
      data-testid="sidebar-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Ancho de la barra lateral"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={p.width}
      tabIndex={0}
      title="Arrastra para cambiar el ancho. Doble clic: ancho inicial."
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { startX: e.clientX, startWidth: p.width, last: p.width }
        document.body.classList.add('is-resizing-sidebar')
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        d.last = clampSidebarWidth(d.startWidth + e.clientX - d.startX, window.innerWidth)
        p.onChange(d.last, false)
      }}
      onPointerUp={(e) => end(e.clientX)}
      onPointerCancel={() => end(null)}
      onLostPointerCapture={() => end(null)}
      onDoubleClick={() => p.onChange(SIDEBAR_DEFAULT, true)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? KEY_STEP_BIG : KEY_STEP
        let next: number | null = null
        if (e.key === 'ArrowLeft') next = p.width - step
        else if (e.key === 'ArrowRight') next = p.width + step
        else if (e.key === 'Home') next = SIDEBAR_MIN
        else if (e.key === 'End') next = SIDEBAR_MAX
        if (next === null) return
        e.preventDefault()
        p.onChange(next, true)
      }}
    />
  )
}
