// "prompt": la shell espera un comando. "running": corre un comando.
// "unknown": no hay integración de shell (otra shell, ssh, etc.).
// "exited": la shell terminó con error y la pestaña quedó abierta para leerlo.
export type ConsolePhase = 'prompt' | 'running' | 'unknown' | 'exited'

const MAX_ACTIVITY = 24

export function projectNameFrom(root: string, home: string): string {
  if (root === home) return '~'
  if (root === '/') return '/'
  const parts = root.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? root
}

export interface TabNameInput {
  project: string | null
  phase: ConsolePhase
  commandLine: string | null
  shellName: string
  processName: string | null
  manualName: string | null
  // El título de la sesión de Claude Code que corre en la consola, si informa uno.
  claudeTitle?: string | null
}

export interface TabName {
  project: string | null
  activity: string
  full: string
}

// El nombre de una pestaña: "<proyecto> · <actividad>", o el que puso el usuario.
export function composeTabName(i: TabNameInput): TabName {
  const activity = truncate(activityOf(i))
  if (i.manualName) return { project: null, activity, full: i.manualName }
  const full = i.project ? `${i.project} · ${activity}` : activity
  return { project: i.project, activity, full }
}

function activityOf(i: TabNameInput): string {
  if (i.phase === 'exited') return 'terminó'
  if (i.phase === 'running') return i.claudeTitle?.trim() || (i.commandLine ?? i.processName ?? i.shellName)
  if (i.phase === 'unknown') return i.processName ?? i.shellName
  return i.shellName
}

function truncate(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(oneLine)
  if (chars.length <= MAX_ACTIVITY) return oneLine
  return `${chars.slice(0, MAX_ACTIVITY).join('')}…`
}
