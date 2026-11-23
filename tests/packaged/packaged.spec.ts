import { _electron as electron, test, expect } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { NO_WINDOW_RESTORE } from '../support/electron'

// La variante de prueba (electron-builder.test.yml): igual a la real, con la
// inspección encendida para que Playwright pueda manejarla.
const APP = resolve(__dirname, '../../release-test/mac-arm64/TermIA.app/Contents/MacOS/TermIA')
const ROWS = '[data-testid="terminal"][data-active="true"] .xterm-rows'
const ACTIVE_TAB = '[data-testid="tab"][data-active="true"]'
// El nombre automático de la consola en la carpeta personal: «~ · <shell>». El
// «~ · » lo pone la integración de shell al informar la carpeta; el nombre de la
// shell es la de login de quien corre la prueba (la app la toma de su usuario,
// no de SHELL, así que no se puede fijar desde aquí) y no se compara.
const HOME_TAB_NAME = /~ · \S/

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
  await expect(win.locator(ACTIVE_TAB)).toContainText(HOME_TAB_NAME)
  await win.locator('[data-testid="terminal"][data-active="true"] .xterm-helper-textarea').focus()
  await win.keyboard.type('echo "L=$LANG P=$PATH"\n')
  await expect(win.locator(ROWS)).toContainText(/L=\w+\.UTF-8/)
  // path_helper de la shell de login agrega /usr/local/bin, que el entorno mínimo no traía.
  await expect(win.locator(ROWS)).toContainText('/usr/local/bin')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy())).catch(() => {})
})

// El panel de herramientas en la app real: ripgrep corre desde app.asar.unpacked
// con la firma ad hoc y el editor guarda. Las variables TERMIA_* de prueba no se
// leen aquí, así que se usa el camino de siempre: una consola que entra al
// proyecto, el panel, el buscador y el explorador.
test('la app empaquetada busca con ripgrep y abre y guarda un archivo', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'termia-pkg-home-')))
  const userData = realpathSync(mkdtempSync(join(tmpdir(), 'termia-pkg-data-')))
  const proyecto = join(home, 'proyectos', 'demo')
  mkdirSync(join(proyecto, 'src'), { recursive: true })
  writeFileSync(join(proyecto, 'src', 'a.ts'), 'export const a = 1\n')
  writeFileSync(join(proyecto, 'notas.md'), 'una aguja en el pajar\n')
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
  try {
    const win = await app.firstWindow()
    await expect(win.locator(ACTIVE_TAB)).toContainText(HOME_TAB_NAME)
    await win.locator('[data-testid="terminal"][data-active="true"] .xterm-helper-textarea').focus()
    // La consola está lista cuando responde, no cuando muestra cierto prompt (que
    // depende de la configuración de zsh de quien corre la prueba). La cuenta
    // evita que coincida con lo que se acaba de teclear.
    await win.keyboard.type('cd ~/proyectos/demo && echo lista-$((6 * 7))\n')
    await expect(win.locator(ROWS)).toContainText('lista-42', { timeout: 15_000 })
    await win.getByTestId('toggle-tools').click()

    // Búsqueda: si ripgrep no arranca, el panel dice "No se encontró ripgrep" y no hay resultados.
    await win.getByRole('tab', { name: 'Búsqueda' }).click()
    await win.locator('[data-testid="search-input"]').fill('aguja')
    await expect(win.locator('[data-testid="search-file"][data-rel="notas.md"]')).toContainText('notas.md (1)', { timeout: 20_000 })

    // Explorador y editor: abre, edita y guarda con el menú (el mismo camino que ⌘S).
    await win.getByRole('tab', { name: 'Explorador' }).click()
    const fila = (rel: string) => win.locator(`[data-testid="explorer-row"][data-rel="${rel}"]`)
    await fila('src').click()
    await fila('src/a.ts').click()
    const editor = win.locator('[data-testid="tab"][data-kind="editor"]').first()
    await expect(editor).toHaveAttribute('data-active', 'true')
    await win.locator('[data-testid="editor"][data-active="true"] .cm-content').click()
    await win.keyboard.press('Meta+ArrowUp')
    await win.keyboard.type('// guardado\n')
    await expect(editor).toHaveAttribute('data-dirty', 'true')
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('save')?.click())
    await expect(editor).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(join(proyecto, 'src', 'a.ts'), 'utf8')).toBe('// guardado\nexport const a = 1\n')
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy())).catch(() => {})
  }
})
