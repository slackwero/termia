export interface RecentRoute {
  path: string
  lastUsedAt: number
}

// Agrega una ruta al frente de las recientes, sin duplicados y con tope.
export function pushRecent(list: readonly RecentRoute[], path: string, now: number, max = 30): RecentRoute[] {
  const rest = list.filter((r) => r.path !== path)
  return [{ path, lastUsedAt: now }, ...rest].slice(0, max)
}
