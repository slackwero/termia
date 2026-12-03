import { describe, expect, it } from 'vitest'
import type { GitlabPipeline, GitlabRepoBlock } from '../../src/shared/gitlab'
import { formatGitSummary, shortenHome, gitlabBranchSummary } from '../../src/renderer/src/components/statusBarFormat'
import type { GitInfo } from '../../src/shared/git'

const base: GitInfo = {
  root: '/h/u/r',
  branch: 'main',
  commit: '1234567',
  upstream: 'origin/main',
  ahead: 39,
  behind: 0,
  staged: 1,
  unstaged: 1,
  untracked: 1,
  conflicts: 0,
  operation: null,
  step: null,
  partial: false
}

describe('formatGitSummary', () => {
  it('el ejemplo de la spec', () => {
    expect(formatGitSummary(base)).toMatchObject({
      branch: '⎇ main',
      changes: 3,
      changesTitle: '1 preparado, 1 sin preparar, 1 sin seguimiento',
      aheadBehind: '↑39',
      operation: null,
      conflicts: null
    })
  })
  it('usa el plural donde corresponde', () => {
    expect(formatGitSummary({ ...base, staged: 2, unstaged: 0, untracked: 0 }).changesTitle).toBe('2 preparados')
  })
  it('sin rama remota', () => {
    expect(formatGitSummary({ ...base, upstream: null })).toMatchObject({
      aheadBehind: 'sin rama remota',
      aheadBehindTitle: 'Esta rama no sigue a ninguna rama remota (git push -u la conecta)'
    })
  })
  it('atrás y adelante a la vez', () => {
    expect(formatGitSummary({ ...base, ahead: 2, behind: 5 }).aheadBehind).toBe('↑2 ↓5')
  })
  it('en un commit suelto', () => {
    expect(formatGitSummary({ ...base, branch: null }).branch).toBe('⎇ HEAD 1234567')
  })
  it('en un rebase con el paso', () => {
    expect(formatGitSummary({ ...base, operation: 'rebase', step: { current: 2, total: 5 } }).operation).toBe('REBASE 2/5')
    expect(formatGitSummary({ ...base, operation: 'merge' }).operation).toBe('MERGE')
  })
  it('con conflictos', () => {
    expect(formatGitSummary({ ...base, conflicts: 1 }).conflicts).toBe('⚠ 1 conflicto')
    expect(formatGitSummary({ ...base, conflicts: 3 }).conflicts).toBe('⚠ 3 conflictos')
  })
  it('con estado parcial no dice sin remota y se marca incompleto', () => {
    const r = formatGitSummary({ ...base, staged: 0, unstaged: 0, untracked: 0, upstream: null, partial: true })
    expect(r).toMatchObject({ partial: true, aheadBehind: null, aheadBehindTitle: null })
  })
  it('sin estado parcial partial es falso', () => {
    expect(formatGitSummary(base).partial).toBe(false)
  })
  it('en un commit suelto no dice sin remota', () => {
    expect(formatGitSummary({ ...base, branch: null, upstream: null })).toMatchObject({ aheadBehind: null, aheadBehindTitle: null })
  })
})

describe('shortenHome', () => {
  it('cambia la carpeta personal por ~', () => {
    expect(shortenHome('/h/u/x', '/h/u')).toBe('~/x')
    expect(shortenHome('/h/u', '/h/u')).toBe('~')
  })
  it('no toca rutas ajenas ni carpetas con el mismo prefijo', () => {
    expect(shortenHome('/h/user2/x', '/h/u')).toBe('/h/user2/x')
    expect(shortenHome('/x', '')).toBe('/x')
  })
})

describe('gitlabBranchSummary', () => {
  const pipe = (status: GitlabPipeline['status'], extra: Partial<GitlabPipeline> = {}): GitlabPipeline => ({
    id: 1,
    projectId: 7,
    ref: 'main',
    status,
    url: null,
    updatedAt: null,
    finishedAt: null,
    progress: null,
    failedJobs: [],
    security: null,
    ...extra
  })
  const repo = (extra: Partial<GitlabRepoBlock>): GitlabRepoBlock => ({
    projectPath: 'grupo/api-pagos',
    projectId: 7,
    name: 'api-pagos',
    origin: 'folder',
    clone: '/u/api-pagos',
    branch: 'main',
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
  const NOW = Date.parse('2026-12-03T12:00:00Z')

  it('usa el repo de la carpeta de la consola', () => {
    const groups = [
      { folder: '/u/otra', consoleIds: ['c2'], repos: [repo({ name: 'otro', branchPipeline: pipe('failed') })] },
      {
        folder: '/u/api-pagos',
        consoleIds: ['c1'],
        repos: [repo({ origin: 'claude', name: 'vecino', branchPipeline: pipe('failed') }), repo({ branchPipeline: pipe('success', { finishedAt: '2026-12-03T11:54:00Z' }) })]
      }
    ]
    expect(gitlabBranchSummary(groups, 'c1', NOW)).toEqual({
      glyph: '✓',
      tone: 'ok',
      mr: null,
      title: 'Pipeline de main: pasó hace 6 min',
      project: 'grupo/api-pagos',
      // El clic lleva a este pipeline en la vista.
      reveal: { pipeline: pipe('success', { finishedAt: '2026-12-03T11:54:00Z' }), repo: 'api-pagos', label: 'main' }
    })
  })

  it('es null sin grupo, sin repo de la carpeta o sin pipeline de la rama', () => {
    expect(gitlabBranchSummary([], 'c1', NOW)).toBeNull()
    expect(gitlabBranchSummary([{ folder: '/u', consoleIds: ['c1'], repos: [repo({ origin: 'claude', branchPipeline: pipe('success') })] }], 'c1', NOW)).toBeNull()
    expect(gitlabBranchSummary([{ folder: '/u', consoleIds: ['c1'], repos: [repo({})] }], 'c1', NOW)).toBeNull()
    expect(gitlabBranchSummary([{ folder: '/u', consoleIds: ['c1'], repos: [repo({ branchPipeline: pipe('success') })] }], null, NOW)).toBeNull()
  })

  it('lleva el MR de la rama y el progreso si corre', () => {
    const groups = [{ folder: '/u', consoleIds: ['c1'], repos: [repo({ branchMr: 43, branchPipeline: pipe('running', { progress: { done: 2, total: 5, stage: 'test' } }) })] }]
    expect(gitlabBranchSummary(groups, 'c1', NOW)).toEqual({
      glyph: '⟳',
      tone: 'run',
      mr: '!43',
      title: 'Pipeline de main: corriendo, 2/5 test · MR !43',
      project: 'grupo/api-pagos',
      reveal: { pipeline: pipe('running', { progress: { done: 2, total: 5, stage: 'test' } }), repo: 'api-pagos', label: '!43' }
    })
  })
})
