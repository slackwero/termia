import { describe, expect, it } from 'vitest'
import { relativeTime } from '../../src/shared/time'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

describe('relativeTime', () => {
  it('menos de un minuto', () => {
    expect(relativeTime(0, 30_000)).toBe('hace un momento')
  })
  it('minutos', () => {
    expect(relativeTime(0, 3 * MIN)).toBe('hace 3 min')
  })
  it('horas', () => {
    expect(relativeTime(0, 2 * HOUR)).toBe('hace 2 h')
  })
  it('ayer', () => {
    expect(relativeTime(0, 30 * HOUR)).toBe('ayer')
  })
  it('días', () => {
    expect(relativeTime(0, 3 * DAY)).toBe('hace 3 días')
  })
  it('una fecha futura cuenta como recién', () => {
    expect(relativeTime(5 * MIN, 0)).toBe('hace un momento')
  })
})
