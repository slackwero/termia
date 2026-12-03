import { useEffect, useSyncExternalStore } from 'react'
import { cursorOf, subscribeCursor } from '../editor/registry'
import { canExplain, formatDuration } from '../state/consoleState'
import { appStore, useAppState } from '../state/store'
import { EditorShortcuts } from './EditorShortcuts'
import { refreshGitlab, retainGitlabPolling, setGitlabReveal, useGitlabActivity } from '../state/gitlabActivity'
import { formatGitSummary, gitlabBranchSummary, shortenHome } from './statusBarFormat'

export function StatusBar(): React.JSX.Element {
  const settingsActive = useAppState((s) => s.settingsActive)
  const showShortcuts = useAppState((s) => s.settings.settings.editorShortcuts)
  const c = useAppState((s) => s.consoles.find((x) => x.id === s.activeId) ?? null)
  const editor = useAppState((s) => (s.activeEditorId === null ? null : (s.editors.find((e) => e.id === s.activeEditorId) ?? null)))
  const cursor = useSyncExternalStore(subscribeCursor, () => (editor ? cursorOf(editor.id) : null))
  const git = c?.git ? formatGitSummary(c.git) : null
  const last = c?.lastCommand ?? null
  const home = window.termia.config.home
  // El pipeline de la rama: solo se consulta GitLab con la consola activa en un repo.
  const inRepo = c?.git != null
  const gitlab = useGitlabActivity().overview
  useEffect(() => (inRepo ? retainGitlabPolling() : undefined), [inRepo])
  // Otra consola u otro repo en la consola activa: se vuelve a mirar sin esperar la vuelta.
  const gitRoot = c?.git?.root ?? null
  useEffect(() => {
    if (gitRoot !== null) refreshGitlab({ regroup: true })
  }, [gitRoot, c?.id])
  const pipeline = inRepo && gitlab?.status === 'ok' ? gitlabBranchSummary(gitlab.groups, c?.id ?? null, Date.now()) : null

  // Con Configuración activa, la barra va vacía.
  if (settingsActive) return <footer className="statusbar" data-testid="statusbar" />

  // El log de un job: su título y que es de solo lectura (no hay nada que guardar).
  if (editor?.log) {
    return (
      <footer className="statusbar" data-testid="statusbar">
        <span className="statusbar__file" data-testid="statusbar-file">
          {editor.rel}
        </span>
        <span className="statusbar__muted">solo lectura</span>
        <span className="statusbar__spacer" />
      </footer>
    )
  }

  // Con un editor activo: su archivo y el cursor, en vez de lo de la consola
  // (git, carpeta, último comando y Explicar).
  if (editor) {
    return (
      <footer className="statusbar" data-testid="statusbar">
        <span className="statusbar__file" data-testid="statusbar-file" title={shortenHome(`${editor.root}/${editor.rel}`, home)}>
          {editor.rel}
        </span>
        <span className="statusbar__spacer" />
        {showShortcuts && <EditorShortcuts id={editor.id} dirty={editor.dirty} />}
        <span className="statusbar__spacer" />
        {cursor && (
          <span className="statusbar__num" data-testid="statusbar-cursor">
            Ln {cursor.line}, Col {cursor.col}
          </span>
        )}
      </footer>
    )
  }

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
          {pipeline && (
            <span className="statusbar__gitlab-wrap">
              <button
                className={`statusbar__gitlab statusbar__gitlab--${pipeline.tone}`}
                data-testid="statusbar-gitlab"
                title={pipeline.title}
                aria-label={pipeline.title}
                onClick={() => {
                  // La vista GitLab con este pipeline desplegado.
                  appStore.openView('gitlab')
                  setGitlabReveal(pipeline.reveal)
                }}
              >
                {pipeline.glyph}
                {pipeline.mr && <span className="statusbar__num"> {pipeline.mr}</span>}
              </button>
            </span>
          )}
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
