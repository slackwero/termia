import { useAppState, type SidebarView } from '../state/store'
import { ConsolesView } from './consoles/ConsolesView'
import { PortsView } from './ports/PortsView'
import { RoutesView } from './routes/RoutesView'
import { SessionsView } from './sessions/SessionsView'
import { SystemView } from './system/SystemView'

const TITLES: Record<SidebarView, string> = {
  consoles: 'Consolas abiertas',
  routes: 'Rutas',
  mrs: 'Merge requests',
  sessions: 'Sesiones de Claude Code',
  ports: 'Puertos',
  system: 'Sistema'
}

function Soon({ view }: { view: SidebarView }): React.JSX.Element {
  return (
    <section data-testid={`view-${view}`}>
      <header className="routes__header">
        <h2 className="section-title">{TITLES[view].toUpperCase()}</h2>
      </header>
      <p className="routes__empty">Próximamente</p>
    </section>
  )
}

// Elige la vista de la barra lateral. Las tareas siguientes agregan la suya aquí.
export function Sidebar(): React.JSX.Element {
  const view = useAppState((s) => s.sidebarView)
  let content: React.JSX.Element
  switch (view) {
    case 'consoles':
      content = <ConsolesView />
      break
    case 'routes':
      content = (
        <div data-testid="view-routes">
          <RoutesView />
        </div>
      )
      break
    case 'ports':
      content = <PortsView />
      break
    case 'sessions':
      content = <SessionsView />
      break
    case 'system':
      content = <SystemView />
      break
    default:
      content = <Soon view={view} />
  }
  return (
    <aside className="sidebar" data-testid="sidebar" aria-label="Barra lateral">
      {content}
    </aside>
  )
}
