import { describe, expect, it } from 'vitest'
import { anyActive, findPipeline, groupSummary, locatePipelines, mergeLabel, orderGroups, pipelineShown, progressText, repoSummary, revealTarget, securityLine, statusIcon } from '../../src/renderer/src/components/gitlab/gitlabFormat'
import type { GitlabConsoleGroup, GitlabMrItem, GitlabPipeline, GitlabRepoBlock, MergeState, PipelineStatus } from '../../src/shared/gitlab'

const g = (folder: string, consoleIds: string[]): GitlabConsoleGroup => ({ folder, consoleIds, repos: [] })

describe('orderGroups', () => {
  it('pone primero el de la consola activa y luego por pestañas', () => {
    const groups = [g('/a', ['c3']), g('/b', ['c1']), g('/c', ['c2', 'c4'])]
    const tabs = [
      { kind: 'console' as const, id: 'c1' },
      { kind: 'editor' as const, id: 'e1' },
      { kind: 'console' as const, id: 'c2' },
      { kind: 'console' as const, id: 'c3' },
      { kind: 'console' as const, id: 'c4' }
    ]
    expect(orderGroups(groups, tabs, 'c3').map((x) => x.folder)).toEqual(['/a', '/b', '/c'])
    expect(orderGroups(groups, tabs, 'c4').map((x) => x.folder)).toEqual(['/c', '/b', '/a'])
    expect(orderGroups(groups, tabs, null).map((x) => x.folder)).toEqual(['/b', '/c', '/a'])
  })

  it('un grupo sin pestaña conocida va al final', () => {
    expect(orderGroups([g('/x', ['zz']), g('/b', ['c1'])], [{ kind: 'console', id: 'c1' }], null).map((x) => x.folder)).toEqual(['/b', '/x'])
  })
})

describe('statusIcon', () => {
  it.each<[PipelineStatus, string, string]>([
    ['success', '✓', 'ok'],
    ['failed', '✗', 'fail'],
    ['running', '⟳', 'run'],
    ['pending', '⟳', 'run'],
    ['created', '⟳', 'run'],
    ['preparing', '⟳', 'run'],
    ['waiting_for_resource', '⟳', 'run'],
    ['canceled', '■', 'muted'],
    ['skipped', '»', 'muted'],
    ['manual', '▶', 'muted'],
    ['scheduled', '▶', 'muted'],
    ['unknown', '?', 'muted']
  ])('%s', (s, glyph, tone) => {
    expect(statusIcon(s)).toEqual({ glyph, tone })
  })
})

describe('mergeLabel', () => {
  it.each<[MergeState, string]>([
    ['mergeable', 'listo para merge'],
    ['conflict', 'con conflictos'],
    ['draft', 'borrador'],
    ['approvals', 'faltan aprobaciones'],
    ['discussions', 'discusiones abiertas'],
    ['pipeline-running', 'pipeline en curso'],
    ['pipeline-failed', 'pipeline falló'],
    ['checking', 'revisando'],
    ['other', '']
  ])('%s', (s, label) => {
    expect(mergeLabel(s)).toBe(label)
  })
})

describe('securityLine', () => {
  it('usa singular y plural y omite ceros', () => {
    expect(securityLine({ critical: 1, high: 2, medium: 0, low: 0 })).toBe('1 crítica · 2 altas')
    expect(securityLine({ critical: 2, high: 1, medium: 1, low: 3 })).toBe('2 críticas · 1 alta · 1 media · 3 bajas')
    expect(securityLine({ critical: 0, high: 0, medium: 2, low: 1 })).toBe('2 medias · 1 baja')
    expect(securityLine({ critical: 0, high: 0, medium: 0, low: 0 })).toBeNull()
    // Pasan del tope que se cuenta: lo dice.
    expect(securityLine({ critical: 0, high: 2, medium: 998, low: 0, more: true })).toBe('2 altas · 998 medias · y más')
  })
})

describe('progressText', () => {
  const base: GitlabPipeline = {
    id: 1,
    projectId: 7,
    ref: 'main',
    status: 'running',
    url: null,
    updatedAt: null,
    finishedAt: null,
    progress: { done: 3, total: 5, stage: 'build' },
    failedJobs: [],
    security: null
  }
  const NOW = Date.parse('2026-12-03T12:00:00Z')

  it('sin terminar: jobs hechos de cuántos y la etapa', () => {
    expect(progressText(base, NOW)).toBe('3/5 build')
    expect(progressText({ ...base, progress: { done: 0, total: 2, stage: null } }, NOW)).toBe('0/2')
    expect(progressText({ ...base, status: 'pending', progress: null }, NOW)).toBe('pendiente')
  })

  it('terminado: hace cuánto', () => {
    expect(progressText({ ...base, status: 'success', progress: null, finishedAt: '2026-12-03T11:54:00Z' }, NOW)).toBe('hace 6 min')
    expect(progressText({ ...base, status: 'failed', progress: null, finishedAt: null, updatedAt: '2026-12-03T11:59:30Z' }, NOW)).toBe('hace un momento')
    expect(progressText({ ...base, status: 'canceled', progress: null }, NOW)).toBe('')
  })
})

