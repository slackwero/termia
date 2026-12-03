import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, isValidSetting, sanitizeSettings, settingsDiff } from '../../src/shared/settings'

describe('sanitizeSettings', () => {
  it('sin un objeto: los valores por omisión', () => {
    for (const raw of [undefined, null, [], 'texto', 3]) expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS)
  })
  it('lo inválido vale su valor por omisión, lo válido se conserva y lo desconocido se ignora', () => {
    const s = sanitizeSettings({ fontSize: 30, cursorBlink: 'no', lineHeight: 1.5, extra: 1 })
    expect(s.fontSize).toBe(13)
    expect(s.cursorBlink).toBe(true)
    expect(s.lineHeight).toBe(1.5)
    expect(s).not.toHaveProperty('extra')
  })
  it('respeta los pasos: interlineado de a 0,05 y líneas de a 1000', () => {
    expect(sanitizeSettings({ lineHeight: 1.33 }).lineHeight).toBe(1.25)
    expect(sanitizeSettings({ lineHeight: 1.05 }).lineHeight).toBe(1.05)
    expect(sanitizeSettings({ scrollback: 2500 }).scrollback).toBe(10000)
    expect(sanitizeSettings({ scrollback: 100000 }).scrollback).toBe(100000)
  })
  it('los límites aceptan solo sus tres modos', () => {
    expect(sanitizeSettings({ limitsDisplay: 'nada' }).limitsDisplay).toBe('barra-y-numero')
    expect(sanitizeSettings({ limitsDisplay: 'solo-numero' }).limitsDisplay).toBe('solo-numero')
  })
})

describe('settingsDiff', () => {
  it('solo lo que difiere del valor por omisión', () => {
    expect(settingsDiff(DEFAULT_SETTINGS)).toEqual({})
    expect(settingsDiff({ ...DEFAULT_SETTINGS, fontSize: 14, trayIcon: false })).toEqual({ fontSize: 14, trayIcon: false })
  })
})

describe('isValidSetting', () => {
  it('rangos y tipos', () => {
    expect(isValidSetting('fontSize', 10)).toBe(true)
    expect(isValidSetting('fontSize', 24)).toBe(true)
    expect(isValidSetting('fontSize', 25)).toBe(false)
    expect(isValidSetting('fontSize', 12.5)).toBe(false)
    expect(isValidSetting('lineHeight', 2)).toBe(true)
    expect(isValidSetting('lineHeight', 0.95)).toBe(false)
    expect(isValidSetting('music', 'sí')).toBe(false)
  })
})

describe('reabrir las consolas y retomar Claude', () => {
  it('vienen encendidos y solo aceptan sí o no', () => {
    expect(DEFAULT_SETTINGS.reopenConsoles).toBe(true)
    expect(DEFAULT_SETTINGS.resumeClaude).toBe(true)
    expect(isValidSetting('reopenConsoles', 'sí')).toBe(false)
    expect(isValidSetting('resumeClaude', false)).toBe(true)
  })
})

describe('sugerencias en línea', () => {
  it('vienen encendidas y solo aceptan sí o no', () => {
    expect(DEFAULT_SETTINGS.inlineSuggestions).toBe(true)
    expect(isValidSetting('inlineSuggestions', 1)).toBe(false)
    expect(isValidSetting('inlineSuggestions', false)).toBe(true)
  })
})

describe('avisos de pipelines', () => {
  it('vienen encendidos y solo aceptan sí o no', () => {
    expect(DEFAULT_SETTINGS.pipelineNotices).toBe(true)
    expect(isValidSetting('pipelineNotices', 'sí')).toBe(false)
    expect(isValidSetting('pipelineNotices', false)).toBe(true)
  })
})
