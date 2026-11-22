import { relativeTime } from './time'

// Los límites de uso de Claude, leídos del JSON que Claude Code le pasa a la
// statusline. Solo llegan mientras hay una sesión de Claude Code abierta.
export interface LimitsSnapshot {
  fiveHour: number | null
  sevenDay: number | null
  fiveHourResetsAt: string | null
  sevenDayResetsAt: string | null
  updatedAt: number | null
}

export const NO_LIMITS: LimitsSnapshot = {
  fiveHour: null,
  sevenDay: null,
  fiveHourResetsAt: null,
  sevenDayResetsAt: null,
  updatedAt: null
}

const FIVE_HOURS = 5 * 3600_000
// Un número mayor que esto ya está en milisegundos (año 2286 en segundos).
const SECONDS_LIMIT = 10_000_000_000

function percentage(x: unknown): number | null {
  if (typeof x !== 'number' || !Number.isFinite(x)) return null
  return Math.min(100, Math.max(0, x))
}

// El formato de los campos de reinicio no está verificado: se aceptan segundos
// o milisegundos desde 1970, o texto ISO. Cualquier otra cosa se ignora.
function resetsAt(x: unknown): string | null {
  let ms: number | null = null
  if (typeof x === 'number' && Number.isFinite(x) && x > 0) ms = x < SECONDS_LIMIT ? x * 1000 : x
  else if (typeof x === 'string') {
    const parsed = Date.parse(x)
    if (Number.isFinite(parsed)) ms = parsed
  }
  if (ms === null) return null
  const date = new Date(ms)
  // Una fecha fuera de rango no lanza: se ignora y los porcentajes se conservan.
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

function field(obj: unknown, key: string): unknown {
  return typeof obj === 'object' && obj !== null ? (obj as Record<string, unknown>)[key] : undefined
}

export function parseLimits(text: string, mtimeMs: number): LimitsSnapshot {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return NO_LIMITS
  }
  const rate = field(json, 'rate_limits')
  const five = field(rate, 'five_hour')
  const seven = field(rate, 'seven_day')
  return {
    fiveHour: percentage(field(five, 'used_percentage')),
    sevenDay: percentage(field(seven, 'used_percentage')),
    fiveHourResetsAt: resetsAt(field(five, 'resets_at')),
    sevenDayResetsAt: resetsAt(field(seven, 'resets_at')),
    updatedAt: mtimeMs
  }
}

// Claude Code manda los límites solo después de la primera respuesta de cada
// sesión y quita una ventana apenas pasa su hora de reinicio. Por eso un archivo
// sin límites, o sin una ventana, no borra lo que ya se sabía.
export function mergeLimits(prev: LimitsSnapshot, next: LimitsSnapshot): LimitsSnapshot {
  if (next.fiveHour === null && next.sevenDay === null) return prev
  const five = next.fiveHour !== null ? next : prev
  const seven = next.sevenDay !== null ? next : prev
  return {
    fiveHour: five.fiveHour,
    fiveHourResetsAt: five.fiveHourResetsAt,
    sevenDay: seven.sevenDay,
    sevenDayResetsAt: seven.sevenDayResetsAt,
    updatedAt: next.updatedAt
  }
}

// Pasada su hora de reinicio, una ventana empieza de cero: 0 %, y el dato vale
// desde la hora del reinicio. Sin hora de reinicio no se supone nada.
export function settleResets(s: LimitsSnapshot, now: number): LimitsSnapshot {
  let out = s
  const five = out.fiveHourResetsAt === null ? NaN : Date.parse(out.fiveHourResetsAt)
  if (out.fiveHour !== null && five <= now) {
    out = { ...out, fiveHour: 0, fiveHourResetsAt: null, updatedAt: Math.max(out.updatedAt ?? 0, five) }
  }
  const seven = out.sevenDayResetsAt === null ? NaN : Date.parse(out.sevenDayResetsAt)
  if (out.sevenDay !== null && seven <= now) {
    out = { ...out, sevenDay: 0, sevenDayResetsAt: null, updatedAt: Math.max(out.updatedAt ?? 0, seven) }
  }
  return out
}

// Con más de 5 h, la ventana de 5 h ya pudo reiniciarse.
export function isFiveHourStale(s: LimitsSnapshot, now: number): boolean {
  return s.updatedAt !== null && now - s.updatedAt > FIVE_HOURS
}

export function formatAge(updatedAt: number | null, now: number): string {
  return updatedAt === null ? 'sin dato' : `dato de ${relativeTime(updatedAt, now)}`
}
