import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { YOUTUBE_MUSIC_BUNDLE_ID, type MusicCommand, type MusicTrack, type SourceState } from '../../shared/music'
import type { runCommand } from '../exec/run'
import { parseAdapterPayload, parseStreamLine } from './parse'

const TEST_TIMEOUT_MS = 5000
const CALL_TIMEOUT_MS = 1500
const POLL_EVERY_MS = 5000
const RESTART_BASE_MS = 1000
const RESTART_MAX_MS = 60_000
const MAX_FAILURES = 5
const JUMP_MS = 1500
// Un stream que vivió al menos esto ya no cuenta como caída seguida.
const STABLE_MS = 60_000

// Cómo se llama al adaptador: ['/usr/bin/perl', script, framework] en la app, o
// un programa falso en las pruebas (prefijo vacío).
export interface AdapterCommand {
  file: string
  prefix: string[]
}

export interface StreamHandle {
  onLine(cb: (line: string) => void): void
  onExit(cb: (code: number | null) => void): void
  kill(): void
}

export interface YoutubeMusicDeps {
  adapter: AdapterCommand
  testClient: string | null
  run: typeof runCommand
  spawnStream: (file: string, args: string[]) => StreamHandle
  env: () => Record<string, string>
  now: () => number
  setTimer: (fn: () => void, ms: number) => () => void
  onChange: () => void
}

// Los comandos del adaptador (MRCommand): 2 pausa o reanuda, 4 siguiente, 5 anterior.
const SEND: Record<MusicCommand, string> = { toggle: '2', next: '4', previous: '5' }

// Un proceso de larga vida cuya salida se lee por líneas. Sin shell.
export function spawnLineStream(file: string, args: string[], env: Record<string, string>): StreamHandle {
  const child = spawn(file, args, { env, stdio: ['ignore', 'pipe', 'pipe'], shell: false })
  const lines = createInterface({ input: child.stdout })
  let onLine: (line: string) => void = () => {}
  let onExit: (code: number | null) => void = () => {}
  let exitCode: number | null | undefined
  let closed = false
  // Se avisa al terminar el proceso y después de leer todas sus líneas.
  const finish = () => {
    if (exitCode !== undefined && closed) onExit(exitCode)
  }
  lines.on('line', (l) => onLine(l))
  lines.on('close', () => {
    closed = true
    finish()
  })
  child.stderr.resume()
  child.on('error', () => {
    exitCode = exitCode ?? null
    closed = true
    finish()
  })
  child.on('exit', (code) => {
    exitCode = code
    finish()
  })
  return {
    onLine: (cb) => {
      onLine = cb
    },
    onExit: (cb) => {
      onExit = cb
    },
    // SIGKILL: el adaptador instala su propio manejador de SIGTERM, que no hace
    // nada si la señal llega antes de que termine de arrancar. El stream no
    // guarda estado, así que no hay nada que cerrar con cuidado.
    kill: () => {
      child.kill('SIGKILL')
    }
  }
}

function sameTrackState(a: MusicTrack | null, b: MusicTrack | null, now: number): boolean {
  if (a === null || b === null) return a === b
  const expected = a.playing ? a.positionMs + (now - a.at) : a.positionMs
  return (
    a.title === b.title &&
    a.artist === b.artist &&
    a.durationMs === b.durationMs &&
    a.playing === b.playing &&
    Math.abs(expected - b.positionMs) <= JUMP_MS
  )
}

// Lo que suena en YouTube Music (la app de Chrome), leído del "Ahora suena" de
// macOS con el adaptador. Un stream avisa cada cambio; si otra app toma el
// "Ahora suena", YouTube Music se lee por su identificador cada 5 s.
export class YoutubeMusicSource {
  private track: MusicTrack | null = null
  // El "Ahora suena" de macOS no es YouTube Music: los comandos irían a otra app.
  private other = false
  private stream: StreamHandle | null = null
  private failures = 0
  private stopped = true
  private cancelRestart: (() => void) | null = null
  private cancelPoll: (() => void) | null = null
  // Hay una consulta por identificador en curso o programada.
  private polling = false
  // Cada consulta lleva un número; parar o empezar otra deja viejas a las anteriores.
  private pollGen = 0
  private streamStartedAt = 0
  // Cada start() lleva un número: si se apagó y se volvió a encender mientras
  // corría el test, el arranque viejo no abre su stream.
  private startGen = 0

  constructor(private readonly d: YoutubeMusicDeps) {}

  async start(): Promise<void> {
    this.stopped = false
    this.failures = 0
    const gen = ++this.startGen
    const client = this.d.testClient ? [this.d.testClient] : []
    const r = await this.call([...client, 'test'], TEST_TIMEOUT_MS)
    if (this.stopped || gen !== this.startGen) return
    if (r.code !== 0) {
      console.error('[música] el adaptador del Ahora suena no funciona en este macOS; YouTube Music no se mostrará')
      return
    }
    this.openStream()
  }

  stop(): void {
    this.stopped = true
    this.startGen++
    const stream = this.stream
    this.stream = null
    stream?.kill()
    this.cancelRestart?.()
    this.cancelRestart = null
    this.stopPolling()
  }

