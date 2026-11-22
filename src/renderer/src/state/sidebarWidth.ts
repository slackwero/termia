// Ancho de la barra lateral, que se cambia arrastrando su borde.

export const SIDEBAR_DEFAULT = 280
export const SIDEBAR_MIN = 220
export const SIDEBAR_MAX = 640
// La barra de actividad y lo mínimo que siempre le queda a la consola.
const ACTIVITY_BAR = 48
const MAIN_MIN = 360
const KEY = 'termia.sidebarWidth'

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