describe('anyActive', () => {
  const pipe = (status: PipelineStatus): GitlabPipeline => ({ id: 1, projectId: 7, ref: 'm', status, url: null, updatedAt: null, finishedAt: null, progress: null, failedJobs: [], security: null })
  const overview = (status: PipelineStatus) => ({
    status: 'ok' as const,
    user: 'yo',
    via: 'oauth' as const,
    canConnect: true,
    groups: [{ folder: '/u', consoleIds: ['c1'], repos: [{ projectPath: 'g/p', projectId: 7, name: 'p', origin: 'folder' as const, clone: null, branch: null, lastActive: 0, missing: false, deferred: false, error: null, mrs: [], pipelines: [pipe(status)], branchPipeline: null, branchMr: null }] }]
  })

  it('solo cuenta los pipelines que avanzan solos', () => {
    expect(anyActive(overview('running'))).toBe(true)
    expect(anyActive(overview('pending'))).toBe(true)
    expect(anyActive(overview('manual'))).toBe(false)
    expect(anyActive(overview('scheduled'))).toBe(false)
    expect(anyActive(overview('success'))).toBe(false)
    expect(anyActive(null)).toBe(false)
  })
})

describe('pipelineShown', () => {
  const pl = (id: number, projectId = 7) => ({ id, projectId, ref: 'x', status: 'running' as const, url: null, updatedAt: null, finishedAt: null, progress: null, failedJobs: [], security: null })
  const block = {
    projectPath: 'g/p',
    projectId: 7,
    name: 'p',
    origin: 'folder' as const,
    clone: null,
    branch: 'dev',
    lastActive: 0,
    missing: false,
    deferred: false,
    error: null,
    mrs: [{ iid: 5, title: 't', source: 'dev', target: 'main', url: null, state: 'mergeable' as const, pipeline: pl(40) }],
    pipelines: [pl(41)],
    branchPipeline: pl(30),
    branchMr: 5
  }
  const groups = [{ folder: '/u', consoleIds: ['c1'], repos: [block] }]

  it('dice si un pipeline es una fila de la vista: de un MR o de la lista, no el de la barra de estado', () => {
    expect(pipelineShown(groups, 7, 40)).toBe(true)
    expect(pipelineShown(groups, 7, 41)).toBe(true)
    expect(pipelineShown(groups, 7, 30)).toBe(false)
    expect(pipelineShown(groups, 8, 40)).toBe(false)
  })

  it('findPipeline da el estado vigente de un pipeline, también el de la barra de estado', () => {
    expect(findPipeline(groups, 7, 30)).toBe(block.branchPipeline)
    expect(findPipeline(groups, 7, 40)).toBe(block.mrs[0]!.pipeline)
    expect(findPipeline(groups, 7, 99)).toBeNull()
  })
})

