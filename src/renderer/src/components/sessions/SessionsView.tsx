import { useEffect, useState } from 'react'
import type { ClaudeSession } from '../../../../shared/sessions'
import { relativeTime } from '../../../../shared/time'
import { appStore, useAppState } from '../../state/store'

const REFRESH_MS = 30_000

export function SessionsView(): React.JSX.Element {
  const project = useAppState((s) => s.consoles.find((c) => c.id === s.activeId)?.project ?? null)
  const root = project?.root ?? null
  const [all, setAll] = useState(false)
  const [sessions, setSessions] = useState<ClaudeSession[] | null>(null)
  const [now, setNow] = useState(() => Date.now())

  // Se recarga al abrir la vista, al cambiar el proyecto o el interruptor, y cada 30 s.
  useEffect(() => {
    let cancelled = false
    const load = (): void => {
      window.termia.sessions
        .list(all ? null : root)
        .then((list) => {
          if (cancelled) return
          setSessions(list)
          setNow(Date.now())
        })
        .catch(() => {
          if (!cancelled) setSessions([])
        })
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [root, all])

  const scoped = !all && root !== null
  return (
    <section className="consoles" data-testid="view-sessions" aria-label="Sesiones de Claude Code">
      <header className="routes__header">
        <h2 className="section-title">SESIONES DE CLAUDE CODE</h2>
      </header>
      <div className="sessions__bar">
        <span className="sessions__project">{scoped && project ? project.name : 'Todos los proyectos'}</span>
        <button className="sessions__toggle" aria-pressed={all} onClick={() => setAll(!all)}>
          Todos los proyectos
        </button>
      </div>
      {sessions !== null && sessions.length === 0 && (
        <p className="routes__empty">No hay sesiones de Claude Code en este proyecto.</p>
      )}
      <ul className="consoles__list">
        {(sessions ?? []).map((s) => (
          <li key={s.id}>
            <button
              className="console-row"
              data-testid="session"
              title={s.cwd ?? undefined}
              onClick={() => void appStore.resumeSession(s)}
            >
              <span className="console-row__text">
                <span className="console-row__name">{s.title}</span>
                <span className="console-row__detail">
                  {relativeTime(s.updatedAt, now)}
                  {s.branch ? ` · ${s.branch}` : ''}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
