import { describe, expect, it } from 'vitest'
import { applyMainSettings } from '../../src/main/settings/applyMainSettings'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'

function fx() {
  const calls: string[] = []
  return {
    calls,
    effects: {
      setTray: (on: boolean) => calls.push(`tray ${on}`),
      setDockBadge: (on: boolean) => calls.push(`dock ${on}`),
      setMusic: (m: { spotify: boolean; youtube: boolean }) => calls.push(`música ${m.spotify} ${m.youtube}`),
      setSuggestions: (on: boolean) => calls.push(`sugerencias ${on}`)
    }
  }
}

describe('applyMainSettings', () => {
  it('al arrancar aplica todo', () => {
    const f = fx()
    applyMainSettings(DEFAULT_SETTINGS, null, f.effects)
    expect(f.calls).toEqual(['tray true', 'dock true', 'música true true', 'sugerencias true'])
  })
  it('después, solo lo que cambió', () => {
    const f = fx()
    applyMainSettings({ ...DEFAULT_SETTINGS, trayIcon: false }, DEFAULT_SETTINGS, f.effects)
    expect(f.calls).toEqual(['tray false'])
  })
  it('las sugerencias en línea se aplican solo cuando cambian', () => {
    const f = fx()
    applyMainSettings({ ...DEFAULT_SETTINGS, inlineSuggestions: false }, DEFAULT_SETTINGS, f.effects)
    applyMainSettings({ ...DEFAULT_SETTINGS, inlineSuggestions: false, fontSize: 16 }, { ...DEFAULT_SETTINGS, inlineSuggestions: false }, f.effects)
    expect(f.calls).toEqual(['sugerencias false'])
  })
  it('la música apagada apaga las dos fuentes; encendida, cada una según su ajuste', () => {
    const f = fx()
    applyMainSettings({ ...DEFAULT_SETTINGS, music: false }, DEFAULT_SETTINGS, f.effects)
    applyMainSettings({ ...DEFAULT_SETTINGS, musicSpotify: false }, { ...DEFAULT_SETTINGS, music: false }, f.effects)
    expect(f.calls).toEqual(['música false false', 'música false true'])
  })
  it('un cambio que no toca lo del proceso principal no llama a nada', () => {
    const f = fx()
    applyMainSettings({ ...DEFAULT_SETTINGS, fontSize: 16 }, DEFAULT_SETTINGS, f.effects)
    expect(f.calls).toEqual([])
  })
})
