import { describe, expect, it } from 'vitest'
import { parseRouterList } from '../../src/main/ports/routerRules'

describe('parseRouterList', () => {
  it('lee una regla con columnas separadas por varios espacios', () => {
    const r = parseRouterList('ON   TCP            8080 -> 192.168.0.5:8080  dev-8080\n')
    expect(r.rules).toEqual([
      { active: true, proto: 'TCP', external: '8080', target: '192.168.0.5:8080', name: 'dev-8080', protected: false, externalPort: 8080 }
    ])
    expect(r.other).toEqual([])
  })

  it('marca las protegidas y las apagadas', () => {
    const r = parseRouterList('OFF TCP 22 -> 192.168.0.2:22 ssh de casa [protegida]\n')
    expect(r.rules[0]).toMatchObject({ active: false, protected: true, name: 'ssh de casa', externalPort: 22 })
  })

  it('un rango no tiene externalPort', () => {
    const r = parseRouterList('ON TCP 8000:8010 -> 192.168.0.5:8000 rango\n')
    expect(r.rules[0]).toMatchObject({ external: '8000:8010', externalPort: null })
  })

  it('«(sin reglas)» y las líneas raras van a other', () => {
    const r = parseRouterList('(sin reglas)\nalgo raro\n\n')
    expect(r.rules).toEqual([])
    expect(r.other).toEqual(['(sin reglas)', 'algo raro'])
  })
})
