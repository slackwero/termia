import { readFile } from 'node:fs/promises'
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  settingsDiff,
  type Settings,
  type SettingsPatch,
  type SettingsSnapshot
} from '../../shared/settings'
import { writeJsonAtomic } from '../store/jsonFile'

// El inicio de sesión de macOS: no se guarda en ajustes.json porque la fuente de
// verdad es macOS (también se cambia en Ajustes del Sistema).
export interface LoginItem {
  get(): boolean
  set(on: boolean): void
}

export interface SettingsStoreDeps {
  file: string
  loginItem: LoginItem
  onChange: (s: SettingsSnapshot) => void
}

// Los ajustes de TermIA, guardados en ajustes.json. Solo se escribe lo que
// difiere del valor por omisión. Un archivo roto vale como vacío y no se toca
// hasta el primer cambio.
export class SettingsStore {
  private settings: Settings = { ...DEFAULT_SETTINGS }
  private chain: Promise<unknown> = Promise.resolve()

  constructor(private readonly d: SettingsStoreDeps) {}

  async load(): Promise<void> {
    let raw: unknown = null
    try {
      raw = JSON.parse(await readFile(this.d.file, 'utf8'))
    } catch {
      raw = null
    }
    this.settings = sanitizeSettings(raw)
  }

  current(): Settings {
    return this.settings
  }

  snapshot(): SettingsSnapshot {
    return { settings: this.settings, openAtLogin: this.d.loginItem.get() }
  }

  // Los cambios se atienden de a uno, en orden.
  update(p: SettingsPatch): Promise<SettingsSnapshot> {
    const next = this.chain.then(() => this.apply(p))
    this.chain = next.catch(() => undefined)
    return next
  }

  private async apply(p: SettingsPatch): Promise<SettingsSnapshot> {
    const { openAtLogin, ...rest } = p
    let changed = false
    if (openAtLogin !== undefined && openAtLogin !== this.d.loginItem.get()) {
      this.d.loginItem.set(openAtLogin)
      changed = true
    }
    const merged = sanitizeSettings({ ...this.settings, ...rest })
    const fileChanged = JSON.stringify(settingsDiff(merged)) !== JSON.stringify(settingsDiff(this.settings))
    if (fileChanged) {
      await writeJsonAtomic(this.d.file, { version: 1, ...settingsDiff(merged) })
      this.settings = merged
      changed = true
    }
    const snapshot = this.snapshot()
    if (changed) this.d.onChange(snapshot)
    return snapshot
  }
}
