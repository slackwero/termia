import { useEffect, useState } from 'react'
import type { AwakeHolder, ServiceState, ServiceStatus, SystemSnapshot } from '../../../../shared/system'
import { startPolling } from '../../state/polling'
import { ConfirmDialog } from '../ConfirmDialog'
import { actionErrorMessage } from './actionError'
import { formatSince, sinceSpan } from './formatSince'

const STATE_LABEL: Record<ServiceState, string> = { on: 'Encendido', off: 'Apagado', unknown: 'Sin estado' }

function HolderRow({ h, onTerminate }: { h: AwakeHolder; onTerminate: () => void }): React.JSX.Element {
  const since = formatSince(h.since)
  return (
    <li className="system__item" data-testid="holder">
      <div className="system__line">
        <span className="system__name">
          {h.process} <span className="system__muted">PID {h.pid}</span>
          {h.own && <span className="system__tag"> · de TermIA</span>}
        </span>
        {h.orphan && !h.own && (
          <button className="button button--small" onClick={onTerminate}>
            Terminar
          </button>
        )}
      </div>
      <span className="system__muted">{h.kinds.join(', ') || 'Impide el reposo'}</span>
      {since && <span className="system__muted">Desde {since}</span>}
      {h.parent && <span className="system__muted">Lanzado por {h.parent}</span>}
    </li>
  )
}

function ServiceRow(p: { s: ServiceStatus; onAct: (action: 'start' | 'stop' | 'detail') => void }): React.JSX.Element {
  const { s } = p
  return (
    <li className="system__item" data-testid="service">
      <div className="system__line">
        <span className="system__name">{s.name}</span>
        <span className={`system__state system__state--${s.state}`} data-testid="service-state">
          {s.busy ? 'Trabajando…' : STATE_LABEL[s.state]}
        </span>
      </div>
      <div className="system__actions">
        {s.canStart && (
          <button className="button button--small" disabled={s.busy} onClick={() => p.onAct('start')}>
            Encender
          </button>
        )}
        {s.canStop && (
          <button className="button button--small" disabled={s.busy} onClick={() => p.onAct('stop')}>
            Apagar
          </button>
        )}
        {s.canDetail && (
          <button className="button button--small" disabled={s.busy} onClick={() => p.onAct('detail')}>
            Detalle
          </button>
        )}
      </div>
      {s.lastError && <span className="system__error">{s.lastError}</span>}
      {s.detail && <pre className="system__detail">{s.detail}</pre>}
    </li>
  )
}

export function SystemView(): React.JSX.Element {
  const [snap, setSnap] = useState<SystemSnapshot | null>(null)
  const [failed, setFailed] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [asking, setAsking] = useState<AwakeHolder | null>(null)

  useEffect(() => {
    let cancelled = false
    // `fresh`: config.json puede haber cambiado desde la última lectura.
    const load = (): void => {
      window.termia.system
        .snapshot({ fresh: true })
        .then((s) => {
          if (cancelled) return
          setSnap(s)
          setFailed(false)
        })
        .catch(() => {
          if (!cancelled) setFailed(true)
        })
    }
    const off = window.termia.system.onChange((s) => setSnap(s))
    // Quién mantiene despierta la Mac cambia sin avisar: se relee cada 30 s con la ventana en foco.
    const stopPolling = startPolling(load, 30_000)
    return () => {
      cancelled = true
      off()
      stopPolling()
    }
  }, [])

  // Una acción devuelve la foto nueva. Si se rechaza, se muestra su error aparte
  // del de lectura; la siguiente acción lo borra.
  const apply = (p: Promise<SystemSnapshot>): void => {
    setActionError(null)
    p.then((s) => {
      setSnap(s)
      setFailed(false)
    }).catch((err: unknown) => setActionError(actionErrorMessage(err)))
  }

  return (
    <section className="consoles" data-testid="view-system" aria-label="Sistema">
      <header className="routes__header">
        <h2 className="section-title">SISTEMA</h2>
      </header>
      {failed && <p className="routes__empty">No pude leer el estado del sistema.</p>}
      {actionError && (
        <p className="routes__empty system__error" role="alert" data-testid="action-error">
          {actionError}
        </p>
      )}
      {snap && (
        <>
          <h3 className="routes__subtitle">Mantener la Mac despierta</h3>
          <div className="system__block">
            <label className="system__switch">
              <button
                type="button"
                role="switch"
                aria-checked={snap.awake}
                aria-label="Mantener la Mac despierta"
                data-testid="awake-toggle"
                className="switch"
                onClick={() => apply(window.termia.system.setAwake(!snap.awake))}
              />
              <span>{snap.awake ? 'Encendido' : 'Apagado'}</span>
            </label>
          </div>

          <h3 className="routes__subtitle">Quién la mantiene despierta</h3>
          {snap.holders.length === 0 ? (
            <p className="routes__empty">Nada la mantiene despierta.</p>
          ) : (
            <ul className="system__list">
              {snap.holders.map((h) => (
                <HolderRow key={h.pid} h={h} onTerminate={() => setAsking(h)} />
              ))}
            </ul>
          )}

          <h3 className="routes__subtitle">Servicios</h3>
          {snap.configError && <p className="routes__empty">{snap.configError}</p>}
          {snap.services.length === 0 ? (
            <p className="routes__empty" data-testid="no-services">
              No hay servicios. Se configuran en <code>config.json</code>, dentro de la carpeta de datos:{' '}
              <code>{snap.dataDir}</code>
            </p>
          ) : (
            <ul className="system__list">
              {snap.services.map((s) => (
                <ServiceRow key={s.index} s={s} onAct={(a) => apply(window.termia.system.service(s.index, a))} />
              ))}
            </ul>
          )}
        </>
      )}
      {asking && (
        <ConfirmDialog
          message={`¿Terminar ${asking.process} (PID ${asking.pid})?${sinceSpan(asking.since) ? ` Lleva ${sinceSpan(asking.since)} impidiendo el reposo.` : ''}`}
          confirmLabel="Terminar"
          cancelLabel="Cancelar"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            const pid = asking.pid
            setAsking(null)
            apply(window.termia.system.terminate(pid))
          }}
        />
      )}
    </section>
  )
}
