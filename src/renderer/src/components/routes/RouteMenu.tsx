import { useState } from 'react'
import { COLOR_NAMES, PALETTE, type PaletteColor } from '../../../../shared/palette'
import type { FavoriteRoute } from '../../../../shared/types'
import { appStore } from '../../state/store'
import { ContextMenu } from '../ContextMenu'

interface RouteMenuProps {
  favorite: FavoriteRoute
  x: number
  y: number
  onClose: () => void
}

// Menú de una favorita, con clic derecho: abrir, color, renombrar y quitar.
export function RouteMenu({ favorite, x, y, onClose }: RouteMenuProps): React.JSX.Element {
  const [renaming, setRenaming] = useState(false)

  const update = (patch: { name?: string | null }): void => {
    void window.termia.routes.updateFavorite(favorite.path, patch)
    onClose()
  }
  // El color va por el mismo camino que el del menú de la consola.
  const setColor = (color: PaletteColor | null): void => {
    appStore.setProjectColor(favorite.path, color)
    onClose()
  }

  return (
    <ContextMenu x={x} y={y} label={`Opciones de ${favorite.name ?? favorite.path}`} onClose={onClose}>
      <button
        role="menuitem"
        className="route-menu__item"
        onClick={() => {
          appStore.openRoute(favorite.path, true)
          onClose()
        }}
      >
        Abrir en esta consola
      </button>
      <div className="route-menu__colors" role="group" aria-label="Elegir color">
        {/* «automático» primero, como en el menú de la consola. */}
        <button
          role="menuitemradio"
          aria-checked={favorite.color === null}
          className={favorite.color === null ? 'swatch swatch--auto swatch--selected' : 'swatch swatch--auto'}
          aria-label="Color automático"
          title="automático"
          onClick={() => setColor(null)}
        />
        {PALETTE.map((c) => (
          <button
            key={c}
            role="menuitemradio"
            aria-checked={favorite.color === c}
            className={favorite.color === c ? 'swatch swatch--selected' : 'swatch'}
            style={{ background: c }}
            aria-label={`Color ${COLOR_NAMES[c]}`}
            title={COLOR_NAMES[c]}
            onClick={() => setColor(c)}
          />
        ))}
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
        <button role="menuitem" className="route-menu__item" onClick={() => setRenaming(true)}>
          Renombrar
        </button>
      )}
      <button
        role="menuitem"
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
