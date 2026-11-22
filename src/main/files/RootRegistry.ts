import { realpath } from 'node:fs/promises'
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

// Ruta canónica: resuelve enlaces simbólicos y mayúsculas. Si la carpeta no
// existe (o no se puede resolver) se queda con la ruta normalizada.
async function canonica(ruta: string): Promise<string> {
  const r = resolve(ruta)
  try {
    return await realpath(r)
  } catch {
    return r
  }
}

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

  // Se fija la ruta canónica: un enlace a otra carpeta no cambia lo permitido.
  async pin(root: string): Promise<void> {
    this.pinned.add(await canonica(root))
  }

  async unpin(root: string): Promise<void> {
    this.pinned.delete(await canonica(root))
  }

  async isAllowed(root: string): Promise<boolean> {
    // isTooBroad y la comparación se aplican a la ruta real, no a la que dio la
    // interfaz: un enlace que apunte al home o a Library no debe colarse.
    const r = await canonica(root)
    if (isTooBroad(r, await canonica(this.deps.home))) return false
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
      roots.add(await canonica(cwd))
      const project = await this.deps.projectRoot(cwd)
      if (project) roots.add(await canonica(project))
    }
    this.cache = { at: t, roots }
    return roots
  }
}

// cwd de cada proceso con `lsof -F0pn`: los campos terminan en NUL, así que un
// nombre con saltos de línea no puede fingir otro registro. Una ejecución
// fallida (código distinto de 0, error o tiempo agotado) no da ningún cwd.
export async function lsofCwds(run: typeof runCommand, pids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  if (pids.length === 0) return out
  const r = await run('lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-F0pn'], { timeoutMs: 5000 })
  if (r.error || r.timedOut || r.canceled || r.code !== 0) return out
  let pid: number | null = null
  for (const campo of r.stdout.split('\0')) {
    // Tras cada registro lsof deja un salto de línea que abre el campo siguiente.
    const f = campo.startsWith('\n') ? campo.slice(1) : campo
    if (f.startsWith('p')) pid = /^\d+$/.test(f.slice(1)) ? Number(f.slice(1)) : null
    else if (f.startsWith('n') && pid !== null) out.set(pid, f.slice(1))
  }
  return out
}
