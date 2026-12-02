import {
  NO_MUSIC,
  trackKey,
  type MusicApp,
  type MusicCommand,
  type MusicCommandRequest,
  type MusicSeekRequest,
  type MusicSnapshot,
  type SourceState
} from '../../shared/music'
import { chooseShown } from './select'

export interface SpotifyLike {
  start(): void
  stop(): void
  state(): SourceState | null
  denied(): boolean
  command(c: MusicCommand): Promise<void>
  seek(positionMs: number): Promise<void>
  retryAfterPermission(): void
}

export interface YoutubeLike {
  start(): Promise<void>
  stop(): void
  state(): SourceState | null
  command(c: MusicCommand): Promise<boolean>
  seek(positionMs: number): Promise<boolean>
}

export interface MusicServiceDeps {
  // null: esa fuente no corre (en pruebas, sin su programa falso).
  spotify: SpotifyLike | null
  youtube: YoutubeLike | null
  emit: (s: MusicSnapshot) => void
  openAutomationSettings: () => void
}

// Junta Spotify y YouTube Music, elige qué mostrar en la barra y atiende los
// pedidos de la interfaz. Un pedido para algo que ya no se muestra se descarta.
export class MusicService {
  private lastPlaying: MusicApp | null = null
  private lastEmitted = JSON.stringify(NO_MUSIC)
  private retryOnFocus = false

  constructor(private readonly d: MusicServiceDeps) {}

  start(): void {
    this.d.spotify?.start()
    void this.d.youtube?.start()
    this.refresh()
  }

  stop(): void {
    this.d.spotify?.stop()
    this.d.youtube?.stop()
  }

  // Lo llaman las fuentes cuando algo cambia.
  refresh(): void {
    const spotify = this.d.spotify?.state() ?? null
    const youtube = this.d.youtube?.state() ?? null
    const spotifyPlaying = spotify?.track.playing === true
    const youtubePlaying = youtube?.track.playing === true
    if (spotifyPlaying !== youtubePlaying) this.lastPlaying = spotifyPlaying ? 'spotify' : 'youtube-music'
    const snapshot = this.snapshot()
    const json = JSON.stringify(snapshot)
    if (json === this.lastEmitted) return
    this.lastEmitted = json
    this.d.emit(snapshot)
  }

  snapshot(): MusicSnapshot {
    return {
      shown: chooseShown(this.d.spotify?.state() ?? null, this.d.youtube?.state() ?? null, this.lastPlaying),
      spotifyDenied: this.d.spotify?.denied() ?? false
    }
  }

  async command(r: MusicCommandRequest): Promise<void> {
    const shown = this.snapshot().shown
    if (!shown || shown.app !== r.app || !shown.controllable) return
    if (r.app === 'spotify') await this.d.spotify?.command(r.command)
    else await this.d.youtube?.command(r.command)
  }

  async seek(r: MusicSeekRequest): Promise<void> {
    const shown = this.snapshot().shown
    if (!shown || shown.app !== r.app || !shown.controllable) return
    // Al soltar la barra, la canción pudo cambiar: no se mueve la nueva.
    if (trackKey(shown.track) !== r.trackKey) return
    if (!shown.track.playing && !shown.canSeekWhilePaused) return
    const positionMs = Math.min(Math.max(0, r.positionMs), shown.track.durationMs)
    if (r.app === 'spotify') await this.d.spotify?.seek(positionMs)
    else await this.d.youtube?.seek(positionMs)
  }

  // Abre Ajustes en Automatización; al volver (la ventana recupera el foco),
  // Spotify se intenta leer una vez más.
  openPermissions(): void {
    this.d.openAutomationSettings()
    this.retryOnFocus = true
  }

  windowFocused(): void {
    if (!this.retryOnFocus) return
    this.retryOnFocus = false
    this.d.spotify?.retryAfterPermission()
  }
}
