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
// Una raíz que no está en lo calculado hace recalcular si eso tiene más de
// esto: una consola recién abierta, o que acaba de hacer cd, se permite
// enseguida. Así una raíz negada lanza a lo sumo un lsof cada 250 ms.
const MISS_REFRESH_MS = 250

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
  // El cálculo en curso: las consultas que llegan mientras tanto lo comparten.
  private computing: Promise<Set<string> | null> | null = null
  private readonly now: () => number

  constructor(private readonly deps: RootRegistryDeps) {
    this.now = deps.now ?? Date.now
  }

  // Se fija la ruta canónica (un enlace a otra carpeta no cambia lo permitido) y
  // se devuelve: es la clave para soltarla después.
  async pin(root: string): Promise<string> {
    const key = await canonica(root)
    this.pinned.add(key)
    return key
  }

  // Suelta la clave que devolvió pin, tal cual: resolverla de nuevo daría otra
  // si la carpeta se movió o el enlace cambió, y el pin quedaría colgado.
  unpin(key: string): void {
    this.pinned.delete(key)
  }

  async isAllowed(root: string): Promise<boolean> {
    // isTooBroad y la comparación se aplican a la ruta real, no a la que dio la
    // interfaz: un enlace que apunte al home o a Library no debe colarse.
    const r = await canonica(root)
    if (isTooBroad(r, await canonica(this.deps.home))) return false
    if (this.pinned.has(r)) return true
    const cached = this.cache && this.now() - this.cache.at < CACHE_MS ? this.cache : null
    if (cached?.roots.has(r)) return true
    // Sin caché, vencida o vieja de más de 250 ms: se recalcula una vez. Una
    // negativa nunca se guarda: solo lo calculado desde las shells vivas.
    if (cached && this.now() - cached.at < MISS_REFRESH_MS) return false
    return (await this.refresh())?.has(r) ?? false
  }

  // Recalcula las raíces de las shells vivas. Una sola consulta a la vez: las
  // demás esperan esa. Si falla devuelve null y no se guarda nada, así la
  // siguiente vuelve a intentar.
  private refresh(): Promise<Set<string> | null> {
    this.computing ??= this.compute().finally(() => {
      this.computing = null
    })
    return this.computing
  }

  private async compute(): Promise<Set<string> | null> {
    const t = this.now()
    const pids = [...this.deps.shellPids().values()]
    let cwds: Map<number, string>
    try {
      cwds = pids.length > 0 ? await this.deps.shellCwds(pids) : new Map<number, string>()
    } catch {
      return null
    }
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

const LSOF = '/usr/sbin/lsof'
// runCommand reemplaza el entorno entero. Sin LC_ALL UTF-8 (la app abierta desde
// el Finder no trae LANG) lsof escapa los bytes no ASCII y `diseño` llega como
// `dise\xc3\xb1o`.
const LSOF_ENV = { LC_ALL: 'en_US.UTF-8', PATH: '/usr/sbin:/usr/bin:/bin' }

// cwd de cada proceso con `lsof -F0pn`: los campos terminan en NUL, así que un
// nombre con saltos de línea no puede fingir otro registro. lsof sale con
// código 1 si algún pid pedido ya no existe, pero igual imprime los demás: solo
// un error, el tiempo agotado o la cancelación se tratan como fallo (se lanza,
// para que nadie guarde en caché un resultado vacío). Se conservan solo los
// pids pedidos.
export async function lsofCwds(run: typeof runCommand, pids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  if (pids.length === 0) return out
  const pedidos = new Set(pids)
  const r = await run(LSOF, ['-a', '-d', 'cwd', '-p', pids.join(','), '-F0pn'], { timeoutMs: 5000, env: LSOF_ENV })
  if (r.error || r.timedOut || r.canceled) throw new Error('lsof falló')
  let pid: number | null = null
  for (const campo of r.stdout.split('\0')) {
    // Tras cada registro lsof deja un salto de línea que abre el campo siguiente.
    const f = campo.startsWith('\n') ? campo.slice(1) : campo
    if (f.startsWith('p')) pid = /^\d+$/.test(f.slice(1)) ? Number(f.slice(1)) : null
    else if (f.startsWith('n') && pid !== null && pedidos.has(pid)) out.set(pid, f.slice(1))
  }
  return out
}
