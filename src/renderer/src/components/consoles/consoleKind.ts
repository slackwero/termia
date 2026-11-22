import type { ConsoleState } from '../../state/consoleState'

export type ConsoleKind = 'claude' | 'shell'

// De qué es la consola, para su ícono: de Claude Code si avisó su estado o si
// claude es el proceso en primer plano; si no, una terminal.
export function consoleKind(c: Pick<ConsoleState, 'claude' | 'processName'>): ConsoleKind {
  return c.claude !== null || c.processName === 'claude' ? 'claude' : 'shell'
}
