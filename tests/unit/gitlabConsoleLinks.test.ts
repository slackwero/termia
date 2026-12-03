import { describe, expect, it } from 'vitest'
import type { ClaudeResume } from '../../src/shared/layout'
import { ConsoleLinks } from '../../src/main/gitlab/ConsoleLinks'
import type { LocalRepo } from '../../src/main/gitlab/localRepos'

const HOUR = 60 * 60_000
const T0 = Date.parse('2026-12-03T12:00:00.000Z')
const SID = '11111111-1111-4111-8111-111111111111'
const PROJECTS = '/u/.claude/projects'
const TRANSCRIPT = `${PROJECTS}/-u-centro/${SID}.jsonl`

// Repos locales inventados: cada carpeta (o archivo dentro) resuelve a su raíz.
const REPOS: Record<string, LocalRepo> = {
  '/u/centro': { root: '/u/centro', branch: 'main', project: 'grupo/centro-de-control' },
  '/u/vecinos/api-pagos': { root: '/u/vecinos/api-pagos', branch: 'dev', project: 'grupo/api-pagos' },
  '/u/vecinos/api-cambios': { root: '/u/vecinos/api-cambios', branch: 'dev', project: 'grupo/api-cambios' },
  '/u/vecinos/github': { root: '/u/vecinos/github', branch: 'main', project: null },
  '/u/otro': { root: '/u/otro', branch: 'feat/x', project: 'grupo/otro' }
}

function resolveRepo(p: string): LocalRepo | null {
  for (const [root, repo] of Object.entries(REPOS)) if (p === root || p.startsWith(`${root}/`)) return repo
  return null
}

function toolLine(name: string, input: Record<string, unknown>, at: number): string {
  return JSON.stringify({ timestamp: new Date(at).toISOString(), message: { content: [{ type: 'tool_use', name, input }] } })
}

function make(opts: {
  consoles: () => Map<string, string>
  sessions?: () => Map<string, ClaudeResume>
  transcripts?: Record<string, string[]>
  followed?: Record<string, Array<{ clone: string; project: string }>>
  hidden?: Record<string, string[]>
  subagents?: Record<string, string[]>
  now?: () => number
}) {
  const forgotten: string[] = []
  const pending: Record<string, string[]> = { ...(opts.transcripts ?? {}) }
  const resolved: string[] = []
  const links = new ConsoleLinks({
    consoles: async () => opts.consoles(),
    sessions: async () => (opts.sessions ? opts.sessions() : new Map()),
    repos: {
      resolve: async (p: string) => {
        resolved.push(p)
        return resolveRepo(p)
      }
    },
    // Cada lectura entrega lo que se agregó desde la anterior.
    tail: {
      read: async (f: string) => {
        const lines = pending[f] ?? []
        pending[f] = []
        return lines
      },
      forget: (f: string) => void forgotten.push(f)
    },
    follows: {
      followed: (folder: string) => opts.followed?.[folder] ?? [],
      hidden: (folder: string) => new Set(opts.hidden?.[folder] ?? [])
    },
    subagents: async (f: string) => opts.subagents?.[f] ?? [],
    projectsDir: PROJECTS,
    home: '/u',
    now: opts.now ?? (() => T0)
  })
  return { links, forgotten, pending, resolved }
}

const claudeIn = (id: string): Map<string, ClaudeResume> => new Map([[id, { sessionId: SID, cwd: '/u/centro' }]])

