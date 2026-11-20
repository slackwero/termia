// Contrato entre el proceso principal, el preload y la interfaz.

export type ConsoleId = string

export interface SpawnRequest {
  cwd?: string
  cols: number
  rows: number
}

export interface SpawnResult {
  id: ConsoleId
  shellName: string
}

export interface PtyDataEvent {
  id: ConsoleId
  data: string
}

export interface PtyExitEvent {
  id: ConsoleId
  exitCode: number
}
