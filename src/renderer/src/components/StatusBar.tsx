import { canExplain, formatDuration } from '../state/consoleState'
import { appStore, useAppState } from '../state/store'
import { formatGitSummary, shortenHome } from './statusBarFormat'

export function StatusBar(): React.JSX.Element {
  const c = useAppState((s) => s.consoles.find((x) => x.id === s.activeId) ?? null)
  const git = c?.git ? formatGitSummary(c.git) : null
  const last = c?.lastCommand ?? null
  const home = window.termia.config.home

  return (
    <footer className="statusbar" data-testid="statusbar">
      {git && (
        <>
          <span className="statusbar__branch" data-testid="statusbar-git">
            {git.branch}
          </span>
          {git.changes > 0 && (
            <span className="statusbar__changes" data-testid="statusbar-changes" title={git.changesTitle}>
              ● <span className="statusbar__num">{git.changes}</span>
            </span>
          )}
          {git.aheadBehind ? (
            <span className="statusbar__num" data-testid="statusbar-ahead" title={git.aheadBehindTitle ?? undefined}>
              {git.aheadBehind}
            </span>
          ) : (
            git.aheadBehindTitle && <span className="statusbar__muted">{git.aheadBehindTitle}</span>
          )}
          {git.partial && (
            <span
              className="statusbar__muted"
              data-testid="statusbar-partial"
              title="Git tardó demasiado en responder: solo se conoce la rama, sin cambios ni remota"
            >
              estado incompleto
            </span>
          )}
          {git.operation && <span className="statusbar__operation">{git.operation}</span>}
          {git.conflicts && <span className="statusbar__fail">{git.conflicts}</span>}
        </>
      )}
      {c?.cwd && (
        <span className="statusbar__cwd" data-testid="statusbar-cwd" title={c.cwd}>
          {shortenHome(c.cwd, home)}
        </span>
      )}
      <span className="statusbar__spacer" />
      {c && canExplain(c) && (
        <button
          className="statusbar__explain"
          data-testid="statusbar-explain"
          title="Pedirle a Claude que explique el error (⇧⌘E)"
          onClick={() => void appStore.explainLast(c.id)}
        >
          Explicar
        </button>
      )}
      {last && (
        <span
          className={last.exitCode === 0 ? 'statusbar__ok' : 'statusbar__fail'}
          data-testid="statusbar-last"
          title={last.commandLine ?? undefined}
        >
          {last.exitCode === 0 ? '✓' : '✗'}
          {last.exitCode === 0 ? '' : <span className="statusbar__num"> {last.exitCode}</span>}
          {last.durationMs !== null && <span className="statusbar__num"> {formatDuration(last.durationMs)}</span>}
        </span>
      )}
    </footer>
  )
}
