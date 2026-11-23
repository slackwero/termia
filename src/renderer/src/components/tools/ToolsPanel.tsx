import { isTooBroad } from '../../../../shared/rootRules'
import { appStore, panelRootOf, useAppState, type ToolsView } from '../../state/store'
import { Explorer } from './Explorer'
import { SearchView } from './SearchView'

const TABS: { id: ToolsView; label: string }[] = [
  { id: 'explorer', label: 'Explorador' },
  { id: 'search', label: 'Búsqueda' }
]

// El panel de herramientas: explorador de archivos y búsqueda de la carpeta del
// proyecto de la pestaña activa. Entre la barra lateral y la consola.
export function ToolsPanel({ width }: { width: number }): React.JSX.Element {
  const view = useAppState((s) => s.toolsPanel.view)
  const root = useAppState(panelRootOf)

  let message: string | null = null
  if (root === null) message = 'Esta consola todavía no informó su carpeta.'
  else if (isTooBroad(root, window.termia.config.home)) message = 'Abre una consola dentro de una carpeta de proyecto.'

  return (
    <section className="tools" data-testid="tools-panel" aria-label="Panel de herramientas" style={{ flexBasis: width }}>
      <div className="tools__header">
        <div className="tools__tabs" role="tablist" aria-label="Herramientas">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={view === t.id ? 'tools__tab tools__tab--on' : 'tools__tab'}
              role="tab"
              aria-selected={view === t.id}
              onClick={() => appStore.showToolsView(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          className="tools__close"
          data-testid="tools-close"
          aria-label="Cerrar el panel de herramientas"
          title="Cerrar el panel de herramientas (⌥⌘B)"
          onClick={() => appStore.hideToolsPanel()}
        >
          ✕
        </button>
      </div>
      <div className="tools__body" role="tabpanel" data-testid={`tools-${view}`}>
        {message !== null ? (
          <p className="tools__message">{message}</p>
        ) : view === 'explorer' && root !== null ? (
          <Explorer key={root} root={root} />
        ) : view === 'search' && root !== null ? (
          <SearchView root={root} />
        ) : null}
      </div>
    </section>
  )
}
