import type { GitlabConsoleGroup } from '../../../../shared/gitlab'
import { followRepo, refreshGitlab } from '../../state/gitlabActivity'
import { projectColorOf, useAppState } from '../../state/store'
import { shortenHome } from '../statusBarFormat'
import { RepoBlock } from './RepoBlock'

// Los repos de una carpeta de consola (una o varias consolas abiertas ahí).
export function ConsoleGroup({ group }: { group: GitlabConsoleGroup }): React.JSX.Element {
  const color = useAppState((s) => projectColorOf(s, group.folder))
  const home = window.termia.config.home
  const name = group.folder === home ? '~' : (group.folder.split('/').pop() ?? group.folder)
  const shown = group.repos.filter((r) => !r.deferred)
  const more = group.repos.length - shown.length
  return (
    <section className="gitlab__group" data-testid="gitlab-group" data-folder={group.folder} aria-label={`Consola en ${name}`}>
      <header className="gitlab__group-header">
        <span className="gitlab__dot" style={{ background: color }} aria-hidden="true" />
        <span className="gitlab__group-name" title={shortenHome(group.folder, home)}>
          {name}
        </span>
        {group.consoleIds.length > 1 && <span className="gitlab__muted">({group.consoleIds.length} consolas)</span>}
      </header>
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
    </section>
  )
}
