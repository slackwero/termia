// La música de la barra superior: lo que suena en Spotify o en YouTube Music
// (la app de Chrome), y cómo se controla desde TermIA.

export const SPOTIFY_BUNDLE_ID = 'com.spotify.client'
// La app de YouTube Music que se instala desde music.youtube.com con Chrome. El
// identificador sale de la dirección de la app, así que es el mismo en cualquier Mac.
export const YOUTUBE_MUSIC_BUNDLE_ID = 'com.google.Chrome.app.cinhimbnkkaeohfgghhklpknlkffjgod'

export type MusicApp = 'spotify' | 'youtube-music'

export interface MusicTrack {
  title: string
  artist: string
  durationMs: number
  positionMs: number
  playing: boolean
  // Hora (ms desde 1970) en que la posición valía positionMs. Si suena, la
  // interfaz la hace avanzar desde ahí.
  at: number
}

export interface SourceState {
  app: MusicApp
  track: MusicTrack
  // false: YouTube Music no es lo que macOS tiene como "Ahora suena", así que un
  // comando iría a parar a otra app. Los botones quedan desactivados.
  controllable: boolean
  // Si se puede mover la posición con la canción en pausa.
  canSeekWhilePaused: boolean
}

export interface MusicSnapshot {
  // Lo que se muestra en la barra; null: nada (las dos cerradas o sin canción).
  shown: SourceState | null
  // macOS negó el permiso para controlar Spotify.
  spotifyDenied: boolean
}

export type MusicCommand = 'toggle' | 'next' | 'previous'

export interface MusicCommandRequest {
  app: MusicApp
  command: MusicCommand
}

export interface MusicSeekRequest {
  app: MusicApp
  // La canción que se estaba moviendo: si al soltar ya es otra, no se mueve nada.
  trackKey: string
  positionMs: number
}

export const NO_MUSIC: MusicSnapshot = { shown: null, spotifyDenied: false }

// Identifica una canción para saber si sigue siendo la misma.
export function trackKey(t: Pick<MusicTrack, 'title' | 'artist' | 'durationMs'>): string {
  return `${t.title}\u0000${t.artist}\u0000${t.durationMs}`
}
