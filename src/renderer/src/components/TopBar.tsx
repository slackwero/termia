import { useEffect, useState } from 'react'
import { NO_LIMITS, formatAge, isFiveHourStale, type LimitsSnapshot } from '../../../shared/limits'
import { appStore, useAppState } from '../state/store'
import { ClawdIcon } from './ClawdIcon'
import { MusicBar } from './music/MusicBar'

const WARNING_AT = 80
const AGE_REFRESH_MS = 30_000

function resetTitle(iso: string | null): string | undefined {
  if (!iso) return undefined
  return `Se reinicia: ${new Date(iso).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}`
}

function Meter(p: { label: string; value: number | null; stale?: boolean; resetsAt: string | null; bar: boolean }): React.JSX.Element | null {
  if (p.value === null) return null
  const warning = p.value >= WARNING_AT
  const title = p.stale ? 'Este dato tiene más de 5 h: la ventana pudo reiniciarse' : resetTitle(p.resetsAt)
  return (
    <div className={p.stale ? 'meter meter--stale' : 'meter'} title={title}>
      <span className="meter__label">{p.label}</span>
      {/* «Solo número» en Configuración: sin la barrita. */}
      {p.bar && (
        <span className="meter__track" aria-hidden="true">
          <span className={warning ? 'meter__fill meter__fill--warning' : 'meter__fill'} style={{ width: `${p.value}%` }} />
        </span>
      )}
      <span className="meter__value">{Math.round(p.value)} %</span>
    </div>
  )
}

// Muestra u oculta la barra lateral, igual que ⌘B.
function SidebarToggle(): React.JSX.Element {
  const visible = useAppState((s) => s.sidebarVisible)
  const label = visible ? 'Ocultar la barra lateral' : 'Mostrar la barra lateral'
  return (
    <button
      className={visible ? 'topbar__icon topbar__icon--on' : 'topbar__icon'}
      data-testid="toggle-sidebar"
      aria-label={label}
      aria-pressed={visible}
      title={`${label} (⌘B)`}
      onClick={() => appStore.toggleSidebar()}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="M9.5 4v16" />
      </svg>
    </button>
  )
}

// Muestra u oculta el panel de herramientas (explorador y búsqueda), igual que ⌥⌘B.
function ToolsToggle(): React.JSX.Element {
  const visible = useAppState((s) => s.toolsPanel.visible)
  const label = visible ? 'Ocultar el panel de herramientas' : 'Mostrar el panel de herramientas'
  return (
    <button
      className={visible ? 'topbar__icon topbar__icon--on' : 'topbar__icon'}
      data-testid="toggle-tools"
      aria-label={label}
      aria-pressed={visible}
      title={`${label} (⌥⌘B)`}
      onClick={() => appStore.toggleToolsPanel()}
    >
      {/* Una llave y un destornillador cruzados. */}
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        <path d="M4 4l1.5.5L6 6M6 6l5 5M13 13l1.5-1.5 5 5a1.4 1.4 0 0 1-2 2l-5-5z" />
      </svg>
    </button>
  )
}

export function TopBar(): React.JSX.Element {
  const [limits, setLimits] = useState<LimitsSnapshot>(NO_LIMITS)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let alive = true
    void window.termia.limits.get().then((s) => {
      if (alive) setLimits(s)
    })
    const off = window.termia.limits.onChange((s) => {
      setLimits(s)
      setNow(Date.now())
    })
    const tick = setInterval(() => setNow(Date.now()), AGE_REFRESH_MS)
    return () => {
      alive = false
      off()
      clearInterval(tick)
    }
  }, [])

  const hasData = limits.fiveHour !== null || limits.sevenDay !== null
  const display = useAppState((s) => s.settings.settings.limitsDisplay)
  const bar = display === 'barra-y-numero'

  return (
    <header className="topbar">
      <SidebarToggle />
      <ToolsToggle />
      <span className="brand">
        Term<span className="brand__ia">IA</span>
      </span>
      {/* El espacio libre de la barra: la música se alinea a la derecha y mide
          cuánto le cabe. */}
      <div className="topbar__music">
        <MusicBar />
      </div>
      {/* La antigüedad del dato queda al pasar el mouse; a la vista, solo si no hay dato. */}
      {display !== 'ocultos' && (
      <div
        className="limits"
        data-testid="limits"
        title={
          hasData
            ? `Límites de Claude, ${formatAge(limits.updatedAt, now)}`
            : 'Los límites llegan desde la statusline de Claude Code. Ver el README.'
        }
      >
        <ClawdIcon className="limits__mascot" label="Claude" />
        <Meter label="5 h" value={limits.fiveHour} stale={isFiveHourStale(limits, now)} resetsAt={limits.fiveHourResetsAt} bar={bar} />
        <Meter label="7 días" value={limits.sevenDay} resetsAt={limits.sevenDayResetsAt} bar={bar} />
        {!hasData && <span className="limits__age">sin dato</span>}
      </div>
      )}
    </header>
  )
}
