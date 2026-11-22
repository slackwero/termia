import type { ServiceAction, SystemSnapshot } from '../../shared/system'
import type { CaffeinateManager } from './CaffeinateManager'
import type { ServicesManager } from './ServicesManager'

const REFRESH_MS = 30_000

// Junta el caffeinate y los servicios, y avisa cuando cambia algo.
export class SystemService {
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly d: {
      caffeinate: CaffeinateManager
      services: ServicesManager
      dataDir: string
      emit: (s: SystemSnapshot) => void
    }
  ) {}

  // `fresh` vuelve a leer config.json y el estado de los servicios (ya coalescido) antes de responder.
  async snapshot(opts: { fresh?: boolean } = {}): Promise<SystemSnapshot> {
    if (opts.fresh) await this.d.services.refresh()
    return {
      awake: this.d.caffeinate.isOn(),
      holders: await this.d.caffeinate.holders(),
      services: this.d.services.statuses(),
      configError: this.d.services.configError(),
      dataDir: this.d.dataDir
    }
  }

  // Los cambios de los servicios (por el reloj o por una acción) también se emiten.
  async notify(): Promise<void> {
    try {
      this.d.emit(await this.snapshot())
    } catch {
      // un fallo al leer no debe tumbar el proceso principal
    }
  }

  async setAwake(on: boolean): Promise<SystemSnapshot> {
    this.d.caffeinate.setOn(on)
    const s = await this.snapshot()
    this.d.emit(s)
    return s
  }

  async terminate(pid: number): Promise<SystemSnapshot> {
    await this.d.caffeinate.terminate(pid)
    const s = await this.snapshot()
    this.d.emit(s)
    return s
  }

  async service(index: number, action: ServiceAction): Promise<SystemSnapshot> {
    await this.d.services.act(index, action)
    return this.snapshot()
  }

  start(): void {
    void this.d.services.refresh()
    this.timer ??= setInterval(() => void this.d.services.refresh(), REFRESH_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  // Al salir: mata el caffeinate propio y cancela las acciones en curso.
  dispose(): void {
    this.d.caffeinate.dispose()
    this.d.services.dispose()
  }
}
