import { SPOTIFY_BUNDLE_ID, type MusicTrack } from '../../shared/music'

// Separador de campos en la respuesta del guion de Spotify (character id 31,
// el separador de unidades de ASCII): no aparece en nombres de canciones.
const SEP = '\u001f'

// Guion de AppleScript que lee lo que suena en Spotify. Nunca abre Spotify: si
// no corre, responde «cerrado» sin hablarle. Usa el identificador y no el
// nombre, así que sin Spotify instalado falla al compilar (y se trata como cerrado).
// Responde: «cerrado», «vacío» (corre sin canción) o
// estado␟nombre␟artista␟duraciónMs␟posiciónSegundos.
export const SPOTIFY_READ_SCRIPT = `if application id "${SPOTIFY_BUNDLE_ID}" is running then
  tell application id "${SPOTIFY_BUNDLE_ID}"
    if player state is stopped then return "vacío"
    set sep to character id 31
    set t to current track
    return (player state as text) & sep & (name of t) & sep & (artist of t) & sep & ((duration of t) as text) & sep & ((player position) as text)
  end tell
else
  return "cerrado"
end if`

// AppleScript escribe los números con el separador decimal del sistema: en
// español, «61,4».
function parseNumber(s: string): number {
  const n = Number(s.trim().replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}

export function parseSpotifyOutput(stdout: string, now: number): { running: boolean; track: MusicTrack | null } {
  const out = stdout.trim()
  if (out === 'cerrado') return { running: false, track: null }
  if (out === 'vacío') return { running: true, track: null }
  const fields = out.split(SEP)
  if (fields.length !== 5) return { running: true, track: null }
  const [state, title, artist, duration, position] = fields as [string, string, string, string, string]
  if (state !== 'playing' && state !== 'paused') return { running: true, track: null }
  // Spotify da la duración en milisegundos, aunque su diccionario diga segundos.
  const durationMs = parseNumber(duration)
  const positionSeconds = parseNumber(position)
  if (!title || !(durationMs > 0) || !(positionSeconds >= 0)) return { running: true, track: null }
  return {
    running: true,
    track: {
      title,
      artist,
      durationMs: Math.round(durationMs),
      positionMs: Math.round(positionSeconds * 1000),
      playing: state === 'playing',
      at: now
    }
  }
}

// macOS no le dio permiso a TermIA para controlar Spotify.
export function isAutomationDenied(stderr: string): boolean {
  return stderr.includes('-1743')
}

export interface NowPlaying {
  bundleId: string | null
  track: MusicTrack | null
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

// Un dato del adaptador (el payload del stream, el de `get` o un elemento de
// la lista de `get --bundle-id`), leído con --micros.
export function parseAdapterPayload(json: unknown, now: number): NowPlaying | null {
  if (!isRecord(json)) return null
  const bundleId = typeof json.bundleIdentifier === 'string' ? json.bundleIdentifier : null
  const title = typeof json.title === 'string' && json.title !== '' ? json.title : null
  const duration = typeof json.durationMicros === 'number' ? json.durationMicros : NaN
  const elapsed = typeof json.elapsedTimeMicros === 'number' ? json.elapsedTimeMicros : NaN
  if (title === null || !(duration > 0) || !(elapsed >= 0)) return { bundleId, track: null }
  const stamp = typeof json.timestampEpochMicros === 'number' ? json.timestampEpochMicros / 1000 : now
  return {
    bundleId,
    track: {
      title,
      artist: typeof json.artist === 'string' ? json.artist : '',
      durationMs: Math.round(duration / 1000),
      positionMs: Math.round(elapsed / 1000),
      playing: json.playing === true,
      at: Math.round(stamp)
    }
  }
}

// Una línea del stream del adaptador (--no-diff): cada una trae el estado completo.
export function parseStreamLine(line: string, now: number): NowPlaying | null {
  let json: unknown
  try {
    json = JSON.parse(line)
  } catch {
    return null
  }
  if (!isRecord(json) || json.type !== 'data' || !isRecord(json.payload)) return null
  if (Object.keys(json.payload).length === 0) return { bundleId: null, track: null }
  return parseAdapterPayload(json.payload, now)
}
