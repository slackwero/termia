import { useCallback, useEffect, useRef, useState } from 'react'
import type { ForgeOverview, ForgePipeline, ForgeRequest, PipelineState } from '../../../../shared/forge'
import { relativeTime } from '../../../../shared/time'
import { startPolling } from '../../state/polling'
import { useAppState } from '../../state/store'

const REFRESH_MS = 60_000

const STATE_LABEL: Record<PipelineState, string> = {
  success: 'Pasó',
  failed: 'Falló',
  running: 'En curso',
  pending: 'Pendiente',
  canceled: 'Cancelado',
  skipped: 'Omitido',
  manual: 'Manual',
  other: 'Otro'
}

// El comando que el mensaje de «needs-auth» pide correr, si lo trae.
function commandIn(message: string): string | null {
  return /(termia-secreto guardar .+|gh auth login)$/.exec(message)?.[1] ?? null
}

function open(url: string | null): void {
  if (url) window.termia.openExternal(url)
}

function PipelineDot({ state }: { state: PipelineState | null }): React.JSX.Element | null {
  if (!state) return null
  return <span className={`mr-dot mr-dot--${state}`} data-testid="mr-dot" title={STATE_LABEL[state]} />
}

function Pipeline({ pipeline, now }: { pipeline: ForgePipeline; now: number }): React.JSX.Element {
  const when = pipeline.updatedAt ? Date.parse(pipeline.updatedAt) : NaN
  return (
    <div className="mr-pipeline" data-testid="mr-pipeline">
      <div className="mr-pipeline__head">
        <span className={`mr-chip mr-chip--${pipeline.state}`} data-state={pipeline.state} data-testid="mr-chip">{STATE_LABEL[pipeline.state]}</span>
        <span className="mr-pipeline__ref">{pipeline.ref}</span>
        {!Number.isNaN(when) && <span className="mr-pipeline__when">{relativeTime(when, now)}</span>}
        {pipeline.url && (
          <button className="mr-link" onClick={() => open(pipeline.url)}>
            Abrir
          </button>
        )}
      </div>
      {pipeline.failedJobs.map((j, i) => (
        <div className="mr-job" data-testid="mr-job" key={`${j.name}-${i}`}>
          <button className="mr-link" disabled={!j.url} onClick={() => open(j.url)}>
            {j.reason ? `${j.name} · ${j.reason}` : j.name}
          </button>
          {j.stage && <span className="mr-job__stage">{j.stage}</span>}
        </div>
      ))}
      {pipeline.yamlErrors && <pre className="mr-yaml">{pipeline.yamlErrors}</pre>}
    </div>
  )
}

function Row({ r, now, testId = 'mr' }: { r: ForgeRequest; now: number; testId?: string }): React.JSX.Element {
  const when = r.updatedAt ? Date.parse(r.updatedAt) : NaN
  const flags = [r.draft ? 'borrador' : null, r.approved ? 'aprobado' : null].filter(Boolean).join(' · ')
  return (
    <button className="console-row mr-row" data-testid={testId} title={r.url} onClick={() => open(r.url)}>
      <span className="console-row__text">
        <span className="console-row__name">
          #{r.number} {r.title}
        </span>
        <span className="console-row__detail">
          {r.branch}
          {r.author ? ` · ${r.author}` : ''}
          {!Number.isNaN(when) ? ` · ${relativeTime(when, now)}` : ''}
          {flags ? ` · ${flags}` : ''}
        </span>
      </span>
      <PipelineDot state={r.pipeline} />
    </button>
  )
}

export function MergeRequestsView(): React.JSX.Element {
  const project = useAppState((s) => s.consoles.find((c) => c.id === s.activeId)?.project ?? null)
  const branch = useAppState((s) => s.consoles.find((c) => c.id === s.activeId)?.git?.branch ?? null)
  const root = project?.inRepo ? project.root : null
  // null: cargando. Se vuelve a null al cambiar de raíz o rama.
  const [data, setData] = useState<ForgeOverview | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [refreshing, setRefreshing] = useState(false)
  const reload = useRef<(fresh: boolean) => void>(() => undefined)

  useEffect(() => {
    // Solo al cambiar de raíz o de rama se vuelve a «Cargando…»; actualizar y el sondeo conservan lo que hay.
    setData(null)
    setRefreshing(false)
    if (!root) return
    let cancelled = false
    let inFlight = false
    const load = (fresh: boolean): void => {
      if (inFlight) return
      inFlight = true
      setRefreshing(true)
      window.termia.forge
        .overview(root, branch, fresh ? { fresh: true } : undefined)
        .then((o) => {
          if (cancelled) return
          setData(o)
          setNow(Date.now())
        })
        .catch(() => {
          if (!cancelled) setData({ status: 'error', kind: null, message: 'No se pudo consultar el remoto' })
        })
        .finally(() => {
          inFlight = false
          if (!cancelled) setRefreshing(false)
        })
    }
    reload.current = load
    const stopPolling = startPolling(() => load(false), REFRESH_MS)
    return () => {
      cancelled = true
      reload.current = () => undefined
      stopPolling()
    }
  }, [root, branch])

  const refresh = useCallback(() => reload.current(true), [])

  return (
    <section className="consoles" data-testid="view-mrs" aria-label="Merge requests">
      <header className="routes__header">
        <h2 className="section-title">MERGE REQUESTS</h2>
      </header>
      {!root ? (
        <p className="routes__empty">Abre una consola dentro de un repo git</p>
      ) : (
        <>
          <div className="sessions__bar">
            <span className="sessions__project">
              {project?.name}
              {data?.status === 'ok' ? ` · ${data.kind === 'github' ? 'GitHub' : 'GitLab'} · ${data.repo}` : ''}
            </span>
            <button className="sessions__toggle" onClick={refresh} disabled={refreshing}>
              {refreshing && data !== null ? 'Actualizando…' : 'Actualizar'}
            </button>
          </div>
          {data === null && <p className="routes__empty">Cargando…</p>}
          {data && data.status !== 'ok' && (
            <div className="mr-state" data-testid="mr-state">
              <p className="routes__empty">{data.message}</p>
              {data.status === 'needs-auth' && commandIn(data.message) && (
                <div className="mr-command">
                  <code>{commandIn(data.message)}</code>
                  <button className="sessions__toggle" onClick={() => window.termia.app.copyText(commandIn(data.message) ?? '')}>
                    Copiar
                  </button>
                </div>
              )}
            </div>
          )}
          {data?.status === 'ok' && (
            <>
              <h3 className="section-title mr-title">ESTA RAMA</h3>
              {data.branch === null ? (
                <p className="routes__empty">La consola está en un commit suelto, sin rama.</p>
              ) : (
                <>
                  {data.current ? (
                    <Row r={data.current} now={now} testId="mr-current" />
                  ) : (
                    <p className="routes__empty">La rama {data.branch} no tiene PR/MR abierto.</p>
                  )}
                  {data.pipeline && <Pipeline pipeline={data.pipeline} now={now} />}
                </>
              )}
              <h3 className="section-title mr-title">ABIERTOS</h3>
              {data.open.length === 0 && <p className="routes__empty">No hay PR/MR abiertos.</p>}
              {data.open.map((r) => (
                <Row key={r.number} r={r} now={now} />
              ))}
            </>
          )}
        </>
      )}
    </section>
  )
}
