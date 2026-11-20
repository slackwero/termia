import type { ConsoleId, PtyDataEvent, PtyExitEvent, SpawnRequest, SpawnResult } from './types'

// La API que el preload expone como window.termia. Es la única forma en que la
// interfaz habla con el proceso principal.

export type Unsubscribe = () => void

export interface TermiaPtyApi {
  spawn(r: SpawnRequest): Promise<SpawnResult>
  write(id: ConsoleId, data: string): void
  resize(id: ConsoleId, cols: number, rows: number): void
  kill(id: ConsoleId): void
  ack(id: ConsoleId, chars: number): void
  foregroundProcess(id: ConsoleId): Promise<string | null>
  onData(cb: (e: PtyDataEvent) => void): Unsubscribe
  onExit(cb: (e: PtyExitEvent) => void): Unsubscribe
}

export interface TermiaApi {
  pty: TermiaPtyApi
}
