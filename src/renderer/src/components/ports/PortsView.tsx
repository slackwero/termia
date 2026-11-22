import { useCallback, useEffect, useRef, useState } from 'react'
import { composeTabName } from '../../../../shared/naming'
import type { ListeningPort, RouterResult } from '../../../../shared/ports'
import { startPolling } from '../../state/polling'
import { appStore, useAppState } from '../../state/store'
import { ConfirmDialog } from '../ConfirmDialog'
import { actionErrorMessage } from '../system/actionError'

const REFRESH_MS = 5000

type Asking =
  | { kind: 'kill'; port: ListeningPort }
  | { kind: 'open'; port: ListeningPort }
  | { kind: 'close'; port: number; name: string }

const EXPOSURE_LABEL = { all: 'todas las interfaces', local: 'solo esta Mac' } as const

function exposureText(p: ListeningPort): string {
  return p.exposure === 'address' ? p.addresses.join(', ') : EXPOSURE_LABEL[p.exposure]
}

function useConsoleName(id: string | null): string | null {
  const c = useAppState((s) => (id ? s.consoles.find((x) => x.id === id) : undefined))
  if (!c) return null
  return composeTabName({
    project: c.project?.name ?? null,
    phase: c.phase,
    commandLine: c.commandLine,
    shellName: c.shellName,
    processName: c.processName,
    manualName: c.manualName,
    claudeTitle: c.claude?.title ?? null
  }).full
}

function PortRow(p: {
  port: ListeningPort
  canForward: boolean
  busy: boolean
  onAsk: (a: Asking) => void
  onCopy: () => void
}): React.JSX.Element {
  const { port } = p
  const consoleName = useConsoleName(port.consoleId)
  return (
    <li className="system__item" data-testid="port">
      <div className="system__line">
        <span className="system__name">
          <span className="ports__number">{port.port}</span> {port.process}{' '}
          <span className="system__muted">PID {port.pid}</span>
        </span>
        <span
          className={port.exposure === 'all' ? 'ports__chip ports__chip--all' : 'ports__chip'}
          data-testid="port-exposure"
        >
          {exposureText(port)}
        </span>
      </div>
      {port.consoleId && consoleName && (
        <button
          className="ports__console"
          data-testid="port-console"
          onClick={() => appStore.activate(port.consoleId as string)}
        >
          {consoleName}
        </button>
      )}
      <div className="system__actions">
        <button
          className="button button--small"
          onClick={() => void window.termia.openExternal(`http://localhost:${port.port}`)}
        >
          Abrir
        </button>
        <button className="button button--small" onClick={p.onCopy}>
          Copiar URL
        </button>
        <button className="button button--small" onClick={() => p.onAsk({ kind: 'kill', port })}>
          Terminar
        </button>
        {p.canForward && (
          <button className="button button--small" disabled={p.busy} onClick={() => p.onAsk({ kind: 'open', port })}>
            Abrir en el router
          </button>
        )}
      </div>
    </li>
  )
}

function confirmCopy(a: Asking): { message: string; label: string } {
  switch (a.kind) {
    case 'kill':
      return { message: `¿Terminar ${a.port.process} (PID ${a.port.pid}), que escucha en el puerto ${a.port.port}?`, label: 'Terminar' }
    case 'open': {
      const exposes = `Esto expone el puerto ${a.port.port} a internet.`
      const local =
        a.port.exposure === 'local'
          ? ' Ahora escucha en «solo esta Mac»: el router no le va a llegar sin un relé.'
          : ''
      return { message: exposes + local, label: 'Abrir en el router' }
    }
    case 'close':
      return { message: `¿Cerrar la regla «${a.name}» del puerto ${a.port} en el router?`, label: 'Cerrar' }
  }
}

