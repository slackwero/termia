import { useEffect, useState } from 'react'
import { NO_LIMITS, formatAge, isFiveHourStale, type LimitsSnapshot } from '../../../shared/limits'
import { appStore, useAppState } from '../state/store'

const WARNING_AT = 80
const AGE_REFRESH_MS = 30_000

function resetTitle(iso: string | null): string | undefined {
  if (!iso) return undefined
  return `Se reinicia: ${new Date(iso).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}`
}

function Meter(p: { label: string; value: number | null; stale?: boolean; resetsAt: string | null }): React.JSX.Element | null {
  if (p.value === null) return null
  const warning = p.value >= WARNING_AT
  const title = p.stale ? 'Este dato tiene más de 5 h: la ventana pudo reiniciarse' : resetTitle(p.resetsAt)
  return (
    <div className={p.stale ? 'meter meter--stale' : 'meter'} title={title}>
      <span className="meter__label">{p.label}</span>
      <span className="meter__track" aria-hidden="true">
        <span className={warning ? 'meter__fill meter__fill--warning' : 'meter__fill'} style={{ width: `${p.value}%` }} />
      </span>
      <span className="meter__value">{Math.round(p.value)} %</span>
    </div>
  )
}

// Clawd, la mascota de Claude Code, en los mismos píxeles de su pantalla de inicio.
// Allí cada píxel es un cuarto de carácter, el doble de alto que de ancho: por eso
// la cuadrícula de 16×5 se estira a 24×15.
function ClaudeMascot(): React.JSX.Element {
  return (
    <svg
      className="limits__mascot"
      role="img"
      aria-label="Claude"
      viewBox="1 0 16 5"
      width="24"
      height="15"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
    >
      <path
        fill="currentColor"
        d="M3 0h12v1H3zM3 1h2v1H3zM6 1h6v1H6zM13 1h2v1h-2zM1 2h16v1H1zM3 3h12v1H3zM4 4h1v1H4zM6 4h1v1H6zM11 4h1v1h-1zM13 4h1v1h-1z"
      />
    </svg>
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

  return (
    <header className="topbar">
      <SidebarToggle />
      <span className="brand">
        Term<span className="brand__ia">IA</span>
      </span>
      <span className="topbar__spacer" />
      {/* La antigüedad del dato queda al pasar el mouse; a la vista, solo si no hay dato. */}
      <div
        className="limits"
        data-testid="limits"
        title={
          hasData
            ? `Límites de Claude, ${formatAge(limits.updatedAt, now)}`
            : 'Los límites llegan desde la statusline de Claude Code. Ver el README.'
        }
      >
        <ClaudeMascot />
        <Meter label="5 h" value={limits.fiveHour} stale={isFiveHourStale(limits, now)} resetsAt={limits.fiveHourResetsAt} />
        <Meter label="7 días" value={limits.sevenDay} resetsAt={limits.sevenDayResetsAt} />
        {!hasData && <span className="limits__age">sin dato</span>}
      </div>
    </header>
  )
}
