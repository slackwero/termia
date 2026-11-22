import { describe, expect, it, vi } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import { githubOverview } from '../../src/main/forge/github'

const res = (o: Partial<RunResult> = {}): RunResult => ({ code: 0, stdout: '', stderr: '', timedOut: false, canceled: false, error: null, ...o })
const PRS = [
  {
    number: 7,
    title: 'Arreglo \u001b[31mrojo\u001b[0m',
    headRefName: 'mi-rama',
    author: { login: 'ana' },
    isDraft: false,
    url: 'https://github.com/a/b/pull/7',
    updatedAt: '2026-11-20T10:00:00Z',
    reviewDecision: 'APPROVED',
    statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'FAILURE' }]
  },
  { number: 8, title: 'Otro', headRefName: 'x', author: null, isDraft: true, url: 'http://evil.example/pull/8', updatedAt: null, reviewDecision: '', statusCheckRollup: [] },
  { number: 10, title: 'Credenciales', headRefName: 'z', author: null, isDraft: false, url: 'https://u:p@github.com/a/b/pull/10', updatedAt: null, reviewDecision: '', statusCheckRollup: [] },
  { number: 9, title: 'Otro host', headRefName: 'y', author: null, isDraft: false, url: 'https://evil.example/pull/9', updatedAt: null, reviewDecision: '', statusCheckRollup: [] }
]
const RUN = [{ databaseId: 55, status: 'completed', conclusion: 'failure', url: 'https://github.com/a/b/actions/runs/55', headBranch: 'mi-rama', updatedAt: '2026-11-20T10:05:00Z' }]
const VIEW = {
  jobs: [
    { name: 'build', conclusion: 'success', steps: [] },
    { name: 'test', conclusion: 'failure', url: 'https://github.com/a/b/actions/runs/55/job/1', steps: [{ name: 'Setup', conclusion: 'success' }, { name: 'Run tests', conclusion: 'failure' }] }
  ]
}

function make(over: Partial<Record<'pr' | 'list' | 'view', RunResult>> = {}) {
  const run = vi.fn(async (_f: string, args: string[]): Promise<RunResult> => {
    if (args[0] === 'pr') return over.pr ?? res({ stdout: JSON.stringify(PRS) })
    if (args[0] === 'run' && args[1] === 'list') return over.list ?? res({ stdout: JSON.stringify(RUN) })
    return over.view ?? res({ stdout: JSON.stringify(VIEW) })
  })
  return { run, d: { run: run as never, ghBin: '/x/gh', env: { PATH: '/bin' } } }
}

describe('githubOverview', () => {
  it('pide los PR con los campos acordados y arma la vista', async () => {
    const { d, run } = make()
    const o = await githubOverview(d, 'a/b', 'mi-rama')
    expect(run).toHaveBeenCalledWith(
      '/x/gh',
      ['pr', 'list', '--repo', 'a/b', '--state', 'open', '--limit', '30', '--json', 'number,title,headRefName,author,isDraft,url,updatedAt,reviewDecision,statusCheckRollup'],
      expect.objectContaining({ timeoutMs: expect.any(Number) })
    )
    if (o.status !== 'ok') throw new Error('se esperaba ok')
    expect(o.open).toHaveLength(1)
    expect(o.current).toMatchObject({ number: 7, title: 'Arreglo rojo', author: 'ana', approved: true, pipeline: 'failed' })
    expect(o.host).toBe('github.com')
  })
  it('trae el pipeline de la rama y los jobs fallidos con su primer step fallido', async () => {
    const { d, run } = make()
    const o = await githubOverview(d, 'a/b', 'mi-rama')
    expect(run).toHaveBeenCalledWith('/x/gh', ['run', 'list', '--repo', 'a/b', '--branch', 'mi-rama', '--limit', '1', '--json', 'databaseId,status,conclusion,url,headBranch,updatedAt'], expect.anything())
    expect(run).toHaveBeenCalledWith('/x/gh', ['run', 'view', '55', '--repo', 'a/b', '--json', 'jobs'], expect.anything())
    if (o.status !== 'ok') throw new Error('se esperaba ok')
    expect(o.pipeline).toMatchObject({ state: 'failed', ref: 'mi-rama' })
    expect(o.pipeline?.failedJobs).toEqual([{ name: 'test', stage: null, reason: 'Run tests', url: 'https://github.com/a/b/actions/runs/55/job/1' }])
  })
  it('sin rama no pide el pipeline', async () => {
    const { d, run } = make()
    const o = await githubOverview(d, 'a/b', null)
    expect(run).toHaveBeenCalledTimes(1)
    if (o.status !== 'ok') throw new Error('se esperaba ok')
    expect(o.pipeline).toBeNull()
    expect(o.current).toBeNull()
  })
  it('si gh no existe pide instalarlo', async () => {
    const { d } = make({ pr: res({ code: null, error: 'spawn gh ENOENT' }) })
    expect(await githubOverview(d, 'a/b', 'x')).toEqual({ status: 'needs-auth', kind: 'github', message: 'Instala gh y corre gh auth login para ver los PR' })
  })
  it('si gh no tiene sesión da needs-auth', async () => {
    const { d } = make({ pr: res({ code: 1, stderr: 'You are not logged into any GitHub hosts' }) })
    expect((await githubOverview(d, 'a/b', 'x')).status).toBe('needs-auth')
  })
  it('otro fallo de gh sale como error con el texto limpio', async () => {
    const { d } = make({ pr: res({ code: 1, stderr: 'boom \u001b[31mx' }) })
    expect(await githubOverview(d, 'a/b', 'x')).toEqual({ status: 'error', kind: 'github', message: 'boom x' })
  })
})
