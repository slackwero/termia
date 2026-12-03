import { describe, expect, it, vi } from 'vitest'
import {
  fetchBridges,
  fetchFindings,
  fetchJob,
  fetchJobLogTail,
  fetchJobs,
  fetchMergedMrs,
  fetchMrPipeline,
  fetchOpenMrs,
  fetchPipelines,
  fetchProject,
  fetchUser,
  getText,
  GitlabApiError,
  GitlabAuthError,
  graphql,
  mergeStateOf,
  statusOf
} from '../../src/main/gitlab/api'

const TOKEN = 'glpat-prueba-1234567890abcdef'
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

function make(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => handler(String(url), init))
  return { fetchFn, d: { fetch: fetchFn as never, apiBase: 'https://gitlab.com/api/v4', auth: { kind: 'pat' as const, token: TOKEN } } }
}

const RAW_MRS = [
  {
    iid: 15,
    title: 'Actualizar \u001b[1mpolíticas',
    source_branch: 'intg',
    target_branch: 'master',
    web_url: 'https://gitlab.com/grupo/proyecto/-/merge_requests/15',
    detailed_merge_status: 'mergeable',
    author: { username: 'prueba' },
    assignees: [{ username: 'otra' }],
    updated_at: '2026-11-20T10:00:00Z'
  },
  { iid: 2, title: 'Ajeno', source_branch: 'x', target_branch: 'main', web_url: 'https://evil.example/mr/2' },
  { title: 'Sin iid', source_branch: 'y', target_branch: 'main' }
]

describe('fetchOpenMrs', () => {
  it('pide los MRs abiertos del proyecto con el token, sin redirecciones y con tiempo límite', async () => {
    const { d, fetchFn } = make(() => json(RAW_MRS))
    const mrs = await fetchOpenMrs(d, 7, { author: 'prueba' })
    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('https://gitlab.com/api/v4/projects/7/merge_requests?state=opened&author_username=prueba&order_by=updated_at&per_page=50')
    expect((init?.headers as Record<string, string>)['PRIVATE-TOKEN']).toBe(TOKEN)
    expect(init?.redirect).toBe('error')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(mrs).toEqual([
      {
        iid: 15,
        title: 'Actualizar políticas',
        source: 'intg',
        target: 'master',
        url: 'https://gitlab.com/grupo/proyecto/-/merge_requests/15',
        state: 'mergeable',
        author: 'prueba',
        assignees: ['otra'],
        mergedAt: null,
        updatedAt: '2026-11-20T10:00:00Z'
      },
      { iid: 2, title: 'Ajeno', source: 'x', target: 'main', url: null, state: 'other', author: null, assignees: [], mergedAt: null, updatedAt: null }
    ])
  })

  it('filtra por asignado o por rama de origen, sin mezclar filtros', async () => {
    const { d, fetchFn } = make(() => json([]))
    await fetchOpenMrs(d, 7, { assignee: 'prueba' })
    await fetchOpenMrs(d, 7, { sourceBranch: 'feature/pago #2' })
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/projects/7/merge_requests?state=opened&assignee_username=prueba&order_by=updated_at&per_page=50')
    expect(fetchFn.mock.calls[1]![0]).toBe(
      'https://gitlab.com/api/v4/projects/7/merge_requests?state=opened&source_branch=feature%2Fpago+%232&order_by=updated_at&per_page=50'
    )
  })

  it('401 es un error de autenticación y los demás tienen mensajes fijos', async () => {
    await expect(fetchOpenMrs(make(() => json({ message: 'token glpat-x' }, 401)).d, 1, { author: 'x' })).rejects.toBeInstanceOf(GitlabAuthError)
    const e500 = await fetchOpenMrs(make(() => json({ message: 'glpat-filtrado' }, 500)).d, 1, { author: 'x' }).catch((e: unknown) => e)
    expect(e500).toBeInstanceOf(GitlabApiError)
    expect((e500 as Error).message).toBe('GitLab respondió con el código 500')
    const net = await fetchOpenMrs(make(() => Promise.reject(new TypeError('fetch failed'))).d, 1, { author: 'x' }).catch((e: unknown) => e)
    expect((net as Error).message).toBe('No se pudo conectar con GitLab')
  })
})

