import {
  PIPELINE_STATUSES,
  type GitlabJob,
  type MergeState,
  type PipelineBridge,
  type PipelineStatus,
  type SecurityFinding,
  type Severity
} from '../../shared/gitlab'
import { asList, ISO_OR_NULL, isRecord, safeUrl, text } from './common'

const FETCH_TIMEOUT_MS = 10_000
// El log de un job puede llegar entero si GitLab no respeta Range: más tiempo.
const TEXT_TIMEOUT_MS = 30_000
const HOST = 'gitlab.com'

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
export class GitlabApiError extends Error {
  // el código HTTP, si GitLab respondió
  constructor(
    message: string,
    readonly status: number | null = null
  ) {
    super(message)
  }
}

// GraphQL respondió, pero con `errors` (sin permiso, sin la función en el plan…): no es pasajero.
export class GitlabQueryError extends GitlabApiError {}

const UNREADABLE = 'GitLab devolvió una respuesta que no se entiende'
const SLOW = 'GitLab tardó demasiado en responder'

const isTimeout = (e: unknown): boolean => e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')

// Ninguna respuesta de error de GitLab llega al mensaje: el servidor podría
// devolver el token en el cuerpo. Los mensajes son fijos.
async function request(
  d: ApiDeps,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}
): Promise<Response> {
  let res: Response
  try {
    res = await d.fetch(url, {
      method: init.method ?? 'GET',
      headers: { ...authHeader(d.auth), ...init.headers },
      body: init.body,
      // También corta la lectura del cuerpo.
      signal: AbortSignal.timeout(init.timeoutMs ?? FETCH_TIMEOUT_MS),
      // Nunca se sigue una redirección: el token no debe salir del host.
      redirect: 'error'
    })
  } catch (e) {
    throw new GitlabApiError(isTimeout(e) ? SLOW : 'No se pudo conectar con GitLab')
  }
  if (res.status >= 300 && res.status < 400) throw new GitlabApiError('GitLab respondió con una redirección, que no se sigue')
  if (res.status === 401) throw new GitlabAuthError()
  if (res.status === 403) throw new GitlabApiError('El token no tiene permiso para leer GitLab', 403)
  if (!res.ok) throw new GitlabApiError(`GitLab respondió con el código ${res.status}`, res.status)
  return res
}

async function get(d: ApiDeps, path: string): Promise<unknown> {
  const res = await request(d, `${d.apiBase}${path}`, { headers: { Accept: 'application/json' } })
  try {
    return await res.json()
  } catch {
    throw new GitlabApiError(UNREADABLE)
  }
}

// Texto plano (el log de un job). Pide solo el final con Range. Si GitLab manda
// todo, lo lee de a pedazos y se queda con los últimos `maxBytes`, sin juntarlo
// entero en memoria. Si el texto empieza a mitad del log, se descarta la primera
// línea: puede ser la mitad de un secreto que ya no se reconoce para ocultarlo.
export async function getText(d: ApiDeps, path: string, maxBytes: number, timeoutMs = TEXT_TIMEOUT_MS): Promise<string> {
  const res = await request(d, `${d.apiBase}${path}`, { headers: { Accept: 'text/plain', Range: `bytes=-${maxBytes}` }, timeoutMs })
  const kept: Uint8Array[] = []
  let keptBytes = 0
  let cut = false
  try {
    const reader = res.body?.getReader()
    for (;;) {
      const chunk = reader ? await reader.read() : { done: true as const, value: undefined }
      if (chunk.done) break
      kept.push(chunk.value)
      keptBytes += chunk.value.length
      while (keptBytes - kept[0]!.length >= maxBytes) {
        keptBytes -= kept.shift()!.length
        cut = true
      }
    }
  } catch (e) {
    throw new GitlabApiError(isTimeout(e) ? SLOW : UNREADABLE)
  }
  let text = Buffer.concat(kept)
  if (text.length > maxBytes) {
    text = text.subarray(text.length - maxBytes)
    cut = true
  }
  // Un 206 trae solo el final: está cortado si no empieza en el byte 0.
  const range = /^bytes (\d+)-/.exec(res.headers.get('content-range') ?? '')
  if (res.status === 206 && (range ? Number(range[1]) > 0 : text.length >= maxBytes)) cut = true
  if (cut) {
    const nl = text.indexOf(0x0a)
    text = text.subarray(nl < 0 ? text.length : nl + 1)
  }
  return text.toString('utf8')
}

