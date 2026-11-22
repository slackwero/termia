import { useCallback, useEffect, useRef, useState } from 'react'
import type { GitlabMr, GitlabOverview } from '../../../../shared/gitlab'
import { relativeTime } from '../../../../shared/time'
import { cancelConnect, setConnectionError, setConnectionSink, startConnect, useGitlabConnection } from '../../state/gitlabConnection'
import { startPolling } from '../../state/polling'
import { ConfirmDialog } from '../ConfirmDialog'

const REFRESH_MS = 60_000

function MrRow({ mr }: { mr: GitlabMr }): React.JSX.Element {
  const when = mr.updatedAt ? relativeTime(Date.parse(mr.updatedAt), Date.now()) : null
  return (
    <li>
      <button
        className="gitlab__mr"
        data-testid="gitlab-mr"
        disabled={!mr.url}
        onClick={() => mr.url && window.termia.openExternal(mr.url)}
      >
        <span className="gitlab__mr-title">{mr.title}</span>
        <span className="gitlab__mr-meta">
          <span className="gitlab__muted">{mr.reference}</span>
          {when && <span className="gitlab__muted gitlab__when">{when}</span>}
          {mr.draft && <span className="gitlab__badge">Borrador</span>}
          {mr.conflicts && <span className="gitlab__badge gitlab__badge--warn">Con conflictos</span>}
        </span>
      </button>
    </li>
  )
}

// GitLab global: no depende del repo de la consola. Conecta con OAuth en el
// navegador y muestra tus merge requests abiertos.
export function GitlabView(): React.JSX.Element {
  const [overview, setOverview] = useState<GitlabOverview | null>(null)
  const { connecting, error: connectError } = useGitlabConnection()
  const [refreshing, setRefreshing] = useState(false)
  const [asking, setAsking] = useState(false)
  const alive = useRef(true)

  const load = useCallback((fresh = false): void => {
    if (fresh) setRefreshing(true)
    window.termia.gitlab
      .overview({ fresh })
      .then((o) => alive.current && setOverview(o))
      .catch(
        () =>
          alive.current &&
          setOverview({ status: 'error', user: null, via: null, canConnect: false, message: 'No se pudo consultar GitLab' })
      )
      .finally(() => alive.current && setRefreshing(false))
  }, [])

  useEffect(() => {
    alive.current = true
    setConnectionSink((o) => alive.current && setOverview(o))
    const stop = startPolling(() => load(), REFRESH_MS)
    return () => {
      alive.current = false
      setConnectionSink(null)
      stop()
    }
  }, [load])

  const disconnect = (): void => {
    setAsking(false)
    window.termia.gitlab
      .disconnect()
      .then((o) => alive.current && setOverview(o))
      .catch(() => alive.current && setConnectionError('No se pudo desconectar'))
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
              : 'Conecta TermIA con tu cuenta de gitlab.com para ver tus merge requests.'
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
    body = (
      <>
        <h3 className="ports__heading">Mis merge requests abiertos ({overview.mrs.length})</h3>
        {overview.via === 'pat' && (
          <>
            <p className="routes__empty">Conectado con un token personal.</p>
            {overview.canConnect && connectBlock(null, 'Conectar con OAuth')}
          </>
        )}
        {overview.mrs.length === 0 ? (
          <p className="routes__empty">No tienes merge requests abiertos.</p>
        ) : (
          <ul className="gitlab__list">
            {overview.mrs.map((mr) => (
              <MrRow key={mr.reference} mr={mr} />
            ))}
          </ul>
        )}
      </>
    )
  }

  return (
    <section className="consoles gitlab" data-testid="view-gitlab" aria-label="GitLab">
      <header className="routes__header">
        <h2 className="section-title">GITLAB</h2>
        {canRefresh && (
          <button className="button button--small" disabled={refreshing} onClick={() => load(true)}>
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
