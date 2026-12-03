// Los ajustes de TermIA (la pestaña Configuración). El proceso principal los
// guarda en ajustes.json; la interfaz y el proceso principal aplican cada uno
// los suyos. Los valores por omisión son el comportamiento de siempre.

export type LimitsDisplay = 'barra-y-numero' | 'solo-numero' | 'ocultos'

export interface Settings {
  limitsDisplay: LimitsDisplay
  music: boolean
  musicSpotify: boolean
  musicYoutube: boolean
  closeOnLastTab: boolean
  fontSize: number
  lineHeight: number
  cursorBlink: boolean
  scrollback: number
  notifications: boolean
  notificationSound: boolean
  dockBadge: boolean
  editorShortcuts: boolean
  trayIcon: boolean
  reopenConsoles: boolean
  resumeClaude: boolean
  inlineSuggestions: boolean
  pipelineNotices: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  limitsDisplay: 'barra-y-numero',
  music: true,
  musicSpotify: true,
  musicYoutube: true,
  closeOnLastTab: true,
  fontSize: 13,
  lineHeight: 1.25,
  cursorBlink: true,
  scrollback: 10_000,
  notifications: true,
  notificationSound: true,
  dockBadge: true,
  editorShortcuts: true,
  trayIcon: true,
  reopenConsoles: true,
  resumeClaude: true,
  inlineSuggestions: true,
  pipelineNotices: true
}

// Lo que ve la interfaz: los ajustes y el inicio de sesión, que no se guarda
// (lo sabe macOS, y también se cambia en Ajustes del Sistema).
export interface SettingsSnapshot {
  settings: Settings
  openAtLogin: boolean
}

export type SettingsPatch = Partial<Settings> & { openAtLogin?: boolean }

export const LIMITS_DISPLAYS: readonly LimitsDisplay[] = ['barra-y-numero', 'solo-numero', 'ocultos']

// Los números: mínimo, máximo y paso.
export const NUMBER_RANGES = {
  fontSize: { min: 10, max: 24, step: 1 },
  lineHeight: { min: 1, max: 2, step: 0.05 },
  scrollback: { min: 1000, max: 100_000, step: 1000 }
} as const

type NumberKey = keyof typeof NUMBER_RANGES

function isNumberKey(key: keyof Settings): key is NumberKey {
  return key in NUMBER_RANGES
}

// Un número en su rango y en uno de sus pasos (con tolerancia: 1,05 no es
// exacto en coma flotante).
function onStep(value: number, min: number, step: number): boolean {
  const steps = (value - min) / step
  return Math.abs(steps - Math.round(steps)) < 1e-9
}

export function isValidSetting<K extends keyof Settings>(key: K, value: unknown): value is Settings[K] {
  if (key === 'limitsDisplay') return typeof value === 'string' && (LIMITS_DISPLAYS as readonly string[]).includes(value)
  if (isNumberKey(key)) {
    const r = NUMBER_RANGES[key]
    return typeof value === 'number' && Number.isFinite(value) && value >= r.min && value <= r.max && onStep(value, r.min, r.step)
  }
  return typeof value === 'boolean'
}

export const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]

// Lo que se lee de ajustes.json: cada valor inválido o ausente vale su valor por
// omisión, y lo desconocido se ignora.
export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out
  const r = raw as Record<string, unknown>
  for (const key of SETTING_KEYS) {
    if (isValidSetting(key, r[key])) (out as unknown as Record<string, unknown>)[key] = r[key]
  }
  return out
}

// Solo lo que difiere del valor por omisión: es lo que se guarda.
export function settingsDiff(s: Settings): Partial<Settings> {
  const out: Partial<Settings> = {}
  for (const key of SETTING_KEYS) {
    if (s[key] !== DEFAULT_SETTINGS[key]) (out as Record<string, unknown>)[key] = s[key]
  }
  return out
}
