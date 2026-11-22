import type { DockerContainer, ListeningPort, RouterResult, RouterRule } from '../../shared/ports'
import { coveringRules } from '../../shared/routerCoverage'
import { cleanText } from '../../shared/sanitize'
import type { ConsoleId } from '../../shared/types'
import { configErrorFor, fillPort, type ConfigResult } from '../config/localConfig'
import type { runCommand } from '../exec/run'
import type { ToolEnv } from '../exec/toolEnv'
import { InvalidInputError } from '../validate'
import { classifyPort, isDockerBackend, parseDockerPs, parsePsProcs, type ProcInfo } from './classify'
import { consoleForPid, exposureOf, parseLsofListen } from './lsof'
import { parseRouterList } from './routerRules'

const LSOF = '/usr/sbin/lsof'
const LSOF_ARGS = ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn']
const PS = '/bin/ps'
const PS_ARGS = ['-axo', 'pid=,ppid=,tty=,comm=']
const KILL = '/bin/kill'
const DOCKER_PS_ARGS = ['ps', '--format', '{{.Names}}\t{{.Image}}\t{{.Ports}}']
const SHORT_TIMEOUT_MS = 5000
const DOCKER_STOP_TIMEOUT_MS = 30_000
const ROUTER_LIST_TIMEOUT_MS = 30_000
const ROUTER_ACTION_TIMEOUT_MS = 90_000
const NOT_CONFIGURED = 'El reenvío de puertos no está configurado'

export interface PortsServiceDeps {
  run: typeof runCommand
  tools: ToolEnv
  loadConfig: () => Promise<ConfigResult>
  shellPids: () => Map<ConsoleId, number>
  dockerBin?: string // solo pruebas: un docker falso
  localAddresses: () => string[] // IPv4 de esta Mac, para saber qué reglas apuntan aquí
  now: () => number
}

