import { isFinal, type GitlabConsoleGroup, type PipelineReveal } from '../../../shared/gitlab'
import { progressText, STATUS_NAMES, statusIcon, type Tone } from './gitlab/gitlabFormat'
import type { GitInfo } from '../../../shared/git'

export interface GitSummary {
  branch: string
  changes: number
  changesTitle: string
  aheadBehind: string | null
  aheadBehindTitle: string | null
  operation: string | null
  conflicts: string | null
  // venció el tiempo: solo se conoce la rama
  partial: boolean
}

// Lo que la barra de estado muestra de git, ya como texto.
export function formatGitSummary(g: GitInfo): GitSummary {
  const changes = g.staged + g.unstaged + g.untracked
  const parts: string[] = []
  if (g.staged > 0) parts.push(`${g.staged} ${g.staged === 1 ? 'preparado' : 'preparados'}`)
  if (g.unstaged > 0) parts.push(`${g.unstaged} sin preparar`)
  if (g.untracked > 0) parts.push(`${g.untracked} sin seguimiento`)
  let changesTitle = parts.length > 0 ? parts.join(', ') : 'sin cambios'
  if (g.partial) changesTitle += ' (incompleto)'

  let aheadBehind: string | null = null
  let aheadBehindTitle: string | null = null
  if (g.partial || g.branch === null) {
    // Parcial no sabe de la remota; suelto no tiene rama que seguir.
  } else if (g.upstream === null) {
    aheadBehind = 'sin rama remota'
    aheadBehindTitle = 'Esta rama no sigue a ninguna rama remota (git push -u la conecta)'
  } else {
    const text: string[] = []
    const title: string[] = []
    if (g.ahead > 0) {
      text.push(`↑${g.ahead}`)
      title.push(`${g.ahead} ${g.ahead === 1 ? 'commit por enviar' : 'commits por enviar'}`)
    }
    if (g.behind > 0) {
      text.push(`↓${g.behind}`)
      title.push(`${g.behind} ${g.behind === 1 ? 'commit por recibir' : 'commits por recibir'}`)
    }
    if (text.length > 0) {
      aheadBehind = text.join(' ')
      aheadBehindTitle = `${title.join(', ')} (${g.upstream})`
    }
  }

  let operation: string | null = null
  if (g.operation) {
    operation = g.operation.toUpperCase()
    if (g.step) operation += ` ${g.step.current}/${g.step.total}`
  }

  return {
    branch: g.branch !== null ? `⎇ ${g.branch}` : `⎇ HEAD${g.commit ? ` ${g.commit}` : ''}`,
    changes,
    changesTitle,
    aheadBehind,
    aheadBehindTitle,
    operation,
    partial: g.partial,
    conflicts: g.conflicts > 0 ? `⚠ ${g.conflicts} ${g.conflicts === 1 ? 'conflicto' : 'conflictos'}` : null
  }
}

// La carpeta personal se escribe como ~.
export function shortenHome(path: string, home: string): string {
  if (!home) return path
  if (path === home) return '~'
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}

// El pipeline de la rama de la consola, para la barra de estado: sale del repo
// de su carpeta en la vista GitLab. null si no hay grupo, repo o pipeline.
export function gitlabBranchSummary(
  groups: readonly GitlabConsoleGroup[],
  consoleId: string | null,
  now: number
): { glyph: string; tone: Tone; mr: string | null; title: string; project: string; reveal: PipelineReveal } | null {
  if (consoleId === null) return null
  const repo = groups.find((g) => g.consoleIds.includes(consoleId))?.repos.find((r) => r.origin === 'folder')
  const p = repo?.branchPipeline
  if (!repo || !p) return null
  const { glyph, tone } = statusIcon(p.status)
  const mr = repo.branchMr === null ? null : `!${repo.branchMr}`
  const detail = progressText(p, now)
  const state = isFinal(p.status) ? [STATUS_NAMES[p.status], detail].filter(Boolean).join(' ') : p.progress ? `${STATUS_NAMES[p.status]}, ${detail}` : STATUS_NAMES[p.status]
  return { glyph, tone, mr, title: `Pipeline de ${p.ref}: ${state}${mr ? ` · MR ${mr}` : ''}`, project: repo.projectPath, reveal: { pipeline: p, repo: repo.name, label: mr ?? p.ref } }
}
