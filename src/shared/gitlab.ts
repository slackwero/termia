// La vista GitLab: lo que se mueve en los repos de las consolas abiertas.

export type PipelineStatus =
  | 'created'
  | 'waiting_for_resource'
  | 'preparing'
  | 'pending'
  | 'running'
  | 'success'
  | 'failed'
  | 'canceled'
  | 'skipped'
  | 'manual'
  | 'scheduled'
  | 'unknown'

export const PIPELINE_STATUSES: readonly PipelineStatus[] = [
  'created',
  'waiting_for_resource',
  'preparing',
  'pending',
  'running',
  'success',
  'failed',
  'canceled',
  'skipped',
  'manual',
  'scheduled',
  'unknown'
]

// Un pipeline en uno de estos estados ya no cambia.
export const FINAL_STATUSES: readonly PipelineStatus[] = ['success', 'failed', 'canceled', 'skipped']

export const isFinal = (s: PipelineStatus): boolean => FINAL_STATUSES.includes(s)

// Un pipeline en uno de estos estados avanza solo; uno en `manual` o
// `scheduled` espera a alguien y no hace falta consultarlo seguido.
export const ACTIVE_STATUSES: readonly PipelineStatus[] = ['created', 'waiting_for_resource', 'preparing', 'pending', 'running']

export const isActive = (s: PipelineStatus): boolean => ACTIVE_STATUSES.includes(s)

export type Severity = 'critical' | 'high' | 'medium' | 'low'

export interface SecurityCounts {
  critical: number
  high: number
  medium: number
  low: number
  // pasan de los 1000 hallazgos que se cuentan
  more?: boolean
}

export interface GitlabJob {
  id: number
  name: string
  stage: string
  status: PipelineStatus
  url: string | null
  // un job que dispara un pipeline hijo: no tiene log propio
  kind?: 'bridge'
}

export interface GitlabPipeline {
  id: number
  projectId: number
  ref: string
  status: PipelineStatus
  url: string | null
  updatedAt: string | null
  finishedAt: string | null
  // null si no se pidieron los jobs (un pipeline terminado sin fallas)
  progress: { done: number; total: number; stage: string | null } | null
  failedJobs: GitlabJob[]
  // null: sin hallazgos, o GitLab no los da para este proyecto
  security: SecurityCounts | null
}

// Sale solo de `detailed_merge_status` de GitLab.
export type MergeState =
  | 'mergeable'
  | 'conflict'
  | 'draft'
  | 'approvals'
  | 'discussions'
  | 'pipeline-running'
  | 'pipeline-failed'
  | 'checking'
  | 'other'

export interface GitlabMrItem {
  iid: number
  title: string
  source: string
  target: string
  url: string | null
  state: MergeState
  pipeline: GitlabPipeline | null
}

// De dónde salió el repo: la carpeta de la consola, lo que tocó Claude o un seguido a mano.
export type RepoOrigin = 'folder' | 'claude' | 'manual'

export interface GitlabRepoBlock {
  projectPath: string
  projectId: number | null
  name: string
  origin: RepoOrigin
  clone: string | null
  branch: string | null
  lastActive: number
  // seguido a mano cuyo clon ya no existe o dejó de ser de gitlab.com
  missing: boolean
  // fuera del tope de repos por grupo: sin datos hasta desplegar
  deferred: boolean
  error: string | null
  mrs: GitlabMrItem[]
  // pipelines que no son de un MR
  pipelines: GitlabPipeline[]
  // para la barra de estado
  branchPipeline: GitlabPipeline | null
  branchMr: number | null
}

// Un pipeline que se pidió mostrar en la vista (clic en un aviso o en la barra
// de estado). Lleva lo necesario para dibujarlo aunque no sea una fila.
export interface PipelineReveal {
  pipeline: GitlabPipeline
  // nombre corto del proyecto
  repo: string
  // `!34` o la rama
  label: string
}

export interface GitlabConsoleGroup {
  folder: string
  consoleIds: string[]
  repos: GitlabRepoBlock[]
}

export interface SecurityFinding {
  title: string
  severity: Severity
  scanner: string | null
  file: string | null
  url: string | null
}

export interface PipelineBridge {
  job: GitlabJob
  downstream: { projectId: number; pipelineId: number; status: PipelineStatus; url: string | null } | null
}

export interface PipelineDetail {
  stages: { name: string; jobs: GitlabJob[] }[]
  bridges: PipelineBridge[]
}

// Los hallazgos de seguridad de un pipeline terminado, cada uno con su enlace.
export interface PipelineFindings {
  findings: SecurityFinding[]
  // hay más que los de la lista (pasan de 1000)
  more: boolean
}

export type GitlabOverview =
  | { status: 'disconnected'; canConnect: boolean; configError: string | null } // canConnect: config.json tiene gitlab.aplicacion; configError: lo que está mal en su sección gitlab
  | { status: 'rejected'; canConnect: boolean; configError: string | null } // la conexión guardada ya no sirve (vencida o revocada)
  | { status: 'ok'; user: string; via: 'oauth' | 'pat'; canConnect: boolean; groups: GitlabConsoleGroup[] }
  | { status: 'error'; user: string | null; via: 'oauth' | 'pat' | null; canConnect: boolean; message: string }

export type GitlabConnectResult = { ok: true; overview: GitlabOverview } | { ok: false; message: string }
