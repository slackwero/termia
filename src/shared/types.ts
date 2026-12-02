// Contrato entre el proceso principal, el preload y la interfaz.

import type { PaletteColor } from './palette'
import type { RecentRoute } from './recents'

export type ConsoleId = string

export interface SpawnRequest {
  cwd?: string
  cols: number
  rows: number
}

export interface SpawnResult {
  id: ConsoleId
  shellName: string
  // Identifica las marcas de la integración de esta consola.
  nonce: string
}

export interface PtyDataEvent {
  id: ConsoleId
  data: string
}

export interface PtyExitEvent {
  id: ConsoleId
  exitCode: number
}

// El proyecto de una carpeta: la raíz del repo git que la contiene o la carpeta misma.
export interface ProjectInfo {
  root: string
  name: string
  inRepo: boolean
}

// Una ruta fijada por el usuario en la vista Rutas.
export interface FavoriteRoute {
  path: string
  name: string | null
  color: PaletteColor | null
  addedAt: number
}

export interface FavoritePatch {
  name?: string | null
  color?: PaletteColor | null
}

export interface RoutesSnapshot {
  favorites: FavoriteRoute[]
  recents: RecentRoute[]
  // Colores elegidos para proyectos que no son favoritas, por ruta. El de una
  // favorita va en la favorita.
  colors: Record<string, PaletteColor>
}

// Acciones del menú de la app. Los atajos de teclado pasan por el menú. Las que
// tocan una pestaña actúan sobre la activa, sea consola o editor.
export type MenuAction =
  | { type: 'newConsole' }
  // Cierra la pestaña activa: la consola o el editor.
  | { type: 'closeConsole' }
  | { type: 'goToTab'; index: number }
  | { type: 'prevTab' }
  | { type: 'nextTab' }
  | { type: 'clear' }
  | { type: 'toggleSidebar' }
  | { type: 'explainError' }
  | { type: 'toggleToolsPanel' }
  | { type: 'globalSearch' }
  | { type: 'save' }
  // Abre la pestaña Configuración, o activa la que ya está (⌘,).
  | { type: 'openSettings' }

export type RendererKind = 'webgl' | 'dom'
