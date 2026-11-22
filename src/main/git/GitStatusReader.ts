import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { GitInfo, GitOperation } from '../../shared/git'
import { cleanText } from '../../shared/sanitize'
import type { runCommand } from '../exec/run'
import { parsePorcelainV2 } from './parseStatus'

const STATUS_TIMEOUT_MS = 3000
const ROOT_TIMEOUT_MS = 1500
// Mientras tanto, dos lecturas seguidas comparten el resultado.
const FRESH_MS = 1000
// Una raíz donde `status` venció no se vuelve a consultar durante este tiempo.
const PARTIAL_MS = 60_000
// Tras un fallo que no es de tiempo, la raíz responde null este tiempo.
const FAILURE_MS = 5000

// Los nombres de rama vienen del repo: se limpian antes de llegar a la interfaz.
const cleanRef = (x: string | null): string | null => (x === null ? null : cleanText(x, 200) || null)

interface Deps {
  run: typeof runCommand
  env: () => Promise<Record<string, string>>
  now?: () => number
  exists?: (p: string) => Promise<boolean>
  readText?: (p: string) => Promise<string | null>
}

interface Entry {
  until: number
  info: GitInfo | null
}

async function defaultExists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

async function defaultReadText(p: string): Promise<string | null> {
  try {
    return await readFile(p, 'utf8')
  } catch {
    return null
  }
}

// Lee el estado de git de una carpeta. Nunca ejecuta lo que el repo configure
// (fsmonitor) ni toma bloqueos opcionales, y limita el tiempo de cada consulta.
export class GitStatusReader {
  private readonly now: () => number
  private readonly exists: (p: string) => Promise<boolean>
  private readonly readText: (p: string) => Promise<string | null>
  private readonly cache = new Map<string, Entry>()
  private readonly inflight = new Map<string, Promise<GitInfo | null>>()

  constructor(private readonly d: Deps) {
    this.now = d.now ?? Date.now
    this.exists = d.exists ?? defaultExists
    this.readText = d.readText ?? defaultReadText
  }

  // `fresh` salta los cachés de 1 s y de 5 s: se usa cuando algo acaba de cambiar
  // (un prompt nuevo). El parcial de 60 s se respeta siempre: un repo donde
  // `status` vence no debe relanzarse.
  async read(cwd: string, opts: { fresh?: boolean } = {}): Promise<GitInfo | null> {
    const env = await this.d.env()
    const top = await this.d.run('git', ['-C', cwd, 'rev-parse', '--show-toplevel', '--absolute-git-dir'], {
      timeoutMs: ROOT_TIMEOUT_MS,
      env
    })
    if (top.code !== 0) return null
    const [root, gitDir] = top.stdout.split('\n').map((s) => s.trim())
    if (!root || !gitDir) return null

    const usable = (): Entry | undefined => {
      const cached = this.cache.get(root)
      if (!cached || this.now() >= cached.until) return undefined
      return !opts.fresh || cached.info?.partial ? cached : undefined
    }
    const hit = usable()
    if (hit) return hit.info
    const pending = this.inflight.get(root)
    if (pending) {
      if (!opts.fresh) return pending
      // Esa consulta pudo empezar antes del cambio: se espera y se corre una más.
      await pending.catch(() => null)
      const after = usable()
      if (after) return after.info
      const another = this.inflight.get(root)
      if (another) return another
    }
    const p = this.load(root, gitDir, env).finally(() => this.inflight.delete(root))
    this.inflight.set(root, p)
    return p
  }

  private async load(root: string, gitDir: string, env: Record<string, string>): Promise<GitInfo | null> {
    const status = await this.d.run(
      'git',
      [
        '--no-optional-locks',
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.untrackedCache=false',
        '-C',
        root,
        'status',
        '--porcelain=v2',
        '--branch'
      ],
      { timeoutMs: STATUS_TIMEOUT_MS, env }
    )
    const { operation, step } = await this.operation(gitDir)

    if (status.timedOut) {
      const head = await this.d.run('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'], {
        timeoutMs: ROOT_TIMEOUT_MS,
        env
      })
      const name = head.code === 0 ? head.stdout.trim() : ''
      const info: GitInfo = {
        root: cleanText(root, 4096),
        branch: name && name !== 'HEAD' ? cleanRef(name) : null,
        commit: null,
        upstream: null,
        ahead: 0,
        behind: 0,
        staged: 0,
        unstaged: 0,
        untracked: 0,
        conflicts: 0,
        operation,
        step,
        partial: true
      }
      this.store(root, PARTIAL_MS, info)
      return info
    }
    if (status.code !== 0) {
      this.store(root, FAILURE_MS, null)
      return null
    }

    const parsed = parsePorcelainV2(status.stdout)
    const info: GitInfo = {
      root: cleanText(root, 4096),
      ...parsed,
      branch: cleanRef(parsed.branch),
      upstream: cleanRef(parsed.upstream),
      operation,
      step,
      partial: false
    }
    this.store(root, FRESH_MS, info)
    return info
  }

  // Guarda un resultado y borra los vencidos, para que el caché no crezca con las raíces que ya no se usan.
  private store(root: string, ms: number, info: GitInfo | null): void {
    const now = this.now()
    for (const [k, e] of this.cache) if (now >= e.until) this.cache.delete(k)
    this.cache.set(root, { until: now + ms, info })
  }

  // La operación en curso se deduce de los archivos de la carpeta git.
  private async operation(gitDir: string): Promise<{ operation: GitOperation | null; step: GitInfo['step'] }> {
    const num = async (file: string): Promise<number | null> => {
      const n = Number((await this.readText(file))?.trim())
      return Number.isFinite(n) && n > 0 ? n : null
    }
    const stepOf = async (dir: string, cur: string, end: string): Promise<GitInfo['step']> => {
      const current = await num(join(gitDir, dir, cur))
      const total = await num(join(gitDir, dir, end))
      return current !== null && total !== null ? { current, total } : null
    }
    if (await this.exists(join(gitDir, 'rebase-merge'))) {
      return { operation: 'rebase', step: await stepOf('rebase-merge', 'msgnum', 'end') }
    }
    if (await this.exists(join(gitDir, 'rebase-apply'))) {
      return { operation: 'rebase', step: await stepOf('rebase-apply', 'next', 'last') }
    }
    const files: Array<[string, GitOperation]> = [
      ['MERGE_HEAD', 'merge'],
      ['CHERRY_PICK_HEAD', 'cherry-pick'],
      ['REVERT_HEAD', 'revert'],
      ['BISECT_LOG', 'bisect']
    ]
    for (const [f, op] of files) {
      if (await this.exists(join(gitDir, f))) return { operation: op, step: null }
    }
    return { operation: null, step: null }
  }
}
