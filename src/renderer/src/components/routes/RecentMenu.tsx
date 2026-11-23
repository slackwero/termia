import { appStore } from '../../state/store'
import { ContextMenu } from '../ContextMenu'

interface RecentMenuProps {
  path: string
  x: number
  y: number
  onClose: () => void
}

// Menú de una ruta reciente, con clic derecho: abrirla en la consola activa o
// agregarla a Favoritas (la única forma de agregar una).
export function RecentMenu({ path, x, y, onClose }: RecentMenuProps): React.JSX.Element {
  return (
    <ContextMenu x={x} y={y} label={`Opciones de ${path}`} onClose={onClose}>
      <button
        role="menuitem"
        className="route-menu__item"
        onClick={() => {
          appStore.openRoute(path, true)
          onClose()
        }}
      >
        Abrir en esta consola
      </button>
      <button
        role="menuitem"
        className="route-menu__item"
        onClick={() => {
          void window.termia.routes.addFavorite(path)
          onClose()
        }}
      >
        Agregar a Favoritas
      </button>
    </ContextMenu>
  )
}
