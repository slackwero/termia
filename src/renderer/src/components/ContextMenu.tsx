import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clampMenuPosition } from './routes/menuPosition'

interface ContextMenuProps {
  x: number
  y: number
  label: string
  onClose: () => void
  className?: string
  // 'menu' por omisión: sus opciones llevan role="menuitem" (o menuitemradio) y
  // se recorren con las flechas. La llave de secretos usa 'dialog'.
  role?: 'menu' | 'dialog'
  testId?: string
  // El botón que abre el menú (el ⋮): un clic en él no cuenta como clic fuera,
  // así ese mismo clic lo puede cerrar.
  anchor?: React.RefObject<HTMLElement | null>
  children: React.ReactNode
}

const ITEMS = '[role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)'

// El contenedor de los menús que se abren sobre la interfaz (clic derecho, ⋮ o
// la llave de una pestaña): se acota a la ventana y se cierra con Escape o con
// un clic fuera de él. Un menú recibe el foco en su primera opción y, al
// cerrarse, lo devuelve a donde estaba.
export function ContextMenu({ x, y, label, onClose, className, role = 'menu', testId, anchor, children }: ContextMenuProps): React.JSX.Element {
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

  // El foco entra en la primera opción y, al cerrar, vuelve a donde estaba,
  // salvo que ya haya ido a otro lado (por ejemplo, al campo de renombrar).
  useEffect(() => {
    if (role !== 'menu') return
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.querySelector<HTMLElement>(ITEMS)?.focus()
    return () => {
      const now = document.activeElement
      const lost = now === null || now === document.body || !!ref.current?.contains(now)
      if (lost && before?.isConnected) before.focus()
    }
  }, [role])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (ref.current?.contains(target) || anchor?.current?.contains(target)) return
      onClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [onClose, anchor])

  // Flechas, Inicio y Fin recorren las opciones habilitadas, dando la vuelta.
  // Dentro de un campo de texto las teclas son del campo.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (role !== 'menu' || e.target instanceof HTMLInputElement) return
    const items = [...(ref.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])]
    if (items.length === 0) return
    const at = items.indexOf(document.activeElement as HTMLElement)
    let next: number
    if (e.key === 'ArrowDown') next = (at + 1) % items.length
    else if (e.key === 'ArrowUp') next = (at - 1 + items.length) % items.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = items.length - 1
    else return
    e.preventDefault()
    items[next]?.focus()
  }

  return (
    <div
      ref={ref}
      className={className ? `route-menu ${className}` : 'route-menu'}
      role={role}
      data-testid={testId}
      aria-label={label}
      style={{ left: position.left, top: position.top }}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  )
}
