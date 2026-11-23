import { canUnloadSecrets, type ConsoleState } from '../state/consoleState'
import { appStore } from '../state/store'
import { ContextMenu } from './ContextMenu'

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
  const enabled = canUnloadSecrets(c)

  return (
    <ContextMenu x={x} y={y} label="Secretos cargados" onClose={onClose} className="secrets-menu" role="dialog" testId="secrets-menu">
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
    </ContextMenu>
  )
}
