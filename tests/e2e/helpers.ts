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

// Dispara un ítem del menú de la app por su id. Playwright no pasa por los
// atajos de teclado del sistema, así que las pruebas usan el menú, que es el
// mismo camino que siguen los atajos.
export async function clickMenu(app: ElectronApplication, id: string): Promise<void> {
  await app.evaluate(({ Menu }, itemId) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById(itemId)
    if (!item) throw new Error(`no existe el ítem de menú ${itemId}`)
    item.click()
  }, id)
}

// Cierra la app sin el diálogo "Hay comandos en curso": destruye la ventana,
// lo que igual dispara el cierre normal de la app y mata las consolas. Con
// app.close(), una prueba que termina justo después de un comando puede
// encontrarse con ese diálogo y quedar esperando.
export async function closeApp(app: ElectronApplication): Promise<void> {
  const closed = app.waitForEvent('close', { timeout: 10_000 })
  await app
    .evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) w.destroy()
    })
    .catch(() => {})
  await closed
}

// La consola visible.
export const ACTIVE_ROWS = '[data-testid="terminal"][data-active="true"] .xterm-rows'

// Escribe en la consola visible.
export async function typeInConsole(win: Page, text: string): Promise<void> {
  await win.locator('[data-testid="terminal"][data-active="true"] .xterm-helper-textarea').focus()
  await win.keyboard.type(text)
}

// Lanza la app compilada con una carpeta personal y una de datos temporales,
// para que las pruebas no lean ni escriban la configuración real.
export async function launchApp(
  opts: { env?: Record<string, string>; prepare?: (dirs: { home: string; userData: string }) => void } = {}
): Promise<LaunchedApp> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'termia-home-')))
  const userData = realpathSync(mkdtempSync(join(tmpdir(), 'termia-data-')))
  opts.prepare?.({ home, userData })
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
  Object.assign(env, { HOME: home, TERMIA_USER_DATA_DIR: userData, TERMIA_RENDERER: 'dom' }, opts.env)
  const app = await electron.launch({ args: [resolve(__dirname, '../..')], env })
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  return { app, win, home, userData }
}
