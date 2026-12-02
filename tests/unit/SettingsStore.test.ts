import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SettingsStore } from '../../src/main/settings/SettingsStore'
import { DEFAULT_SETTINGS, type SettingsSnapshot } from '../../src/shared/settings'

function setup(content?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'termia-ajustes-'))
  const file = join(dir, 'ajustes.json')
  if (content !== undefined) writeFileSync(file, content)
  let login = false
  const loginCalls: boolean[] = []
  const changes: SettingsSnapshot[] = []
  const store = new SettingsStore({
    file,
    loginItem: { get: () => login, set: (on) => (loginCalls.push(on), (login = on)) },
    onChange: (s) => changes.push(s)
  })
  return { store, file, changes, loginCalls }
}

describe('SettingsStore', () => {
  it('sin archivo: los valores por omisión, y no crea nada al leer', async () => {
    const t = setup()
    await t.store.load()
    expect(t.store.current()).toEqual(DEFAULT_SETTINGS)
    expect(existsSync(t.file)).toBe(false)
  })

  it('con un archivo válido, sus valores', async () => {
    const t = setup(JSON.stringify({ version: 1, fontSize: 15, trayIcon: false }))
    await t.store.load()
    expect(t.store.current()).toMatchObject({ fontSize: 15, trayIcon: false, cursorBlink: true })
  })

  it('con JSON roto: valores por omisión y el archivo intacto hasta el primer cambio', async () => {
    const t = setup('{ esto no es json')
    await t.store.load()
    expect(t.store.current()).toEqual(DEFAULT_SETTINGS)
    expect(readFileSync(t.file, 'utf8')).toBe('{ esto no es json')
    await t.store.update({ fontSize: 14 })
    expect(JSON.parse(readFileSync(t.file, 'utf8'))).toEqual({ version: 1, fontSize: 14 })
  })

  it('un cambio guarda solo lo que difiere del valor por omisión y avisa una vez', async () => {
    const t = setup()
    await t.store.load()
    const snap = await t.store.update({ fontSize: 14 })
    expect(snap.settings.fontSize).toBe(14)
    expect(JSON.parse(readFileSync(t.file, 'utf8'))).toEqual({ version: 1, fontSize: 14 })
    expect(t.changes).toHaveLength(1)
    await t.store.update({ fontSize: 13 })
    expect(JSON.parse(readFileSync(t.file, 'utf8'))).toEqual({ version: 1 })
  })

  it('el inicio de sesión va a macOS, no al archivo', async () => {
    const t = setup()
    await t.store.load()
    const snap = await t.store.update({ openAtLogin: true })
    expect(t.loginCalls).toEqual([true])
    expect(snap.openAtLogin).toBe(true)
    expect(existsSync(t.file)).toBe(false)
    expect(t.store.snapshot().openAtLogin).toBe(true)
  })

  it('un cambio que no cambia nada no escribe ni avisa', async () => {
    const t = setup()
    await t.store.load()
    await t.store.update({ fontSize: 13 })
    expect(existsSync(t.file)).toBe(false)
    expect(t.changes).toHaveLength(0)
  })
})
