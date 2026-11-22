import type { ForgeJob, ForgeOverview, ForgePipeline, ForgeRequest, PipelineState } from '../../shared/forge'
import { cleanText } from '../../shared/sanitize'
import type { runCommand } from '../exec/run'
import { asList, ISO_OR_NULL, isRecord, safeUrl, text } from '../gitlab/common'

const TIMEOUT_MS = 15_000
const HOST = 'github.com'
const NEEDS_GH = 'Instala gh y corre gh auth login para ver los PR'
const NEEDS_LOGIN = 'Corre gh auth login para ver los PR'

interface Deps {
  run: typeof runCommand
  ghBin: string
  env: Record<string, string>
}

function checksState(rollup: unknown): PipelineState | null {
  const items = asList(rollup)
  if (items.length === 0) return null
  let running = false
  for (const c of items) {
    const conclusion = String(c.conclusion ?? c.state ?? '').toUpperCase()
    if (['FAILURE', 'ERROR', 'TIMED_OUT', 'STARTUP_FAILURE'].includes(conclusion)) return 'failed'
    const status = String(c.status ?? '').toUpperCase()
    if (conclusion === 'PENDING' || (status && status !== 'COMPLETED')) running = true
  }
  return running ? 'running' : 'success'
}

function toRequest(p: Record<string, unknown>): ForgeRequest | null {
  const url = safeUrl(p.url, HOST)
  const number = p.number
  const branch = text(p.headRefName, 200)
  if (!url || typeof number !== 'number' || !Number.isInteger(number) || !branch) return null
  const decision = String(p.reviewDecision ?? '')
  return {
    number,
    title: cleanText(p.title, 200),
    author: isRecord(p.author) ? text(p.author.login, 80) : null,
    branch,
    draft: p.isDraft === true,
    approved: decision === 'APPROVED' ? true : decision === 'CHANGES_REQUESTED' || decision === 'REVIEW_REQUIRED' ? false : null,
    url,
    updatedAt: ISO_OR_NULL(p.updatedAt),
    pipeline: checksState(p.statusCheckRollup)
  }
}

function runState(status: string, conclusion: string): PipelineState {
  if (status === 'completed') {
    if (conclusion === 'success') return 'success'
    if (conclusion === 'failure' || conclusion === 'timed_out' || conclusion === 'startup_failure') return 'failed'
    if (conclusion === 'cancelled') return 'canceled'
    if (conclusion === 'skipped') return 'skipped'
    if (conclusion === 'action_required') return 'manual'
    return 'other'
  }
  if (status === 'in_progress') return 'running'
  if (['queued', 'waiting', 'pending', 'requested'].includes(status)) return 'pending'
  return 'other'
}

type Parsed = { ok: true; data: unknown } | { ok: false; overview: ForgeOverview }

async function gh(d: Deps, args: string[]): Promise<Parsed> {
  const r = await d.run(d.ghBin, args, { timeoutMs: TIMEOUT_MS, env: d.env })
  if (r.error) return { ok: false, overview: { status: 'needs-auth', kind: 'github', message: NEEDS_GH } }
  if (r.timedOut) return { ok: false, overview: { status: 'error', kind: 'github', message: 'gh tardó demasiado en responder' } }
  if (r.code !== 0) {
    const err = `${r.stderr}\n${r.stdout}`
    if (/not logged|auth/i.test(err)) {
      return { ok: false, overview: { status: 'needs-auth', kind: 'github', message: NEEDS_LOGIN } }
    }
    return { ok: false, overview: { status: 'error', kind: 'github', message: cleanText(r.stderr, 300) || 'gh falló' } }
  }
  try {
    return { ok: true, data: JSON.parse(r.stdout) as unknown }
  } catch {
    return { ok: false, overview: { status: 'error', kind: 'github', message: 'gh devolvió una respuesta que no se entiende' } }
  }
}

async function branchPipeline(d: Deps, repo: string, branch: string): Promise<ForgePipeline | null> {
  const list = await gh(d, ['run', 'list', '--repo', repo, '--branch', branch, '--limit', '1', '--json', 'databaseId,status,conclusion,url,headBranch,updatedAt'])
  if (!list.ok) return null
  const run = asList(list.data)[0]
  if (!run) return null
  const state = runState(String(run.status ?? ''), String(run.conclusion ?? ''))
  const failedJobs: ForgeJob[] = []
  if (state === 'failed' && typeof run.databaseId === 'number') {
    const view = await gh(d, ['run', 'view', String(run.databaseId), '--repo', repo, '--json', 'jobs'])
    if (view.ok && isRecord(view.data)) {
      for (const job of asList(view.data.jobs)) {
        if (job.conclusion !== 'failure') continue
        const step = asList(job.steps).find((s) => s.conclusion === 'failure')
        failedJobs.push({
          name: cleanText(job.name, 120),
          stage: null,
          reason: step ? text(step.name, 200) : null,
          url: safeUrl(job.url, HOST)
        })
      }
    }
  }
  return {
    state,
    url: safeUrl(run.url, HOST),
    ref: text(run.headBranch, 200) ?? branch,
    updatedAt: ISO_OR_NULL(run.updatedAt),
    failedJobs,
    yamlErrors: null
  }
}

export async function githubOverview(d: Deps, repo: string, branch: string | null): Promise<ForgeOverview> {
  const prs = await gh(d, [
    'pr', 'list', '--repo', repo, '--state', 'open', '--limit', '30',
    '--json', 'number,title,headRefName,author,isDraft,url,updatedAt,reviewDecision,statusCheckRollup'
  ])
  if (!prs.ok) return prs.overview
  const open = asList(prs.data).map(toRequest).filter((x): x is ForgeRequest => x !== null)
  const pipeline = branch ? await branchPipeline(d, repo, branch) : null
  return {
    status: 'ok',
    kind: 'github',
    repo,
    host: HOST,
    branch: branch ? cleanText(branch, 200) : null,
    current: branch ? (open.find((p) => p.branch === branch) ?? null) : null,
    pipeline,
    open
  }
}
