import { _electron as electron, test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { NO_WINDOW_RESTORE } from '../support/electron'

// La revisión "manual" del plan (tarea 13), hecha con Playwright sobre la app
// empaquetada: lo que una persona probaría en una terminal nueva.

const APP = resolve(__dirname, '../../release-test/mac-arm64/TermIA.app/Contents/MacOS/TermIA')
const SHOTS = resolve(__dirname, '../../test-results/checklist')
const ROWS = '[data-testid="terminal"][data-active="true"] .xterm-rows'
const ACTIVE_TAB = '[data-testid="tab"][data-active="true"]'

async function launch(): Promise<{ app: ElectronApplication; win: Page; home: string }> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'termia-check-home-')))
  const userData = realpathSync(mkdtempSync(join(tmpdir(), 'termia-check-data-')))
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
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1100, 700))
  await expect(win.locator(ACTIVE_TAB)).toContainText('· zsh')
  return { app, win, home }
}

async function type(win: Page, text: string): Promise<void> {
  await win.locator('[data-testid="terminal"][data-active="true"] .xterm-helper-textarea').focus()
  await win.keyboard.type(text)
}

async function menu(app: ElectronApplication, id: string): Promise<void> {
  await app.evaluate(({ Menu }, itemId) => Menu.getApplicationMenu()?.getMenuItemById(itemId)?.click(), id)
}

async function close(app: ElectronApplication): Promise<void> {
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy())).catch(() => {})
  await closed
}

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

test('vim abre, edita, se redibuja al redimensionar y sale sin dejar basura', async () => {
  const { app, win } = await launch()
  await type(win, 'vim -u NONE nota.txt\n')
  await expect(win.locator(ROWS)).toContainText('nota.txt')
  await type(win, 'ihola desde vim')
  await win.keyboard.press('Escape')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 520))
  await win.waitForTimeout(500)
  await expect(win.locator(ROWS)).toContainText('hola desde vim')
  await win.screenshot({ path: join(SHOTS, 'vim.png') })
  await type(win, ':wq\n')
  await expect(win.locator(ACTIVE_TAB)).toContainText('· zsh')
  await type(win, 'cat nota.txt\n')
  await expect(win.locator(ROWS)).toContainText('hola desde vim')
  await close(app)
})

test('top se dibuja y q lo cierra', async () => {
  const { app, win } = await launch()
  await type(win, 'top\n')
  await expect(win.locator(ROWS)).toContainText('Processes:')
  await win.screenshot({ path: join(SHOTS, 'top.png') })
  await type(win, 'q')
  await expect(win.locator(ACTIVE_TAB)).toContainText('· zsh')
  await close(app)
})

test('colores de 24 bits, acentos y emoji', async () => {
  const { app, win } = await launch()
  await type(win, "printf '\\e[38;2;255;100;0mnaranja\\e[0m\\n'; echo \"año ñandú 🚀 fin\"\n")
  await expect(win.locator(ROWS)).toContainText('año ñandú 🚀 fin')
  // xterm.js puede redibujar la fila entre encontrarla y leerla (un nodo suelto
  // da un color vacío): se reintenta hasta leerla entera.
  await expect
    .poll(() =>
      win
        .locator(`${ROWS} span`)
        .filter({ hasText: /^naranja$/ })
        .first()
        .evaluate((el) => getComputedStyle(el).color)
    )
    .toBe('rgb(255, 100, 0)')
  await win.screenshot({ path: join(SHOTS, 'colores.png') })
  await close(app)
})

