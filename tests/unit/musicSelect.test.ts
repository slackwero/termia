import { describe, expect, it } from 'vitest'
import { chooseShown } from '../../src/main/music/select'
import type { MusicApp, SourceState } from '../../src/shared/music'

function source(app: MusicApp, playing: boolean): SourceState {
  return {
    app,
    track: { title: app, artist: '', durationMs: 1000, positionMs: 0, playing, at: 0 },
    controllable: true,
    canSeekWhilePaused: app === 'spotify'
  }
}

describe('chooseShown', () => {
  it('sin ninguna: nada', () => {
    expect(chooseShown(null, null, null)).toBeNull()
  })
  it('con una sola: esa', () => {
    expect(chooseShown(source('spotify', false), null, 'youtube-music')?.app).toBe('spotify')
    expect(chooseShown(null, source('youtube-music', false), 'spotify')?.app).toBe('youtube-music')
  })
  it('una suena y la otra está en pausa: la que suena', () => {
    expect(chooseShown(source('spotify', false), source('youtube-music', true), 'spotify')?.app).toBe('youtube-music')
    expect(chooseShown(source('spotify', true), source('youtube-music', false), 'youtube-music')?.app).toBe('spotify')
  })
  it('las dos en pausa o las dos sonando: la última que sonó; sin saberlo, Spotify', () => {
    expect(chooseShown(source('spotify', false), source('youtube-music', false), 'youtube-music')?.app).toBe('youtube-music')
    expect(chooseShown(source('spotify', true), source('youtube-music', true), 'youtube-music')?.app).toBe('youtube-music')
    expect(chooseShown(source('spotify', false), source('youtube-music', false), null)?.app).toBe('spotify')
  })
})
