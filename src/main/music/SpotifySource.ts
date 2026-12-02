import { SPOTIFY_BUNDLE_ID, type MusicCommand, type MusicTrack, type SourceState } from '../../shared/music'
import type { runCommand } from '../exec/run'
import { SPOTIFY_READ_SCRIPT, isAutomationDenied, parseSpotifyOutput } from './parse'

const TIMEOUT_MS = 3000
const PLAYING_EVERY_MS = 1000
const IDLE_EVERY_MS = 5000
// Un salto de posición mayor que esto, respecto de lo esperado, es un cambio
// (se movió la canción desde Spotify): hay que avisarlo.
const JUMP_MS = 1500

export interface SpotifyDeps {
  run: typeof runCommand
  osascript: string
  env: () => Record<string, string>
  now: () => number
  setTimer: (fn: () => void, ms: number) => () => void
  onChange: () => void
}

// Un guion que solo le habla a Spotify si ya está corriendo: nunca lo abre.
function guarded(body: string): string {
  return `if application id "${SPOTIFY_BUNDLE_ID}" is running then
  tell application id "${SPOTIFY_BUNDLE_ID}" to ${body}
end if`
}

const COMMANDS: Record<MusicCommand, string> = {
  toggle: 'playpause',
  next: 'next track',
  previous: 'previous track'
}

function expectedPosition(t: MusicTrack, now: number): number {
  return t.playing ? t.positionMs + (now - t.at) : t.positionMs
}

function sameTrackState(a: MusicTrack | null, b: MusicTrack | null, now: number): boolean {
  if (a === null || b === null) return a === b
  return (
    a.title === b.title &&
    a.artist === b.artist &&
    a.durationMs === b.durationMs &&
    a.playing === b.playing &&
    Math.abs(expectedPosition(a, now) - b.positionMs) <= JUMP_MS
  )
}

// Lo que suena en Spotify, leído con AppleScript. AppleScript no avisa los
// cambios: se pregunta cada 1 s si suena y cada 5 s si no (o para notar que se abrió).
export class SpotifySource {
  private track: MusicTrack | null = null
  private isDenied = false
  private stopped = true
  private cancelTimer: (() => void) | null = null
  // Cada lectura tiene un número: si termina después de otra más nueva, se descarta.
  private readSeq = 0

  constructor(private readonly d: SpotifyDeps) {}

  start(): void {
    this.stopped = false
    void this.read()
  }

  stop(): void {
    this.stopped = true
    this.clearTimer()
  }

  state(): SourceState | null {
    if (!this.track) return null
    return { app: 'spotify', track: this.track, controllable: true, canSeekWhilePaused: true }
  }

  denied(): boolean {
    return this.isDenied
  }

  async command(c: MusicCommand): Promise<void> {
    await this.runScript(guarded(COMMANDS[c]))
    await this.read()
  }

  async seek(positionMs: number): Promise<void> {
    if (!Number.isFinite(positionMs) || positionMs < 0) return
    // El número sale de un Number validado, nunca de un texto de afuera.
    await this.runScript(guarded(`set player position to ${(positionMs / 1000).toFixed(3)}`))
    await this.read()
  }

  // Después de abrir Ajustes por el permiso: una sola lectura más.
  retryAfterPermission(): void {
    if (this.isDenied && !this.stopped) void this.read()
  }

  private runScript(script: string) {
    return this.d.run(this.d.osascript, ['-e', script], { timeoutMs: TIMEOUT_MS, env: this.d.env() })
  }

  private async read(): Promise<void> {
    const seq = ++this.readSeq
    this.clearTimer()
    const r = await this.runScript(SPOTIFY_READ_SCRIPT)
    if (this.stopped || seq !== this.readSeq) return
    if (r.code !== 0 && isAutomationDenied(r.stderr)) {
      // Sin permiso no se vuelve a preguntar: macOS no mostraría el diálogo otra vez.
      this.apply(null, true)
      return
    }
    // Otro error (Spotify sin instalar, tiempo vencido): como cerrado.
    const track = r.code === 0 ? parseSpotifyOutput(r.stdout, this.d.now()).track : null
    this.apply(track, false)
    this.schedule(track?.playing ? PLAYING_EVERY_MS : IDLE_EVERY_MS)
  }

  private apply(track: MusicTrack | null, denied: boolean): void {
    const changed = denied !== this.isDenied || !sameTrackState(this.track, track, this.d.now())
    this.track = track
    this.isDenied = denied
    if (changed) this.d.onChange()
  }

  private schedule(ms: number): void {
    this.clearTimer()
    this.cancelTimer = this.d.setTimer(() => {
      this.cancelTimer = null
      void this.read()
    }, ms)
  }

  private clearTimer(): void {
    this.cancelTimer?.()
    this.cancelTimer = null
  }
}
