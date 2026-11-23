import { useCallback, useEffect, useState } from 'react'
import { colorForProject } from '../../../../shared/palette'
import { relativeTime } from '../../../../shared/time'
import type { FavoriteRoute } from '../../../../shared/types'
import { appStore, useAppState } from '../../state/store'
import { RouteItem } from './RouteItem'
import { RouteMenu } from './RouteMenu'

const MAX_RECENTS = 15

function abbreviate(path: string, home: string): string {
  if (!home) return path
  if (path === home) return '~'
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}

function baseName(path: string, home: string): string {
  if (home && path === home) return '~'
  return path.split('/').filter(Boolean).pop() ?? path
}

export function RoutesView(): React.JSX.Element {
  const routes = useAppState((s) => s.routes)
  const missing = useAppState((s) => s.missing)
  const overrides = useAppState((s) => s.colorOverrides)
  const activeCwd = useAppState((s) => s.consoles.find((c) => c.id === s.activeId)?.cwd ?? null)
  const home = window.termia.config.home
  const [now, setNow] = useState(() => Date.now())
  const [menu, setMenu] = useState<{ favorite: FavoriteRoute; x: number; y: number } | null>(null)
  const [askRemove, setAskRemove] = useState<string | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000)
    const onFocus = (): void => void appStore.checkMissing()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(tick)
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  const favoritePaths = new Set(routes.favorites.map((f) => f.path))
  const recents = routes.recents.filter((r) => !favoritePaths.has(r.path) && !missing[r.path]).slice(0, MAX_RECENTS)

  return (
    <div className="routes">
      <div className="routes__header">
        <h2 className="section-title">RUTAS</h2>
        {/* Abre el selector de carpetas en la de la consola activa: agregar esa es
            un Enter, y también se puede elegir cualquier otra. */}
        <button
          className="icon-button"
          aria-label="Agregar ruta favorita"
          title={activeCwd ? `Agregar una carpeta a Favoritas (propone ${abbreviate(activeCwd, home)})` : 'Agregar una carpeta a Favoritas'}
          onClick={() => void window.termia.routes.pickFavorite(activeCwd ?? null)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>

      <h3 className="routes__subtitle">Favoritas</h3>
      {routes.favorites.length === 0 && <p className="routes__empty">Con + eliges una carpeta (propone la de la consola activa) y queda en Favoritas.</p>}
      <ul className="routes__list" data-testid="favorites">
        {routes.favorites.map((f) => (
          <li key={f.path}>
            <RouteItem
              label={f.name ?? baseName(f.path, home)}
              path={f.path}
              displayPath={abbreviate(f.path, home)}
              color={f.color ?? colorForProject(f.path, overrides)}
              missing={!!missing[f.path]}
              onOpen={(forceNew) => (missing[f.path] ? setAskRemove(f.path) : appStore.openRoute(f.path, forceNew))}
              onContextMenu={(x, y) => setMenu({ favorite: f, x, y })}
            />
            {askRemove === f.path && (
              <div className="routes__missing">
                <span>Ya no existe.</span>
                <button
                  className="button button--small"
                  onClick={() => {
                    void window.termia.routes.removeFavorite(f.path)
                    setAskRemove(null)
                  }}
                >
                  Quitar
                </button>
                <button className="button button--small button--ghost" onClick={() => setAskRemove(null)}>
                  Cancelar
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <h3 className="routes__subtitle">Recientes</h3>
      <ul className="routes__list" data-testid="recents">
        {recents.map((r) => (
          <li key={r.path}>
            <RouteItem
              label={baseName(r.path, home)}
              path={r.path}
              displayPath={abbreviate(r.path, home)}
              color={colorForProject(r.path, overrides)}
              meta={relativeTime(r.lastUsedAt, now)}
              missing={false}
              onOpen={(forceNew) => appStore.openRoute(r.path, forceNew)}
            />
          </li>
        ))}
      </ul>

      <p className="routes__hint">Clic: abrir en esta consola · ⌘ clic: en una consola nueva</p>
      {menu && <RouteMenu favorite={menu.favorite} x={menu.x} y={menu.y} onClose={closeMenu} />}
    </div>
  )
}
