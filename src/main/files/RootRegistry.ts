import { resolve } from 'node:path'
import { isTooBroad } from '../../shared/rootRules'
import type { runCommand } from '../exec/run'

export interface RootRegistryDeps {
  shellPids: () => Map<string, number>
  shellCwds: (pids: number[]) => Promise<Map<number, string>>
  projectRoot: (cwd: string) => Promise<string | null>
  home: string
  now?: () => number
}

const CACHE_MS = 2000

// Decide qué carpetas puede tocar el panel de herramientas: el cwd de una shell
// viva, la raíz de su proyecto o una carpeta fijada a mano. Una carpeta
// demasiado amplia se niega siempre.
export class RootRegistry {
  private readonly pinned = new Set<string>()
  private cache: { at: number; roots: Set<string> } | null = null
  private readonly now: () => number

  constructor(private readonly deps: RootRegistryDeps) {
    this.now = deps.now ?? Date.now
  }

  pin(root: string): void {
    this.pinned.add(resolve(root))
  }

  unpin(root: string): void {
    this.pinned.delete(resolve(root))
  }

  async isAllowed(root: string): Promise<boolean> {
    const r = resolve(root)
    if (isTooBroad(r, this.deps.home)) return false
    if (this.pinned.has(r)) return true
    return (await this.liveRoots()).has(r)
  }

  private async liveRoots(): Promise<Set<string>> {
    const t = this.now()
    if (this.cache && t - this.cache.at < CACHE_MS) return this.cache.roots
    const pids = [...this.deps.shellPids().values()]
    const cwds = pids.length > 0 ? await this.deps.shellCwds(pids) : new Map<number, string>()
    const roots = new Set<string>()
    for (const cwd of cwds.values()) {
      roots.add(resolve(cwd))
      const project = await this.deps.projectRoot(cwd)
      if (project) roots.add(resolve(project))
    }
    this.cache = { at: t, roots }
    return roots
  }
}

// cwd de cada proceso con `lsof -Fpn` (líneas `p<pid>` y `n<ruta>`).
export async function lsofCwds(run: typeof runCommand, pids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  if (pids.length === 0) return out
  const r = await run('lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn'], { timeoutMs: 5000 })
  let pid: number | null = null
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && pid !== null && Number.isInteger(pid)) out.set(pid, line.slice(1))
  }
  return out
}