// La API GraphQL vive junto a la REST: `<base>/api/graphql`.
export async function graphql(d: ApiDeps, query: string, variables: Record<string, unknown>): Promise<unknown> {
  const url = `${d.apiBase.replace(/\/api\/v4\/?$/, '')}/api/graphql`
  const res = await request(d, url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables })
  })
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw new GitlabApiError(UNREADABLE)
  }
  if (!isRecord(body) || (Array.isArray(body.errors) && body.errors.length > 0)) throw new GitlabQueryError('GitLab no pudo responder la consulta')
  return body.data ?? null
}

export async function fetchUser(d: ApiDeps): Promise<string> {
  const user = await get(d, '/user')
  const name = isRecord(user) ? text(user.username, 80) : null
  if (!name) throw new GitlabApiError(UNREADABLE)
  return name
}

const posInt = (x: unknown): number | null => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0 ? x : null)

export function statusOf(x: unknown): PipelineStatus {
  const s = typeof x === 'string' ? x.toLowerCase() : ''
  return (PIPELINE_STATUSES as readonly string[]).includes(s) ? (s as PipelineStatus) : 'unknown'
}

const MERGE_STATES: Record<string, MergeState> = {
  mergeable: 'mergeable',
  conflict: 'conflict',
  draft_status: 'draft',
  not_approved: 'approvals',
  requested_changes: 'approvals',
  discussions_not_resolved: 'discussions',
  ci_still_running: 'pipeline-running',
  ci_must_pass: 'pipeline-failed',
  checking: 'checking',
  unchecked: 'checking',
  preparing: 'checking'
}

export function mergeStateOf(detailed: unknown): MergeState {
  return typeof detailed === 'string' && Object.hasOwn(MERGE_STATES, detailed) ? MERGE_STATES[detailed]! : 'other'
}

export async function fetchProject(d: ApiDeps, idOrPath: number | string): Promise<{ id: number; path: string; name: string }> {
  const p = await get(d, `/projects/${encodeURIComponent(String(idOrPath))}`)
  const id = isRecord(p) ? posInt(p.id) : null
  const path = isRecord(p) ? text(p.path_with_namespace, 255) : null
  if (!isRecord(p) || id === null || !path) throw new GitlabApiError(UNREADABLE)
  return { id, path, name: text(p.name, 120) ?? path.split('/').pop()! }
}

export interface RawMr {
  iid: number
  title: string
  source: string
  target: string
  url: string | null
  state: MergeState
  author: string | null
  assignees: string[]
  // el proyecto de la rama de origen: otro, si el MR viene de un fork
  sourceProjectId: number | null
  mergedAt: string | null
  updatedAt: string | null
}

function toMr(m: Record<string, unknown>): RawMr | null {
  const iid = posInt(m.iid)
  const title = text(m.title, 200)
  const source = text(m.source_branch, 255)
  const target = text(m.target_branch, 255)
  if (iid === null || !title || !source || !target) return null
  return {
    iid,
    title,
    source,
    target,
    url: safeUrl(m.web_url, HOST),
    state: mergeStateOf(m.detailed_merge_status),
    author: isRecord(m.author) ? text(m.author.username, 80) : null,
    assignees: asList(m.assignees)
      .map((a) => text(a.username, 80))
      .filter((x): x is string => x !== null),
    sourceProjectId: posInt(m.source_project_id),
    mergedAt: ISO_OR_NULL(m.merged_at),
    updatedAt: ISO_OR_NULL(m.updated_at)
  }
}

const mrList = (x: unknown): RawMr[] => asList(x).map(toMr).filter((m): m is RawMr => m !== null)

