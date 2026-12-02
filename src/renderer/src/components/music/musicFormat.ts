import type { MusicTrack } from '../../../../shared/music'

const pad = (n: number): string => String(n).padStart(2, '0')

// 0:00, 3:47 o, desde una hora, 1:02:05.
export function formatTrackTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

// Dónde va la canción ahora: si suena, avanza desde la última lectura. Nunca
// pasa de la duración ni baja de 0.
export function positionAt(t: MusicTrack, now: number): number {
  const p = t.playing ? t.positionMs + (now - t.at) : t.positionMs
  return Math.min(Math.max(0, p), t.durationMs)
}

// Qué cabe de la música según el ancho disponible. Con menos espacio se
// esconden, en este orden, los tiempos, la barra y el nombre; los botones
// quedan siempre. Los umbrales dejan margen sobre lo que mide cada nivel
// (unos 372, 300 y 192 px).
export type MusicFit = 'completo' | 'sin-tiempos' | 'sin-barra' | 'solo-botones'

export function musicFit(available: number): MusicFit {
  if (available >= 400) return 'completo'
  if (available >= 320) return 'sin-tiempos'
  if (available >= 210) return 'sin-barra'
  return 'solo-botones'
}
