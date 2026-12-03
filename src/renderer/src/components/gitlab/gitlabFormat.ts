import { isActive, isFinal, type GitlabConsoleGroup, type GitlabOverview, type GitlabPipeline, type GitlabRepoBlock, type MergeState, type PipelineStatus, type SecurityCounts, type Severity } from '../../../../shared/gitlab'
import { relativeTime } from '../../../../shared/time'

type TabLike = { kind: string; id?: string }

// El grupo de la consola activa primero; los demás, por la primera pestaña de
// cada grupo en la tira. Un grupo sin pestaña conocida va al final.
export function orderGroups(groups: readonly GitlabConsoleGroup[], tabs: readonly TabLike[], activeId: string | null): GitlabConsoleGroup[] {
  const pos = new Map<string, number>()
  tabs.forEach((t, i) => {
    if (t.kind === 'console' && t.id !== undefined) pos.set(t.id, i)
  })
  const first = (g: GitlabConsoleGroup): number => Math.min(...g.consoleIds.map((id) => pos.get(id) ?? Number.MAX_SAFE_INTEGER))
  return [...groups].sort((a, b) => {
    const aa = activeId !== null && a.consoleIds.includes(activeId) ? 0 : 1
    const bb = activeId !== null && b.consoleIds.includes(activeId) ? 0 : 1
    return aa - bb || first(a) - first(b)
  })
}

export type Tone = 'ok' | 'fail' | 'run' | 'muted'

export function statusIcon(s: PipelineStatus): { glyph: string; tone: Tone } {
  switch (s) {
    case 'success':
      return { glyph: '✓', tone: 'ok' }
    case 'failed':
      return { glyph: '✗', tone: 'fail' }
    case 'running':
    case 'pending':
    case 'created':
    case 'preparing':
    case 'waiting_for_resource':
      return { glyph: '⟳', tone: 'run' }
    case 'canceled':
      return { glyph: '■', tone: 'muted' }
    case 'skipped':
      return { glyph: '»', tone: 'muted' }
    case 'manual':
    case 'scheduled':
      return { glyph: '▶', tone: 'muted' }
    default:
      return { glyph: '?', tone: 'muted' }
  }
}

export const STATUS_NAMES: Record<PipelineStatus, string> = {
  created: 'creado',
  waiting_for_resource: 'esperando recursos',
  preparing: 'preparando',
  pending: 'pendiente',
  running: 'corriendo',
  success: 'pasó',
  failed: 'falló',
  canceled: 'cancelado',
  skipped: 'omitido',
  manual: 'manual',
  scheduled: 'programado',
  unknown: 'desconocido'
}

const MERGE_LABELS: Record<MergeState, string> = {
  mergeable: 'listo para merge',
  conflict: 'con conflictos',
  draft: 'borrador',
  approvals: 'faltan aprobaciones',
  discussions: 'discusiones abiertas',
  'pipeline-running': 'pipeline en curso',
  'pipeline-failed': 'pipeline falló',
  checking: 'revisando',
  other: ''
}

export function mergeLabel(s: MergeState): string {
  return MERGE_LABELS[s]
}

const SEVERITY_WORDS: Array<[Severity, string, string]> = [
  ['critical', 'crítica', 'críticas'],
  ['high', 'alta', 'altas'],
  ['medium', 'media', 'medias'],
  ['low', 'baja', 'bajas']
]

export function securityLine(c: SecurityCounts): string | null {
  const parts = SEVERITY_WORDS.filter(([k]) => c[k] > 0).map(([k, one, many]) => `${c[k]} ${c[k] === 1 ? one : many}`)
  if (parts.length > 0 && c.more) parts.push('y más')
  return parts.length > 0 ? parts.join(' · ') : null
}

// `3/5 build` sin terminar; `hace 6 min` terminado.
export function progressText(p: GitlabPipeline, now: number): string {
  if (!isFinal(p.status)) {
    if (!p.progress) return STATUS_NAMES[p.status]
    return [`${p.progress.done}/${p.progress.total}`, p.progress.stage].filter(Boolean).join(' ')
  }
  const when = p.finishedAt ?? p.updatedAt
  const t = when ? Date.parse(when) : NaN
  return Number.isFinite(t) ? relativeTime(t, now) : ''
}

// ¿El pipeline es una fila de la vista (de un MR o de la lista de un repo)? El
// de la barra de estado puede no serlo: el de una rama con MR va solo en la barra.
export function pipelineShown(groups: readonly GitlabConsoleGroup[], projectId: number, pipelineId: number): boolean {
  return groups.some((g) =>
    g.repos.some((r) => [...r.pipelines, ...r.mrs.map((m) => m.pipeline)].some((p) => p !== null && p.projectId === projectId && p.id === pipelineId))
  )
}

