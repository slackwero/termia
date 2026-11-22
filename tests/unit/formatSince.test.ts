import { describe, it, expect } from 'vitest'
import { formatSince, sinceSpan } from '../../src/renderer/src/components/system/formatSince'

describe('formatSince', () => {
  it('menos de un minuto', () => {
    expect(formatSince('00:00:30')).toBe('hace un momento')
  })
  it('minutos', () => {
    expect(formatSince('00:12:00')).toBe('hace 12 min')
  })
  it('horas', () => {
    expect(formatSince('03:05:00')).toBe('hace 3 h')
  })
  it('más de 24 horas pasa a días', () => {
    expect(formatSince('1256:12:53')).toBe('hace 52 días')
    expect(formatSince('24:00:00')).toBe('hace 1 día')
  })
  it('formato inválido o vacío da null', () => {
    expect(formatSince(null)).toBeNull()
    expect(formatSince('')).toBeNull()
    expect(formatSince('abc')).toBeNull()
    expect(formatSince('10:75:00')).toBeNull()
  })
})

describe('sinceSpan', () => {
  it('da la duración sin «hace»', () => {
    expect(sinceSpan('1256:12:53')).toBe('52 días')
    expect(sinceSpan('00:00:30')).toBe('un momento')
    expect(sinceSpan('x')).toBeNull()
  })
})