// Puertos que escuchan en esta Mac y reenvío de puertos del router, que es un
// comando del usuario (config.json): solo se le pasan números ya validados.
export class PortsService {
  private lastKillable = new Map<string, string>() // `pid:puerto` → nombre del proceso que se mostró
  private lastContainers = new Set<string>()
  private lastRules: RouterRule[] = []
  private lastRead: RouterResult | null = null
  private lastAction: { output: string; error: string | null } | null = null
  private pendingList: Promise<RouterResult> | null = null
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
    const procs: Map<number, ProcInfo> = ps.error || ps.timedOut ? new Map() : parsePsProcs(ps.stdout)
    const shells = this.d.shellPids()
    const listening = parseLsofListen(lsof.stdout)
    const isDocker = (pid: number, process: string): boolean => isDockerBackend(process, procs.get(pid)?.comm ?? '')
    const containers = listening.some((p) => isDocker(p.pid, p.process)) ? await this.containers(env) : new Map()
    const ports = listening.map((p): ListeningPort => {
      const consoleId = consoleForPid(p.pid, procs, shells)
      const c = classifyPort({
        process: p.process,
        consoleId,
        proc: procs.get(p.pid),
        container: containers.get(p.port),
        dockerBackend: isDocker(p.pid, p.process)
      })
      return {
        port: p.port,
        pid: p.pid,
        process: cleanText(p.process, 80),
        addresses: p.addresses.map((a) => cleanText(a, 80)),
        exposure: exposureOf(p.addresses),
        consoleId,
        group: c.group,
        label: cleanText(c.label, 80),
        container: c.container ? { name: c.container.name, image: cleanText(c.container.image, 80) } : null,
        action: c.action
      }
    })
    this.lastKillable = killableOf(ports)
    this.lastContainers = new Set(ports.flatMap((p) => (p.action === 'detener' && p.container ? [p.container.name] : [])))
    return ports
  }

  // Contenedores de Docker por puerto del host. Si docker no está o falla, ninguno:
  // esos puertos quedan sin acción.
  private async containers(env: Record<string, string>): Promise<Map<number, DockerContainer>> {
    const bin = await this.dockerBin()
    if (!bin) return new Map()
    const r = await this.d.run(bin, DOCKER_PS_ARGS, { env, timeoutMs: SHORT_TIMEOUT_MS, signal: this.abort.signal })
    if (r.error || r.timedOut || r.canceled || r.code !== 0) return new Map()
    return parseDockerPs(r.stdout)
  }

  private async dockerBin(): Promise<string | null> {
    return this.d.dockerBin ?? (await this.d.tools.which('docker'))
  }

  // Solo detiene contenedores que salieron en el último listado.
  async stopContainer(name: string): Promise<void> {
    if (!this.lastContainers.has(name)) throw new InvalidInputError('ese contenedor no está en la lista de puertos')
    const bin = await this.dockerBin()
    if (!bin) throw new Error('No encontré «docker» en el PATH')
    const r = await this.d.run(bin, ['stop', name], {
      env: await this.d.tools.env(),
      timeoutMs: DOCKER_STOP_TIMEOUT_MS,
      signal: this.abort.signal
    })
    if (r.timedOut) throw new Error('docker tardó demasiado en detener el contenedor')
    if (r.error || r.canceled || r.code !== 0) {
      throw new Error(cleanText(r.stderr.trim().split('\n')[0] || r.error || 'No se pudo detener el contenedor', 200))
    }
  }

  // Solo termina el proceso que la interfaz mostró: el pid, su puerto y su nombre
  // tienen que seguir coincidiendo en una lectura nueva, porque el sistema reutiliza
  // los pid y entre el listado y el clic pudo morir uno y nacer otro. Nunca el
  // backend de Docker ni procesos de macOS.
  async kill(pid: number, port: number): Promise<void> {
    const shown = this.lastKillable.get(`${pid}:${port}`)
    if (shown === undefined) throw new InvalidInputError('ese proceso no se puede terminar desde aquí')
    await this.list()
    if (this.lastKillable.get(`${pid}:${port}`) !== shown) {
      throw new InvalidInputError('ese puerto ya lo usa otro proceso: actualiza la lista')
    }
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
  // Una lectura pedida mientras otra espera o corre (p. ej. al volver a la vista
  // durante la lectura inicial) se une a ella en vez de repetirla.
  routerList(): Promise<RouterResult> {
    if (this.pendingList) return this.pendingList
    const job = this.enqueue(async () => {
      const forward = await this.forward()
      await this.runList(forward.list)
      return this.snapshot()
    })
    this.pendingList = job
    const clear = (): void => {
      if (this.pendingList === job) this.pendingList = null
    }
    job.then(clear, clear)
    return job
  }

  // La última lectura del router y, si hubo, lo que dejó la última acción, sin volver a leerlo.
  routerLast(): RouterResult | null {
    return this.lastRead ? this.snapshot() : null
  }

  // La lectura más la acción que la siguió: lo que ve la interfaz al volver a la vista.
  private snapshot(): RouterResult {
    const read = this.lastRead!
    const act = this.lastAction
    return {
      ...read,
      ok: read.ok && (act?.error ?? null) === null,
      error: act?.error ?? read.error,
      actionOutput: act ? act.output : null
    }
  }

  routerOpen(port: number): Promise<RouterResult> {
    this.pendingList = null // una lectura pedida después de esto debe ir tras la acción
    return this.enqueue(async () => {
      const forward = await this.forward()
      const cmd = fillPort(forward.open, port)
      // Sin una lectura correcta no se sabe si una regla protegida cubre el puerto.
      if (!this.lastRead?.ok) {
        const read = await this.runList(forward.list)
        if (!read.ok) {
          this.lastAction = { output: '', error: `No se abrió el puerto ${port}: ${read.error ?? 'no se pudo leer el router'}` }
          return this.snapshot()
        }
      }
      if (this.coveringRules(port).some((r) => r.protected)) {
        throw new InvalidInputError('ese puerto está cubierto por una regla protegida del router')
      }
      return this.act(cmd, forward.list)
    })
  }

  routerClose(port: number): Promise<RouterResult> {
    this.pendingList = null
    return this.enqueue(async () => {
      const forward = await this.forward()
      const cmd = fillPort(forward.close, port)
      if (!this.isClosable(port)) throw new InvalidInputError('ese puerto no es una regla cerrable de la lista')
      return this.act(cmd, forward.list)
    })
  }

  // Corre la acción y vuelve a leer las reglas; la salida de la acción queda guardada.
  private async act(cmd: string[], list: string[]): Promise<RouterResult> {
    const action = await this.runAction(cmd)
    await this.runList(list)
    this.lastAction = { output: action.output, error: action.error }
    return this.snapshot()
  }

  // El cierre es por puerto: solo se permite si exactamente una regla del último
  // listado lo cubre y esa regla es de un solo puerto y no protegida. Cualquier
  // regla protegida que lo cubra (mismo puerto o rango) o que no se entienda lo impide.
  private isClosable(port: number): boolean {
    const covering = this.coveringRules(port)
    if (covering.some((r) => r.protected)) return false
    return covering.length === 1 && covering[0]!.externalPort === port
  }

  // Reglas del último listado que cubren el puerto (ver shared/routerCoverage).
  private coveringRules(port: number): RouterRule[] {
    return coveringRules(port, this.lastRules)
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
    // Si el listado falla no se conservan reglas viejas: no se cierra ni se abre nada
    // con datos caducos. Sin lectura válida, routerOpen vuelve a leer.
    this.lastRules = []
    this.lastRead = null
    this.lastAction = null
    const r = await this.execute(spec, ROUTER_LIST_TIMEOUT_MS)
    if (!r.ok) {
      this.lastRead = { ok: false, rules: null, other: [], output: r.output, actionOutput: null, error: r.error, readAt: this.d.now() }
      return this.lastRead
    }
    const parsed = parseRouterList(r.stdout)
    const mine = new Set(this.d.localAddresses())
    const rules = parsed.rules.map((x): RouterRule => {
      const target = targetOf(x.target)
      return {
        ...x,
        proto: cleanText(x.proto, 20),
        external: cleanText(x.external, 40),
        target: cleanText(x.target, 80),
        name: cleanText(x.name, 80),
        toThisMac: target !== null && mine.has(target.ip),
        internalPort: target?.port ?? null
      }
    })
    this.lastRules = rules
    this.lastRead = { ok: true, rules, other: parsed.other.map((l) => cleanText(l, 200)), output: r.output, actionOutput: null, error: null, readAt: this.d.now() }
    return this.lastRead
  }
}

function killableOf(ports: ListeningPort[]): Map<string, string> {
  return new Map(ports.filter((p) => p.action === 'terminar').map((p) => [`${p.pid}:${p.port}`, p.process]))
}

// Destino de una regla: `ip:puerto` o `ip:ini:fin` (rango, sin puerto único).
function targetOf(target: string): { ip: string; port: number | null } | null {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})(?::(\d{1,5}))?$/.exec(target)
  if (!m) return null
  const port = Number(m[2])
  return { ip: m[1]!, port: m[3] === undefined && port >= 1 && port <= 65535 ? port : null }
}
