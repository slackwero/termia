import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { NO_WINDOW_RESTORE } from '../support/electron'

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

// Sale de TermIA como con ⌘Q, respondiendo «Salir» si aparece el diálogo de
// comandos en curso. A diferencia de closeApp, pasa por el cierre de la ventana:
// ahí se fija la foto de las pestañas que se reabren.
export async function quitApp(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }) => {
    ;(dialog as unknown as { showMessageBoxSync: () => number }).showMessageBoxSync = () => 0
  })
  const closed = app.waitForEvent('close', { timeout: 10_000 })
  await app.evaluate(({ app: electronApp }) => electronApp.quit())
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
// Con `dirs`, reusa las carpetas de una corrida anterior (para probar lo que
// sobrevive a reiniciar TermIA).
export async function launchApp(
  opts: {
    env?: Record<string, string>
    prepare?: (dirs: { home: string; userData: string }) => void
    dirs?: { home: string; userData: string }
  } = {}
): Promise<LaunchedApp> {
  const home = opts.dirs?.home ?? realpathSync(mkdtempSync(join(tmpdir(), 'termia-home-')))
  const userData = opts.dirs?.userData ?? realpathSync(mkdtempSync(join(tmpdir(), 'termia-data-')))
  opts.prepare?.({ home, userData })
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
  // La configuración de zsh de quien corre las pruebas no debe colarse.
  delete env.ZDOTDIR
  delete env.HISTFILE
  Object.assign(env, { HOME: home, TERMIA_USER_DATA_DIR: userData, TERMIA_RENDERER: 'dom' }, opts.env)
  // A veces, sobre todo justo después de recompilar, Playwright no recibe la
  // ventana aunque la app arranque. Se reintenta una vez, dejando registrado lo
  // que ve el proceso principal: una app que de verdad no abre su ventana falla
  // igual en el segundo intento.
  for (let attempt = 1; ; attempt++) {
    const app = await electron.launch({ args: [resolve(__dirname, '../..'), ...NO_WINDOW_RESTORE], env, timeout: 30_000 })
    try {
      const win = await app.firstWindow({ timeout: 15_000 })
      await win.waitForLoadState('domcontentloaded')
      return { app, win, home, userData }
    } catch (err) {
      const seen = await Promise.race([
        app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.getURL())),
        new Promise<string>((r) => setTimeout(() => r('el proceso principal no responde'), 3000))
      ]).catch((e: unknown) => String(e))
      console.warn(`[launchApp] intento ${attempt}: Playwright no recibió la ventana. Ventanas: ${JSON.stringify(seen)}`)
      app.process().kill('SIGKILL')
      if (attempt >= 2) throw err
    }
  }
}
