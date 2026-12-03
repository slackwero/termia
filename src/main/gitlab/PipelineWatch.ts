import { isFinal, type GitlabPipeline, type PipelineReveal } from '../../shared/gitlab'

const WINDOW_MS = 60_000
const MAX_PER_WINDOW = 6
const MAX_WATCHED = 200
// Lo que sigue sin terminar después de esto (un deploy manual olvidado) se deja de vigilar.
const WATCH_TTL_MS = 24 * 60 * 60_000

export interface PipelineNotice {
  title: string
  body: string
  // el pipeline terminado, para mostrarlo al hacerle clic al aviso
  reveal: PipelineReveal
}

export interface WatchEntry {
  pipeline: GitlabPipeline
  // nombre corto del proyecto
  repo: string
  // `!34` o la rama
  label: string
  failedJob: string | null
}

interface Watched {
  projectId: number
  pipelineId: number
  repo: string
  label: string
}

interface WatchedEntry extends Watched {
  firstSeen: number
  lastSeen: number
}

const key = (projectId: number, pipelineId: number): string => `${projectId}:${pipelineId}`

// Avisa cuando termina un pipeline que se vio sin terminar en esta apertura de
// TermIA: una sola vez, y con un tope por minuto. Nunca por los que ya llegaron
// terminados.
export class PipelineWatch {
  private readonly watched = new Map<string, WatchedEntry>()
  private readonly done = new Set<string>()
  private recent: number[] = []
  private readonly now: () => number

  constructor(private readonly d: { notify: (n: PipelineNotice) => void; now?: () => number }) {
    this.now = d.now ?? Date.now
  }

  observe(entries: readonly WatchEntry[]): void {
    const now = this.now()
    this.expire(now)
    for (const e of entries) {
      const k = key(e.pipeline.projectId, e.pipeline.id)
      if (this.done.has(k)) continue
      if (!isFinal(e.pipeline.status)) {
        const prev = this.watched.get(k)
        // Con el tope lleno, lo nuevo desplaza a lo visto hace más tiempo.
        if (!prev && this.watched.size >= MAX_WATCHED) {
          const oldest = [...this.watched.entries()].sort((a, b) => a[1].lastSeen - b[1].lastSeen)[0]
          if (oldest) this.watched.delete(oldest[0])
        }
        this.watched.set(k, {
          projectId: e.pipeline.projectId,
          pipelineId: e.pipeline.id,
          repo: e.repo,
          label: e.label,
          firstSeen: prev?.firstSeen ?? now,
          lastSeen: now
        })
        continue
      }
      const w = this.watched.get(k)
      if (!w) continue
      this.watched.delete(k)
      this.done.add(k)
      if (this.done.size > 2000) this.done.delete(this.done.values().next().value!)
      const verb = e.pipeline.status === 'success' ? ['✓', 'pasó'] : e.pipeline.status === 'failed' ? ['✗', 'falló'] : e.pipeline.status === 'canceled' ? ['■', 'se canceló'] : null
      if (!verb) continue
      this.show({
        title: `${verb[0]} ${w.repo}: ${verb[1]} el pipeline de ${w.label}`,
        body: e.failedJob ? `${e.failedJob} · hace un momento` : 'hace un momento',
        reveal: { pipeline: e.pipeline, repo: w.repo, label: w.label }
      })
    }
  }

  // Lo que se vigila, primero lo visto más recientemente.
  watching(): Watched[] {
    this.expire(this.now())
    return [...this.watched.values()]
      .sort((a, b) => b.lastSeen - a.lastSeen)
      .map(({ projectId, pipelineId, repo, label }) => ({ projectId, pipelineId, repo, label }))
  }

  // Deja de vigilar un pipeline (GitLab ya no lo tiene).
  forget(projectId: number, pipelineId: number): void {
    this.watched.delete(key(projectId, pipelineId))
  }

  // Deja de vigilar los pipelines de un proyecto (se dejó de seguir).
  forgetProject(projectId: number): void {
    for (const [k, w] of this.watched) if (w.projectId === projectId) this.watched.delete(k)
  }

  private expire(now: number): void {
    for (const [k, w] of this.watched) if (now - w.firstSeen > WATCH_TTL_MS) this.watched.delete(k)
  }

  private show(n: PipelineNotice): void {
    const now = this.now()
    this.recent = this.recent.filter((t) => now - t < WINDOW_MS)
    if (this.recent.length >= MAX_PER_WINDOW) return
    this.recent.push(now)
    this.d.notify(n)
  }
}