// Los MRs abiertos de un proyecto con un solo filtro: del autor, del asignado o
// de una rama de origen. Sin filtro, en un repo con muchos MRs abiertos los
// propios podían quedar fuera de la primera página.
export async function fetchOpenMrs(d: ApiDeps, projectId: number, filter: { author: string } | { assignee: string } | { sourceBranch: string }): Promise<RawMr[]> {
  const q = new URLSearchParams({ state: 'opened' })
  if ('author' in filter) q.set('author_username', filter.author)
  else if ('assignee' in filter) q.set('assignee_username', filter.assignee)
  else q.set('source_branch', filter.sourceBranch)
  q.set('order_by', 'updated_at')
  q.set('per_page', '50')
  return mrList(await get(d, `/projects/${projectId}/merge_requests?${q}`))
}

export async function fetchMergedMrs(d: ApiDeps, projectId: number, user: string, since: string): Promise<RawMr[]> {
  const q = new URLSearchParams({ state: 'merged', author_username: user, updated_after: since, order_by: 'updated_at', per_page: '20' })
  return mrList(await get(d, `/projects/${projectId}/merge_requests?${q}`))
}

export interface RawPipeline {
  id: number
  iid: number | null
  projectId: number
  ref: string
  status: PipelineStatus
  url: string | null
  updatedAt: string | null
  finishedAt: string | null
}

function toPipeline(p: unknown, fallbackProject?: number): RawPipeline | null {
  if (!isRecord(p)) return null
  const id = posInt(p.id)
  const projectId = posInt(p.project_id) ?? fallbackProject ?? null
  const ref = text(p.ref, 255)
  if (id === null || projectId === null || !ref) return null
  return {
    id,
    iid: posInt(p.iid),
    projectId,
    ref,
    status: statusOf(p.status),
    url: safeUrl(p.web_url, HOST),
    updatedAt: ISO_OR_NULL(p.updated_at),
    finishedAt: ISO_OR_NULL(p.finished_at)
  }
}

const pipelineList = (x: unknown, projectId: number): RawPipeline[] =>
  asList(x)
    .map((p) => toPipeline(p, projectId))
    .filter((p): p is RawPipeline => p !== null)

export async function fetchMrPipeline(d: ApiDeps, projectId: number, iid: number): Promise<RawPipeline | null> {
  return pipelineList(await get(d, `/projects/${projectId}/merge_requests/${iid}/pipelines?per_page=1`), projectId)[0] ?? null
}

export async function fetchPipelines(
  d: ApiDeps,
  projectId: number,
  q: { username?: string; ref?: string; updatedAfter?: string; perPage: number }
): Promise<RawPipeline[]> {
  const params = new URLSearchParams()
  if (q.username) params.set('username', q.username)
  if (q.ref) params.set('ref', q.ref)
  if (q.updatedAfter) params.set('updated_after', q.updatedAfter)
  params.set('order_by', 'updated_at')
  params.set('per_page', String(q.perPage))
  return pipelineList(await get(d, `/projects/${projectId}/pipelines?${params}`), projectId)
}

export async function fetchPipeline(d: ApiDeps, projectId: number, pipelineId: number): Promise<RawPipeline> {
  const p = toPipeline(await get(d, `/projects/${projectId}/pipelines/${pipelineId}`), projectId)
  if (!p) throw new GitlabApiError(UNREADABLE)
  return p
}

function toJob(j: Record<string, unknown>): GitlabJob | null {
  const id = posInt(j.id)
  const name = text(j.name, 200)
  if (id === null || !name) return null
  return { id, name, stage: text(j.stage, 120) ?? '', status: statusOf(j.status), url: safeUrl(j.web_url, HOST) }
}

export async function fetchJobs(d: ApiDeps, projectId: number, pipelineId: number): Promise<GitlabJob[]> {
  return asList(await get(d, `/projects/${projectId}/pipelines/${pipelineId}/jobs?per_page=100`))
    .map(toJob)
    .filter((j): j is GitlabJob => j !== null)
}

export async function fetchJob(d: ApiDeps, projectId: number, jobId: number): Promise<GitlabJob & { ref: string }> {
  const j = await get(d, `/projects/${projectId}/jobs/${jobId}`)
  const job = isRecord(j) ? toJob(j) : null
  if (!isRecord(j) || !job) throw new GitlabApiError(UNREADABLE)
  return { ...job, ref: text(j.ref, 255) ?? '' }
}

