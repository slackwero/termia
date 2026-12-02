import { describe, expect, it } from 'vitest'
import { formatTrackTime, positionAt } from '../../src/renderer/src/components/music/musicFormat'

const track = { title: 'A', artist: 'B', durationMs: 227_000, positionMs: 61_400, playing: true, at: 1000 }

describe('formatTrackTime', () => {
  it('m:ss, y h:mm:ss desde una hora', () => {
    expect(formatTrackTime(0)).toBe('0:00')
    expect(formatTrackTime(61_400)).toBe('1:01')
    expect(formatTrackTime(227_000)).toBe('3:47')
    expect(formatTrackTime(3_725_000)).toBe('1:02:05')
    expect(formatTrackTime(-5)).toBe('0:00')
  })
})

describe('positionAt', () => {
  it('avanza solo si suena y nunca pasa de la duración ni baja de 0', () => {
    expect(positionAt(track, 3000)).toBe(63_400)
    expect(positionAt({ ...track, playing: false }, 3000)).toBe(61_400)
    expect(positionAt(track, 10_000_000)).toBe(227_000)
    expect(positionAt({ ...track, positionMs: -10, playing: false }, 0)).toBe(0)
  })
})
