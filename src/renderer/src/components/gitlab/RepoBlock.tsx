import { useState } from 'react'
import type { GitlabMrItem, GitlabRepoBlock } from '../../../../shared/gitlab'
import { hideRepo } from '../../state/gitlabActivity'
import { isRepoOpen, setRepoOpen, useGitlabFolds } from '../../state/gitlabFolding'
import { Chevron } from '../Chevron'
import { ConfirmDialog } from '../ConfirmDialog'
import { mergeLabel, repoSummary } from './gitlabFormat'
import { PipelineRow } from './PipelineRow'

const MERGE_TONE: Partial<Record<GitlabMrItem['state'], string>> = {
  mergeable: 'gitlab__badge--ok',
  conflict: 'gitlab__badge--fail',
  'pipeline-failed': 'gitlab__badge--fail'
}

function MrRow({ mr, repoName }: { mr: GitlabMrItem; repoName: string }): React.JSX.Element {
  const label = mergeLabel(mr.state)
  return (
    <li className="gitlab__mr-item" data-testid="gitlab-mr" data-iid={mr.iid}>
      <button className="gitlab__mr" disabled={!mr.url} onClick={() => mr.url && window.termia.openExternal(mr.url)}>
        <span className="gitlab__mr-title">{mr.title}</span>
        <span className="gitlab__mr-meta">
          <span className="gitlab__muted">
            !{mr.iid} {mr.source} → {mr.target}
          </span>
          {label && <span className={`gitlab__badge ${MERGE_TONE[mr.state] ?? ''}`}>{label}</span>}
        </span>
      </button>
      {mr.pipeline && <PipelineRow pipeline={mr.pipeline} label={`!${mr.iid}`} repoName={repoName} />}
    </li>
  )
}

// Un repo seguido por una carpeta de consola: sus MRs y sus pipelines recientes.
// Se pliega con un clic en su nombre; plegado, muestra un resumen en una línea.
export function RepoBlock({ repo, folder }: { repo: GitlabRepoBlock; folder: string }): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  const open = isRepoOpen(useGitlabFolds(), folder, repo.projectPath)
  // Los de Claude se ocultan sin preguntar (se pueden volver a seguir); los manuales piden confirmación.
  const hide = (): void => {
    if (repo.origin === 'manual') setAsking(true)
    else void hideRepo(folder, repo.projectPath)
  }
  const empty = repo.mrs.length === 0 && repo.pipelines.length === 0
  return (
    <div className="gitlab__repo" data-testid="gitlab-repo" data-project={repo.projectPath} data-origin={repo.origin} data-open={open ? 'true' : 'false'}>
      <div className="gitlab__repo-header">
        <button
          className="gitlab__repo-toggle"
          data-testid="gitlab-repo-toggle"
          aria-expanded={open}
          title={repo.projectPath}
          onClick={() => setRepoOpen(folder, repo.projectPath, !open)}
        >
          <span className="gitlab__chevron" aria-hidden="true">
            <Chevron open={open} size={11} />
          </span>
          <span className="gitlab__repo-name">{repo.name}</span>
          {repo.branch && <span className="gitlab__muted gitlab__repo-branch">{repo.branch}</span>}
        </button>
        <span className="gitlab__spacer" />
        {repo.origin !== 'folder' && (
          <button className="gitlab__hide" data-testid="gitlab-hide" aria-label={`Dejar de seguir ${repo.name}`} title="Dejar de seguir" onClick={hide}>
            ×
          </button>
        )}
      </div>
      {!open ? (
        <p className={`gitlab__nothing gitlab__summary${repo.error ? ' system__error' : ''}`} data-testid="gitlab-repo-summary">
          {repoSummary(repo)}
        </p>
      ) : repo.missing ? (
        <p className="gitlab__nothing">No se encontró el clon</p>
      ) : repo.error ? (
        <p className="gitlab__nothing system__error">{repo.error}</p>
      ) : empty ? (
        <p className="gitlab__nothing">Nada en movimiento</p>
      ) : (
        <ul className="gitlab__list">
          {repo.mrs.map((mr) => (
            <MrRow key={mr.iid} mr={mr} repoName={repo.name} />
          ))}
          {repo.pipelines.map((p) => (
            <li key={p.id}>
              <PipelineRow pipeline={p} label={p.ref} repoName={repo.name} />
            </li>
          ))}
        </ul>
      )}
      {asking && (
        <ConfirmDialog
          message={`¿Dejar de seguir ${repo.name} en esta carpeta?`}
          confirmLabel="Dejar de seguir"
          cancelLabel="Cancelar"
          onConfirm={() => {
            setAsking(false)
            void hideRepo(folder, repo.projectPath)
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  )
}
