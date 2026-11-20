import { appStore, useAppState } from '../state/store'

interface Activity {
  id: string
  label: string
  icon: React.JSX.Element
  enabled: boolean
}

const svg = (children: React.ReactNode): React.JSX.Element => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

// Solo Rutas funciona en el prototipo 1. Los demás muestran dónde irán.
const ACTIVITIES: Activity[] = [
  { id: 'consoles', label: 'Consolas abiertas', enabled: false, icon: svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9l3 3-3 3M13 15h4" /></>) },
  { id: 'routes', label: 'Rutas', enabled: true, icon: svg(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />) },
  { id: 'mrs', label: 'Merge requests', enabled: false, icon: svg(<><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="19" r="2" /><path d="M6 7v10M18 17V9a3 3 0 0 0-3-3h-4M13 4l-2 2 2 2" /></>) },
  { id: 'sessions', label: 'Sesiones de Claude Code', enabled: false, icon: svg(<><path d="M4 5h16v11H10l-5 4v-4H4z" /><path d="M8 10h8M8 13h5" /></>) },
  { id: 'ports', label: 'Puertos', enabled: false, icon: svg(<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5" />) },
  { id: 'system', label: 'Sistema', enabled: false, icon: svg(<><path d="M4 9h12v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v3M12 3v3" /></>) }
]

export function ActivityBar(): React.JSX.Element {
  const sidebarVisible = useAppState((s) => s.sidebarVisible)
  return (
    <nav className="activity-bar" data-testid="activity-bar" aria-label="Barra de actividad">
      {ACTIVITIES.map((a) =>
        a.enabled ? (
          <button
            key={a.id}
            className={sidebarVisible ? 'activity activity--active' : 'activity'}
            aria-label={a.label}
            aria-pressed={sidebarVisible}
            title={a.label}
            onClick={() => appStore.toggleSidebar()}
          >
            {a.icon}
          </button>
        ) : (
          <button key={a.id} className="activity" aria-label={`${a.label} (más adelante)`} title={`${a.label} (más adelante)`} disabled>
            {a.icon}
          </button>
        )
      )}
    </nav>
  )
}
