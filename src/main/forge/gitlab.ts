import type { ForgeJob, ForgeOverview, ForgePipeline, ForgeRequest, PipelineState } from '../../shared/forge'
import { cleanText } from '../../shared/sanitize'
import type { runCommand } from '../exec/run'
import { asList, ISO_OR_NULL, isRecord, safeUrl, text } from '../gitlab/common'

const FETCH_TIMEOUT_MS = 10_000
const SECURITY_TIMEOUT_MS = 5000

interface Deps {
  fetch: typeof fetch
  apiBase: string
  token: string
}

// Lee el token del Llavero. Solo lo llama el proceso principal; el valor no se
// guarda ni se registra.
export async function readGitlabToken(run: typeof runCommand, securityBin: string, secret: string, env?: Record<string, string>): Promise<string | null> {
  const r = await run(securityBin, ['find-generic-password', '-s', `termia:${secret}`, '-w'], { timeoutMs: SECURITY_TIMEOUT_MS, env })
  if (r.code !== 0) return null
  const token = r.stdout.trim()
  return token || null
}

class AuthError extends Error {}
class ApiError extends Error {}

export function gitlabState(status: unknown): PipelineState {
  switch (status) {
    case 'success':
      return 'success'
    case 'failed':
      return 'failed'
    case 'running':
      return 'running'
    case 'created':
    case 'pending':
    case 'waiting_for_resource':
    case 'preparing':
    case 'scheduled':
    case 'waiting_for_callback':
      return 'pending'
    case 'canceled':
    case 'canceling':
      return 'canceled'
    case 'skipped':
      return 'skipped'
    case 'manual':
      return 'manual'
    default:
      return 'other'
  }
}

function toRequest(m: Record<string, unknown>, host: string): ForgeRequest | null {
  const url = safeUrl(m.web_url, host)
  const branch = text(m.source_branch, 200)
  if (!url || typeof m.iid !== 'number' || !Number.isInteger(m.iid) || !branch) return null
  const head = isRecord(m.head_pipeline) ? m.head_pipeline : null
  return {
    number: m.iid,
    title: cleanText(m.title, 200),
    author: isRecord(m.author) ? text(m.author.username, 80) : null,
    branch,
    draft: m.draft === true || m.work_in_progress === true,
    approved: null,
    url,
    updatedAt: ISO_OR_NULL(m.updated_at),
    pipeline: head ? gitlabState(head.status) : null
  }
}

// Ninguna respuesta de error de GitLab llega al mensaje: el servidor podría
// devolver el token en el cuerpo. Los mensajes son fijos.
async function get(d: Deps, path: string): Promise<unknown> {
  let res: Response
  try {
    res = await d.fetch(`${d.apiBase}${path}`, {
      headers: { 'PRIVATE-TOKEN': d.token, Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      // Nunca se sigue una redirección: el token no debe salir del host.
      redirect: 'error'
    })
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    throw new ApiError(timeout ? 'GitLab tardó demasiado en responder' : 'No se pudo conectar con GitLab')
  }
  if (res.status >= 300 && res.status < 400) throw new ApiError('GitLab respondió con una redirección, que no se sigue')
  if (res.status === 401) throw new AuthError()
  if (res.status === 403) throw new ApiError('El token no tiene permiso para leer este proyecto')
  if (res.status === 404) throw new ApiError('GitLab no encontró el proyecto (¿el token tiene acceso?)')
  if (!res.ok) throw new ApiError(`GitLab respondió con el código ${res.status}`)
  try {
    return await res.json()
  } catch {
    throw new ApiError('GitLab devolvió una respuesta que no se entiende')
  }
}

async function branchPipeline(d: Deps, base: string, host: string, branch: string): Promise<ForgePipeline | null> {
  const list = asList(await get(d, `${base}/pipelines?ref=${encodeURIComponent(branch)}&per_page=1`))
  const p = list[0]
  if (!p || typeof p.id !== 'number') return null
  const state = gitlabState(p.status)
  const failedJobs: ForgeJob[] = []
  let yamlErrors = text(p.yaml_errors, 500)
  if (state === 'failed') {
    const jobs = asList(await get(d, `${base}/pipelines/${p.id}/jobs?scope[]=failed&per_page=50`))
    for (const j of jobs) {
      failedJobs.push({
        name: cleanText(j.name, 120),
        stage: text(j.stage, 80),
        reason: text(j.failure_reason, 200),
        url: safeUrl(j.web_url, host)
      })
    }
    if (yamlErrors === null) {
      // Un fallo al pedir el detalle no tumba el resto.
      try {
        const detail = await get(d, `${base}/pipelines/${p.id}`)
        if (isRecord(detail)) yamlErrors = text(detail.yaml_errors, 500)
      } catch (e) {
        if (e instanceof AuthError) throw e
      }
    }
  }
  return { state, url: safeUrl(p.web_url, host), ref: text(p.ref, 200) ?? branch, updatedAt: ISO_OR_NULL(p.updated_at), failedJobs, yamlErrors }
}

export async function gitlabOverview(d: Deps, host: string, path: string, branch: string | null): Promise<ForgeOverview> {
  const base = `/projects/${encodeURIComponent(path)}`
  try {
    const mrs = await get(d, `${base}/merge_requests?state=opened&per_page=30&order_by=updated_at`)
    const open = asList(mrs).map((m) => toRequest(m, host)).filter((x): x is ForgeRequest => x !== null)
    let pipeline: ForgePipeline | null = null
    if (branch) {
      try {
        pipeline = await branchPipeline(d, base, host, branch)
      } catch (e) {
        // La lista de MR ya llegó: un fallo del pipeline no la descarta.
        if (e instanceof AuthError) throw e
      }
    }
    const current = branch ? (open.find((m) => m.branch === branch) ?? null) : null
    if (current && pipeline) current.pipeline = pipeline.state
    return { status: 'ok', kind: 'gitlab', repo: path, host, branch: branch ? cleanText(branch, 200) : null, current, pipeline, open }
  } catch (e) {
    if (e instanceof AuthError) {
      return { status: 'needs-auth', kind: 'gitlab', message: 'GitLab rechazó el token: guarda uno válido de solo lectura' }
    }
    if (e instanceof ApiError) return { status: 'error', kind: 'gitlab', message: e.message }
    return { status: 'error', kind: 'gitlab', message: 'No se pudo leer GitLab' }
  }
}
