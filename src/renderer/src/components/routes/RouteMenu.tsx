import { useState } from 'react'
import { PALETTE, type PaletteColor } from '../../../../shared/palette'
import type { FavoriteRoute } from '../../../../shared/types'
import { appStore } from '../../state/store'
import { ContextMenu } from '../ContextMenu'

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
  const [renaming, setRenaming] = useState(false)

  const update = (patch: { name?: string | null; color?: PaletteColor | null }): void => {
    void window.termia.routes.updateFavorite(favorite.path, patch)
    onClose()
  }

  return (
    <ContextMenu x={x} y={y} label={`Opciones de ${favorite.name ?? favorite.path}`} onClose={onClose}>
      <button
        className="route-menu__item"
        onClick={() => {
          appStore.openRoute(favorite.path, true)
          onClose()
        }}
      >
        Abrir en esta consola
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
    </ContextMenu>
  )
}
