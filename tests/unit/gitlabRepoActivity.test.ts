import { describe, expect, it, vi } from 'vitest'
import type { ApiDeps } from '../../src/main/gitlab/api'
import { GitlabAuthError } from '../../src/main/gitlab/api'
import type { LinkedRepo } from '../../src/main/gitlab/ConsoleLinks'
import { RepoActivity } from '../../src/main/gitlab/RepoActivity'

const T0 = Date.parse('2026-12-03T12:00:00.000Z')
const HOUR = 60 * 60_000
const iso = (ms: number): string => new Date(ms).toISOString()
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

const PROJECT = { id: 7, path: 'grupo/api-pagos', name: 'api-pagos' }
const REPO: LinkedRepo = { ref: 'grupo/api-pagos', origin: 'folder', clone: '/u/api-pagos', branch: 'dev', lastActive: T0, missing: false }

interface World {
  open: unknown[]
  merged: unknown[]
  mine: unknown[]
  byRef: Record<string, unknown[]>
  mrPipes: Record<number, unknown[]>
  pipes: Record<number, unknown>
  jobs: Record<number, unknown[]>
  bridges?: Record<number, unknown[]>
  findings: Record<number, unknown[] | null>
  status?: number
  graphqlStatus?: number
}

const pipe = (id: number, status: string, ref: string, extra: Record<string, unknown> = {}) => ({
  id,
  iid: id + 1000,
  project_id: 7,
  ref,
  status,
  web_url: `https://gitlab.com/grupo/api-pagos/-/pipelines/${id}`,
  updated_at: iso(T0 - 60_000),
  ...extra
})
const mr = (iid: number, extra: Record<string, unknown> = {}) => ({
  iid,
  title: `MR ${iid}`,
  source_branch: `rama-${iid}`,
  target_branch: 'master',
  web_url: `https://gitlab.com/grupo/api-pagos/-/merge_requests/${iid}`,
  detailed_merge_status: 'mergeable',
  author: { username: 'yo' },
  assignees: [],
  source_project_id: 7,
  ...extra
})

function world(w: Partial<World> = {}) {
  const state: World = { open: [], merged: [], mine: [], byRef: {}, mrPipes: {}, pipes: {}, jobs: {}, findings: {}, ...w }
  const calls: string[] = []
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url))
    calls.push(u.pathname + u.search)
    if (state.status) return json({}, state.status)
    const p = u.pathname.replace('/api/v4', '')
    if (u.pathname === '/api/graphql') {
      if (state.graphqlStatus) return json({}, state.graphqlStatus)
      const vars = (JSON.parse(String(init?.body)) as { variables: { iid: string; after: string | null } }).variables
      const all = state.findings[Number(vars.iid)]
      if (all === null || all === undefined) return json({ data: { project: { pipeline: null } } })
      // De a 100, como GitLab; el cursor es la posición.
      const from = Number(vars.after ?? 0)
      const nodes = all.slice(from, from + 100)
      const pageInfo = { hasNextPage: from + 100 < all.length, endCursor: String(from + 100) }
      return json({ data: { project: { pipeline: { securityReportFindings: { nodes, pageInfo } } } } })
    }
    if (p === '/projects/7/merge_requests') {
      if (u.searchParams.get('state') === 'merged') return json(state.merged)
      // Como GitLab: aplica los filtros y corta en per_page.
      const q = u.searchParams
      const users = (m: unknown, k: 'author' | 'assignees'): string[] => {
        const v = (m as Record<string, unknown>)[k]
        return (Array.isArray(v) ? v : [v]).map((x) => (x as { username?: string } | undefined)?.username ?? '')
      }
      const list = (state.open as Array<Record<string, unknown>>).filter(
        (m) =>
          (!q.get('author_username') || users(m, 'author').includes(q.get('author_username')!)) &&
          (!q.get('assignee_username') || users(m, 'assignees').includes(q.get('assignee_username')!)) &&
          (!q.get('source_branch') || m.source_branch === q.get('source_branch'))
      )
      return json(list.slice(0, Number(q.get('per_page') ?? 20)))
    }
    let m = /^\/projects\/7\/merge_requests\/(\d+)\/pipelines$/.exec(p)
    if (m) return json(state.mrPipes[Number(m[1])] ?? [])
    if (p === '/projects/7/pipelines') {
      if (u.searchParams.get('username')) return json(state.mine)
      return json(state.byRef[u.searchParams.get('ref') ?? ''] ?? [])
    }
    m = /^\/projects\/7\/pipelines\/(\d+)\/jobs$/.exec(p)
    if (m) return json(state.jobs[Number(m[1])] ?? [])
    m = /^\/projects\/7\/pipelines\/(\d+)\/bridges$/.exec(p)
    if (m) return json(state.bridges?.[Number(m[1])] ?? [])
    m = /^\/projects\/7\/pipelines\/(\d+)$/.exec(p)
    if (m) return json(state.pipes[Number(m[1])] ?? {}, state.pipes[Number(m[1])] ? 200 : 404)
    return json({}, 404)
  })
  const api: ApiDeps = { fetch: fetchFn as never, apiBase: 'https://gitlab.com/api/v4', auth: { kind: 'oauth', token: 'acceso-prueba-0123456789' } }
  return { state, calls, api }
}

