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
        sourceProjectId: null,
        mergedAt: null,
        updatedAt: '2026-11-20T10:00:00Z'
      },
      { iid: 2, title: 'Ajeno', source: 'x', target: 'main', url: null, state: 'other', author: null, assignees: [], sourceProjectId: null, mergedAt: null, updatedAt: null }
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

  it('getText pide el final con Range y, si llega entero, se queda con el final sin la primera línea cortada', async () => {
    const body = 'primera\n' + 'a'.repeat(200) + '\nTOKEN=glpat-abcdefghij1234567890\n' + 'b'.repeat(40) + '\nfinal\n'
    const { d, fetchFn } = make(() => new Response(body, { status: 200 }))
    const tail = await fetchJobLogTail(d, 7, 5, 70)
    // Los últimos 70 bytes empiezan a mitad de la línea del token: esa línea se descarta.
    expect(tail).toBe('b'.repeat(40) + '\nfinal\n')
    expect((fetchFn.mock.calls[0]![1]?.headers as Record<string, string>).Range).toBe('bytes=-70')
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/api/v4/projects/7/jobs/5/trace')
  })

  it('getText lee de a pedazos un log que llega entero, sin juntarlo todo en memoria', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(1023) + '\n')
    let sent = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ < 2000) c.enqueue(chunk)
        else {
          c.enqueue(new TextEncoder().encode('última línea\n'))
          c.close()
        }
      }
    })
    class Streaming extends Response {
      override text(): Promise<string> {
        throw new Error('no se debe leer entero')
      }
      override arrayBuffer(): Promise<ArrayBuffer> {
        throw new Error('no se debe leer entero')
      }
    }
    const { d } = make(() => new Streaming(stream, { status: 200 }))
    const tail = await getText(d, '/x', 3000)
    expect(tail.endsWith('x\núltima línea\n')).toBe(true)
    expect(Buffer.byteLength(tail)).toBeLessThanOrEqual(3000)
    // Empieza en una línea entera.
    expect(tail.startsWith('x'.repeat(1023) + '\n')).toBe(true)
  })

  it('getText acepta 206 con el pedazo pedido; si empieza a mitad del log, descarta la primera línea', async () => {
    const { d } = make(() => new Response('final', { status: 206 }))
    expect(await getText(d, '/x', 100)).toBe('final')
    const cut = make(() => new Response('ken=glpat-abc\nlínea 2\nfinal\n', { status: 206, headers: { 'Content-Range': 'bytes 900-927/928' } }))
    expect(await getText(cut.d, '/x', 100)).toBe('línea 2\nfinal\n')
    const whole = make(() => new Response('uno\ndos\n', { status: 206, headers: { 'Content-Range': 'bytes 0-7/8' } }))
    expect(await getText(whole.d, '/x', 100)).toBe('uno\ndos\n')
  })

  it('getText da un mensaje de tiempo agotado si el log tarda demasiado en llegar', async () => {
    const { d } = make(
      (_url, init) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode('empieza\n'))
              init?.signal?.addEventListener('abort', () => c.error(init.signal!.reason))
            }
          }),
          { status: 200 }
        )
    )
    const e = await getText(d, '/x', 100, 30).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(GitlabApiError)
    expect((e as Error).message).toBe('GitLab tardó demasiado en responder')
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
    expect(f).toEqual({
      complete: true,
      findings: [
        { title: 'Inyección SQL', severity: 'critical', scanner: 'Semgrep', file: 'app/db.py', url: null },
        { title: 'Dependencia', severity: 'high', scanner: 'Gemnasium', file: null, url: null }
      ]
    })
    const body = JSON.parse(String(fetchFn.mock.calls[0]![1]?.body)) as { variables: Record<string, unknown> }
    expect(body.variables).toEqual({ path: 'grupo/api', iid: '40', after: null })
  })

  it('fetchFindings recorre las páginas y trae el enlace de cada hallazgo, solo si es de gitlab.com', async () => {
    const pages = [
      {
        pageInfo: { hasNextPage: true, endCursor: 'c1' },
        nodes: [{ title: 'A', severity: 'HIGH', vulnerability: { webUrl: 'https://gitlab.com/g/p/-/security/vulnerabilities/9' } }]
      },
      {
        pageInfo: { hasNextPage: false, endCursor: 'c2' },
        nodes: [
          { title: 'B', severity: 'LOW', vulnerability: { webUrl: 'https://evil.example/v/1' } },
          { title: 'C', severity: 'MEDIUM', vulnerability: null }
        ]
      }
    ]
    let n = 0
    const { d, fetchFn } = make(() => json({ data: { project: { pipeline: { securityReportFindings: pages[n++] } } } }))
    expect(await fetchFindings(d, 'g/p', 3)).toEqual({
      complete: true,
      findings: [
        { title: 'A', severity: 'high', scanner: null, file: null, url: 'https://gitlab.com/g/p/-/security/vulnerabilities/9' },
        { title: 'B', severity: 'low', scanner: null, file: null, url: null },
        { title: 'C', severity: 'medium', scanner: null, file: null, url: null }
      ]
    })
    const vars = fetchFn.mock.calls.map((c) => (JSON.parse(String(c[1]?.body)) as { variables: Record<string, unknown> }).variables)
    expect(vars).toEqual([
      { path: 'g/p', iid: '3', after: null },
      { path: 'g/p', iid: '3', after: 'c1' }
    ])
  })

  it('fetchFindings se detiene en 10 páginas y dice que hay más; una página que falla hace fallar todo', async () => {
    let k = 0
    const page = () => ({ pageInfo: { hasNextPage: true, endCursor: `c${++k}` }, nodes: [{ uuid: `u${k}`, title: 'A', severity: 'LOW' }] })
    const { d, fetchFn } = make(() => json({ data: { project: { pipeline: { securityReportFindings: page() } } } }))
    const f = await fetchFindings(d, 'g/p', 3)
    expect(fetchFn).toHaveBeenCalledTimes(10)
    expect(f?.complete).toBe(false)
    expect(f?.findings).toHaveLength(10)
    let n = 0
    const broken = make(() => (n++ === 0 ? json({ data: { project: { pipeline: { securityReportFindings: page() } } } }) : json({}, 502)))
    await expect(fetchFindings(broken.d, 'g/p', 3)).rejects.toBeInstanceOf(GitlabApiError)
  })

  it('fetchFindings devuelve null si GitLab no los da, y lanza si el error es pasajero', async () => {
    expect(await fetchFindings(make(() => json({ data: { project: { pipeline: null } } })).d, 'g/p', 1)).toBeNull()
    expect(await fetchFindings(make(() => json({ data: { project: null } })).d, 'g/p', 1)).toBeNull()
    expect(await fetchFindings(make(() => json({ errors: [{ message: 'x' }] })).d, 'g/p', 1)).toBeNull()
    expect(await fetchFindings(make(() => json({}, 403)).d, 'g/p', 1)).toBeNull()
    // Un 502, un corte o una respuesta rota se pueden reintentar: no valen como «sin hallazgos».
    await expect(fetchFindings(make(() => json({}, 502)).d, 'g/p', 1)).rejects.toBeInstanceOf(GitlabApiError)
    await expect(fetchFindings(make(() => Promise.reject(new TypeError('fetch failed'))).d, 'g/p', 1)).rejects.toBeInstanceOf(GitlabApiError)
  })

  it('fetchFindings no repite una página: sin cursor o con el mismo cursor, se detiene y dice que puede haber más', async () => {
    // Una página repetida no se cuenta dos veces: cada hallazgo tiene su uuid.
    const node = { uuid: 'u1', title: 'A', severity: 'LOW' }
    const noCursor = make(() => json({ data: { project: { pipeline: { securityReportFindings: { pageInfo: { hasNextPage: true, endCursor: null }, nodes: [node] } } } } }))
    expect(await fetchFindings(noCursor.d, 'g/p', 1)).toEqual({ complete: false, findings: [expect.objectContaining({ title: 'A' })] })
    const same = make(() => json({ data: { project: { pipeline: { securityReportFindings: { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [node] } } } } }))
    const f = await fetchFindings(same.d, 'g/p', 1)
    expect(same.fetchFn).toHaveBeenCalledTimes(2)
    expect(f).toEqual({ complete: false, findings: [expect.objectContaining({ title: 'A' })] })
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