describe('fetchMergedMrs y pipelines', () => {
  it('fetchMergedMrs filtra por autor y fecha', async () => {
    const { d, fetchFn } = make(() => json([{ ...RAW_MRS[0], merged_at: '2026-12-03T10:00:00Z' }]))
    const mrs = await fetchMergedMrs(d, 7, 'yo', '2026-12-02T10:00:00.000Z')
    expect(fetchFn.mock.calls[0]![0]).toBe(
      'https://gitlab.com/api/v4/projects/7/merge_requests?state=merged&author_username=yo&updated_after=2026-12-02T10%3A00%3A00.000Z&order_by=updated_at&per_page=20'
    )
    expect(mrs[0]!.mergedAt).toBe('2026-12-03T10:00:00Z')
  })

  it('fetchPipelines arma la consulta y limpia cada pipeline', async () => {
    const { d, fetchFn } = make(() =>
      json([
        { id: 812, iid: 40, project_id: 7, ref: 'master', status: 'running', web_url: 'https://gitlab.com/g/p/-/pipelines/812', updated_at: '2026-12-03T10:00:00Z' },
        { id: 'x', ref: 'a', status: 'success' }
      ])
    )
    const ps = await fetchPipelines(d, 7, { username: 'yo', updatedAfter: '2026-12-02T10:00:00.000Z', perPage: 20 })
    expect(fetchFn.mock.calls[0]![0]).toBe(
      'https://gitlab.com/api/v4/projects/7/pipelines?username=yo&updated_after=2026-12-02T10%3A00%3A00.000Z&order_by=updated_at&per_page=20'
    )
    expect(ps).toEqual([
      { id: 812, iid: 40, projectId: 7, ref: 'master', status: 'running', url: 'https://gitlab.com/g/p/-/pipelines/812', updatedAt: '2026-12-03T10:00:00Z', finishedAt: null }
    ])
  })

  it('fetchPipelines con ref', async () => {
    const { d, fetchFn } = make(() => json([]))
    await fetchPipelines(d, 7, { ref: 'feat/x', perPage: 1 })
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/projects/7/pipelines?ref=feat%2Fx&order_by=updated_at&per_page=1')
  })

  it('fetchMrPipeline da el primero o null', async () => {
    const one = make(() => json([{ id: 9, project_id: 7, ref: 'refs/merge-requests/3/head', status: 'failed' }]))
    expect((await fetchMrPipeline(one.d, 7, 3))?.status).toBe('failed')
    expect(one.fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/projects/7/merge_requests/3/pipelines?per_page=1')
    expect(await fetchMrPipeline(make(() => json([])).d, 7, 3)).toBeNull()
  })

  it('fetchProject acepta una ruta y la codifica', async () => {
    const { d, fetchFn } = make(() => json({ id: 7, path_with_namespace: 'grupo/api-pagos', name: 'api-pagos' }))
    expect(await fetchProject(d, 'grupo/api-pagos')).toEqual({ id: 7, path: 'grupo/api-pagos', name: 'api-pagos' })
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/projects/grupo%2Fapi-pagos')
  })
})

describe('jobs, bridges y log', () => {
  it('fetchJobs limpia nombres y etapas', async () => {
    const { d, fetchFn } = make(() =>
      json([{ id: 5, name: 'test-\u001b[31munit', stage: 'te\u0007st', status: 'failed', web_url: 'https://gitlab.com/g/p/-/jobs/5' }])
    )
    expect(await fetchJobs(d, 7, 812)).toEqual([{ id: 5, name: 'test-unit', stage: 'test', status: 'failed', url: 'https://gitlab.com/g/p/-/jobs/5' }])
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/projects/7/pipelines/812/jobs?per_page=100')
  })

  it('fetchBridges trae el pipeline hijo', async () => {
    const { d } = make(() =>
      json([
        { id: 6, name: 'desplegar', stage: 'deploy', status: 'success', downstream_pipeline: { id: 900, project_id: 8, status: 'success', web_url: 'https://gitlab.com/g/q/-/pipelines/900' } },
        { id: 7, name: 'sin-hijo', stage: 'deploy', status: 'manual', downstream_pipeline: null }
      ])
    )
    const b = await fetchBridges(d, 7, 812)
    expect(b[0]!.downstream).toEqual({ projectId: 8, pipelineId: 900, status: 'success', url: 'https://gitlab.com/g/q/-/pipelines/900' })
    expect(b[1]!.downstream).toBeNull()
  })

  it('getText pide el final con Range y recorta si llega entero', async () => {
    const body = 'a'.repeat(200) + 'b'.repeat(100)
    const { d, fetchFn } = make(() => new Response(body, { status: 200 }))
    const tail = await fetchJobLogTail(d, 7, 5, 100)
    expect(tail).toBe('b'.repeat(100))
    expect((fetchFn.mock.calls[0]![1]?.headers as Record<string, string>).Range).toBe('bytes=-100')
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/projects/7/jobs/5/trace')
  })

  it('getText acepta 206 con el pedazo pedido', async () => {
    const { d } = make(() => new Response('final', { status: 206 }))
    expect(await getText(d, '/x', 100)).toBe('final')
  })

  it('las nuevas consultas no siguen redirecciones', async () => {
    const { d } = make(() => new Response(null, { status: 302, headers: { Location: 'https://evil.example' } }))
    await expect(fetchJobs(d, 7, 1)).rejects.toBeInstanceOf(GitlabApiError)
    await expect(getText(d, '/x', 10)).rejects.toBeInstanceOf(GitlabApiError)
  })
})

describe('graphql y hallazgos', () => {
  it('graphql va a /api/graphql con POST y Bearer', async () => {
    const { d, fetchFn } = make(() => json({ data: { ok: true } }))
    const out = await graphql({ ...d, auth: { kind: 'oauth', token: 'acceso-prueba-0123456789' } }, 'query { ok }', { a: 1 })
    expect(out).toEqual({ ok: true })
    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('https://gitlab.com/api/graphql')
    expect(init?.method).toBe('POST')
    expect(init?.redirect).toBe('error')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer acceso-prueba-0123456789')
    expect(JSON.parse(String(init?.body))).toEqual({ query: 'query { ok }', variables: { a: 1 } })
  })

  it('graphql con errors lanza un mensaje fijo', async () => {
    const e = await graphql(make(() => json({ errors: [{ message: 'token glpat-x' }] })).d, 'q', {}).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(GitlabApiError)
    expect((e as Error).message).toBe('GitLab no pudo responder la consulta')
  })

  it('fetchFindings ignora severidades info y unknown y lee el archivo', async () => {
    const { d, fetchFn } = make(() =>
      json({
        data: {
          project: {
            pipeline: {
              securityReportFindings: {
                nodes: [
                  { title: 'Inyección SQL', severity: 'CRITICAL', scanner: { name: 'Semgrep' }, location: { file: 'app/db.py' } },
                  { title: 'Dato', severity: 'INFO', scanner: null, location: null },
                  { title: 'Raro', severity: 'UNKNOWN' },
                  { title: 'Dependencia', severity: 'HIGH', scanner: { name: 'Gemnasium' }, location: {} }
                ]
              }
            }
          }
        }
      })
    )
    const f = await fetchFindings(d, 'grupo/api', 40)
    expect(f).toEqual([
      { title: 'Inyección SQL', severity: 'critical', scanner: 'Semgrep', file: 'app/db.py', url: null },
      { title: 'Dependencia', severity: 'high', scanner: 'Gemnasium', file: null, url: null }
    ])
    const body = JSON.parse(String(fetchFn.mock.calls[0]![1]?.body)) as { variables: Record<string, unknown> }
    expect(body.variables).toEqual({ path: 'grupo/api', iid: '40' })
  })

  it('fetchFindings devuelve null si no hay pipeline o falla', async () => {
    expect(await fetchFindings(make(() => json({ data: { project: { pipeline: null } } })).d, 'g/p', 1)).toBeNull()
    expect(await fetchFindings(make(() => json({ data: { project: null } })).d, 'g/p', 1)).toBeNull()
    expect(await fetchFindings(make(() => json({ errors: [{ message: 'x' }] })).d, 'g/p', 1)).toBeNull()
    expect(await fetchFindings(make(() => json({}, 500)).d, 'g/p', 1)).toBeNull()
  })

  it('fetchFindings deja pasar un 401', async () => {
    await expect(fetchFindings(make(() => json({}, 401)).d, 'g/p', 1)).rejects.toBeInstanceOf(GitlabAuthError)
  })
})

describe('mergeStateOf y statusOf', () => {
  it.each([
    ['mergeable', 'mergeable'],
    ['conflict', 'conflict'],
    ['draft_status', 'draft'],
    ['not_approved', 'approvals'],
    ['requested_changes', 'approvals'],
    ['discussions_not_resolved', 'discussions'],
    ['ci_still_running', 'pipeline-running'],
    ['ci_must_pass', 'pipeline-failed'],
    ['checking', 'checking'],
    ['unchecked', 'checking'],
    ['preparing', 'checking'],
    ['not_open', 'other'],
    [42, 'other']
  ])('mergeStateOf(%s) = %s', (x, out) => {
    expect(mergeStateOf(x)).toBe(out)
  })

  it('statusOf da unknown para lo desconocido', () => {
    expect(statusOf('RUNNING')).toBe('running')
    expect(statusOf('waiting_for_resource')).toBe('waiting_for_resource')
    expect(statusOf('otra-cosa')).toBe('unknown')
    expect(statusOf(null)).toBe('unknown')
  })
})

describe('autenticación', () => {
  it('con OAuth manda Authorization: Bearer y no PRIVATE-TOKEN', async () => {
    const { d, fetchFn } = make(() => json({ username: 'prueba' }))
    await fetchUser({ ...d, auth: { kind: 'oauth', token: 'acceso-prueba-0123456789' } })
    const headers = fetchFn.mock.calls[0]![1]?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer acceso-prueba-0123456789')
    expect(headers['PRIVATE-TOKEN']).toBeUndefined()
  })
})

describe('fetchUser', () => {
  it('devuelve el nombre de usuario', async () => {
    const { d, fetchFn } = make(() => json({ username: 'prueba', name: 'Prueba' }))
    expect(await fetchUser(d)).toBe('prueba')
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/user')
  })

  it('una respuesta sin usuario es un error fijo', async () => {
    await expect(fetchUser(make(() => json({})).d)).rejects.toThrow('GitLab devolvió una respuesta que no se entiende')
  })
})

describe('fetchJob', () => {
  it('trae el job con su rama', async () => {
    const { d, fetchFn } = make(() => json({ id: 5, name: 'test-unit', stage: 'test', status: 'failed', ref: 'intg', web_url: 'https://gitlab.com/g/p/-/jobs/5' }))
    expect(await fetchJob(d, 7, 5)).toEqual({ id: 5, name: 'test-unit', stage: 'test', status: 'failed', url: 'https://gitlab.com/g/p/-/jobs/5', ref: 'intg' })
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/projects/7/jobs/5')
  })
})