describe('RepoActivity', () => {
  it('muestra los MRs propios y asignados, y el de la rama del clon aunque sea de otro', async () => {
    const { api } = world({
      open: [
        mr(1),
        mr(2, { author: { username: 'otra' }, assignees: [{ username: 'yo' }] }),
        mr(3, { author: { username: 'otra' } }),
        mr(4, { author: { username: 'otra' }, source_branch: 'dev' })
      ]
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.mrs.map((m) => m.iid)).toEqual([1, 2, 4])
    expect(block.branchMr).toBe(4)
    expect(block).toMatchObject({ projectPath: 'grupo/api-pagos', projectId: 7, name: 'api-pagos', origin: 'folder', clone: '/u/api-pagos', branch: 'dev', error: null, deferred: false, missing: false })
  })

  it('un MR propio aparece aunque el proyecto tenga muchos MRs abiertos de otros', async () => {
    const others = Array.from({ length: 60 }, (_, i) => mr(100 + i, { author: { username: 'otra' } }))
    const { api } = world({ open: [...others, mr(1), mr(2, { author: { username: 'otra' }, assignees: [{ username: 'yo' }] }), mr(3, { author: { username: 'otra' }, source_branch: 'dev' })] })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.mrs.map((m) => m.iid).sort()).toEqual([1, 2, 3])
    expect(block.branchMr).toBe(3)
  })

  it('cada MR lleva su pipeline y su estado', async () => {
    const { api } = world({ open: [mr(1, { detailed_merge_status: 'not_approved' })], mrPipes: { 1: [pipe(50, 'success', 'refs/merge-requests/1/head')] } })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.mrs[0]).toMatchObject({ iid: 1, state: 'approvals', pipeline: { id: 50, status: 'success' } })
  })

  it('no repite un pipeline de MR en la lista de pipelines', async () => {
    const { api } = world({
      open: [mr(1)],
      mrPipes: { 1: [pipe(50, 'success', 'refs/merge-requests/1/head')] },
      mine: [pipe(50, 'success', 'refs/merge-requests/1/head'), pipe(60, 'success', 'dev')]
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.pipelines.map((p) => p.id)).toEqual([60])
  })

  it('deja solo el pipeline más reciente de cada rama', async () => {
    const { api } = world({
      mine: [pipe(61, 'success', 'dev', { updated_at: iso(T0 - 10_000) }), pipe(60, 'failed', 'dev', { updated_at: iso(T0 - 20_000) }), pipe(70, 'success', 'master')]
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.pipelines.map((p) => p.id).sort()).toEqual([61, 70])
  })

  it('suma el pipeline de la rama destino de un MR aceptado hace menos de 24 h', async () => {
    const { api, calls } = world({
      merged: [mr(9, { target_branch: 'master', merged_at: iso(T0 - HOUR) }), mr(8, { target_branch: 'viejo', merged_at: iso(T0 - 30 * HOUR) })],
      byRef: { master: [pipe(80, 'running', 'master')], viejo: [pipe(81, 'success', 'viejo')] },
      jobs: { 80: [] }
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.pipelines.map((p) => p.id)).toEqual([80])
    expect(calls.some((c) => c.includes('ref=viejo'))).toBe(false)
  })

  it('sin nada, muestra el último pipeline de la rama del clon', async () => {
    const { api } = world({ byRef: { dev: [pipe(90, 'success', 'dev')] } })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.pipelines.map((p) => p.id)).toEqual([90])
    expect(block.branchPipeline?.id).toBe(90)
  })

  it('pide jobs solo de pipelines sin terminar o fallidos, con progreso y jobs fallidos', async () => {
    const { api, calls } = world({
      mine: [pipe(1, 'running', 'a'), pipe(2, 'failed', 'b'), pipe(3, 'success', 'c')],
      jobs: {
        1: [
          { id: 13, name: 'deploy', stage: 'deploy', status: 'created' },
          { id: 12, name: 'test', stage: 'test', status: 'running' },
          { id: 11, name: 'build', stage: 'build', status: 'success' }
        ],
        2: [
          { id: 22, name: 'test-unit', stage: 'test', status: 'failed', web_url: 'https://gitlab.com/g/p/-/jobs/22' },
          { id: 21, name: 'build', stage: 'build', status: 'success' }
        ]
      }
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    const byId = new Map(block.pipelines.map((p) => [p.id, p]))
    expect(byId.get(1)!.progress).toEqual({ done: 1, total: 3, stage: 'test' })
    expect(byId.get(2)!.failedJobs.map((j) => j.name)).toEqual(['test-unit'])
    expect(byId.get(3)!.progress).toBeNull()
    expect(calls.some((c) => c.includes('/pipelines/3/jobs'))).toBe(false)
  })

  it('cuenta los hallazgos de seguridad de los pipelines terminados', async () => {
    const { api } = world({
      mine: [pipe(3, 'success', 'c')],
      findings: { 1003: [{ title: 'a', severity: 'CRITICAL' }, { title: 'b', severity: 'HIGH' }, { title: 'c', severity: 'HIGH' }, { title: 'd', severity: 'INFO' }] }
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.pipelines[0]!.security).toEqual({ critical: 1, high: 2, medium: 0, low: 0 })
  })

  it('cuenta los hallazgos de todas las páginas, y marca si pasan del tope', async () => {
    const many = (n: number, severity: string) => Array.from({ length: n }, (_, i) => ({ title: `h${i}`, severity }))
    const { api } = world({
      mine: [pipe(3, 'success', 'c'), pipe(4, 'success', 'd')],
      findings: { 1003: [...many(150, 'HIGH'), ...many(80, 'LOW')], 1004: many(1050, 'MEDIUM') }
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    const byRef = Object.fromEntries(block.pipelines.map((p) => [p.ref, p.security]))
    expect(byRef.c).toEqual({ critical: 0, high: 150, medium: 0, low: 80 })
    expect(byRef.d).toEqual({ critical: 0, high: 0, medium: 1000, low: 0, more: true })
  })

  it('sin hallazgos o sin acceso a ellos, security es null', async () => {
    const { api } = world({ mine: [pipe(3, 'success', 'c'), pipe(4, 'success', 'd')], findings: { 1003: [], 1004: null } })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.pipelines.map((p) => p.security)).toEqual([null, null])
  })

  it('un 404 deja error en ese repo y no lanza', async () => {
    const { api } = world({ status: 404 })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.error).toBe('No se pudo leer este proyecto')
    expect(block.mrs).toEqual([])
    expect(block.pipelines).toEqual([])
  })

  it('un 401 se relanza', async () => {
    const { api } = world({ status: 401 })
    await expect(new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)).rejects.toBeInstanceOf(GitlabAuthError)
  })

  it('reusa los datos lentos 45 s y repide un pipeline corriendo pasados 12 s', async () => {
    let now = T0
    const { api, calls, state } = world({ mine: [pipe(1, 'running', 'a')], pipes: { 1: pipe(1, 'success', 'a') }, jobs: { 1: [] } })
    const activity = new RepoActivity({ now: () => now })
    await activity.load(api, 'yo', REPO, PROJECT)
    const lists = (): number => calls.filter((c) => c.startsWith('/api/v4/projects/7/merge_requests?state=opened&author_username=')).length
    expect(lists()).toBe(1)
    now += 5_000
    let block = await activity.load(api, 'yo', REPO, PROJECT)
    expect(lists()).toBe(1)
    expect(calls.filter((c) => c === '/api/v4/projects/7/pipelines/1')).toHaveLength(0)
    expect(block.pipelines[0]!.status).toBe('running')
    now += 8_000
    block = await activity.load(api, 'yo', REPO, PROJECT)
    expect(calls.filter((c) => c === '/api/v4/projects/7/pipelines/1')).toHaveLength(1)
    expect(block.pipelines[0]!.status).toBe('success')
    state.mine = []
    now += 33_000
    await activity.load(api, 'yo', REPO, PROJECT)
    expect(lists()).toBe(2)
  })

  it('con fresh (Actualizar) no reusa los datos lentos ni espera 12 s', async () => {
    const now = T0
    const { api, calls } = world({ mine: [pipe(1, 'running', 'a')], pipes: { 1: pipe(1, 'failed', 'a') }, jobs: { 1: [] } })
    const activity = new RepoActivity({ now: () => now })
    await activity.load(api, 'yo', REPO, PROJECT)
    const block = await activity.load(api, 'yo', REPO, PROJECT, { fresh: true })
    expect(calls.filter((c) => c.startsWith('/api/v4/projects/7/merge_requests?state=opened&author_username='))).toHaveLength(2)
    expect(block.pipelines[0]!.status).toBe('running')
    // La lista fresca todavía dice «running»: el pipeline se vuelve a pedir igual.
    expect(calls.filter((c) => c === '/api/v4/projects/7/pipelines/1')).toHaveLength(0)
  })

  it('un pipeline reintentado vuelve a correr aunque se haya visto fallar', async () => {
    let now = T0
    const { api, state } = world({
      mine: [pipe(1, 'failed', 'a', { updated_at: iso(T0 - 60_000) })],
      jobs: { 1: [{ id: 9, name: 'test', stage: 'test', status: 'failed' }] }
    })
    const activity = new RepoActivity({ now: () => now })
    expect((await activity.load(api, 'yo', REPO, PROJECT)).pipelines[0]!.status).toBe('failed')
    state.mine = [pipe(1, 'running', 'a', { updated_at: iso(T0 + 1000) })]
    state.jobs[1] = [{ id: 10, name: 'test', stage: 'test', status: 'running' }]
    now += 1000
    const block = await activity.load(api, 'yo', REPO, PROJECT, { fresh: true })
    expect(block.pipelines[0]).toMatchObject({ status: 'running', failedJobs: [], progress: { done: 0, total: 1, stage: 'test' } })
  })

  it('una lista vieja no pisa un estado más nuevo', async () => {
    let now = T0
    const { api, state } = world({ mine: [pipe(1, 'running', 'a', { updated_at: iso(T0 - 60_000) })], pipes: { 1: pipe(1, 'success', 'a', { updated_at: iso(T0) }) }, jobs: { 1: [] } })
    const activity = new RepoActivity({ now: () => now })
    await activity.load(api, 'yo', REPO, PROJECT)
    now += 13_000
    expect((await activity.load(api, 'yo', REPO, PROJECT)).pipelines[0]!.status).toBe('success')
    // La lista lenta sigue diciendo «running» con una hora anterior: no vuelve atrás.
    state.mine = [pipe(1, 'running', 'a', { updated_at: iso(T0 - 60_000) })]
    now += 50_000
    expect((await activity.load(api, 'yo', REPO, PROJECT)).pipelines[0]!.status).toBe('success')
  })

  it('no muestra pipelines viejos de la rama de un MR', async () => {
    const { api } = world({
      open: [mr(1, { source_branch: 'feat-x' })],
      mrPipes: { 1: [pipe(102, 'success', 'feat-x')] },
      mine: [pipe(101, 'failed', 'feat-x'), pipe(102, 'success', 'feat-x'), pipe(99, 'success', 'refs/merge-requests/1/head'), pipe(70, 'success', 'master')],
      jobs: { 101: [] }
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.pipelines.map((p) => p.id)).toEqual([70])
  })

  it('un pipeline en manual no se repide cada 12 s', async () => {
    let now = T0
    const { api, calls } = world({
      mine: [pipe(1, 'manual', 'a')],
      pipes: { 1: pipe(1, 'manual', 'a') },
      jobs: { 1: [{ id: 1, name: 'deploy', stage: 'deploy', status: 'manual' }] }
    })
    const activity = new RepoActivity({ now: () => now })
    await activity.load(api, 'yo', REPO, PROJECT)
    now += 20_000
    await activity.load(api, 'yo', REPO, PROJECT)
    expect(calls.filter((c) => c === '/api/v4/projects/7/pipelines/1')).toHaveLength(0)
    expect(calls.filter((c) => c.startsWith('/api/v4/projects/7/pipelines/1/jobs'))).toHaveLength(1)
  })

  it('un pipeline que falla por un hijo muestra el bridge que falló', async () => {
    const { api } = world({
      mine: [pipe(2, 'failed', 'b')],
      jobs: { 2: [{ id: 21, name: 'build', stage: 'build', status: 'success' }] },
      bridges: { 2: [{ id: 25, name: 'desplegar', stage: 'deploy', status: 'failed', downstream_pipeline: { id: 900, project_id: 8, status: 'failed' } }] }
    })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.pipelines[0]!.failedJobs).toEqual([{ id: 25, name: 'desplegar', stage: 'deploy', status: 'failed', url: null, kind: 'bridge' }])
  })

  it('vuelve a pedir los hallazgos de un pipeline recién terminado que aún no los tiene', async () => {
    let now = T0
    const { api, state } = world({ mine: [pipe(3, 'success', 'c', { finished_at: iso(T0 - 60_000) })], findings: { 1003: [] } })
    const activity = new RepoActivity({ now: () => now })
    expect((await activity.load(api, 'yo', REPO, PROJECT)).pipelines[0]!.security).toBeNull()
    state.findings[1003] = [{ title: 'x', severity: 'HIGH' }]
    now += 61_000
    expect((await activity.load(api, 'yo', REPO, PROJECT, { fresh: true })).pipelines[0]!.security).toEqual({ critical: 0, high: 1, medium: 0, low: 0 })
  })

  it('un error pasajero en los hallazgos de un pipeline viejo se vuelve a pedir pasado un minuto', async () => {
    let now = T0
    const { api, state, calls } = world({ mine: [pipe(3, 'success', 'c', { finished_at: iso(T0 - 2 * HOUR) })], findings: {} })
    const activity = new RepoActivity({ now: () => now })
    const graphqlCalls = (): number => calls.filter((c) => c === '/api/graphql').length
    state.graphqlStatus = 502
    expect((await activity.load(api, 'yo', REPO, PROJECT)).pipelines[0]!.security).toBeNull()
    expect(graphqlCalls()).toBe(1)
    state.graphqlStatus = undefined
    state.findings[1003] = [{ title: 'x', severity: 'HIGH' }]
    now += 61_000
    expect((await activity.load(api, 'yo', REPO, PROJECT)).pipelines[0]!.security).toEqual({ critical: 0, high: 1, medium: 0, low: 0 })
  })

  it('un MR de un fork con el mismo nombre de rama no cuenta como el de la rama del clon', async () => {
    const { api } = world({ open: [mr(8, { author: { username: 'otra' }, source_branch: 'dev', source_project_id: 99 })] })
    const block = await new RepoActivity({ now: () => T0 }).load(api, 'yo', REPO, PROJECT)
    expect(block.mrs).toEqual([])
    expect(block.branchMr).toBeNull()
  })

  it('dos cargas a la vez del mismo repo y rama comparten las consultas', async () => {
    const { api, calls } = world({ open: [mr(1)] })
    const activity = new RepoActivity({ now: () => T0 })
    await Promise.all([activity.load(api, 'yo', REPO, PROJECT), activity.load(api, 'yo', { ...REPO, origin: 'claude' }, PROJECT)])
    expect(calls.filter((c) => c.startsWith('/api/v4/projects/7/merge_requests?state=opened&author_username='))).toHaveLength(1)
  })

  it('un pipeline viejo sin hallazgos no se vuelve a consultar', async () => {
    let now = T0
    const { api, calls } = world({ mine: [pipe(3, 'success', 'c', { finished_at: iso(T0 - 2 * HOUR) })], findings: { 1003: [] } })
    const activity = new RepoActivity({ now: () => now })
    await activity.load(api, 'yo', REPO, PROJECT)
    now += 61_000
    await activity.load(api, 'yo', REPO, PROJECT, { fresh: true })
    expect(calls.filter((c) => c === '/api/graphql')).toHaveLength(1)
  })
})

