import { describe, expect, it } from 'vitest'
import { layoutReportOf } from '../../src/renderer/src/state/layoutReport'
import { initialConsoleState, type ConsoleState } from '../../src/renderer/src/state/consoleState'
import type { AppState } from '../../src/renderer/src/state/store'

const S1 = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

function con(id: string, extra: Partial<ConsoleState> = {}): ConsoleState {
  return { ...initialConsoleState(id, 'zsh'), phase: 'prompt', ...extra }
}

function state(extra: Partial<AppState>): AppState {
  return {
    consoles: [],
    activeId: null,
    editors: [],
    tabOrder: [],
    activeEditorId: null,
    settingsActive: false,
    projectColors: {},
    colorOverrides: {},
    ...extra
  } as AppState
}

describe('layoutReportOf', () => {
  const consoles = [
    con('c1', { cwd: '/a', manualName: 'api', pinned: true }),
    con('c2', { cwd: '/b', phase: 'running' }),
    con('c3', { cwd: '/c', phase: 'exited' })
  ]
  const base = {
    consoles,
    editors: [{ id: 'e1', root: '/a', rel: 'x.ts', dirty: true }],
    tabOrder: [
      { kind: 'console' as const, id: 'c1' },
      { kind: 'editor' as const, id: 'e1' },
      { kind: 'console' as const, id: 'c2' },
      { kind: 'console' as const, id: 'c3' },
      { kind: 'settings' as const }
    ],
    activeId: 'c2',
    projectColors: { '/a': '#F78FB3' as const }
  }

  it('sigue la tira, omite las consolas terminadas y marca la consola activa', () => {
    const r = layoutReportOf(state(base), new Map([['c2', { sessionId: S1, cwd: '/b' }]]))
    expect(r).toEqual({
      tabs: [
        { kind: 'console', id: 'c1', cwd: '/a', name: 'api', pinned: true, running: false, resumeHint: null, active: false },
        { kind: 'editor', root: '/a', rel: 'x.ts', active: false },
        { kind: 'console', id: 'c2', cwd: '/b', name: null, pinned: false, running: true, resumeHint: { sessionId: S1, cwd: '/b' }, active: true },
        { kind: 'settings', active: false }
      ],
      colors: { '/a': '#F78FB3' }
    })
  })

  it('con un editor o Configuración activos, la activa es esa pestaña', () => {
    const editor = layoutReportOf(state({ ...base, activeEditorId: 'e1' }), new Map())
    expect(editor.tabs.map((t) => t.active)).toEqual([false, true, false, false])
    const settings = layoutReportOf(state({ ...base, settingsActive: true }), new Map())
    expect(settings.tabs.map((t) => t.active)).toEqual([false, false, false, true])
  })

  it('una consola sin integración con otro programa en primer plano cuenta como en curso', () => {
    const r = layoutReportOf(
      state({ consoles: [con('c1', { phase: 'unknown', processName: 'vim' })], tabOrder: [{ kind: 'console', id: 'c1' }] }),
      new Map()
    )
    expect(r.tabs[0]).toMatchObject({ running: true })
  })

  it('un nombre manual larguísimo se corta a 200 caracteres', () => {
    const r = layoutReportOf(
      state({ consoles: [con('c1', { manualName: 'n'.repeat(300) })], tabOrder: [{ kind: 'console', id: 'c1' }] }),
      new Map()
    )
    expect(r.tabs[0]).toMatchObject({ name: 'n'.repeat(200) })
  })
})

describe('layoutReportOf: colores', () => {
  it('solo lleva los colores automáticos: los elegidos a mano ya se guardan aparte', () => {
    const r = layoutReportOf(
      state({
        projectColors: { '/a': '#79B8FF', '/b': '#8BD17C' },
        colorOverrides: { '/a': '#79B8FF' }
      }),
      new Map()
    )
    expect(r.colors).toEqual({ '/b': '#8BD17C' })
  })
})

describe('layoutReportOf y los logs de jobs', () => {
  it('ignora las pestañas de log', () => {
    const r = layoutReportOf(
      state({
        consoles: [con('c1', { cwd: '/a' })],
        editors: [{ id: 'e1', root: '', rel: 'test-unit · api', dirty: false, log: { projectId: 7, jobId: 9, text: null, error: null } }],
        tabOrder: [
          { kind: 'console', id: 'c1' },
          { kind: 'editor', id: 'e1' }
        ],
        activeId: 'c1',
        activeEditorId: 'e1'
      }),
      new Map()
    )
    expect(r.tabs.map((t) => t.kind)).toEqual(['console'])
  })
})
