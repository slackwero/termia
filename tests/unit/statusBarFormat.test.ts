import { describe, expect, it } from 'vitest'
import { formatGitSummary, shortenHome } from '../../src/renderer/src/components/statusBarFormat'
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
