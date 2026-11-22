import type { ListeningPort, RouterResult, RouterRule } from '../../shared/ports'
import { cleanText } from '../../shared/sanitize'
import type { ConsoleId } from '../../shared/types'
import { configErrorFor, fillPort, type ConfigResult } from '../config/localConfig'
import type { runCommand } from '../exec/run'
import type { ToolEnv } from '../exec/toolEnv'
import { parsePsParents } from '../system/pmset'
import { InvalidInputError } from '../validate'
import { consoleForPid, exposureOf, parseLsofListen } from './lsof'
import { parseRouterList } from './routerRules'

const LSOF = '/usr/sbin/lsof'
const LSOF_ARGS = ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn']
const PS = '/bin/ps'
const PS_ARGS = ['-axo', 'pid=,ppid=,comm=']
const KILL = '/bin/kill'
const SHORT_TIMEOUT_MS = 5000
const ROUTER_LIST_TIMEOUT_MS = 30_000
const ROUTER_ACTION_TIMEOUT_MS = 90_000
const NOT_CONFIGURED = 'El reenvío de puertos no está configurado'

export interface PortsServiceDeps {
  run: typeof runCommand
  tools: ToolEnv
  loadConfig: () => Promise<ConfigResult>
  shellPids: () => Map<ConsoleId, number>
}

// Puertos que escuchan en esta Mac y reenvío de puertos del router, que es un
// comando del usuario (config.json): solo se le pasan números ya validados.
export class PortsService {
  private lastPids = new Set<number>()
  private lastRules: RouterRule[] = []
  private queue: Promise<void> = Promise.resolve()
  private readonly abort = new AbortController()

  constructor(private readonly d: PortsServiceDeps) {}

  async list(): Promise<ListeningPort[]> {
    const env = await this.d.tools.env()
    const opts = { env, timeoutMs: SHORT_TIMEOUT_MS, signal: this.abort.signal }
    const [lsof, ps] = await Promise.all([
      this.d.run(LSOF, LSOF_ARGS, opts),
      this.d.run(PS, PS_ARGS, opts)
    ])
    // lsof sale con 1 cuando no hay nada escuchando; solo es fallo si hay error propio.
    if (lsof.timedOut) throw new Error('lsof tardó demasiado')
    if (lsof.canceled) throw new Error('lsof se canceló')
    if (lsof.error) throw new Error(cleanText(lsof.error, 200))
    if (lsof.code !== 0 && !lsof.stdout.trim() && lsof.stderr.trim()) {
      throw new Error(cleanText(lsof.stderr.trim().split('\n')[0], 200))
    }
    const parents = ps.error || ps.timedOut ? new Map() : parsePsParents(ps.stdout)
    const shells = this.d.shellPids()
    const ports = parseLsofListen(lsof.stdout).map(
      (p): ListeningPort => ({
        port: p.port,
        pid: p.pid,
        process: cleanText(p.process, 80),
        addresses: p.addresses.map((a) => cleanText(a, 80)),
        exposure: exposureOf(p.addresses),
        consoleId: consoleForPid(p.pid, parents, shells)
      })
    )
    this.lastPids = new Set(ports.map((p) => p.pid))
    return ports
  }

  // Solo termina procesos que salieron en el último listado.
  async kill(pid: number): Promise<void> {
    if (!this.lastPids.has(pid)) throw new InvalidInputError('ese proceso no está en la lista de puertos')
    const r = await this.d.run(KILL, ['-TERM', String(pid)], {
      env: await this.d.tools.env(),
      timeoutMs: SHORT_TIMEOUT_MS,
      signal: this.abort.signal
    })
    if (r.error || r.timedOut || r.code !== 0) {
      throw new Error(cleanText(r.stderr.trim() || r.error || 'No se pudo terminar el proceso', 200))
    }
  }

  // `error`: lo que config.json tiene mal en el reenvío, para que no parezca que simplemente no está configurado.
  async routerConfigured(): Promise<{ configured: boolean; error: string | null }> {
    const { config, error } = await this.d.loadConfig()
    return {
      configured: config.portForward !== null,
      error: config.portForward === null ? configErrorFor(error, 'puertos') : null
    }
  }

  // Las acciones del router van de una en una: dos scripts a la vez contra un
  // router lento se pisarían, y el último listado podría ser uno viejo.
  routerList(): Promise<RouterResult> {
    return this.enqueue(async () => {
      const forward = await this.forward()
      return this.runList(forward.list)
    })
  }

