import { isFinal, type GitlabJob, type GitlabMrItem, type GitlabPipeline, type GitlabRepoBlock, type SecurityCounts } from '../../shared/gitlab'
import {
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
  // estado más reciente de cada pipeline, y cuándo se leyó
  private readonly pipes = new Map<number, { at: number; raw: RawPipeline }>()
  private readonly jobs = new Map<number, { at: number; jobs: GitlabJob[] }>()
  private readonly security = new Map<number, SecurityCounts | null>()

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
      // El más reciente de cada rama, sin los que ya van en un MR.
      const byRef = new Map<string, RawPipeline>()
      for (const raw of s.pipes) {
        if (mrPipeIds.has(raw.id)) continue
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
    const now = this.now()
    const cached = this.slow.get(k)
    if (cached && now < cached.until && !fresh) return cached
    const since = new Date(now - RECENT_MS).toISOString()
    const [open, merged, mine, branchPipes] = await Promise.all([
      fetchOpenMrs(api, projectId),
      fetchMergedMrs(api, projectId, user, since),
      fetchPipelines(api, projectId, { username: user, updatedAfter: since, perPage: 20 }),
      repo.branch ? fetchPipelines(api, projectId, { ref: repo.branch, perPage: 1 }) : Promise.resolve([])
    ])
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
    // Lo terminado no vuelve atrás: una lista vieja no pisa un final ya leído.
    if (prev && isFinal(prev.raw.status) && !isFinal(raw.status)) return
    capped(this.pipes, raw.id, { at, raw })
  }

  // El estado más reciente del pipeline, con su progreso, sus jobs fallidos y sus hallazgos.
  private async enrich(api: ApiDeps, project: { id: number; path: string }, given: RawPipeline): Promise<GitlabPipeline> {
    const now = this.now()
    let state = this.pipes.get(given.id) ?? { at: now, raw: given }
    if (!isFinal(state.raw.status) && now - state.at >= RUNNING_MS) {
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
    }
    if (isFinal(raw.status) && raw.iid !== null) out.security = await this.securityOf(api, project.path, raw)
    return out
  }

  private async jobsOf(api: ApiDeps, projectId: number, raw: RawPipeline): Promise<GitlabJob[]> {
    const now = this.now()
    const cached = this.jobs.get(raw.id)
    if (cached && (isFinal(raw.status) ? cached.at >= (this.pipes.get(raw.id)?.at ?? 0) : now - cached.at < RUNNING_MS)) return cached.jobs
    const jobs = await fetchJobs(api, projectId, raw.id)
    capped(this.jobs, raw.id, { at: now, jobs })
    return jobs
  }

  private async securityOf(api: ApiDeps, projectPath: string, raw: RawPipeline): Promise<SecurityCounts | null> {
    if (this.security.has(raw.id)) return this.security.get(raw.id)!
    const findings = await fetchFindings(api, projectPath, raw.iid!)
    let counts: SecurityCounts | null = null
    if (findings && findings.length > 0) {
      counts = { critical: 0, high: 0, medium: 0, low: 0 }
      for (const f of findings) counts[f.severity]++
    }
    capped(this.security, raw.id, counts)
    return counts
  }
}