export async function fetchBridges(d: ApiDeps, projectId: number, pipelineId: number): Promise<PipelineBridge[]> {
  const out: PipelineBridge[] = []
  for (const b of asList(await get(d, `/projects/${projectId}/pipelines/${pipelineId}/bridges?per_page=100`))) {
    const job = toJob(b)
    if (!job) continue
    const ds = isRecord(b.downstream_pipeline) ? b.downstream_pipeline : null
    const dsId = ds ? posInt(ds.id) : null
    const dsProject = ds ? posInt(ds.project_id) : null
    out.push({
      job,
      downstream:
        ds && dsId !== null && dsProject !== null ? { projectId: dsProject, pipelineId: dsId, status: statusOf(ds.status), url: safeUrl(ds.web_url, HOST) } : null
    })
  }
  return out
}

export async function fetchJobLogTail(d: ApiDeps, projectId: number, jobId: number, maxBytes: number): Promise<string> {
  return getText(d, `/projects/${projectId}/jobs/${jobId}/trace`, maxBytes)
}

const FINDINGS_QUERY = `query($path: ID!, $iid: ID!, $after: String) {
  project(fullPath: $path) {
    pipeline(iid: $iid) {
      securityReportFindings(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          uuid
          title
          severity
          scanner { name }
          vulnerability { webUrl }
          location {
            ... on VulnerabilityLocationSast { file }
            ... on VulnerabilityLocationDependencyScanning { file }
            ... on VulnerabilityLocationSecretDetection { file }
          }
        }
      }
    }
  }
}`

const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low']
// 10 páginas de 100: lo que pase de 1000 hallazgos no se cuenta.
const FINDING_PAGES = 10

// Los hallazgos de seguridad de un pipeline, de todas sus páginas (hasta 1000),
// cada uno con el enlace a su vulnerabilidad en GitLab si la tiene. null si
// GitLab no los da (plan sin Ultimate, rol sin permiso, pipeline sin
// escáneres): la vista no muestra la línea. Un error pasajero (un 5xx, un corte,
// una respuesta rota) se lanza, para reintentarlo más tarde.
export async function fetchFindings(d: ApiDeps, projectPath: string, pipelineIid: number): Promise<{ findings: SecurityFinding[]; complete: boolean } | null> {
  const out: SecurityFinding[] = []
  const seen = new Set<string>()
  let after: string | null = null
  for (let page = 0; page < FINDING_PAGES; page++) {
    let data: unknown
    try {
      data = await graphql(d, FINDINGS_QUERY, { path: projectPath, iid: String(pipelineIid), after })
    } catch (e) {
      if (e instanceof GitlabQueryError || (e instanceof GitlabApiError && (e.status === 403 || e.status === 404))) return null
      throw e
    }
    const project = isRecord(data) && isRecord(data.project) ? data.project : null
    const pipeline = project && isRecord(project.pipeline) ? project.pipeline : null
    const conn = pipeline && isRecord(pipeline.securityReportFindings) ? pipeline.securityReportFindings : null
    if (!conn) return null
    for (const n of asList(conn.nodes)) {
      const severity = typeof n.severity === 'string' ? (n.severity.toLowerCase() as Severity) : null
      const title = text(n.title, 300)
      if (!title || !severity || !SEVERITIES.includes(severity)) continue
      const uuid = text(n.uuid, 100)
      if (uuid) {
        if (seen.has(uuid)) continue
        seen.add(uuid)
      }
      out.push({
        title,
        severity,
        scanner: isRecord(n.scanner) ? text(n.scanner.name, 120) : null,
        file: isRecord(n.location) ? text(n.location.file, 500) : null,
        url: isRecord(n.vulnerability) ? safeUrl(n.vulnerability.webUrl, HOST) : null
      })
    }
    const info = isRecord(conn.pageInfo) ? conn.pageInfo : null
    if (info?.hasNextPage !== true) return { findings: out, complete: true }
    // Sin cursor, o el mismo de antes: seguir repetiría la página.
    const next = text(info.endCursor, 500)
    if (!next || next === after) return { findings: out, complete: false }
    after = next
  }
  return { findings: out, complete: false }
}
