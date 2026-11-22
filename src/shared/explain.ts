// Lo que la interfaz le manda al proceso principal para pedir una explicación.
export interface ExplainRequest {
  commandLine: string
  exitCode: number
  cwd: string | null
  output: string
}

export type ExplainEvent =
  { requestId: string; kind: 'done'; text: string } | { requestId: string; kind: 'error'; message: string }
