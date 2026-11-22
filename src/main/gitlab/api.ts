import type { GitlabMr } from '../../shared/gitlab'
import { asList, ISO_OR_NULL, isRecord, safeUrl, text } from './common'

const FETCH_TIMEOUT_MS = 10_000
const HOST = 'gitlab.com'
const MY_OPEN_MRS = '/merge_requests?scope=created_by_me&state=opened&order_by=updated_at&per_page=50'

// OAuth va con `Authorization: Bearer`; un token personal, con `PRIVATE-TOKEN`.
export interface ApiAuth {
  kind: 'oauth' | 'pat'
  token: string
}

export interface ApiDeps {
  fetch: typeof fetch
  apiBase: string
  auth: ApiAuth
}

function authHeader(a: ApiAuth): Record<string, string> {
  return a.kind === 'oauth' ? { Authorization: `Bearer ${a.token}` } : { 'PRIVATE-TOKEN': a.token }
}

export class GitlabAuthError extends Error {}
export class GitlabApiError extends Error {}

// Ninguna respuesta de error de GitLab llega al mensaje: el servidor podría
// devolver el token en el cuerpo. Los mensajes son fijos.
async function get(d: ApiDeps, path: string): Promise<unknown> {
  let res: Response
  try {
    res = await d.fetch(`${d.apiBase}${path}`, {
      headers: { ...authHeader(d.auth), Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      // Nunca se sigue una redirección: el token no debe salir del host.
      redirect: 'error'
    })
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    throw new GitlabApiError(timeout ? 'GitLab tardó demasiado en responder' : 'No se pudo conectar con GitLab')
  }
  if (res.status >= 300 && res.status < 400) throw new GitlabApiError('GitLab respondió con una redirección, que no se sigue')
  if (res.status === 401) throw new GitlabAuthError()
  if (res.status === 403) throw new GitlabApiError('El token no tiene permiso para leer GitLab')
  if (!res.ok) throw new GitlabApiError(`GitLab respondió con el código ${res.status}`)
  try {
    return await res.json()
  } catch {
    throw new GitlabApiError('GitLab devolvió una respuesta que no se entiende')
  }
}

export async function fetchUser(d: ApiDeps): Promise<string> {
  const user = await get(d, '/user')
  const name = isRecord(user) ? text(user.username, 80) : null
  if (!name) throw new GitlabApiError('GitLab devolvió una respuesta que no se entiende')
  return name
}

function toMr(m: Record<string, unknown>): GitlabMr | null {
  const title = text(m.title, 200)
  const reference = isRecord(m.references) ? text(m.references.full, 300) : null
  if (!title || !reference) return null
  return {
    title,
    reference,
    url: safeUrl(m.web_url, HOST),
    updatedAt: ISO_OR_NULL(m.updated_at),
    draft: m.draft === true,
    conflicts: m.has_conflicts === true
  }
}

// Tus merge requests abiertos en todo gitlab.com, los más recientes primero.
export async function fetchMyMergeRequests(d: ApiDeps): Promise<GitlabMr[]> {
  return asList(await get(d, MY_OPEN_MRS))
    .map(toMr)
    .filter((x): x is GitlabMr => x !== null)
}
