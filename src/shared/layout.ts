import { isPaletteColor, type PaletteColor } from './palette'
import { isSessionId } from './sessions'
import type { ConsoleId } from './types'

// La disposición de las pestañas, para reabrirlas al volver a abrir TermIA. El
// proceso principal la guarda en consolas.json: nunca lo que había en pantalla,
// los comandos ni el entorno.

export const MAX_RESTORED_CONSOLES = 30
export const MAX_RESTORED_EDITORS = 50
export const MAX_REPORTED_TABS = 200
export const MAX_TAB_NAME = 200

const MAX_PATH = 4096
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

// Una sesión de Claude Code para retomar: su UUID y la carpeta donde corría.
export interface ClaudeResume {
  sessionId: string
  cwd: string
}

export type SavedTab =
  | { kind: 'console'; cwd: string | null; name: string | null; pinned: boolean; claude: ClaudeResume | null; active: boolean }
  | { kind: 'editor'; root: string; rel: string; active: boolean }
  | { kind: 'settings'; active: boolean }

export interface SavedLayout {
  tabs: SavedTab[]
  // El color automático de cada proyecto abierto, para que vuelva igual.
  colors: Record<string, PaletteColor>
}

// Lo que manda la interfaz: con el id de cada consola (para hallar su shell),
// si corre un comando y, para una consola restaurada con Claude, la sesión que
// se retomó mientras ese comando no termine.
export type ReportedTab =
  | {
      kind: 'console'
      id: ConsoleId
      cwd: string | null
      name: string | null
      pinned: boolean
      running: boolean
      resumeHint: ClaudeResume | null
      active: boolean
    }
  | { kind: 'editor'; root: string; rel: string; active: boolean }
  | { kind: 'settings'; active: boolean }

export interface LayoutReport {
  tabs: ReportedTab[]
  colors: Record<string, PaletteColor>
}

// Lo que la interfaz restaura: carpetas ya comprobadas. `resume` es el UUID de
// la sesión de Claude que se retoma; `missing`, la carpeta que ya no existe.
export type PlannedTab =
  | { kind: 'console'; cwd: string; name: string | null; pinned: boolean; resume: string | null; missing: string | null; active: boolean }
  | { kind: 'editor'; root: string; rel: string; active: boolean }
  | { kind: 'settings'; active: boolean }

export interface RestorePlan {
  tabs: PlannedTab[]
  colors: Record<string, PaletteColor>
}

// Una ruta absoluta, sin caracteres de control y de largo razonable: la misma
// regla que aplica el IPC a toda ruta.
export function isAbsolutePathText(x: unknown): x is string {
  return typeof x === 'string' && x.startsWith('/') && x.length <= MAX_PATH && !CONTROL_CHARS.test(x)
}

// Una ruta relativa a una raíz: no vacía, sin \0 y de largo razonable.
export function isRelPathText(x: unknown): x is string {
  return typeof x === 'string' && x !== '' && x.length <= MAX_PATH && !x.includes('\0')
}

export function isClaudeResume(x: unknown): x is ClaudeResume {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  return typeof o.sessionId === 'string' && isSessionId(o.sessionId) && isAbsolutePathText(o.cwd)
}

export function isColorMap(x: unknown): x is Record<string, PaletteColor> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

// Los colores válidos de un mapa: rutas absolutas y colores de la paleta.
export function validColors(x: unknown): Record<string, PaletteColor> {
  const out: Record<string, PaletteColor> = {}
  if (!isColorMap(x)) return out
  for (const [path, color] of Object.entries(x)) if (isAbsolutePathText(path) && isPaletteColor(color)) out[path] = color
  return out
}

function savedTab(x: unknown): SavedTab | null {
  if (typeof x !== 'object' || x === null) return null
  const o = x as Record<string, unknown>
  const active = o.active === true
  if (o.kind === 'console') {
    if (o.cwd !== null && !isAbsolutePathText(o.cwd)) return null
    const name = typeof o.name === 'string' && o.name.trim() !== '' ? Array.from(o.name).slice(0, MAX_TAB_NAME).join('') : null
    return {
      kind: 'console',
      cwd: o.cwd,
      name,
      pinned: o.pinned === true,
      claude: isClaudeResume(o.claude) ? { sessionId: o.claude.sessionId, cwd: o.claude.cwd } : null,
      active
    }
  }
  if (o.kind === 'editor') {
    if (!isAbsolutePathText(o.root) || !isRelPathText(o.rel)) return null
    return { kind: 'editor', root: o.root, rel: o.rel, active }
  }
  if (o.kind === 'settings') return { kind: 'settings', active }
  return null
}

// Lo que se lee de consolas.json: lo inválido se descarta, con los topes de
// consolas y editores, y una sola pestaña activa. null si no es de la versión 1.
export function sanitizeSavedLayout(raw: unknown): SavedLayout | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (r.version !== 1 || !Array.isArray(r.tabs)) return null
  const tabs: SavedTab[] = []
  let consoles = 0
  let editors = 0
  let settings = false
  let hasActive = false
  for (const item of r.tabs) {
    const tab = savedTab(item)
    if (!tab) continue
    if (tab.kind === 'console' && ++consoles > MAX_RESTORED_CONSOLES) continue
    if (tab.kind === 'editor' && ++editors > MAX_RESTORED_EDITORS) continue
    if (tab.kind === 'settings') {
      if (settings) continue
      settings = true
    }
    if (tab.active && hasActive) tab.active = false
    if (tab.active) hasActive = true
    tabs.push(tab)
  }
  return { tabs, colors: validColors(r.colors) }
}
