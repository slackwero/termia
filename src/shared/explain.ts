// Lo que la interfaz le manda al proceso principal para pedir una explicación.
export interface ExplainRequest {
  commandLine: string
  exitCode: number
  cwd: string | null
  output: string
}

// Un job de CI de GitLab que falló: el proceso principal arma esto con el final
// de su log, que baja él mismo.
export interface JobExplainRequest {
  project: string
  job: string
  stage: string
  ref: string
  log: string
}

export type ExplainEvent =
  { requestId: string; kind: 'done'; text: string } | { requestId: string; kind: 'error'; message: string }