describe('resúmenes de lo plegado', () => {
  const pl = (id: number, status: GitlabPipeline['status'], extra: Partial<GitlabPipeline> = {}): GitlabPipeline => ({
    id,
    projectId: 7,
    ref: 'x',
    status,
    url: null,
    updatedAt: null,
    finishedAt: null,
    progress: null,
    failedJobs: [],
    security: null,
    ...extra
  })
  const mrWith = (pipeline: GitlabPipeline | null, iid = 5): GitlabMrItem => ({ iid, title: 't', source: 'dev', target: 'main', url: null, state: 'mergeable', pipeline })
  const repo = (extra: Partial<GitlabRepoBlock>): GitlabRepoBlock => ({
    projectPath: 'g/a',
    projectId: 7,
    name: 'a',
    origin: 'folder',
    clone: null,
    branch: 'dev',
    lastActive: 0,
    missing: false,
    deferred: false,
    error: null,
    mrs: [],
    pipelines: [],
    branchPipeline: null,
    branchMr: null,
    ...extra
  })
  const grp = (repos: GitlabRepoBlock[], folder = '/u/a'): GitlabConsoleGroup => ({ folder, consoleIds: ['c1'], repos })

  it('groupSummary: repos, fallas y los que corren', () => {
    expect(groupSummary(grp([repo({ mrs: [mrWith(pl(40, 'failed'))] }), repo({ pipelines: [pl(41, 'running')] }), repo({})]))).toBe('3 repos · ✗ 1 falló · ⟳ 1 corriendo')
    expect(groupSummary(grp([repo({ pipelines: [pl(1, 'failed'), pl(2, 'failed')] })]))).toBe('1 repo · ✗ 2 fallaron')
    expect(groupSummary(grp([repo({ pipelines: [pl(1, 'success')], branchPipeline: pl(1, 'success') }), repo({})]))).toBe('2 repos · ✓')
    // Un diferido cuenta como repo, pero lo suyo no se mira.
    expect(groupSummary(grp([repo({}), repo({ deferred: true, pipelines: [pl(9, 'failed')] })]))).toBe('2 repos')
  })

  it('groupSummary: ✓ solo si todos pasaron, y solo cuenta lo que se ve al desplegar', () => {
    // Un cancelado o uno que espera un job manual no es «todo pasó».
    expect(groupSummary(grp([repo({ pipelines: [pl(1, 'success'), pl(2, 'manual')] })]))).toBe('1 repo')
    expect(groupSummary(grp([repo({ pipelines: [pl(1, 'canceled')] })]))).toBe('1 repo')
    // El pipeline de la rama de un MR no es una fila: no cuenta.
    expect(groupSummary(grp([repo({ mrs: [mrWith(pl(40, 'running'))], branchPipeline: pl(30, 'failed') })]))).toBe('1 repo · ⟳ 1 corriendo')
  })

  it('repoSummary: sus MRs, sus pipelines y la seguridad en una línea', () => {
    const sec = { critical: 0, high: 0, medium: 1, low: 0 }
    const four = [pl(1, 'success'), pl(2, 'success'), pl(3, 'success'), pl(4, 'success')]
    expect(repoSummary(repo({ mrs: [mrWith(pl(40, 'success', { security: sec }), 43)], pipelines: four }))).toBe('✓ !43 · 4 pipelines · 1 media')
    expect(repoSummary(repo({ pipelines: [pl(1, 'failed')] }))).toBe('1 pipeline · ✗ 1 falló')
    expect(repoSummary(repo({ pipelines: [pl(1, 'running'), pl(2, 'success')] }))).toBe('2 pipelines · ⟳ 1 corriendo')
    expect(repoSummary(repo({ mrs: [mrWith(null, 7)] }))).toBe('!7')
    expect(repoSummary(repo({}))).toBe('Nada en movimiento')
    expect(repoSummary(repo({ missing: true }))).toBe('No se encontró el clon')
    expect(repoSummary(repo({ error: 'No se pudo leer este proyecto' }))).toBe('No se pudo leer este proyecto')
  })

  it('locatePipelines da cada carpeta y repo donde el pipeline es fila, y nada para el de la barra de estado o un diferido', () => {
    const groups = [
      grp([repo({ mrs: [mrWith(pl(40, 'running'))], branchPipeline: pl(30, 'success') })]),
      grp([repo({ projectPath: 'g/b', deferred: true, pipelines: [pl(50, 'running')] })], '/u/b'),
      // El mismo repo en otra carpeta (lo tocó Claude desde otra consola).
      grp([repo({ mrs: [mrWith(pl(40, 'running'))] })], '/u/c')
    ]
    expect(locatePipelines(groups, 7, 40)).toEqual([
      { folder: '/u/a', projectPath: 'g/a' },
      { folder: '/u/c', projectPath: 'g/a' }
    ])
    expect(locatePipelines(groups, 7, 30)).toEqual([])
    expect(locatePipelines(groups, 7, 50)).toEqual([])
    expect(locatePipelines(groups, 8, 40)).toEqual([])
  })

  it('revealTarget: si ya se ve en algún lugar no abre nada; si no, prefiere un grupo abierto y si no, el primero', () => {
    const a = { folder: '/u/a', projectPath: 'g/x' }
    const b = { folder: '/u/b', projectPath: 'g/x' }
    expect(revealTarget([b, a], (f) => f === '/u/a', () => true)).toBeNull()
    expect(revealTarget([b, a], (f) => f === '/u/a', (f) => f !== '/u/a')).toEqual(a)
    expect(revealTarget([b, a], () => false, () => true)).toEqual(b)
    expect(revealTarget([], () => true, () => true)).toBeNull()
  })
})
