import { useEffect, useRef, useState } from 'react'
import type { GitlabJob, GitlabPipeline, PipelineDetail, PipelineFindings } from '../../../../shared/gitlab'
import { setGitlabReveal, useGitlabActivity } from '../../state/gitlabActivity'
import { FailedJob } from './FailedJob'
import { progressText, securityLine, STATUS_NAMES, statusIcon } from './gitlabFormat'

const SEVERITY_NAMES = {
  critical: 'crítica',
  high: 'alta',
  medium: 'media',
  low: 'baja'
} as const

function JobLine({ job }: { job: GitlabJob }): React.JSX.Element {
  const icon = statusIcon(job.status)
  return (
    <li className="gitlab__job" data-testid="gitlab-job" data-status={job.status}>
      <span className={`gitlab__icon gitlab__icon--${icon.tone}`} aria-hidden="true">
        {icon.glyph}
      </span>
      <span className="gitlab__job-name">{job.name}</span>
      <span className="gitlab__muted">{STATUS_NAMES[job.status]}</span>
    </li>
  )
}

// Un pipeline: estado, progreso o hace cuánto terminó, los jobs que fallaron y
// los hallazgos de seguridad. Al desplegarlo muestra sus etapas, sus jobs y sus
// pipelines hijos.
// `holdReveal`: el bloque de arriba de la vista, que muestra el pipeline pedido
// mientras no se cierre; una fila común lo despliega una sola vez.
export function PipelineRow({
  pipeline: p,
  label,
  repoName,
  holdReveal = false
}: {
  pipeline: GitlabPipeline
  label: string
  repoName: string
  holdReveal?: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState<PipelineDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showFindings, setShowFindings] = useState(false)
  // Los hallazgos se piden aparte, al abrir «Seguridad»: pueden ser varias páginas.
  const [findings, setFindings] = useState<PipelineFindings | null>(null)
  const [findingsError, setFindingsError] = useState<string | null>(null)
  const reveal = useGitlabActivity().reveal
  const row = useRef<HTMLDivElement>(null)
  const icon = statusIcon(p.status)
  const security = p.security ? securityLine(p.security) : null

  const load = (): void => {
    setError(null)
    window.termia.gitlab
      .pipeline(p.projectId, p.id)
      .then(setDetail)
      .catch(() => setError('No se pudo leer el pipeline'))
  }

  // Un pipeline sin terminar cambia: al volver a desplegarlo se pide de nuevo.
  const toggle = (): void => {
    const next = !open
    setOpen(next)
    if (next) load()
  }

  // El clic en un aviso o en la barra de estado despliega este pipeline y lo trae
  // a la vista. Una fila lo hace una vez: después, volver a la vista no la despliega.
  useEffect(() => {
    if (reveal && reveal.pipeline.projectId === p.projectId && reveal.pipeline.id === p.id) {
      setOpen(true)
      load()
      row.current?.scrollIntoView({ block: 'nearest' })
      if (!holdReveal) setGitlabReveal(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal, p.projectId, p.id])

  // Si cambia de estado con el detalle abierto, el detalle se vuelve a pedir.
  const lastStatus = useRef(p.status)
  useEffect(() => {
    if (lastStatus.current === p.status) return
    lastStatus.current = p.status
    if (open) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.status])

  return (
    <div className="gitlab__pipeline-wrap" ref={row} data-testid="gitlab-pipeline" data-status={p.status} data-pipeline={p.id}>
      <button className="gitlab__pipeline" aria-expanded={open} onClick={toggle} title={`Pipeline #${p.id}: ${STATUS_NAMES[p.status]}`}>
        <span className={`gitlab__icon gitlab__icon--${icon.tone}`} aria-hidden="true">
          {icon.glyph}
        </span>
        <span className="gitlab__pipeline-label">{label}</span>
        <span className="gitlab__muted gitlab__when">{progressText(p, Date.now())}</span>
      </button>
      {p.failedJobs.map((j) => (
        <FailedJob key={j.id} job={j} projectId={p.projectId} repoName={repoName} label={label} />
      ))}
      {security && (
        <button
          className="gitlab__security"
          data-testid="gitlab-security"
          aria-expanded={showFindings}
          onClick={() => {
            const next = !showFindings
            setShowFindings(next)
            if (next && !findings) {
              setFindingsError(null)
              window.termia.gitlab
                .findings(p.projectId, p.id)
                .then((f) => (f ? setFindings(f) : setFindingsError('GitLab no dio los hallazgos')))
                .catch(() => setFindingsError('No se pudieron leer los hallazgos'))
            }
          }}
        >
          Seguridad: {security}
        </button>
      )}
      {showFindings && !findings && (
        <p className={`gitlab__nothing${findingsError ? ' system__error' : ''}`} role={findingsError ? 'alert' : undefined}>
          {findingsError ?? 'Cargando…'}
        </p>
      )}
      {showFindings && findings && (
        <ul className="gitlab__findings" data-testid="gitlab-findings">
          {findings.findings.map((f, i) => (
            <li key={i}>
              {/* Lleva a su vulnerabilidad en GitLab o, si no tiene, a la pestaña de seguridad del pipeline. */}
              <button
                className="gitlab__finding"
                data-testid="gitlab-finding"
                disabled={!f.url}
                title={f.url ? 'Abrir en GitLab' : undefined}
                onClick={() => f.url && window.termia.openExternal(f.url)}
              >
                <span className={`gitlab__sev gitlab__sev--${f.severity}`}>{SEVERITY_NAMES[f.severity]}</span>
                <span className="gitlab__finding-title">{f.title}</span>
                <span className="gitlab__muted">{[f.scanner, f.file].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
          {findings.more && (
            <li className="gitlab__muted gitlab__finding-more">
              Son más de 1000: el resto está en{' '}
              {p.url ? (
                <button className="gitlab__link" onClick={() => window.termia.openExternal(`${p.url}/security`)}>
                  la pestaña de seguridad del pipeline
                </button>
              ) : (
                'GitLab'
              )}
              .
            </li>
          )}
        </ul>
      )}
      {open && (
        <div className="gitlab__detail" data-testid="gitlab-pipeline-detail">
          {error && (
            <p className="gitlab__nothing system__error" role="alert">
              {error}
            </p>
          )}
          {!detail && !error && <p className="gitlab__nothing">Cargando…</p>}
          {detail?.stages.map((st) => (
            <div key={st.name} className="gitlab__stage">
              <span className="gitlab__stage-name">{st.name}</span>
              <ul className="gitlab__jobs">
                {st.jobs.map((j) =>
                  j.status === 'failed' ? (
                    <li key={j.id}>
                      <FailedJob job={j} projectId={p.projectId} repoName={repoName} label={label} />
                    </li>
                  ) : (
                    <JobLine key={j.id} job={j} />
                  )
                )}
              </ul>
            </div>
          ))}
          {detail?.bridges.map((b) =>
            b.downstream ? (
              <div key={b.job.id} className="gitlab__child">
                <PipelineRow
                  pipeline={{
                    id: b.downstream.pipelineId,
                    projectId: b.downstream.projectId,
                    ref: b.job.name,
                    status: b.downstream.status,
                    url: b.downstream.url,
                    updatedAt: null,
                    finishedAt: null,
                    progress: null,
                    failedJobs: [],
                    security: null
                  }}
                  label={`↳ ${b.job.name}`}
                  repoName={repoName}
                />
              </div>
            ) : (
              <ul key={b.job.id} className="gitlab__jobs">
                <JobLine job={b.job} />
              </ul>
            )
          )}
          {p.url && (
            <button className="gitlab__link" onClick={() => window.termia.openExternal(p.url!)}>
              Abrir en GitLab
            </button>
          )}
        </div>
      )}
    </div>
  )
}
