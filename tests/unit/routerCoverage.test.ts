import { describe, expect, it } from 'vitest'
import type { RouterRule } from '../../src/shared/ports'
import { coveringRules, protectedCovers } from '../../src/shared/routerCoverage'

function rule(r: Partial<RouterRule>): RouterRule {
  return {
    active: true,
    proto: 'TCP',
    external: '5173',
    target: '192.0.2.5:5173',
    name: 'dev-5173',
    protected: false,
    externalPort: 5173,
    toThisMac: true,
    internalPort: 5173,
    ...r
  }
}

describe('coveringRules', () => {
  const web = rule({ name: 'web', external: '443', externalPort: 443, protected: true })
  const range = rule({ name: 'rango', external: '8000:8100', externalPort: null })
  const odd = rule({ name: 'raro', external: 'a-b', externalPort: null })
  const oddProtected = rule({ name: 'raro-p', external: 'a-b', externalPort: null, protected: true })

  it('cubre por puerto exacto y por rango, con los extremos incluidos', () => {
    const rules = [web, range]
    expect(coveringRules(443, rules)).toEqual([web])
    expect(coveringRules(8000, rules)).toEqual([range])
    expect(coveringRules(8100, rules)).toEqual([range])
    expect(coveringRules(8101, rules)).toEqual([])
    expect(coveringRules(7999, rules)).toEqual([])
  })

  it('una regla que no se entiende solo cuenta como cubierta si es protegida', () => {
    expect(coveringRules(80, [odd])).toEqual([])
    expect(coveringRules(80, [oddProtected])).toEqual([oddProtected])
  })
})

describe('protectedCovers', () => {
  it('avisa si una regla protegida cubre el puerto, por número o por rango', () => {
    const rules = [
      rule({ name: 'web', external: '443', externalPort: 443, protected: true }),
      rule({ name: 'rango', external: '8000:8100', externalPort: null, protected: true }),
      rule({ name: 'dev', external: '5173', externalPort: 5173, protected: false })
    ]
    expect(protectedCovers(443, rules)).toBe(true)
    expect(protectedCovers(8050, rules)).toBe(true)
    expect(protectedCovers(5173, rules)).toBe(false)
    expect(protectedCovers(9000, rules)).toBe(false)
  })

  it('una regla protegida que no se entiende se da por cubierta', () => {
    expect(protectedCovers(80, [rule({ external: 'a-b', externalPort: null, protected: true })])).toBe(true)
  })
})
