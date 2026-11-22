import { _electron as electron, test, expect } from '@playwright/test'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { NO_WINDOW_RESTORE } from '../support/electron'

// La variante de prueba (electron-builder.test.yml): igual a la real, con la
// inspección encendida para que Playwright pueda manejarla.
const APP = resolve(__dirname, '../../release-test/mac-arm64/TermIA.app/Contents/MacOS/TermIA')
const ROWS = '[data-testid="terminal"][data-active="true"] .xterm-rows'

// Entorno mínimo, como el que recibe una app abierta desde el Dock: sin LANG
// y con un PATH que no trae Homebrew ni /usr/local/bin.
test('la app empaquetada arranca con la integración y el entorno de una terminal normal', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'termia-pkg-home-')))
  const userData = realpathSync(mkdtempSync(join(tmpdir(), 'termia-pkg-data-')))
  const app = await electron.launch({
    executablePath: APP,
    args: NO_WINDOW_RESTORE,
    env: {
      HOME: home,
      USER: process.env.USER ?? '',
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      TERMIA_USER_DATA_DIR: userData,
      TERMIA_RENDERER: 'dom'
    }
  })
  const win = await app.firstWindow()
  // El nombre automático prueba que la integración de shell se encontró dentro del paquete.
  await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('~ · zsh')
  await win.locator('[data-testid="terminal"][data-active="true"] .xterm-helper-textarea').focus()
  await win.keyboard.type('echo "L=$LANG P=$PATH"\n')
  await expect(win.locator(ROWS)).toContainText(/L=\w+\.UTF-8/)
  // path_helper de la shell de login agrega /usr/local/bin, que el entorno mínimo no traía.
  await expect(win.locator(ROWS)).toContainText('/usr/local/bin')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy())).catch(() => {})
})
