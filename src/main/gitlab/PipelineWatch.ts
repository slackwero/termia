import { isFinal, type GitlabPipeline } from '../../shared/gitlab'

const WINDOW_MS = 60_000
const MAX_PER_WINDOW = 6
const MAX_WATCHED = 200

export interface PipelineNotice {
  title: string
  body: string
  projectId: number
  pipelineId: number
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

const key = (projectId: number, pipelineId: number): string => `${projectId}:${pipelineId}`

// Avisa cuando termina un pipeline que se vio sin terminar en esta apertura de
// TermIA: una sola vez, y con un tope por minuto. Nunca por los que ya llegaron
// terminados.
export class PipelineWatch {
  private readonly watched = new Map<string, Watched>()
  private readonly done = new Set<string>()
  private recent: number[] = []
  private readonly now: () => number

  constructor(private readonly d: { notify: (n: PipelineNotice) => void; now?: () => number }) {
    this.now = d.now ?? Date.now
  }

  observe(entries: readonly WatchEntry[]): void {
    for (const e of entries) {
      const k = key(e.pipeline.projectId, e.pipeline.id)
      if (this.done.has(k)) continue
      if (!isFinal(e.pipeline.status)) {
        if (!this.watched.has(k) && this.watched.size >= MAX_WATCHED) continue
        this.watched.set(k, { projectId: e.pipeline.projectId, pipelineId: e.pipeline.id, repo: e.repo, label: e.label })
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
        projectId: w.projectId,
        pipelineId: w.pipelineId
      })
    }
  }

  watching(): Watched[] {
    return [...this.watched.values()]
  }

  private show(n: PipelineNotice): void {
    const now = this.now()
    this.recent = this.recent.filter((t) => now - t < WINDOW_MS)
    if (this.recent.length >= MAX_PER_WINDOW) return
    this.recent.push(now)
    this.d.notify(n)
  }
}