  state(): SourceState | null {
    if (!this.track) return null
    return { app: 'youtube-music', track: this.track, controllable: !this.other, canSeekWhilePaused: false }
  }

  nowPlayingIsOther(): boolean {
    return this.other
  }

  // Devuelve false si no se mandó: el "Ahora suena" no era YouTube Music.
  async command(c: MusicCommand): Promise<boolean> {
    if (!(await this.youtubeIsNowPlaying())) return false
    return (await this.call(['send', SEND[c]], CALL_TIMEOUT_MS)).code === 0
  }

  async seek(positionMs: number): Promise<boolean> {
    if (!Number.isFinite(positionMs) || positionMs < 0) return false
    if (!(await this.youtubeIsNowPlaying())) return false
    return (await this.call(['seek', String(Math.round(positionMs * 1000))], CALL_TIMEOUT_MS)).code === 0
  }

  private call(args: string[], timeoutMs: number) {
    return this.d.run(this.d.adapter.file, [...this.d.adapter.prefix, ...args], { timeoutMs, env: this.d.env() })
  }

  // `send` y `seek` actúan sobre lo que macOS tiene como "Ahora suena", no sobre
  // una app elegida: antes de cada comando se confirma que es YouTube Music. El
  // estado del stream no basta, porque llega con un poco de retraso.
  private async youtubeIsNowPlaying(): Promise<boolean> {
    if (this.stopped || !this.stream) return false
    const r = await this.call(['get', '--no-artwork', '--micros'], CALL_TIMEOUT_MS)
    if (r.code !== 0) return false
    try {
      return parseAdapterPayload(JSON.parse(r.stdout), this.d.now())?.bundleId === YOUTUBE_MUSIC_BUNDLE_ID
    } catch {
      return false
    }
  }

  private openStream(): void {
    const handle = this.d.spawnStream(this.d.adapter.file, [
      ...this.d.adapter.prefix,
      'stream',
      '--no-diff',
      '--no-artwork',
      '--micros',
      '--debounce=200'
    ])
    this.stream = handle
    this.streamStartedAt = this.d.now()
    handle.onLine((line) => {
      if (this.stream === handle) this.onLine(line)
    })
    handle.onExit(() => {
      if (this.stream === handle) this.onStreamExit()
    })
  }

  private onLine(line: string): void {
    const np = parseStreamLine(line, this.d.now())
    if (!np) return
    if (np.bundleId === YOUTUBE_MUSIC_BUNDLE_ID) {
      this.stopPolling()
      this.apply(np.track, false)
      return
    }
    // Otra app (o nada) en el "Ahora suena": YouTube Music se lee por su
    // identificador. Una sola consulta a la vez, aunque lleguen muchas líneas.
    this.apply(this.track, true)
    if (!this.polling) void this.poll()
  }

  private async poll(): Promise<void> {
    this.clearPollTimer()
    this.polling = true
    const gen = ++this.pollGen
    const r = await this.call(['get', `--bundle-id=${YOUTUBE_MUSIC_BUNDLE_ID}`, '--no-artwork', '--micros'], CALL_TIMEOUT_MS)
    // Mientras esperaba, se paró o empezó otra consulta: esta ya no manda.
    if (gen !== this.pollGen) return
    if (this.stopped || !this.other) {
      this.polling = false
      return
    }
    let track: MusicTrack | null = null
    if (r.code === 0) {
      try {
        const list: unknown = JSON.parse(r.stdout)
        if (Array.isArray(list) && list.length > 0) track = parseAdapterPayload(list[0], this.d.now())?.track ?? null
      } catch {
        track = null
      }
    }
    this.apply(track, true)
    this.clearPollTimer()
    this.cancelPoll = this.d.setTimer(() => {
      this.cancelPoll = null
      void this.poll()
    }, POLL_EVERY_MS)
  }

  private clearPollTimer(): void {
    this.cancelPoll?.()
    this.cancelPoll = null
  }

  private stopPolling(): void {
    this.clearPollTimer()
    this.polling = false
    this.pollGen++
  }

  private onStreamExit(): void {
    this.stream = null
    this.stopPolling()
    // Cuenta las caídas seguidas: un stream que vivió un minuto empieza de cero.
    // No basta con haber recibido una línea, porque el adaptador imprime una
    // apenas arranca.
    if (this.d.now() - this.streamStartedAt >= STABLE_MS) this.failures = 0
    this.failures++
    // Sin stream, lo último que se supo ya no vale.
    this.apply(null, false)
    if (this.stopped) return
    if (this.failures >= MAX_FAILURES) {
      console.error('[música] el adaptador del Ahora suena se cayó 5 veces seguidas; YouTube Music no se mostrará hasta reabrir TermIA')
      return
    }
    const delay = Math.min(RESTART_BASE_MS * 2 ** (this.failures - 1), RESTART_MAX_MS)
    this.cancelRestart = this.d.setTimer(() => {
      this.cancelRestart = null
      if (!this.stopped) this.openStream()
    }, delay)
  }

  private apply(track: MusicTrack | null, other: boolean): void {
    const changed = other !== this.other || !sameTrackState(this.track, track, this.d.now())
    this.track = track
    this.other = other
    if (changed) this.d.onChange()
  }
}