describe('ConsoleLinks', () => {
  it('agrupa dos consolas de la misma carpeta', async () => {
    const { links } = make({ consoles: () => new Map([['c1', '/u/centro'], ['c2', '/u/centro/docs']]) })
    const groups = await links.groups()
    expect(groups).toHaveLength(1)
    expect(groups[0]!.folder).toBe('/u/centro')
    expect(groups[0]!.consoleIds).toEqual(['c1', 'c2'])
    expect(groups[0]!.repos.map((r) => [r.ref, r.origin])).toEqual([['grupo/centro-de-control', 'folder']])
  })

  it('una carpeta fuera de un repo forma su grupo sin repos propios', async () => {
    const { links } = make({ consoles: () => new Map([['c1', '/u/suelta']]) })
    const [g] = await links.groups()
    expect(g!.folder).toBe('/u/suelta')
    expect(g!.own).toBeNull()
    expect(g!.repos).toEqual([])
  })

  it('una consola que cambia de carpeta cambia de grupo en la vuelta siguiente', async () => {
    let cwd = '/u/centro'
    const { links } = make({ consoles: () => new Map([['c1', cwd]]) })
    expect((await links.groups()).map((g) => g.folder)).toEqual(['/u/centro'])
    cwd = '/u/otro'
    const groups = await links.groups()
    expect(groups.map((g) => g.folder)).toEqual(['/u/otro'])
    expect(groups[0]!.repos.map((r) => r.ref)).toEqual(['grupo/otro'])
  })

  it('suma lo que tocó Claude: números, rutas de proyecto y carpetas locales', async () => {
    const { links } = make({
      consoles: () => new Map([['c1', '/u/centro']]),
      sessions: () => claudeIn('c1'),
      transcripts: {
        [TRANSCRIPT]: [
          toolLine('mcp__gitlab__list_pipelines', { project_id: '85' }, T0 - 3 * HOUR),
          toolLine('Read', { file_path: '/u/vecinos/api-pagos/app.py' }, T0 - 1 * HOUR),
          toolLine('mcp__gitlab__get_project', { project: 'grupo/api-cambios' }, T0 - 2 * HOUR),
          toolLine('Bash', { command: 'cd /u/vecinos/github && git log' }, T0 - 1 * HOUR)
        ]
      }
    })
    const [g] = await links.groups()
    expect(g!.repos.map((r) => [r.ref, r.origin])).toEqual([
      ['grupo/centro-de-control', 'folder'],
      ['grupo/api-pagos', 'claude'],
      ['grupo/api-cambios', 'claude'],
      ['85', 'claude']
    ])
    const pagos = g!.repos.find((r) => r.ref === 'grupo/api-pagos')!
    expect(pagos.clone).toBe('/u/vecinos/api-pagos')
    expect(pagos.branch).toBe('dev')
    expect(pagos.lastActive).toBe(T0 - HOUR)
  })

  it('suma lo que tocó un subagente de Claude, que va en su propia conversación', async () => {
    const SUB = `${PROJECTS}/-u-centro/${SID}/subagents/agent-a1.jsonl`
    const { links } = make({
      consoles: () => new Map([['c1', '/u/centro']]),
      sessions: () => claudeIn('c1'),
      subagents: { [TRANSCRIPT]: [SUB] },
      transcripts: { [SUB]: [toolLine('mcp__gitlab__get_pipeline', { project_id: 'grupo/api-cambios' }, T0 - HOUR)] }
    })
    const [g] = await links.groups()
    expect(g!.repos.map((r) => [r.ref, r.origin])).toEqual([
      ['grupo/centro-de-control', 'folder'],
      ['grupo/api-cambios', 'claude']
    ])
  })

  it('el repo de la carpeta va primero, luego los manuales y luego los de Claude', async () => {
    const { links } = make({
      consoles: () => new Map([['c1', '/u/centro']]),
      sessions: () => claudeIn('c1'),
      transcripts: { [TRANSCRIPT]: [toolLine('Read', { file_path: '/u/vecinos/api-pagos/x' }, T0 - 60_000)] },
      followed: { '/u/centro': [{ clone: '/u/otro', project: 'grupo/otro' }] }
    })
    const [g] = await links.groups()
    expect(g!.repos.map((r) => [r.ref, r.origin])).toEqual([
      ['grupo/centro-de-control', 'folder'],
      ['grupo/otro', 'manual'],
      ['grupo/api-pagos', 'claude']
    ])
  })

  it('los de Claude no repiten el de la carpeta ni los manuales, y respetan los ocultos', async () => {
    const { links } = make({
      consoles: () => new Map([['c1', '/u/centro']]),
      sessions: () => claudeIn('c1'),
      transcripts: {
        [TRANSCRIPT]: [
          toolLine('mcp__gitlab__x', { project: 'grupo/centro-de-control' }, T0 - 60_000),
          toolLine('mcp__gitlab__x', { project: 'grupo/otro' }, T0 - 60_000),
          toolLine('mcp__gitlab__x', { project: 'grupo/oculto' }, T0 - 60_000),
          toolLine('mcp__gitlab__x', { project: 'grupo/visible' }, T0 - 60_000)
        ]
      },
      followed: { '/u/centro': [{ clone: '/u/otro', project: 'grupo/otro' }] },
      hidden: { '/u/centro': ['grupo/oculto'] }
    })
    const [g] = await links.groups()
    expect(g!.repos.map((r) => r.ref)).toEqual(['grupo/centro-de-control', 'grupo/otro', 'grupo/visible'])
  })

  it('un seguido cuyo clon ya no resuelve sale como missing', async () => {
    const { links } = make({
      consoles: () => new Map([['c1', '/u/centro']]),
      followed: { '/u/centro': [{ clone: '/u/borrado', project: 'grupo/borrado' }] }
    })
    const [g] = await links.groups()
    expect(g!.repos[1]).toMatchObject({ ref: 'grupo/borrado', origin: 'manual', clone: '/u/borrado', branch: null, missing: true })
  })

  it('una sesión que terminó sigue contando sus referencias durante 12 h', async () => {
    let now = T0
    let live = true
    const { links } = make({
      consoles: () => new Map([['c1', '/u/centro']]),
      sessions: () => (live ? claudeIn('c1') : new Map()),
      transcripts: { [TRANSCRIPT]: [toolLine('mcp__gitlab__x', { project: 'grupo/api-pagos' }, T0 - 60_000)] },
      now: () => now
    })
    await links.groups()
    live = false
    now = T0 + 11 * HOUR
    expect((await links.groups())[0]!.repos.map((r) => r.ref)).toContain('grupo/api-pagos')
    now = T0 + 12 * HOUR + 1
    expect((await links.groups())[0]!.repos.map((r) => r.ref)).not.toContain('grupo/api-pagos')
  })

  it('al cerrar la consola se olvidan sus sesiones', async () => {
    let open = true
    const { links, forgotten } = make({
      consoles: () => (open ? new Map([['c1', '/u/centro']]) : new Map()),
      sessions: () => (open ? claudeIn('c1') : new Map()),
      transcripts: { [TRANSCRIPT]: [toolLine('mcp__gitlab__x', { project: 'grupo/api-pagos' }, T0 - 60_000)] }
    })
    await links.groups()
    open = false
    expect(await links.groups()).toEqual([])
    expect(forgotten).toEqual([TRANSCRIPT])
  })

  it('al cerrar la consola también se olvidan las conversaciones de sus subagentes', async () => {
    const SUB = `${PROJECTS}/-u-centro/${SID}/subagents/agent-a1.jsonl`
    let open = true
    const { links, forgotten } = make({
      consoles: () => (open ? new Map([['c1', '/u/centro']]) : new Map()),
      sessions: () => (open ? claudeIn('c1') : new Map()),
      subagents: { [TRANSCRIPT]: [SUB] }
    })
    await links.groups()
    open = false
    await links.groups()
    expect(forgotten.sort()).toEqual([SUB, TRANSCRIPT].sort())
  })

  it('una ruta local sin remote de gitlab.com no aparece', async () => {
    const { links } = make({
      consoles: () => new Map([['c1', '/u/centro']]),
      sessions: () => claudeIn('c1'),
      transcripts: { [TRANSCRIPT]: [toolLine('Read', { file_path: '/u/vecinos/github/x' }, T0 - 60_000), toolLine('Read', { file_path: '/no/repo/x' }, T0 - 60_000)] }
    })
    const [g] = await links.groups()
    expect(g!.repos.map((r) => r.ref)).toEqual(['grupo/centro-de-control'])
  })

  it('cada grupo junta lo que tocó Claude en cualquiera de sus consolas', async () => {
    const SID2 = '22222222-2222-4222-8222-222222222222'
    const T2 = `${PROJECTS}/-u-centro/${SID2}.jsonl`
    const { links } = make({
      consoles: () => new Map([['c1', '/u/centro'], ['c2', '/u/centro']]),
      sessions: () =>
        new Map([
          ['c1', { sessionId: SID, cwd: '/u/centro' }],
          ['c2', { sessionId: SID2, cwd: '/u/centro' }]
        ]),
      transcripts: {
        [TRANSCRIPT]: [toolLine('mcp__gitlab__x', { project: 'grupo/uno' }, T0 - 60_000)],
        [T2]: [toolLine('mcp__gitlab__x', { project: 'grupo/dos' }, T0 - 30_000)]
      }
    })
    const [g] = await links.groups()
    expect(g!.repos.map((r) => r.ref)).toEqual(['grupo/centro-de-control', 'grupo/dos', 'grupo/uno'])
  })
})

