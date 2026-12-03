import { COLOR_NAMES, PALETTE } from '../../../../shared/palette'
import type { ConsoleState } from '../../state/consoleState'
import { followRepo } from '../../state/gitlabActivity'
import { appStore, useAppState } from '../../state/store'
import { ContextMenu } from '../ContextMenu'

interface ConsoleMenuProps {
  console: ConsoleState
  // El nombre que se ve, para nombrar el menú.
  name: string
  x: number
  y: number
  onClose: () => void
  // Muestra el campo para renombrar donde se abrió el menú (la fila o la pestaña).
  onRename: () => void
  // El ⋮ que lo abrió, si fue desde la fila: su clic lo cierra.
  anchor?: React.RefObject<HTMLElement | null>
}

// Menú de una consola (⋮ de su fila en Consolas, o clic derecho en la fila o en
// su pestaña): fijar, copiar la rama o la carpeta, abrir la carpeta en el Finder,
// seguir un repo de GitLab en la carpeta de la consola,
// renombrar, cerrar y, si está en un proyecto, el color del proyecto.
export function ConsoleMenu({ console: c, name, x, y, onClose, onRename, anchor }: ConsoleMenuProps): React.JSX.Element {
  const root = c.project?.root ?? null
  const chosen = useAppState((s) => (root ? (s.colorOverrides[root] ?? null) : null))
  const branch = c.git?.branch ?? null
  const cwd = c.cwd
  const run = (action: () => void) => () => {
    action()
    onClose()
  }

  return (
    <ContextMenu x={x} y={y} label={`Menú de ${name}`} onClose={onClose} testId="console-menu" anchor={anchor}>
      <button role="menuitem" className="route-menu__item" onClick={run(() => appStore.togglePin(c.id))}>
        {c.pinned ? 'Desfijar pestaña' : 'Fijar pestaña'}
      </button>
      <div className="route-menu__separator" role="separator" />
      <button role="menuitem" className="route-menu__item" disabled={!branch} onClick={run(() => branch && window.termia.app.copyText(branch))}>
        Copiar rama
      </button>
      <button role="menuitem" className="route-menu__item" disabled={!cwd} onClick={run(() => cwd && window.termia.app.copyText(cwd))}>
        Copiar carpeta
      </button>
      <button
        role="menuitem"
        className="route-menu__item"
        disabled={!cwd || c.phase === 'exited'}
        onClick={run(() => window.termia.pty.openFolder(c.id))}
      >
        Abrir en Finder
      </button>
      <button
        role="menuitem"
        className="route-menu__item"
        disabled={c.phase === 'exited'}
        onClick={run(() => {
          appStore.openView('gitlab')
          void followRepo(c.id)
        })}
      >
        Seguir repo de GitLab…
      </button>
      <div className="route-menu__separator" role="separator" />
      <button role="menuitem" className="route-menu__item" onClick={run(onRename)}>
        Renombrar pestaña
      </button>
      <button role="menuitem" className="route-menu__item route-menu__item--danger" onClick={run(() => void appStore.requestClose(c.id))}>
        Cerrar pestaña
      </button>
      {root && (
        <>
          <div className="route-menu__separator" role="separator" />
          <div className="route-menu__colors" role="group" aria-label="Color del proyecto">
            <button
              role="menuitemradio"
              aria-checked={chosen === null}
              className={chosen === null ? 'swatch swatch--auto swatch--selected' : 'swatch swatch--auto'}
              aria-label="Color automático"
              title="automático"
              onClick={run(() => appStore.setProjectColor(root, null))}
            />
            {PALETTE.map((color) => (
              <button
                key={color}
                role="menuitemradio"
                aria-checked={chosen === color}
                className={chosen === color ? 'swatch swatch--selected' : 'swatch'}
                style={{ background: color }}
                aria-label={`Color ${COLOR_NAMES[color]}`}
                title={COLOR_NAMES[color]}
                onClick={run(() => appStore.setProjectColor(root, color))}
              />
            ))}
          </div>
        </>
      )}
    </ContextMenu>
  )
}
