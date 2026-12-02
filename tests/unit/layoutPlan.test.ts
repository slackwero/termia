import { describe, expect, it } from 'vitest'
import type { LayoutReport, SavedLayout, SavedTab } from '../../src/shared/layout'
import { photoOf, planRestore } from '../../src/main/restore/layoutPlan'

const S1 = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const S2 = '1b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const C1 = '2b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const C2 = '3b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

describe('photoOf', () => {
  const report: LayoutReport = {
    tabs: [
      { kind: 'console', id: C1, cwd: '/a', name: 'api', pinned: true, running: true, resumeHint: null, active: false },
      { kind: 'console', id: C2, cwd: '/b', name: null, pinned: false, running: false, resumeHint: { sessionId: S2, cwd: '/b' }, active: true },
      { kind: 'editor', root: '/a', rel: 'x.ts', active: false },
      { kind: 'settings', active: false }
    ],
    colors: { '/a': '#F78FB3' }
  }

  it('conserva el orden y la activa, y toma la sesión encontrada o la pista', () => {
    const photo = photoOf(report, new Map([[C1, { sessionId: S1, cwd: '/a' }]]), true)
    expect(photo).toEqual({
      tabs: [
        { kind: 'console', cwd: '/a', name: 'api', pinned: true, claude: { sessionId: S1, cwd: '/a' }, active: false },
        { kind: 'console', cwd: '/b', name: null, pinned: false, claude: { sessionId: S2, cwd: '/b' }, active: true },
        { kind: 'editor', root: '/a', rel: 'x.ts', active: false },
        { kind: 'settings', active: false }
      ],
      colors: { '/a': '#F78FB3' }
    })
  })

  it('la sesión encontrada manda sobre la pista', () => {
    const photo = photoOf(report, new Map([[C2, { sessionId: S1, cwd: '/b' }]]), true)
    expect(photo.tabs[1]).toMatchObject({ claude: { sessionId: S1 } })
  })

  it('sin retomar Claude, ninguna consola lleva sesión', () => {
    const photo = photoOf(report, new Map([[C1, { sessionId: S1, cwd: '/a' }]]), false)
    expect(photo.tabs.filter((t) => t.kind === 'console').map((t) => (t.kind === 'console' ? t.claude : 'x'))).toEqual([null, null])
  })
})

describe('planRestore', () => {
  const con = (cwd: string | null, claude: { sessionId: string; cwd: string } | null = null, active = false): SavedTab => ({
    kind: 'console',
    cwd,
    name: null,
    pinned: false,
    claude,
    active
  })
  const saved = (...tabs: SavedTab[]): SavedLayout => ({ tabs, colors: { '/a': '#F78FB3' } })
  const all = (dirs: string[], files: string[] = []) => ({ dirs: new Set(dirs), files: new Set(files) })
  const o = { resume: true, home: '/home' }

  it('con la carpeta de la sesión, retoma ahí', () => {
    const plan = planRestore(saved(con('/a', { sessionId: S1, cwd: '/s' })), o, all(['/a', '/s']))
    expect(plan?.tabs[0]).toEqual({ kind: 'console', cwd: '/s', name: null, pinned: false, resume: S1, missing: null, active: false })
    expect(plan?.colors).toEqual({ '/a': '#F78FB3' })
  })

  it('sin la carpeta de la sesión pero con la de la consola, abre ahí sin Claude y avisa', () => {
    const plan = planRestore(saved(con('/a', { sessionId: S1, cwd: '/s' })), o, all(['/a']))
    expect(plan?.tabs[0]).toMatchObject({ cwd: '/a', resume: null, missing: '/s' })
  })

  it('sin ninguna de las dos, abre en la carpeta personal y avisa por la de la sesión', () => {
    const plan = planRestore(saved(con('/a', { sessionId: S1, cwd: '/s' })), o, all([]))
    expect(plan?.tabs[0]).toMatchObject({ cwd: '/home', resume: null, missing: '/s' })
  })

  it('una consola sin Claude cuya carpeta no existe abre en la personal y avisa', () => {
    expect(planRestore(saved(con('/a')), o, all([]))?.tabs[0]).toMatchObject({ cwd: '/home', missing: '/a' })
  })

  it('una consola sin carpeta conocida abre en la personal sin aviso', () => {
    expect(planRestore(saved(con(null)), o, all([]))?.tabs[0]).toMatchObject({ cwd: '/home', missing: null })
  })

  it('sin retomar Claude, ninguna lleva resume y vale la carpeta de la consola', () => {
    const plan = planRestore(saved(con('/a', { sessionId: S1, cwd: '/s' })), { ...o, resume: false }, all(['/a', '/s']))
    expect(plan?.tabs[0]).toMatchObject({ cwd: '/a', resume: null, missing: null })
  })

  it('un editor cuyo archivo ya no existe no se reabre', () => {
    const plan = planRestore(
      saved({ kind: 'editor', root: '/r', rel: 'sí.ts', active: false }, { kind: 'editor', root: '/r', rel: 'no.ts', active: false }),
      o,
      all([], ['/r/sí.ts'])
    )
    expect(plan?.tabs).toEqual([{ kind: 'editor', root: '/r', rel: 'sí.ts', active: false }])
  })

  it('si se descartó la activa, queda activa la que ocupa su lugar, o la última', () => {
    const ed = (rel: string, active = false): SavedTab => ({ kind: 'editor', root: '/r', rel, active })
    const middle = planRestore(saved(ed('a'), ed('b', true), ed('c')), o, all([], ['/r/a', '/r/c']))
    expect(middle?.tabs.map((t) => t.active)).toEqual([false, true])
    const last = planRestore(saved(ed('a'), ed('b'), ed('c', true)), o, all([], ['/r/a', '/r/b']))
    expect(last?.tabs.map((t) => t.active)).toEqual([false, true])
  })

  it('sin pestañas que reabrir: null', () => {
    expect(planRestore(saved(), o, all([]))).toBeNull()
    expect(planRestore(saved({ kind: 'editor', root: '/r', rel: 'x', active: true }), o, all([]))).toBeNull()
  })

  it('Configuración se reabre tal cual', () => {
    expect(planRestore(saved({ kind: 'settings', active: true }), o, all([]))?.tabs).toEqual([{ kind: 'settings', active: true }])
  })
})
