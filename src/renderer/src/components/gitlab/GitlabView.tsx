import { useEffect, useState } from 'react'
import { clearFollowMessage, refreshGitlab, retainGitlabPolling, setGitlabOverview, setGitlabReveal, useGitlabActivity } from '../../state/gitlabActivity'
import { cancelConnect, setConnectionError, setConnectionSink, startConnect, useGitlabConnection } from '../../state/gitlabConnection'
import { useAppState } from '../../state/store'
import { ConfirmDialog } from '../ConfirmDialog'
import { ConsoleGroup } from './ConsoleGroup'
import { isGroupOpen, isRepoOpen, setGroupOpen, setRepoOpen, useGitlabFolds } from '../../state/gitlabFolding'
import { findPipeline, locatePipelines, orderGroups, pipelineShown, revealTarget } from './gitlabFormat'
import { PipelineRow } from './PipelineRow'

// GitLab: lo que se mueve en los repos de las consolas abiertas. Conecta con
// OAuth en el navegador; cada carpeta de consola muestra sus repos (el de la
// carpeta, los que tocó Claude y los seguidos a mano) con sus MRs y pipelines.
export function GitlabView(): React.JSX.Element {
  const { overview, refreshing, followMessage, reveal } = useGitlabActivity()
  const { connecting, error: connectError } = useGitlabConnection()
  const tabOrder = useAppState((s) => s.tabOrder)
  const activeId = useAppState((s) => s.activeId)
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    setConnectionSink(setGitlabOverview)
    const release = retainGitlabPolling()
    return () => {
      setConnectionSink(null)
      release()
    }
  }, [])

  // Al abrir la vista, y cada vez que cambian las consolas (una nueva, una que
  // se cierra o un cd a otro repo), se vuelven a mirar sin esperar la vuelta.
  const consoles = useAppState((s) => s.consoles.map((c) => `${c.id}:${c.git?.root ?? c.cwd ?? ''}`).join('|'))
  useEffect(() => {
    refreshGitlab({ regroup: true })
  }, [consoles])

  // Un aviso o la barra de estado apuntan a un pipeline que es fila de un grupo o
  // un repo plegados: se abren (solo si en ningún lugar se ve ya, para no fijar
  // lo que ya iba abierto). La fila, al montarse, se despliega sola.
  const folds = useGitlabFolds()
  useEffect(() => {
    if (!reveal || overview?.status !== 'ok') return
    const ordered = orderGroups(overview.groups, tabOrder, activeId)
    const groupOpen = (folder: string): boolean => {
      const g = ordered.find((x) => x.folder === folder)
      return isGroupOpen(folds, folder, activeId !== null && g !== undefined && g.consoleIds.includes(activeId))
    }
    const at = revealTarget(locatePipelines(ordered, reveal.pipeline.projectId, reveal.pipeline.id), groupOpen, (f, p) => isRepoOpen(folds, f, p))
    if (!at) return
    if (!groupOpen(at.folder)) setGroupOpen(at.folder, true)
    if (!isRepoOpen(folds, at.folder, at.projectPath)) setRepoOpen(at.folder, at.projectPath, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal, overview])

  const disconnect = (): void => {
    setAsking(false)
    window.termia.gitlab
      .disconnect()
      .then(setGitlabOverview)
      .catch(() => setConnectionError('No se pudo desconectar'))
  }

  const user = overview?.status === 'ok' || overview?.status === 'error' ? overview.user : null
  // La vía en uso: lo que Desconectar borraría.
  const via = overview?.status === 'ok' || overview?.status === 'error' ? overview.via : null
  const canRefresh = overview?.status === 'ok' || overview?.status === 'error'

  const connectBlock = (text: string | null, label = 'Conectar'): React.JSX.Element => (
    <div className="gitlab__connect">
      {text && <p className="routes__empty">{text}</p>}
      {connecting ? (
        <>
          <p className="routes__empty" data-testid="gitlab-waiting">
            Autoriza a TermIA en la página de GitLab que se abrió en tu navegador.
          </p>
          <button className="button button--small gitlab__action" onClick={cancelConnect}>
            Cancelar
          </button>
        </>
      ) : (
        <button className="button button--small gitlab__action" onClick={startConnect}>
          {label}
        </button>
      )}
      {connectError && (
        <p className="routes__empty system__error" role="alert">
          {connectError}
        </p>
      )}
    </div>
  )

  const configProblem = (error: string | null): React.JSX.Element | null =>
    error ? (
      <p className="routes__empty system__error" role="alert" data-testid="gitlab-config-error">
        config.json: {error}
      </p>
    ) : null

  let body: React.JSX.Element | null = null
  if (overview === null) body = <p className="routes__empty">Consultando GitLab…</p>
  else if (overview.status === 'disconnected' || overview.status === 'rejected') {
    body = (
      <>
        {configProblem(overview.configError)}
        {overview.canConnect ? (
          connectBlock(
            overview.status === 'rejected'
              ? 'GitLab ya no acepta la conexión guardada. Vuelve a conectar.'
              : 'Conecta TermIA con tu cuenta de gitlab.com para ver lo que se mueve en los repos de tus consolas.'
          )
        ) : (
          <p className="routes__empty">
            Para conectar, agrega en config.json el Application ID de tu aplicación OAuth de gitlab.com (gitlab.aplicacion). El README
            explica cómo crearla.
          </p>
        )}
      </>
    )
  } else if (overview.status === 'error') {
    body = (
      <>
        <p className="routes__empty system__error" role="alert">
          {overview.message}
        </p>
        {overview.via === null && overview.canConnect && connectBlock(null)}
      </>
    )
  } else {
    const groups = orderGroups(
      overview.groups.filter((g) => g.repos.length > 0),
      tabOrder,
      activeId
    )
    body = (
      <>
        {overview.via === 'pat' && (
          <>
            <p className="routes__empty">Conectado con un token personal.</p>
            {overview.canConnect && connectBlock(null, 'Conectar con OAuth')}
          </>
        )}
        {followMessage && (
          <p className="routes__empty system__error" role="alert" data-testid="gitlab-follow-error">
            {followMessage}{' '}
            <button className="gitlab__link" onClick={clearFollowMessage}>
              Cerrar
            </button>
          </p>
        )}
        {/* El pipeline de un aviso o de la barra de estado que no es una fila
            (el de una rama con MR, o uno que otro más nuevo reemplazó): arriba. */}
        {reveal && !pipelineShown(overview.groups, reveal.pipeline.projectId, reveal.pipeline.id) && (
          <section className="gitlab__group gitlab__revealed" data-testid="gitlab-revealed" aria-label={`Pipeline de ${reveal.repo}`}>
            <header className="gitlab__group-header">
              <span className="gitlab__group-name">{reveal.repo}</span>
              <span className="gitlab__spacer" />
              <button className="gitlab__hide" aria-label="Cerrar" title="Cerrar" onClick={() => setGitlabReveal(null)}>
                ×
              </button>
            </header>
            {/* Su estado vigente si sigue en el resumen (el de la barra de estado), si no la foto del aviso. */}
            <PipelineRow
              key={`${reveal.pipeline.projectId}:${reveal.pipeline.id}`}
              pipeline={findPipeline(overview.groups, reveal.pipeline.projectId, reveal.pipeline.id) ?? reveal.pipeline}
              label={reveal.label}
              repoName={reveal.repo}
              holdReveal
            />
          </section>
        )}
        {groups.length === 0 ? (
          <p className="routes__empty" data-testid="gitlab-empty">
            Ninguna consola abierta trabaja con un repo de GitLab. Abre una consola en un repo, o usa ⋮ › Seguir repo de GitLab… en Consolas.
          </p>
        ) : (
          <>
            <h3 className="ports__heading">En tus consolas</h3>
            {groups.map((g) => (
              <ConsoleGroup key={g.folder} group={g} active={activeId !== null && g.consoleIds.includes(activeId)} />
            ))}
          </>
        )}
      </>
    )
  }

  return (
    <section className="consoles gitlab" data-testid="view-gitlab" aria-label="GitLab">
      <header className="routes__header">
        <h2 className="section-title">GITLAB</h2>
        {canRefresh && (
          <button className="button button--small" disabled={refreshing} onClick={() => refreshGitlab({ fresh: true })}>
            Actualizar
          </button>
        )}
      </header>
      {/* En su propia línea: un usuario largo no se corta a mitad de palabra junto al botón. */}
      {user && (
        <p className="gitlab__user" data-testid="gitlab-user">
          @{user}
        </p>
      )}
      {body}
      {via && (
        <div className="gitlab__footer">
          <button className="button button--small button--ghost" onClick={() => setAsking(true)}>
            Desconectar
          </button>
        </div>
      )}
      {asking && (
        <ConfirmDialog
          message={
            via === 'pat'
              ? '¿Desconectar GitLab? TermIA borra del Llavero el token personal que guardaste con termia-secreto. GitLab no te lo vuelve a mostrar.'
              : '¿Desconectar GitLab? TermIA revoca su conexión OAuth y la borra del Llavero.'
          }
          confirmLabel="Desconectar"
          cancelLabel="Cancelar"
          onConfirm={disconnect}
          onCancel={() => setAsking(false)}
        />
      )}
    </section>
  )
}
