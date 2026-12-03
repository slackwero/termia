import type { GitlabConsoleGroup } from '../../../../shared/gitlab'
import { followRepo, refreshGitlab } from '../../state/gitlabActivity'
import { isGroupOpen, setGroupOpen, useGitlabFolds } from '../../state/gitlabFolding'
import { projectColorOf, useAppState } from '../../state/store'
import { Chevron } from '../Chevron'
import { shortenHome } from '../statusBarFormat'
import { groupSummary } from './gitlabFormat'
import { RepoBlock } from './RepoBlock'

// Los repos de una carpeta de consola (una o varias consolas abiertas ahí). Se
// pliega con un clic en el encabezado: sin tocarlo, va abierto solo si es el de
// la consola activa; plegado, muestra un resumen.
export function ConsoleGroup({ group, active }: { group: GitlabConsoleGroup; active: boolean }): React.JSX.Element {
  const color = useAppState((s) => projectColorOf(s, group.folder))
  const open = isGroupOpen(useGitlabFolds(), group.folder, active)
  const home = window.termia.config.home
  const name = group.folder === home ? '~' : (group.folder.split('/').pop() ?? group.folder)
  const shown = group.repos.filter((r) => !r.deferred)
  const more = group.repos.length - shown.length
  return (
    <section
      className="gitlab__group"
      data-testid="gitlab-group"
      data-folder={group.folder}
      data-open={open ? 'true' : 'false'}
      aria-label={`Consola en ${name}`}
    >
      <button
        className="gitlab__group-toggle"
        data-testid="gitlab-group-toggle"
        aria-expanded={open}
        title={shortenHome(group.folder, home)}
        onClick={() => setGroupOpen(group.folder, !open)}
      >
        {/* La flecha, el punto y el nombre en una línea: un nombre largo se corta con «…». */}
        <span className="gitlab__group-header">
          <span className="gitlab__chevron" aria-hidden="true">
            <Chevron open={open} size={11} />
          </span>
          <span className="gitlab__dot" style={{ background: color }} aria-hidden="true" />
          <span className="gitlab__group-name">{name}</span>
          {group.consoleIds.length > 1 && <span className="gitlab__muted gitlab__group-count">({group.consoleIds.length} consolas)</span>}
        </span>
        {!open && (
          <span className="gitlab__muted gitlab__summary" data-testid="gitlab-group-summary">
            {groupSummary(group)}
          </span>
        )}
      </button>
      {open && (
        <>
          {shown.map((r) => (
            <RepoBlock key={r.projectPath} repo={r} folder={group.folder} />
          ))}
          {more > 0 && (
            <button className="gitlab__more" data-testid="gitlab-more-repos" onClick={() => refreshGitlab({ expand: [group.folder] })}>
              y {more} {more === 1 ? 'repo más' : 'repos más'}
            </button>
          )}
          <button className="gitlab__follow" data-testid="gitlab-follow" onClick={() => void followRepo(group.consoleIds[0]!)}>
            + Seguir otro repo…
          </button>
        </>
      )}
    </section>
  )
}
