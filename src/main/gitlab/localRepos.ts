import { stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { cleanText } from '../../shared/sanitize'
import type { runCommand } from '../exec/run'

const TIMEOUT_MS = 1500
const CACHE_MS = 30_000

// La ruta de un proyecto de gitlab.com (`grupo/sub/proyecto`) a partir de la
// URL de un remote: `git@host:g/p.git`, `ssh://git@host[:puerto]/g/p` o
// `https://host/g/p(.git)`. null si es de otro host o no tiene forma de proyecto.
export function gitlabProjectFromRemote(url: string, host = 'gitlab.com'): string | null {
  const u = url.trim()
  let path: string | null = null
  const scp = /^[A-Za-z0-9._-]+@([^:/]+):(?!\/)(.+)$/.exec(u)
  if (scp) {
    if (scp[1]!.toLowerCase() !== host) return null
    path = scp[2]!
  } else {
    let parsed: URL
    try {
      parsed = new URL(u)
    } catch {
      return null
    }
    if (!['ssh:', 'https:', 'http:'].includes(parsed.protocol) || parsed.hostname.toLowerCase() !== host) return null
    if (parsed.protocol !== 'ssh:' && (parsed.username || parsed.password)) return null
    try {
      path = decodeURIComponent(parsed.pathname)
    } catch {
      // Un %XX mal formado: no es la ruta de un proyecto.
      return null
    }
  }
  path = path.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/, '')
  const parts = path.split('/')
  if (parts.length < 2 || parts.some((p) => p === '' || p === '.' || p === '..' || !/^[A-Za-z0-9._-]+$/.test(p))) return null
  return parts.join('/')
}

export interface LocalRepo {
  root: string
  branch: string | null
  // la ruta en gitlab.com, o null si ningún remote es de gitlab.com
  project: string | null
}

interface Deps {
  run: typeof runCommand
  env: () => Promise<Record<string, string>>
  now?: () => number
  host?: string
  isDir?: (p: string) => Promise<boolean>
}

async function defaultIsDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

// El repo de gitlab.com de una carpeta (o de un archivo): raíz, rama y proyecto.
// Solo lee: `rev-parse`, `config --get-regexp` y `symbolic-ref`. Nunca corre
// nada que el repo configure.
export class LocalRepos {
  private readonly now: () => number
  private readonly isDir: (p: string) => Promise<boolean>
  private readonly byPath = new Map<string, { until: number; root: string | null }>()
  private readonly byRoot = new Map<string, { until: number; repo: LocalRepo }>()

  constructor(private readonly d: Deps) {
    this.now = d.now ?? Date.now
    this.isDir = d.isDir ?? defaultIsDir
  }

  async resolve(path: string): Promise<LocalRepo | null> {
    const now = this.now()
    const known = this.byPath.get(path)
    let root: string | null
    if (known && now < known.until) root = known.root
    else {
      root = await this.findRoot(path)
      this.prune(now)
      this.byPath.set(path, { until: now + CACHE_MS, root })
    }
    if (root === null) return null
    const cached = this.byRoot.get(root)
    if (cached && now < cached.until) return cached.repo
    const repo = await this.read(root)
    this.byRoot.set(root, { until: now + CACHE_MS, repo })
    return repo
  }

  private prune(now: number): void {
    for (const [k, v] of this.byPath) if (now >= v.until) this.byPath.delete(k)
    for (const [k, v] of this.byRoot) if (now >= v.until) this.byRoot.delete(k)
  }

  private async git(args: string[]): Promise<string | null> {
    const r = await this.d.run('git', args, { timeoutMs: TIMEOUT_MS, env: await this.d.env() })
    return r.code === 0 ? r.stdout : null
  }

  private async findRoot(path: string): Promise<string | null> {
    let dir = path
    for (let i = 0; i < 64; i++) {
      if (await this.isDir(dir)) break
      const parent = dirname(dir)
      if (parent === dir) return null
      dir = parent
    }
    if (!(await this.isDir(dir))) return null
    const out = await this.git(['-C', dir, 'rev-parse', '--show-toplevel'])
    const root = out?.trim()
    return root ? root : null
  }

  private async read(root: string): Promise<LocalRepo> {
    const host = this.d.host ?? 'gitlab.com'
    const remotes = (await this.git(['-C', root, 'config', '--get-regexp', '^remote\\..*\\.url$'])) ?? ''
    let origin: string | null = null
    let first: string | null = null
    for (const line of remotes.split('\n')) {
      const m = /^remote\.(.+)\.url\s+(\S+)$/.exec(line.trim())
      if (!m) continue
      const project = gitlabProjectFromRemote(m[2]!, host)
      if (!project) continue
      if (m[1] === 'origin') origin = project
      else first ??= project
    }
    const branch = (await this.git(['-C', root, 'symbolic-ref', '--quiet', '--short', 'HEAD']))?.trim()
    return { root: cleanText(root, 4096), branch: branch ? cleanText(branch, 200) : null, project: origin ?? first }
  }
}