  routerOpen(port: number): Promise<RouterResult> {
    return this.enqueue(async () => {
      const forward = await this.forward()
      const cmd = fillPort(forward.open, port)
      if (this.coveringRules(port).some((r) => r.protected)) {
        throw new InvalidInputError('ese puerto está cubierto por una regla protegida del router')
      }
      const action = await this.runAction(cmd)
      const list = await this.runList(forward.list)
      return { ...list, ok: action.ok && list.ok, error: action.error ?? list.error, output: action.output }
    })
  }

  routerClose(port: number): Promise<RouterResult> {
    return this.enqueue(async () => {
      const forward = await this.forward()
      const cmd = fillPort(forward.close, port)
      if (!this.isClosable(port)) throw new InvalidInputError('ese puerto no es una regla cerrable de la lista')
      const action = await this.runAction(cmd)
      const list = await this.runList(forward.list)
      return { ...list, ok: action.ok && list.ok, error: action.error ?? list.error, output: action.output }
    })
  }

  // El cierre es por puerto: solo se permite si exactamente una regla del último
  // listado lo cubre y esa regla es de un solo puerto y no protegida. Cualquier
  // regla protegida que lo cubra (mismo puerto o rango) o que no se entienda lo impide.
  private isClosable(port: number): boolean {
    const covering = this.coveringRules(port)
    if (covering.some((r) => r.protected)) return false
    return covering.length === 1 && covering[0]!.externalPort === port
  }

  // Reglas del último listado que cubren el puerto (el mismo puerto o un rango).
  // Una protegida que no se entiende se da por cubierta.
  private coveringRules(port: number): RouterRule[] {
    return this.lastRules.filter((r) => {
      if (r.externalPort !== null) return r.externalPort === port
      const m = /^(\d{1,5}):(\d{1,5})$/.exec(r.external)
      if (!m) return r.protected
      return Number(m[1]) <= port && port <= Number(m[2])
    })
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job)
    this.queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  dispose(): void {
    this.abort.abort()
  }

  private async forward(): Promise<NonNullable<ConfigResult['config']['portForward']>> {
    const { config } = await this.d.loadConfig()
    if (!config.portForward) throw new InvalidInputError(NOT_CONFIGURED)
    return config.portForward
  }

  private async execute(
    spec: string[],
    timeoutMs: number
  ): Promise<{ ok: boolean; stdout: string; output: string; error: string | null }> {
    const target = await this.d.tools.resolve(spec)
    if ('error' in target) return { ok: false, stdout: '', output: '', error: cleanText(target.error, 200) }
    const r = await this.d.run(target.file, target.args, {
      env: await this.d.tools.env(),
      timeoutMs,
      signal: this.abort.signal
    })
    const output = cleanText(r.stdout.trim(), 4000)
    if (r.timedOut) return { ok: false, stdout: r.stdout, output, error: 'El comando tardó demasiado' }
    if (r.canceled) return { ok: false, stdout: r.stdout, output, error: 'El comando se canceló' }
    if (r.error) return { ok: false, stdout: r.stdout, output, error: cleanText(r.error, 200) }
    if (r.code !== 0) {
      const first = r.stderr.trim().split('\n')[0] ?? ''
      const error = cleanText(first, 200) || `El comando terminó con código ${r.code}`
      return { ok: false, stdout: r.stdout, output, error }
    }
    return { ok: true, stdout: r.stdout, output, error: null }
  }

  private runAction(spec: string[]): Promise<{ ok: boolean; output: string; error: string | null }> {
    return this.execute(spec, ROUTER_ACTION_TIMEOUT_MS)
  }

  private async runList(spec: string[]): Promise<RouterResult> {
    // Si el listado falla no se conservan reglas viejas: no se cierra nada con datos caducos.
    this.lastRules = []
    const r = await this.execute(spec, ROUTER_LIST_TIMEOUT_MS)
    if (!r.ok) return { ok: false, rules: null, other: [], output: r.output, error: r.error }
    const parsed = parseRouterList(r.stdout)
    const rules = parsed.rules.map((x) => ({
      ...x,
      proto: cleanText(x.proto, 20),
      external: cleanText(x.external, 40),
      target: cleanText(x.target, 80),
      name: cleanText(x.name, 80)
    }))
    this.lastRules = rules
    return { ok: true, rules, other: parsed.other.map((l) => cleanText(l, 200)), output: r.output, error: null }
  }
}
