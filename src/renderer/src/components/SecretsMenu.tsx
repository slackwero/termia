import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { canUnloadSecrets, type ConsoleState } from '../state/consoleState'
import { appStore } from '../state/store'
import { clampMenuPosition } from './routes/menuPosition'

interface SecretsMenuProps {
  console: ConsoleState
  x: number
  y: number
  onClose: () => void
}

const BUSY_REASON = 'Termina lo que está corriendo o borra lo escrito'

// El menú de la llave de una pestaña: qué secretos tiene cargados la consola y
// el botón para descargarlos. Solo muestra nombres; los valores nunca llegan aquí.
export function SecretsMenu({ console: c, x, y, onClose }: SecretsMenuProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: x, top: y })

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

  const enabled = canUnloadSecrets(c)

  return (
    <div
      ref={ref}
      className="route-menu secrets-menu"
      data-testid="secrets-menu"
      role="dialog"
      aria-label="Secretos cargados"
      style={{ left: position.left, top: position.top }}
    >
      <div className="secrets-menu__title">Secretos cargados</div>
      <ul className="secrets-menu__list">
        {c.secrets.map((s) => (
          <li key={s.variable}>
            <span className="secrets-menu__variable">{s.variable}</span> ({s.name})
          </li>
        ))}
      </ul>
      <button
        className="route-menu__item"
        disabled={!enabled}
        title={enabled ? undefined : BUSY_REASON}
        onClick={() => {
          appStore.unloadSecrets(c.id)
          onClose()
        }}
      >
        Descargar de esta consola
      </button>
      {!enabled && <p className="secrets-menu__hint">{BUSY_REASON}</p>}
    </div>
  )
}
