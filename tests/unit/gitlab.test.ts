import { describe, expect, it, vi } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import { gitlabOverview, readGitlabToken } from '../../src/main/forge/gitlab'

const TOKEN = 'glpat-SECRETO-123'
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })
const MRS = [
  { iid: 3, title: 'Cambio \u001b[1mgrande', author: { username: 'ana' }, source_branch: 'mi-rama', draft: true, web_url: 'https://gl.example.com/a/b/-/merge_requests/3', updated_at: '2026-11-20T10:00:00Z' },
  { iid: 4, title: 'Ajeno', author: { username: 'bob' }, source_branch: 'otra', web_url: 'https://evil.example/mr/4', updated_at: null }
]

function make(handler: (url: string) => Response | Promise<Response>) {
  const fetchFn = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => handler(String(url)))
  return { fetchFn, d: { fetch: fetchFn as never, apiBase: 'https://gl.example.com/api/v4', token: TOKEN } }
}

describe('gitlabOverview', () => {
  it('pide los MR con el token y un tiempo límite', async () => {
    const { d, fetchFn } = make((u) => (u.includes('/merge_requests') ? json(MRS) : json([])))
    const o = await gitlabOverview(d, 'gl.example.com', 'a/b', 'mi-rama')
    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('https://gl.example.com/api/v4/projects/a%2Fb/merge_requests?state=opened&per_page=30&order_by=updated_at')
    expect((init?.headers as Record<string, string>)['PRIVATE-TOKEN']).toBe(TOKEN)
    for (const c of fetchFn.mock.calls) expect(c[1]?.signal).toBeInstanceOf(AbortSignal)
    for (const c of fetchFn.mock.calls) expect(c[1]?.redirect).toBe('error')
    if (o.status !== 'ok') throw new Error('se esperaba ok')
    expect(o.open).toHaveLength(1)
    expect(o.current).toMatchObject({ number: 3, title: 'Cambio grande', draft: true, author: 'ana' })
  })
  it('trae el pipeline de la rama, los jobs fallidos y los errores de YAML', async () => {
    const { d, fetchFn } = make((u) => {
      if (u.includes('/merge_requests')) return json([])
      if (u.includes('/pipelines?ref=mi-rama&per_page=1')) return json([{ id: 90, status: 'failed', web_url: 'https://gl.example.com/a/b/-/pipelines/90', ref: 'mi-rama', updated_at: '2026-11-20T10:00:00Z' }])
      if (u.includes('/pipelines/90/jobs?scope[]=failed&per_page=50')) return json([{ name: 'lint', stage: 'test', failure_reason: 'script_failure', web_url: 'https://gl.example.com/a/b/-/jobs/1' }])
      if (u.endsWith('/pipelines/90')) return json({ yaml_errors: 'jobs:x config no válida' })
      return json([])
    })
    const o = await gitlabOverview(d, 'gl.example.com', 'a/b', 'mi-rama')
    expect(fetchFn.mock.calls.map((c) => String(c[0]))).toContain('https://gl.example.com/api/v4/projects/a%2Fb/pipelines/90/jobs?scope[]=failed&per_page=50')
    if (o.status !== 'ok') throw new Error('se esperaba ok')
    expect(o.pipeline).toMatchObject({ state: 'failed', yamlErrors: 'jobs:x config no válida' })
    expect(o.pipeline?.failedJobs).toEqual([{ name: 'lint', stage: 'test', reason: 'script_failure', url: 'https://gl.example.com/a/b/-/jobs/1' }])
  })
  it('un 401 da needs-auth', async () => {
    const { d } = make(() => json({ message: '401 Unauthorized' }, 401))
    expect((await gitlabOverview(d, 'gl.example.com', 'a/b', 'x')).status).toBe('needs-auth')
  })
  it('el token nunca aparece en un error, ni aunque el servidor lo devuelva', async () => {
    for (const make1 of [
      () => make(() => new Response(`fallo con ${TOKEN}`, { status: 500 })),
      () => make(() => new Response(`prohibido ${TOKEN}`, { status: 403 })),
      () => make(() => new Response(`no está ${TOKEN}`, { status: 404 })),
      () => make(() => json({ message: TOKEN }, 401)),
      () => make(() => { throw new Error(`fetch falló con ${TOKEN}`) })
    ]) {
      const { d } = make1()
      const o = await gitlabOverview(d, 'gl.example.com', 'a/b', 'x')
      expect(o.status === 'error' || o.status === 'needs-auth').toBe(true)
      expect(JSON.stringify(o)).not.toContain(TOKEN)
    }
  })
  it('una redirección no se sigue y no filtra el token', async () => {
    const { d } = make(() => new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } }))
    const a = await gitlabOverview(d, 'gl.example.com', 'a/b', 'x')
    expect(a.status).toBe('error')
    expect(JSON.stringify(a)).not.toContain(TOKEN)
    const { d: d2 } = make(() => {
      throw new TypeError(`redirect mode is set to error ${TOKEN}`)
    })
    const b = await gitlabOverview(d2, 'gl.example.com', 'a/b', 'x')
    expect(b.status).toBe('error')
    expect(JSON.stringify(b)).not.toContain(TOKEN)
  })
  it('si falla el pipeline de la rama conserva la lista de MR', async () => {
    const { d } = make((u) => (u.includes('/merge_requests') ? json(MRS) : json({}, 500)))
    const o = await gitlabOverview(d, 'gl.example.com', 'a/b', 'mi-rama')
    if (o.status !== 'ok') throw new Error('se esperaba ok')
    expect(o.open).toHaveLength(1)
    expect(o.pipeline).toBeNull()
  })
})

describe('readGitlabToken', () => {
  const res = (o: Partial<RunResult>): RunResult => ({ code: 0, stdout: '', stderr: '', timedOut: false, canceled: false, error: null, ...o })
  it('lee el ítem del Llavero con un tiempo límite', async () => {
    const run = vi.fn(async () => res({ stdout: `${TOKEN}\n` }))
    expect(await readGitlabToken(run as never, '/usr/bin/security', 'gitlab')).toBe(TOKEN)
    expect(run).toHaveBeenCalledWith('/usr/bin/security', ['find-generic-password', '-s', 'termia:gitlab', '-w'], expect.objectContaining({ timeoutMs: 5000 }))
  })
  it('lanza security con el entorno que se le da', async () => {
    const run = vi.fn(async () => res({ stdout: `${TOKEN}\n` }))
    await readGitlabToken(run as never, '/s', 'gitlab', { PATH: '/x' })
    expect(run).toHaveBeenCalledWith('/s', expect.any(Array), expect.objectContaining({ env: { PATH: '/x' } }))
  })
  it('da null si el código no es 0', async () => {
    expect(await readGitlabToken((async () => res({ code: 44 })) as never, '/s', 'gitlab')).toBeNull()
  })
})
