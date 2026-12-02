import { describe, expect, it } from 'vitest'
import { isAutomationDenied, parseAdapterPayload, parseSpotifyOutput, parseStreamLine } from '../../src/main/music/parse'
import { YOUTUBE_MUSIC_BUNDLE_ID, trackKey } from '../../src/shared/music'

const SEP = '\u001f'

describe('parseSpotifyOutput', () => {
  it('cerrado: Spotify no corre', () => {
    expect(parseSpotifyOutput('cerrado\n', 1000)).toEqual({ running: false, track: null })
  })
  it('vacío: corre sin canción cargada', () => {
    expect(parseSpotifyOutput('vacío\n', 1000)).toEqual({ running: true, track: null })
  })
  it('una canción sonando, con la duración en ms y la posición en segundos', () => {
    const out = ['playing', 'Mi Ranchito', 'Cardenales', '227000', '61.4'].join(SEP)
    expect(parseSpotifyOutput(out + '\n', 1000)).toEqual({
      running: true,
      track: { title: 'Mi Ranchito', artist: 'Cardenales', durationMs: 227000, positionMs: 61400, playing: true, at: 1000 }
    })
  })
  it('la posición con coma decimal, como la escribe AppleScript en español', () => {
    const out = ['paused', 'Mi Ranchito', 'Cardenales', '227000', '61,4'].join(SEP)
    expect(parseSpotifyOutput(out, 5)?.track).toMatchObject({ positionMs: 61400, playing: false })
  })
  it('campos de menos o números inválidos: sin canción', () => {
    expect(parseSpotifyOutput(['playing', 'X', 'Y', '227000'].join(SEP), 1).track).toBeNull()
    expect(parseSpotifyOutput(['playing', 'X', 'Y', 'abc', '1'].join(SEP), 1).track).toBeNull()
    expect(parseSpotifyOutput(['stopped', 'X', 'Y', '1000', '1'].join(SEP), 1).track).toBeNull()
    expect(parseSpotifyOutput(['playing', '', 'Y', '1000', '1'].join(SEP), 1).track).toBeNull()
  })
})

describe('isAutomationDenied', () => {
  it('reconoce el error -1743 de AppleScript', () => {
    expect(isAutomationDenied('execution error: No autorizado para enviar Apple events a Spotify. (-1743)')).toBe(true)
    expect(isAutomationDenied('execution error: Spotify got an error (-600)')).toBe(false)
  })
})

const YT = {
  bundleIdentifier: YOUTUBE_MUSIC_BUNDLE_ID,
  title: 'Mi Ranchito',
  artist: 'Cardenales',
  durationMicros: 227_000_000,
  elapsedTimeMicros: 61_400_000,
  timestampEpochMicros: 1_700_000_000_000_000,
  playing: true
}

describe('parseStreamLine', () => {
  it('una línea de YouTube Music', () => {
    expect(parseStreamLine(JSON.stringify({ type: 'data', diff: false, payload: YT }), 9)).toEqual({
      bundleId: YOUTUBE_MUSIC_BUNDLE_ID,
      track: { title: 'Mi Ranchito', artist: 'Cardenales', durationMs: 227000, positionMs: 61400, playing: true, at: 1_700_000_000_000 }
    })
  })
  it('nada suena: payload vacío', () => {
    expect(parseStreamLine('{"type":"data","diff":false,"payload":{}}', 9)).toEqual({ bundleId: null, track: null })
  })
  it('una línea basura o de otro tipo no cuenta', () => {
    expect(parseStreamLine('no es json', 9)).toBeNull()
    expect(parseStreamLine('{"type":"otro","payload":{}}', 9)).toBeNull()
  })
})

describe('parseAdapterPayload', () => {
  it('sin título no hay canción, pero sí se sabe qué app es', () => {
    expect(parseAdapterPayload({ ...YT, title: null }, 9)).toEqual({ bundleId: YOUTUBE_MUSIC_BUNDLE_ID, track: null })
  })
  it('sin la hora del dato, usa la de ahora; sin artista, vacío', () => {
    const { timestampEpochMicros: _t, artist: _a, ...rest } = YT
    expect(parseAdapterPayload(rest, 42)?.track).toMatchObject({ artist: '', at: 42 })
  })
  it('algo que no es un objeto no cuenta', () => {
    expect(parseAdapterPayload(null, 1)).toBeNull()
    expect(parseAdapterPayload([1], 1)).toBeNull()
  })
})

describe('trackKey', () => {
  it('cambia si cambia la canción, el artista o la duración', () => {
    const a = { title: 'A', artist: 'B', durationMs: 1000 }
    expect(trackKey(a)).toBe(trackKey({ ...a }))
    expect(trackKey(a)).not.toBe(trackKey({ ...a, title: 'C' }))
    expect(trackKey(a)).not.toBe(trackKey({ ...a, durationMs: 1001 }))
  })
})
