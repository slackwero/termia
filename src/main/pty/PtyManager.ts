import { randomBytes, randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import type { ConsoleId, PtyDataEvent, PtyExitEvent, SpawnRequest, SpawnResult } from '../../shared/types'
import type { ShellLaunch } from './shellEnv'

// Lo que PtyManager usa de un PTY de node-pty. Permite probarlo con uno falso.
export interface PtyLike {
  readonly process: string
  readonly pid: number
  onData(cb: (data: string) => void): { dispose(): void }
  onExit(cb: (e: { exitCode: number }) => void): { dispose(): void }
  write(data: string | Buffer): void
  resize(cols: number, rows: number): void
  kill(signal?: string): void
  pause(): void
  resume(): void
}

export interface PtySpawnOptions {
  name: string
  cols: number
  rows: number
  cwd: string
  env: Record<string, string>
}

export type SpawnFn = (file: string, args: string[], opts: PtySpawnOptions) => PtyLike

export interface PtyManagerDeps {
  spawn: SpawnFn
  send: (channel: 'pty:data' | 'pty:exit', payload: PtyDataEvent | PtyExitEvent) => void
  // nonce: identifica las marcas de la integración de esta consola.
  envFor: (cwd: string, nonce: string) => ShellLaunch
  // Devuelve la carpeta donde arranca la consola: la pedida si existe, o la personal.
  resolveCwd: (cwd: string | undefined) => string
  flushMs?: number
  highWater?: number
  lowWater?: number
}

interface Entry {
  proc: PtyLike
  shellName: string
  buffer: string
  timer: ReturnType<typeof setTimeout> | null
  unacked: number
  paused: boolean
}

const MIN_DIMENSION = 1

// Dueño de los PTY. Agrupa la salida para no mandar un mensaje por cada trozo
// y aplica control de flujo: si la interfaz acumula demasiados caracteres sin
// confirmar, pausa el PTY hasta que se ponga al día. Así un `yes` no congela
// la ventana.
export class PtyManager {
  private readonly consoles = new Map<ConsoleId, Entry>()
  private readonly flushMs: number
  private readonly highWater: number
  private readonly lowWater: number

  constructor(private readonly d: PtyManagerDeps) {
    this.flushMs = d.flushMs ?? 5
    this.highWater = d.highWater ?? 100_000
    this.lowWater = d.lowWater ?? 5_000
  }

  get size(): number {
    return this.consoles.size
  }

  spawn(r: SpawnRequest): SpawnResult {
    const cwd = this.d.resolveCwd(r.cwd)
    const nonce = randomBytes(16).toString('hex')
    const launch = this.d.envFor(cwd, nonce)
    const proc = this.d.spawn(launch.file, launch.args, {
      name: 'xterm-256color',
      cols: Math.max(MIN_DIMENSION, r.cols),
      rows: Math.max(MIN_DIMENSION, r.rows),
      cwd,
      env: launch.env
    })
    const id = randomUUID()
    const entry: Entry = { proc, shellName: basename(launch.file), buffer: '', timer: null, unacked: 0, paused: false }
    this.consoles.set(id, entry)
    proc.onData((data) => this.onData(id, data))
    proc.onExit(({ exitCode }) => this.onExit(id, exitCode))
    return { id, shellName: entry.shellName, nonce }
  }

  // Texto (lo que se escribe o pega) o bytes (la entrada binaria del mouse, que
  // no debe pasar por UTF-8).
  write(id: ConsoleId, data: string | Uint8Array): void {
    this.consoles.get(id)?.proc.write(typeof data === 'string' ? data : Buffer.from(data))
  }

  resize(id: ConsoleId, cols: number, rows: number): void {
    const entry = this.consoles.get(id)
    if (!entry) return
    try {
      entry.proc.resize(Math.max(MIN_DIMENSION, cols), Math.max(MIN_DIMENSION, rows))
    } catch {
      // El PTY pudo cerrarse entre medio; su salida avisará con pty:exit.
    }
  }

  kill(id: ConsoleId): void {
    this.consoles.get(id)?.proc.kill('SIGHUP')
  }

  ack(id: ConsoleId, chars: number): void {
    const entry = this.consoles.get(id)
    if (!entry) return
    entry.unacked = Math.max(0, entry.unacked - chars)
    if (entry.paused && entry.unacked < this.lowWater) {
      entry.paused = false
      entry.proc.resume()
    }
  }

  // Consolas cuyo proceso en primer plano no es la shell. No depende de las
  // marcas de la integración, así que vale aunque falten o se falsifiquen.
  foregroundBusyCount(): number {
    let busy = 0
    for (const [id, entry] of this.consoles) {
      const name = this.foregroundProcess(id)
      if (name && name !== entry.shellName) busy += 1
    }
    return busy
  }

  // Pid de la shell de cada consola viva.
  shellPids(): Map<ConsoleId, number> {
    const out = new Map<ConsoleId, number>()
    for (const [id, entry] of this.consoles) out.set(id, entry.proc.pid)
    return out
  }

  foregroundProcess(id: ConsoleId): string | null {
    const entry = this.consoles.get(id)
    if (!entry) return null
    try {
      return entry.proc.process || null
    } catch {
      return null
    }
  }

  disposeAll(): void {
    for (const entry of this.consoles.values()) {
      if (entry.timer) clearTimeout(entry.timer)
      try {
        entry.proc.kill('SIGHUP')
      } catch {
        // Ya había terminado.
      }
    }
    this.consoles.clear()
  }

  private onData(id: ConsoleId, data: string): void {
    const entry = this.consoles.get(id)
    if (!entry) return
    entry.buffer += data
    if (!entry.timer) entry.timer = setTimeout(() => this.flush(id), this.flushMs)
  }

  private flush(id: ConsoleId): void {
    const entry = this.consoles.get(id)
    if (!entry) return
    entry.timer = null
    if (!entry.buffer) return
    const data = entry.buffer
    entry.buffer = ''
    entry.unacked += data.length
    this.d.send('pty:data', { id, data })
    if (!entry.paused && entry.unacked > this.highWater) {
      entry.paused = true
      entry.proc.pause()
    }
  }

  private onExit(id: ConsoleId, exitCode: number): void {
    const entry = this.consoles.get(id)
    if (!entry) return
    if (entry.timer) clearTimeout(entry.timer)
    this.flush(id)
    this.consoles.delete(id)
    this.d.send('pty:exit', { id, exitCode })
  }
}
