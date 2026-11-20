import { useEffect, useState } from 'react'
import { NO_LIMITS, formatAge, isFiveHourStale, type LimitsSnapshot } from '../../../shared/limits'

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
      <span className="brand">
        Term<span className="brand__ia">IA</span>
      </span>
      <span className="topbar__spacer" />
      <div
        className="limits"
        data-testid="limits"
        title={hasData ? undefined : 'Los límites llegan desde la statusline de Claude Code. Ver el README.'}
      >
        <span className="limits__label">Claude</span>
        <Meter label="5 h" value={limits.fiveHour} stale={isFiveHourStale(limits, now)} resetsAt={limits.fiveHourResetsAt} />
        <Meter label="7 días" value={limits.sevenDay} resetsAt={limits.sevenDayResetsAt} />
        <span className="limits__age">{hasData ? formatAge(limits.updatedAt, now) : 'sin dato'}</span>
      </div>
    </header>
  )
}
