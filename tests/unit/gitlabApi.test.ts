import { describe, expect, it, vi } from 'vitest'
import { fetchMyMergeRequests, fetchUser, GitlabApiError, GitlabAuthError } from '../../src/main/gitlab/api'

const TOKEN = 'glpat-prueba-1234567890abcdef'
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

function make(handler: (url: string) => Response | Promise<Response>) {
  const fetchFn = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => handler(String(url)))
  return { fetchFn, d: { fetch: fetchFn as never, apiBase: 'https://gitlab.com/api/v4', auth: { kind: 'pat' as const, token: TOKEN } } }
}

const MRS = [
  {
    title: 'Actualizar \u001b[1mpolíticas',
    references: { full: 'grupo/proyecto!15' },
    web_url: 'https://gitlab.com/grupo/proyecto/-/merge_requests/15',
    updated_at: '2026-11-20T10:00:00Z',
    draft: true,
    has_conflicts: true
  },
  { title: 'Ajeno', references: { full: 'otro/repo!2' }, web_url: 'https://evil.example/mr/2', updated_at: null },
  { title: 'Sin referencia', web_url: 'https://gitlab.com/x/-/merge_requests/1' }
]

describe('fetchMyMergeRequests', () => {
  it('pide tus MRs abiertos con el token, sin redirecciones y con tiempo límite', async () => {
    const { d, fetchFn } = make(() => json(MRS))
    const mrs = await fetchMyMergeRequests(d)
    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('https://gitlab.com/api/v4/merge_requests?scope=created_by_me&state=opened&order_by=updated_at&per_page=50')
    expect((init?.headers as Record<string, string>)['PRIVATE-TOKEN']).toBe(TOKEN)
    expect(init?.redirect).toBe('error')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(mrs).toEqual([
      {
        title: 'Actualizar políticas',
        reference: 'grupo/proyecto!15',
        url: 'https://gitlab.com/grupo/proyecto/-/merge_requests/15',
        updatedAt: '2026-11-20T10:00:00Z',
        draft: true,
        conflicts: true
      },
      { title: 'Ajeno', reference: 'otro/repo!2', url: null, updatedAt: null, draft: false, conflicts: false }
    ])
  })

  it('401 es un error de autenticación y los demás tienen mensajes fijos', async () => {
    await expect(fetchMyMergeRequests(make(() => json({ message: 'token glpat-x' }, 401)).d)).rejects.toBeInstanceOf(GitlabAuthError)
    const e500 = await fetchMyMergeRequests(make(() => json({ message: 'glpat-filtrado' }, 500)).d).catch((e: unknown) => e)
    expect(e500).toBeInstanceOf(GitlabApiError)
    expect((e500 as Error).message).toBe('GitLab respondió con el código 500')
    const net = await fetchMyMergeRequests(make(() => Promise.reject(new TypeError('fetch failed'))).d).catch((e: unknown) => e)
    expect((net as Error).message).toBe('No se pudo conectar con GitLab')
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
