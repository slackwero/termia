import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PALETTE, type PaletteColor } from '../../../../shared/palette'
import type { FavoriteRoute } from '../../../../shared/types'
import { appStore } from '../../state/store'
import { clampMenuPosition } from './menuPosition'

const COLOR_NAMES: Record<PaletteColor, string> = {
  '#79B8FF': 'azul',
  '#C792EA': 'violeta',
  '#8BD17C': 'verde',
  '#F2B366': 'ámbar',
  '#F78FB3': 'rosa',
  '#4FD1C5': 'turquesa',
  '#E6D36A': 'amarillo',
  '#FF9E7A': 'coral'
}

interface RouteMenuProps {
  favorite: FavoriteRoute
  x: number
  y: number
  onClose: () => void
}

// Menú de una favorita, con clic derecho: abrir, color, renombrar y quitar.
export function RouteMenu({ favorite, x, y, onClose }: RouteMenuProps): React.JSX.Element {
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
  const [renaming, setRenaming] = useState(false)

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

  const update = (patch: { name?: string | null; color?: PaletteColor | null }): void => {
    void window.termia.routes.updateFavorite(favorite.path, patch)
    onClose()
  }

  return (
    <div ref={ref} className="route-menu" style={{ left: position.left, top: position.top }} aria-label={`Opciones de ${favorite.name ?? favorite.path}`}>
      <button
        className="route-menu__item"
        onClick={() => {
          appStore.openRoute(favorite.path, true)
          onClose()
        }}
      >
        Abrir en una consola nueva
      </button>
      <div className="route-menu__colors" aria-label="Elegir color">
        {PALETTE.map((c) => (
          <button
            key={c}
            className={favorite.color === c ? 'swatch swatch--selected' : 'swatch'}
            style={{ background: c }}
            aria-label={`Color ${COLOR_NAMES[c]}`}
            title={COLOR_NAMES[c]}
            onClick={() => update({ color: c })}
          />
        ))}
        <button className="swatch swatch--auto" aria-label="Color automático" title="automático" onClick={() => update({ color: null })} />
      </div>
      {renaming ? (
        <input
          className="route-menu__rename"
          aria-label="Nombre de la ruta"
          defaultValue={favorite.name ?? ''}
          maxLength={80}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') update({ name: e.currentTarget.value.trim() || null })
          }}
        />
      ) : (
        <button className="route-menu__item" onClick={() => setRenaming(true)}>
          Renombrar
        </button>
      )}
      <button
        className="route-menu__item route-menu__item--danger"
        onClick={() => {
          void window.termia.routes.removeFavorite(favorite.path)
          onClose()
        }}
      >
        Quitar
      </button>
    </div>
  )
}
