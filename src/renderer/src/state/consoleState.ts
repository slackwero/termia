import type { GitInfo } from '../../../shared/git'
import type { ConsolePhase } from '../../../shared/naming'
import type { ConsoleId, ProjectInfo } from '../../../shared/types'
import type { ProgramStatus } from '../terminal/claudeStatus'
import { nextClaude, type ClaudeState } from './claude'

// Un secreto del Llavero cargado en la consola: la variable y el nombre del
// secreto. Nunca el valor: la interfaz no lo conoce.
export interface LoadedSecret {
  variable: string
  name: string
}

// Lo que TermIA sabe de cada consola. Sale de las marcas de la integración de
// shell (OSC 133, 7 y 633), del proceso en primer plano y de lo que hace el usuario.
export interface ConsoleState {
  id: ConsoleId
  shellName: string
  // Identifica las marcas de la integración de esta consola.
  nonce: string
  cwd: string | null
  phase: ConsolePhase
  commandLine: string | null
  commandStartedAt: number | null
  lastExitCode: number | null
  processName: string | null
  project: ProjectInfo | null
  manualName: string | null
  // Fijada: su pestaña va al principio de la tira y arriba en Consolas.
  pinned: boolean
  typedSincePrompt: boolean
  // Lo tecleado mientras corre un comando queda en la tty y zsh lo pone en la
  // línea del prompt siguiente: ese prompt no está limpio.
  typedDuringCommand: boolean
  // Lo que avisa la integración con la marca 633;S en cada prompt.
  secrets: LoadedSecret[]
  // Lo que informa el Claude Code que corre en la consola (OSC 7501).
  claude: ClaudeState | null
  // El estado de git de la carpeta actual; null fuera de un repositorio.
  git: GitInfo | null
  // El último comando que terminó. Persiste entre prompts: la barra de estado y
  // «Explicar» lo usan después de que la shell vuelve al prompt.
  lastCommand: LastCommand | null
}

export interface LastCommand {
  commandLine: string | null
  exitCode: number
  durationMs: number | null
}

export type ConsoleEvent =
  | { type: 'promptStart' }
  | { type: 'commandStart'; at: number }
  | { type: 'commandEnd'; exitCode: number; at: number }
  | { type: 'cwd'; cwd: string }
  | { type: 'commandLine'; commandLine: string }
  | { type: 'project'; project: ProjectInfo }
  | { type: 'process'; name: string | null }
  | { type: 'rename'; name: string | null }
  | { type: 'userInput' }
  | { type: 'exited'; exitCode: number }
  | { type: 'secrets'; secrets: LoadedSecret[] }
  | { type: 'claudeStatus'; status: ProgramStatus }
  | { type: 'claudeSeen' }
  | { type: 'git'; git: GitInfo | null }

export function initialConsoleState(id: ConsoleId, shellName: string, nonce = ''): ConsoleState {
  return {
    id,
    shellName,
    nonce,
    cwd: null,
    phase: 'unknown',
    commandLine: null,
    commandStartedAt: null,
    lastExitCode: null,
    processName: null,
    project: null,
    manualName: null,
    pinned: false,
    typedSincePrompt: false,
    typedDuringCommand: false,
    secrets: [],
    claude: null,
    git: null,
    lastCommand: null
  }
}

export function consoleReducer(s: ConsoleState, e: ConsoleEvent): ConsoleState {
  // Una shell que terminó no vuelve: el aviso de salida puede llegar antes de que
  // xterm.js procese la salida anterior, y esas marcas no deben revivirla.
  if (s.phase === 'exited' && e.type !== 'rename') return s
  switch (e.type) {
    case 'promptStart':
      return {
        ...s,
        phase: 'prompt',
        commandLine: null,
        commandStartedAt: null,
        processName: null,
        typedSincePrompt: s.typedDuringCommand,
        typedDuringCommand: false,
        // La shell volvió al prompt: el Claude de esta consola terminó, avise o no.
        claude: null
      }
    case 'commandStart':
      return { ...s, phase: 'running', commandStartedAt: e.at }
    case 'commandEnd':
      return {
        ...s,
        lastExitCode: e.exitCode,
        lastCommand: {
          commandLine: s.commandLine,
          exitCode: e.exitCode,
          durationMs: s.commandStartedAt === null ? null : e.at - s.commandStartedAt
        }
      }
    case 'cwd': {
      if (s.cwd === e.cwd) return s
      // Fuera de la raíz del repositorio, su estado ya no vale.
      const git = s.git && isInside(e.cwd, s.git.root) ? s.git : null
      return { ...s, cwd: e.cwd, git }
    }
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
      if (s.phase === 'running') return s.typedDuringCommand ? s : { ...s, typedDuringCommand: true }
      return s.typedSincePrompt ? s : { ...s, typedSincePrompt: true }
    case 'exited':
      return { ...s, phase: 'exited', lastExitCode: e.exitCode, commandLine: null, processName: null, secrets: [], claude: null }
    case 'secrets':
      return sameSecrets(s.secrets, e.secrets) ? s : { ...s, secrets: e.secrets }
    case 'claudeStatus': {
      const claude = nextClaude(s.claude, e.status)
      return claude === s.claude ? s : { ...s, claude }
    }
    case 'git':
      return sameGit(s.git, e.git) ? s : { ...s, git: e.git }
    case 'claudeSeen':
      return s.claude && !s.claude.seen ? { ...s, claude: { ...s.claude, seen: true } } : s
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

function isInside(path: string, root: string): boolean {
  return path === root || path.startsWith(root.endsWith('/') ? root : `${root}/`)
}

function sameGit(a: GitInfo | null, b: GitInfo | null): boolean {
  if (a === null || b === null) return a === b
  return JSON.stringify(a) === JSON.stringify(b)
}

function sameSecrets(a: LoadedSecret[], b: LoadedSecret[]): boolean {
  return a.length === b.length && a.every((x, i) => x.variable === b[i]?.variable && x.name === b[i]?.name)
}

// El texto de la llave de la pestaña.
export function secretsLabel(secrets: LoadedSecret[]): string {
  return `Secretos cargados: ${secrets.map((x) => `${x.variable} (${x.name})`).join(', ')}`
}

// «Explicar» se ofrece en el prompt, tras un comando que falló. El 130 es
// Ctrl-C: el usuario lo cortó, no hay error que explicar.
export function canExplain(s: ConsoleState): boolean {
  const last = s.lastCommand
  return s.phase === 'prompt' && last !== null && last.exitCode !== 0 && last.exitCode !== 130
}

// "Descargar" escribe un comando en la consola: solo si está en el prompt y el
// usuario no dejó nada escrito, la misma regla que decide si una ruta hace cd.
export function canUnloadSecrets(s: ConsoleState): boolean {
  return s.secrets.length > 0 && s.phase === 'prompt' && !s.typedSincePrompt
}