// El estado vigente de un pipeline en el resumen, incluido el de la barra de
// estado. null si ya no aparece.
export function findPipeline(groups: readonly GitlabConsoleGroup[], projectId: number, pipelineId: number): GitlabPipeline | null {
  for (const g of groups) {
    for (const r of g.repos) {
      for (const p of [...r.pipelines, ...r.mrs.map((m) => m.pipeline), r.branchPipeline]) if (p && p.projectId === projectId && p.id === pipelineId) return p
    }
  }
  return null
}

// Dónde es fila un pipeline: cada carpeta y repo, en el orden de los grupos. El
// mismo repo puede ir en varias carpetas. Nada para el de la barra de estado o
// uno de un repo diferido.
export function locatePipelines(groups: readonly GitlabConsoleGroup[], projectId: number, pipelineId: number): Array<{ folder: string; projectPath: string }> {
  const out: Array<{ folder: string; projectPath: string }> = []
  for (const g of groups) {
    for (const r of g.repos) {
      if (r.deferred) continue
      const rows = [...r.pipelines, ...r.mrs.map((m) => m.pipeline)]
      if (rows.some((p) => p !== null && p.projectId === projectId && p.id === pipelineId)) out.push({ folder: g.folder, projectPath: r.projectPath })
    }
  }
  return out
}

// Qué abrir para mostrar un pipeline: nada si ya se ve en algún lugar (grupo y
// repo abiertos); si no, el primero cuyo grupo ya está abierto, o el primero.
export function revealTarget<T extends { folder: string; projectPath: string }>(
  locations: readonly T[],
  groupOpen: (folder: string) => boolean,
  repoOpen: (folder: string, projectPath: string) => boolean
): T | null {
  if (locations.some((l) => groupOpen(l.folder) && repoOpen(l.folder, l.projectPath))) return null
  return locations.find((l) => groupOpen(l.folder)) ?? locations[0] ?? null
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

// Los que fallaron y los que corren, como `✗ 1 falló` y `⟳ 2 corriendo`.
function trouble(pipes: readonly GitlabPipeline[]): string[] {
  const failed = pipes.filter((p) => p.status === 'failed').length
  const running = pipes.filter((p) => isActive(p.status)).length
  const parts: string[] = []
  if (failed > 0) parts.push(`✗ ${failed} ${failed === 1 ? 'falló' : 'fallaron'}`)
  if (running > 0) parts.push(`⟳ ${running} corriendo`)
  return parts
}

// El resumen de un grupo plegado: sus repos y, de los pipelines que se verían
// al desplegarlo (los de sus MRs y sus listas), los que fallaron y los que
// corren; ✓ solo si todos pasaron.
export function groupSummary(g: GitlabConsoleGroup): string {
  const seen = new Map<string, GitlabPipeline>()
  for (const r of g.repos) {
    if (r.deferred) continue
    for (const p of [...r.mrs.map((m) => m.pipeline), ...r.pipelines]) if (p) seen.set(`${p.projectId}:${p.id}`, p)
  }
  const pipes = [...seen.values()]
  const allPassed = pipes.length > 0 && pipes.every((p) => p.status === 'success')
  return [plural(g.repos.length, 'repo', 'repos'), ...trouble(pipes), ...(allPassed ? ['✓'] : [])].join(' · ')
}

// El resumen de un repo plegado, en una línea: sus MRs con el estado de su
// pipeline, sus otros pipelines y la seguridad del más relevante.
export function repoSummary(r: GitlabRepoBlock): string {
  if (r.missing) return 'No se encontró el clon'
  if (r.error) return r.error
  if (r.mrs.length === 0 && r.pipelines.length === 0) return 'Nada en movimiento'
  const parts = r.mrs.map((m) => (m.pipeline ? `${statusIcon(m.pipeline.status).glyph} !${m.iid}` : `!${m.iid}`))
  if (r.pipelines.length > 0) parts.push(plural(r.pipelines.length, 'pipeline', 'pipelines'), ...trouble(r.pipelines))
  const withSecurity = [...r.mrs.map((m) => m.pipeline), ...r.pipelines].find((p) => p?.security)
  const security = withSecurity?.security ? securityLine(withSecurity.security) : null
  if (security) parts.push(security)
  return parts.join(' · ')
}

// ¿Hay algún pipeline a la vista que avanza solo? Uno en `manual` espera a
// alguien: no justifica consultar cada 15 s.
export function anyActive(o: GitlabOverview | null): boolean {
  if (o?.status !== 'ok') return false
  for (const g of o.groups) {
    for (const r of g.repos) {
      const pipes = [...r.pipelines, ...r.mrs.map((m) => m.pipeline), r.branchPipeline]
      if (pipes.some((p) => p && isActive(p.status))) return true
    }
  }
  return false
}
