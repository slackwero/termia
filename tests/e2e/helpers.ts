import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export interface LaunchedApp {
  app: ElectronApplication
  win: Page
  home: string
  userData: string
}

// Lanza la app compilada con una carpeta personal y una de datos temporales,
// para que las pruebas no lean ni escriban la configuración real.
export async function launchApp(opts: { env?: Record<string, string> } = {}): Promise<LaunchedApp> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'termia-home-')))
  const userData = realpathSync(mkdtempSync(join(tmpdir(), 'termia-data-')))
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
  Object.assign(env, { HOME: home, TERMIA_USER_DATA_DIR: userData, TERMIA_RENDERER: 'dom' }, opts.env)
  const app = await electron.launch({ args: [resolve(__dirname, '../..')], env })
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  return { app, win, home, userData }
}
