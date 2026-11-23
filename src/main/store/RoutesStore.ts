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

function isColors(x: unknown): x is Record<string, PaletteColor> {
  return (
    typeof x === 'object' &&
    x !== null &&
    !Array.isArray(x) &&
    Object.entries(x).every(([path, color]) => isAbsolute(path) && isPaletteColor(color))
  )
}

const FILES = ['favorites', 'recents', 'colors'] as const

// Las rutas favoritas y recientes y los colores elegidos, en tres JSON dentro de la carpeta de datos.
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

  // Agrega una favorita. Si la ruta tenía un color guardado, pasa a la favorita:
  // así un color nunca queda en los dos lados.
  addFavorite(path: string): Promise<RoutesSnapshot> {
    return this.mutate((s) => {
      if (s.favorites.some((f) => f.path === path)) return s
      const { [path]: color, ...colors } = s.colors
      return {
        ...s,
        favorites: [...s.favorites, { path, name: null, color: color ?? null, addedAt: this.now() }],
        colors: color === undefined ? s.colors : colors
      }
    })
  }

  updateFavorite(path: string, patch: FavoritePatch): Promise<RoutesSnapshot> {
    if (patch.color !== undefined && patch.color !== null && !isPaletteColor(patch.color)) {
      return Promise.reject(new Error('color fuera de la paleta'))
    }
    return this.mutate((s) => ({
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
    return this.mutate((s) => ({ ...s, favorites: s.favorites.filter((f) => f.path !== path) }))
  }

  touchRecent(path: string): Promise<RoutesSnapshot> {
    return this.mutate((s) => ({ ...s, recents: pushRecent(s.recents, path, this.now()) }))
  }

  // El color elegido para un proyecto (null lo quita). Si es una favorita, va en
  // ella; si no, en el mapa de colores.
  setColor(path: string, color: PaletteColor | null): Promise<RoutesSnapshot> {
    if (!isAbsolute(path)) return Promise.reject(new Error('ruta relativa'))
    if (color !== null && !isPaletteColor(color)) return Promise.reject(new Error('color fuera de la paleta'))
    return this.mutate((s) => {
      const { [path]: had, ...rest } = s.colors
      if (s.favorites.some((f) => f.path === path)) {
        return {
          ...s,
          favorites: s.favorites.map((f) => (f.path === path ? { ...f, color } : f)),
          colors: had === undefined ? s.colors : rest
        }
      }
      if (color === null) return had === undefined ? s : { ...s, colors: rest }
      return { ...s, colors: { ...s.colors, [path]: color } }
    })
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
      const colors = await readJson(join(this.dir, 'colors.json'), isColors, {})
      this.snapshot = { favorites, recents, colors }
    }
    return this.snapshot
  }

  // Aplica el cambio y escribe solo los archivos que cambiaron. La memoria se
  // pone al día archivo por archivo: si falla una escritura, queda igual que el
  // disco (con lo que sí se escribió) y el error sube.
  private mutate(fn: (s: RoutesSnapshot) => RoutesSnapshot): Promise<RoutesSnapshot> {
    return this.enqueue(async () => {
      const before = await this.current()
      const next = fn(before)
      for (const which of FILES) {
        if (next[which] === before[which]) continue
        await writeJsonAtomic(join(this.dir, `${which}.json`), next[which])
        this.snapshot = { ...(this.snapshot ?? before), [which]: next[which] }
      }
      return this.snapshot ?? next
    })
  }
}