export function PortsView(): React.JSX.Element {
  const [ports, setPorts] = useState<ListeningPort[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [canForward, setCanForward] = useState(false)
  const [configError, setConfigError] = useState<string | null>(null)
  const [router, setRouter] = useState<RouterResult | null>(null)
  const [routerBusy, setRouterBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const alive = useRef(true)
  const loading = useRef(false)

  const refresh = useCallback((): void => {
    if (loading.current) return
    loading.current = true
    window.termia.ports
      .list()
      .then((list) => {
        if (!alive.current) return
        setPorts(list)
        setListError(null)
      })
      .catch((err: unknown) => {
        if (alive.current) setListError(actionErrorMessage(err))
      })
      .finally(() => {
        loading.current = false
      })
  }, [])

  useEffect(() => {
    alive.current = true
    const stopPolling = startPolling(refresh, REFRESH_MS)
    window.termia.ports
      .routerConfigured()
      .then((r) => {
        if (!alive.current) return
        setCanForward(r.configured)
        setConfigError(r.error)
      })
      .catch(() => undefined)
    return () => {
      alive.current = false
      stopPolling()
    }
  }, [refresh])

  // Las acciones del router corren de una en una: los botones quedan deshabilitados.
  const runRouter = (job: Promise<RouterResult>, isRead: boolean): void => {
    setActionError(null)
    setRouterBusy(true)
    if (isRead) setReading(true)
    job
      .then((r) => alive.current && setRouter(r))
      .catch((err: unknown) => alive.current && setActionError(actionErrorMessage(err)))
      .finally(() => {
        if (!alive.current) return
        setRouterBusy(false)
        setReading(false)
      })
  }

  const confirm = (a: Asking): void => {
    setAsking(null)
    if (a.kind === 'kill') {
      setActionError(null)
      window.termia.ports
        .kill(a.port.pid)
        .then(refresh)
        .catch((err: unknown) => alive.current && setActionError(actionErrorMessage(err)))
    } else if (a.kind === 'open') {
      runRouter(window.termia.ports.routerOpen(a.port.port), false)
    } else {
      runRouter(window.termia.ports.routerClose(a.port), false)
    }
  }

  const dialog = asking ? confirmCopy(asking) : null

  return (
    <section className="consoles" data-testid="view-ports" aria-label="Puertos">
      <header className="routes__header">
        <h2 className="section-title">PUERTOS</h2>
        <button className="button button--small" onClick={refresh}>
          Actualizar
        </button>
      </header>
      {configError && (
        <p className="routes__empty system__error" role="alert" data-testid="ports-config-error">
          El reenvío de puertos no está disponible: {configError}
        </p>
      )}
      {listError && (
        <p className="routes__empty system__error" role="alert" data-testid="ports-error">
          {listError}
        </p>
      )}
      {actionError && (
        <p className="routes__empty system__error" role="alert" data-testid="action-error">
          {actionError}
        </p>
      )}
      {ports && ports.length === 0 && !listError && <p className="routes__empty">Nada escucha en TCP.</p>}
      {ports && ports.length > 0 && (
        <ul className="system__list">
          {ports.map((p) => (
            <PortRow
              key={`${p.pid}:${p.port}`}
              port={p}
              canForward={canForward}
              busy={routerBusy}
              onAsk={setAsking}
              onCopy={() => window.termia.app.copyText(`http://localhost:${p.port}`)}
            />
          ))}
        </ul>
      )}

      {canForward && (
        <>
          <h3 className="routes__subtitle">Reenvío en el router</h3>
          <div className="system__block">
            <button className="button button--small" disabled={routerBusy} onClick={() => runRouter(window.termia.ports.routerList(), true)}>
              Leer reglas
            </button>
            {reading && <p className="system__muted" data-testid="router-loading">Leyendo el router…</p>}
          </div>
          {router?.rules && (
            <ul className="system__list">
              {router.rules.length === 0 && <li className="system__muted">El router no tiene reglas.</li>}
              {router.rules.map((r, i) => (
                <li className="system__item" data-testid="router-rule" key={`${r.external}:${r.name}:${i}`}>
                  <div className="system__line">
                    <span className="system__name">
                      <span className="ports__number">{r.external}</span> → {r.target}
                    </span>
                    <span className="system__muted">{r.active ? 'Activa' : 'Inactiva'}</span>
                  </div>
                  <span className="system__muted">
                    {r.proto} · {r.name}
                    {r.protected && ' · protegida'}
                  </span>
                  {!r.protected && r.externalPort !== null && (
                    <div className="system__actions">
                      <button
                        className="button button--small"
                        disabled={routerBusy}
                        onClick={() => setAsking({ kind: 'close', port: r.externalPort as number, name: r.name })}
                      >
                        Cerrar
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {router && router.other.length > 0 && (
            <pre className="system__detail">{router.other.join('\n')}</pre>
          )}
          {router?.output && (
            <pre className="system__detail" data-testid="router-output">
              {router.output}
            </pre>
          )}
          {router?.error && (
            <p className="routes__empty system__error" data-testid="router-error">
              {router.error}
            </p>
          )}
        </>
      )}

      {asking && dialog && (
        <ConfirmDialog
          message={dialog.message}
          confirmLabel={dialog.label}
          cancelLabel="Cancelar"
          onConfirm={() => confirm(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
    </section>
  )
}
