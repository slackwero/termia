import type { GitlabJob } from '../../../../shared/gitlab'

// Un job que falló, siempre a la vista bajo su pipeline.
export function FailedJob({ job }: { job: GitlabJob; projectId: number; repoName: string; label: string }): React.JSX.Element {
  return (
    <div className="gitlab__job-failed" data-testid="gitlab-job-failed">
      <span className="gitlab__icon gitlab__icon--fail" aria-hidden="true">
        ▸
      </span>
      <span className="gitlab__job-name">{job.name}</span>
      <span className="gitlab__muted">falló</span>
    </div>
  )
}
