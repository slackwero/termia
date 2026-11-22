import { useCallback, useEffect, useRef, useState } from 'react'
import type { ListeningPort, RouterResult } from '../../../../shared/ports'
import { startPolling } from '../../state/polling'
import { ConfirmDialog } from '../ConfirmDialog'
import { actionErrorMessage } from '../system/actionError'
import { PortsSection, type PortAsk } from './PortsSection'
import { RouterSection } from './RouterSection'
import { groupPorts, openWarning } from './portsModel'

const REFRESH_MS = 5000

type Asking = PortAsk | { kind: 'open'; port: number } | { kind: 'close'; port: number; name: string }

function confirmCopy(a: Asking, ports: ListeningPort[]): { message: string; label: string } {
  switch (a.kind) {
    case 'kill':
      return {
        message: `¿Terminar ${a.port.label} (PID ${a.port.pid}), que escucha en el puerto ${a.port.port}?`,
        label: 'Terminar'
      }
    case 'stop': {
      const c = a.port.container!
      return { message: `¿Detener el contenedor ${c.name} (${c.image})? Se apagan todos sus puertos.`, label: 'Detener' }
    }
    case 'open':
      return {
        message: `Esto expone el puerto ${a.port} de esta Mac a internet. ${openWarning(a.port, ports)}`,
        label: 'Abrir'
      }
    case 'close':
      return { message: `¿Cerrar la regla «${a.name}» del puerto ${a.port} en el router?`, label: 'Cerrar' }
  }
}

// Tres secciones: el router (lo expuesto a internet), lo tuyo y, plegados, las
// apps y macOS. Cada puerto tiene a lo más una acción, la que decide el proceso principal.
export function PortsView(): React.JSX.Element {
  const [ports, setPorts] = useState<ListeningPort[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [canForward, setCanForward] = useState(false)
  const [configError, setConfigError] = useState<string | null>(null)
  const [router, setRouter] = useState<RouterResult | null>(null)
  const [routerBusy, setRouterBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [actionOutput, setActionOutput] = useState<string | null>(null)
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

  // Las acciones del router van de una en una: los botones quedan deshabilitados.
  const runRouter = useCallback((job: () => Promise<RouterResult>, kind: 'read' | 'action'): void => {
    setActionError(null)
    setRouterBusy(true)
    if (kind === 'read') {
      setReading(true)
      setActionOutput(null)
    }
    job()
      .then((r) => {
        if (!alive.current) return
        setRouter(r)
        setActionOutput(r.actionOutput || null)
      })
      .catch((err: unknown) => alive.current && setActionError(actionErrorMessage(err)))
      .finally(() => {
        if (!alive.current) return
        setRouterBusy(false)
        setReading(false)
      })
  }, [])

  useEffect(() => {
    alive.current = true
    const stopPolling = startPolling(refresh, REFRESH_MS)
    // El router se lee una sola vez por sesión de la app: al volver a la vista se
    // muestra la última lectura.
    window.termia.ports
      .routerConfigured()
      .then(async (r) => {
        if (!alive.current) return
        setCanForward(r.configured)
        setConfigError(r.error)
        if (!r.configured) return
        const last = await window.termia.ports.routerLast()
        if (!alive.current) return
        if (last) {
          setRouter(last)
          setActionOutput(last.actionOutput || null)
        } else runRouter(() => window.termia.ports.routerList(), 'read')
      })
      .catch(() => undefined)
    return () => {
      alive.current = false
      stopPolling()
    }
  }, [refresh, runRouter])

  const confirm = (a: Asking): void => {
    setAsking(null)
    setActionError(null)
    const fail = (err: unknown): void => {
      if (alive.current) setActionError(actionErrorMessage(err))
    }
    if (a.kind === 'kill') window.termia.ports.kill(a.port.pid, a.port.port).then(refresh).catch(fail)
    else if (a.kind === 'stop') window.termia.ports.stopContainer(a.port.container!.name).then(refresh).catch(fail)
    else if (a.kind === 'open') runRouter(() => window.termia.ports.routerOpen(a.port), 'action')
    else runRouter(() => window.termia.ports.routerClose(a.port), 'action')
  }

  const list = ports ?? []
  const groups = groupPorts(list)
  const dialog = asking ? confirmCopy(asking, list) : null

  return (
    <section className="consoles ports" data-testid="view-ports" aria-label="Puertos">
      <header className="routes__header">
        <h2 className="section-title">PUERTOS</h2>
      </header>
      {configError && (
        <p className="routes__empty system__error" role="alert" data-testid="ports-config-error">
          El reenvío de puertos no está disponible: {configError}
        </p>
      )}
      {actionError && (
        <p className="routes__empty system__error" role="alert" data-testid="action-error">
          {actionError}
        </p>
      )}
      {canForward && (
        <RouterSection
          result={router}
          ports={list}
          busy={routerBusy}
          reading={reading}
          actionOutput={actionOutput}
          now={Date.now()}
          onReread={() => runRouter(() => window.termia.ports.routerList(), 'read')}
          onOpen={(port) => setAsking({ kind: 'open', port })}
          onClose={(port, name) => setAsking({ kind: 'close', port, name })}
          onCopy={(text) => window.termia.app.copyText(text)}
        />
      )}
      {listError && (
        <p className="routes__empty system__error" role="alert" data-testid="ports-error">
          {listError}
        </p>
      )}
      {ports && (
        <>
          <PortsSection group="tuyo" title="Tuyos" ports={groups.tuyo} collapsible={false} empty="Nada tuyo escucha en TCP." onAsk={setAsking} />
          <PortsSection group="app" title="Apps" ports={groups.app} collapsible onAsk={setAsking} />
          <PortsSection group="sistema" title="macOS" ports={groups.sistema} collapsible onAsk={setAsking} />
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
