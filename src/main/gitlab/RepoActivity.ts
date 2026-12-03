import { isActive, isFinal, type GitlabJob, type GitlabMrItem, type GitlabPipeline, type GitlabRepoBlock, type SecurityCounts } from '../../shared/gitlab'
import {
  fetchBridges,
  fetchFindings,
  fetchJobs,
  fetchMergedMrs,
  fetchMrPipeline,
  fetchOpenMrs,
  fetchPipeline,
  fetchPipelines,
  GitlabAuthError,
  type ApiDeps,
  type RawMr,
  type RawPipeline
} from './api'
import type { LinkedRepo } from './ConsoleLinks'

export const SLOW_MS = 45_000
export const RUNNING_MS = 12_000
export const RECENT_MS = 24 * 60 * 60_000
const MAX_CACHE = 500
const SECURITY_RECENT_MS = 15 * 60_000
const SECURITY_RETRY_MS = 60_000

interface Slow {
  until: number
  open: RawMr[]
  mrPipes: Map<number, RawPipeline | null>
  pipes: RawPipeline[]
  branchPipe: RawPipeline | null
}

// Un Map con tope: al pasarse, sale lo más viejo.
function capped<K, V>(m: Map<K, V>, k: K, v: V): void {
  m.delete(k)
  m.set(k, v)
  while (m.size > MAX_CACHE) m.delete(m.keys().next().value!)
}

// Lo de un repo en GitLab: sus MRs, sus pipelines recientes y los de la rama
// del clon. Lo lento se reusa 45 s; un pipeline sin terminar se vuelve a pedir
// pasados 12 s; lo terminado no cambia y se guarda sin vencer.
export class RepoActivity {
  private readonly now: () => number
  private readonly slow = new Map<string, Slow>()
  // cargas en curso: dos carpetas con el mismo repo y rama comparten las consultas
  private readonly loading = new Map<string, Promise<Slow>>()
  // estado más reciente de cada pipeline, y cuándo se leyó
  private readonly pipes = new Map<number, { at: number; raw: RawPipeline }>()
  private readonly jobs = new Map<number, { at: number; jobs: GitlabJob[] }>()
  // los bridges que fallaron, de los pipelines que fallaron por un hijo
  private readonly bridges = new Map<number, GitlabJob[]>()
  private readonly security = new Map<number, { until: number; counts: SecurityCounts | null }>()

  constructor(d: { now?: () => number } = {}) {
    this.now = d.now ?? Date.now
  }

