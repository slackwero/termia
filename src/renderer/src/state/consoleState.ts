import type { ConsolePhase } from '../../../shared/naming'
import type { ConsoleId, ProjectInfo } from '../../../shared/types'

// Lo que TermIA sabe de cada consola. Sale de las marcas de la integración de
// shell (OSC 133, 7 y 633), del proceso en primer plano y de lo que hace el usuario.
export interface ConsoleState {
  id: ConsoleId
  shellName: string
  cwd: string | null
  phase: ConsolePhase
  commandLine: string | null
  commandStartedAt: number | null
  lastExitCode: number | null
  processName: string | null
  project: ProjectInfo | null
  manualName: string | null
  typedSincePrompt: boolean
}

export type ConsoleEvent =
  | { type: 'promptStart' }
  | { type: 'commandStart'; at: number }
  | { type: 'commandEnd'; exitCode: number }
  | { type: 'cwd'; cwd: string }
  | { type: 'commandLine'; commandLine: string }
  | { type: 'project'; project: ProjectInfo }
  | { type: 'process'; name: string | null }
  | { type: 'rename'; name: string | null }
  | { type: 'userInput' }

export function initialConsoleState(id: ConsoleId, shellName: string): ConsoleState {
  return {
    id,
    shellName,
    cwd: null,
    phase: 'unknown',
    commandLine: null,
    commandStartedAt: null,
    lastExitCode: null,
    processName: null,
    project: null,
    manualName: null,
    typedSincePrompt: false
  }
}

export function consoleReducer(s: ConsoleState, e: ConsoleEvent): ConsoleState {
  switch (e.type) {
    case 'promptStart':
      return { ...s, phase: 'prompt', commandLine: null, commandStartedAt: null, processName: null, typedSincePrompt: false }
    case 'commandStart':
      return { ...s, phase: 'running', commandStartedAt: e.at }
    case 'commandEnd':
      return { ...s, lastExitCode: e.exitCode }
    case 'cwd':
      return s.cwd === e.cwd ? s : { ...s, cwd: e.cwd }
    case 'commandLine':
      return { ...s, commandLine: e.commandLine }
    case 'project':
      return { ...s, project: e.project }
    case 'process':
      return s.processName === e.name ? s : { ...s, processName: e.name }
    case 'rename': {
      const name = e.name?.trim() || null
      return { ...s, manualName: name }
    }
    case 'userInput':
      return s.typedSincePrompt ? s : { ...s, typedSincePrompt: true }
  }
}

// Clic en una ruta: `cd` en la consola activa solo si está en el prompt y el
// usuario no dejó nada escrito. Si no, la ruta se abre en una consola nueva.
export function routeClickAction(s: ConsoleState | null, forceNew: boolean): 'cd' | 'new' {
  if (forceNew || !s) return 'new'
  return s.phase === 'prompt' && !s.typedSincePrompt ? 'cd' : 'new'
}

// Una consola está ocupada si corre un comando o, sin integración, si el
// proceso en primer plano no es la shell.
export function isBusy(s: ConsoleState): boolean {
  if (s.phase === 'running') return true
  if (s.phase === 'unknown') return !!s.processName && s.processName !== s.shellName
  return false
}

export function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`
}
