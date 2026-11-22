import { describe, expect, it } from 'vitest'
import { parseAssertions, parsePsParents } from '../../src/main/system/pmset'

const PMSET = `Assertion status system-wide:
   BackgroundTask                 0
   PreventUserIdleDisplaySleep    1
   PreventUserIdleSystemSleep     1
Listed by owning process:
   pid 123(caffeinate): [0x0001234500018abc] 50:12:33 PreventUserIdleDisplaySleep named: "caffeinate command-line tool"
   pid 123(caffeinate): [0x0001234500018abd] 50:12:33 PreventUserIdleSystemSleep named: "caffeinate command-line tool"
   pid 456(caffeinate): [0x0001234500018abe] 00:01:10 PreventUserIdleSystemSleep named: "caffeinate command-line tool"
	Timeout will fire in 230 secs Action=TimeoutActionRelease
Kernel Assertions: 0x4=USB
   id=500  level=255 0x4=USB mod=0 description=pid 999(otro): x owner=y
`

describe('parseAssertions', () => {
  it('devuelve los procesos de la sección «Listed by owning process»', () => {
    expect(parseAssertions(PMSET).map((a) => [a.pid, a.process])).toEqual([
      [123, 'caffeinate'],
      [456, 'caffeinate']
    ])
  })
  it('junta varias aserciones del mismo pid', () => {
    const a = parseAssertions(PMSET)[0]!
    expect(a.kinds).toEqual(['PreventUserIdleDisplaySleep', 'PreventUserIdleSystemSleep'])
    expect(a.since).toBe('50:12:33')
  })
  it('ignora los totales, las líneas de detalle y los kernel assertions', () => {
    const r = parseAssertions(PMSET)
    expect(r).toHaveLength(2)
    expect(r.some((a) => a.pid === 999)).toBe(false)
  })
  it('una salida vacía no da nada', () => {
    expect(parseAssertions('')).toEqual([])
  })
})

describe('parsePsParents', () => {
  it('asocia cada pid con su padre y su programa', () => {
    const m = parsePsParents('    1     0 /sbin/launchd\n  123     1 /usr/bin/caffeinate\n  456  789 caffeinate\n')
    expect(m.get(123)).toEqual({ ppid: 1, comm: '/usr/bin/caffeinate' })
    expect(m.get(456)).toEqual({ ppid: 789, comm: 'caffeinate' })
  })
})

describe('parsePsParents con espacios', () => {
  it('conserva el nombre completo', () => {
    expect(parsePsParents('  10   1 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n').get(10)).toEqual({
      ppid: 1,
      comm: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    })
  })
})
