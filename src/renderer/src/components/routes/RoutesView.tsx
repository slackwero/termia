import { useCallback, useEffect, useState } from 'react'
import { relativeTime } from '../../../../shared/time'
import type { FavoriteRoute } from '../../../../shared/types'
import { appStore, projectColorOf, useAppState } from '../../state/store'
import { RouteItem } from './RouteItem'
import { RecentMenu } from './RecentMenu'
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
  const colorOverrides = useAppState((s) => s.colorOverrides)
  const projectColors = useAppState((s) => s.projectColors)
  const colorOf = (path: string): string => projectColorOf({ projectColors, colorOverrides }, path)
  const home = window.termia.config.home
  const [now, setNow] = useState(() => Date.now())
  const [menu, setMenu] = useState<{ favorite: FavoriteRoute; x: number; y: number } | null>(null)
  const [recentMenu, setRecentMenu] = useState<{ path: string; x: number; y: number } | null>(null)
  const [askRemove, setAskRemove] = useState<string | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const closeRecentMenu = useCallback(() => setRecentMenu(null), [])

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
        <h2 className="section-title">HISTORIAL</h2>
      </div>

      <h3 className="routes__subtitle">Favoritas</h3>
      {routes.favorites.length === 0 && <p className="routes__empty">Con clic derecho en una reciente la agregas a Favoritas.</p>}
      <ul className="routes__list" data-testid="favorites">
        {routes.favorites.map((f) => (
          <li key={f.path}>
            <RouteItem
              label={f.name ?? baseName(f.path, home)}
              path={f.path}
              displayPath={abbreviate(f.path, home)}
              color={colorOf(f.path)}
              missing={!!missing[f.path]}
              onOpen={(here) => (missing[f.path] ? setAskRemove(f.path) : appStore.openRoute(f.path, here))}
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
              color={colorOf(r.path)}
              meta={relativeTime(r.lastUsedAt, now)}
              missing={false}
              onOpen={(here) => appStore.openRoute(r.path, here)}
              onContextMenu={(x, y) => setRecentMenu({ path: r.path, x, y })}
            />
          </li>
        ))}
      </ul>

      <p className="routes__hint">Clic: abrir en una consola nueva · ⌘ clic: en esta consola</p>
      {menu && <RouteMenu favorite={menu.favorite} x={menu.x} y={menu.y} onClose={closeMenu} />}
      {recentMenu && <RecentMenu path={recentMenu.path} x={recentMenu.x} y={recentMenu.y} onClose={closeRecentMenu} />}
    </div>
  )
}
