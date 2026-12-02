import { describe, expect, it } from 'vitest'
import { isAbsolutePathText, sanitizeSavedLayout, type SavedLayout } from '../../src/shared/layout'

const SID = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

function consoleTab(cwd: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { kind: 'console', cwd, name: null, pinned: false, claude: null, active: false, ...extra }
}

describe('isAbsolutePathText', () => {
  it('acepta rutas absolutas y rechaza relativas, con caracteres de control o demasiado largas', () => {
    expect(isAbsolutePathText('/Users/x/año con espacio')).toBe(true)
    expect(isAbsolutePathText('relativa')).toBe(false)
    expect(isAbsolutePathText('/con\u0007control')).toBe(false)
    expect(isAbsolutePathText(`/${'a'.repeat(4096)}`)).toBe(false)
    expect(isAbsolutePathText(3)).toBe(false)
  })
})

describe('sanitizeSavedLayout', () => {
  it('sin un objeto de la versión 1: null', () => {
    for (const raw of [null, undefined, [], 'x', { version: 2, tabs: [] }, { version: 1, tabs: 'x' }]) {
      expect(sanitizeSavedLayout(raw)).toBeNull()
    }
  })

  it('un archivo válido vuelve igual, sin la versión', () => {
    const layout: SavedLayout = {
      tabs: [
        { kind: 'console', cwd: '/p', name: 'api', pinned: true, claude: { sessionId: SID, cwd: '/p' }, active: false },
        { kind: 'editor', root: '/p', rel: 'src/a.ts', active: true },
        { kind: 'settings', active: false }
      ],
      colors: { '/p': '#F78FB3' }
    }
    expect(sanitizeSavedLayout({ version: 1, ...layout })).toEqual(layout)
  })

  it('descarta las entradas inválidas y conserva las demás', () => {
    const out = sanitizeSavedLayout({
      version: 1,
      tabs: [
        consoleTab('relativa'),
        consoleTab('/con\u0007control'),
        consoleTab(`/${'a'.repeat(4096)}`),
        { kind: 'editor', root: '/r', rel: '', active: false },
        { kind: 'editor', root: '/r', rel: 'a\0b', active: false },
        { kind: 'terminal', active: false },
        consoleTab('/buena', { claude: { sessionId: 'no-es-uuid', cwd: '/buena' } }),
        consoleTab('/larga', { name: 'n'.repeat(250) })
      ],
      colors: {}
    })
    expect(out?.tabs).toEqual([
      { kind: 'console', cwd: '/buena', name: null, pinned: false, claude: null, active: false },
      { kind: 'console', cwd: '/larga', name: 'n'.repeat(200), pinned: false, claude: null, active: false }
    ])
  })

  it('una consola sin carpeta conocida se conserva con cwd null', () => {
    const out = sanitizeSavedLayout({ version: 1, tabs: [consoleTab('/x', { cwd: null })], colors: {} })
    expect(out?.tabs[0]).toMatchObject({ kind: 'console', cwd: null })
  })

  it('a lo sumo 30 consolas y 50 editores, los primeros y en su orden', () => {
    const tabs = [
      ...Array.from({ length: 40 }, (_, i) => consoleTab(`/c${i}`)),
      ...Array.from({ length: 60 }, (_, i) => ({ kind: 'editor', root: '/r', rel: `f${i}.ts`, active: false }))
    ]
    const out = sanitizeSavedLayout({ version: 1, tabs, colors: {} })
    const consoles = out?.tabs.filter((t) => t.kind === 'console') ?? []
    const editors = out?.tabs.filter((t) => t.kind === 'editor') ?? []
    expect(consoles).toHaveLength(30)
    expect(editors).toHaveLength(50)
    expect(consoles[29]).toMatchObject({ cwd: '/c29' })
    expect(editors[49]).toMatchObject({ rel: 'f49.ts' })
  })

  it('con dos pestañas activas, solo la primera queda activa', () => {
    const out = sanitizeSavedLayout({
      version: 1,
      tabs: [consoleTab('/a', { active: true }), consoleTab('/b', { active: true })],
      colors: {}
    })
    expect(out?.tabs.map((t) => t.active)).toEqual([true, false])
  })

  it('los colores que no son de la paleta o de una ruta no absoluta se descartan', () => {
    const out = sanitizeSavedLayout({
      version: 1,
      tabs: [],
      colors: { '/a': '#F78FB3', '/b': '#000000', relativa: '#79B8FF' }
    })
    expect(out?.colors).toEqual({ '/a': '#F78FB3' })
  })
})
