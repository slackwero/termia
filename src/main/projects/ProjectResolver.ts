import { execFile } from 'node:child_process'
import { projectNameFrom } from '../../shared/naming'
import type { ProjectInfo } from '../../shared/types'

export type RunGit = (cwd: string, timeoutMs: number) => Promise<string | null>

export interface ProjectResolverDeps {
  runGit: RunGit
  home: string
  timeoutMs?: number
}

const CACHE_LIMIT = 500

// Pregunta a git por la raíz del repo, sin shell y con la carpeta como argumento.
// Devuelve null si no es un repo, si git falla o si se pasa del tiempo.
export const defaultRunGit: RunGit = (cwd, timeoutMs) =>
  new Promise((resolve) => {
    execFile('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { timeout: timeoutMs }, (err, stdout) => {
      const root = String(stdout).trim()
      resolve(err || !root ? null : root)
    })
  })

// De una carpeta deduce el proyecto: la raíz del repo git que la contiene o,
// fuera de un repo, la carpeta misma. Nunca bloquea más del tiempo límite.
export class ProjectResolver {
  private readonly cache = new Map<string, ProjectInfo>()
  private readonly timeoutMs: number

  constructor(private readonly d: ProjectResolverDeps) {
    this.timeoutMs = d.timeoutMs ?? 1500
  }

  async resolve(cwd: string): Promise<ProjectInfo> {
    const cached = this.cache.get(cwd)
    if (cached) return cached
    const root = await this.gitRoot(cwd)
    const info: ProjectInfo = root
      ? { root, name: projectNameFrom(root, this.d.home), inRepo: true }
      : { root: cwd, name: projectNameFrom(cwd, this.d.home), inRepo: false }
    this.remember(cwd, info)
    return info
  }

  private gitRoot(cwd: string): Promise<string | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), this.timeoutMs)
    })
    const run = this.d.runGit(cwd, this.timeoutMs).catch(() => null)
    return Promise.race([run, timeout]).finally(() => clearTimeout(timer))
  }

  private remember(cwd: string, info: ProjectInfo): void {
    if (this.cache.size >= CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
    this.cache.set(cwd, info)
  }
}
