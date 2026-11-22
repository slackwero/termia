export type ForgeKind = 'github' | 'gitlab'
export type PipelineState = 'success' | 'failed' | 'running' | 'pending' | 'canceled' | 'skipped' | 'manual' | 'other'
export interface ForgeJob { name: string; stage: string | null; reason: string | null; url: string | null }
export interface ForgePipeline { state: PipelineState; url: string | null; ref: string; updatedAt: string | null; failedJobs: ForgeJob[]; yamlErrors: string | null }
export interface ForgeRequest {
  number: number
  title: string
  author: string | null
  branch: string
  draft: boolean
  approved: boolean | null
  url: string
  updatedAt: string | null
  pipeline: PipelineState | null
}
export type ForgeOverview =
  | { status: 'ok'; kind: ForgeKind; repo: string; host: string; branch: string | null; current: ForgeRequest | null; pipeline: ForgePipeline | null; open: ForgeRequest[] }
  | { status: 'no-remote' | 'unsupported'; message: string }
  | { status: 'needs-auth'; kind: ForgeKind; message: string }
  | { status: 'error'; kind: ForgeKind | null; message: string }
