import { appStore, useAppState, type SidebarView } from '../state/store'
import { GearIcon } from './settings/GearIcon'
import { ClawdIcon } from './ClawdIcon'

interface Activity {
  id: SidebarView
  label: string
  icon: React.JSX.Element
}

const svg = (children: React.ReactNode, icon?: string): React.JSX.Element => (
  <svg
    data-icon={icon}
    width="20"
    height="20"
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

const ACTIVITIES: Activity[] = [
  { id: 'consoles', label: 'Consolas', icon: svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9l3 3-3 3M13 15h4" /></>) },
  // Historial: un reloj con la flecha de volver atrás.
  { id: 'routes', label: 'Historial', icon: svg(<><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" /><path d="M3 3.5V8h4.5" /><path d="M12 7.5V12l3 2" /></>, 'historial') },
  { id: 'gitlab', label: 'GitLab', icon: svg(<><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="19" r="2" /><path d="M6 7v10M18 17V9a3 3 0 0 0-3-3h-4M13 4l-2 2 2 2" /></>) },
  // Clawd, del mismo color que los demás íconos (toma el del botón).
  { id: 'sessions', label: 'Sesiones de Claude Code', icon: <ClawdIcon width={22} height={14} /> },
  { id: 'ports', label: 'Puertos', icon: svg(<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5" />) },
  // Servicios: dos servidores apilados, cada uno con su luz.
  {
    id: 'system',
    label: 'Sistema',
    icon: svg(
      <>
        <rect x="3.5" y="4" width="17" height="6.5" rx="2" />
        <rect x="3.5" y="13.5" width="17" height="6.5" rx="2" />
        <path d="M7.5 7.25h.01M7.5 16.75h.01M11 7.25h5.5M11 16.75h5.5" />
      </>,
      'servicios'
    )
  }
]

export function ActivityBar(): React.JSX.Element {
  const sidebarVisible = useAppState((s) => s.sidebarVisible)
  const view = useAppState((s) => s.sidebarView)
  const settingsActive = useAppState((s) => s.settingsActive)
  return (
    <nav className="activity-bar" data-testid="activity-bar" aria-label="Barra de actividad">
      {ACTIVITIES.map((a) => {
        const pressed = sidebarVisible && view === a.id
        return (
          <button
            key={a.id}
            className={pressed ? 'activity activity--active' : 'activity'}
            aria-label={a.label}
            aria-pressed={pressed}
            title={a.label}
            onClick={() => appStore.showView(a.id)}
          >
            {a.icon}
          </button>
        )
      })}
      {/* Configuración: al pie, separada de las vistas de la barra lateral. */}
      <button
        className={settingsActive ? 'activity activity--settings activity--active' : 'activity activity--settings'}
        data-testid="open-settings"
        aria-label="Configuración"
        aria-pressed={settingsActive}
        title="Configuración (⌘,)"
        onClick={() => appStore.openSettings()}
      >
        <GearIcon size={20} />
      </button>
    </nav>
  )
}