  // `fresh` (el botón Actualizar) no reusa los datos lentos.
  async load(
    api: ApiDeps,
    user: string,
    repo: LinkedRepo,
    project: { id: number; path: string; name: string },
    opts: { fresh?: boolean } = {}
  ): Promise<GitlabRepoBlock> {
    const base: GitlabRepoBlock = {
      projectPath: project.path,
      projectId: project.id,
      name: project.name,
      origin: repo.origin,
      clone: repo.clone,
      branch: repo.branch,
      lastActive: repo.lastActive,
      missing: false,
      deferred: false,
      error: null,
      mrs: [],
      pipelines: [],
      branchPipeline: null,
      branchMr: null
    }
    try {
      const s = await this.slowData(api, user, repo, project.id, opts.fresh === true)
      const mine = s.open.filter((m) => m.author === user || m.assignees.includes(user) || (repo.branch !== null && m.source === repo.branch))
      const mrs: GitlabMrItem[] = []
      const mrPipeIds = new Set<number>()
      for (const m of mine) {
        const raw = s.mrPipes.get(m.iid) ?? null
        if (raw) mrPipeIds.add(raw.id)
        mrs.push({ iid: m.iid, title: m.title, source: m.source, target: m.target, url: m.url, state: m.state, pipeline: raw ? await this.enrich(api, project, raw) : null })
      }
      // El más reciente de cada rama, sin los de las ramas de los MRs que ya se
      // muestran: el pipeline de un MR va en su fila, y uno viejo de su rama sería ruido.
      const mrRefs = new Set<string>()
      for (const m of mine) {
        mrRefs.add(m.source)
        mrRefs.add(`refs/merge-requests/${m.iid}/head`)
        mrRefs.add(`refs/merge-requests/${m.iid}/merge`)
        mrRefs.add(`refs/merge-requests/${m.iid}/train`)
      }
      const byRef = new Map<string, RawPipeline>()
      for (const raw of s.pipes) {
        if (mrPipeIds.has(raw.id) || mrRefs.has(raw.ref)) continue
        const prev = byRef.get(raw.ref)
        if (!prev || (raw.updatedAt ?? '') > (prev.updatedAt ?? '') || (raw.updatedAt === prev.updatedAt && raw.id > prev.id)) byRef.set(raw.ref, raw)
      }
      let pipes = [...byRef.values()]
      if (mrs.length === 0 && pipes.length === 0 && s.branchPipe) pipes = [s.branchPipe]
      const pipelines: GitlabPipeline[] = []
      for (const raw of pipes) pipelines.push(await this.enrich(api, project, raw))
      pipelines.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || b.id - a.id)
      const branchPipeline = s.branchPipe ? await this.enrich(api, project, s.branchPipe) : null
      const branchMr = repo.branch === null ? null : (s.open.find((m) => m.source === repo.branch)?.iid ?? null)
      return { ...base, mrs, pipelines, branchPipeline, branchMr }
    } catch (e) {
      if (e instanceof GitlabAuthError) throw e
      return { ...base, error: 'No se pudo leer este proyecto' }
    }
  }

  private async slowData(api: ApiDeps, user: string, repo: LinkedRepo, projectId: number, fresh: boolean): Promise<Slow> {
    const k = `${projectId}\u0000${repo.branch ?? ''}`
    const cached = this.slow.get(k)
    if (cached && this.now() < cached.until && !fresh) return cached
    const running = this.loading.get(k)
    if (running) return running
    const p = this.fetchSlow(api, user, repo, projectId, k).finally(() => this.loading.delete(k))
    this.loading.set(k, p)
    return p
  }

  private async fetchSlow(api: ApiDeps, user: string, repo: LinkedRepo, projectId: number, k: string): Promise<Slow> {
    const now = this.now()
    const since = new Date(now - RECENT_MS).toISOString()
    const [byAuthor, byAssignee, byBranch, merged, mine, branchPipes] = await Promise.all([
      fetchOpenMrs(api, projectId, { author: user }),
      fetchOpenMrs(api, projectId, { assignee: user }),
      repo.branch ? fetchOpenMrs(api, projectId, { sourceBranch: repo.branch }) : Promise.resolve([]),
      fetchMergedMrs(api, projectId, user, since),
      fetchPipelines(api, projectId, { username: user, updatedAfter: since, perPage: 20 }),
      repo.branch ? fetchPipelines(api, projectId, { ref: repo.branch, perPage: 1 }) : Promise.resolve([])
    ])
    // Sin repetir los que salen en más de una consulta, el más reciente primero.
    const byIid = new Map<number, RawMr>()
    // Un MR que llega desde un fork con el mismo nombre de rama no es el de la rama del clon.
    const sameProject = byBranch.filter((m) => m.sourceProjectId === null || m.sourceProjectId === projectId)
    for (const m of [...byAuthor, ...byAssignee, ...sameProject]) if (!byIid.has(m.iid)) byIid.set(m.iid, m)
    const open = [...byIid.values()].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
    const relevant = open.filter((m) => m.author === user || m.assignees.includes(user) || (repo.branch !== null && m.source === repo.branch))
    const mrPipes = new Map<number, RawPipeline | null>()
    for (const m of relevant) mrPipes.set(m.iid, await fetchMrPipeline(api, projectId, m.iid))
    const pipes = [...mine]
    const targets = new Set<string>()
    for (const m of merged) {
      if (m.author !== user || !m.mergedAt || Date.parse(m.mergedAt) < now - RECENT_MS) continue
      targets.add(m.target)
    }
    for (const t of targets) {
      const last = (await fetchPipelines(api, projectId, { ref: t, perPage: 1 }))[0]
      if (last && !pipes.some((p) => p.id === last.id)) pipes.push(last)
    }
    const s: Slow = { until: now + SLOW_MS, open, mrPipes, pipes, branchPipe: branchPipes[0] ?? null }
    for (const raw of [...pipes, ...mrPipes.values(), s.branchPipe]) if (raw) this.remember(raw, now)
    capped(this.slow, k, s)
    return s
  }

  private remember(raw: RawPipeline, at: number): void {
    const prev = this.pipes.get(raw.id)
    // Una lista vieja no pisa un estado más nuevo. Un reintento sí: GitLab
    // vuelve a poner el pipeline en marcha y actualiza su hora.
    if (prev && prev.raw.updatedAt && raw.updatedAt && raw.updatedAt < prev.raw.updatedAt) return
    if (prev && prev.raw.status !== raw.status) {
      this.jobs.delete(raw.id)
      this.bridges.delete(raw.id)
      this.security.delete(raw.id)
    }
    capped(this.pipes, raw.id, { at, raw })
  }

  // El estado más reciente del pipeline, con su progreso, sus jobs fallidos y sus hallazgos.
  private async enrich(api: ApiDeps, project: { id: number; path: string }, given: RawPipeline): Promise<GitlabPipeline> {
    const now = this.now()
    let state = this.pipes.get(given.id) ?? { at: now, raw: given }
    if (isActive(state.raw.status) && now - state.at >= RUNNING_MS) {
      state = { at: now, raw: await fetchPipeline(api, project.id, given.id) }
      this.remember(state.raw, now)
    }
    const raw = state.raw
    const out: GitlabPipeline = {
      id: raw.id,
      projectId: raw.projectId,
      ref: raw.ref,
      status: raw.status,
      url: raw.url,
      updatedAt: raw.updatedAt,
      finishedAt: raw.finishedAt,
      progress: null,
      failedJobs: [],
      security: null
    }
    if (!isFinal(raw.status) || raw.status === 'failed') {
      const jobs = await this.jobsOf(api, project.id, raw)
      if (!isFinal(raw.status)) {
        const ordered = [...jobs].sort((a, b) => a.id - b.id)
        out.progress = {
          done: ordered.filter((j) => isFinal(j.status)).length,
          total: ordered.length,
          stage: ordered.find((j) => !isFinal(j.status) && j.status !== 'manual')?.stage ?? null
        }
      }
      out.failedJobs = jobs.filter((j) => j.status === 'failed').sort((a, b) => a.id - b.id)
      // Falló sin ningún job fallido: el que falló es un pipeline hijo.
      if (raw.status === 'failed' && out.failedJobs.length === 0) out.failedJobs = await this.failedBridges(api, project.id, raw)
    }
    if (isFinal(raw.status) && raw.iid !== null) out.security = await this.securityOf(api, project.path, raw)
    return out
  }

  // Los jobs se vuelven a pedir cada 12 s si el pipeline avanza solo, cada 45 s
  // si espera a alguien (manual), y nunca si terminó (hasta que cambie de estado).
  private async jobsOf(api: ApiDeps, projectId: number, raw: RawPipeline): Promise<GitlabJob[]> {
    const now = this.now()
    const cached = this.jobs.get(raw.id)
    const maxAge = isFinal(raw.status) ? Infinity : isActive(raw.status) ? RUNNING_MS : SLOW_MS
    if (cached && now - cached.at < maxAge) return cached.jobs
    const jobs = await fetchJobs(api, projectId, raw.id)
    capped(this.jobs, raw.id, { at: now, jobs })
    return jobs
  }


  private async failedBridges(api: ApiDeps, projectId: number, raw: RawPipeline): Promise<GitlabJob[]> {
    const known = this.bridges.get(raw.id)
    if (known) return known
    const failed = (await fetchBridges(api, projectId, raw.id))
      .filter((b) => b.job.status === 'failed')
      .map((b): GitlabJob => ({ ...b.job, kind: 'bridge' }))
      .sort((a, b) => a.id - b.id)
    capped(this.bridges, raw.id, failed)
    return failed
  }

  // GitLab procesa los informes de seguridad un rato después de que el pipeline
  // termina: un resultado vacío de un pipeline recién terminado se vuelve a pedir
  // cada minuto durante 15 minutos. Lo demás se guarda sin vencer.
  private async securityOf(api: ApiDeps, projectPath: string, raw: RawPipeline): Promise<SecurityCounts | null> {
    const now = this.now()
    const cached = this.security.get(raw.id)
    if (cached && now < cached.until) return cached.counts
    let found
    try {
      found = await fetchFindings(api, projectPath, raw.iid!)
    } catch (e) {
      if (e instanceof GitlabAuthError) throw e
      // Pasajero: sin línea por ahora, y se vuelve a pedir en un minuto.
      capped(this.security, raw.id, { until: now + SECURITY_RETRY_MS, counts: null })
      return null
    }
    let counts: SecurityCounts | null = null
    if (found && found.findings.length > 0) {
      counts = { critical: 0, high: 0, medium: 0, low: 0 }
      for (const f of found.findings) counts[f.severity]++
      if (!found.complete) counts.more = true
    }
    const finished = Date.parse(raw.finishedAt ?? raw.updatedAt ?? '')
    const recent = !Number.isFinite(finished) || now - finished < SECURITY_RECENT_MS
    capped(this.security, raw.id, { until: counts === null && recent ? now + SECURITY_RETRY_MS : Infinity, counts })
    return counts
  }
}
