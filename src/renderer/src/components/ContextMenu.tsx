import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clampMenuPosition } from './routes/menuPosition'

interface ContextMenuProps {
  x: number
  y: number
  label: string
  onClose: () => void
  className?: string
  role?: string
  testId?: string
  children: React.ReactNode
}

// El contenedor de los menús que se abren sobre la interfaz (clic derecho, ⋮ o
// la llave de una pestaña): se acota a la ventana y se cierra con Escape o con
// un clic fuera de él.
export function ContextMenu({ x, y, label, onClose, className, role, testId, children }: ContextMenuProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: x, top: y })

  // Se mide el menú ya dibujado y se acota para que no se salga de la ventana.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setPosition(
      clampMenuPosition({
        x,
        y,
        width: el.offsetWidth,
        height: el.offsetHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight
      })
    )
  }, [x, y])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className={className ? `route-menu ${className}` : 'route-menu'}
      role={role}
      data-testid={testId}
      aria-label={label}
      style={{ left: position.left, top: position.top }}
    >
      {children}
    </div>
  )
}
