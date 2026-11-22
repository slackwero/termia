import { describe, expect, it } from 'vitest'
import { formatAge, isFiveHourStale, mergeLimits, NO_LIMITS, parseLimits, settleResets, type LimitsSnapshot } from '../../src/shared/limits'

const ok = JSON.stringify({ rate_limits: { five_hour: { used_percentage: 42 }, seven_day: { used_percentage: 18 } } })
const fiveHour = (v: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ rate_limits: { five_hour: { used_percentage: v, ...extra } } })

describe('parseLimits', () => {
  it('lee los dos límites', () => {
    expect(parseLimits(ok, 1000)).toEqual({
      fiveHour: 42,
      sevenDay: 18,
      fiveHourResetsAt: null,
      sevenDayResetsAt: null,
      updatedAt: 1000
    })
  })
  it('sin campos no hay dato', () => {
    expect(parseLimits('{}', 1000)).toMatchObject({ fiveHour: null, sevenDay: null, updatedAt: 1000 })
  })
  it('un JSON inválido no tiene dato', () => {
    expect(parseLimits('no es json', 1000)).toMatchObject({ fiveHour: null, sevenDay: null })
  })
  it('solo acepta números', () => {
    expect(parseLimits(fiveHour('42'), 1).fiveHour).toBeNull()
  })
  it('acota a 0–100', () => {
    expect(parseLimits(fiveHour(140), 1).fiveHour).toBe(100)
    expect(parseLimits(fiveHour(-3), 1).fiveHour).toBe(0)
  })
  it('conserva los decimales', () => {
    expect(parseLimits(fiveHour(42.6), 1).fiveHour).toBe(42.6)
  })
  it('acepta el reinicio en segundos, milisegundos o ISO', () => {
    expect(parseLimits(fiveHour(1, { resets_at: 1795200000 }), 1).fiveHourResetsAt).toBe(
      new Date(1795200000 * 1000).toISOString()
    )
    expect(parseLimits(fiveHour(1, { resets_at: 1795200000000 }), 1).fiveHourResetsAt).toBe(
      new Date(1795200000000).toISOString()
    )
    expect(parseLimits(fiveHour(1, { resets_at: '2026-11-20T20:00:00Z' }), 1).fiveHourResetsAt).toBe(
      '2026-11-20T20:00:00.000Z'
    )
    expect(parseLimits(fiveHour(1, { resets_at: 'mañana' }), 1).fiveHourResetsAt).toBeNull()
  })
  it('un reinicio absurdo se ignora sin perder el porcentaje', () => {
    const s = parseLimits(fiveHour(42, { resets_at: 1e20 }), 1)
    expect(s.fiveHour).toBe(42)
    expect(s.fiveHourResetsAt).toBeNull()
  })
})

describe('isFiveHourStale', () => {
  const snap: LimitsSnapshot = parseLimits(ok, 0)
  it('más de 5 h es viejo', () => {
    expect(isFiveHourStale({ ...snap, updatedAt: 0 }, 5 * 3600_000 + 1)).toBe(true)
  })
  it('menos de 5 h no', () => {
    expect(isFiveHourStale({ ...snap, updatedAt: 0 }, 3600_000)).toBe(false)
  })
})

describe('formatAge', () => {
  it('sin fecha', () => {
    expect(formatAge(null, 0)).toBe('sin dato')
  })
  it('minutos y horas', () => {
    expect(formatAge(0, 3 * 60_000)).toBe('dato de hace 3 min')
    expect(formatAge(0, 2 * 3600_000)).toBe('dato de hace 2 h')
  })
})

const HOUR = 3600_000
const snapshot = (o: Partial<LimitsSnapshot>): LimitsSnapshot => ({ ...NO_LIMITS, ...o })

describe('mergeLimits', () => {
  const known = snapshot({ fiveHour: 19, fiveHourResetsAt: '2026-11-22T19:00:00.000Z', sevenDay: 3, sevenDayResetsAt: '2026-11-25T12:00:00.000Z', updatedAt: 1000 })

  it('un archivo sin límites, de una sesión recién abierta, no borra lo que se sabía', () => {
    expect(mergeLimits(known, snapshot({ updatedAt: 2000 }))).toEqual(known)
  })

  it('una ventana que falta, porque Claude Code la quitó al reiniciarse, se conserva', () => {
    const next = snapshot({ sevenDay: 4, sevenDayResetsAt: '2026-11-25T12:00:00.000Z', updatedAt: 2000 })
    expect(mergeLimits(known, next)).toEqual({
      fiveHour: 19,
      fiveHourResetsAt: '2026-11-22T19:00:00.000Z',
      sevenDay: 4,
      sevenDayResetsAt: '2026-11-25T12:00:00.000Z',
      updatedAt: 2000
    })
  })

  it('lo nuevo reemplaza a lo viejo', () => {
    const next = snapshot({ fiveHour: 25, fiveHourResetsAt: null, sevenDay: 5, updatedAt: 2000 })
    expect(mergeLimits(known, next)).toEqual(next)
  })

  it('sin nada antes ni ahora no hay dato', () => {
    expect(mergeLimits(NO_LIMITS, snapshot({ updatedAt: 2000 }))).toEqual(NO_LIMITS)
  })
})

describe('settleResets', () => {
  const reset = Date.parse('2026-11-22T19:00:00.000Z')
  const known = snapshot({ fiveHour: 19, fiveHourResetsAt: new Date(reset).toISOString(), sevenDay: 3, sevenDayResetsAt: '2026-11-25T12:00:00.000Z', updatedAt: reset - HOUR })

  it('antes del reinicio no cambia nada', () => {
    expect(settleResets(known, reset - 1)).toEqual(known)
  })

  it('pasado el reinicio la ventana queda en 0 %, con el dato a la hora del reinicio', () => {
    expect(settleResets(known, reset + 1)).toEqual({ ...known, fiveHour: 0, fiveHourResetsAt: null, updatedAt: reset })
  })

  it('pasado el reinicio no se ve como dato viejo', () => {
    expect(isFiveHourStale(settleResets(known, reset + HOUR), reset + HOUR)).toBe(false)
  })

  it('la semana también se reinicia', () => {
    const week = Date.parse('2026-11-25T12:00:00.000Z')
    expect(settleResets(known, week + 1)).toMatchObject({ fiveHour: 0, sevenDay: 0, sevenDayResetsAt: null, updatedAt: week })
  })

  it('sin hora de reinicio no se inventa nada', () => {
    const unknown = snapshot({ fiveHour: 19, updatedAt: 0 })
    expect(settleResets(unknown, 100 * HOUR)).toEqual(unknown)
  })
})
