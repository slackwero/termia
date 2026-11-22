// Anchos de la barra lateral y del panel de herramientas, que se cambian
// arrastrando su borde.

export const SIDEBAR_DEFAULT = 280
export const SIDEBAR_MIN = 220
export const SIDEBAR_MAX = 640
// La barra de actividad y lo mínimo que siempre le queda a la consola.
const ACTIVITY_BAR = 48
const MAIN_MIN = 360
export const TOOLS_DEFAULT = 320
export const TOOLS_MIN = 240
export const TOOLS_MAX = 640
const KEY = 'termia.sidebarWidth'
const TOOLS_KEY = 'termia.toolsWidth'

export interface WidthStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

// El ancho que se puede usar con esta ventana: entre el mínimo y el máximo, y
// dejando lugar a la consola. Nunca baja del mínimo.
export function clampSidebarWidth(width: number, windowWidth: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT
  const max = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, windowWidth - ACTIVITY_BAR - MAIN_MIN))
  return Math.round(Math.min(max, Math.max(SIDEBAR_MIN, width)))
}

// El ancho guardado, o el inicial si no hay uno válido. El almacenamiento puede
// fallar o venir vacío: entonces se usa el inicial.
export function readSidebarWidth(storage: WidthStorage): number {
  try {
    const raw = storage.getItem(KEY)
    const n = raw === null ? Number.NaN : Number(raw)
    return Number.isInteger(n) && n >= SIDEBAR_MIN && n <= SIDEBAR_MAX ? n : SIDEBAR_DEFAULT
  } catch {
    return SIDEBAR_DEFAULT
  }
}

export function saveSidebarWidth(storage: WidthStorage, width: number): void {
  try {
    storage.setItem(KEY, String(Math.round(width)))
  } catch {
    // Sin almacenamiento, el ancho dura lo que dure la ventana.
  }
}

export function readToolsWidth(storage: WidthStorage): number {
  try {
    const raw = storage.getItem(TOOLS_KEY)
    const n = raw === null ? Number.NaN : Number(raw)
    return Number.isInteger(n) && n >= TOOLS_MIN && n <= TOOLS_MAX ? n : TOOLS_DEFAULT
  } catch {
    return TOOLS_DEFAULT
  }
}

export function saveToolsWidth(storage: WidthStorage, width: number): void {
  try {
    storage.setItem(TOOLS_KEY, String(Math.round(width)))
  } catch {
    // Sin almacenamiento, el ancho dura lo que dure la ventana.
  }
}

// Los anchos que caben en esta ventana. La consola conserva 360: si no alcanza,
// cede primero el panel (hasta 240) y después la barra lateral (hasta 220).
// null es "oculto" y no ocupa lugar. Si ni con los mínimos alcanza, la consola
// queda por debajo de 360: no hay otra forma.
export function clampPaneWidths(
  sidebar: number | null,
  panel: number | null,
  windowWidth: number
): { sidebar: number | null; panel: number | null } {
  const fit = (w: number | null, min: number, max: number, fallback: number): number | null =>
    w === null ? null : Math.round(Number.isFinite(w) ? Math.min(max, Math.max(min, w)) : fallback)
  let s = fit(sidebar, SIDEBAR_MIN, SIDEBAR_MAX, SIDEBAR_DEFAULT)
  let p = fit(panel, TOOLS_MIN, TOOLS_MAX, TOOLS_DEFAULT)
  let excess = (s ?? 0) + (p ?? 0) - (windowWidth - ACTIVITY_BAR - MAIN_MIN)
  if (excess > 0 && p !== null) {
    const cut = Math.min(excess, p - TOOLS_MIN)
    p -= cut
    excess -= cut
  }
  if (excess > 0 && s !== null) s -= Math.min(excess, s - SIDEBAR_MIN)
  return { sidebar: s, panel: p }
}

// El mayor ancho que puede tener un panel sin que clampPaneWidths lo recorte, o
// sea, el que se puede pedir al arrastrar. La barra lateral puede crecer hasta
// que el panel (si se ve) llegue a su mínimo; el panel, hasta lo que deja la
// barra lateral con el ancho que tiene elegido (`sidebarWanted`, null si está
// oculta). Nunca baja del mínimo de cada uno.
export function maxPaneWidth(
  pane: 'sidebar' | 'panel',
  other: number | null,
  windowWidth: number
): number {
  const avail = windowWidth - ACTIVITY_BAR - MAIN_MIN
  if (pane === 'sidebar') {
    const reserved = other === null ? 0 : TOOLS_MIN
    return Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, avail - reserved))
  }
  const reserved = other === null ? 0 : Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, other))
  return Math.max(TOOLS_MIN, Math.min(TOOLS_MAX, avail - reserved))
}
