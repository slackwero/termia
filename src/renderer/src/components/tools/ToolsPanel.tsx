import { isTooBroad } from '../../../../shared/rootRules'
import { appStore, panelRootOf, useAppState, type ToolsView } from '../../state/store'
import { Explorer } from './Explorer'
import { SearchView } from './SearchView'

const icon = (name: string, children: React.ReactNode): React.JSX.Element => (
  <svg
    data-icon={name}
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
)

// Dos pestañas con ícono: el nombre va en la etiqueta accesible y al pasar el mouse.
const TABS: { id: ToolsView; label: string; title: string; icon: React.JSX.Element }[] = [
  {
    id: 'explorer',
    label: 'Explorador',
    title: 'Explorador',
    // Dos hojas, una detrás de la otra.
    icon: icon('archivos', <><path d="M13 3H7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7z" /><path d="M13 3v4h4" /><path d="M9 21h8a2 2 0 0 0 2-2V10" /></>)
  },
  {
    id: 'search',
    label: 'Búsqueda',
    title: 'Búsqueda (⇧⌘F)',
    icon: icon('lupa', <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>)
  }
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
              aria-label={t.label}
              title={t.title}
              onClick={() => appStore.showToolsView(t.id)}
            >
              {t.icon}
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
