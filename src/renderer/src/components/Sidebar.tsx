import { useAppState } from '../state/store'
import { ConsolesView } from './consoles/ConsolesView'
import { GitlabView } from './gitlab/GitlabView'
import { PortsView } from './ports/PortsView'
import { RoutesView } from './routes/RoutesView'
import { SessionsView } from './sessions/SessionsView'
import { SystemView } from './system/SystemView'

// Elige la vista de la barra lateral.
export function Sidebar({ width }: { width: number }): React.JSX.Element {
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
    case 'gitlab':
      content = <GitlabView />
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
  }
  return (
    <aside className="sidebar" data-testid="sidebar" aria-label="Barra lateral" style={{ flexBasis: width }}>
      {content}
    </aside>
  )
}
