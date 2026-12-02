import { describe, expect, it } from 'vitest'
import { MusicService, type SpotifyLike, type YoutubeLike } from '../../src/main/music/MusicService'
import { trackKey, type MusicApp, type MusicSnapshot, type SourceState } from '../../src/shared/music'

function state(app: MusicApp, playing: boolean, o: Partial<SourceState> = {}): SourceState {
  return {
    app,
    track: { title: `${app}-tema`, artist: 'X', durationMs: 200_000, positionMs: 10_000, playing, at: 0 },
    controllable: true,
    canSeekWhilePaused: app === 'spotify',
    ...o
  }
}

function setup(o: { spotify?: SourceState | null; youtube?: SourceState | null; denied?: boolean } = {}) {
  const calls: string[] = []
  const sp = { s: o.spotify ?? null, denied: o.denied ?? false }
  const yt = { s: o.youtube ?? null }
  const spotify: SpotifyLike = {
    start: () => calls.push('spotify.start'),
    stop: () => calls.push('spotify.stop'),
    state: () => sp.s,
    denied: () => sp.denied,
    command: async (c) => void calls.push(`spotify.${c}`),
    seek: async (ms) => void calls.push(`spotify.seek ${ms}`),
    retryAfterPermission: () => calls.push('spotify.retry')
  }
  const youtube: YoutubeLike = {
    start: async () => void calls.push('youtube.start'),
    stop: () => calls.push('youtube.stop'),
    state: () => yt.s,
    command: async (c) => (calls.push(`youtube.${c}`), true),
    seek: async (ms) => (calls.push(`youtube.seek ${ms}`), true)
  }
  const emitted: MusicSnapshot[] = []
  const service = new MusicService({
    spotify,
    youtube,
    emit: (s) => emitted.push(s),
    openAutomationSettings: () => calls.push('ajustes')
  })
  return { service, calls, sp, yt, emitted }
}

describe('MusicService', () => {
  it('muestra la que suena y avisa solo si el estado cambió', () => {
    const t = setup({ spotify: state('spotify', false), youtube: state('youtube-music', true) })
    t.service.start()
    expect(t.calls).toEqual(['spotify.start', 'youtube.start'])
    expect(t.service.snapshot().shown?.app).toBe('youtube-music')
    t.service.refresh()
    t.service.refresh()
    expect(t.emitted).toHaveLength(1)
  })

  it('con las dos en pausa, la última que sonó', () => {
    const t = setup({ spotify: state('spotify', true), youtube: state('youtube-music', false) })
    t.service.refresh()
    t.sp.s = state('spotify', false)
    t.service.refresh()
    expect(t.service.snapshot().shown?.app).toBe('spotify')
  })

  it('sin fuentes (pruebas sin programas falsos) no muestra nada', () => {
    const service = new MusicService({ spotify: null, youtube: null, emit: () => {}, openAutomationSettings: () => {} })
    service.start()
    expect(service.snapshot()).toEqual({ shown: null, spotifyDenied: false })
  })

  it('un comando para una app que ya no se muestra no llega a ninguna fuente', async () => {
    const t = setup({ spotify: state('spotify', true) })
    await t.service.command({ app: 'youtube-music', command: 'toggle' })
    await t.service.command({ app: 'spotify', command: 'next' })
    expect(t.calls).toEqual(['spotify.next'])
  })

  it('un comando para YouTube Music sin control no se manda', async () => {
    const t = setup({ youtube: state('youtube-music', false, { controllable: false }) })
    await t.service.command({ app: 'youtube-music', command: 'toggle' })
    expect(t.calls).toEqual([])
  })

  it('seek: descarta si la canción ya es otra, recorta a la duración y respeta la pausa', async () => {
    const t = setup({ spotify: state('spotify', true) })
    const key = trackKey(t.sp.s!.track)
    await t.service.seek({ app: 'spotify', trackKey: 'otra', positionMs: 1000 })
    await t.service.seek({ app: 'spotify', trackKey: key, positionMs: 999_999 })
    expect(t.calls).toEqual(['spotify.seek 200000'])
    const y = setup({ youtube: state('youtube-music', false) })
    await y.service.seek({ app: 'youtube-music', trackKey: trackKey(y.yt.s!.track), positionMs: 1000 })
    expect(y.calls).toEqual([])
  })

  it('el permiso de Spotify: lo informa, abre Ajustes y reintenta una vez al volver el foco', () => {
    const t = setup({ denied: true })
    expect(t.service.snapshot().spotifyDenied).toBe(true)
    t.service.windowFocused()
    expect(t.calls).toEqual([])
    t.service.openPermissions()
    t.service.windowFocused()
    t.service.windowFocused()
    expect(t.calls).toEqual(['ajustes', 'spotify.retry'])
  })

  it('stop detiene las dos fuentes', () => {
    const t = setup()
    t.service.stop()
    expect(t.calls).toEqual(['spotify.stop', 'youtube.stop'])
  })
  it('setEnabled para y arranca cada fuente, y lo apagado no se muestra', () => {
    const t = setup({ spotify: state('spotify', true), youtube: state('youtube-music', false) })
    t.service.start()
    t.calls.length = 0
    t.service.setEnabled({ spotify: false, youtube: true })
    expect(t.calls).toEqual(['spotify.stop'])
    expect(t.service.snapshot().shown?.app).toBe('youtube-music')
    t.service.setEnabled({ spotify: false, youtube: false })
    expect(t.service.snapshot().shown).toBeNull()
    t.service.setEnabled({ spotify: true, youtube: true })
    expect(t.calls).toEqual(['spotify.stop', 'youtube.stop', 'spotify.start', 'youtube.start'])
  })

  it('al arrancar, solo arranca lo habilitado', () => {
    const t = setup({ spotify: state('spotify', true) })
    t.service.setEnabled({ spotify: false, youtube: true })
    t.calls.length = 0
    t.service.start()
    expect(t.calls).toEqual(['youtube.start'])
  })

  it('con Spotify apagado no avisa la falta de permiso', () => {
    const t = setup({ denied: true })
    t.service.setEnabled({ spotify: false, youtube: true })
    expect(t.service.snapshot().spotifyDenied).toBe(false)
  })
})