test('pegar varias líneas no las ejecuta hasta Enter', async () => {
  const { app, win } = await launch()
  await app.evaluate(({ clipboard }) => clipboard.writeText('echo pe-$((1+1))\necho ga-$((2+2))'))
  await win.locator('[data-testid="terminal"][data-active="true"] .xterm-helper-textarea').focus()
  // El rol "Pegar" del menú hace webContents.paste() sobre la ventana con foco del
  // sistema. Durante las pruebas esa ventana no tiene el foco, así que se hace lo
  // mismo directo sobre la ventana de TermIA.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.paste())
  await win.waitForTimeout(800)
  await expect(win.locator(ROWS)).toContainText('echo ga-$((2+2))')
  await expect(win.locator(ROWS)).not.toContainText('pe-2')
  await win.keyboard.press('Enter')
  await expect(win.locator(ROWS)).toContainText('pe-2')
  await expect(win.locator(ROWS)).toContainText('ga-4')
  await close(app)
})

test('Ctrl-C corta un sleep y la pestaña vuelve al prompt', async () => {
  const { app, win } = await launch()
  await type(win, 'sleep 30\n')
  await expect(win.locator(ACTIVE_TAB)).toContainText('sleep 30')
  await win.keyboard.press('Control+c')
  await expect(win.locator(ACTIVE_TAB)).toContainText('· zsh', { timeout: 3000 })
  await close(app)
})

test('el historial queda en la carpeta personal del usuario', async () => {
  const { app, win, home } = await launch()
  await type(win, 'echo historial-ok\n')
  await expect(win.locator(ROWS)).toContainText('historial-ok')
  await close(app)
  await expect.poll(() => {
    try {
      return readFileSync(join(home, '.zsh_history'), 'utf8')
    } catch {
      return ''
    }
  }).toContain('echo historial-ok')
})

test('termia-secreto viene en la app empaquetada', async () => {
  const { app, win } = await launch()
  await type(win, 'whence -w termia-secreto\n')
  await expect(win.locator(ROWS)).toContainText('termia-secreto: function')
  await close(app)
})

test('una línea con pinta de secreto no queda en el historial', async () => {
  const { app, win, home } = await launch()
  await type(win, 'export FALSO_TOKEN=abc123\n')
  await expect(win.locator(ROWS)).toContainText('no se guardó en el historial')
  await type(win, 'echo despues-del-secreto\n')
  await expect(win.locator(ROWS)).toContainText('despues-del-secreto')
  await close(app)
  await expect
    .poll(() => {
      try {
        return readFileSync(join(home, '.zsh_history'), 'utf8')
      } catch {
        return ''
      }
    })
    .toContain('echo despues-del-secreto')
  expect(readFileSync(join(home, '.zsh_history'), 'utf8')).not.toContain('abc123')
})

test('seis pestañas de tres proyectos se distinguen de un vistazo', async () => {
  const { app, win, home } = await launch()
  for (const name of ['api', 'blog', 'web']) {
    const dir = join(home, 'proyectos', name)
    mkdirSync(dir, { recursive: true })
    execFileSync('git', ['init', '-q', dir])
  }
  const plan = [
    ['api', 'sleep 120'],
    ['api', ''],
    ['blog', 'sleep 120'],
    ['blog', ''],
    ['web', ''],
    ['web', 'vim -u NONE']
  ]
  for (const [i, [name, command]] of plan.entries()) {
    if (i > 0) {
      await menu(app, 'new-console')
      await expect(win.locator('[data-testid="tab"]')).toHaveCount(i + 1)
    }
    await type(win, `cd ~/proyectos/${name}\n`)
    await expect(win.locator(ACTIVE_TAB)).toContainText(`${name} ·`)
    if (command) await type(win, `${command}\n`)
  }
  await win.waitForTimeout(800)
  const names = await win.locator('[data-testid="tab"]').allInnerTexts()
  expect(names.map((n) => n.replace(/\s+/g, ' ').trim())).toEqual([
    'api · sleep 120',
    'api · zsh',
    'blog · sleep 120',
    'blog · zsh',
    'web · zsh',
    'web · vim -u NONE'
  ])
  await win.screenshot({ path: join(SHOTS, 'seis-pestanas.png') })
  await close(app)
})
