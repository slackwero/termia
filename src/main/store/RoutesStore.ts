import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isPaletteColor, type PaletteColor } from '../../shared/palette'
import { pushRecent, type RecentRoute } from '../../shared/recents'
import type { FavoriteRoute, FavoritePatch, RoutesSnapshot } from '../../shared/types'
import { readJson, writeJsonAtomic } from './jsonFile'

function isAbsolute(x: unknown): x is string {
  return typeof x === 'string' && x.startsWith('/')
}

function isFavorites(x: unknown): x is FavoriteRoute[] {
  return (
    Array.isArray(x) &&
    x.every(
      (f) =>
        typeof f === 'object' &&
        f !== null &&
        isAbsolute(f.path) &&
        (f.name === null || typeof f.name === 'string') &&
        (f.color === null || isPaletteColor(f.color)) &&
        typeof f.addedAt === 'number'
    )
  )
}

function isRecents(x: unknown): x is RecentRoute[] {
  return (
    Array.isArray(x) &&
    x.every((r) => typeof r === 'object' && r !== null && isAbsolute(r.path) && typeof r.lastUsedAt === 'number')
  )
}

// Las rutas favoritas y recientes, en dos JSON dentro de la carpeta de datos.
// Las operaciones se encadenan una tras otra para que dos escrituras no se pisen.
export class RoutesStore {
  private snapshot: RoutesSnapshot | null = null
  private chain: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly dir: string,
    private readonly now: () => number = () => Date.now()
  ) {}

  load(): Promise<RoutesSnapshot> {
    return this.enqueue(() => this.current())
  }

  addFavorite(path: string): Promise<RoutesSnapshot> {
    return this.mutate('favorites', (s) =>
      s.favorites.some((f) => f.path === path)
        ? s
        : { ...s, favorites: [...s.favorites, { path, name: null, color: null, addedAt: this.now() }] }
    )
  }

  updateFavorite(path: string, patch: FavoritePatch): Promise<RoutesSnapshot> {
    if (patch.color !== undefined && patch.color !== null && !isPaletteColor(patch.color)) {
      return Promise.reject(new Error('color fuera de la paleta'))
    }
    return this.mutate('favorites', (s) => ({
      ...s,
      favorites: s.favorites.map((f) =>
        f.path !== path
          ? f
          : {
              ...f,
              ...(patch.name !== undefined ? { name: patch.name } : {}),
              ...(patch.color !== undefined ? { color: patch.color as PaletteColor | null } : {})
            }
      )
    }))
  }

  removeFavorite(path: string): Promise<RoutesSnapshot> {
    return this.mutate('favorites', (s) => ({ ...s, favorites: s.favorites.filter((f) => f.path !== path) }))
  }

  touchRecent(path: string): Promise<RoutesSnapshot> {
    return this.mutate('recents', (s) => ({ ...s, recents: pushRecent(s.recents, path, this.now()) }))
  }

  async exists(paths: string[]): Promise<Record<string, boolean>> {
    const entries = await Promise.all(
      paths.map(async (p) => {
        try {
          return [p, (await stat(p)).isDirectory()] as const
        } catch {
          return [p, false] as const
        }
      })
    )
    return Object.fromEntries(entries)
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn)
    this.chain = run.catch(() => {})
    return run
  }

  private async current(): Promise<RoutesSnapshot> {
    if (!this.snapshot) {
      const favorites = await readJson(join(this.dir, 'favorites.json'), isFavorites, [])
      const recents = await readJson(join(this.dir, 'recents.json'), isRecents, [])
      this.snapshot = { favorites, recents }
    }
    return this.snapshot
  }

  private mutate(which: 'favorites' | 'recents', fn: (s: RoutesSnapshot) => RoutesSnapshot): Promise<RoutesSnapshot> {
    return this.enqueue(async () => {
      const before = await this.current()
      const next = fn(before)
      if (next !== before) {
        await writeJsonAtomic(join(this.dir, `${which}.json`), next[which])
        this.snapshot = next
      }
      return next
    })
  }
}
