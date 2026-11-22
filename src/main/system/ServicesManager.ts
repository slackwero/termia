import type { ServiceAction, ServiceState, ServiceStatus } from '../../shared/system'
import { cleanText } from '../../shared/sanitize'
import type { LocalConfig, ServiceConfig } from '../config/localConfig'
import type { runCommand } from '../exec/run'
import type { ToolEnv } from '../exec/toolEnv'
import { InvalidInputError } from '../validate'

const STATUS_MS = 5000
const ACTION_MS = 60_000
const DETAIL_MS = 15_000

interface Entry {
  config: ServiceConfig
  state: ServiceState
  busy: boolean
  lastError: string | null
  detail: string | null
}

export class ServicesManager {
  private entries: Entry[] = []
  private error: string | null = null
  private inflight: Promise<void> | null = null
  private readonly abort = new AbortController()

  constructor(
    private readonly d: {
      run: typeof runCommand
      tools: ToolEnv
      loadConfig: () => Promise<{ config: LocalConfig; error: string | null }>
      onChange: () => void
    }
  ) {}

  statuses(): ServiceStatus[] {
    return this.entries.map((e, index) => ({
      index,
      name: cleanText(e.config.name, 60),
      state: e.state,
      busy: e.busy,
      lastError: e.lastError,
      detail: e.detail,
      canStart: e.config.start !== null,
      canStop: e.config.stop !== null,
      canDetail: e.config.detail !== null
    }))
  }

  configError(): string | null {
    return this.error
  }

  // Vuelve a leer config.json (sin reiniciar) y consulta el estado de cada servicio.
  refresh(): Promise<void> {
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = null
    })
    return this.inflight
  }

  private async doRefresh(): Promise<void> {
    let loaded: Awaited<ReturnType<typeof this.d.loadConfig>>
    try {
      loaded = await this.d.loadConfig()
    } catch {
      loaded = { config: { services: [], portForward: null, gitlab: { secret: '', appId: null } }, error: 'No se pudo leer config.json' }
    }
    this.error = loaded.error === null ? null : cleanText(loaded.error, 500)
    // Si el servicio sigue en la misma posición con el mismo nombre se conserva
    // el mismo objeto: una acción en curso lo tiene en la mano y no debe quedar
    // huérfana.
    const previous = this.entries
    this.entries = loaded.config.services.map((config, i) => {
      const old = previous[i]
      if (old && old.config.name === config.name) {
        old.config = config
        return old
      }
      return { config, state: 'unknown' as ServiceState, busy: false, lastError: null, detail: null }
    })
    await Promise.all(this.entries.map((e) => (e.busy ? undefined : this.queryStatus(e))))
    this.d.onChange()
  }

  private async queryStatus(e: Entry): Promise<void> {
    const spec = e.config.status
    if (!spec) {
      e.state = 'unknown'
      return
    }
    const cmd = await this.d.tools.resolve(spec)
    if ('error' in cmd) {
      e.state = 'unknown'
      e.lastError = cleanText(cmd.error, 300)
      return
    }
    const r = await this.d.run(cmd.file, cmd.args, {
      env: await this.d.tools.env(),
      timeoutMs: STATUS_MS,
      signal: this.abort.signal
    })
    if (r.canceled) return
    if (r.timedOut) {
      e.state = 'unknown'
      e.lastError = 'Venció el tiempo límite (5 s)'
    } else if (r.error !== null) {
      e.state = 'unknown'
      e.lastError = cleanText(r.error, 300)
    } else {
      e.state = r.code === 0 ? 'on' : 'off'
      e.lastError = null
    }
  }

  async act(index: number, action: ServiceAction): Promise<void> {
    const e = this.entries[index]
    if (!e) throw new InvalidInputError('servicio inválido')
    const spec = action === 'start' ? e.config.start : action === 'stop' ? e.config.stop : e.config.detail
    if (!spec) throw new InvalidInputError('el servicio no tiene esa acción')
    if (e.busy) throw new InvalidInputError('el servicio está ocupado')
    e.busy = true
    e.lastError = null
    this.d.onChange()
    try {
      await this.run(e, spec, action)
      // El estado posterior se consulta con el servicio aún ocupado, para que
      // otra acción o el refresco periódico no compitan por `state`.
      if (action !== 'detail' && !this.abort.signal.aborted) {
        const err = e.lastError
        await this.queryStatus(e)
        e.lastError ??= err
      }
    } finally {
      e.busy = false
      this.d.onChange()
    }
  }

  private async run(e: Entry, spec: string[], action: ServiceAction): Promise<void> {
    const cmd = await this.d.tools.resolve(spec)
    if ('error' in cmd) {
      e.lastError = cleanText(cmd.error, 300)
      return
    }
    const timeoutMs = action === 'detail' ? DETAIL_MS : ACTION_MS
    const r = await this.d.run(cmd.file, cmd.args, {
      env: await this.d.tools.env(),
      timeoutMs,
      signal: this.abort.signal
    })
    if (r.canceled) return
    if (r.timedOut) e.lastError = `Venció el tiempo límite (${timeoutMs / 1000} s)`
    else if (r.error !== null) e.lastError = cleanText(r.error, 300)
    else if (action === 'detail') e.detail = cleanText(r.stdout, 4000)
    else if (r.code !== 0) e.lastError = cleanText(r.stderr || `Terminó con código ${r.code}`, 300)
  }

  // Al salir se cancelan las consultas y acciones en curso.
  dispose(): void {
    this.abort.abort()
  }
}