describe('ConsoleLinks.folderOf', () => {
  it('da la raíz del repo de la consola, su carpeta si no hay repo, o null si no existe', async () => {
    const { links } = make({ consoles: () => new Map([['c1', '/u/centro/docs'], ['c2', '/u/suelta']]) })
    expect(await links.folderOf('c1')).toBe('/u/centro')
    expect(await links.folderOf('c2')).toBe('/u/suelta')
    expect(await links.folderOf('c3')).toBeNull()
  })
})

describe('ConsoleLinks: costo de git', () => {
  it('cada ruta que tocó Claude se resuelve una sola vez; después solo se refresca su raíz', async () => {
    const lines = Array.from({ length: 100 }, (_, i) => toolLine('Read', { file_path: `/u/vecinos/api-pagos/src/f${i}.ts` }, T0 - 60_000))
    const { links, resolved } = make({ consoles: () => new Map([['c1', '/u/centro']]), sessions: () => claudeIn('c1'), transcripts: { [TRANSCRIPT]: lines } })
    await links.groups()
    resolved.length = 0
    const [g] = await links.groups()
    expect(g!.repos.map((r) => r.ref)).toEqual(['grupo/centro-de-control', 'grupo/api-pagos'])
    // La carpeta de la consola y la raíz del vecino: nada por cada archivo.
    expect(resolved.sort()).toEqual(['/u/centro', '/u/vecinos/api-pagos'])
  })
})
