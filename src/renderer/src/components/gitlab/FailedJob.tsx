import type { GitlabJob } from '../../../../shared/gitlab'
import { appStore } from '../../state/store'

// Un job que falló, siempre a la vista bajo su pipeline: su log en una pestaña
// de solo lectura y «Explicar», que se lo pasa a Claude. Si es el bridge de un
// pipeline hijo, solo lo dice: el job que falló está en el hijo.
export function FailedJob({
  job,
  projectId,
  repoName,
  label
}: {
  job: GitlabJob
  projectId: number
  repoName: string
  label: string
}): React.JSX.Element {
  return (
    <div className="gitlab__job-failed" data-testid="gitlab-job-failed">
      <span className="gitlab__icon gitlab__icon--fail" aria-hidden="true">
        ▸
      </span>
      <span className="gitlab__job-name">{job.name}</span>
      {job.kind === 'bridge' ? (
        // Un bridge no tiene log propio: el detalle está en su pipeline hijo, al desplegar.
        <span className="gitlab__muted">falló su pipeline hijo</span>
      ) : (
        <>
          <span className="gitlab__muted">falló</span>
          <span className="gitlab__job-actions">
            <button
              className="button button--small"
              data-testid="gitlab-view-log"
              onClick={() => appStore.openCiLog(projectId, job.id, `${job.name} · ${repoName}`, job.url)}
            >
              Ver log
            </button>
            <button
              className="button button--small"
              data-testid="gitlab-explain-job"
              onClick={() => void appStore.explainCiJob(projectId, job.id, `${job.name} · ${repoName} ${label}`)}
            >
              Explicar
            </button>
          </span>
        </>
      )}
    </div>
  )
}
